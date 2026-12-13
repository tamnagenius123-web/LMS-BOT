import assert from "node:assert/strict";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { readAppSession, sessionDigest } from "../workers/gateway/src/browser-auth.js";
import { authorityBrowserEnv, authorityStudentConnectionEnv } from "../workers/gateway/src/durable/authority-env.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import { handleStudentConnect, handleStudentConnectionStatus } from "../workers/gateway/src/student-connection.js";
import { authorityFixture } from "./gateway-authority-fixture.js";

const origin = "https://gateway.example";
const credential = { loginId: "recovery-fixture-student", password: "synthetic-recovery-password" };
const request = (path: string, cookie?: string, body?: unknown) => new Request(origin + path, {
  method: body === undefined ? "GET" : "POST",
  headers: { origin, "content-type": "application/json", ...(cookie ? { cookie } : {}) },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
function cookieOf(response: Response): string {
  const header = response.headers.get("set-cookie");
  assert.ok(header, "a connection must issue a cookie");
  return header.split(";")[0]!;
}
function assertCleared(response: Response): void {
  assert.equal(response.headers.get("set-cookie"),
    "__Host-lms-session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
}
const verified = { verify: async () => ({ status: "verified" as const }) };
const unconnected = {
  state: "unconnected", loginId: null, credential: "absent",
  verification: { status: "unavailable", reason: null },
  collection: { status: "not_started", reason: null }, updatedAt: null,
};

test("passive connection status leaves unusable cookies untouched", async t => {
  for (const kind of ["malformed", "unregistered", "unverified-legacy", "expired-legacy"] as const) {
    await t.test(kind, async t => {
      const f = authorityFixture(); t.after(f.close);
      const token = kind === "malformed" ? "invalid" : "a".repeat(64);
      if (kind === "unverified-legacy" || kind === "expired-legacy") {
        await f.runtime.putSession(await sessionDigest(token), {
          tenantId: "ssu", userId: "legacy-fixture-student", enabledCapabilities: ["read-source"],
          expiresAt: kind === "expired-legacy" ? "2000-01-01T00:00:00Z" : "2099-01-01T00:00:00Z",
          revokedAt: null, ...(kind === "expired-legacy" ? { studentMemoryVerified: true } : {}),
        });
      }
      f.restart();
      const response = await gateway.fetch(request("/api/student/connection", "__Host-lms-session=" + token), f.env);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), unconnected);
      assert.equal(response.headers.get("set-cookie"), null);
    });
  }
});

test("passive connection status leaves a revoked opaque cookie untouched after reconstruction", async t => {
  const f = authorityFixture(); t.after(f.close);
  const connected = await gateway.fetch(request("/api/student/connect", undefined, credential), { ...f.env, LMS_VERIFY: verified });
  assert.equal(connected.status, 200);
  const cookie = cookieOf(connected);
  assert.equal((await gateway.fetch(request("/api/student/disconnect", cookie, {}), f.env)).status, 200);
  f.restart();
  const response = await gateway.fetch(request("/api/student/connection", cookie), f.env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), unconnected);
  assert.equal(response.headers.get("set-cookie"), null);
});

test("a missing session binding preserves a present cookie while absent or malformed cookies stay distinguishable", async t => {
  const f = authorityFixture(); t.after(f.close);
  const connected = await gateway.fetch(request("/api/student/connect", undefined, credential), { ...f.env, LMS_VERIFY: verified });
  assert.equal(connected.status, 200);
  const cookie = cookieOf(connected);
  const env = { STUDENT_CONNECTION: authorityStudentConnectionEnv(f.env) };
  const unavailable = await handleStudentConnectionStatus(request("/api/student/connection", cookie), env);
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { status: "unavailable" });
  assert.equal(unavailable.headers.get("set-cookie"), null);

  const absent = await handleStudentConnectionStatus(request("/api/student/connection"), env);
  assert.equal(absent.status, 200);
  assert.deepEqual(await absent.json(), unconnected);
  assert.equal(absent.headers.get("set-cookie"), null);

  const malformed = await handleStudentConnectionStatus(
    request("/api/student/connection", "__Host-lms-session=invalid"), env);
  assert.equal(malformed.status, 200);
  assert.deepEqual(await malformed.json(), unconnected);
  assert.equal(malformed.headers.get("set-cookie"), null);
});

