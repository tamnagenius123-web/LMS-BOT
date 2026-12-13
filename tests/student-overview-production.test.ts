import assert from "node:assert/strict";
import test from "node:test";
import { collectorService as collector } from "../workers/collector/src/index.js";
import { sessionDigest } from "../workers/gateway/src/browser-auth.js";
import { authorityStudentConnectionEnv } from "../workers/gateway/src/durable/authority-env.js";
import { studentCollectionFixture, COLLECTION_TERM } from "./student-collection-fixture.js";

// Real connection, gateway, named collector service and persisted timetable;
// only the school verification/capture and bucket transport are synthetic.
async function commitTimetable(f: ReturnType<typeof studentCollectionFixture>, cookie: string, courseCode: string) {
  const owner = await f.owner(cookie);
  const synced = await collector.fetch(new Request("https://collector.example/actions", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
      requestId: crypto.randomUUID(), ...owner, actionId: "timetable-sync.sync", pluginId: "timetable-sync",
      input: { ...owner, syncId: crypto.randomUUID(), term: COLLECTION_TERM, mappings: [], capture: {
        sourceLocator: "fixture://timetable", records: [{ courseCode, title: "합성 시간표 과목", section: "01",
          meetings: [{ dayOfWeek: "mon", periodText: "3-4", room: "FIXTURE-ROOM" }] }],
      } },
    }),
  }), { ...f.collectorEnv, AUDIT: { record: async () => null, complete: async () => {} } });
  assert.equal(synced.status, 200);
  assert.equal((await synced.json()).ok, true);
}

test("student overview carries the original connected session authority through the collector service binding", async t => {
  const f = studentCollectionFixture(); t.after(() => f.close());
  const cookie = await f.connect(), owner = await f.owner(cookie);
  await commitTimetable(f, cookie, "합성 (실습)/A%");
  const state = await authorityStudentConnectionEnv(f.env)!.connectionStatus(owner.tenantId, owner.userId);
  const expected = { ...owner, sessionDigest: await sessionDigest(cookie.slice(cookie.indexOf("=") + 1)), generation: state.generation };
  const binding = f.env.COLLECTOR!;
  let forwarded = 0;
  f.env.COLLECTOR = { async fetch(request) {
    assert.deepEqual(await request.clone().json(), expected);
    forwarded++;
    return binding.fetch(request);
  } };
  const response = await f.request("/api/student/overview", cookie);
  assert.equal(response.status, 200);
  assert.equal(forwarded, 1);
  const body = await response.json() as { updatedAt: string };
  assert.ok(!Number.isNaN(Date.parse(body.updatedAt)));
  assert.deepEqual(body, { status: "ready", updatedAt: body.updatedAt, term: { id: "2099-1", label: "2099학년도 1학기" }, periodTable: { status: "published", version: "ssu-periods/usaint-zcmw2102-2026-12-13", source: { url: "https://ecc.ssu.ac.kr:8443/sap/bc/webdynpro/SAP/ZCMW2102", retrievedOn: "2026-12-13" } },
    courses: [{ id: "2099-1/합성 (실습)%2FA%25/01", name: "합성 시간표 과목", schedule: "월 3-4", room: "FIXTURE-ROOM",
      meetings: [{ dayOfWeek: "mon", periodText: "3-4", room: "FIXTURE-ROOM", start: null, end: null }] }] });
  f.env.COLLECTOR = binding;
  const peerCookie = await f.connect();
  assert.deepEqual(await (await f.request("/api/student/overview", peerCookie)).json(),
    { status: "awaiting_collection", courses: [], updatedAt: null });
});

test("student overview accepts a 256-character committed course key and rejects a 257-character key", async t => {
  for (const [length, status] of [[246, 200], [247, 503]] as const) {
    const f = studentCollectionFixture(); t.after(() => f.close());
    const cookie = await f.connect();
    await commitTimetable(f, cookie, "가".repeat(length));
    assert.equal((await f.request("/api/student/overview", cookie)).status, status);
  }
});

test("verified students await collection when the bound collector has no committed timetable", async t => {
  const f = studentCollectionFixture(); t.after(() => f.close());
  const cookie = await f.connect();
  const response = await f.request("/api/student/overview", cookie);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "awaiting_collection", courses: [], updatedAt: null });
});

test("student overview stays 503 when the collector read model is unbound, and 401 signed out", async t => {
  const f = studentCollectionFixture(); t.after(() => f.close());
  const cookie = await f.connect();
  f.collectorEnv.VAULT = undefined;
  const response = await f.request("/api/student/overview", cookie);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: "unavailable" });
  const signedOut = await f.request("/api/student/overview");
  assert.equal(signedOut.status, 401);
  assert.deepEqual(await signedOut.json(), { status: "sign_in_required" });
});
