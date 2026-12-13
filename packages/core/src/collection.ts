import { artifactRef, refKey } from "../../contracts/src/artifacts.js";
import type { Artifact, ArtifactRef } from "../../contracts/src/artifacts.js";
import type { CollectionFault, CollectionPorts, CollectionRound, CollectionSnapshot, CourseDiff, CourseResult,
  CourseSnapshot, CourseTarget, RawItem, RoundDiff, SourceSyncState } from "../../contracts/src/collection.js";

export class CollectionError extends Error {
  constructor(readonly code: CollectionFault) { super(code); }
}
export async function hashValue(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(v => v.toString(16).padStart(2, "0")).join("");
}
// Revision identity (DESIGN §4.1): a revision is its content AT a position on the chain,
// so the ID is the hash of (parent revision, content hash). Content returning to an
// earlier state is then a new revision on the current head — the vault binds a revision
// to its first parent and never re-binds it — while re-offering the same content under
// the same parent is the same revision.
// U31.1: what makes a collected item a new revision: every field of the original as the school serves it, the
// title included. A title-only edit is a new revision (counted as changed), because a stored revision is
// immutable and must equal what the school showed; the judgments that SPEC §2 bases on the body alone
// (new/cancelled, notice classification) read the body, never this hash. One definition, used by the round
// and by the store that re-checks it. U54: a served deadline (dueAt) is such a field, so a moved deadline is a new
// revision; it is appended only when present, so an item without one keeps the identity it had before dueAt existed.
export const rawContentHash = (raw: Pick<RawItem, "itemId" | "modifiedAt" | "kind" | "title" | "body" | "sourceLocator" | "weekKey" | "attachments" | "dueAt">):
  Promise<string> => hashValue([raw.itemId, raw.modifiedAt, raw.kind, raw.title, raw.body, raw.sourceLocator, raw.weekKey ?? null,
    raw.attachments.map(a => [a.name, a.sourceLocator]), ...(raw.dueAt === undefined ? [] : [raw.dueAt])]);
export const revisionIdOf = (parentRevisionId: string | null, contentHash: string): Promise<string> =>
  hashValue([parentRevisionId, contentHash]);
const uniqueRefs = (refs: readonly ArtifactRef[]): ArtifactRef[] => [...new Map(refs.map(r => [refKey(r), r])).values()];
const emptySnapshot = (): CourseSnapshot => ({ cursor: null, seenIds: [], dailyBudget: null,
  discoveredIds: [], bodyFetchedIds: [], paginationComplete: false, artifactRefs: [], newRevisionRefs: [],
  completeScanIds: null, seenIdsUnknown: true });
