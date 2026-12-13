import assert from "node:assert/strict";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import type { LmsVerificationPort } from "../workers/gateway/src/student-connection.js";
import { authorityFixture } from "./gateway-authority-fixture.js";

// Issue #833 through the mounted gateway: needs_user_action, handoff,
// resume, then a verified session reads the connection. The lease store
// resolves from the USER_RUNTIME object, as in a deployment.
const origin = "https://gateway.example";
const proof = { loginId: "fixture-student", password: "fixture-password-not-a-real-one" };
let outcome: LmsVerificationPort = { verify: async () => ({ status: "needs_user_action", reason: "school asks for MFA" }) };
const LMS_VERIFY: LmsVerificationPort = { verify: (...args) => outcome.verify(...args) };
const call = (env: unknown, method: string, path: string, cookie = "", body?: unknown) => gateway.fetch(new Request(origin + path, {
  method, headers: { origin, cookie, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
}), env as never);
const firstCookie = (r: Response, name: string) => r.headers.getSetCookie().map(c => c.split(";")[0]!).find(c => c.startsWith(name + "="));

test("the mounted routes take a student from needs_user_action to a verified session", async t => {
  const f = authorityFixture(); t.after(f.close);
  const env = { ...f.env, LMS_VERIFY };
  const told = await call(env, "POST", "/api/student/connect", "", proof);
  assert.equal(((await told.json()) as { state: string }).state, "needs_user_action");
  assert.deepEqual(told.headers.getSetCookie(), []);
  const handoff = firstCookie(await call(env, "POST", "/api/student/login-handoff", "", {}), "__Host-lms-handoff")!;
  assert.ok(handoff);
  const status = await (await call(env, "GET", "/api/student/login-handoff", handoff)).json() as { state: string; reason: string };
  assert.deepEqual([status.state, status.reason], ["open", "needs_user_action"]);
  assert.equal((await call(env, "POST", "/api/student/collect", handoff, {})).status, 401);

  const stillBlocked = await call(env, "POST", "/api/student/login-handoff/resume", handoff, { kind: "credentials", ...proof });
  assert.equal(((await stillBlocked.json()) as { status: string }).status, "not_verified");

  outcome = { verify: async () => ({ status: "verified" }) };
  const resumed = await call(env, "POST", "/api/student/login-handoff/resume", handoff, { kind: "credentials", ...proof });
  assert.equal(((await resumed.json()) as { status: string }).status, "resumed");
  const session = firstCookie(resumed, "__Host-lms-session")!;
  assert.ok(session && session.length > 30);
  const connection = await (await call(env, "GET", "/api/student/connection", session)).json() as { state: string };
  assert.equal(connection.state, "connected");
  const after = await (await call(env, "GET", "/api/student/login-handoff", handoff)).json() as { state: string };
  assert.equal(after.state, "resumed");
});

test("the mounted cancel route closes the lease and a later resume is refused", async t => {
  const f = authorityFixture(); t.after(f.close);
  outcome = { verify: async () => ({ status: "needs_user_action", reason: "school asks for MFA" }) };
  const env = { ...f.env, LMS_VERIFY };
  await call(env, "POST", "/api/student/connect", "", proof);
  const handoff = firstCookie(await call(env, "POST", "/api/student/login-handoff", "", {}), "__Host-lms-handoff")!;
  const cancelled = await call(env, "POST", "/api/student/login-handoff/cancel", handoff, {});
  assert.deepEqual([cancelled.status, ((await cancelled.json()) as { handoff: { state: string } }).handoff.state], [200, "cancelled"]);
  assert.equal(((await (await call(env, "GET", "/api/student/login-handoff", handoff)).json()) as { state: string }).state, "cancelled");
  outcome = { verify: async () => ({ status: "verified" }) };
  const late = await call(env, "POST", "/api/student/login-handoff/resume", handoff, { kind: "credentials", ...proof });
  assert.equal(late.status, 409);
  assert.equal(firstCookie(late, "__Host-lms-session"), undefined);
});
