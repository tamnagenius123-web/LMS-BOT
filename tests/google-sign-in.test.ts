import assert from "node:assert/strict";
import test from "node:test";
import gateway, { type GatewayEnv } from "../workers/gateway/src/index.js";
import { googleTenant, handleGoogleSignIn } from "../workers/gateway/src/google-sign-in.js";
import { authorityBrowserEnv } from "../workers/gateway/src/durable/authority-env.js";
import { readAppSession } from "../workers/gateway/src/browser-auth.js";
import { authorityFixture } from "./gateway-authority-fixture.js";

// DESIGN §6.1 / #964: "Google 계정으로 계속하기" is the application identity. The same Google account reaches the same
// app tenant on every device and after a sign-out; the AI key can be stored before the school is connected.
// Synthetic client, subject and tokens only; Google's token endpoint is a local stub.
const origin = "https://gateway.example", clientId = "synthetic-client.apps.googleusercontent.com";
const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const idToken = (claims: object) => `${b64({ alg: "RS256" })}.${b64(claims)}.sig`;
const claims = (over: object = {}) => ({ iss: "https://accounts.google.com", aud: clientId, sub: "1234567890",
  email: "student@example.com", email_verified: true, name: "합성 학생", exp: Math.floor(Date.now() / 1000) + 600, ...over });

