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
import type { LmsVerificationPort } from "../workers/gateway/src/student-connection.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

// BE07: the student account connection flow, end to end in-process. The
// gateway's connection ports resolve from a USER_RUNTIME object over a
// node:sqlite double (the production test's pattern), sealing into the
// U18 vault under a synthetic master key. No real credential appears
// anywhere: the fixture password is a synthetic string, and the suite
// asserts it never crosses a response or rests in plaintext.

const MASTER_KEY = Buffer.from(new Uint8Array(32).fill(7)).toString("base64");
const origin = "https://gateway.example";
const LOGIN_ID = "fixture-student";
const PASSWORD = "fixture-password-not-a-real-one";
const TENANT = "ssu";

function fakeStorage(): { storage: DoStorageLike; db: DatabaseSync } {
  const db = new DatabaseSync(":memory:");
  const storage: DoStorageLike = {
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
  return { storage, db };
}

function runtimeWith(env: Record<string, string | undefined> = { LMS_BOT_MASTER_KEY: MASTER_KEY }) {
  const { storage, db } = fakeStorage();
  const runtime = new UserRuntimeDO({ storage }, env);
  const namespace: UserRuntimeNamespaceLike = { idFromName: (name) => name, get: () => runtime };
  return { runtime, namespace, db };
}

const verified: LmsVerificationPort = { verify: async () => ({ status: "verified" }) };

test("student memory access requires successful identity verification on this particular app session", async t => {
  const { namespace, db } = runtimeWith();
  t.after(() => db.close());
  const env = { USER_RUNTIME: namespace, MEMORY_BROKER: {
    async review() { return { items: [], next: null }; }, async handle() { return { status: 200 }; },
  } };
  let id = 0;
  const read = (path: string, cookie: string) => gateway.fetch(new Request(origin + path, { method: "POST",
    headers: { origin, cookie }, body: JSON.stringify({ requestId: "read-" + ++id,
      ...(path === "/memory/projections" ? { action: "read-projection", kind: "user" } : {}) }) }), env);
  const limited = cookieOf(await connect(env));
  const granted = cookieOf(await connect({ ...env, LMS_VERIFY: verified }));
  for (const path of ["/memory/review", "/memory/projections"]) {
    assert.equal((await read(path, limited)).status, 403);
    assert.equal((await read(path, granted)).status, 200);
  }
  const review = await (await read("/memory/review", granted)).json() as { canManage: boolean; decisionPath: string };
  assert.equal(review.canManage, true);
  assert.equal(review.decisionPath, "/api/student/memory/decisions");
  const decide = (cookie: string, path: string, action: object) => gateway.fetch(new Request(origin + path, { method: "POST",
    headers: { origin, cookie }, body: JSON.stringify({ requestId: "decision-" + ++id, operationId: "mine", ...action }) }), env);
  const keep = { action: "keep", artifactId: "exact-entry", revisionId: "exact-rev", contentHash: "exact-hash" };
  assert.equal((await decide(limited, review.decisionPath, keep)).status, 403);
  assert.equal((await decide(granted, review.decisionPath, keep)).status, 200);
  assert.equal((await decide(granted, "/memory/proposals", keep)).status, 403);
  assert.equal((await decide(granted, review.decisionPath, { action: "propose", sessionId: "one", turnRevision: "one" })).status, 400);
  assert.equal((await decide(granted, review.decisionPath, { ...keep, userId: "another" })).status, 400);
});

function connect(env: unknown, body: unknown = { loginId: LOGIN_ID, password: PASSWORD }): Promise<Response> {
  return gateway.fetch(new Request(origin + "/api/student/connect", {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify(body),
  }), env as never);
}

function cookieOf(response: Response): string {
  const setCookie = response.headers.get("set-cookie");
  assert.ok(setCookie, "expected a set-cookie header");
  return setCookie.split(";")[0]!;
}

test("connect seals the credential, issues a session, and never echoes the password", async () => {
  const { runtime, namespace, db } = runtimeWith();
  const response = await connect({ USER_RUNTIME: namespace, LMS_VERIFY: verified });
  assert.equal(response.status, 200);
  const setCookie = response.headers.get("set-cookie")!;
  assert.match(setCookie, /^__Host-lms-session=[0-9a-f]{64}; /);
  assert.match(setCookie, /HttpOnly; Secure; SameSite=Lax/);
  const body = await response.json() as Record<string, unknown>;
  assert.equal(body.state, "connected");
  assert.equal(body.loginId, LOGIN_ID);
  assert.deepEqual(body.verification, { status: "verified", reason: null });
  assert.deepEqual(body.collection, { status: "not_started", reason: null });
  assert.ok(!JSON.stringify(body).includes(PASSWORD), "the password must never be returned");
  // Sealed at rest: the stored envelope is ciphertext, not the password.
  const rows = db.prepare("SELECT envelope FROM credential_secrets").all() as { envelope: string }[];
  assert.equal(rows.length, 1);
  assert.ok(!rows[0]!.envelope.includes(PASSWORD), "the password must not rest in plaintext");
  const state = await runtime.studentConnectionStatus(TENANT, LOGIN_ID);
  assert.equal(state.sealed, true);
  assert.equal(state.loginId, LOGIN_ID);
});

test("connect with no verifier bound reports sealed-but-unverified, and the session passes the overview 401 ladder", async () => {
  const { namespace } = runtimeWith();
  const response = await connect({ USER_RUNTIME: namespace });
  assert.equal(response.status, 200);
  const body = await response.json() as { state: string; verification: { status: string; reason: string } };
  assert.equal(body.state, "connected");
  assert.equal(body.verification.status, "unavailable");
  assert.match(body.verification.reason, /BA12\.1/);
  // The issued session is real: the overview now answers its truthful
  // source-unbound 503 instead of the 401 the live E2E measured for
  // every caller before this flow existed.
  const overview = await gateway.fetch(new Request(origin + "/api/student/overview", {
    headers: { cookie: cookieOf(response) },
  }), { USER_RUNTIME: namespace } as never);
  assert.equal(overview.status, 503);
  assert.deepEqual(await overview.json(), { status: "unavailable" });
});

test("rejected verification fails with the verbatim reason, issues no session, and revokes the credential", async () => {
  const reason = "아이디 또는 비밀번호가 올바르지 않습니다.";
  const rejecting: LmsVerificationPort = { verify: async () => ({ status: "rejected", reason }) };
  const { runtime, namespace } = runtimeWith();
  const response = await connect({ USER_RUNTIME: namespace, LMS_VERIFY: rejecting });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("set-cookie"), null);
  const body = await response.json() as Record<string, unknown>;
  assert.equal(body.state, "failed");
  assert.deepEqual(body.verification, { status: "rejected", reason });
  const state = await runtime.studentConnectionStatus(TENANT, LOGIN_ID);
  assert.equal(state.sealed, false);
  assert.equal(state.record?.verificationStatus, "rejected");
  assert.equal(state.record?.verificationReason, reason);
});

