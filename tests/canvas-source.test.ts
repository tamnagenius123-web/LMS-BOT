import test from "node:test";
import assert from "node:assert/strict";
import { expectOk } from "./expect.js";
import { refKey } from "../packages/contracts/src/artifacts.js";
import type { Artifact } from "../packages/contracts/src/artifacts.js";
import type { CollectionPorts, CollectionRound, CollectionSnapshot, CollectionStore, CourseTarget, ItemHeader,
  RawItem, SourceSyncState } from "../packages/contracts/src/collection.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { CollectionError, collectRound, diffRounds } from "../packages/core/src/collection.js";
import { lmsWatchAction } from "../packages/core/src/plugins/lms-watch.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { classifyCanvasResponse, createCanvasSource, type CanvasFetchPort, type CanvasRawResponse }
  from "../workers/collector/src/canvas-source.js";
import { CONTENT_URL, LOGIN_HTML, LOGIN_URL, RULES, json, rawOf, type CanvasBodyOutcome, type CanvasPageOutcome }
  from "./canvas-raw.js";

// U30: the Canvas inventory source behind CollectionPort. Synthetic fixtures
// only — the fixture fetch port stands in for the live Canvas routes, which
// stay blank in ORIGINALS_FIELDS §3 and are never invented here.
const now = (): string => "2026-01-01T00:00:00Z", day = "2026-01-01";
const target = (courseKey = "c1"): CourseTarget =>
  ({ tenantId: "synthetic-a", courseKey, sourceId: `canvas/${courseKey}`, service: "canvas" });
const header = (itemId: string, kind: ItemHeader["kind"] = "notice"): ItemHeader => ({ itemId, modifiedAt: now(), kind });
const bodyOutcome = (t: CourseTarget, h: ItemHeader, text = `Full body of ${h.itemId}`): CanvasBodyOutcome =>
  ({ status: "ok", item: { itemId: h.itemId, modifiedAt: h.modifiedAt, kind: h.kind, title: `Title ${h.itemId}`,
    body: text, sourceLocator: `fixture://${t.sourceId}/${h.itemId}`, attachments: [] } });

class FixtureFetch implements CanvasFetchPort {
  pages = new Map<string, CanvasPageOutcome | CanvasRawResponse>(); bodies = new Map<string, CanvasBodyOutcome>();
  pageCalls: (string | null)[] = []; bodyCalls: string[] = [];
  page(t: CourseTarget, cursor: string | null, outcome: CanvasPageOutcome | CanvasRawResponse): this {
    this.pages.set(`${t.sourceId}|${cursor ?? ""}`, outcome); return this;
  }
  body(itemId: string, outcome: CanvasBodyOutcome): this { this.bodies.set(itemId, outcome); return this; }
  async fetchPage(t: CourseTarget, cursor: string | null): Promise<CanvasRawResponse> {
    this.pageCalls.push(cursor);
    const outcome = this.pages.get(`${t.sourceId}|${cursor ?? ""}`);
    if (!outcome) throw new Error(`unscripted page: ${t.sourceId} @ ${cursor}`);
    return typeof outcome.status === "number" ? outcome as CanvasRawResponse : rawOf(outcome as CanvasPageOutcome);
  }
  async fetchBody(_t: CourseTarget, h: ItemHeader): Promise<CanvasRawResponse> {
    this.bodyCalls.push(h.itemId);
    const outcome = this.bodies.get(h.itemId);
    if (!outcome) throw new Error(`unscripted body: ${h.itemId}`);
    return rawOf(outcome);
  }
}

