import { z } from "zod";
import { unreadableBodyKind } from "../../../packages/core/src/html-text.js";
import { refKey, type ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import { studentInboxIntentSchema, studentInboxSchema, type StudentInbox } from "../../../packages/contracts/src/student-inbox.js";
import { parseStudentCollectionResult } from "../../../packages/contracts/src/student-collection-result.js";
import { timetableCourseKeySchema, timetableTermFromKey } from "../../../packages/contracts/src/timetable.js";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { diffRounds, hashValue } from "../../../packages/core/src/collection.js";
import { collectionNamespace } from "../../../packages/vault/src/collection-store.js";
import { ObservedNotebookOriginals } from "../../../packages/vault/src/learner-memory/notebook-originals.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { r2ObjectStore, type R2BucketLike } from "../../collector/src/r2-object-store.js";
import { TimetableStore } from "../../collector/src/timetable.js";
import { readStoredNoticeClassification } from "../../digest/src/notice-classification.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";
import { readBoundCourseSources } from "./course-notices.js";
import { mayManageOwnStudentMemory, type StudentConnectionEnv } from "./student-connection.js";
import type { GatewayEnv as OverviewEnv } from "./student-overview.js";
import { readInboxSnapshot } from "./student-inbox-snapshot.js";
import { readStudentLectureNotices } from "./student-lecture-notices.js";

const reply = (body: unknown, status: number) => Response.json(body, { status, headers: { "cache-control": "private, no-store" } });
class Unavailable extends Error { constructor(readonly status: number) { super("inbox unavailable"); } }
const enrollment = z.object({ tenantId: z.string(), userId: z.string(), status: z.string(),
  courses: z.array(z.object({ id: timetableCourseKeySchema })).max(200) });
const position = z.strictObject({ version: z.literal("student-inbox-v1"), scope: z.string().regex(/^[a-f0-9]{64}$/),
  offset: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER) });
