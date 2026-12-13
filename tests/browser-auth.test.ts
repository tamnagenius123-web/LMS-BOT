import test from "node:test";
import assert from "node:assert/strict";
import gateway from "../workers/gateway/src/index.js";
import type { BrowserTask } from "../packages/contracts/src/browser.js";
import type { AuditRecord } from "../packages/contracts/src/gateway.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";

const task: BrowserTask = {
  tenantId: "tenant-a", userId: "student-a", parentRunId: "run-a", taskId: "task-a",
  courseKey: null, service: "lms", goal: "read-source", sourcePlanRef: "source-a",
  expectedResultSchema: "source", overlayVersion: "v1", maxActions: 2, maxDecisionCalls: 1,
  deadline: "2099-01-01T00:00:00Z",
  profile: { profileId: "profile-a", service: "lms", authRevision: null, credentialFingerprint: "synthetic" },
};
const body = { requestId: "request-a", runId: task.parentRunId, taskId: task.taskId, sourcePlanRef: task.sourcePlanRef };
const origin = "https://gateway.example";
const cookie = "__Host-lms-session=" + "a".repeat(43);
const request = (input: unknown, headers: Record<string, string> = {}) =>
  new Request(origin + "/browser/tasks", { method: "POST", body: JSON.stringify(input),
    headers: { "content-type": "application/json", origin, cookie, ...headers } });

function fixture(userId = task.userId) {
  const rows: AuditRecord[] = [], admitted: BrowserTask[] = [], lookups: string[] = [];
  const session = { tenantId: task.tenantId, userId, enabledCapabilities: ["read-source"],
    expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
  const env = {
    APP_SESSIONS: { async readSession(digest: string) {
      const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("a".repeat(43)));
      const expected = Array.from(new Uint8Array(raw), byte => byte.toString(16).padStart(2, "0")).join("");
      return digest === expected ? session : null;
    } },
    BROWSER_TASKS: { async readTask(tenant: string, user: string, run: string, id: string) {
      lookups.push([tenant, user, run, id].join("/"));
      return task; // Even a misrouted store response must be checked against the verified session.
    } },
    BROWSER_ADMISSION: { async admitCurrent(value: BrowserTask) {
      assert.equal(rows.at(-1)?.outcome, "allowed");
      admitted.push(value);
      return true;
    } },
    BROWSER_AUDIT: { async record(row: AuditRecord) { rows.push(row); return null; }, async complete() {} },
  };
  return { env, rows, admitted, lookups, session };
}

test("browser entrypoint resolves the app session and hands its stored task to admission after audit", async () => {
  const f = fixture();
  const response = await gateway.fetch(request(body), f.env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, value: { taskId: task.taskId } });
  assert.deepEqual(f.lookups, ["tenant-a/student-a/run-a/task-a"]);
  assert.deepEqual(f.admitted, [task]);
  assert.equal(f.rows[0]?.userId, task.userId);
});

test("foreign user, parent run, task and source ref are refused and attributed before admission", async () => {
  for (const [user, input] of [
    ["student-b", body], [task.userId, { ...body, runId: "run-b" }],
    [task.userId, { ...body, taskId: "task-b" }], [task.userId, { ...body, sourcePlanRef: "source-b" }],
  ] as const) {
    const f = fixture(user);
    const response = await gateway.fetch(request(input), f.env);
    assert.equal(response.status, 403);
    assert.deepEqual(f.rows.map(r => [r.userId, r.outcome]), [[user, "denied"]]);
    assert.equal(f.admitted.length, 0);
  }
});

test("missing, unknown, expired or revoked sessions and foreign origins cannot resolve a task", async () => {
  const f = fixture();
  for (const value of ["", "__Host-lms-session=" + "b".repeat(43), cookie + "; " + cookie])
    assert.equal((await gateway.fetch(request(body, { cookie: value }), f.env)).status, 401);
  assert.equal((await gateway.fetch(request(body, { origin: "https://elsewhere.example" }), f.env)).status, 403);
  assert.equal((await gateway.fetch(request(body, { origin: "" }), f.env)).status, 403);
  f.session.expiresAt = "2000-01-01T00:00:00Z";
  assert.equal((await gateway.fetch(request(body), f.env)).status, 401);
  f.session.expiresAt = "2099-01-01T00:00:00Z";
  Object.assign(f.session, { revokedAt: "2000-01-01T00:00:00Z" });
  assert.equal((await gateway.fetch(request(body), f.env)).status, 401);
  assert.equal(f.lookups.length, 0);
  assert.equal(f.admitted.length, 0);
});

test("browser requests reject JSON identity and fail closed without private bindings or committed audit", async () => {
  const f = fixture();
  assert.equal((await gateway.fetch(request({ ...body, tenantId: "tenant-b", userId: "student-b" }), f.env)).status, 400);
  assert.equal((await gateway.fetch(request(body))).status, 503);
  f.env.BROWSER_AUDIT.record = async () => { throw new Error("store unavailable"); };
  assert.equal((await gateway.fetch(request(body), f.env)).status, 503);
  assert.equal(f.admitted.length, 0);
});

test("SQLite readback separates a scoped denial and a revoked grant from an earlier admission", async t => {
  const f = fixture();
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  const admitted: BrowserTask[] = [];
  const env = { ...f.env, BROWSER_AUDIT: new SqliteAudit(sql),
    BROWSER_ADMISSION: { async admitCurrent(value: BrowserTask) { admitted.push(value); return true; } } };
  for (const status of [200, 200, 403, 403]) {
    const input = status === 200 ? body : { ...body, sourcePlanRef: "source-b" };
    assert.equal((await gateway.fetch(request(input), env)).status, status);
  }
  f.session.enabledCapabilities = [];
  assert.equal((await gateway.fetch(request(body), env)).status, 403);
  assert.deepEqual(sql.rows("SELECT outcome FROM action_audit ORDER BY id").map(r => r.outcome),
    ["allowed", "denied", "denied"]);
  assert.deepEqual(admitted, [task]);
});
