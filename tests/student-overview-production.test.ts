import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import type { AuditPort } from "../packages/contracts/src/gateway.js";
import collector from "../workers/collector/src/index.js";
import gateway from "../workers/gateway/src/index.js";
import {
  UserRuntimeDO,
  type UserRuntimeNamespaceLike,
} from "../workers/gateway/src/durable/user-runtime-do.js";
import type { DoStorageLike } from "../workers/gateway/src/durable/do-sql.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

type FakeR2Bucket = ReturnType<typeof fakeR2Bucket>;

// BE06: the production chain, end to end in-process. A verified session
// lives in the USER_RUNTIME object (the wiring suite's node:sqlite
// double); the gateway resolves STUDENT_OVERVIEW from a COLLECTOR
// service-binding fake that invokes the real collector fetch; the
// collector serves the read model committed into an R2-shaped fake
// bucket through its own /actions sync. Every gateway state stays
// truthful along the chain.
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
const COOKIE_VALUE = "b".repeat(43);
const tenantId = "fixture-tenant", userId = "fixture-user", term = "2099-1";
const audit: AuditPort = { record: async () => null, complete: async () => {} };

async function sessionDigest(cookieValue: string): Promise<string> {
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(cookieValue));
  return Array.from(new Uint8Array(raw), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function gatewayEnv(collectorEnv: unknown) {
  const runtime = new UserRuntimeDO({ storage: fakeStorage() });
  await runtime.putSession(await sessionDigest(COOKIE_VALUE), {
    tenantId, userId, enabledCapabilities: ["read-source"],
    expiresAt: "2099-01-01T00:00:00Z", revokedAt: null,
  });
  const namespace: UserRuntimeNamespaceLike = { idFromName: (name) => name, get: () => runtime };
  return {
    USER_RUNTIME: namespace,
    COLLECTOR: { fetch: (request: Request) => collector.fetch(request, collectorEnv as never) },
  };
}

const getOverview = (env: unknown, withCookie = true) =>
  gateway.fetch(
    new Request(origin + "/api/student/overview", {
      headers: withCookie ? { cookie: "__Host-lms-session=" + COOKIE_VALUE } : {},
    }),
    env as never,
  );

async function commitTimetable(bucket: FakeR2Bucket, courseCode: string): Promise<void> {
  const env = { VAULT: bucket, ACTIVE_TERM: term, AUDIT: audit };
  const synced = await collector.fetch(
    new Request("https://collector.example/actions", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        requestId: "req-sync-1", tenantId, userId, actionId: "timetable-sync.sync", pluginId: "timetable-sync",
        input: {
          tenantId, userId, syncId: "sync-1", term,
          capture: {
            sourceLocator: "fixture://timetable",
            records: [{
              courseCode, title: "합성 시간표 과목", section: "01",
              meetings: [{ dayOfWeek: "mon", periodText: "3-4", room: "FIXTURE-ROOM" }],
            }],
          },
          mappings: [],
        },
      }),
    }),
    env as never,
  );
  assert.equal(synced.status, 200);
}

test("student overview serves the collector's committed model through the service binding", async () => {
  const bucket = fakeR2Bucket();
  await commitTimetable(bucket, "합성 (실습)/A%");
  const env = await gatewayEnv({ VAULT: bucket, ACTIVE_TERM: term, AUDIT: audit });
  const response = await getOverview(env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "ready", updatedAt: null,
    courses: [{ id: "2099-1/합성 (실습)%2FA%25/01", name: "합성 시간표 과목", schedule: "월 3-4", room: "FIXTURE-ROOM" }],
  });
});

test("student overview accepts a 256-character committed course key and rejects a 257-character key", async () => {
  // The term, separators and section contribute ten more characters.
  for (const [length, status] of [[246, 200], [247, 503]] as const) {
    const bucket = fakeR2Bucket();
    await commitTimetable(bucket, "가".repeat(length));
    const env = await gatewayEnv({ VAULT: bucket, ACTIVE_TERM: term, AUDIT: audit });
    const response = await getOverview(env);
    assert.equal(response.status, status);
  }
});

test("student overview answers disconnected when the binding is live but nothing is committed", async () => {
  const env = await gatewayEnv({ VAULT: fakeR2Bucket(), ACTIVE_TERM: term, AUDIT: audit });
  const response = await getOverview(env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "disconnected", courses: [], updatedAt: null });
});

test("student overview stays 503 when the collector's read model is unbound, and 401 signed out", async () => {
  const env = await gatewayEnv({ ACTIVE_TERM: term, AUDIT: audit });
  const response = await getOverview(env);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: "unavailable" });
  const signedOut = await getOverview(env, false);
  assert.equal(signedOut.status, 401);
  assert.deepEqual(await signedOut.json(), { status: "sign_in_required" });
});