function decodeCursor(value: string | undefined, scope: string, size: number): number {
  if (value === undefined) return 0;
  let raw: unknown;
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) throw Error();
    raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(
      Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0))));
  } catch { throw new Unavailable(400); }
  const read = position.safeParse(raw);
  // Other well-formed cursor families cannot be reused on the round reader.
  if (!read.success || read.data.scope !== scope || read.data.offset >= size) throw new Unavailable(409);
  return read.data.offset;
}
function encodeCursor(offset: number, scope: string): string {
  return btoa(JSON.stringify({ version: "student-inbox-v1", scope, offset }))
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** Reads exact revisions from the latest receipted round and can resume previously admitted classification. */
export async function handleStudentInbox(request: Request, bucket: R2BucketLike | undefined,
  sessions: BrowserAuthEnv["APP_SESSIONS"], audit: AuditPort | undefined,
  overview: OverviewEnv["STUDENT_OVERVIEW"], connections: StudentConnectionEnv["STUDENT_CONNECTION"],
  resume?: (owner: { tenantId: string; userId: string }, authorize: () => Promise<void>) => Promise<void>): Promise<Response> {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin) return reply({}, 403);
  const token = sessionCookie(request);
  if (!token) return reply({}, 401);
  if (!sessions) return reply({}, 503);
  try {
    const auth = await readAppSession(token, sessions);
    if (!auth) return reply({}, 401);
    if (!mayManageOwnStudentMemory(auth) || !auth.enabledCapabilities.includes("read-source")) return reply({}, 403);
    const parsed = studentInboxIntentSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return reply({}, 400);
    if (!bucket || !audit || !overview || !connections) return reply({}, 503);
    const intent = parsed.data, owner = { tenantId: auth.tenantId, userId: auth.userId };
    const authorize = async () => {
      const current = await readAppSession(token, sessions);
      if (!current || current.tenantId !== owner.tenantId || current.userId !== owner.userId ||
        !mayManageOwnStudentMemory(current) || !current.enabledCapabilities.includes("read-source")) throw new AuthorityChanged();
    };
    const actionId = "student.inbox.recent";
    const admission = await dispatchAction(auth, { actionId, pluginId: "student-inbox", tenantId: owner.tenantId,
      requestId: "student-inbox:" + await hashValue([owner.userId, intent.requestId]), resourceRefs: [], input: intent }, {
      id: actionId, capabilities: ["read-source"], manifest: { id: "student-inbox", version: "1", contractVersion: "1",
        capabilities: ["read-source"], inputs: ["StudentInboxIntent"], outputs: ["AccessResult"], stages: {} },
      inputTenant: () => owner.tenantId, inputUser: () => owner.userId,
      validateInput: (value): value is typeof intent => value === intent, nonReplayable: true, execute: authorize,
    }, audit, () => new Date().toISOString());
    if (!admission.ok) return reply({}, admission.code === "permission_denied" ? 403 : admission.code === "request_conflict" ? 409 : 503);
    await authorize();
    const connection = await connections.connectionStatus(owner.tenantId, owner.userId);
    const receipt = parseStudentCollectionResult(connection.record?.collectionResult);
    // Old receipts cannot establish whether an absent baseline means first collection or missing metadata.
    if (!receipt || !receipt.sequence || !receipt.startedAt || !receipt.finishedAt ||
      receipt.courses.some(c => c.added === undefined || c.changed === undefined) || !Number.isSafeInteger(connection.generation))
      throw new Unavailable(409);
    const namespace = await collectionNamespace(owner);
    if (receipt.snapshotRef.tenantId !== owner.tenantId || receipt.snapshotRef.artifactId !==
      `${namespace}/collection/${encodeURIComponent(receipt.roundId)}`) throw new Unavailable(404);
    const objects = r2ObjectStore(bucket), vault = new VaultStore(objects);
    const originals = new ObservedNotebookOriginals(objects, vault);
    const snapshot = await readInboxSnapshot(vault, owner, receipt.snapshotRef);
    if (!snapshot) throw new Unavailable(404);
    if (snapshot.data.roundId !== receipt.roundId || snapshot.data.status !== receipt.status ||
      JSON.stringify(snapshot.data.results.map(r => [r.target.courseKey, r.status, r.fault])) !==
      JSON.stringify(receipt.courses.map(c => [c.courseKey, c.status, c.fault]))) throw new Unavailable(409);
    const baselineHead = receipt.baselineRoundId
      ? await vault.readHead(owner.tenantId, `${namespace}/collection/${encodeURIComponent(receipt.baselineRoundId)}`) : null;
    if (receipt.baselineRoundId && (!baselineHead || receipt.baselineRoundId === receipt.roundId)) throw new Unavailable(409);
    const baseline = baselineHead ? await readInboxSnapshot(vault, owner, baselineHead) : null;
    if (baselineHead && !baseline) throw new Unavailable(409);
    const diff = diffRounds(baseline?.data ?? null, snapshot.data);
    const timetables = new TimetableStore(vault, { now: () => new Date().toISOString(), release: "student-inbox" });
    const readScope = async () => {
      await authorize();
      const raw = await overview.readOverview(owner.tenantId, owner.userId);
      if (raw === null) throw new Unavailable(409);
      const view = enrollment.parse(raw);
      if (view.tenantId !== owner.tenantId || view.userId !== owner.userId) throw new AuthorityChanged();
      if (view.status !== "ready") throw new Unavailable(409);
      const ids = view.courses.map(c => c.id);
      if (new Set(ids).size !== ids.length) throw new Unavailable(503);
      const scopes = [];
      for (const term of [...new Set(ids.map(id => timetableTermFromKey(id)!))].sort()) {
        const scope = await timetables.collectionScope({ ...owner, term });
        if (!scope) throw new Unavailable(409);
        scopes.push(scope);
      }
      const targets = scopes.flatMap(s => s.targets);
      for (const result of snapshot.data.results) {
        // U90: a course dropped from the timetable since the stored round (수강정정) is left out of 수집함; it does
        // not make the stored round unreadable. A course still listed must still be bound exactly as stored.
        if (!ids.includes(result.target.courseKey)) continue;
        if (!targets.some(t => t.tenantId === result.target.tenantId && t.courseKey === result.target.courseKey &&
          t.sourceId === result.target.sourceId && t.service === result.target.service)) throw new Unavailable(409);
      }
      return { ids, fingerprint: await hashValue([ids, scopes]) };
    };
    const scope = await readScope();
    // Pre-U54 tabs explicitly ask for plain JSON and strictly parse every row.
    // Profiled tabs and callers accepting any representation get the current shape.
    const legacy = request.headers.get("accept")?.trim().toLowerCase() === "application/json";
    const cursorScope = await hashValue([legacy ? "student-inbox-v1" : "student-inbox-v2", owner, connection.generation, receipt,
      baselineHead && refKey(baselineHead), scope.fingerprint]);
    const courses: StudentInbox["courses"] = scope.ids.map(courseKey => ({ courseKey, state: "unknown", items: [], removals: "unknown" }));
    const candidates: { courseKey: string; ref: ArtifactRef; removed: boolean }[] = [];
    for (const [index, result] of snapshot.data.results.entries()) {
      const change = diff.courses[index]!, counted = receipt.courses[index]!;
      const unknown = !!change.notDiffable;
      if (counted.added !== (unknown ? null : change.added.length) || counted.changed !== (unknown ? null : change.changed.length))
        throw new Unavailable(409);
      if (!scope.ids.includes(result.target.courseKey)) continue;   // U90: dropped since this round
      if (result.status !== "collected" || unknown) continue;
      const course = courses.find(c => c.courseKey === result.target.courseKey)!;
      course.state = "known";
      if (change.removed !== null) course.removals = "known";
      const ids = new Set([...change.added, ...change.changed.map(c => c.itemId)]);
      // A school page may repeat an item after its body changed during this round.
      // Match diffRounds' last recorded revision instead of attempting to open superseded heads.
      const latestRevisions = new Map(result.snapshot.seenIds.map(s => [s.itemId, s.revisionId]));
      const fresh = new Set([...latestRevisions].filter(([itemId]) => ids.has(itemId)).map(([itemId, revisionId]) => refKey({ tenantId: owner.tenantId,
        artifactId: `${namespace}/raw/${encodeURIComponent(result.target.sourceId)}/${encodeURIComponent(itemId)}`, revisionId })));
      for (const ref of result.snapshot.newRevisionRefs) if (fresh.has(refKey(ref))) candidates.push({ courseKey: result.target.courseKey, ref, removed: false });
      // Old clients have no removed marker. Never present a deletion as a new item.
      if (legacy) continue;
      // U57: a removal is the last revision the ledger recorded for an item a complete scan no longer lists.
      // That stored revision stays the evidence; nothing is deleted.
      const priorResult = baseline?.data.results.find(r => r.target.courseKey === result.target.courseKey);
      const prior = new Map((priorResult?.snapshot.seenIds ?? []).map(s => [s.itemId, s.revisionId]));
      for (const itemId of change.removed ?? []) {
        // U129: a revision read from the baseline's ledger lives under the baseline's own source.
        const current = latestRevisions.get(itemId), revisionId = current ?? prior.get(itemId);
        if (revisionId === undefined) throw new Unavailable(409);
        const sourceId = current !== undefined ? result.target.sourceId : priorResult!.target.sourceId;
        candidates.push({ courseKey: result.target.courseKey, removed: true, ref: { tenantId: owner.tenantId, revisionId,
          artifactId: `${namespace}/raw/${encodeURIComponent(sourceId)}/${encodeURIComponent(itemId)}` } });
      }
    }
    const start = decodeCursor(intent.cursor, cursorScope, candidates.length), end = Math.min(start + 16, candidates.length);
    const authorizeRound = async () => {
      if ((await readScope()).fingerprint !== scope.fingerprint) throw new Unavailable(409);
      if (baselineHead && await vault.headRevision(owner.tenantId, baselineHead.artifactId) !== baselineHead.revisionId) throw new Unavailable(409);
      const latest = await connections.connectionStatus(owner.tenantId, owner.userId);
      if (latest.generation !== connection.generation || JSON.stringify(latest.record?.collectionResult) !== JSON.stringify(connection.record?.collectionResult))
        throw new Unavailable(409);
      await authorize();
    };
    if (resume) {
      await authorizeRound();
      try { await resume(owner, authorizeRound); } catch { /* Stored inbox items remain readable when classification is unavailable. */ }
    }
    // Fixed-size work over exact new revisions, never a tenant-wide head listing.
    for (const { courseKey, ref, removed } of candidates.slice(start, end)) {
      const response = await readBoundCourseSources(owner, bucket, overview,
        { action: "read", requestId: intent.requestId, courseKey, artifactId: ref.artifactId, revisionId: ref.revisionId }, authorize,
        undefined, async source => source.data.kind === "notice" || source.data.kind === "assignment"
          ? { kind: source.data.kind, title: source.data.title, modifiedAt: source.data.modifiedAt,
            ...(!removed && source.data.kind === "assignment" && typeof source.data.dueAt === "string" ? { dueAt: source.data.dueAt } : {}),
            artifactId: source.artifactId, revisionId: source.revisionId,
            ...unreadableBodyKind(source.data.body) ? { unreadable: unreadableBodyKind(source.data.body) } : {},
            ...removed ? { classification: null, removed: true }
              : { classification: await readStoredNoticeClassification(vault, owner, source, source.data.body) } } : { skipped: true });
      if (response.status !== 200) throw new Unavailable(response.status);
      const item = await response.json();
      if (!item.skipped) courses.find(c => c.courseKey === courseKey)!.items.push(item);
    }
    const comparisons = await readStudentLectureNotices({ bucket, owner, overview, authorize,
      cursor: intent.comparisonCursor, generation: connection.generation, receipt: async () => {
        const value = await connections.connectionStatus(owner.tenantId, owner.userId);
        return value.generation === connection.generation ? parseStudentCollectionResult(value.record?.collectionResult) : null;
      } });
    await authorizeRound();
    const lectureComparisons = await comparisons.fence() ? comparisons.page : { items: [], cursor: null, state: "unavailable" };
    // Earlier items must survive the later items and receipt/binding reads too. This is a final
    // disclosure fence, not a transaction across R2 and the session authority.
    await Promise.all(candidates.slice(start, end).map(async ({ ref }) => {
      if (!await originals.readObserved(owner, ref) || await vault.headRevision(owner.tenantId, ref.artifactId) !== ref.revisionId)
        throw new Unavailable(404);
    }));
    await authorize();
    const page = studentInboxSchema.parse({ roundId: receipt.roundId, sequence: receipt.sequence,
      baseline: !receipt.baselineRoundId, courses, cursor: end < candidates.length ? encodeCursor(end, cursorScope) : null, lectureComparisons });
    if (!legacy) return reply(page, 200);
    return reply({ ...page, courses: page.courses.map(({ courseKey, state, items }) => ({
      courseKey, state, items: items.map(({ artifactId, revisionId, title, kind, modifiedAt, classification }) => ({
        artifactId, revisionId, title, kind, modifiedAt,
        classification: classification?.categories.some(c => c.kind === "assignment-cancellation") ? null : classification,
      })),
    })) }, 200);
  } catch (error) {
    return reply({}, error instanceof AuthorityChanged ? 403 : error instanceof Unavailable ? error.status : 503);
  }
}
