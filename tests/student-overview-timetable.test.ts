import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { withStudentWeb } from "../workers/gateway/src/web-serving.js";
import { createStudentFixture, owner, peer, tenantId, term, updatedAt } from "./student-overview-fixture.js";

test("student overview: actual gateway → owner-scoped committed timetable after SQLite reopen", async (t) => {
  const f = await createStudentFixture();
  t.after(f.close);
  const get = (token?: string) => gateway.fetch(new Request("https://student-fixture.invalid/api/student/overview", {
    headers: token ? { cookie: f.cookie(token) } : undefined,
  }), f.env);
  for (const token of [undefined, randomBytes(32).toString("base64url")]) {
    const denied = await get(token);
    assert.equal(denied.status, 401);
    assert.deepEqual(await denied.json(), { status: "sign_in_required" });
  }
  assert.deepEqual(f.reads, []);
  const ready = await get(f.ownerToken);
  assert.equal(ready.status, 200);
  assert.equal(ready.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await ready.json(), { status: "ready", updatedAt, term: { id: "2099-1", label: "2099학년도 1학기" }, periodTable: { status: "published", version: "ssu-periods/usaint-zcmw2102-2026-12-13", source: { url: "https://ecc.ssu.ac.kr:8443/sap/bc/webdynpro/SAP/ZCMW2102", retrievedOn: "2026-12-13" } },
    courses: [{ id: term + "/FIXTURE-001/01", name: f.names.owner, schedule: "월 3-4", room: "FIXTURE-ROOM",
      meetings: [{ dayOfWeek: "mon", periodText: "3-4", room: "FIXTURE-ROOM", start: null, end: null }] }] });
  assert.deepEqual(f.reads, [[tenantId, owner]]);
  const other = await get(f.peerToken);
  assert.equal(other.status, 200);
  const peerRows = JSON.stringify(await other.json());
  assert.ok(peerRows.includes(f.names.peer));
  assert.ok(!peerRows.includes(f.names.owner));
  assert.deepEqual(f.reads, [[tenantId, owner], [tenantId, peer]]);
  const absent = await gateway.fetch(new Request("https://student-fixture.invalid/api/student/overview", {
    headers: { cookie: f.cookie(f.ownerToken) },
  }), { ...f.env, STUDENT_OVERVIEW: { async readOverview() { return null; } } });
  assert.equal(absent.status, 200);
  assert.deepEqual(await absent.json(), { status: "disconnected", courses: [], updatedAt: null });
});

test("student overview stays 401 behind the same-origin HTML serving wrapper", async (t) => {
  const f = await createStudentFixture();
  t.after(f.close);
  const html = "<!doctype html><title>Synthetic wrapper response</title>";
  const served = withStudentWeb(gateway, () => html);
  const app = await served.fetch(new Request("https://student-fixture.invalid/"), f.env);
  assert.equal(app.status, 200);
  assert.equal(await app.text(), html);
  const denied = await served.fetch(new Request("https://student-fixture.invalid/api/student/overview"), f.env);
  assert.equal(denied.status, 401);
  assert.deepEqual(await denied.json(), { status: "sign_in_required" });
  assert.deepEqual(f.reads, []);
});
