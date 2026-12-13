import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import {
  UserRuntimeDO,
  type UserRuntimeNamespaceLike,
} from "../workers/gateway/src/durable/user-runtime-do.js";
import type { DoStorageLike } from "../workers/gateway/src/durable/do-sql.js";

// Same ctx.storage test double as the BA16/entrypoint suites: node:sqlite
// underneath, plain-object rows and transactionSync bracketing on top.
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
const COOKIE_VALUE = "a".repeat(43);
const scope = { tenantId: "tenant-a", userId: "student-a" };
const session = {
  ...scope, enabledCapabilities: ["read-source"],
  expiresAt: "2099-01-01T00:00:00Z", revokedAt: null,
};
const overviewBody = {
  ...scope, status: "ready",
  courses: [{ id: "fixture-1", name: "Fixture course", schedule: "월 10:00", room: null }],
  updatedAt: null,
};

async function sessionDigest(cookieValue: string): Promise<string> {
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(cookieValue));
  return Array.from(new Uint8Array(raw), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function runtimeNamespace(runtime: UserRuntimeDO): UserRuntimeNamespaceLike {
  return { idFromName: (name) => name, get: () => runtime };
}

async function runtimeWithSession(): Promise<UserRuntimeDO> {
  const runtime = new UserRuntimeDO({ storage: fakeStorage() });
  await runtime.putSession(await sessionDigest(COOKIE_VALUE), session);
  return runtime;
}

const getOverview = (env: unknown, withCookie = true) =>
  gateway.fetch(
    new Request(origin + "/api/student/overview", {
      headers: withCookie ? { cookie: "__Host-lms-session=" + COOKIE_VALUE } : {},
    }),
    env as never,
  );

test("student overview resolves app sessions through the USER_RUNTIME binding alone", async () => {
  const runtime = await runtimeWithSession();
  const reads: Array<[string, string]> = [];
  const env = {
    USER_RUNTIME: runtimeNamespace(runtime),
    STUDENT_OVERVIEW: {
      readOverview: async (tenantId: string, userId: string) => {
        reads.push([tenantId, userId]);
        return overviewBody;
      },
    },
  };
  const response = await getOverview(env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "ready", courses: overviewBody.courses, updatedAt: null,
  });
  assert.deepEqual(reads, [[scope.tenantId, scope.userId]]);
});

test("student overview answers 401, not 503, without a cookie once sessions resolve through USER_RUNTIME", async () => {
  const runtime = await runtimeWithSession();
  const env = {
    USER_RUNTIME: runtimeNamespace(runtime),
    STUDENT_OVERVIEW: { readOverview: async () => overviewBody },
  };
  const response = await getOverview(env, false);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { status: "sign_in_required" });
});

test("student overview keeps the read-model boundary truthful: verified session, unbound source, 503", async () => {
  const runtime = await runtimeWithSession();
  const response = await getOverview({ USER_RUNTIME: runtimeNamespace(runtime) });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: "unavailable" });
});

test("student overview with no bindings at all stays 503", async () => {
  const response = await getOverview({});
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: "unavailable" });
});
