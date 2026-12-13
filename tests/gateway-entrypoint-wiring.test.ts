import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import type { BrowserTask } from "../packages/contracts/src/browser.js";
import gateway from "../workers/gateway/src/index.js";
import { doSqlPort, type DoStorageLike } from "../workers/gateway/src/durable/do-sql.js";
import {
  UserRuntimeDO,
  type UserRuntimeNamespaceLike,
} from "../workers/gateway/src/durable/user-runtime-do.js";

// Same ctx.storage test double as the BA16 suite: node:sqlite underneath,
// plain-object rows and transactionSync bracketing on top.
function fakeStorage(): DoStorageLike {
  const db = new DatabaseSync(":memory:");
  return {
    sql: {
      exec(query: string, ...params: (string | number | null)[]) {
        const stmt = db.prepare(query);
        if (stmt.columns().length > 0) {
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

const origin = "https://gateway.example";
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

function runtimeNamespace(runtime: UserRuntimeDO): UserRuntimeNamespaceLike {
  return { idFromName: (name) => name, get: () => runtime };
}

test("feedback consent, manual schedule counts and withdrawal survive a runtime restart", async () => {
  const storage = fakeStorage();
  let runtime = new UserRuntimeDO({ storage });
  const token = "f".repeat(43);
  await runtime.putSession(await sessionDigest(token), session);
  const call = (body: object) => gateway.fetch(new Request(origin + "/api/student/feedback", {
    method: "POST", headers: { origin, cookie: "__Host-lms-session=" + token }, body: JSON.stringify(body),
  }), { USER_RUNTIME: runtimeNamespace(runtime) });
  const status = await call({ kind: "status" });
  assert.equal(status.status, 200);
  assert.equal(status.headers.get("cache-control"), "private, no-store");
  const initial = await status.json();
  assert.equal(initial.enabled, false);
  const command = (body: object) => call({ binding: initial.binding, ...body });
  assert.equal((await command({ kind: "preference", enabled: true, generation: 0 })).status, 200);
  runtime = new UserRuntimeDO({ storage });
  assert.equal((await (await call({ kind: "status" })).json()).enabled, true);
  const { id } = await (await command({ kind: "exposure", surface: "schedule", generation: 0 })).json();
  const summary = { version: 1, exposureId: id, counts: [{control:"refresh", signal:"activate", count:2}] };
  assert.deepEqual(await (await call({kind:"summary",summary})).json(), {result:"stored"});
  assert.deepEqual(await (await call({kind:"summary",summary})).json(), {result:"duplicate"});
  assert.equal((await call({kind:"summary",summary:{...summary, raw:"synthetic text"}})).status, 400);
  assert.equal((await command({kind:"exposure",surface:"connection"})).status, 400);
  assert.equal((await command({kind:"preference",enabled:false,generation:0})).status, 200);
  assert.equal((await call({kind:"summary",summary})).status, 403);
  assert.equal((await command({kind:"preference",enabled:true,generation:0})).status, 409);
  assert.equal((await command({kind:"preference",enabled:true,generation:1,binding:"stale"})).status, 409);
  assert.equal(doSqlPort(storage).rows("SELECT summary FROM feedback_exposure")[0]?.summary, JSON.stringify(summary));
});

const pingEnvelope = {
  requestId: "request-ping", tenantId: "tenant-a", userId: "student-a", input: { tenantId: "tenant-a" },
};

test("memory proposals resolve the verified user and write audit through USER_RUNTIME", async () => {
  const storage = fakeStorage(), runtime = new UserRuntimeDO({ storage });
  const cookie = "m".repeat(43);
  await runtime.putSession(await sessionDigest(cookie), { ...session, enabledCapabilities: ["write-internal"] });
  const response = await gateway.fetch(new Request(origin + "/memory/proposals", {
    method: "POST", headers: { origin, cookie: "__Host-lms-session=" + cookie },
    body: JSON.stringify({ action: "read", requestId: "read", operationId: "proposal" }),
  }), {
    USER_RUNTIME: runtimeNamespace(runtime),
    MEMORY_BROKER: { async handle(owner) {
      assert.deepEqual(owner, { tenantId: session.tenantId, userId: session.userId });
      return { status: 200, state: "pending" };
    } },
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).state, "pending");
  assert.equal(doSqlPort(storage).rows("SELECT execution FROM action_audit WHERE action_id='memory.proposal'")[0]?.execution, "succeeded");
});
const postActions = (env: unknown) =>
  gateway.fetch(
    new Request(origin + "/actions", {
      method: "POST", body: JSON.stringify(pingEnvelope), headers: { "content-type": "application/json" },
    }),
    env as never,
  );

test("actions dispatch through the durable audit when only USER_RUNTIME is bound", async () => {
  const storage = fakeStorage();
  const runtime = new UserRuntimeDO({ storage });
  const response = await postActions({ USER_RUNTIME: runtimeNamespace(runtime) });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, value: { worker: "gateway", status: "ok" } });
  // The audit row is in the object's durable store, not an in-memory map:
  // the action_audit table holds the ping record for this request.
  const rows = doSqlPort(storage).rows(
    "SELECT action_id FROM action_audit WHERE tenant_id = ? AND request_id = ?",
    "tenant-a",
    "request-ping",
  );
  assert.deepEqual(rows, [{ action_id: "gateway.ping" }]);
});

test("actions fail closed with 503 when no audit store is configured", async () => {
  const response = await postActions({});
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "action_unavailable");
});

test("browser tasks resolve through the USER_RUNTIME binding alone", async () => {
  const runtime = new UserRuntimeDO({ storage: fakeStorage() });
  await runtime.putSession(await sessionDigest("a".repeat(43)), session);
  await runtime.putTask(task);
  const response = await gateway.fetch(
    new Request(origin + "/browser/tasks", {
      method: "POST",
      body: JSON.stringify({
        requestId: "request-a", runId: task.parentRunId, taskId: task.taskId, sourcePlanRef: task.sourcePlanRef,
      }),
      headers: { "content-type": "application/json", origin, cookie: "__Host-lms-session=" + "a".repeat(43) },
    }),
    { USER_RUNTIME: runtimeNamespace(runtime) } as never,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, value: { taskId: task.taskId } });
});

test("explicitly injected ports take precedence over the USER_RUNTIME binding", async () => {
  const admitted: BrowserTask[] = [];
  const env = {
    APP_SESSIONS: {
      async readSession(digest: string) {
        return digest === (await sessionDigest("a".repeat(43))) ? session : null;
      },
    },
    BROWSER_TASKS: { async readTask() { return task; } },
    BROWSER_ADMISSION: { async admitCurrent(value: BrowserTask) { admitted.push(value); return true; } },
    BROWSER_AUDIT: { async record() { return null; }, async complete() {} },
    USER_RUNTIME: {
      idFromName: (name: string) => name,
      get: () => { throw new Error("binding must not be touched when ports are injected"); },
    },
  };
  const response = await gateway.fetch(
    new Request(origin + "/browser/tasks", {
      method: "POST",
      body: JSON.stringify({
        requestId: "request-a", runId: task.parentRunId, taskId: task.taskId, sourcePlanRef: task.sourcePlanRef,
      }),
      headers: { "content-type": "application/json", origin, cookie: "__Host-lms-session=" + "a".repeat(43) },
    }),
    env as never,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(admitted, [task]);
});

test("health answers without any binding", async () => {
  const response = await gateway.fetch(new Request(origin + "/health"), {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { worker: "gateway", status: "ok" });
});
