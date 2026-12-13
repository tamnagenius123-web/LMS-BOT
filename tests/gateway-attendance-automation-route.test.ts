import assert from "node:assert/strict";
import test from "node:test";
import { courseKeyOf } from "../packages/contracts/src/timetable.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import gateway from "../workers/gateway/src/index.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

// U34.1: the gateway entry point serves the attendance opt-in route to a verified student. Synthetic values only.
test("POST /api/student/attendance-automation reaches the opt-in route through the gateway", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const origin = "https://fixture.invalid", tenantId = "app:" + "a".repeat(32), course = courseKeyOf("2026-2", "SYN-101", "01");
  const env = { VAULT: fakeR2Bucket(), AUDIT: new SqliteAudit(sql), APP_SESSIONS: { async readSession() {
    return { tenantId, userId: tenantId, studentMemoryVerified: true, enabledCapabilities: ["read-source"], revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" };
  } }, STUDENT_OVERVIEW: { async readOverview() {
    return { tenantId, userId: tenantId, status: "ready", updatedAt: "2026-12-01T00:00:00Z",
      courses: [{ id: course, name: "Synthetic course", schedule: null, room: null }] };
  } } };
  const send = (body: object, from = origin) => gateway.fetch(new Request(origin + "/api/student/attendance-automation", {
    method: "POST", headers: { origin: from, cookie: "__Host-lms-session=" + "q".repeat(43) },
    body: JSON.stringify({ requestId: crypto.randomUUID(), ...body }) }), env as never);
  const listed = await send({ action: "list" });
  assert.equal(listed.status, 200);
  assert.deepEqual((await listed.json() as { courses: { courseId: string; optIn: unknown }[] }).courses.map(c => [c.courseId, c.optIn]), [[course, null]]);
  assert.equal((await send({ action: "list" }, "https://elsewhere.invalid")).status, 403);
});
