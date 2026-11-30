import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import type { BrowserTask } from "../packages/contracts/src/browser.js";
import type { AuditRecord } from "../packages/contracts/src/gateway.js";
import { handleBrowserTask } from "../workers/gateway/src/browser-auth.js";
import { doSqlPort, type DoStorageLike } from "../workers/gateway/src/durable/do-sql.js";
import {
  AppSessionStore,
  BrowserTaskStore,
  UserRuntimeDO,
  runtimeBrowserEnv,
  type UserRuntimeNamespaceLike,
} from "../workers/gateway/src/durable/user-runtime-do.js";
import { UserRuntimeAdmission } from "../workers/gateway/src/durable/user-runtime.js";

// Test double for the Durable Object storage surface, backed by node:sqlite.
// It stands in for ctx.storage: exec returns row arrays for statements that
// produce result columns and runs the rest; transactionSync brackets the
// operation in BEGIN IMMEDIATE / COMMIT with rollback on throw.
function fakeStorage(): DoStorageLike {
  const db = new DatabaseSync(":memory:");
  return {
    sql: {
      exec(query: string, ...params: (string | number | null)[]) {
        const stmt = db.prepare(query);
        if (stmt.columns().length > 0) {
          // SqlStorage cursors yield plain objects; node:sqlite yields
          // null-prototype rows, so spread them into plain objects.
          const rows = (stmt.all(...params) as Record<string, unknown>[]).map((row) => ({ ...row }));
          return { toArray: () => rows };
        }
        stmt.run(...params);
        return { toArray: () => [] as Record<string, unknown>[] };
      },
    },
    transactionSync<T>(operation: () => T): T {
      db.exec("BEGIN IMMEDIATE");
      try {
        const value = operation();
        db.exec("COMMIT");
        return value;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

const task: BrowserTask = {
  tenantId: "tenant-a", userId: "student-a", parentRunId: "run-a", taskId: "task-a",
  courseKey: null, service: "lms", goal: "read-source", sourcePlanRef: "source-a",
  expectedResultSchema: "source", overlayVersion: "v1", maxActions: 2, maxDecisionCalls: 1,
  deadline: "2099-01-01T00:00:00Z",
  profile: { profileId: "profile-a", service: "lms", authRevision: null, credentialFingerprint: "synthetic" },
};
const session = {
  tenantId: task.tenantId, userId: task.userId, enabledCapabilities: ["read-source"],
  expiresAt: "2099-01-01T00:00:00Z", revokedAt: null,
};

async function sessionDigest(cookieValue: string): Promise<string> {
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(cookieValue));
  return Array.from(new Uint8Array(raw), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

test("doSqlPort runs statements, returns rows and rolls back failed transactions", () => {
  const sql = doSqlPort(fakeStorage());
  sql.run("CREATE TABLE items (id TEXT PRIMARY KEY, n INTEGER NOT NULL) STRICT");
  sql.run("INSERT INTO items (id, n) VALUES (?, ?)", "a", 1);
  assert.deepEqual(sql.rows("SELECT id, n FROM items"), [{ id: "a", n: 1 }]);
  assert.throws(() =>
    sql.transaction(() => {
      sql.run("INSERT INTO items (id, n) VALUES (?, ?)", "b", 2);
      throw new Error("abort");
    }),
  );
  assert.deepEqual(sql.rows("SELECT id FROM items"), [{ id: "a" }]);
});

test("AppSessionStore round-trips a session by digest and rejects malformed digests", async () => {
  const store = new AppSessionStore(doSqlPort(fakeStorage()));
  const digest = await sessionDigest("a".repeat(43));
  assert.equal(await store.readSession(digest), null);
  await store.putSession(digest, session);
  assert.deepEqual(await store.readSession(digest), session);
  await assert.rejects(() => store.putSession("not-a-digest", session), TypeError);
});

test("BrowserTaskStore round-trips a task under its scope and misses foreign scopes", async () => {
  const store = new BrowserTaskStore(doSqlPort(fakeStorage()));
  assert.equal(await store.readTask(task.tenantId, task.userId, task.parentRunId, task.taskId), null);
  await store.putTask(task);
  assert.deepEqual(await store.readTask(task.tenantId, task.userId, task.parentRunId, task.taskId), task);
  assert.equal(await store.readTask("tenant-b", task.userId, task.parentRunId, task.taskId), null);
  await assert.rejects(() => store.putTask({ ...task, maxActions: 0 }), Error);
});

test("UserRuntimeDO audit inserts once and replays the stored entry with its completion", async () => {
  const runtime = new UserRuntimeDO({ storage: fakeStorage() });
  const record: AuditRecord = {
    requestId: "request-a", tenantId: "tenant-a", userId: "student-a", actionId: "browser.tasks",
    pluginId: "gateway", requestHash: "a".repeat(64), outcome: "allowed", reason: "session resolved",
    recordedAt: "2026-11-30T00:00:00Z",
  };
  // The inserting call resolves null; a replay writes nothing and resolves the stored entry.
  assert.equal(await runtime.recordAudit(record), null);
  const replay = await runtime.recordAudit(record);
  assert.deepEqual(replay?.record, record);
  assert.equal(replay?.completion, null);
  await runtime.completeAudit(record.tenantId, record.requestId, {
    execution: "succeeded", resultJson: "{}", completedAt: "2026-11-30T00:01:00Z",
  });
  const after = await runtime.recordAudit(record);
  assert.equal(after?.completion?.completedAt, "2026-11-30T00:01:00Z");
});

test("a durable intake requires the current session, original task and matching committed audit", async () => {
  const storage = fakeStorage();
  const runtime = new UserRuntimeDO({ storage });
  const digest = await sessionDigest("a".repeat(43));
  const guard = { sessionDigest: digest, auditId: "browser:request:guard-test" };
  await runtime.putSession(digest, session);
  await runtime.putTask(task);
  assert.equal(await runtime.admitCurrent(task, guard), false);
  const check = new UserRuntimeAdmission(doSqlPort(storage), task);
  assert.equal(check.readStatus(task.parentRunId, task.taskId), null);
});

test("an updated stored task cancels the earlier audited intake before queue insertion", async () => {
  const storage = fakeStorage();
  const runtime = new UserRuntimeDO({ storage });
  const ports = runtimeBrowserEnv({ idFromName: name => name, get: () => runtime });
  const token = "a".repeat(43);
  await runtime.putSession(await sessionDigest(token), session);
  await runtime.putTask(task);
  const env = { ...ports, BROWSER_AUDIT: { ...ports.BROWSER_AUDIT, async record(record: AuditRecord) {
    const previous = await ports.BROWSER_AUDIT.record(record);
    await runtime.putTask({ ...task, overlayVersion: "updated" });
    return previous;
  } } };
  const origin = "https://gateway.example";
  const response = await handleBrowserTask(new Request(origin + "/browser/tasks", { method: "POST",
    headers: { origin, cookie: "__Host-lms-session=" + token },
    body: JSON.stringify({ requestId: "task-change", runId: task.parentRunId, taskId: task.taskId, sourcePlanRef: task.sourcePlanRef }),
  }), env);
  assert.equal(response.status, 403);
  const sql = doSqlPort(storage);
  assert.equal(sql.rows("SELECT 1 FROM browser_pending_jobs").length, 0);
  assert.deepEqual(sql.rows("SELECT outcome,execution FROM action_audit"), [{ outcome: "allowed", execution: "failed" }]);
});

test("the runtime env drives POST /browser/tasks end to end", async () => {
  const storage = fakeStorage();
  const runtime = new UserRuntimeDO({ storage });
  await runtime.putSession(await sessionDigest("a".repeat(43)), session);
  await runtime.putTask(task);
  const namespace: UserRuntimeNamespaceLike = {
    idFromName: (name) => name,
    get: () => runtime,
  };
  const env = runtimeBrowserEnv(namespace);
  const origin = "https://gateway.example";
  const request = (cookieValue: string) =>
    new Request(origin + "/browser/tasks", {
      method: "POST",
      body: JSON.stringify({
        requestId: "request-a", runId: task.parentRunId, taskId: task.taskId, sourcePlanRef: task.sourcePlanRef,
      }),
      headers: { "content-type": "application/json", origin, cookie: "__Host-lms-session=" + cookieValue },
    });
  const response = await handleBrowserTask(request("a".repeat(43)), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, value: { taskId: task.taskId } });
  const check = new UserRuntimeAdmission(doSqlPort(storage), { tenantId: task.tenantId, userId: task.userId });
  assert.equal(check.readStatus(task.parentRunId, task.taskId)?.status, "pending");
  assert.equal((await handleBrowserTask(request("b".repeat(43)), env)).status, 401);
});
