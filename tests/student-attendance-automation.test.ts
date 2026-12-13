import assert from "node:assert/strict";
import test from "node:test";
import { courseKeyOf } from "../packages/contracts/src/timetable.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { handleAttendanceAutomation } from "../workers/gateway/src/student-attendance-automation.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

// U34.1: the student route over the opt-in ledger. Synthetic owners, courses and cookies only.
const origin = "https://fixture.invalid", cookie = "__Host-lms-session=" + "q".repeat(43);
const course = courseKeyOf("2026-2", "SYN-101", "01"), other = courseKeyOf("2026-2", "SYN-202", "02");

function fixture(t: { after(fn: () => void): void }) {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const state = { userId: "app:" + "a".repeat(32), verified: true, courses: [course, other, "opaque-course-1"] as string[] | null,
    now: "2026-12-05T10:00:00+09:00" };
  const tenantId = "app:" + "a".repeat(32);
  const env = { APP_SESSIONS: { async readSession() {
    return { tenantId, userId: state.userId, ...(state.verified ? { studentMemoryVerified: true } : {}),
      enabledCapabilities: ["read-source"], revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" };
  } }, STUDENT_OVERVIEW: { async readOverview() {
    return state.courses === null ? null : { tenantId, userId: state.userId, status: "ready", updatedAt: "2026-12-01T00:00:00Z",
      courses: state.courses.map(id => ({ id, name: "Synthetic " + id.slice(-2), schedule: null, room: null })) };
  } } };
  const bucket = fakeR2Bucket(), audit = new SqliteAudit(sql);
  const send = async (intent: object, init: { origin?: string; cookie?: string; method?: string } = {}) => {
    const response = await handleAttendanceAutomation(new Request(origin + "/api/student/attendance-automation", {
      method: init.method ?? "POST", headers: { origin: init.origin ?? origin, cookie: init.cookie ?? cookie },
      ...(init.method === "GET" ? {} : { body: JSON.stringify({ requestId: crypto.randomUUID(), ...intent }) }) }),
    env, bucket, audit, () => state.now);
    return { status: response.status, body: await response.json() as any };
  };
  return { state, send };
}

test("only a same-origin POST from a verified student session with a well-formed command is served", async t => {
  const { state, send } = fixture(t);
  assert.equal((await send({ action: "list" }, { method: "GET" })).status, 405);
  assert.equal((await send({ action: "list" }, { origin: "https://elsewhere.invalid" })).status, 403);
  assert.equal((await send({ action: "list" }, { cookie: "" })).status, 401);
  assert.equal((await send({ action: "list", extra: 1 })).status, 400);
  assert.equal((await send({ action: "grant", courseId: "opaque-course-1" })).status, 400, "an opaque id is never a grant scope");
  assert.equal((await send({ action: "list", requestId: "not a request id" })).status, 400);
  state.verified = false;
  assert.equal((await send({ action: "list" })).status, 403);
});

test("a grant for a course in the overview is versioned and idempotent, and the list shows it with its history", async t => {
  const { state, send } = fixture(t);
  const empty = await send({ action: "list" });
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body.courses.map((row: any) => [row.courseId, row.eligible, row.optIn]),
    [[course, true, null], [other, true, null], ["opaque-course-1", false, null]]);
  const grant = { action: "grant", courseId: course, requestId: "grant-once" };
  const granted = await send(grant);
  assert.equal(granted.status, 200);
  assert.deepEqual(granted.body, { changed: true, optIn: { courseKey: course, term: "2026-2", action: "online-attendance", version: 1,
    grantedAt: state.now, expiresAt: "2026-12-31T23:59:59+09:00", revokedAt: null } });
  assert.deepEqual(await send(grant), { status: 200, body: { changed: false, optIn: granted.body.optIn } },
    "a replayed request re-runs against the current ledger and changes nothing");
  assert.equal((await send({ ...grant, courseId: other })).status, 409, "a request id names one request");
  assert.deepEqual((await send({ action: "grant", courseId: course })).body, { changed: false, optIn: granted.body.optIn });
  const listed = await send({ action: "list" });
  assert.deepEqual(listed.body.courses[0], { courseId: course, name: "Synthetic 01", eligible: true, optIn: granted.body.optIn, attempts: [] });
  state.userId = "app:" + "b".repeat(32);
  assert.equal((await send({ action: "list" })).body.courses[0].optIn, null, "another student sees none of it");
});

test("a grant needs the course in the current overview and a term that has not ended", async t => {
  const { state, send } = fixture(t);
  assert.equal((await send({ action: "grant", courseId: courseKeyOf("2026-2", "SYN-999", "01") })).status, 404);
  state.courses = null;
  assert.equal((await send({ action: "grant", courseId: course })).status, 404);
  state.courses = [course];
  state.now = "2027-01-02T09:00:00+09:00";
  assert.equal((await send({ action: "grant", courseId: course })).status, 422);
  const summer = courseKeyOf("2026-summer", "SYN-303", "01");
  state.courses = [summer];
  assert.equal((await send({ action: "grant", courseId: summer })).status, 422, "a term with no known end is never granted");
});

test("a standing opt-in can always be revoked and seen, even after its course leaves the overview", async t => {
  const { state, send } = fixture(t);
  await send({ action: "grant", courseId: course });
  state.courses = null;
  const listed = await send({ action: "list" });
  assert.deepEqual(listed.body.courses.map((row: any) => [row.courseId, row.name, row.optIn.version]), [[course, null, 1]]);
  state.now = "2026-12-06T10:00:00+09:00";
  const revoked = await send({ action: "revoke", courseId: course });
  assert.equal(revoked.status, 200);
  assert.deepEqual([revoked.body.changed, revoked.body.optIn.version, revoked.body.optIn.revokedAt], [true, 2, state.now]);
  assert.deepEqual((await send({ action: "revoke", courseId: course })).body, { changed: false, optIn: revoked.body.optIn });
  assert.deepEqual((await send({ action: "revoke", courseId: other })).body, { changed: false, optIn: null });
});
