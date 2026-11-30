import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BrowserTask } from "../packages/contracts/src/browser.js";
import gateway from "../workers/gateway/src/index.js";
import {
  nodeSqlitePort,
} from "../packages/vault/src/node-sqlite.js";
import {
  SqliteAudit,
} from "../packages/vault/src/sql-audit.js";
import {
  UserRuntimeAdmission,
} from "../workers/gateway/src/durable/user-runtime.js";

const OWNER = {
  tenantId: "tenant-fixture",
  userId: "student-fixture",
};
const NOW = "2098-12-31T23:00:00Z";
const TASK: BrowserTask = {
  ...OWNER,
  parentRunId: "run-fixture",
  taskId: "task-fixture",
  courseKey: null,
  service: "lms",
  goal: "read-source",
  sourcePlanRef: "source-fixture",
  expectedResultSchema: "source",
  overlayVersion: "v1",
  maxActions: 2,
  maxDecisionCalls: 1,
  deadline: "2099-01-01T00:00:00Z",
  profile: {
    profileId: "profile-fixture",
    service: "lms",
    authRevision: null,
    credentialFingerprint: "synthetic",
  },
};

function temporaryDatabase(t: test.TestContext): string {
  const directory = mkdtempSync(
    join(tmpdir(), "lms-ba03-"),
  );
  t.after(() => {
    rmSync(directory, {
      recursive: true,
      force: true,
    });
  });
  return join(directory, "runtime.sqlite");
}

test(
  "admission persists a pending job before acknowledging",
  async t => {
    const db = nodeSqlitePort(temporaryDatabase(t));
    try {
      const store = new UserRuntimeAdmission(
        db.sql,
        OWNER,
        () => NOW,
      );
      assert.equal(
        store.readStatus(TASK.parentRunId, TASK.taskId),
        null,
      );
      await store.admit(TASK);
      assert.deepEqual(
        store.readStatus(TASK.parentRunId, TASK.taskId),
        {
          task: TASK,
          status: "pending",
          admittedAt: NOW,
        },
      );
    } finally {
      db.close();
    }
  },
);

test(
  "response loss and reopen preserve the original pending job",
  async t => {
    const filename = temporaryDatabase(t);
    const first = nodeSqlitePort(filename);
    try {
      const store = new UserRuntimeAdmission(
        first.sql,
        OWNER,
        () => NOW,
      );
      // Admission commits; the caller never consumes its response.
      await store.admit(TASK);
    } finally {
      first.close();
    }
    const reopened = nodeSqlitePort(filename);
    try {
      const store = new UserRuntimeAdmission(
        reopened.sql,
        OWNER,
        () => "2098-12-31T23:01:00Z",
      );
      // The caller retries the same legitimate intent.
      await store.admit(structuredClone(TASK));
      assert.deepEqual(
        store.readStatus(TASK.parentRunId, TASK.taskId),
        {
          task: TASK,
          status: "pending",
          admittedAt: NOW,
        },
      );
      const row = reopened.sql.rows(
        "SELECT COUNT(*) AS count FROM browser_pending_jobs",
      )[0];
      assert.equal(row?.count, 1);
    } finally {
      reopened.close();
    }
  },
);

test(
  "a database write refusal leaves no pending job after reopen",
  async t => {
    const filename = temporaryDatabase(t);
    const db = nodeSqlitePort(filename);
    try {
      const store = new UserRuntimeAdmission(
        db.sql,
        OWNER,
        () => NOW,
      );
      // Local SQLite fault injection only.
      // Simulate storage refusing an ordinary insertion.
      db.sql.run(`
        CREATE TRIGGER fixture_refuses_write
        BEFORE INSERT ON browser_pending_jobs
        BEGIN
          SELECT RAISE(ABORT, 'fixture write refusal');
        END
      `);
      await assert.rejects(
        store.admit(TASK),
        /fixture write refusal/,
      );
      assert.equal(
        store.readStatus(TASK.parentRunId, TASK.taskId),
        null,
      );
    } finally {
      db.close();
    }
    const reopened = nodeSqlitePort(filename);
    try {
      const store = new UserRuntimeAdmission(
        reopened.sql,
        OWNER,
        () => NOW,
      );
      assert.equal(
        store.readStatus(TASK.parentRunId, TASK.taskId),
        null,
      );
      const row = reopened.sql.rows(
        "SELECT COUNT(*) AS count FROM browser_pending_jobs",
      )[0];
      assert.equal(row?.count, 0);
    } finally {
      reopened.close();
    }
  },
);

test("the real BA02 gateway stores pending status and its audit in the local fixture", async t => {
  const filename = temporaryDatabase(t);
  const db = nodeSqlitePort(filename);
  const origin = "https://gateway.example";
  try {
    const store = new UserRuntimeAdmission(db.sql, OWNER, () => NOW);
    const env = {
      APP_SESSIONS: { async readSession() {
        return { ...OWNER, enabledCapabilities: ["read-source"], expiresAt: TASK.deadline, revokedAt: null };
      } },
      BROWSER_TASKS: { async readTask() { return TASK; } },
      BROWSER_AUDIT: new SqliteAudit(db.sql),
      BROWSER_ADMISSION: { admitCurrent: (value: BrowserTask) => store.admit(value) },
    };
    const response = await gateway.fetch(new Request(origin + "/browser/tasks", {
      method: "POST",
      headers: { "content-type": "application/json", origin, cookie: "__Host-lms-session=" + "x".repeat(43) },
      body: JSON.stringify({
        requestId: "fixture-request",
        runId: TASK.parentRunId,
        taskId: TASK.taskId,
        sourcePlanRef: TASK.sourcePlanRef,
      }),
    }), env);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, value: { taskId: TASK.taskId } });
  } finally {
    db.close();
  }
  const reopened = nodeSqlitePort(filename);
  try {
    const store = new UserRuntimeAdmission(reopened.sql, OWNER, () => NOW);
    assert.equal(store.readStatus(TASK.parentRunId, TASK.taskId)?.status, "pending");
    const row = reopened.sql.rows(
      `SELECT outcome, execution FROM action_audit WHERE tenant_id = ? AND request_id = ?`,
      OWNER.tenantId, "browser:request:fixture-request",
    )[0];
    assert.equal(row?.outcome, "allowed");
    assert.equal(row?.execution, "succeeded");
  } finally {
    reopened.close();
  }
});
