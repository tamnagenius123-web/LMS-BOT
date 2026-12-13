import test from "node:test";
import assert from "node:assert/strict";
import { expectOk } from "./expect.js";
import { refKey } from "../packages/contracts/src/artifacts.js";
import type { Artifact } from "../packages/contracts/src/artifacts.js";
import type { AuditRecord } from "../packages/contracts/src/gateway.js";
import type { CollectionPort, CollectionSnapshot, CollectionStore, CourseTarget, ItemHeader,
  RawItem, SourceSyncState } from "../packages/contracts/src/collection.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { CollectionError } from "../packages/core/src/collection.js";
import { createCanvasSource, type CanvasFetchPort } from "../workers/collector/src/canvas-source.js";
import { RULES, rawOf } from "./canvas-raw.js";
import { fanoutAction, isFanoutInput, type FanoutInput, type FanoutPolicy } from "../workers/collector/src/fanout.js";
import { collectorService as collector } from "../workers/collector/src/index.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";

// Synthetic fixtures only — no real tenant, course, or account identifiers.
const now = (): string => "2026-01-01T00:00:00Z", day = "2026-01-01";
const target = (courseKey: string, service: CourseTarget["service"] = "canvas"): CourseTarget =>
  ({ tenantId: "synthetic-a", courseKey, sourceId: `${service}/${courseKey}`, service });

