import assert from "node:assert/strict";
import test from "node:test";
import type { BrowserTask } from "../packages/contracts/src/browser.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { handleBrowserTask, readAppSession, sessionDigest } from "../workers/gateway/src/browser-auth.js";
import { authorityBrowserEnv, authoritySignOutPorts } from "../workers/gateway/src/durable/authority-env.js";
import { SessionFences } from "../workers/gateway/src/durable/session-fences.js";
import { UserIdentityAuthority } from "../workers/gateway/src/durable/user-identity.js";
import { runtimeBrowserEnv } from "../workers/gateway/src/durable/user-runtime-do.js";
import { handleStudentSignOut, type SignOutPorts } from "../workers/gateway/src/student-sign-out.js";
import { authorityFixture } from "./gateway-authority-fixture.js";

// DP04.32: 로그아웃 ends this browser's app session on the server (the session row is revoked, not only the cookie
// cleared) and leaves the school connection, stored data and other devices alone; 모든 기기에서 로그아웃 ends every
// session of the owner. Synthetic owners and tokens only.
const hex = "a".repeat(32), owner = "app:" + hex;
const tokenA = `${hex}_${"1".repeat(64)}`, tokenB = `${hex}_${"2".repeat(64)}`;
const session = { tenantId: owner, userId: owner, enabledCapabilities: ["read-source"],
  expiresAt: "2099-01-01T00:00:00Z", revokedAt: null, studentMemoryVerified: true };
const origin = "https://gateway.example";
const CLEARED = "__Host-lms-session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";
const signOut = (token: string | null, init: { body?: string; headers?: Record<string, string>; method?: string; url?: string } = {}) =>
  new Request(init.url ?? origin + "/api/student/sign-out", { method: init.method ?? "POST", body: init.body ?? JSON.stringify({ scope: "this" }),
    headers: { origin, "sec-fetch-site": "same-origin", "content-type": "application/json",
      ...(token ? { cookie: "__Host-lms-session=" + token } : {}), ...init.headers } });

function ports() {
  const calls: string[] = [];
  const port: SignOutPorts = {
    async revokeSession(tenantId, userId, digest) { calls.push(`this ${tenantId === owner} ${userId === owner} ${digest.length}`); },
    async revokeAllSessions(tenantId, userId) { calls.push(`all ${tenantId === owner} ${userId === owner}`); },
  };
  return { calls, env: { APP_SESSIONS: { readSession: async () => session }, SIGN_OUT: port } };
}
const assertSignedOutHeaders = (response: Response) => {
  assert.equal(response.headers.get("set-cookie"), CLEARED);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("clear-site-data"), '"cache", "storage"');
};

test("sign-out revokes this browser's session or, when asked, every session; the cookie is cleared as issued", async () => {
  const { calls, env } = ports();
  const one = await handleStudentSignOut(signOut(tokenA), env);
  assert.equal(one.status, 200); assert.deepEqual(await one.json(), { status: "signed_out", scope: "this" });
  assertSignedOutHeaders(one);
  const all = await handleStudentSignOut(signOut(tokenA, { body: JSON.stringify({ scope: "all" }) }), env);
  assert.equal(all.status, 200); assert.deepEqual(await all.json(), { status: "signed_out", scope: "all" });
  assertSignedOutHeaders(all);
  assert.deepEqual(calls, ["this true true 64", "all true true"]);
  assert.doesNotMatch(JSON.stringify([...one.headers, ...all.headers]), new RegExp(tokenA));
});

test("sign-out is idempotent: no cookie, an ended session or an empty body all answer signed out", async () => {
  const { calls, env } = ports();
  for (const response of [await handleStudentSignOut(signOut(null), env),
    await handleStudentSignOut(signOut(tokenA), { ...env, APP_SESSIONS: { readSession: async () => null } }),
    await handleStudentSignOut(signOut(null, { body: "" }), env)]) {
    assert.equal(response.status, 200); assertSignedOutHeaders(response);
    assert.equal((await response.json()).status, "signed_out");
  }
  assert.deepEqual(calls, []);
});

test("cross-site, non-POST, plain-HTTP and malformed requests are refused and never clear the cookie", async () => {
  const { calls, env } = ports();
  for (const [request, status] of [
    [signOut(tokenA, { headers: { origin: "https://evil.example" } }), 403],
    [signOut(tokenA, { headers: { "sec-fetch-site": "cross-site" } }), 403],
    [signOut(tokenA, { url: "http://gateway.example/api/student/sign-out", headers: { origin: "http://gateway.example" } }), 403],
    [new Request(origin + "/api/student/sign-out", { method: "GET", headers: { origin, cookie: "__Host-lms-session=" + tokenA } }), 405],
    [signOut(tokenA, { body: JSON.stringify({ scope: "everyone" }) }), 400],
    [signOut(tokenA, { body: "{not json" }), 400],
  ] as const) {
    const response = await handleStudentSignOut(request, env);
    assert.equal(response.status, status); assert.equal(response.headers.get("set-cookie"), null);
  }
  assert.deepEqual(calls, []);
});