function setup(token: object = claims()) {
  const fixture = authorityFixture();
  const env = { ...fixture.env, GOOGLE_OAUTH_CLIENT_ID: clientId, GOOGLE_OAUTH_CLIENT_SECRET: "synthetic-secret" } as GatewayEnv;
  const sent: URLSearchParams[] = [];
  const fetcher = async (_url: string, init: RequestInit) => {
    sent.push(new URLSearchParams(String(init.body)));
    return Response.json({ access_token: "synthetic", id_token: idToken(token), expires_in: 3600, token_type: "Bearer" });
  };
  const call = (path: string, cookie?: string) => handleGoogleSignIn(new Request(origin + path, { headers: cookie ? { cookie } : {} }),
    { ...env, APP_SESSIONS: authorityBrowserEnv(env).APP_SESSIONS }, fetcher);
  /** One full sign-in from this browser: start → Google consent (skipped) → callback. Returns the session cookie. */
  const signIn = async () => {
    const start = await call("/api/auth/google/start");
    assert.equal(start.status, 302);
    const consent = new URL(start.headers.get("location")!);
    assert.equal(consent.origin + consent.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    assert.equal(consent.searchParams.get("scope"), "openid email profile");
    assert.equal(consent.searchParams.get("code_challenge_method"), "S256");
    assert.equal(consent.searchParams.get("redirect_uri"), origin + "/api/auth/google/callback");
    const state = start.headers.get("set-cookie")!.split(";")[0]!;
    const done = await call(`/api/auth/google/callback?code=synthetic-code&state=${consent.searchParams.get("state")}`, state);
    return { done, cookie: done.headers.getSetCookie().find(c => c.startsWith("__Host-lms-session=") && !c.includes("Max-Age=0"))?.split(";")[0] };
  };
  return { fixture, env, sent, call, signIn };
}

test("a Google account signs in as its own app tenant, the same one on a second device", async () => {
  const s = setup();
  const first = await s.signIn(), second = await s.signIn();
  assert.equal(first.done.headers.get("location"), "/");
  assert.ok(first.cookie && second.cookie && first.cookie !== second.cookie);
  const owner = async (cookie: string) => readAppSession(cookie.split("=")[1]!, authorityBrowserEnv(s.env).APP_SESSIONS!);
  const a = await owner(first.cookie!), b = await owner(second.cookie!);
  assert.equal(a?.tenantId, await googleTenant("1234567890"));
  assert.equal(b?.tenantId, a?.tenantId, "the second device reaches the same tenant");
  assert.ok(await owner(first.cookie!), "signing in on the second device leaves the first signed in");
  assert.equal(a?.studentMemoryVerified, undefined, "a Google sign-in is not a school verification");
  assert.equal(s.sent[0]!.get("code_verifier")?.length, 43);
  const me = await (await s.call("/api/auth/me", first.cookie)).json();
  assert.deepEqual(me, { status: "signed_in", provider: "google", email: "student@example.com", name: "합성 학생",
    schoolVerified: false, googleSignIn: true });
  s.fixture.close();
});

test("a Google sign-in on an owner whose school login is verified can read without typing the school login again", async () => {
  const s = setup();
  const post = (path: string, cookie: string, body: unknown = {}) => gateway.fetch(new Request(origin + path, { method: "POST",
    headers: { origin, cookie, "content-type": "application/json" }, body: JSON.stringify(body) }),
  { ...s.env, LMS_VERIFY: { verify: async () => ({ status: "verified" as const }) } });
  const owner = (cookie: string) => readAppSession(cookie.split("=")[1]!, authorityBrowserEnv(s.env).APP_SESSIONS!);
  const first = await s.signIn();
  const connected = await post("/api/student/connect", first.cookie!, { loginId: "synthetic-student", password: "fixture-only-password" });
  assert.equal(connected.status, 200);
  const deviceA = connected.headers.getSetCookie().find(c => c.startsWith("__Host-lms-session="))!.split(";")[0]!;
  // A second device, and the same browser signing in again, reach the verified owner without a second school login,
  // so no school login has to run again and the other device is never signed out by one.
  const second = await s.signIn();
  assert.equal((await owner(second.cookie!))?.studentMemoryVerified, true, "the second device reads as school-verified");
  assert.equal((await owner(deviceA))?.studentMemoryVerified, true, "the first device stays signed in and verified");
  assert.equal((await (await s.call("/api/auth/me", second.cookie)).json()).schoolVerified, true);
  const overview = await gateway.fetch(new Request(origin + "/api/student/overview", { headers: { cookie: second.cookie! } }), s.env);
  assert.notEqual(overview.status, 403, "the overview gate admits the second device");
  // Once the school connection is gone, a new Google sign-in is no school verification.
  assert.equal((await post("/api/student/disconnect", second.cookie!)).status, 200);
  const third = await s.signIn();
  assert.equal((await owner(third.cookie!))?.studentMemoryVerified, undefined, "no verified connection, no verified session");
  s.fixture.close();
});

test("a forged state, a wrong audience or a stale token never signs in", async () => {
  const s = setup();
  const start = await s.call("/api/auth/google/start"), state = start.headers.get("set-cookie")!.split(";")[0]!;
  const forged = await s.call("/api/auth/google/callback?code=c&state=" + "f".repeat(64), state);
  assert.equal(forged.headers.get("location"), "/?google=failed");
  assert.ok(!forged.headers.getSetCookie().some(c => c.startsWith("__Host-lms-session=") && !c.includes("Max-Age=0")));
  for (const bad of [claims({ aud: "someone-else" }), claims({ exp: 1 }), claims({ iss: "https://evil.example" })]) {
    const t = setup(bad), { done, cookie } = await t.signIn();
    assert.equal(done.headers.get("location"), "/?google=failed");
    assert.equal(cookie, undefined);
    t.fixture.close();
  }
  const denied = await s.call("/api/auth/google/callback?error=access_denied&state=" + new URL(start.headers.get("location")!).searchParams.get("state"), state);
  assert.equal(denied.headers.get("location"), "/?google=denied");
  assert.deepEqual(await (await s.call("/api/auth/me")).json(), { status: "signed_out", googleSignIn: true });
  s.fixture.close();
});

test("without a configured client the button is withheld and start answers unavailable", async () => {
  const fixture = authorityFixture(), env = fixture.env as GatewayEnv;
  const me = await gateway.fetch(new Request(origin + "/api/auth/me"), env);
  assert.deepEqual(await me.json(), { status: "signed_out", googleSignIn: false });
  const start = await gateway.fetch(new Request(origin + "/api/auth/google/start"), env);
  assert.equal(start.headers.get("location"), "/?google=unavailable");
  fixture.close();
});

test("a Google-signed-in student can store the AI key before connecting the school", async () => {
  const s = setup();
  const { cookie } = await s.signIn();
  // The key route answers past its session gate (the provider check is the next step, not a 403).
  const response = await gateway.fetch(new Request(origin + "/api/student/ai-key", { headers: { cookie: cookie!, origin } }), s.env);
  assert.notEqual(response.status, 403);
  assert.notEqual(response.status, 401);
  s.fixture.close();
});