const targetKey = (t: CourseTarget): string => JSON.stringify([t.tenantId, t.courseKey, t.sourceId, t.service]);
export function reconcileResults(targets: readonly CourseTarget[], results: readonly CourseResult[]): CourseResult[] {
  return targets.map(target => {
    const matches = results.filter(r => targetKey(r.target) === targetKey(target));
    return matches.length === 1 ? matches[0]! : { target, status: "failed", fault: "invalid_output", snapshot: emptySnapshot() };
  });
}
// Deterministic round-over-round diff from the two stored snapshots alone — no source
// reads, no planner. Added/changed rest on the seen-ID revision ledger (an item enters it
// exactly when a new revision commits, and its latest entry is its current revision), so
// they are exact for every course, including ones this round carried over unchanged.
// Removed rests only on complete from-start scans: it is the set difference of the two
// rounds' observed current contents, and null when either side lacks such a scan —
// a partial or resumed round never reports a removal it did not observe.
const latestRevisions = (seenIds: CourseSnapshot["seenIds"]): Map<string, string> => {
  const latest = new Map<string, string>();
  for (const entry of seenIds) latest.set(entry.itemId, entry.revisionId);
  return latest;
};
const byText = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;
export function diffRounds(previous: CollectionSnapshot | null, current: CollectionSnapshot): RoundDiff {
  const courses: CourseDiff[] = current.results.map(result => {
    const prior = previous?.results.find(r => r.target.courseKey === result.target.courseKey);
    // U53: a course the baseline round did not collect has no baseline. Its stored ledger (if it was enrolled
    // before) or its whole first scan would otherwise all count as added.
    // U129: a prior result is a baseline only for the same LMS source. A course re-linked to another source since
    // (its sourceId or service changed) starts a new ledger: its whole history is not "added", and nothing of the old
    // source is "removed".
    if (previous && (!prior || prior.target.sourceId !== result.target.sourceId || prior.target.service !== result.target.service))
      return { courseKey: result.target.courseKey, added: [], changed: [], removed: null, notDiffable: "no-baseline" };
    // U94: a course this round carried over without reading has no news to report: 모름, not 0.
    if (result.snapshot.carriedOver)
      return { courseKey: result.target.courseKey, added: [], changed: [], removed: null, notDiffable: "not-read" };
    // A course whose ledger could not be read in either round is not diffable: comparing
    // against an empty or carried-over ledger would report its whole history as added.
    if (result.snapshot.seenIdsUnknown || prior?.snapshot.seenIdsUnknown)
      return { courseKey: result.target.courseKey, added: [], changed: [], removed: null,
        notDiffable: "sync-state-unavailable" };
    const before = latestRevisions(prior?.snapshot.seenIds ?? []);
    const after = latestRevisions(result.snapshot.seenIds);
    const added = [...after.keys()].filter(itemId => !before.has(itemId)).sort(byText);
    const changed = [...after.entries()]
      .filter(([itemId, revisionId]) => before.has(itemId) && before.get(itemId) !== revisionId)
      .map(([itemId, revisionId]) => ({ itemId, fromRevisionId: before.get(itemId)!, toRevisionId: revisionId }))
      .sort((a, b) => byText(a.itemId, b.itemId));
    const priorScan = prior?.snapshot.completeScanIds ?? null;
    const currentScan = result.snapshot.completeScanIds;
    const removed = priorScan !== null && currentScan !== null
      ? priorScan.filter(itemId => !currentScan.includes(itemId)).sort(byText) : null;
    return { courseKey: result.target.courseKey, added, changed, removed };
  });
  const removedKnown = courses.every(c => c.removed !== null);
  return { roundId: current.roundId, ...(previous ? { previousRoundId: previous.roundId } : {}), courses,
    totals: { added: courses.reduce((n, c) => n + c.added.length, 0),
      changed: courses.reduce((n, c) => n + c.changed.length, 0),
      removed: removedKnown ? courses.reduce((n, c) => n + c.removed!.length, 0) : null } };
}

