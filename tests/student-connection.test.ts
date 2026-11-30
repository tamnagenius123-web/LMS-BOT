import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { BrowserTask } from "../packages/contracts/src/browser.js";
import type { AuditPort } from "../packages/contracts/src/gateway.js";
import { collectorService as collector } from "../workers/collector/src/index.js";
import gateway from "../workers/gateway/src/index.js";
import { readAppSession, sessionDigest } from "../workers/gateway/src/browser-auth.js";
import {
  authorityBrowserEnv, authorityStudentConnectionEnv,
} from "../workers/gateway/src/durable/authority-env.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import {
  LMS_VERIFICATION_BLOCKED_REASON, type LmsVerificationPort,
} from "../workers/gateway/src/student-connection.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";
import { authorityFixture } from "./gateway-authority-fixture.js";
import { studentCollectionAuthority } from "../workers/gateway/src/student-collection-authority.js";

// BE07: the student account connection flow, end to end in-process. The
// gateway's connection ports resolve from the bound Identity/Secret/Runtime
// authorities over SQLite, sealing into the
// U18 vault under a synthetic master key. No real credential appears
// anywhere: the fixture password is a synthetic string, and the suite
// asserts it never crosses a response or rests in plaintext.

const origin = "https://gateway.example";
const LOGIN_ID = "fixture-student";
const PASSWORD = "fixture-password-not-a-real-one";
const TENANT = "ssu";

async function sessionOf(f: ReturnType<typeof authorityFixture>, cookie: string) {
  const session = await readAppSession(cookie.split("=")[1]!, authorityBrowserEnv(f.env).APP_SESSIONS!);
  assert.ok(session, "issued session must resolve through its identity authority");
  return session;
}

async function secretFor(f: ReturnType<typeof authorityFixture>, tenantId: string) {
  return f.env.USER_SECRET.get(f.env.USER_SECRET.idFromName(await authorityName("secret", tenantId)));
}

const verified: LmsVerificationPort = { verify: async () => ({ status: "verified" }) };

