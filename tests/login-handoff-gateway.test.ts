import assert from "node:assert/strict";
import test from "node:test";
import { HANDOFF_LEASE_MS, type LoginHandoff } from "../packages/contracts/src/login-handoff.js";
import { authorityBrowserEnv, authorityStudentConnectionEnv } from "../workers/gateway/src/durable/authority-env.js";
import {
  handleLoginHandoffCancel, handleLoginHandoffResume, handleLoginHandoffStatus, withLoginHandoff, type LoginHandoffEnv,
} from "../workers/gateway/src/login-handoff.js";
import {
  handleStudentCollect, handleStudentConnect, LMS_VERIFICATION_BLOCKED_REASON, type LmsVerificationPort,
} from "../workers/gateway/src/student-connection.js";
import { authorityFixture } from "./gateway-authority-fixture.js";

// Issue #833 (BA09-lite) against the real Identity/Secret/Runtime
// authorities over SQLite, with an in-memory lease store. The password
// is a synthetic fixture string.
const origin = "https://gateway.example";
const proof = { kind: "credentials", loginId: "fixture-student", password: "fixture-password-not-a-real-one" };
const needsAction: LmsVerificationPort = { verify: async () => ({ status: "needs_user_action", reason: "school asks for MFA" }) };
const verified: LmsVerificationPort = { verify: async () => ({ status: "verified" }) };

function setup(t: { after(fn: () => void): void }, verify?: LmsVerificationPort) {
  const f = authorityFixture(); t.after(f.close);
  const leases = new Map<string, LoginHandoff>();
  const env: LoginHandoffEnv = {
    APP_SESSIONS: authorityBrowserEnv(f.env).APP_SESSIONS, STUDENT_CONNECTION: authorityStudentConnectionEnv(f.env)!,
    ...(verify ? { LMS_VERIFY: verify } : {}),
    LOGIN_HANDOFFS: { read: async key => leases.get(key) ?? null, write: async (key, h) => void leases.set(key, h) },
  };
  return { env, leases };
}
const post = (path: string, body: unknown, cookie = "", from = origin) => new Request(origin + path, {
  method: "POST", headers: { origin: from, cookie, "content-type": "application/json" }, body: JSON.stringify(body),
});
const get = (cookie: string) => new Request(origin + "/api/student/login-handoff", { headers: { cookie } });
const cookies = (r: Response) => r.headers.getSetCookie().map(c => c.split(";")[0]!);
const connect = withLoginHandoff(handleStudentConnect);

test("needs_user_action opens one lease behind a handoff cookie that cannot read anything", async t => {
  const { env, leases } = setup(t, needsAction);
  const first = await connect(post("/api/student/connect", { loginId: proof.loginId, password: proof.password }), env);
  assert.equal(((await first.json()) as { state: string }).state, "needs_user_action");
  const [handoff] = cookies(first);
  assert.match(handoff!, /^__Host-lms-handoff=[a-f0-9]{64}$/);
  assert.equal(leases.size, 1);
  const status = await (await handleLoginHandoffStatus(get(handoff!), env)).json() as { state: string; reason: string; detail: string };
  assert.deepEqual([status.state, status.reason, status.detail], ["open", "needs_user_action", "school asks for MFA"]);
  const again = await connect(post("/api/student/connect", { loginId: proof.loginId, password: proof.password }, handoff), env);
  assert.deepEqual(cookies(again), []);
  assert.equal(leases.size, 1);
  const collect = await handleStudentCollect(post("/api/student/collect", {}, handoff), env);
  assert.equal(collect.status, 401);
  assert.equal(JSON.stringify([...leases.values()]).includes(proof.password), false);
});

test("resume while live verification is unbound reports it honestly and keeps the lease open", async t => {
  const { env } = setup(t, needsAction);
  const [handoff] = cookies(await connect(post("/api/student/connect", { loginId: proof.loginId, password: proof.password }), env));
  const blocked = { ...env, LMS_VERIFY: undefined };
  const r = await handleLoginHandoffResume(post("/api/student/login-handoff/resume", proof, handoff), blocked);
  const body = await r.json() as { status: string; handoff: { state: string }; connection: { verification: { status: string; reason: string } } };
  assert.equal(body.status, "not_verified");
  assert.equal(body.handoff.state, "open");
  assert.deepEqual(body.connection.verification, { status: "unavailable", reason: LMS_VERIFICATION_BLOCKED_REASON });
  assert.deepEqual(cookies(r), []);
});