async function collectCourse(target: CourseTarget, input: CollectionRound, ports: CollectionPorts,
  previous?: CourseResult): Promise<CourseResult> {
  let state: SourceSyncState | undefined, cursor: string | null = null, complete = false;
  let fault: CollectionFault | undefined;
  const refs = [...previous?.snapshot.artifactRefs ?? []], fresh: ArtifactRef[] = [];
  const discovered = new Set(previous?.snapshot.discoveredIds), bodies = new Set(previous?.snapshot.bodyFetchedIds);
  const take = async (): Promise<void> => {
    const budget = await ports.store.consumeRequest(target, input.day);
    if (!budget) throw new CollectionError("request_budget_exhausted");
    state = { ...state!, dailyBudget: budget };
  };
  const listed = new Set<string>();
  let startCursor: string | null = null;
  try {
    // Adopted only after its scope checks out: a foreign state's ledger is never recorded.
    const loaded = await ports.store.load(target, input.day);
    if (loaded.tenantId !== target.tenantId || loaded.sourceId !== target.sourceId) throw new CollectionError("invalid_output");
    state = loaded;
    cursor = state.cursor;
    startCursor = state.cursor;
    const visited = new Set<string | null>();
    for (let pageIndex = 0; pageIndex < ports.limits.maxPages; pageIndex++) {
      if (visited.has(cursor)) throw new CollectionError("invalid_output");
      visited.add(cursor);
      await take();
      const page = await ports.source.list(target, cursor);
      for (const header of page.items) { discovered.add(header.itemId); listed.add(header.itemId); }
      for (const header of page.items) {
        await take();
        const raw = await ports.source.body(target, header); // Always fetch body BEFORE testing ID/revision.
        if (raw.itemId !== header.itemId || raw.bodyFetched !== true || typeof raw.body !== "string"
          || raw.tenantId !== target.tenantId || raw.sourceId !== target.sourceId || raw.courseKey !== target.courseKey)
          throw new CollectionError("invalid_output");
        bodies.add(raw.itemId);
        const contentHash = await rawContentHash(raw);
        // The item's ledger entries are its revision chain. The body is unchanged exactly
        // when the latest entry is this content minted on its own parent; anything else —
        // a body returning to an earlier state included — is a new revision on the latest.
        const chain = state!.seenIds.filter(r => r.itemId === raw.itemId).map(r => r.revisionId);
        const latest = chain.at(-1) ?? null;
        const seen = latest !== null && latest === await revisionIdOf(chain.at(-2) ?? null, contentHash);
        const artifact: Artifact<RawItem> = {
          schemaVersion: "1", tenantId: target.tenantId,
          artifactId: `${ports.artifactNamespace ? ports.artifactNamespace + "/" : ""}raw/${encodeURIComponent(target.sourceId)}/${encodeURIComponent(raw.itemId)}`,
          revisionId: seen ? latest : await revisionIdOf(latest, contentHash), kind: "RawItem", courseKey: target.courseKey,
          ...(raw.weekKey ? { weekKey: raw.weekKey } : {}), observedAt: ports.now(), contentHash,
          provenance: { state: "original", sourceLocator: raw.sourceLocator }, state: "complete",
          producer: { pluginId: "lms-watch", version: "1.0.0", runId: input.roundId, release: ports.release },
          inputRefs: [], evidenceRefs: [], data: raw,
        };
        if (!seen) {
          if (await ports.store.commitRaw(target, artifact)) fresh.push(artifactRef(artifact));
          state = { ...state!, seenIds: [...state!.seenIds, { itemId: raw.itemId, revisionId: artifact.revisionId }] };
        }
        // Only this body was fetched with the active source. A prior snapshot and its carried references prove no access.
        await ports.observedOriginal?.(artifact);
        refs.push(artifactRef(artifact));
      }
      // On a body failure we never reach this point: retry repeats the page, retaining committed items.
      await ports.store.checkpointCursor(target, page.nextCursor);
      cursor = page.nextCursor;
      if (cursor === null) { complete = true; break; } // Next fresh round scans from the beginning, applying seen revisions.
    }
    if (!complete) throw new CollectionError("page_limit_reached");
  } catch (error) { fault = error instanceof CollectionError ? error.code : "source_unavailable"; }
  return { target, status: complete ? "collected" : fault === "reauth_required" ? "awaiting-auth" : "failed",
    ...(fault ? { fault } : {}), snapshot: { cursor,
      // No readable state: carry the continued round's ledger forward and say so, rather
      // than storing an empty ledger the next diff would read as "everything is new".
      seenIds: state?.seenIds ?? previous?.snapshot.seenIds ?? [], ...(state ? {} : { seenIdsUnknown: true as const }),
      dailyBudget: state?.dailyBudget ?? null,
      discoveredIds: [...discovered], bodyFetchedIds: [...bodies], paginationComplete: complete,
      artifactRefs: uniqueRefs(refs), newRevisionRefs: uniqueRefs(fresh),
      // Only a scan that began at the start of the list and finished it evidences the
      // course's current contents; a resumed or partial scan must not ground removals.
      completeScanIds: complete && startCursor === null ? [...listed].sort() : null } };
}