test("a needs_user_action outcome is its own state and still issues the session", async () => {
  const stalling: LmsVerificationPort = {
    verify: async () => ({ status: "needs_user_action", reason: "학교 로그인 페이지에서 제출이 멈췄어요." }),
  };
  const { namespace } = runtimeWith();
  const response = await connect({ USER_RUNTIME: namespace, LMS_VERIFY: stalling });
  const body = await response.json() as Record<string, unknown>;
  assert.equal(body.state, "needs_user_action");
  assert.deepEqual(body.verification, { status: "needs_user_action", reason: "학교 로그인 페이지에서 제출이 멈췄어요." });
  assert.ok(response.headers.get("set-cookie"));
});

test("connection status is unconnected without a session and mirrors the record with one", async () => {
  const { namespace } = runtimeWith();
  const anon = await gateway.fetch(new Request(origin + "/api/student/connection"), { USER_RUNTIME: namespace } as never);
  assert.equal((await anon.json() as { state: string }).state, "unconnected");
  const connected = await connect({ USER_RUNTIME: namespace, LMS_VERIFY: verified });
  const status = await gateway.fetch(new Request(origin + "/api/student/connection", {
    headers: { cookie: cookieOf(connected) },
  }), { USER_RUNTIME: namespace } as never);
  const body = await status.json() as Record<string, unknown>;
  assert.equal(body.state, "connected");
  assert.equal(body.loginId, LOGIN_ID);
});

test("disconnect revokes the credential, drops the record, and ends the session", async () => {
  const { runtime, namespace } = runtimeWith();
  const connected = await connect({ USER_RUNTIME: namespace, LMS_VERIFY: verified });
  const cookie = cookieOf(connected);
  const env = { USER_RUNTIME: namespace } as never;
  const disconnected = await gateway.fetch(new Request(origin + "/api/student/disconnect", {
    method: "POST", headers: { origin, cookie },
  }), env);
  assert.equal(disconnected.status, 200);
  assert.equal((await disconnected.json() as { state: string }).state, "unconnected");
  assert.match(disconnected.headers.get("set-cookie")!, /Max-Age=0/);
  const state = await runtime.studentConnectionStatus(TENANT, LOGIN_ID);
  assert.equal(state.sealed, false);
  assert.equal(state.record, null);
  const overview = await gateway.fetch(new Request(origin + "/api/student/overview", {
    headers: { cookie },
  }), env);
  assert.equal(overview.status, 401);
});

