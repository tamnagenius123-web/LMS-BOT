import test from "node:test";
import assert from "node:assert/strict";
import { artifactRef, assertEvidencePack, refKey } from "../packages/contracts/src/artifacts.js";
import type { Artifact, EvidencePack } from "../packages/contracts/src/artifacts.js";
import type { AuditRecord } from "../packages/contracts/src/gateway.js";
import type { CollectionPorts, CollectionRound, CollectionSnapshot, CollectionStore, CourseTarget, ItemHeader,
  RawItem, SourceSyncState } from "../packages/contracts/src/collection.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { collectRound, CollectionError, diffRounds, reconcileResults } from "../packages/core/src/collection.js";
import { lmsWatchAction } from "../packages/core/src/plugins/lms-watch.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SessionStore } from "../workers/collector/src/session.js";
import { createCanvasSource } from "../workers/collector/src/canvas-source.js";
import { RULES, rawOf } from "./canvas-raw.js";

// Ported from docs/design/demo-snippets/tests/lms-watch.test.ts so the ported collection logic is covered.
// Synthetic fixtures only — no real tenant, course, or account identifiers.
const now = (): string => "2026-01-01T00:00:00Z", day = "2026-01-01";
const target = (courseKey: string, service: CourseTarget["service"] = "canvas"): CourseTarget =>
  ({ tenantId: "synthetic-a", courseKey, sourceId: `${service}/${courseKey}`, service });
const header = (itemId = "item-1"): ItemHeader => ({ itemId, modifiedAt: now(), kind: "notice" });
const body = (t: CourseTarget, h: ItemHeader, text = "Synthetic class notice"): RawItem =>
  ({ ...h, tenantId: t.tenantId, courseKey: t.courseKey, sourceId: t.sourceId, body: text,
    title: "Fixture", sourceLocator: `fixture://${t.sourceId}/${h.itemId}`, bodyFetched: true, weekKey: "w1", attachments: [] });

// Explicit synthetic fixture, NOT the SQLite/R2 implementation or a durability claim.
class SyntheticStore implements CollectionStore {
  states = new Map<string, SourceSyncState>(); raw = new Map<string, Artifact<RawItem>>();
  snapshots: Artifact<CollectionSnapshot>[] = []; events: string[] = [];
  constructor(readonly limit = 50) {}
  check(t: CourseTarget): void { assert.equal(t.tenantId, "synthetic-a"); }
  async load(t: CourseTarget, date: string): Promise<SourceSyncState> {
    this.check(t);
    let state = this.states.get(t.sourceId);
    if (!state) {
      state = { tenantId: t.tenantId, sourceId: t.sourceId, cursor: null, seenIds: [],
        dailyBudget: { day: date, requestLimit: this.limit, requestsUsed: 0 } };
      this.states.set(t.sourceId, state);
    }
    return structuredClone(state);
  }
  async consumeRequest(t: CourseTarget, date: string) {
    const state = await this.load(t, date), budget = state.dailyBudget;
    if (budget.requestsUsed >= budget.requestLimit) return null;
    state.dailyBudget = { ...budget, requestsUsed: budget.requestsUsed + 1 };
    this.states.set(t.sourceId, state); return structuredClone(state.dailyBudget);
  }
  async commitRaw(t: CourseTarget, artifact: Artifact<RawItem>): Promise<boolean> {
    this.check(t); assert.equal(artifact.tenantId, t.tenantId); assert.equal(artifact.courseKey, t.courseKey);
    const key = refKey(artifact); if (this.raw.has(key)) return false;
    this.raw.set(key, structuredClone(artifact)); this.events.push(`commit:${artifact.data.itemId}`);
    const state = this.states.get(t.sourceId)!;
    state.seenIds = [...state.seenIds, { itemId: artifact.data.itemId, revisionId: artifact.revisionId }];
    return true;
  }
  async checkpointCursor(t: CourseTarget, cursor: string | null): Promise<void> {
    this.check(t); this.states.get(t.sourceId)!.cursor = cursor;
  }
  async saveSnapshot(snapshot: Artifact<CollectionSnapshot>): Promise<void> {
    assert.equal(snapshot.tenantId, "synthetic-a");
    for (const ref of [...snapshot.inputRefs, ...snapshot.evidenceRefs]) {
      assert.equal(ref.tenantId, snapshot.tenantId); assert.ok(this.raw.has(refKey(ref)));
    }
    this.snapshots.push(structuredClone(snapshot));
  }
  async loadSnapshot(tenantId: string, roundId: string): Promise<Artifact<CollectionSnapshot> | null> {
    const found = [...this.snapshots].reverse().find(s => s.tenantId === tenantId && s.data.roundId === roundId);
    return found ? structuredClone(found) : null;
  }
}
function fixture(store = new SyntheticStore()): CollectionPorts & { store: SyntheticStore } {
  return { store, now, release: "synthetic-release", limits: { concurrency: 2, perService: { canvas: 1, learningx: 2 }, maxPages: 4 },
    source: { list: async () => ({ items: [header()], nextCursor: null }), body: async (t, h) => body(t, h) } };
}
const round = (id: string, targets = [target("c1")]) => ({ tenantId: "synthetic-a", roundId: id, day, targetCourses: targets });

