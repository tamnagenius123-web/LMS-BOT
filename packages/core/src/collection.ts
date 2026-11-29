import { artifactRef, refKey } from "../../contracts/src/artifacts.js";
import type { Artifact, ArtifactRef } from "../../contracts/src/artifacts.js";
import type { CollectionFault, CollectionPorts, CollectionRound, CollectionSnapshot, CourseResult,
  CourseSnapshot, CourseTarget, RawItem, SourceSyncState } from "../../contracts/src/collection.js";

export class CollectionError extends Error {
  constructor(readonly code: CollectionFault) { super(code); }
}
export async function hashValue(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(v => v.toString(16).padStart(2, "0")).join("");
}
const uniqueRefs = (refs: readonly ArtifactRef[]): ArtifactRef[] => [...new Map(refs.map(r => [refKey(r), r])).values()];
const emptySnapshot = (): CourseSnapshot => ({ cursor: null, seenIds: [], dailyBudget: null,
  discoveredIds: [], bodyFetchedIds: [], paginationComplete: false, artifactRefs: [], newRevisionRefs: [] });
const targetKey = (t: CourseTarget): string => JSON.stringify([t.tenantId, t.courseKey, t.sourceId, t.service]);
export function reconcileResults(targets: readonly CourseTarget[], results: readonly CourseResult[]): CourseResult[] {
  return targets.map(target => {
    const matches = results.filter(r => targetKey(r.target) === targetKey(target));
    return matches.length === 1 ? matches[0]! : { target, status: "failed", fault: "invalid_output", snapshot: emptySnapshot() };
  });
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
  try {
    state = await ports.store.load(target, input.day);
    if (state.tenantId !== target.tenantId || state.sourceId !== target.sourceId) throw new CollectionError("invalid_output");
    cursor = state.cursor;
    const visited = new Set<string | null>();
    for (let pageIndex = 0; pageIndex < ports.limits.maxPages; pageIndex++) {
      if (visited.has(cursor)) throw new CollectionError("invalid_output");
      visited.add(cursor);
      await take();
      const page = await ports.source.list(target, cursor);
      for (const header of page.items) discovered.add(header.itemId);
      for (const header of page.items) {
        await take();
        const raw = await ports.source.body(target, header); // Always fetch body BEFORE testing ID/revision.
        if (raw.itemId !== header.itemId || raw.bodyFetched !== true || typeof raw.body !== "string"
          || raw.tenantId !== target.tenantId || raw.sourceId !== target.sourceId || raw.courseKey !== target.courseKey)
          throw new CollectionError("invalid_output");
        bodies.add(raw.itemId);
        const contentHash = await hashValue([raw.itemId, raw.modifiedAt, raw.kind, raw.title, raw.body,
          raw.sourceLocator, raw.weekKey ?? null, raw.attachments.map(a => [a.name, a.sourceLocator])]);
        const artifact: Artifact<RawItem> = {
          schemaVersion: "1", tenantId: target.tenantId,
          artifactId: `raw/${encodeURIComponent(target.sourceId)}/${encodeURIComponent(raw.itemId)}`,
          revisionId: contentHash, kind: "RawItem", courseKey: target.courseKey,
          ...(raw.weekKey ? { weekKey: raw.weekKey } : {}), observedAt: ports.now(), contentHash,
          provenance: { state: "original", sourceLocator: raw.sourceLocator }, state: "complete",
          producer: { pluginId: "lms-watch", version: "1.0.0", runId: input.roundId, release: ports.release },
          inputRefs: [], evidenceRefs: [], data: raw,
        };
        const seen = state!.seenIds.some(r => r.itemId === raw.itemId && r.revisionId === artifact.revisionId);
        if (!seen) {
          if (await ports.store.commitRaw(target, artifact)) fresh.push(artifactRef(artifact));
          state = { ...state!, seenIds: [...state!.seenIds, { itemId: raw.itemId, revisionId: artifact.revisionId }] };
        }
        refs.push(artifactRef(artifact));
      }
      // On a body failure we never reach this point: retry repeats the page, retaining committed items.
      await ports.store.checkpointCursor(target, page.nextCursor);
      cursor = page.nextCursor;
      if (cursor === null) { complete = true; break; } // Next fresh round scans from the beginning, applying seen revisions.
    }
    if (!complete) throw new CollectionError("source_unavailable");
  } catch (error) { fault = error instanceof CollectionError ? error.code : "source_unavailable"; }
  return { target, status: complete ? "collected" : fault === "reauth_required" ? "awaiting-auth" : "failed",
    ...(fault ? { fault } : {}), snapshot: { cursor, seenIds: state?.seenIds ?? [], dailyBudget: state?.dailyBudget ?? null,
      discoveredIds: [...discovered], bodyFetchedIds: [...bodies], paginationComplete: complete,
      artifactRefs: uniqueRefs(refs), newRevisionRefs: uniqueRefs(fresh) } };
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
  if (!targets.length || targets.some(t => t.tenantId !== input.tenantId)
    || new Set(targets.map(t => t.courseKey)).size !== targets.length
    || new Set(targets.map(t => t.sourceId)).size !== targets.length)
    throw new Error("fixed target set must have unique, tenant-owned courses/sources");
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
  const selected = prior ? targets.filter(t => input.mode === "resume-auth" ? resume.has(t.courseKey)
    : old.find(r => targetKey(r.target) === targetKey(t))!.status === "failed") : targets;
  const changed = await coursePool(selected, input, ports, old);
  const selectedKeys = new Set(selected.map(targetKey));
  const results = reconcileResults(targets, [...old.filter(r => !selectedKeys.has(targetKey(r.target))), ...changed]);
  const status = results.every(r => r.status === "collected") ? "collected"
    : results.every(r => r.status === "awaiting-auth") ? "awaiting-auth"
    : results.every(r => r.status === "failed" && !r.snapshot.artifactRefs.length) ? "failed" : "partial";
  const data: CollectionSnapshot = { roundId: input.roundId, ...(prior ? { previousRoundId: prior.data.roundId } : {}),
    targetCourses: targets, results, status };
  const refs = uniqueRefs(results.flatMap(r => r.snapshot.artifactRefs));
  const contentHash = await hashValue(data);
  const artifact: Artifact<CollectionSnapshot> = { schemaVersion: "1", tenantId: input.tenantId,
    artifactId: `collection/${encodeURIComponent(input.roundId)}`, revisionId: contentHash, kind: "CollectionSnapshot",
    observedAt: ports.now(), contentHash, provenance: { state: "derived", method: "fixed-target reconciliation" },
    state: status === "collected" ? "complete" : status === "failed" ? "failed" : "partial",
    producer: { pluginId: "lms-watch", version: "1.0.0", runId: input.roundId, release: ports.release }, inputRefs: refs,
    evidenceRefs: refs.map(ref => ({ ...ref, anchor: { kind: "body" } })), data };
  await ports.store.saveSnapshot(artifact);
  return artifact;
}