test("a missing Identity binding is unavailable rather than an invalid opaque session", async t => {
  for (const path of ["/api/student/connection", "/api/student/connect"]) {
    await t.test(path, async t => {
      const f = authorityFixture(); t.after(f.close);
      const connected = await gateway.fetch(request("/api/student/connect", undefined, credential), { ...f.env, LMS_VERIFY: verified });
      assert.equal(connected.status, 200);
      const cookie = cookieOf(connected);
      const partial = { USER_RUNTIME: f.env.USER_RUNTIME, USER_SECRET: f.env.USER_SECRET };
      const response = await gateway.fetch(request(path, cookie,
        path.endsWith("/connect") ? credential : undefined), partial);
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { status: "unavailable" });
      assert.equal(response.headers.get("set-cookie"), null);
      const recovered = await gateway.fetch(request("/api/student/connection", cookie), f.env);
      assert.equal(recovered.status, 200);
      assert.equal((await recovered.json()).state, "connected");
    });
  }
});

test("an explicit connect preserves its existing cookie when the session port is missing", async t => {
  const f = authorityFixture(); t.after(f.close);
  const connected = await gateway.fetch(request("/api/student/connect", undefined, credential), { ...f.env, LMS_VERIFY: verified });
  assert.equal(connected.status, 200);
  const response = await handleStudentConnect(request("/api/student/connect", cookieOf(connected), credential), {
    STUDENT_CONNECTION: authorityStudentConnectionEnv(f.env),
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: "unavailable" });
  assert.equal(response.headers.get("set-cookie"), null);
});

test("an Identity-only reader does not mistake a missing legacy Runtime reader for revocation", async t => {
  const f = authorityFixture(); t.after(f.close);
  const token = "c".repeat(64);
  await f.runtime.putSession(await sessionDigest(token), {
    tenantId: "ssu", userId: "legacy-fixture-student", enabledCapabilities: ["read-source"],
    expiresAt: "2099-01-01T00:00:00Z", revokedAt: null, studentMemoryVerified: true,
  });
  const response = await handleStudentConnectionStatus(request("/api/student/connection", "__Host-lms-session=" + token), {
    STUDENT_CONNECTION: authorityStudentConnectionEnv(f.env),
    APP_SESSIONS: authorityBrowserEnv({ USER_IDENTITY: f.env.USER_IDENTITY }).APP_SESSIONS,
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: "unavailable" });
  assert.equal(response.headers.get("set-cookie"), null);
});

test("temporary authority read failures preserve the existing connection cookie", async t => {
  for (const authority of ["identity", "secret"] as const) {
    await t.test(authority, async t => {
      const f = authorityFixture(); t.after(f.close);
      const connected = await gateway.fetch(request("/api/student/connect", undefined, credential), { ...f.env, LMS_VERIFY: verified });
      assert.equal(connected.status, 200);
      const cookie = cookieOf(connected);
      const session = await readAppSession(cookie.split("=")[1]!, authorityBrowserEnv(f.env).APP_SESSIONS!);
      assert.ok(session);
      const stores = authority === "identity" ? f.identityStores : f.secretStores;
      const store = stores.get(await authorityName(authority, session.tenantId))!;
      const execute = store.storage.sql.exec;
      store.storage.sql.exec = () => { throw new Error("synthetic storage outage"); };
      let response: Response;
      try { response = await gateway.fetch(request("/api/student/connection", cookie), f.env); }
      finally { store.storage.sql.exec = execute; }
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { status: "unavailable" });
      assert.equal(response.headers.get("set-cookie"), null);
      const recovered = await gateway.fetch(request("/api/student/connection", cookie), f.env);
      assert.equal(recovered.status, 200);
      assert.equal((await recovered.json()).state, "connected");
      assert.equal(recovered.headers.get("set-cookie"), null);
    });
  }
});

test("a verified retry preserves the owner and rotates its session", async t => {
  const f = authorityFixture(); t.after(f.close);
  const connected = await gateway.fetch(request("/api/student/connect", undefined, credential), { ...f.env, LMS_VERIFY: verified });
  assert.equal(connected.status, 200);
  const oldCookie = cookieOf(connected), sessions = authorityBrowserEnv(f.env).APP_SESSIONS!;
  const before = await readAppSession(oldCookie.split("=")[1]!, sessions);
  assert.ok(before);
  assert.deepEqual(before.enabledCapabilities, ["read-source"]);
  assert.equal(before.studentMemoryVerified, true);
  let verificationCalls = 0;
  const response = await gateway.fetch(request("/api/student/connect", oldCookie, credential), {
    ...f.env, LMS_VERIFY: { async verify(tenantId: string, userId: string) {
      verificationCalls++;
      assert.equal(tenantId, before.tenantId); assert.equal(userId, before.userId);
      return { status: "verified" as const };
    } },
  });
  assert.equal(response.status, 200); assert.equal(verificationCalls, 1);
  const nextCookie = cookieOf(response);
  assert.ok(nextCookie !== oldCookie, "successful retry must rotate the session");
  f.restart();
  const after = await readAppSession(nextCookie.split("=")[1]!, sessions);
  assert.ok(after);
  assert.equal(after.tenantId, before.tenantId); assert.equal(after.userId, before.userId);
  assert.deepEqual(after.enabledCapabilities, ["read-source"]);
  assert.equal(after.studentMemoryVerified, true);
  assert.equal(await readAppSession(oldCookie.split("=")[1]!, sessions), null);
  assert.equal(f.identityStores.size, 1); assert.equal(f.secretStores.size, 1);
  const readback = await gateway.fetch(request("/api/student/connection", nextCookie), f.env);
  assert.equal(readback.status, 200);
  assert.deepEqual((await readback.json()).verification, { status: "verified", reason: null });
});