test("U19.2 synthetic: expiry pauses collection; the same user's authenticated Canvas read resumes it", async t => {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  let clock = 0;
  const slot = { tenantId: "synthetic-a", userId: "learner-a", service: "canvas" } as const;
  const sessions = new SessionStore(sql, { ttlMs: 10 }, { fingerprint: () => "fixture-fingerprint" }, () => clock);
  const expired = sessions.issue(slot, "fixture-login")!;
  clock = 10;
  assert.equal(sessions.validate(slot, expired.handle).status, "expired");
  const ports = fixture();
  let presented = expired.handle;
  // The fixture owns the external browser's authenticated state separately from the local handle.
  const signedIn = new Set<string>([presented]);
  const reads: string[] = [];
  const authenticated = () => sessions.validate(slot, presented).status === "valid" && signedIn.has(presented);
  ports.source = createCanvasSource({
    async fetchPage() {
      reads.push("GET list");
      return authenticated() ? rawOf({ status: "ok", items: [header("private-item")], nextCursor: null })
        : rawOf({ status: "auth-required" });
    },
    async fetchBody(course, item) {
      reads.push("GET body");
      return authenticated() ? rawOf({ status: "ok", item: body(course, item, "private fixture content") })
        : rawOf({ status: "auth-required" });
    },
  }, RULES);
  const first = await collectRound(round("expired"), ports);
  assert.equal(first.data.results[0]!.fault, "reauth_required");
  assert.equal(first.data.status, "awaiting-auth");
  const automatic = await collectRound({ ...round("retry"), previousRoundId: "expired" }, ports);
  assert.equal(automatic.data.status, "awaiting-auth");
  assert.deepEqual(reads, ["GET list"]);

  const resume = (id: string, previousRoundId: string) => collectRound({
    ...round(id), previousRoundId, mode: "resume-auth", resumeCourseKeys: ["c1"],
  }, ports);
  const peer = sessions.issue({ ...slot, userId: "learner-b" }, "peer-login")!;
  presented = peer.handle;
  signedIn.add(peer.handle);
  assert.equal((await resume("peer", "retry")).data.results[0]!.fault, "reauth_required");

  const renewed = sessions.issue(slot, "fixture-login")!;
  presented = renewed.handle;
  assert.equal((await resume("ui-done", "peer")).data.status, "awaiting-auth");
  assert.equal(ports.store.raw.size, 0);
  signedIn.add(renewed.handle); // The human completed the simulated school login in this session.
  const resumed = await resume("verified", "ui-done");
  assert.equal(resumed.data.status, "collected");
  assert.deepEqual(reads, ["GET list", "GET list", "GET list", "GET list", "GET body"]);
  const stored = ports.store.raw.get(refKey(resumed.data.results[0]!.snapshot.artifactRefs[0]!));
  assert.equal(stored?.data.body, "private fixture content");
});