// Explicit synthetic fixture store, same shape as tests/collection.test.ts.
class FixtureStore implements CollectionStore {
  states = new Map<string, SourceSyncState>(); raw = new Map<string, Artifact<RawItem>>();
  snapshots: Artifact<CollectionSnapshot>[] = [];
  async load(t: CourseTarget, date: string): Promise<SourceSyncState> {
    let state = this.states.get(t.sourceId);
    if (!state) {
      state = { tenantId: t.tenantId, sourceId: t.sourceId, cursor: null, seenIds: [],
        dailyBudget: { day: date, requestLimit: 200, requestsUsed: 0 } };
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
    const key = refKey(artifact); if (this.raw.has(key)) return false;
    this.raw.set(key, structuredClone(artifact));
    const state = this.states.get(t.sourceId)!;
    state.seenIds = [...state.seenIds, { itemId: artifact.data.itemId, revisionId: artifact.revisionId }];
    return true;
  }
  async checkpointCursor(t: CourseTarget, cursor: string | null): Promise<void> {
    this.states.get(t.sourceId)!.cursor = cursor;
  }
  async saveSnapshot(snapshot: Artifact<CollectionSnapshot>): Promise<void> {
    this.snapshots.push(structuredClone(snapshot));
  }
  async loadSnapshot(tenantId: string, roundId: string): Promise<Artifact<CollectionSnapshot> | null> {
    const found = [...this.snapshots].reverse().find(s => s.tenantId === tenantId && s.data.roundId === roundId);
    return found ? structuredClone(found) : null;
  }
}

// A mutable synthetic source world: pages of items per course, plus a fault switch.
interface WorldItem { itemId: string; body: string }
type World = Map<string, { pages: WorldItem[][]; fault?: "auth" | "unavailable" }>;
const headerOf = (item: WorldItem): ItemHeader => ({ itemId: item.itemId, modifiedAt: now(), kind: "notice" });
function worldPort(world: World, onList?: (t: CourseTarget) => void): CollectionPort {
  return {
    async list(t, cursor) {
      onList?.(t);
      const course = world.get(t.courseKey);
      if (course?.fault === "auth") throw new CollectionError("reauth_required");
      if (course?.fault === "unavailable" || !course) throw new CollectionError("source_unavailable");
      const index = cursor === null ? 0 : Number(cursor);
      return { items: (course.pages[index] ?? []).map(headerOf),
        nextCursor: index + 1 < course.pages.length ? String(index + 1) : null };
    },
    async body(t, h) {
      const course = world.get(t.courseKey);
      const item = course?.pages.flat().find(i => i.itemId === h.itemId);
      if (!item) throw new CollectionError("invalid_output");
      return { ...h, tenantId: t.tenantId, sourceId: t.sourceId, courseKey: t.courseKey, body: item.body,
        title: "Fixture", sourceLocator: `fixture://${t.sourceId}/${item.itemId}`, bodyFetched: true, attachments: [] };
    },
  };
}
const onePage = (...items: WorldItem[]): { pages: WorldItem[][] } => ({ pages: [items] });

function harness(world: World, policy: FanoutPolicy, source?: CollectionPort) {
  const store = new FixtureStore();
  const action = fanoutAction({ source: source ?? worldPort(world), store, now,
    release: "synthetic-release", policy });
  const records: AuditRecord[] = [];
  const audit = { record: async (r: AuditRecord) => { records.push(r); return null; }, complete: async () => {} };
  const auth = { tenantId: "synthetic-a", userId: "presenter", enabledCapabilities: action.capabilities };
  const run = (input: FanoutInput, requestId: string) =>
    dispatchAction(auth, { tenantId: input.tenantId, pluginId: "lms-watch", actionId: action.id,
      requestId, resourceRefs: [], input }, action, audit, now);
  const input = (roundId: string, targets: CourseTarget[], extra: Partial<FanoutInput> = {}): FanoutInput =>
    ({ tenantId: "synthetic-a", userId: "presenter", roundId, day, targetCourses: targets, ...extra });
  return { store, action, records, run, input };
}
const POLICY: FanoutPolicy = { concurrency: 3, perService: { canvas: 3, learningx: 3 }, maxPages: 10 };

test("student composition scopes raw and snapshot publications without changing observed target identity", async () => {
  const store = new FixtureStore(), t = target("shared-course");
  const action = fanoutAction({ source: worldPort(new Map([[t.courseKey, onePage({ itemId: "item", body: "body" })]])),
    store, now, release: "synthetic-release", policy: POLICY, artifactNamespace: "student/owner-scope" });
  const result = await action.execute({ tenantId: t.tenantId, userId: "owner", roundId: "round", day, targetCourses: [t] });
  assert.equal(result.snapshot.artifactId, "student/owner-scope/collection/round");
  const raw = [...store.raw.values()][0]!;
  assert.equal(raw.artifactId, "student/owner-scope/raw/" + encodeURIComponent(t.sourceId) + "/item");
  assert.equal(raw.data.sourceId, t.sourceId);
  assert.equal(raw.courseKey, t.courseKey);
});

test("only a fresh body from the matched student's source can authorize its exact committed original", async () => {
  const world: World = new Map([["c1", onePage({ itemId: "i1", body: "observed original" })]]);
  const source = worldPort(world), store = new FixtureStore(), objects = new MemoryObjectStore(), vault = new VaultStore(objects);
  const originals = new ObservedNotebookOriginals(objects, vault);
  const first = { tenantId: "synthetic-a", userId: "first" }, second = { ...first, userId: "second" };
  const commit = store.commitRaw.bind(store);
  store.commitRaw = async (target, artifact) => {
    await vault.putArtifact(artifact); await vault.commitHead(artifact, null);
    return commit(target, artifact);
  };
  const ports = { OBJECTS: objects, COLLECTION_SOURCE: source, COLLECTION_STORE: store,
    AUDIT: { record: async () => null, complete: async () => {} } };
  let serial = 0;
  const run = async (userId: string, authenticated = false, current = () => true, bind = userId) => {
    const roundId = `run-${++serial}`;
    const input = { tenantId: first.tenantId, userId, roundId, day, targetCourses: [target("c1")],
      ...(serial > 1 ? { diffBaselineRoundId: "run-1" } : {}) };
    const request = new Request("https://collector.invalid/actions", { method: "POST", body: JSON.stringify({
      tenantId: first.tenantId, userId, input, actionId: "lms-watch.fanout", pluginId: "lms-watch", requestId: roundId }) });
    return collector.fetch(request, { ...ports, ...(authenticated ? { STUDENT_COLLECTION_SOURCE: {
      async open() { return { owner: { ...first, userId: bind }, source, async current() { return current(); } }; },
    } } : {}) });
  };
  assert.equal((await run(first.userId)).status, 200);
  const [published] = [...store.raw.values()]; assert.ok(published);
  assert.equal(await originals.canRead(first, published), false);
  // This fresh authenticated body is identical to a prior unbound scan and already committed.
  assert.equal((await run(first.userId, true)).status, 200);
  assert.equal(await originals.canRead(first, published), true);
  assert.equal(await originals.canRead(second, published), false);
  assert.equal((await run(second.userId, true, () => true, first.userId)).status, 403);
  assert.equal((await run(second.userId, true, () => false)).status, 403);
  let checks = 0;
  const interrupted = await (await run(second.userId, true, () => ++checks < 3)).json();
  assert.equal(interrupted.value.snapshot.data.results[0].status, "failed");
  assert.equal(await originals.canRead(second, published), false);
  await assert.rejects(originals.observe(second, { ...published, data: { ...published.data, body: "different fresh body" } }, async () => true));
  assert.equal(await originals.canRead(second, published), false);
  assert.equal(await originals.canRead(first, { ...published, revisionId: "another" }), false);
  assert.equal((await run(second.userId, true)).status, 200);
  assert.equal(await originals.canRead(second, published), true);
  await vault.deleteHead(published.tenantId, published.artifactId);
  assert.equal(await originals.canRead(second, published), false);
});

test("fan-out over the U30 canvas source collects every bound course; first diff is all-added", async () => {
  const world: World = new Map([
    ["c1", onePage({ itemId: "i1", body: "one" }, { itemId: "i2", body: "two" })],
    ["c2", onePage({ itemId: "i3", body: "three" })],
  ]);
  const fetchPort: CanvasFetchPort = {
    fetchPage: async t => {
      const course = world.get(t.courseKey)!;
      return rawOf({ status: "ok", items: course.pages[0]!.map(headerOf), nextCursor: null });
    },
    fetchBody: async (t, h) => {
      const item = world.get(t.courseKey)!.pages.flat().find(i => i.itemId === h.itemId)!;
      return rawOf({ status: "ok", item: { itemId: item.itemId, modifiedAt: now(), kind: "notice",
        title: "Fixture", body: item.body, sourceLocator: `fixture://${t.sourceId}/${item.itemId}`, attachments: [] } });
    },
  };
  const h = harness(world, POLICY, createCanvasSource(fetchPort, RULES));
  const result = await h.run(h.input("r1", [target("c1"), target("c2")]), "req-1");
  expectOk(result);
  assert.equal(result.value.snapshot.data.status, "collected");
  assert.deepEqual(result.value.snapshot.data.results.map(r => r.target.courseKey), ["c1", "c2"]);
  assert.deepEqual(result.value.snapshot.data.results[0]!.snapshot.completeScanIds, ["i1", "i2"]);
  assert.equal(result.value.diff.previousRoundId, undefined);
  assert.deepEqual(result.value.diff.courses.map(c => [c.courseKey, c.added, c.changed, c.removed]), [
    ["c1", ["i1", "i2"], [], null], ["c2", ["i3"], [], null],
  ]);
  assert.deepEqual(result.value.diff.totals, { added: 3, changed: 0, removed: null });
});

test("second round diff classifies added, changed, and removed items exactly", async () => {
  const world: World = new Map([
    ["c1", onePage({ itemId: "i1", body: "one" }, { itemId: "i2", body: "two" })],
    ["c2", onePage({ itemId: "i3", body: "three" })],
  ]);
  const h = harness(world, POLICY);
  const targets = [target("c1"), target("c2")];
  await h.run(h.input("r1", targets), "req-1");
  world.set("c1", onePage({ itemId: "i1", body: "one, corrected" }, { itemId: "i2", body: "two" }));
  world.set("c2", onePage({ itemId: "i4", body: "four" }));
  // A periodic re-scan is a fresh round (no continuation link); the last round is
  // named as the diff baseline instead.
  const result = await h.run(h.input("r2", targets, { diffBaselineRoundId: "r1" }), "req-2");
  expectOk(result);
  const [d1, d2] = result.value.diff.courses;
  assert.deepEqual(d1!.added, []); assert.deepEqual(d1!.removed, []);
  assert.equal(d1!.changed.length, 1); assert.equal(d1!.changed[0]!.itemId, "i1");
  assert.notEqual(d1!.changed[0]!.fromRevisionId, d1!.changed[0]!.toRevisionId);
  assert.deepEqual(d2!.added, ["i4"]); assert.deepEqual(d2!.changed, []); assert.deepEqual(d2!.removed, ["i3"]);
  assert.deepEqual(result.value.diff.totals, { added: 1, changed: 1, removed: 1 });
  // A third round over the unchanged world is a no-op diff and commits nothing new.
  const rawBefore = h.store.raw.size;
  const third = await h.run(h.input("r3", targets, { diffBaselineRoundId: "r2" }), "req-3");
  expectOk(third);
  assert.deepEqual(third.value.diff.totals, { added: 0, changed: 0, removed: 0 });
  assert.equal(h.store.raw.size, rawBefore);
});

test("the injected policy cap is enforced: measured peaks stay within global and per-service bounds", async () => {
  const world: World = new Map();
  const targets: CourseTarget[] = [];
  for (const key of ["a", "b", "c"]) { world.set(key, onePage({ itemId: `${key}-1`, body: key })); targets.push(target(key, "canvas")); }
  for (const key of ["x", "y", "z"]) { world.set(key, onePage({ itemId: `${key}-1`, body: key })); targets.push(target(key, "learningx")); }
  let active = 0, peak = 0;
  const busy = { canvas: 0, learningx: 0 }, peaks = { canvas: 0, learningx: 0 };
  const base = worldPort(world);
  const measured: CollectionPort = {
    list: async (t, cursor) => {
      active++; peak = Math.max(peak, active); busy[t.service]++; peaks[t.service] = Math.max(peaks[t.service], busy[t.service]);
      await new Promise(resolve => setTimeout(resolve, 5)); active--; busy[t.service]--;
      return base.list(t, cursor);
    },
    body: (t, hd) => base.body(t, hd),
  };
  const h = harness(world, { concurrency: 3, perService: { canvas: 1, learningx: 2 }, maxPages: 4 }, measured);
  const result = await h.run(h.input("pool", targets), "req-pool");
  expectOk(result);
  assert.equal(result.value.snapshot.data.status, "collected");
  assert.equal(peak, 3); assert.equal(peaks.canvas, 1); assert.equal(peaks.learningx, 2);
  assert.deepEqual(result.value.snapshot.data.results.map(r => r.target.courseKey), ["a", "b", "c", "x", "y", "z"]);
});

test("a failing course is isolated: partial round, successes retained, retry reads only the failed course", async () => {
  const world: World = new Map();
  world.set("ok", onePage({ itemId: "n1", body: "notice" }));
  world.set("broken", { pages: [[{ itemId: "b1", body: "later" }]], fault: "unavailable" });
  world.set("auth", { pages: [[{ itemId: "a1", body: "later" }]], fault: "auth" });
  const lists: string[] = [];
  const h = harness(world, POLICY, worldPort(world, t => { lists.push(t.courseKey); }));
  const targets = [target("ok"), target("broken"), target("auth")];
  const first = await h.run(h.input("r1", targets), "req-1");
  expectOk(first);
  assert.deepEqual(first.value.snapshot.data.results.map(r => r.status), ["collected", "failed", "awaiting-auth"]);
  assert.equal(first.value.snapshot.data.status, "partial");
  assert.deepEqual(first.value.diff.courses[0]!.added, ["n1"]);
  assert.deepEqual(first.value.diff.courses[1]!.added, []);
  world.set("broken", onePage({ itemId: "b1", body: "later" }));
  lists.length = 0;
  const retry = await h.run(h.input("r2", targets, { previousRoundId: "r1" }), "req-2");
  expectOk(retry);
  assert.deepEqual(lists, ["broken"]);
  assert.equal(retry.value.snapshot.data.status, "partial"); // auth course still awaiting
  assert.deepEqual(retry.value.diff.courses[1]!.added, ["b1"]);
  assert.equal(h.store.raw.size, 2); // retry added no duplicates
});

test("a round that never completed a from-start scan claims no removals", async () => {
  const world: World = new Map([["c1", { pages: [
    [{ itemId: "p1", body: "page one" }], [{ itemId: "p2", body: "page two" }]] }]]);
  const store = new FixtureStore();
  const source = worldPort(world);
  const narrow = fanoutAction({ source, store, now, release: "synthetic-release",
    policy: { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 1 } });
  const wide = fanoutAction({ source, store, now, release: "synthetic-release", policy: POLICY });
  const records: AuditRecord[] = [];
  const audit = { record: async (r: AuditRecord) => { records.push(r); return null; }, complete: async () => {} };
  const auth = { tenantId: "synthetic-a", userId: "presenter", enabledCapabilities: narrow.capabilities };
  const input = (roundId: string, extra: Partial<FanoutInput> = {}): FanoutInput =>
    ({ tenantId: "synthetic-a", userId: "presenter", roundId, day, targetCourses: [target("c1")], ...extra });
  const first = await dispatchAction(auth, { tenantId: "synthetic-a", pluginId: "lms-watch",
    actionId: narrow.id, requestId: "req-1", resourceRefs: [], input: input("r1") }, narrow, audit, now);
  expectOk(first);
  assert.equal(first.value.snapshot.data.results[0]!.snapshot.paginationComplete, false);
  assert.equal(first.value.diff.courses[0]!.removed, null);
  // The first page's item disappears, but the resumed round only ever sees page two:
  // the diff must stay silent about removals rather than guess.
  world.set("c1", { pages: [[], [{ itemId: "p2", body: "page two" }]] });
  const second = await dispatchAction(auth, { tenantId: "synthetic-a", pluginId: "lms-watch",
    actionId: wide.id, requestId: "req-2", resourceRefs: [], input: input("r2", { previousRoundId: "r1" }) }, wide, audit, now);
  expectOk(second);
  assert.equal(second.value.snapshot.data.status, "collected");
  assert.equal(second.value.diff.courses[0]!.removed, null);
  assert.equal(second.value.diff.totals.removed, null);
});

test("cross-tenant dispatch is denied before any read; a foreign target fails closed; shape is exact", async () => {
  const world: World = new Map([["c1", onePage({ itemId: "i1", body: "one" })]]);
  let reads = 0;
  const h = harness(world, POLICY, worldPort(world, () => { reads++; }));
  const foreign = await h.run({ ...h.input("r1", [target("c1")]), tenantId: "synthetic-b" }, "req-x");
  assert.equal(foreign.ok, false); assert.equal(reads, 0);
  assert.equal(h.records.at(-1)!.outcome, "denied"); assert.equal(h.records.at(-1)!.reason, "tenant mismatch");
  const mixed = await h.run(h.input("r2", [{ ...target("c1"), tenantId: "synthetic-b" }]), "req-y");
  assert.equal(mixed.ok, false); assert.equal(reads, 0);
  assert.equal(isFanoutInput(h.input("r3", [target("c1")])), true);
  assert.equal(isFanoutInput({ ...h.input("r3", [target("c1")]), policy: POLICY }), false);
  assert.equal(isFanoutInput({ tenantId: "synthetic-a", roundId: "r3", day,
    targetCourses: [target("c1")] }), false); // userId missing
});

test("a missing, unknown, or self-referencing diff baseline is a visible failure, never an all-added or empty diff", async () => {
  const world: World = new Map([["c1", onePage({ itemId: "i1", body: "one" }, { itemId: "i2", body: "two" })]]);
  let reads = 0;
  const h = harness(world, POLICY, worldPort(world, () => { reads++; }));
  const targets = [target("c1")];
  // A first round has no baseline and says so: nothing was collected before.
  const first = await h.run(h.input("r1", targets), "req-1");
  expectOk(first);
  assert.deepEqual(first.value.diff.courses[0]!.added, ["i1", "i2"]);
  const refusedBefore = { reads, snapshots: h.store.snapshots.length };
  // Each refusal happens before any source read and stores no snapshot.
  const cases: [string, Partial<FanoutInput>][] = [
    ["r2-typo", { diffBaselineRoundId: "r-1" }],       // names a round that is not stored
    ["r2-none", {}],                                   // a later round that names no baseline
    ["r2-self", { diffBaselineRoundId: "r2-self" }],   // the round being collected
    ["r1", { previousRoundId: "r1" }],                 // a continuation of itself
  ];
  for (const [roundId, extra] of cases) {
    const refused = await h.run(h.input(roundId, targets, extra), `req-${roundId}-refused`);
    assert.deepEqual([refused.ok, refused.ok ? "" : refused.code], [false, "execution_failed"], roundId);
  }
  assert.deepEqual({ reads, snapshots: h.store.snapshots.length }, refusedBefore);
  // The same later round with its baseline named diffs normally.
  const second = await h.run(h.input("r2", targets, { diffBaselineRoundId: "r1" }), "req-2");
  expectOk(second);
  assert.deepEqual(second.value.diff.totals, { added: 0, changed: 0, removed: 0 });
});

test("a round that cannot read a course's stored state reports that course not diffable, in that round and the next", async () => {
  const world: World = new Map([["c1", onePage({ itemId: "i1", body: "one" })], ["c2", onePage({ itemId: "i2", body: "two" })]]);
  const h = harness(world, POLICY);
  const targets = [target("c1"), target("c2")];
  expectOk(await h.run(h.input("r1", targets), "req-1"));
  const load = h.store.load.bind(h.store);
  h.store.load = async (t, date) => { if (t.courseKey === "c1") throw new Error("state store offline"); return load(t, date); };
  const broken = await h.run(h.input("r2", targets, { diffBaselineRoundId: "r1" }), "req-2");
  expectOk(broken);
  assert.deepEqual(broken.value.snapshot.data.results.map(r => [r.status, r.snapshot.seenIdsUnknown ?? false]),
    [["failed", true], ["collected", false]]);
  assert.deepEqual(broken.value.diff.courses[0], { courseKey: "c1", added: [], changed: [], removed: null,
    notDiffable: "sync-state-unavailable" });
  assert.deepEqual(broken.value.diff.courses[1], { courseKey: "c2", added: [], changed: [], removed: [] });
  h.store.load = load;
  // The recovered round must not re-report c1's whole history as added against the broken one.
  const recovered = await h.run(h.input("r3", targets, { diffBaselineRoundId: "r2" }), "req-3");
  expectOk(recovered);
  assert.equal(recovered.value.snapshot.data.status, "collected");
  assert.deepEqual(recovered.value.diff.courses[0]!.added, []);
  assert.equal(recovered.value.diff.courses[0]!.notDiffable, "sync-state-unavailable");
  assert.deepEqual(recovered.value.diff.totals, { added: 0, changed: 0, removed: null });
  // Against the last readable round the same course diffs exactly again.
  const rebased = await h.run(h.input("r4", targets, { diffBaselineRoundId: "r1" }), "req-4");
  expectOk(rebased);
  assert.deepEqual(rebased.value.diff.courses[0], { courseKey: "c1", added: [], changed: [], removed: [] });
});