test("student memory access requires successful identity verification on this particular app session", async t => {
  const f = authorityFixture(); t.after(f.close);
  const env = { ...f.env, MEMORY_BROKER: {
    async review() { return { items: [], next: null }; }, async handle() { return { status: 200 }; },
  } };
  let id = 0;
  const read = (path: string, cookie: string) => gateway.fetch(new Request(origin + path, { method: "POST",
    headers: { origin, cookie }, body: JSON.stringify({ requestId: "read-" + ++id,
      ...(path === "/memory/projections" ? { action: "read-projection", kind: "user" } : {}) }) }), env);
  // A session that exists without verification on it — the shape older
  // builds left behind — is the limited arm: since #753 connect itself
  // issues no session before verification, the gate is exercised against
  // an unverified app session seeded through the same ports the handler
  // issues through.
  const ports = authorityStudentConnectionEnv(f.env)!;
  const limitedTenant = "app:" + "1".repeat(32);
  const prepareIdentity = ports.prepareIdentity;
  assert.ok(prepareIdentity);
  await prepareIdentity(limitedTenant, limitedTenant);
  const limitedToken = "1".repeat(32) + "_" + "f".repeat(64);
  await ports.putSession(await sessionDigest(limitedToken), {
    tenantId: limitedTenant, userId: limitedTenant, enabledCapabilities: [],
    expiresAt: "2099-01-01T00:00:00Z", revokedAt: null,
  });
  const limited = "__Host-lms-session=" + limitedToken;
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

function connect(env: unknown, body: unknown = { loginId: LOGIN_ID, password: PASSWORD }, cookie?: string): Promise<Response> {
  return gateway.fetch(new Request(origin + "/api/student/connect", {
    method: "POST",
    headers: { "content-type": "application/json", origin, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  }), env as never);
}

function cookieOf(response: Response): string {
  const setCookie = response.headers.get("set-cookie");
  assert.ok(setCookie, "expected a set-cookie header");
  return setCookie.split(";")[0]!;
}

test("connect seals the credential, issues a session, and never echoes the password", async t => {
  const f = authorityFixture(); t.after(f.close);
  const response = await connect({ ...f.env, LMS_VERIFY: verified });
  assert.equal(response.status, 200);
  const setCookie = response.headers.get("set-cookie")!;
  assert.match(setCookie, /^__Host-lms-session=[0-9a-f]{32}_[0-9a-f]{64}; /);
  assert.match(setCookie, /HttpOnly; Secure; SameSite=Lax/);
  const body = await response.json() as Record<string, unknown>;
  assert.equal(body.state, "connected");
  assert.equal(body.loginId, LOGIN_ID);
  assert.deepEqual(body.verification, { status: "verified", reason: null });
  assert.deepEqual(body.collection, { status: "not_started", reason: null });
  assert.ok(!JSON.stringify(body).includes(PASSWORD), "the password must never be returned");
  // Sealed at rest: the stored envelope is ciphertext, not the password.
  const session = await sessionOf(f, cookieOf(response));
  assert.match(session.tenantId, /^app:[0-9a-f]{32}$/);
  assert.equal(session.userId, session.tenantId);
  assert.deepEqual(session.enabledCapabilities, ["read-source"]);
  assert.equal(session.studentMemoryVerified, true);
  const store = f.secretStores.get(await authorityName("secret", session.tenantId))!;
  const rows = store.sql.rows("SELECT envelope FROM credential_secrets");
  assert.equal(rows.length, 1);
  assert.ok(!String(rows[0]!.envelope).includes(PASSWORD), "the password must not rest in plaintext");
  const state = await (await secretFor(f, session.tenantId)).studentConnectionStatus(session.tenantId, session.userId);
  assert.equal(state.sealed, true);
  assert.equal(state.loginId, LOGIN_ID);
  const overview = await gateway.fetch(new Request(origin + "/api/student/overview", {
    headers: { cookie: cookieOf(response) },
  }), f.env);
  assert.equal(overview.status, 503, "verified users still see an honest unbound read-model state");
  assert.deepEqual(await overview.json(), { status: "unavailable" });
});

test("connect without verification seals and records the outcome but issues no session (#753)", async t => {
  const f = authorityFixture(); t.after(f.close);
  // The production default (unbound verifier port) first: the answer is
  // the sealed-but-unverified view, and no session cookie is issued.
  const response = await connect(f.env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("set-cookie"), null, "no session may be issued before verification");
  const body = await response.json() as { state: string; verification: { status: string; reason: string } };
  assert.equal(body.state, "connected");
  assert.equal(body.verification.status, "unavailable");
  assert.match(body.verification.reason, /BA12\.1/);
  // The sealed record is kept, with the outcome recorded against it.
  let tenantId = "", userId = "";
  const unavailable: LmsVerificationPort = { verify: async (tenant, user) => {
    tenantId = tenant; userId = user;
    return { status: "unavailable", reason: LMS_VERIFICATION_BLOCKED_REASON };
  } };
  const spied = await connect({ ...f.env, LMS_VERIFY: unavailable });
  assert.equal(spied.status, 200);
  assert.equal(spied.headers.get("set-cookie"), null);
  const state = await (await secretFor(f, tenantId)).studentConnectionStatus(tenantId, userId);
  assert.equal(state.sealed, true);
  assert.equal(state.loginId, LOGIN_ID);
  assert.equal(state.record?.verificationStatus, "unavailable");
  assert.equal(state.record?.verificationReason, LMS_VERIFICATION_BLOCKED_REASON);
  // With no session issued, the overview ladder still answers
  // sign_in_required and collect cannot be driven at all.
  const overview = await gateway.fetch(new Request(origin + "/api/student/overview"), f.env);
  assert.equal(overview.status, 401);
  assert.deepEqual(await overview.json(), { status: "sign_in_required" });
  const collect = await gateway.fetch(new Request(origin + "/api/student/collect", {
    method: "POST", headers: { origin },
  }), { ...f.env, COLLECT_DISPATCH: async () => { throw new Error("sessionless callers cannot dispatch"); } });
  assert.equal(collect.status, 401);
  assert.deepEqual(await collect.json(), { status: "sign_in_required" });
});

test("rejected verification fails with the verbatim reason, issues no session, and revokes the credential", async t => {
  const reason = "아이디 또는 비밀번호가 올바르지 않습니다.";
  let tenantId = "", userId = "";
  const rejecting: LmsVerificationPort = { verify: async (tenant, user) => {
    tenantId = tenant; userId = user; return { status: "rejected", reason };
  } };
  const f = authorityFixture(); t.after(f.close);
  const response = await connect({ ...f.env, LMS_VERIFY: rejecting });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("set-cookie"), null);
  const body = await response.json() as Record<string, unknown>;
  assert.equal(body.state, "failed");
  assert.deepEqual(body.verification, { status: "rejected", reason });
  const state = await (await secretFor(f, tenantId)).studentConnectionStatus(tenantId, userId);
  assert.equal(state.sealed, false);
  assert.equal(state.record?.verificationStatus, "rejected");
  assert.equal(state.record?.verificationReason, reason);
});

test("a needs_user_action outcome is its own state and issues no session (#753)", async t => {
  let tenantId = "", userId = "";
  const stalling: LmsVerificationPort = {
    verify: async (tenant, user) => {
      tenantId = tenant; userId = user;
      return { status: "needs_user_action", reason: "학교 로그인 페이지에서 제출이 멈췄어요." };
    },
  };
  const f = authorityFixture(); t.after(f.close);
  const response = await connect({ ...f.env, LMS_VERIFY: stalling });
  const body = await response.json() as Record<string, unknown>;
  assert.equal(body.state, "needs_user_action");
  assert.deepEqual(body.verification, { status: "needs_user_action", reason: "학교 로그인 페이지에서 제출이 멈췄어요." });
  assert.equal(response.headers.get("set-cookie"), null, "no session may be issued before verification");
  const state = await (await secretFor(f, tenantId)).studentConnectionStatus(tenantId, userId);
  assert.equal(state.sealed, true);
  assert.equal(state.record?.verificationStatus, "needs_user_action");
  const overview = await gateway.fetch(new Request(origin + "/api/student/overview"), f.env);
  assert.equal(overview.status, 401);
  assert.deepEqual(await overview.json(), { status: "sign_in_required" });
});

test("connection status is unconnected without a session and mirrors the record with one", async t => {
  const f = authorityFixture(); t.after(f.close);
  const anon = await gateway.fetch(new Request(origin + "/api/student/connection"), f.env);
  assert.equal((await anon.json() as { state: string }).state, "unconnected");
  const connected = await connect({ ...f.env, LMS_VERIFY: verified });
  const status = await gateway.fetch(new Request(origin + "/api/student/connection", {
    headers: { cookie: cookieOf(connected) },
  }), f.env);
  const body = await status.json() as Record<string, unknown>;
  assert.equal(body.state, "connected");
  assert.equal(body.loginId, LOGIN_ID);
});

test("disconnect revokes the credential, drops the record, and ends the session", async t => {
  const f = authorityFixture(); t.after(f.close);
  const connected = await connect({ ...f.env, LMS_VERIFY: verified });
  const cookie = cookieOf(connected);
  const session = await sessionOf(f, cookie);
  const env = f.env;
  const disconnected = await gateway.fetch(new Request(origin + "/api/student/disconnect", {
    method: "POST", headers: { origin, cookie },
  }), env);
  assert.equal(disconnected.status, 200);
  assert.equal((await disconnected.json() as { state: string }).state, "unconnected");
  assert.match(disconnected.headers.get("set-cookie")!, /Max-Age=0/);
  const state = await (await secretFor(f, session.tenantId)).studentConnectionStatus(session.tenantId, session.userId);
  assert.equal(state.sealed, false);
  assert.equal(state.record, null);
  const overview = await gateway.fetch(new Request(origin + "/api/student/overview", {
    headers: { cookie },
  }), env);
  assert.equal(overview.status, 401);
});

test("collect records the collector's verbatim refusal as blocked, and a completed dispatch as committed", async t => {
  const f = authorityFixture(); t.after(f.close);
  const connected = await connect({ ...f.env, LMS_VERIFY: verified });
  const cookie = cookieOf(connected);
  const blocked = await gateway.fetch(new Request(origin + "/api/student/collect", {
    method: "POST", headers: { origin, cookie },
  }), {
    ...f.env,
    COLLECT_DISPATCH: async () => ({ ok: false as const, reason: "collector composition ports are not bound" }),
  } as never);
  const blockedBody = await blocked.json() as Record<string, unknown>;
  assert.deepEqual(blockedBody.collection, { status: "blocked", reason: "collector composition ports are not bound" });
  const result = { roundId: "synthetic-round", sequence: 1, status: "collected",
    snapshotRef: { tenantId: (await sessionOf(f, cookie)).tenantId, artifactId: "synthetic-snapshot", revisionId: "1" },
    courses: [{ courseKey: "synthetic-course", status: "collected" }] };
  const committed = await gateway.fetch(new Request(origin + "/api/student/collect", {
    method: "POST", headers: { origin, cookie },
  }), {
    ...f.env,
    COLLECT_DISPATCH: async () => ({ ok: true as const, result }),
  } as never);
  const committedBody = await committed.json() as Record<string, unknown>;
  assert.deepEqual(committedBody.collection, { status: "committed", reason: null, result });
});

test("collect through the real collector binding surfaces its unbound refusal verbatim", async t => {
  const f = authorityFixture(); t.after(f.close);
  const connected = await connect({ ...f.env, LMS_VERIFY: verified });
  const response = await gateway.fetch(new Request(origin + "/api/student/collect", {
    method: "POST", headers: { origin, cookie: cookieOf(connected) },
  }), {
    ...f.env,
    COLLECTOR: { fetch: (request: Request) => collector.fetch(request, {} as never) },
  } as never);
  const body = await response.json() as { collection: { status: string; reason: string } };
  assert.equal(body.collection.status, "blocked");
  assert.match(body.collection.reason, /로그인 연결을 확인할 수 없어요/);
});

test("bad input, cross-origin posts, and unbound ports are refused truthfully", async t => {
  const f = authorityFixture(); t.after(f.close);
  const env = f.env;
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

test("sealing without a deployment master key fails closed", async t => {
  const f = authorityFixture({ LMS_BOT_MASTER_KEY: "" }); t.after(f.close);
  const response = await connect({ ...f.env, LMS_VERIFY: verified });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("set-cookie"), null);
});

test("a connected session reads its timetable and a new school-ID submission cannot select it", async t => {
  const term = "2099-1";
  const audit: AuditPort = { record: async () => null, complete: async () => {} };
  const bucket = fakeR2Bucket();
  const f = authorityFixture(); t.after(f.close);
  const collectorEnv = { VAULT: bucket, ACTIVE_TERM: term, AUDIT: audit,
    STUDENT_COLLECTION_AUTHORITY: studentCollectionAuthority(f.env) };
  const env = {
    ...f.env,
    COLLECTOR: { fetch: (request: Request) => collector.fetch(request, collectorEnv as never) },
  };
  const connected = await connect({ ...env, LMS_VERIFY: verified });
  const owner = await sessionOf(f, cookieOf(connected));
  const synced = await collector.fetch(new Request("https://collector.example/actions", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      requestId: "req-sync-1", tenantId: owner.tenantId, userId: owner.userId, actionId: "timetable-sync.sync", pluginId: "timetable-sync",
      input: {
        tenantId: owner.tenantId, userId: owner.userId, syncId: "sync-1", term,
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

  const overview = await gateway.fetch(new Request(origin + "/api/student/overview", {
    headers: { cookie: cookieOf(connected) },
  }), env as never);
  assert.equal(overview.status, 200);
  assert.deepEqual(await overview.json(), {
    status: "ready", updatedAt: null,
    courses: [{ id: "2099-1/FIX-1/01", name: "합성 시간표 과목", schedule: "월 3-4", room: "FIXTURE-ROOM" }],
  });

  // Even the same typed school ID starts an independent application identity.
  for (const loginId of ["other-student", LOGIN_ID]) {
    const other = await connect({ ...env, LMS_VERIFY: verified }, { loginId, password: PASSWORD });
    const otherOwner = await sessionOf(f, cookieOf(other));
    assert.notEqual(otherOwner.tenantId, owner.tenantId);
    assert.equal(otherOwner.userId, otherOwner.tenantId);
    const otherOverview = await gateway.fetch(new Request(origin + "/api/student/overview", {
      headers: { cookie: cookieOf(other) },
    }), env as never);
    assert.equal(otherOverview.status, 200);
    assert.deepEqual(await otherOverview.json(), { status: "awaiting_collection", courses: [], updatedAt: null });
  }
});

test("a verified legacy session reconnects without changing its owner or stored task", async t => {
  const f = authorityFixture(); t.after(f.close);
  const token = "c".repeat(64);
  await f.runtime.putSession(createHash("sha256").update(token).digest("hex"), {
    tenantId: TENANT, userId: LOGIN_ID, enabledCapabilities: ["read-source"], studentMemoryVerified: true,
    expiresAt: "2099-01-01T00:00:00Z", revokedAt: null,
  });
  const task: BrowserTask = {
    tenantId: TENANT, userId: LOGIN_ID, parentRunId: "legacy-run", taskId: "legacy-task",
    courseKey: null, service: "lms", goal: "read-source", sourcePlanRef: "legacy-plan", expectedResultSchema: "source",
    overlayVersion: "v1", maxActions: 2, maxDecisionCalls: 1, deadline: "2099-01-01T00:00:00Z",
    profile: { profileId: "legacy-profile", service: "lms", authRevision: null, credentialFingerprint: "synthetic" },
  };
  await f.runtime.putTask(task);
  const response = await connect({ ...f.env, LMS_VERIFY: verified }, undefined, "__Host-lms-session=" + token);
  assert.equal(response.status, 200);
  const session = await sessionOf(f, cookieOf(response));
  assert.equal(session.tenantId, TENANT);
  assert.equal(session.userId, LOGIN_ID);
  assert.deepEqual(session.enabledCapabilities, ["read-source"]);
  f.restart();
  assert.deepEqual(await f.runtime.readTask(TENANT, LOGIN_ID, task.parentRunId, task.taskId), task);
  const state = await f.runtime.studentConnectionStatus(TENANT, LOGIN_ID);
  assert.equal(state.loginId, LOGIN_ID);
  assert.equal(state.sealed, true);
  assert.equal(f.secretStores.size, 0, "legacy authority is retained without duplicating its credential");
});

test("an unverified legacy session cannot map a school ID or write credentials", async t => {
  const f = authorityFixture(); t.after(f.close);
  const token = "d".repeat(64);
  await f.runtime.putSession(createHash("sha256").update(token).digest("hex"), {
    tenantId: TENANT, userId: LOGIN_ID, enabledCapabilities: ["read-source"],
    expiresAt: "2099-01-01T00:00:00Z", revokedAt: null,
  });
  const response = await connect({ ...f.env, LMS_VERIFY: verified }, undefined, "__Host-lms-session=" + token);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { status: "sign_in_required" });
  assert.match(response.headers.get("set-cookie")!, /Max-Age=0/);
  assert.equal(f.state.sql.rows("SELECT 1 FROM sqlite_master WHERE name='credential_secrets'").length, 0);
  assert.equal(f.secretStores.size, 0);
  assert.equal(f.identityStores.size, 0);
});