test("gateway commits audit before dispatch; tenant/capability denials and audit failure cause no source reads", async () => {
  const ports = fixture(); let reads = 0, release!: () => void;
  ports.source.list = async () => { reads++; return { items: [], nextCursor: null }; };
  const records: AuditRecord[] = [], wait = new Promise<void>(resolve => { release = resolve; });
  const auth = { tenantId: "synthetic-a", userId: "presenter", enabledCapabilities: lmsWatchAction(ports).capabilities };
  const request = { tenantId: auth.tenantId, pluginId: "lms-watch", actionId: "lms-watch.collect",
    requestId: "request-1", resourceRefs: [], input: round("r1") };
  const complete = async (): Promise<void> => {};
  const pending = dispatchAction(auth, request, lmsWatchAction(ports),
    { record: async r => { await wait; records.push(r); return null; }, complete }, now);
  assert.equal(reads, 0); release(); assert.equal((await pending).ok, true); assert.equal(records[0]!.outcome, "allowed");
  const audit = { record: async (r: AuditRecord) => { records.push(r); return null; }, complete };
  const cross = await dispatchAction(auth, { ...request, tenantId: "synthetic-b" }, lmsWatchAction(ports), audit, now);
  assert.equal(cross.ok, false); assert.equal(records.at(-1)!.reason, "tenant mismatch");
  const denied = await dispatchAction({ ...auth, enabledCapabilities: [] }, request, lmsWatchAction(ports), audit, now);
  assert.equal(denied.ok, false); assert.equal(records.at(-1)!.outcome, "denied");
  const unavailable = await dispatchAction(auth, request, lmsWatchAction(ports),
    { record: async () => { throw Error("fixture disk"); }, complete }, now);
  assert.equal(unavailable.ok, false); assert.equal(reads, 1);
});

test("the same collection request dispatched twice reads the source once and saves one snapshot", async () => {
  const ports = fixture(); let reads = 0;
  ports.source.list = async () => { reads++; return { items: [], nextCursor: null }; };
  const { sql, close } = nodeSqlitePort();
  try {
    const audit = new SqliteAudit(sql), action = lmsWatchAction(ports);
    const auth = { tenantId: "synthetic-a", userId: "presenter", enabledCapabilities: action.capabilities };
    const request = { tenantId: auth.tenantId, pluginId: "lms-watch", actionId: "lms-watch.collect",
      requestId: "request-1", resourceRefs: [], input: round("r1") };
    const first = await dispatchAction(auth, request, action, audit, now);
    const second = await dispatchAction(auth, request, action, audit, now);
    assert.equal(first.ok, true); assert.deepEqual(second, first);
    assert.equal(reads, 1); assert.equal(ports.store.snapshots.length, 1);
    assert.equal(sql.rows("SELECT COUNT(*) AS n FROM action_audit")[0]!.n, 1);
  } finally { close(); }
});

test("body precedes diff; same revision is idempotent, changed body creates an immutable revision; snapshot readback", async t => {
  const ports = fixture(); let text = "first", bodyReads = 0;
  ports.source.body = async (t, h) => { bodyReads++; ports.store.events.push(`body:${h.itemId}`); return body(t, h, text); };
  const first = await collectRound(round("first"), ports), second = await collectRound(round("second"), ports);
  assert.equal(first.data.status, "collected"); assert.equal(second.data.results[0]!.snapshot.newRevisionRefs.length, 0);
  assert.equal(bodyReads, 2); assert.deepEqual(ports.store.events.slice(0, 2), ["body:item-1", "commit:item-1"]);
  text = "same source modifiedAt, corrected full body";
  const third = await collectRound(round("third"), ports);
  assert.equal(ports.store.raw.size, 2); assert.equal(third.data.results[0]!.snapshot.newRevisionRefs.length, 1);
  assert.equal(new Set([...ports.store.raw.values()].map(a => a.artifactId)).size, 1);
  assert.deepEqual(ports.store.snapshots.at(-1), third);
  assert.equal([...ports.store.raw.values()][0]!.provenance.state, "original");
  assert.equal(third.data.results[0]!.snapshot.dailyBudget!.requestsUsed, 6);
  t.diagnostic(JSON.stringify({ evidence: "synthetic in-memory readback", immutableRevisions: ports.store.raw.size,
    storedSnapshots: ports.store.snapshots.length, status: ports.store.snapshots.at(-1)!.data.status,
    requestUnits: ports.store.states.get(target("c1").sourceId)!.dailyBudget.requestsUsed }));
});

test("U31.1: a title-only edit is a new revision and counts as changed; the stored original carries the new title", async () => {
  const ports = fixture(); let title = "Fixture";
  ports.source.body = async (t, h) => ({ ...body(t, h), title });
  const r1 = (await collectRound(round("r1"), ports)).data;
  assert.equal((await collectRound(round("r1b"), ports)).data.results[0]!.snapshot.newRevisionRefs.length, 0, "unchanged: no revision");
  title = "Fixture (renamed by the school)";
  const r2 = (await collectRound(round("r2"), ports)).data;
  assert.equal(r2.results[0]!.snapshot.newRevisionRefs.length, 1, "a renamed title is a new immutable revision");
  assert.deepEqual(diffRounds(r1, r2).totals, { added: 0, changed: 1, removed: 0 });
  assert.equal([...ports.store.raw.values()].at(-1)!.data.title, "Fixture (renamed by the school)");
});

