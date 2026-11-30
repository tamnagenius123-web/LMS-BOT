import assert from "node:assert/strict";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { currentAppSession, readAppSession } from "../workers/gateway/src/browser-auth.js";
import { authorityBrowserEnv } from "../workers/gateway/src/durable/authority-env.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import { authorityFixture } from "./gateway-authority-fixture.js";
import type { BrowserTask } from "../packages/contracts/src/browser.js";

const origin = "https://gateway.example";
const credential = { loginId: "same-synthetic-student", password: "fixture-only-password" };
const request = (path: string, body?: unknown, cookie?: string) => new Request(origin + path, {
  method: body === undefined ? "GET" : "POST",
  headers: { origin, ...(cookie ? { cookie } : {}), "content-type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const cookieOf = (response: Response) => response.headers.get("set-cookie")!.split(";")[0]!;
const verified = { verify: async () => ({ status: "verified" as const }) };

test("old unverified school-scoped sessions cannot read or mutate an existing student's authority", () => {
  assert.equal(currentAppSession({ tenantId: "ssu", userId: "guessed-school-id", enabledCapabilities: ["read-source"],
    expiresAt: "2099-01-01T00:00:00Z", revokedAt: null }), null);
});

test("independent app identities cannot select existing student data by typing the same school ID", async t => {
  const f = authorityFixture(); t.after(f.close);
  const a = await gateway.fetch(request("/api/student/connect", credential), { ...f.env, LMS_VERIFY: verified });
  let bTenant = "", bUser = "";
  const b = await gateway.fetch(request("/api/student/connect", credential), { ...f.env, LMS_VERIFY: {
    verify: async (tenant: string, user: string) => {
      bTenant = tenant; bUser = user;
      return { status: "unavailable" as const, reason: "synthetic unverified outcome" };
    },
  } });
  assert.equal(a.status, 200); assert.equal(b.status, 200);
  // Since #753 the unverified attempt issues no session at all, so its
  // independence is proven on the sealed record's owner instead of on a
  // second session: a distinct app identity, sealed under its own store.
  assert.equal(b.headers.get("set-cookie"), null);
  const sessions = authorityBrowserEnv(f.env).APP_SESSIONS!;
  const first = await readAppSession(cookieOf(a).split("=")[1]!, sessions);
  assert.ok(first); assert.match(first.tenantId, /^app:[a-f0-9]{32}$/);
  assert.equal(first.userId, first.tenantId);
  assert.match(bTenant, /^app:[a-f0-9]{32}$/);
  assert.equal(bUser, bTenant); assert.notEqual(first.tenantId, bTenant);
  const bSecret = f.env.USER_SECRET.get(f.env.USER_SECRET.idFromName(await authorityName("secret", bTenant)));
  const bState = await bSecret.studentConnectionStatus(bTenant, bUser);
  assert.equal(bState.sealed, true);
  assert.equal(bState.loginId, credential.loginId);
  f.restart();
  const readback = await gateway.fetch(request("/api/student/connection", undefined, cookieOf(a)), f.env);
  assert.equal((await readback.json()).verification.status, "verified");
  assert.equal(f.secretStores.size, 2);
  assert.equal(f.state.sql.rows("SELECT name FROM sqlite_master WHERE name='credential_secrets'").length, 0);
  for (const store of f.secretStores.values()) {
    assert.ok(!JSON.stringify(store.sql.rows("SELECT envelope FROM credential_secrets")).includes(credential.password));
  }
});

test("opaque identity drives durable browser admission and disconnect fences a race before queue insertion", async t => {
  const f = authorityFixture(); t.after(f.close);
  const connected = await gateway.fetch(request("/api/student/connect", credential), { ...f.env, LMS_VERIFY: verified });
  const cookie = cookieOf(connected), ports = authorityBrowserEnv(f.env);
  const owner = await readAppSession(cookie.split("=")[1]!, ports.APP_SESSIONS!); assert.ok(owner);
  const task: BrowserTask = { tenantId: owner.tenantId, userId: owner.userId, parentRunId: "run", taskId: "read",
    courseKey: null, service: "lms", goal: "read-source", sourcePlanRef: "plan", expectedResultSchema: "source",
    overlayVersion: "v1", maxActions: 2, maxDecisionCalls: 1, deadline: "2099-01-01T00:00:00Z",
    profile: { profileId: "fixture-profile", service: "lms", authRevision: null, credentialFingerprint: "synthetic" } };
  await f.runtime.putTask(task); f.restart();
  const body = { requestId: "admission", runId: "run", taskId: "read", sourcePlanRef: "plan" };
  assert.equal((await gateway.fetch(request("/browser/tasks", body, cookie), f.env)).status, 200);
  assert.equal(f.state.sql.rows("SELECT 1 FROM browser_pending_jobs").length, 1);
  const racedTask = { ...task, taskId: "raced" }; await f.runtime.putTask(racedTask);
  const audit = authorityBrowserEnv(f.env).BROWSER_AUDIT!;
  const raced = await gateway.fetch(request("/browser/tasks", { ...body, requestId: "race", taskId: "raced" }, cookie), {
    ...f.env, BROWSER_AUDIT: { ...audit, async record(record) {
      const previous = await audit.record(record);
      assert.equal((await gateway.fetch(request("/api/student/disconnect", {}, cookie), f.env)).status, 200);
      return previous;
    } },
  });
  assert.equal(raced.status, 403);
  assert.equal(f.state.sql.rows("SELECT 1 FROM browser_pending_jobs WHERE task_id='raced'").length, 0);
  f.restart();
  assert.equal((await gateway.fetch(request("/browser/tasks", body, cookie), f.env)).status, 401);
});

test("a partial injected session denial overrides bound authority ports", async t => {
  const f = authorityFixture(); t.after(f.close);
  const connected = await gateway.fetch(request("/api/student/connect", credential), { ...f.env, LMS_VERIFY: verified });
  const response = await gateway.fetch(request("/api/student/overview", undefined, cookieOf(connected)), {
    ...f.env, APP_SESSIONS: { readSession: async () => null }, STUDENT_OVERVIEW: { readOverview: async () => { throw new Error("must not read"); } },
  });
  assert.equal(response.status, 401);
});

test("overlapping reconnects cannot both reuse a source session invalidated by the first attempt", async t => {
  const f = authorityFixture(); t.after(f.close);
  const connected = await gateway.fetch(request("/api/student/connect", credential), { ...f.env, LMS_VERIFY: verified });
  const cookie = cookieOf(connected), sessions = authorityBrowserEnv(f.env).APP_SESSIONS!;
  let reads = 0, releaseReads!: () => void, enteredVerifier!: () => void;
  let rejectEarlier!: (result: { status: "rejected"; reason: string }) => void;
  const bothAuthenticated = new Promise<void>(resolve => { releaseReads = resolve; });
  const earlierVerifying = new Promise<void>(resolve => { enteredVerifier = resolve; });
  const earlierOutcome = new Promise<{ status: "rejected"; reason: string }>(resolve => { rejectEarlier = resolve; });
  const envFor = (newer: boolean) => ({
    ...f.env,
    APP_SESSIONS: { async readSession(digest: string, tenantHint?: string) {
      const session = await sessions.readSession(digest, tenantHint);
      if (++reads === 2) releaseReads();
      await bothAuthenticated;
      // Both read the old session, but the second must recheck it at the mutation boundary.
      if (newer) await earlierVerifying;
      return session;
    } },
    LMS_VERIFY: { async verify(_tenant: string, _user: string, material: { password: string }) {
      if (material.password === "earlier-synthetic-password") {
        enteredVerifier();
        return earlierOutcome;
      }
      return { status: "verified" as const };
    } },
  });
  const earlier = gateway.fetch(request("/api/student/connect",
    { ...credential, password: "earlier-synthetic-password" }, cookie), envFor(false));
  let newer: Response;
  try {
    newer = await gateway.fetch(request("/api/student/connect",
      { ...credential, password: "newer-synthetic-password" }, cookie), envFor(true));
  } finally {
    rejectEarlier({ status: "rejected", reason: "synthetic verification rejection" });
  }
  const stale = await earlier;
  assert.equal(newer.status, 503);
  assert.equal(stale.status, 200);
  assert.equal(newer.headers.get("set-cookie"), null);
  assert.equal(stale.headers.get("set-cookie"), null);
  f.restart();
  const readback = await gateway.fetch(request("/api/student/connection", undefined, cookie), f.env);
  const state = await readback.json();
  assert.equal(readback.status, 200);
  assert.equal(state.state, "unconnected");
  assert.equal(state.credential, "absent");
});

test("a delayed collection cannot mark a newer connection committed", async t => {
  const f = authorityFixture(); t.after(f.close);
  const connected = await gateway.fetch(request("/api/student/connect", credential), { ...f.env, LMS_VERIFY: verified });
  const cookie = cookieOf(connected);
  let entered!: () => void, finish!: () => void;
  const collecting = new Promise<void>(resolve => { entered = resolve; });
  const wait = new Promise<void>(resolve => { finish = resolve; });
  const stale = gateway.fetch(request("/api/student/collect", {}, cookie), { ...f.env,
    COLLECT_DISPATCH: async () => { entered(); await wait; return { ok: false, reason: "synthetic stale dispatch" }; },
  });
  await collecting;
  const newer = await gateway.fetch(request("/api/student/connect", credential, cookie), { ...f.env, LMS_VERIFY: verified });
  finish();
  assert.equal(newer.status, 200); assert.equal((await stale).status, 403);
  const status = await gateway.fetch(request("/api/student/connection", undefined, cookieOf(newer)), f.env);
  assert.equal((await status.json()).collection.status, "not_started");
});

test("a previously read session cannot reconnect after disconnect acknowledged revocation", async t => {
  const f = authorityFixture(); t.after(f.close);
  const connected = await gateway.fetch(request("/api/student/connect", credential), { ...f.env, LMS_VERIFY: verified });
  const cookie = cookieOf(connected), sessions = authorityBrowserEnv(f.env).APP_SESSIONS!;
  let entered!: () => void, finish!: () => void;
  const authenticated = new Promise<void>(resolve => { entered = resolve; });
  const wait = new Promise<void>(resolve => { finish = resolve; });
  const stale = gateway.fetch(request("/api/student/connect", credential, cookie), { ...f.env, LMS_VERIFY: verified,
    APP_SESSIONS: { async readSession(digest, hint) {
      const session = await sessions.readSession(digest, hint); entered(); await wait; return session;
    } },
  });
  await authenticated;
  assert.equal((await gateway.fetch(request("/api/student/disconnect", {}, cookie), f.env)).status, 200);
  finish();
  const result = await stale;
  assert.equal(result.status, 503); assert.equal(result.headers.get("set-cookie"), null);
  for (const store of f.secretStores.values()) assert.equal(store.sql.rows("SELECT 1 FROM credential_secrets").length, 0);
});

test("a stale authenticated collection cannot adopt a replacement connection's generation", async t => {
  const f = authorityFixture(); t.after(f.close);
  const connected = await gateway.fetch(request("/api/student/connect", credential), { ...f.env, LMS_VERIFY: verified });
  const cookie = cookieOf(connected), sessions = authorityBrowserEnv(f.env).APP_SESSIONS!;
  let entered!: () => void, finish!: () => void, dispatches = 0;
  const authenticated = new Promise<void>(resolve => { entered = resolve; });
  const wait = new Promise<void>(resolve => { finish = resolve; });
  const stale = gateway.fetch(request("/api/student/collect", {}, cookie), { ...f.env,
    APP_SESSIONS: { async readSession(digest, hint) {
      const session = await sessions.readSession(digest, hint); entered(); await wait; return session;
    } }, COLLECT_DISPATCH: async () => { dispatches++; return { ok: false, reason: "must not dispatch" }; },
  });
  await authenticated;
  const newer = await gateway.fetch(request("/api/student/connect", credential, cookie), f.env);
  assert.equal(newer.status, 200);
  assert.equal(newer.headers.get("set-cookie"), null, "the unverified replacement issues no session (#753)");
  finish();
  assert.notEqual((await stale).status, 200); assert.equal(dispatches, 0);
  const status = await gateway.fetch(request("/api/student/connection", undefined, cookie), f.env);
  const state = await status.json();
  assert.equal(state.verification.status, "unavailable"); assert.equal(state.collection.status, "not_started");
});