// Explicit synthetic fixture store, same semantics as tests/collection.test.ts.
class FixtureStore implements CollectionStore {
  states = new Map<string, SourceSyncState>(); raw = new Map<string, Artifact<RawItem>>();
  snapshots: Artifact<CollectionSnapshot>[] = [];
  async load(t: CourseTarget, date: string): Promise<SourceSyncState> {
    let state = this.states.get(t.sourceId);
    if (!state) {
      state = { tenantId: t.tenantId, sourceId: t.sourceId, cursor: null, seenIds: [],
        dailyBudget: { day: date, requestLimit: 50, requestsUsed: 0 } };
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
    this.raw.set(key, structuredClone(artifact)); return true;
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

function ports(fetch: FixtureFetch, store = new FixtureStore()): CollectionPorts & { store: FixtureStore } {
  return { source: createCanvasSource(fetch, RULES), store, now, release: "synthetic-release",
    limits: { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 4 } };
}
const round = (id: string, t = target()): CollectionRound =>
  ({ tenantId: "synthetic-a", roundId: id, day, targetCourses: [t] });
async function dispatch(p: CollectionPorts, input: CollectionRound, requestId: string) {
  const { sql, close } = nodeSqlitePort();
  try {
    const action = lmsWatchAction(p);
    const auth = { tenantId: "synthetic-a", userId: "presenter", enabledCapabilities: action.capabilities };
    return await dispatchAction(auth, { tenantId: auth.tenantId, pluginId: "lms-watch", actionId: "lms-watch.collect",
      requestId, resourceRefs: [], input }, action, new SqliteAudit(sql), now);
  } finally { close(); }
}
const faultOf = async (run: Promise<unknown>): Promise<string> =>
  await run.then(() => "no-throw", e => e instanceof CollectionError ? e.code : `other:${e}`);

test("canvas source maps outcomes to the contract: pages pass through, bodies are scope-stamped, faults classify", async () => {
  const t = target(), fetch = new FixtureFetch();
  fetch.page(t, null, { status: "ok", items: [header("a")], nextCursor: "p2" });
  fetch.body("a", bodyOutcome(t, header("a")));
  const source = createCanvasSource(fetch, RULES);
  assert.deepEqual(await source.list(t, null), { items: [header("a")], nextCursor: "p2" });
  const raw = await source.body(t, header("a"));
  assert.equal(raw.bodyFetched, true); assert.equal(raw.body, "Full body of a");
  assert.deepEqual([raw.tenantId, raw.sourceId, raw.courseKey], ["synthetic-a", "canvas/c1", "c1"]);
  fetch.page(t, "p2", { status: "auth-required" });
  assert.equal(await faultOf(source.list(t, "p2")), "reauth_required");
  fetch.page(t, "p3", { status: "unavailable" });
  assert.equal(await faultOf(source.list(t, "p3")), "source_unavailable");
  fetch.body("b", { status: "missing-body" });
  assert.equal(await faultOf(source.body(t, header("b"))), "invalid_output");
  fetch.body("c", { status: "auth-required" });
  assert.equal(await faultOf(source.body(t, header("c"))), "reauth_required");
  const other: CourseTarget = { ...t, service: "learningx", sourceId: "learningx/c1" };
  assert.equal(await faultOf(source.list(other, null)), "invalid_output"); // a Canvas source never serves another service
});

test("multi-page inventory completes through the gateway; a stored RawItem opens its fetched body", async () => {
  const t = target(), fetch = new FixtureFetch();
  fetch.page(t, null, { status: "ok", items: [header("n1"), header("a1", "assignment")], nextCursor: "p2" })
    .page(t, "p2", { status: "ok", items: [header("v1", "video")], nextCursor: "p3" })
    .page(t, "p3", { status: "ok", items: [header("m1", "material")], nextCursor: null });
  for (const id of ["n1", "a1", "v1", "m1"]) fetch.body(id, bodyOutcome(t, header(id)));
  const p = ports(fetch);
  const result = await dispatch(p, round("inv-1"), "req-inv-1");
  expectOk(result);
  const snapshot = result.value.data;
  assert.equal(snapshot.status, "collected");
  const course = snapshot.results[0]!;
  assert.equal(course.snapshot.paginationComplete, true);
  assert.deepEqual([...course.snapshot.bodyFetchedIds].sort(), ["a1", "m1", "n1", "v1"]);
  assert.deepEqual(fetch.pageCalls, [null, "p2", "p3"]);
  assert.equal(p.store.raw.size, 4);
  const stored = [...p.store.raw.values()].find(a => a.data.itemId === "v1")!;
  assert.equal(stored.data.body, "Full body of v1"); // readback: the stored item opens its body
  assert.equal(stored.provenance.state, "original");
});

test("a missing body mid-inventory is partial, never collected; earlier pages are retained", async () => {
  const t = target(), fetch = new FixtureFetch();
  fetch.page(t, null, { status: "ok", items: [header("n1")], nextCursor: "p2" })
    .page(t, "p2", { status: "ok", items: [header("n2")], nextCursor: null });
  fetch.body("n1", bodyOutcome(t, header("n1")));
  fetch.body("n2", { status: "missing-body" });
  const p = ports(fetch);
  const result = await dispatch(p, round("inv-2"), "req-inv-2");
  expectOk(result);
  assert.equal(result.value.data.status, "partial");
  assert.equal(result.value.state, "partial");
  const course = result.value.data.results[0]!;
  assert.equal(course.status, "failed"); assert.equal(course.fault, "invalid_output");
  assert.equal(course.snapshot.paginationComplete, false);
  assert.equal(p.store.raw.size, 1); // n1's committed body survives the failed page
});

test("a pagination cycle stops at the guard instead of looping, and reports incomplete", async () => {
  const t = target(), fetch = new FixtureFetch();
  fetch.page(t, null, { status: "ok", items: [header("n1")], nextCursor: "loop" })
    .page(t, "loop", { status: "ok", items: [header("n2")], nextCursor: "loop" });
  fetch.body("n1", bodyOutcome(t, header("n1"))); fetch.body("n2", bodyOutcome(t, header("n2")));
  const p = ports(fetch);
  const result = await dispatch(p, round("inv-3"), "req-inv-3");
  expectOk(result);
  assert.equal(result.value.data.results[0]!.status, "failed");
  assert.equal(result.value.data.results[0]!.snapshot.paginationComplete, false);
  assert.ok(fetch.pageCalls.length <= 3, `cycle guard bounded the walk: ${fetch.pageCalls.length} page reads`);
});

test("resume continues from the checkpointed cursor and commits no duplicates", async () => {
  const t = target(), fetch = new FixtureFetch();
  fetch.page(t, null, { status: "ok", items: [header("n1")], nextCursor: "p2" })
    .page(t, "p2", { status: "ok", items: [header("n2")], nextCursor: null });
  fetch.body("n1", bodyOutcome(t, header("n1")));
  fetch.body("n2", { status: "unavailable" });
  const p = ports(fetch);
  const first = await dispatch(p, round("inv-4a"), "req-inv-4a");
  expectOk(first);
  assert.equal(first.value.data.results[0]!.status, "failed");
  assert.equal(p.store.states.get(t.sourceId)!.cursor, "p2"); // page 1's continuation was checkpointed
  fetch.body("n2", bodyOutcome(t, header("n2")));
  const callsBefore = fetch.pageCalls.length;
  const second = await dispatch(p, { ...round("inv-4b"), previousRoundId: "inv-4a" }, "req-inv-4b");
  expectOk(second);
  assert.equal(second.value.data.status, "collected");
  assert.equal(fetch.pageCalls[callsBefore], "p2"); // resumed at the checkpoint, not from the start
  assert.equal(p.store.raw.size, 2); // n1 was not re-committed
  assert.deepEqual(second.value.data.results[0]!.snapshot.newRevisionRefs.map(r => r.artifactId),
    ["raw/canvas%2Fc1/n2"]);
});

test("a genuinely empty course collects empty; an auth page instead of items is awaiting-auth, never an empty success", async () => {
  const t = target(), emptyFetch = new FixtureFetch();
  emptyFetch.page(t, null, { status: "ok", items: [], nextCursor: null });
  const emptyPorts = ports(emptyFetch);
  const empty = await dispatch(emptyPorts, round("inv-5a"), "req-inv-5a");
  expectOk(empty);
  assert.equal(empty.value.data.status, "collected");
  assert.equal(empty.value.data.results[0]!.snapshot.paginationComplete, true);
  assert.equal(emptyPorts.store.raw.size, 0);
  const authFetch = new FixtureFetch();
  authFetch.page(t, null, { status: "auth-required" });
  const authPorts = ports(authFetch);
  const auth = await dispatch(authPorts, round("inv-5b"), "req-inv-5b");
  expectOk(auth);
  assert.equal(auth.value.data.status, "awaiting-auth");
  assert.equal(auth.value.data.results[0]!.status, "awaiting-auth");
  assert.equal(authPorts.store.raw.size, 0);
});

test("cross-tenant dispatch is denied at the gateway and reads no source pages", async () => {
  const t = target(), fetch = new FixtureFetch();
  fetch.page(t, null, { status: "ok", items: [], nextCursor: null });
  const p = ports(fetch);
  const { sql, close } = nodeSqlitePort();
  try {
    const action = lmsWatchAction(p);
    const auth = { tenantId: "synthetic-b", userId: "presenter", enabledCapabilities: action.capabilities };
    const denied = await dispatchAction(auth, { tenantId: "synthetic-b", pluginId: "lms-watch",
      actionId: "lms-watch.collect", requestId: "req-inv-6", resourceRefs: [], input: round("inv-6") },
      action, new SqliteAudit(sql), now);
    assert.equal(denied.ok, false);
    assert.equal(fetch.pageCalls.length, 0);
    const rows = sql.rows("SELECT outcome, reason FROM action_audit WHERE request_id = 'req-inv-6'");
    assert.equal(rows[0]!.outcome, "denied");
  } finally { close(); }
});

// ---- RAW responses: what the fetch port really returns, classified by the adapter ----
const raw = (over: Partial<CanvasRawResponse>): CanvasRawResponse =>
  ({ status: 200, finalUrl: CONTENT_URL, contentType: "application/json", body: "{}", ...over });

test("raw responses are classified at the adapter boundary: only a positive content response is content", () => {
  const cases: [string, Partial<CanvasRawResponse>, string][] = [
    ["a JSON listing from the content host", {}, "content"],
    ["a 200 HTML login page served on the content host", { contentType: "text/html", body: LOGIN_HTML }, "auth-required"],
    ["a login marker inside an otherwise well-typed 200", { body: `{"html":"${"synthetic-login-form"}"}` }, "auth-required"],
    ["a redirect that ended on the login host", { finalUrl: LOGIN_URL, contentType: "text/html", body: "" }, "auth-required"],
    ["the login host answering with JSON", { finalUrl: LOGIN_URL }, "auth-required"],
    ["a 401", { status: 401, body: "" }, "auth-required"],
    ["a 200 HTML page with no login marker", { contentType: "text/html", body: "<html></html>" }, "unavailable"],
    ["a response with no content type", { contentType: null }, "unavailable"],
    ["an unfollowed redirect", { status: 302, body: "" }, "unavailable"],
    ["a 403 with no auth shape", { status: 403 }, "unavailable"],
    ["a server error", { status: 503 }, "unavailable"],
    ["a redirect to an unknown host", { finalUrl: "https://elsewhere.synthetic.test/" }, "unavailable"],
    ["an unparsable final URL", { finalUrl: "not a url" }, "unavailable"],
  ];
  for (const [name, over, expected] of cases) assert.equal(classifyCanvasResponse(raw(over), RULES), expected, name);
});

test("a login page or an undecodable 200 where a listing was expected never empties the course; a real empty listing does", async () => {
  const t = target(), fetch = new FixtureFetch();
  fetch.page(t, null, { status: "ok", items: [header("n1"), header("n2")], nextCursor: null });
  fetch.body("n1", bodyOutcome(t, header("n1"))); fetch.body("n2", bodyOutcome(t, header("n2")));
  const p = ports(fetch);
  const full = await collectRound(round("raw-1"), p);
  assert.deepEqual(full.data.results[0]!.snapshot.completeScanIds, ["n1", "n2"]);
  const notListings: [string, CanvasRawResponse, string, string][] = [
    ["raw-login", raw({ contentType: "text/html", body: LOGIN_HTML }), "awaiting-auth", "reauth_required"],
    ["raw-redirect", raw({ finalUrl: LOGIN_URL, contentType: "text/html", body: "" }), "awaiting-auth", "reauth_required"],
    ["raw-html", raw({ contentType: "text/html", body: "<html><ul></ul></html>" }), "failed", "source_unavailable"],
    ["raw-shape", raw({ body: "{\"error\":\"synthetic\"}" }), "failed", "invalid_output"], // typed as content, not a listing
    ["raw-empty-body", raw({ body: "" }), "failed", "invalid_output"],
  ];
  for (const [roundId, response, status, fault] of notListings) {
    fetch.page(t, null, response);
    const result = await collectRound(round(roundId), p);
    const course = result.data.results[0]!;
    assert.deepEqual([course.status, course.fault, course.snapshot.completeScanIds], [status, fault, null], roundId);
    const diff = diffRounds(full.data, result.data);
    assert.deepEqual([diff.courses[0]!.added, diff.courses[0]!.removed, diff.totals.removed], [[], null, null], roundId);
  }
  // Only a response positively identified as a complete, successful listing grounds removals.
  fetch.page(t, null, json({ items: [], nextCursor: null }));
  const emptied = await collectRound(round("raw-emptied"), p);
  assert.equal(emptied.data.results[0]!.status, "collected");
  assert.deepEqual(diffRounds(full.data, emptied.data).courses[0]!.removed, ["n1", "n2"]);
});

test("a login page where an item body was expected is awaiting-auth; nothing is stored for that item", async () => {
  const t = target(), fetch = new FixtureFetch();
  fetch.page(t, null, { status: "ok", items: [header("n1")], nextCursor: null });
  fetch.fetchBody = async () => raw({ contentType: "text/html", body: LOGIN_HTML });
  const p = ports(fetch);
  const result = await collectRound(round("raw-body"), p);
  assert.deepEqual([result.data.results[0]!.status, result.data.results[0]!.fault], ["awaiting-auth", "reauth_required"]);
  assert.equal(p.store.raw.size, 0);
});