test("U53: a course the baseline round did not collect is not diffable (no-baseline); a first round still counts", async () => {
  const ports = fixture();
  const r1 = (await collectRound(round("r1"), ports)).data;
  const before = { ...r1, roundId: "r0", targetCourses: [], results: [] } as CollectionSnapshot;
  const course = diffRounds(before, r1).courses[0]!;
  assert.equal(course.notDiffable, "no-baseline");
  assert.deepEqual([course.added, course.changed, course.removed], [[], [], null]);
  assert.equal(diffRounds(before, r1).totals.removed, null);
  assert.ok(diffRounds(null, r1).courses[0]!.added.length > 0, "a first round has no baseline at all and still counts");
  assert.equal(diffRounds(null, r1).courses[0]!.notDiffable, undefined);
});

test("U94: a course a continuation carried over unread is not diffable (not-read), never 0; the next diff from it still works", async () => {
  const ports = fixture();
  const r1 = (await collectRound(round("r1"), ports)).data;
  const failed = { ...r1, roundId: "r1f", status: "partial" as const,
    results: r1.results.map(r => ({ ...r, status: "failed" as const, fault: "source_unavailable" as const })) };
  const carried = { ...r1, roundId: "r2", previousRoundId: "r1f",
    results: r1.results.map(r => ({ ...r, snapshot: { ...r.snapshot, carriedOver: true as const } })) };
  const course = diffRounds(failed, carried).courses[0]!;
  assert.equal(course.notDiffable, "not-read");
  assert.deepEqual([course.added, course.changed, course.removed], [[], [], null]);
  const next = (await collectRound(round("r3"), ports)).data;
  assert.equal(diffRounds(carried, next).courses[0]!.notDiffable, undefined, "a carried round is still a baseline");
});

test("U129: a course whose source changed since the baseline has no baseline (no-baseline), with no removal claimed", async () => {
  const ports = fixture();
  const r1 = (await collectRound(round("r1"), ports)).data;
  const moved = { ...r1, roundId: "r2", results: r1.results.map(r => ({ ...r, target: { ...r.target, sourceId: r.target.sourceId + "-moved" },
    snapshot: { ...r.snapshot, seenIds: [{ itemId: "moved-1", revisionId: "rev-moved-1" }], completeScanIds: ["moved-1"] } })) };
  const course = diffRounds(r1, moved).courses[0]!;
  assert.equal(course.notDiffable, "no-baseline");
  assert.deepEqual([course.added, course.changed, course.removed], [[], [], null]);
  assert.equal(diffRounds(r1, r1).courses[0]!.notDiffable, undefined, "the same source still diffs");
});

test("a body reverting A → B → A is a change, and the next change is reported from the reverted revision", async () => {
  const ports = fixture(); let text = "A", at = Date.now();
  ports.now = () => new Date(at += 1000).toISOString();
  ports.source.body = async (t, h) => body(t, h, text);
  const rounds = [];
  for (const [id, next] of [["r1", "A"], ["r2", "B"], ["r3", "A"], ["r4", "A"], ["r5", "C"]] as const) {
    text = next; rounds.push((await collectRound(round(id), ports)).data);
  }
  const [r1, r2, r3, r4, r5] = rounds as [CollectionSnapshot, CollectionSnapshot, CollectionSnapshot, CollectionSnapshot, CollectionSnapshot];
  const latest = (s: CollectionSnapshot): string => s.results[0]!.snapshot.seenIds.at(-1)!.revisionId;
  // The revert is its own revision: committed, reported as changed from B, and unlike the first A.
  assert.equal(r3.results[0]!.snapshot.newRevisionRefs.length, 1);
  assert.deepEqual(diffRounds(r2, r3).courses[0]!.changed,
    [{ itemId: "item-1", fromRevisionId: latest(r2), toRevisionId: latest(r3) }]);
  assert.equal(new Set([r1, r2, r3].map(latest)).size, 3);
  // An unchanged re-read of the reverted body is not a change.
  assert.equal(r4.results[0]!.snapshot.newRevisionRefs.length, 0);
  assert.equal(diffRounds(r3, r4).totals.changed, 0);
  // The later change to C starts from the revert, not from B.
  assert.deepEqual(diffRounds(r4, r5).courses[0]!.changed,
    [{ itemId: "item-1", fromRevisionId: latest(r3), toRevisionId: latest(r5) }]);
  assert.equal(ports.store.raw.size, 4);
  assert.deepEqual([...ports.store.raw.values()].map(a => a.data.body), ["A", "B", "A", "C"]);
});