async function coursePool(targets: readonly CourseTarget[], input: CollectionRound, ports: CollectionPorts,
  previous: readonly CourseResult[]): Promise<CourseResult[]> {
  const results: CourseResult[] = new Array(targets.length), busy = { canvas: 0, learningx: 0 };
  const pending = targets.map((_, i) => i);
  // Earliest eligible target wins; output order is the frozen target order, never completion order.
  await new Promise<void>((resolve, reject) => {
    let active = 0;
    const pump = (): void => {
      if (!pending.length && active === 0) { resolve(); return; }
      while (active < ports.limits.concurrency) {
        const offset = pending.findIndex(i => busy[targets[i]!.service] < ports.limits.perService[targets[i]!.service]);
        if (offset < 0) break;
        const index = pending.splice(offset, 1)[0]!, target = targets[index]!;
        busy[target.service]++; active++;
        void collectCourse(target, input, ports, previous.find(r => targetKey(r.target) === targetKey(target)))
          .then(result => { results[index] = result; busy[target.service]--; active--; pump(); }, reject);
      }
    };
    pump();
  });
  return results;
}
export async function collectRound(input: CollectionRound, ports: CollectionPorts): Promise<Artifact<CollectionSnapshot>> {
  if (!ports.release) throw new Error("trusted runtime release required");
  const targets = Object.freeze(input.targetCourses.map(t => Object.freeze({ ...t })));
  if (!targets.length || targets.some(t => t.tenantId !== input.tenantId))
    throw new Error("fixed target set must be non-empty and tenant-owned");
  // One bad binding fails only itself: targets sharing a courseKey or a sourceId (one
  // sync state, two courses) are reported failed per course and never read; the rest run.
  const shared = (key: (t: CourseTarget) => string): ((t: CourseTarget) => boolean) => {
    const count = new Map<string, number>();
    for (const t of targets) count.set(key(t), (count.get(key(t)) ?? 0) + 1);
    return t => count.get(key(t))! > 1;
  };
  const sharedCourse = shared(t => t.courseKey), sharedSource = shared(t => t.sourceId);
  const conflicted = targets.filter(t => sharedCourse(t) || sharedSource(t));
  const runnable = targets.filter(t => !conflicted.includes(t));
  if ([ports.limits.concurrency, ports.limits.maxPages, ...Object.values(ports.limits.perService)]
    .some(n => !Number.isSafeInteger(n) || n < 1)) throw new Error("positive finite pool/page limits required");
  // The prior round is server-side state: loaded by reference inside the tenant scope, never taken from the request.
  let prior: Artifact<CollectionSnapshot> | undefined;
  if (input.previousRoundId !== undefined) {
    const stored = await ports.store.loadSnapshot(input.tenantId, input.previousRoundId);
    if (!stored || stored.tenantId !== input.tenantId || stored.data.roundId !== input.previousRoundId)
      throw new Error("previous round is not stored for this tenant");
    prior = stored;
  }
  if (prior && [...prior.inputRefs, ...prior.evidenceRefs,
    ...prior.data.results.flatMap(r => [...r.snapshot.artifactRefs, ...r.snapshot.newRevisionRefs])]
    .some(ref => ref.tenantId !== input.tenantId)) throw new Error("prior snapshot tenant mismatch");
  if (prior && (prior.tenantId !== input.tenantId
    || JSON.stringify(prior.data.targetCourses.map(targetKey)) !== JSON.stringify(targets.map(targetKey))))
    throw new Error("retry cannot change the fixed target set");
  const old = prior ? reconcileResults(targets, prior.data.results) : [];
  const resume = new Set(input.resumeCourseKeys ?? []);
  if (input.mode === "resume-auth" && (!prior || !resume.size
    || [...resume].some(key => !old.some(r => r.target.courseKey === key && r.status === "awaiting-auth"))))
    throw new Error("auth resume must name prior awaiting-auth courses");
  if (input.mode !== "resume-auth" && resume.size) throw new Error("auth resume requires explicit user action");
  const selected = prior ? runnable.filter(t => input.mode === "resume-auth" ? resume.has(t.courseKey)
    : old.find(r => targetKey(r.target) === targetKey(t))!.status === "failed") : runnable;
  const changed = await coursePool(selected, input, ports, old);
  const selectedKeys = new Set(selected.map(targetKey));
  const refused: CourseResult[] = prior ? [] : conflicted.map(target =>
    ({ target, status: "failed", fault: "conflicting_target", snapshot: emptySnapshot() }));
  // U94: a course this continuation did not select is carried over unread, and marked so.
  const results = reconcileResults(targets,
    [...old.filter(r => !selectedKeys.has(targetKey(r.target))).map(r => ({ ...r, snapshot: { ...r.snapshot, carriedOver: true as const } })),
      ...changed, ...refused]);
  const status = results.every(r => r.status === "collected") ? "collected"
    : results.every(r => r.status === "awaiting-auth") ? "awaiting-auth"
    : results.every(r => r.status === "failed" && !r.snapshot.artifactRefs.length) ? "failed" : "partial";
  const data: CollectionSnapshot = { roundId: input.roundId, ...(prior ? { previousRoundId: prior.data.roundId } : {}),
    targetCourses: targets, results, status };
  const refs = uniqueRefs(results.flatMap(r => r.snapshot.artifactRefs));
  const contentHash = await hashValue(data);
  const artifact: Artifact<CollectionSnapshot> = { schemaVersion: "1", tenantId: input.tenantId,
    artifactId: `${ports.artifactNamespace ? ports.artifactNamespace + "/" : ""}collection/${encodeURIComponent(input.roundId)}`, revisionId: contentHash, kind: "CollectionSnapshot",
    observedAt: ports.now(), contentHash, provenance: { state: "derived", method: "fixed-target reconciliation" },
    state: status === "collected" ? "complete" : status === "failed" ? "failed" : "partial",
    producer: { pluginId: "lms-watch", version: "1.0.0", runId: input.roundId, release: ports.release }, inputRefs: refs,
    evidenceRefs: refs.map(ref => ({ ...ref, anchor: { kind: "body" } })), data };
  await ports.store.saveSnapshot(artifact);
  return artifact;
}
