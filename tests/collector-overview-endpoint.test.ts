import assert from "node:assert/strict";
import test from "node:test";
import type { StudentCollectionAuthority } from "../packages/contracts/src/student-collection.js";
import collectorHttp, { collectorService as collector, type CollectorEnv } from "../workers/collector/src/index.js";
import { sessionDigest } from "../workers/gateway/src/browser-auth.js";
import { authorityStudentConnectionEnv } from "../workers/gateway/src/durable/authority-env.js";
import { studentCollectionFixture, COLLECTION_TERM } from "./student-collection-fixture.js";

const origin = "https://collector.example";
const post = (path: string, body: unknown, env: CollectorEnv) => collector.fetch(new Request(origin + path, {
  method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" },
}), env);
async function authority(f: ReturnType<typeof studentCollectionFixture>, cookie: string): Promise<StudentCollectionAuthority> {
  const owner = await f.owner(cookie);
  const state = await authorityStudentConnectionEnv(f.env)!.connectionStatus(owner.tenantId, owner.userId);
  return { ...owner, sessionDigest: await sessionDigest(cookie.slice(cookie.indexOf("=") + 1)), generation: state.generation! };
}

test("the public collector serves health without exposing service actions or student reads", async t => {
  const f = studentCollectionFixture(); t.after(() => f.close());
  const input = await authority(f, await f.connect());
  assert.equal((await collectorHttp.fetch(new Request(origin + "/health"), f.collectorEnv)).status, 200);
  for (const path of ["/actions", "/internal/student-overview", "/internal/student-collection"])
    for (const method of ["GET", "POST"])
      assert.equal((await collectorHttp.fetch(new Request(origin + path, { method,
        ...(method === "POST" ? { body: JSON.stringify(input) } : {}) }), f.collectorEnv)).status, 404);
});

test("collector service binds VAULT and serves the connected student's committed overview", async t => {
  const f = studentCollectionFixture(); t.after(() => f.close());
  const input = await authority(f, await f.connect()), { tenantId, userId } = input;
  const audit = { record: async () => null, complete: async () => {} };
  const synced = await post("/actions", { requestId: "req-sync-1", tenantId, userId,
    actionId: "timetable-sync.sync", pluginId: "timetable-sync", input: {
      tenantId, userId, syncId: "sync-1", term: COLLECTION_TERM, mappings: [], capture: {
        sourceLocator: "fixture://timetable", records: [{ courseCode: "FIX-1", title: "합성 시간표 과목", section: "01",
          meetings: [{ dayOfWeek: "mon", periodText: "3-4", room: "FIXTURE-ROOM" }] }],
      },
    } }, { ...f.collectorEnv, AUDIT: audit });
  assert.equal(synced.status, 200);
  assert.equal((await synced.json()).ok, true);
  const ready = await post("/internal/student-overview", input, f.collectorEnv);
  assert.equal(ready.status, 200);
  const body = await ready.json() as { updatedAt: string };
  assert.ok(!Number.isNaN(Date.parse(body.updatedAt)));
  assert.deepEqual(body, { tenantId, userId, status: "ready", updatedAt: body.updatedAt, term: { id: "2099-1", label: "2099학년도 1학기" }, periodTable: { status: "published", version: "ssu-periods/usaint-zcmw2102-2026-12-13", source: { url: "https://ecc.ssu.ac.kr:8443/sap/bc/webdynpro/SAP/ZCMW2102", retrievedOn: "2026-12-13" } },
    courses: [{ id: "2099-1/FIX-1/01", name: "합성 시간표 과목", schedule: "월 3-4", room: "FIXTURE-ROOM",
      meetings: [{ dayOfWeek: "mon", periodText: "3-4", room: "FIXTURE-ROOM", start: null, end: null }] }] });
  const peer = await authority(f, await f.connect());
  const absent = await post("/internal/student-overview", peer, f.collectorEnv);
  assert.equal(absent.status, 200);
  assert.equal(await absent.json(), null);
  for (const forged of [{ ...input, tenantId: peer.tenantId, userId: peer.userId },
    { ...input, userId: peer.userId }, { ...input, sessionDigest: peer.sessionDigest },
    { ...input, generation: input.generation + 1 }])
    assert.equal((await post("/internal/student-overview", forged, f.collectorEnv)).status, 403);
});

test("collector service rejects invalid authority before storage and withdrawal during the read", async t => {
  const f = studentCollectionFixture(); t.after(() => f.close());
  const cookie = await f.connect(), input = await authority(f, cookie);
  await f.timetables.sync(f.capture(input.tenantId, input.userId));
  const bucket = f.collectorEnv.VAULT!;
  let reads = 0, revoke = false;
  const env = { ...f.collectorEnv, VAULT: { ...bucket, async get(key: string) {
    reads++;
    const value = await bucket.get(key);
    if (revoke) { revoke = false; await f.request("/api/student/disconnect", cookie, {}); }
    return value;
  } } };
  assert.equal((await post("/internal/student-overview", { ...input, generation: input.generation + 1 }, env)).status, 403);
  assert.equal(reads, 0);
  revoke = true;
  const denied = await post("/internal/student-overview", input, env);
  assert.equal(denied.status, 403);
  assert.ok(reads > 0);
  assert.equal(JSON.stringify(await denied.json()).includes("합성 자료구조"), false);
});

test("collector service stays unavailable without storage, term or authority binding", async t => {
  const f = studentCollectionFixture(); t.after(() => f.close());
  const input = await authority(f, await f.connect());
  for (const env of [{ ...f.collectorEnv, VAULT: undefined }, { ...f.collectorEnv, ACTIVE_TERM: undefined },
    { ...f.collectorEnv, STUDENT_COLLECTION_AUTHORITY: undefined }]) {
    const response = await post("/internal/student-overview", input, env);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { status: "unavailable" });
  }
  assert.equal((await post("/actions", { requestId: "unbound-read", tenantId: input.tenantId, userId: input.userId,
    actionId: "timetable-sync.read", pluginId: "timetable-sync", input: { tenantId: input.tenantId, userId: input.userId, term: COLLECTION_TERM } }, {})).status, 503);
  assert.equal((await collector.fetch(new Request(origin + "/health"))).status, 200);
});

test("collector service rejects malformed authority and non-POST overview reads", async t => {
  const f = studentCollectionFixture(); t.after(() => f.close());
  const input = await authority(f, await f.connect());
  for (const body of [{ tenantId: input.tenantId, userId: input.userId }, { ...input, extra: 1 },
    { ...input, tenantId: " " }, { ...input, sessionDigest: "short" }, { ...input, generation: -1 }, "nope"]) {
    const response = await post("/internal/student-overview", body, f.collectorEnv);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { status: "bad_request" });
  }
  assert.equal((await collector.fetch(new Request(origin + "/internal/student-overview"), f.collectorEnv)).status, 404);
});