test("partial artifacts survive; retry selects failed only; explicit auth resume selects awaiting course; omission never passes", async () => {
  const ports = fixture(), targets = [target("ok"), target("flaky"), target("auth")];
  let broken = true, authenticated = false; const lists: string[] = [];
  ports.source.list = async t => { lists.push(t.courseKey);
    if (t.courseKey === "auth" && !authenticated) throw new CollectionError("reauth_required");
    return { items: t.courseKey === "flaky" ? [header("first"), header("second")] : [header()], nextCursor: null }; };
  ports.source.body = async (t, h) => {
    if (t.courseKey === "flaky" && h.itemId === "second" && broken) throw new CollectionError("source_unavailable");
    return body(t, h); };
  const first = await collectRound(round("partial", targets), ports);
  assert.deepEqual(first.data.results.map(r => r.status), ["collected", "failed", "awaiting-auth"]);
  assert.equal(first.data.results[1]!.snapshot.artifactRefs.length, 1); assert.equal(ports.store.raw.size, 2);
  const contaminated = structuredClone(first);
  contaminated.data.results = contaminated.data.results.map((r, i) => i ? r : { ...r,
    snapshot: { ...r.snapshot, artifactRefs: r.snapshot.artifactRefs.map(ref => ({ ...ref, tenantId: "synthetic-b" })) } });
  contaminated.data.roundId = "contaminated"; ports.store.snapshots.push(contaminated); // bypasses saveSnapshot's checks
  await assert.rejects(collectRound({ ...round("bad-prior", targets), previousRoundId: "contaminated" }, ports), /tenant/);
  broken = false; lists.length = 0;
  const retry = await collectRound({ ...round("retry", targets), previousRoundId: "partial" }, ports);
  assert.deepEqual(lists, ["flaky"]); assert.equal(retry.data.status, "partial"); assert.equal(ports.store.raw.size, 3);
  authenticated = true; lists.length = 0;
  const resumed = await collectRound({ ...round("resumed", targets), previousRoundId: "retry",
    mode: "resume-auth", resumeCourseKeys: ["auth"] }, ports);
  assert.deepEqual(lists, ["auth"]); assert.equal(resumed.data.status, "collected");
  assert.equal(reconcileResults(targets, [resumed.data.results[0]!])[1]!.status, "failed");
});

test("previous comes only from the tenant's stored rounds: forged client bytes and unknown rounds are never trusted", async () => {
  const ports = fixture(); let reads = 0;
  ports.source.list = async () => { reads++; return { items: [], nextCursor: null }; };
  const forgedRef = { tenantId: "synthetic-a", artifactId: "raw/canvas%2Fc1/made-up", revisionId: "made-up" };
  const forged = { tenantId: "synthetic-a", data: { roundId: "forged", targetCourses: [target("c1")], status: "collected",
    results: [{ target: target("c1"), status: "collected", snapshot: { cursor: null, seenIds: [], dailyBudget: null,
      discoveredIds: [], bodyFetchedIds: [], paginationComplete: true, artifactRefs: [forgedRef], newRevisionRefs: [] } }] },
    inputRefs: [], evidenceRefs: [] };
  // Client JSON may carry any extra bytes; a `previous` artifact in the request must have no effect.
  const input = JSON.parse(JSON.stringify({ ...round("after-forgery"), previous: forged })) as CollectionRound;
  const result = await collectRound(input, ports);
  assert.equal(reads, 1); assert.deepEqual(result.inputRefs, []); assert.equal(result.data.previousRoundId, undefined);
  assert.deepEqual(ports.store.snapshots.at(-1)!.data.results[0]!.snapshot.artifactRefs, []);
  // A reference to a round that was never stored for this tenant fails closed before any source read.
  await assert.rejects(collectRound({ ...round("orphan"), previousRoundId: "forged" }, ports), /not stored for this tenant/);
  ports.store.snapshots.push({ ...structuredClone(result), tenantId: "synthetic-b",
    data: { ...result.data, roundId: "other-tenant" } });
  await assert.rejects(collectRound({ ...round("cross"), previousRoundId: "other-tenant" }, ports), /not stored for this tenant/);
  assert.equal(reads, 1);
});

