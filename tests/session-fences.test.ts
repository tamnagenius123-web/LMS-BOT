import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserTask } from "../packages/contracts/src/browser.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { handleBrowserTask } from "../workers/gateway/src/browser-auth.js";
import { UserRuntimeDO, runtimeBrowserEnv } from "../workers/gateway/src/durable/user-runtime-do.js";
import type { DoStorageLike } from "../workers/gateway/src/durable/do-sql.js";

const owner = "app:" + "a".repeat(32), other = "app:" + "b".repeat(32);
const session = { tenantId: owner, userId: owner, enabledCapabilities: ["read-source"],
  expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
const token = "s".repeat(43);
const digest = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))).toString("hex");
const task: BrowserTask = {
  tenantId: owner, userId: owner, parentRunId: "run", taskId: "task", courseKey: null,
  service: "lms", goal: "read-source", sourcePlanRef: "plan", expectedResultSchema: "source",
  overlayVersion: "v1", maxActions: 2, maxDecisionCalls: 1, deadline: "2099-01-01T00:00:00Z",
  profile: { profileId: "profile", service: "lms", authRevision: null, credentialFingerprint: "synthetic" },
};
function fixture() {
  const database = nodeSqlitePort();
  const storage: DoStorageLike = { sql: { exec(query, ...params) {
    const rows = database.sql.rows(query, ...params);
    return { toArray: () => rows };
  } }, transactionSync: operation => database.sql.transaction(operation) };
  return { ...database, storage, runtime: new UserRuntimeDO({ storage }) };
}
function intake(runtime: UserRuntimeDO, requestId: string, revokeAfterAudit = false) {
  const ports = runtimeBrowserEnv({ idFromName: name => name, get: () => runtime });
  return handleBrowserTask(new Request("https://gateway.example/browser/tasks", { method: "POST",
    headers: { origin: "https://gateway.example", cookie: "__Host-lms-session=" + token },
    body: JSON.stringify({ requestId, runId: "run", taskId: "task", sourcePlanRef: "plan" }),
  }), { ...ports, APP_SESSIONS: { readSession: async () => session }, BROWSER_AUDIT: {
    ...ports.BROWSER_AUDIT, async record(record) {
      const prior = await ports.BROWSER_AUDIT.record(record);
      if (revokeAfterAudit) await runtime.revokeSessionFences(owner, owner);
      return prior;
    },
  } });
}

test("app admission cannot bypass its fence through the legacy session store", async t => {
  const f = fixture(); t.after(f.close);
  await f.runtime.putSession(digest, session);
  await f.runtime.putTask(task);
  assert.equal((await intake(f.runtime, "no-fence")).status, 403);
  assert.equal(f.sql.rows("SELECT 1 FROM browser_pending_jobs").length, 0);
});

test("a durable app grant admits once and its revoked digest cannot be regranted after restart", async t => {
  const f = fixture(); t.after(f.close);
  await f.runtime.setSessionFence(digest, session);
  await f.runtime.setSessionFence(digest, session);
  await f.runtime.putTask(task);
  let runtime = new UserRuntimeDO({ storage: f.storage });
  assert.equal((await intake(runtime, "first")).status, 200);
  assert.equal((await intake(runtime, "first")).status, 200);
  assert.equal(f.sql.rows("SELECT 1 FROM browser_pending_jobs").length, 1);
  await runtime.revokeSessionFences(owner, owner);
  runtime = new UserRuntimeDO({ storage: f.storage });
  await assert.rejects(runtime.setSessionFence(digest, session), /revoked/);
  assert.equal((await intake(runtime, "after-revoke")).status, 403);
});

test("revocation after committed audit blocks the same transaction's pending-job write", async t => {
  const f = fixture(); t.after(f.close);
  await f.runtime.setSessionFence(digest, session);
  await f.runtime.putTask(task);
  assert.equal((await intake(f.runtime, "revoke-in-flight", true)).status, 403);
  assert.equal(f.sql.rows("SELECT 1 FROM browser_pending_jobs").length, 0);
  assert.equal(f.sql.rows("SELECT execution FROM action_audit")[0]?.execution, "failed");
});

test("fences reject changed or malformed grants and keep another owner's authority", async t => {
  const { SessionFences } = await import("../workers/gateway/src/durable/session-fences.js");
  const f = nodeSqlitePort(); t.after(f.close);
  const fences = new SessionFences(f.sql);
  fences.grant(digest, session);
  for (const invalid of [null, {}, { ...session, tenantId: "ssu" }, { ...session, userId: other },
    { ...session, revokedAt: "2026-11-30T00:00:00Z" }, { ...session, expiresAt: "2000-01-01T00:00:00Z" },
    { ...session, enabledCapabilities: ["invented"] }]) {
    assert.throws(() => fences.grant("c".repeat(64), invalid));
  }
  assert.throws(() => fences.grant("not-a-digest", session));
  assert.throws(() => fences.grant(digest, { ...session, enabledCapabilities: [] }), /immutable/);
  assert.throws(() => fences.grant(digest, { ...session, tenantId: other, userId: other }), /immutable/);
  const otherSession = { ...session, tenantId: other, userId: other };
  fences.grant("d".repeat(64), otherSession);
  fences.revoke(owner, owner);
  const restarted = new SessionFences(f.sql);
  assert.equal(restarted.current(digest), null);
  assert.deepEqual(restarted.current("d".repeat(64)), otherSession);
  assert.equal(restarted.current("missing"), null);
});

test("a persisted fence stops authorizing when the app session expires", async t => {
  const { SessionFences } = await import("../workers/gateway/src/durable/session-fences.js");
  const f = nodeSqlitePort(); t.after(f.close);
  const fences = new SessionFences(f.sql);
  const now = Date.now();
  fences.grant(digest, { ...session, expiresAt: new Date(now + 1000).toISOString() });
  t.mock.method(Date, "now", () => now + 1001);
  assert.equal(fences.current(digest), null);
});

test("legacy owner revocation removes every matching session despite malformed stored rows", async t => {
  const f = fixture(); t.after(f.close);
  await f.runtime.putSession("a".repeat(64), { ...session, tenantId: "ssu", userId: "one" });
  await f.runtime.putSession("b".repeat(64), { ...session, tenantId: "ssu", userId: "one" });
  await f.runtime.putSession("c".repeat(64), { ...session, tenantId: "ssu", userId: "two" });
  await f.runtime.putSession("d".repeat(64), { ...session, tenantId: "elsewhere", userId: "one" });
  f.sql.run("INSERT INTO app_sessions VALUES (?, ?)", "e".repeat(64), "broken-json");
  await f.runtime.revokeOwnerSessions("ssu", "one");
  const restarted = new UserRuntimeDO({ storage: f.storage });
  assert.equal(await restarted.readSession("a".repeat(64)), null);
  assert.equal(await restarted.readSession("b".repeat(64)), null);
  assert.ok(await restarted.readSession("c".repeat(64)));
  assert.ok(await restarted.readSession("d".repeat(64)));
});