test("collect records the collector's verbatim refusal as blocked, and a completed dispatch as committed", async () => {
  const { namespace } = runtimeWith();
  const connected = await connect({ USER_RUNTIME: namespace, LMS_VERIFY: verified });
  const cookie = cookieOf(connected);
  const blocked = await gateway.fetch(new Request(origin + "/api/student/collect", {
    method: "POST", headers: { origin, cookie },
  }), {
    USER_RUNTIME: namespace,
    COLLECT_DISPATCH: async () => ({ ok: false as const, reason: "collector composition ports are not bound" }),
  } as never);
  const blockedBody = await blocked.json() as Record<string, unknown>;
  assert.deepEqual(blockedBody.collection, { status: "blocked", reason: "collector composition ports are not bound" });
  const committed = await gateway.fetch(new Request(origin + "/api/student/collect", {
    method: "POST", headers: { origin, cookie },
  }), {
    USER_RUNTIME: namespace,
    COLLECT_DISPATCH: async () => ({ ok: true as const }),
  } as never);
  const committedBody = await committed.json() as Record<string, unknown>;
  assert.deepEqual(committedBody.collection, { status: "committed", reason: null });
});

test("collect through the real collector binding surfaces its unbound refusal verbatim", async () => {
  const { namespace } = runtimeWith();
  const connected = await connect({ USER_RUNTIME: namespace, LMS_VERIFY: verified });
  const response = await gateway.fetch(new Request(origin + "/api/student/collect", {
    method: "POST", headers: { origin, cookie: cookieOf(connected) },
  }), {
    USER_RUNTIME: namespace,
    COLLECTOR: { fetch: (request: Request) => collector.fetch(request, {} as never) },
  } as never);
  const body = await response.json() as { collection: { status: string; reason: string } };
  assert.equal(body.collection.status, "blocked");
  assert.match(body.collection.reason, /not bound/);
});

test("bad input, cross-origin posts, and unbound ports are refused truthfully", async () => {
  const { namespace } = runtimeWith();
  const env = { USER_RUNTIME: namespace } as never;
  const badBody = await connect(env, { loginId: LOGIN_ID });
  assert.equal(badBody.status, 400);
  const crossOrigin = await gateway.fetch(new Request(origin + "/api/student/connect", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://evil.example" },
    body: JSON.stringify({ loginId: LOGIN_ID, password: PASSWORD }),
  }), env);
  assert.equal(crossOrigin.status, 403);
  const unbound = await connect({});
  assert.equal(unbound.status, 503);
});

test("sealing without a deployment master key fails closed", async () => {
  const { namespace } = runtimeWith({});
  const response = await connect({ USER_RUNTIME: namespace, LMS_VERIFY: verified });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("set-cookie"), null);
});

test("a connected session reads the committed timetable as ready, and disconnected before any collection", async () => {
  const term = "2099-1";
  const audit: AuditPort = { record: async () => null, complete: async () => {} };
  const bucket = fakeR2Bucket();
  const collectorEnv = { VAULT: bucket, ACTIVE_TERM: term, AUDIT: audit };
  const synced = await collector.fetch(new Request("https://collector.example/actions", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      requestId: "req-sync-1", tenantId: TENANT, userId: LOGIN_ID, actionId: "timetable-sync.sync", pluginId: "timetable-sync",
      input: {
        tenantId: TENANT, userId: LOGIN_ID, syncId: "sync-1", term,
        capture: {
          sourceLocator: "fixture://timetable",
          records: [{
            courseCode: "FIX-1", title: "합성 시간표 과목", section: "01",
            meetings: [{ dayOfWeek: "mon", periodText: "3-4", room: "FIXTURE-ROOM" }],
          }],
        },
        mappings: [],
      },
    }),
  }), collectorEnv as never);
  assert.equal(synced.status, 200);

  const { namespace } = runtimeWith();
  const env = {
    USER_RUNTIME: namespace,
    COLLECTOR: { fetch: (request: Request) => collector.fetch(request, collectorEnv as never) },
  };
  const connected = await connect({ ...env, LMS_VERIFY: verified });
  const overview = await gateway.fetch(new Request(origin + "/api/student/overview", {
    headers: { cookie: cookieOf(connected) },
  }), env as never);
  assert.equal(overview.status, 200);
  assert.deepEqual(await overview.json(), {
    status: "ready", updatedAt: null,
    courses: [{ id: "2099-1/FIX-1/01", name: "합성 시간표 과목", schedule: "월 3-4", room: "FIXTURE-ROOM" }],
  });

  // A second user, connected the same way but with nothing committed,
  // gets the honest empty state — not the first user's timetable.
  const other = await connect({ ...env, LMS_VERIFY: verified }, { loginId: "other-student", password: PASSWORD });
  const otherOverview = await gateway.fetch(new Request(origin + "/api/student/overview", {
    headers: { cookie: cookieOf(other) },
  }), env as never);
  assert.equal(otherOverview.status, 200);
  assert.deepEqual(await otherOverview.json(), { status: "disconnected", courses: [], updatedAt: null });
});