test("deterministic pool respects global and service caps and returns frozen target order", async () => {
  const ports = fixture(), targets = [target("a"), target("b"), target("c", "learningx"), target("d", "learningx")];
  let active = 0, peak = 0; const busy = { canvas: 0, learningx: 0 }, peaks = { canvas: 0, learningx: 0 };
  ports.source.list = async t => {
    active++; peak = Math.max(peak, active); busy[t.service]++; peaks[t.service] = Math.max(peaks[t.service], busy[t.service]);
    await new Promise(resolve => setTimeout(resolve, 1)); active--; busy[t.service]--;
    return { items: [], nextCursor: null };
  };
  const result = await collectRound(round("pool", targets), ports);
  assert.equal(peak, 2); assert.equal(peaks.canvas, 1); assert.ok(peaks.learningx <= 2);
  assert.deepEqual(result.data.results.map(r => r.target.courseKey), ["a", "b", "c", "d"]);
});

test("request cap stops dispatch with partial data; page bound checkpoints continuation; wrong body scope fails", async () => {
  const ports = fixture(new SyntheticStore(2));
  ports.source.list = async () => ({ items: [header("one"), header("two")], nextCursor: null });
  const capped = await collectRound(round("cap"), ports);
  assert.equal(capped.data.results[0]!.fault, "request_budget_exhausted"); assert.equal(ports.store.raw.size, 1);
  assert.equal(capped.data.results[0]!.snapshot.cursor, null); assert.equal(capped.data.results[0]!.snapshot.dailyBudget!.requestsUsed, 2);
  const paged = fixture(); paged.limits.maxPages = 1;
  paged.source.list = async (_t, cursor) => ({ items: [header(cursor ?? "page-one")], nextCursor: cursor ? null : "page-two" });
  const first = await collectRound(round("page1"), paged);
  assert.equal(first.data.results[0]!.snapshot.cursor, "page-two"); assert.equal(first.data.status, "partial");
  assert.equal(first.data.results[0]!.fault, "page_limit_reached"); // the bound, not an outage
  const complete = await collectRound({ ...round("page2"), previousRoundId: "page1" }, paged);
  assert.equal(complete.data.status, "collected"); assert.equal(complete.data.results[0]!.snapshot.artifactRefs.length, 2);
  const wrong = fixture(); wrong.source.body = async (t, h) => ({ ...body(t, h), tenantId: "synthetic-b" });
  const rejected = await collectRound(round("wrong"), wrong);
  assert.equal(rejected.data.results[0]!.fault, "invalid_output"); assert.equal(wrong.store.raw.size, 0);
});

test("course/week evidence pack traces derived and user-confirmed claims to original revision", async () => {
  const ports = fixture(); await collectRound(round("evidence"), ports);
  const original = [...ports.store.raw.values()][0]!, ref = artifactRef(original);
  const media: Artifact<unknown> = { ...original, artifactId: "media/lecture", revisionId: "media-1", kind: "MediaBundle",
    provenance: { state: "original", sourceLocator: "fixture://lecture.mp4" }, data: { durationSeconds: 90 } };
  const transcript: Artifact<unknown> = { ...media, artifactId: "transcript/lecture", revisionId: "transcript-1", kind: "Transcript",
    provenance: { state: "derived", method: "synthetic STT" }, inputRefs: [artifactRef(media)],
    evidenceRefs: [{ ...artifactRef(media), anchor: { kind: "time", startSeconds: 30, endSeconds: 42 } }] };
  const derived: Artifact<unknown> = { ...original, artifactId: "calendar/candidate", revisionId: "derived-1", kind: "CalendarCandidate",
    provenance: { state: "derived", method: "synthetic extraction" }, inputRefs: [ref, artifactRef(transcript)],
    evidenceRefs: [{ ...ref, anchor: { kind: "body" } },
      { ...artifactRef(transcript), anchor: { kind: "time", startSeconds: 30, endSeconds: 42 } }], data: { date: null } };
  const confirmed: Artifact<unknown> = { ...derived, revisionId: "confirmed-1",
    provenance: { state: "user-confirmed", userId: "presenter", confirmedAt: now() }, inputRefs: [artifactRef(derived)] };
  const pack: EvidencePack = { tenantId: "synthetic-a", courseKey: "c1", weekKey: "w1", members: [original, media, transcript, derived, confirmed],
    claims: [{ text: "Synthetic notice exists", provenance: confirmed.provenance,
      evidenceRefs: [{ ...artifactRef(confirmed), anchor: { kind: "body" } }] }] };
  assert.doesNotThrow(() => assertEvidencePack(pack));
  assert.throws(() => assertEvidencePack({ ...pack, tenantId: "synthetic-b" }), /scope/);
  assert.throws(() => assertEvidencePack({ ...pack, members: [derived, confirmed] }), /missing/);
  assert.throws(() => assertEvidencePack({ ...pack, claims: [{ ...pack.claims[0]!,
    evidenceRefs: [{ ...ref, anchor: { kind: "time", startSeconds: 42, endSeconds: 30 } }] }] }), /anchor/);
});