test("collection and disconnect refuse an unknown session without changing cookies or dispatching collection", async t => {
  for (const path of ["/api/student/collect", "/api/student/disconnect"]) {
    await t.test(path, async t => {
      const f = authorityFixture(); t.after(f.close);
      let dispatches = 0;
      const response = await gateway.fetch(request(path, "__Host-lms-session=" + "b".repeat(64), {}), {
        ...f.env, COLLECT_DISPATCH: async () => { dispatches++; return { ok: false as const, reason: "must not dispatch" }; },
      });
      assert.equal(response.status, 401);
      assert.deepEqual(await response.json(), { status: "sign_in_required" });
      assert.equal(dispatches, 0);
      assert.equal(response.headers.get("set-cookie"), null);
    });
  }
});

// DP04.39: a cookie whose session the server ended is no session. The student's one submit takes the cookieless path:
// one school verification, a new session cookie in place of the dead one, the same tenant a cookieless connect reaches
// (no owner is inferred from the dead cookie or the typed login). Before, it answered 401 and only a second submit worked.
test("a connect with a server-ended session cookie signs in with one submit and replaces the dead cookie", async t => {
  const f = authorityFixture(); t.after(f.close);
  let verificationCalls = 0;
  const env = { ...f.env, LMS_VERIFY: { async verify() {
    verificationCalls++;
    return { status: "verified" as const };
  } } };
  const dead = "d".repeat(64);
  const response = await gateway.fetch(request("/api/student/connect", "__Host-lms-session=" + dead, credential), env);
  assert.equal(response.status, 200);
  assert.equal(verificationCalls, 1, "one school verification for one student submit");
  const token = cookieOf(response).split("=")[1]!;
  assert.notEqual(token, dead);
  const session = await readAppSession(token, authorityBrowserEnv(f.env).APP_SESSIONS!);
  assert.ok(session);
  assert.match(session.tenantId, /^app:[a-f0-9]{32}$/, "a cookieless connect's tenant, never one inferred from the dead cookie");
  assert.deepEqual(session.enabledCapabilities, ["read-source"]);
});

test("a connect with a server-ended session cookie that the school refuses writes nothing and clears the dead cookie", async t => {
  const f = authorityFixture(); t.after(f.close);
  const env = { ...f.env, LMS_VERIFY: { async verify() { return { status: "rejected" as const, reason: "synthetic refusal" }; } } };
  const response = await gateway.fetch(request("/api/student/connect", "__Host-lms-session=" + "d".repeat(64), credential), env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).verification.status, "rejected");
  assertCleared(response);
  assert.equal(f.identityStores.size, 0); assert.equal(f.secretStores.size, 0);
});

test("a delayed passive session read cannot clear a newer verified connection cookie", async t => {
  const f = authorityFixture(); t.after(f.close);
  const connected = await gateway.fetch(request("/api/student/connect", undefined, credential), { ...f.env, LMS_VERIFY: verified });
  assert.equal(connected.status, 200);
  const oldCookie = cookieOf(connected), sessions = authorityBrowserEnv(f.env).APP_SESSIONS!;
  let entered!: () => void, release!: () => void;
  const reading = new Promise<void>(resolve => { entered = resolve; });
  const gate = new Promise<void>(resolve => { release = resolve; });
  const delayed = gateway.fetch(request("/api/student/connection", oldCookie), {
    ...f.env, APP_SESSIONS: { async readSession(digest: string, hint?: string) {
      entered(); await gate;
      return sessions.readSession(digest, hint);
    } },
  });
  await reading;
  let retried: Response;
  try {
    retried = await gateway.fetch(request("/api/student/connect", oldCookie, credential), {
      ...f.env, LMS_VERIFY: { verify: async () => ({ status: "verified" as const }) },
    });
  } finally { release(); }
  assert.equal(retried.status, 200);
  const late = await delayed;
  assert.equal(late.status, 200);
  assert.deepEqual(await late.json(), unconnected);
  assert.equal(late.headers.get("set-cookie"), null);
  f.restart();
  const recovered = await gateway.fetch(request("/api/student/connection", cookieOf(retried)), f.env);
  assert.equal(recovered.status, 200);
  assert.deepEqual((await recovered.json()).verification, { status: "verified", reason: null });
});