test("when the server cannot revoke, the browser is still signed out and the answer says the server did not confirm", async () => {
  const { env } = ports();
  const failing = { ...env, SIGN_OUT: { ...env.SIGN_OUT, async revokeSession() { throw new Error("authority down"); } } };
  const response = await handleStudentSignOut(signOut(tokenA), failing);
  assert.equal(response.status, 503); assertSignedOutHeaders(response);
  assert.deepEqual(await response.json(), { status: "revoke_unavailable" });
});

test("identity revokes one digest as a tombstone, keeps the epoch and the owner's other sessions, and drops its fence", async t => {
  const database = nodeSqlitePort(); t.after(() => database.close());
  const fenced: string[] = [];
  const identity = new UserIdentityAuthority(database.sql, async tenantId => tenantId === owner, {
    async setSessionFence() {}, async revokeSessionFences() {}, async revokeSessionFence(digest: string) { fenced.push(digest); } });
  const [a, b] = [await sessionDigest(tokenA), await sessionDigest(tokenB)];
  await identity.bind(owner, owner);
  await identity.putSession(owner, a, session, 0); await identity.putSession(owner, b, session, 0);
  await identity.revokeSession(owner, a);
  await identity.revokeSession(owner, a);
  assert.equal(await identity.readSession(owner, a), null);
  assert.deepEqual(await identity.readSession(owner, b), session);
  assert.equal(await identity.bind(owner, owner), 0, "no epoch bump: other devices stay signed in");
  await assert.rejects(identity.putSession(owner, a, session, 0), /conflict/, "a revoked digest cannot be regranted");
  assert.deepEqual(fenced, [a, a]);
  await assert.rejects(identity.revokeSession(owner, "not-a-digest"));
});

test("a fence revokes one digest and keeps the others", async t => {
  const database = nodeSqlitePort(); t.after(() => database.close());
  const fences = new SessionFences(database.sql), [a, b] = [await sessionDigest(tokenA), await sessionDigest(tokenB)];
  fences.grant(a, session); fences.grant(b, session);
  fences.revokeDigest(a); fences.revokeDigest(a); fences.revokeDigest("f".repeat(64));
  assert.equal(fences.current(a), null);
  assert.deepEqual(fences.current(b), session);
  assert.throws(() => fences.grant(a, session), /revoked/);
});

const task: BrowserTask = { tenantId: owner, userId: owner, parentRunId: "run", taskId: "task", courseKey: null,
  service: "lms", goal: "read-source", sourcePlanRef: "plan", expectedResultSchema: "source", overlayVersion: "v1",
  maxActions: 2, maxDecisionCalls: 1, deadline: "2099-01-01T00:00:00Z",
  profile: { profileId: "profile", service: "lms", authRevision: null, credentialFingerprint: "synthetic" } };

test("over the real authorities: the signed-out device is refused on its next request, the second device keeps working", async t => {
  const f = authorityFixture(); t.after(() => f.close());
  const browser = authorityBrowserEnv(f.env), sessions = browser.APP_SESSIONS!;
  const identity = f.env.USER_IDENTITY.get(f.env.USER_IDENTITY.idFromName(
    await (await import("../workers/gateway/src/durable/authority-scope.js")).authorityName("identity", owner)));
  await identity.bind(owner, owner);
  for (const token of [tokenA, tokenB]) await identity.putSession(owner, await sessionDigest(token), session, 0);
  await f.runtime.putTask(task);
  const intake = (token: string, requestId: string, reader: typeof sessions = sessions) => handleBrowserTask(new Request(origin + "/browser/tasks", { method: "POST",
    headers: { origin, cookie: "__Host-lms-session=" + token },
    body: JSON.stringify({ requestId, runId: "run", taskId: "task", sourcePlanRef: "plan" }) }),
  { ...runtimeBrowserEnv(f.env.USER_RUNTIME), APP_SESSIONS: reader });
  // A reader that still believes the session is valid: only the runtime fence, checked in the queue write, can refuse.
  const stale = { readSession: async () => session };
  assert.equal((await intake(tokenA, "before")).status, 200);

  const response = await handleStudentSignOut(signOut(tokenA), { APP_SESSIONS: sessions, SIGN_OUT: authoritySignOutPorts(f.env)! });
  assert.equal(response.status, 200);
  assert.equal(await readAppSession(tokenA, sessions), null, "the session read refuses the signed-out token at once");
  assert.equal((await intake(tokenA, "after")).status, 401, "and so does the next request");
  assert.equal((await intake(tokenA, "stale-reader", stale)).status, 403, "the runtime fence refuses it too");
  assert.deepEqual(await readAppSession(tokenB, sessions), session, "the second device is still signed in");
  assert.equal((await intake(tokenB, "second-device")).status, 200);
  assert.equal((await intake(tokenB, "second-device-fence", stale)).status, 200);

  const all = await handleStudentSignOut(signOut(tokenB, { body: JSON.stringify({ scope: "all" }) }),
    { APP_SESSIONS: sessions, SIGN_OUT: authoritySignOutPorts(f.env)! });
  assert.equal(all.status, 200);
  assert.equal(await readAppSession(tokenB, sessions), null);
  assert.equal((await intake(tokenB, "after-all")).status, 401);
  assert.equal((await intake(tokenB, "after-all-fence", stale)).status, 403);
});