test("targets sharing a source or a course key fail alone as conflicting_target; the rest of the round still collects", async () => {
  const ports = fixture(); const read: string[] = [];
  ports.source.list = async t => { read.push(t.courseKey); return { items: [header(`n-${t.courseKey}`)], nextCursor: null }; };
  const twin: CourseTarget = { ...target("b"), sourceId: target("a").sourceId }; // two sections bound to one source
  const result = await collectRound(round("shared", [target("a"), twin, target("c")]), ports);
  assert.deepEqual(result.data.results.map(r => [r.target.courseKey, r.status, r.fault ?? null]),
    [["a", "failed", "conflicting_target"], ["b", "failed", "conflicting_target"], ["c", "collected", null]]);
  assert.equal(result.data.status, "partial");
  assert.deepEqual(read, ["c"]); // the conflicting pair was never read
  assert.equal(result.data.results[0]!.snapshot.seenIdsUnknown, true);
  // A retry keeps the conflict visible and still does not read the pair.
  const retry = await collectRound({ ...round("shared-2", [target("a"), twin, target("c")]), previousRoundId: "shared" }, ports);
  assert.deepEqual(retry.data.results.map(r => r.fault ?? null), ["conflicting_target", "conflicting_target", null]);
  assert.deepEqual(read, ["c"]);
  const sameKey = await collectRound(round("same-key", [target("d"), { ...target("d"), sourceId: "canvas/other" }]), ports);
  assert.deepEqual(sameKey.data.results.map(r => r.fault), ["conflicting_target", "conflicting_target"]);
});

test("a failed state load carries the continued round's seen ledger forward and marks it unknown, never an empty ledger", async () => {
  const ports = fixture(); let offline = false, bodyDown = true;
  const load = ports.store.load.bind(ports.store);
  ports.store.load = async (t, date) => { if (offline) throw new Error("state store offline"); return load(t, date); };
  ports.source.list = async () => ({ items: [header("one"), header("two")], nextCursor: null });
  ports.source.body = async (t, h) => {
    if (h.itemId === "two" && bodyDown) throw new CollectionError("source_unavailable");
    return body(t, h);
  };
  const first = await collectRound(round("s1"), ports);
  assert.equal(first.data.results[0]!.status, "failed");
  assert.deepEqual(first.data.results[0]!.snapshot.seenIds.map(s => s.itemId), ["one"]);
  offline = true;
  const second = await collectRound({ ...round("s2"), previousRoundId: "s1" }, ports);
  const course = second.data.results[0]!;
  assert.equal(course.status, "failed");
  assert.deepEqual(course.snapshot.seenIds, first.data.results[0]!.snapshot.seenIds);
  assert.equal(course.snapshot.seenIdsUnknown, true);
  assert.equal(diffRounds(first.data, second.data).courses[0]!.notDiffable, "sync-state-unavailable");
  // A fresh round with no continuation has nothing to carry: empty, but marked, so no diff trusts it.
  const fresh = await collectRound(round("s3"), ports);
  assert.deepEqual([fresh.data.results[0]!.snapshot.seenIds, fresh.data.results[0]!.snapshot.seenIdsUnknown], [[], true]);
  offline = false; bodyDown = false;
  const healed = await collectRound(round("s4"), ports);
  assert.deepEqual(diffRounds(fresh.data, healed.data).courses[0],
    { courseKey: "c1", added: [], changed: [], removed: null, notDiffable: "sync-state-unavailable" });
  assert.deepEqual(diffRounds(first.data, healed.data).courses[0]!.added, ["two"]);
});