test("a verified resume closes the lease, issues the session and clears the handoff cookie", async t => {
  const { env, leases } = setup(t, needsAction);
  const [handoff] = cookies(await connect(post("/api/student/connect", { loginId: proof.loginId, password: proof.password }), env));
  const r = await handleLoginHandoffResume(post("/api/student/login-handoff/resume", proof, handoff), { ...env, LMS_VERIFY: verified });
  const body = await r.json() as { status: string; handoff: { state: string }; connection: { state: string } };
  assert.deepEqual([r.status, body.status, body.handoff.state, body.connection.state], [200, "resumed", "resumed", "connected"]);
  const set = cookies(r);
  assert.ok(set.some(c => c.startsWith("__Host-lms-session=") && c.length > 20));
  assert.ok(set.includes("__Host-lms-handoff="));
  assert.equal([...leases.values()][0]!.state, "resumed");
  const twice = await handleLoginHandoffResume(post("/api/student/login-handoff/resume", proof, handoff), { ...env, LMS_VERIFY: verified });
  assert.deepEqual([twice.status, ((await twice.json()) as { status: string }).status], [409, "not_open"]);
});

test("an expired or cancelled lease cannot be resumed and issues no session", async t => {
  const { env } = setup(t, needsAction);
  const [handoff] = cookies(await connect(post("/api/student/connect", { loginId: proof.loginId, password: proof.password }), env));
  const late = () => Date.now() + HANDOFF_LEASE_MS + 1;
  const expired = await handleLoginHandoffResume(post("/api/student/login-handoff/resume", proof, handoff), { ...env, LMS_VERIFY: verified }, late);
  assert.deepEqual([expired.status, ((await expired.json()) as { status: string }).status], [409, "expired"]);
  assert.deepEqual(cookies(expired), []);
  const cancelled = await handleLoginHandoffCancel(post("/api/student/login-handoff/cancel", {}, handoff), env);
  assert.equal(((await cancelled.json()) as { handoff: { state: string } }).handoff.state, "cancelled");
  const after = await handleLoginHandoffResume(post("/api/student/login-handoff/resume", proof, handoff), { ...env, LMS_VERIFY: verified });
  assert.equal(after.status, 409);
  assert.deepEqual(cookies(after), []);
});

test("a reauth_required collection fault opens a lease keyed to the connected student", async t => {
  const { env, leases } = setup(t, verified);
  const session = cookies(await handleStudentConnect(post("/api/student/connect", { loginId: proof.loginId, password: proof.password }), env))[0]!;
  const reauth = withLoginHandoff(async () => Response.json({
    state: "connected", collection: { status: "blocked", reason: "the school asks to sign in again", fault: "reauth_required" },
  }));
  const r = await reauth(post("/api/student/collect", {}, session), env);
  assert.deepEqual(cookies(r), []);
  assert.deepEqual([...leases.keys()].map(k => k.split(":")[0]), ["session"]);
  const status = await (await handleLoginHandoffStatus(get(session), env)).json() as { state: string; reason: string };
  assert.deepEqual([status.state, status.reason], ["open", "reauth_required"]);
});

test("cross-origin writes are refused and a student with no lease gets none", async t => {
  const { env } = setup(t, needsAction);
  assert.equal((await handleLoginHandoffResume(post("/api/student/login-handoff/resume", proof, "", "https://evil.example"), env)).status, 403);
  assert.equal((await handleLoginHandoffCancel(post("/api/student/login-handoff/cancel", {}, "", "https://evil.example"), env)).status, 403);
  assert.equal(((await (await handleLoginHandoffStatus(get(""), env)).json()) as { state: string }).state, "none");
  assert.equal((await handleLoginHandoffResume(post("/api/student/login-handoff/resume", proof), env)).status, 404);
});
