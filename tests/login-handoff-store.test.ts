import assert from "node:assert/strict";
import test from "node:test";
import type { LoginHandoff } from "../packages/contracts/src/login-handoff.js";
import { runtimeLoginHandoffs, UserRuntimeDO } from "../workers/gateway/src/durable/user-runtime-do.js";
import { loadLoginHandoff, requestLoginHandoff } from "../apps/web/src/live/login-handoff.js";
import { storageFixture } from "./gateway-authority-fixture.js";

const lease: LoginHandoff = {
  handoffId: "h1", owner: { kind: "pending" }, reason: "needs_user_action", detail: "school asks for MFA",
  openedAt: "2026-12-13T00:00:00.000Z", deadline: "2026-12-13T00:30:00.000Z", state: "open", closedAt: null, attachment: null,
};
const pendingKey = "pending:" + "a".repeat(64);

test("the runtime object stores one lease per owner key and survives a restart", async () => {
  const state = storageFixture();
  const namespace = (runtime: UserRuntimeDO) => ({ idFromName: (n: string) => n, get: () => runtime as never });
  const store = runtimeLoginHandoffs(namespace(new UserRuntimeDO(state)));
  assert.equal(await store.read(pendingKey), null);
  await store.write(pendingKey, lease);
  await store.write(pendingKey, { ...lease, state: "resumed", closedAt: "2026-12-13T00:05:00.000Z" });
  const reopened = runtimeLoginHandoffs(namespace(new UserRuntimeDO(state)));
  assert.equal((await reopened.read(pendingKey))?.state, "resumed");
  await reopened.write("session:app:t1:app:t1", lease);
  assert.equal((await reopened.read("session:app:t1:app:t1"))?.handoffId, "h1");
});

test("malformed keys and leases are refused at the store boundary", async () => {
  const store = runtimeLoginHandoffs({ idFromName: n => n, get: () => new UserRuntimeDO(storageFixture()) as never });
  await assert.rejects(store.write("pending:short", lease), /owner key/);
  await assert.rejects(store.write("anything", lease), /owner key/);
  await assert.rejects(store.write(pendingKey, { ...lease, state: "done" as never }), /handoff/);
});

test("the live client reads status and posts resume and cancel same-origin, without echoing the proof", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fake = (body: unknown, status = 200) => (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return Response.json(body, { status });
  }) as typeof fetch;
  const view = { state: "open", handoffId: "h1", reason: "needs_user_action", detail: "x", openedAt: lease.openedAt, deadline: lease.deadline };
  assert.deepEqual(await loadLoginHandoff(fake(view)), { status: "ready", handoff: view });
  assert.deepEqual(await loadLoginHandoff(fake({ status: "unavailable" }, 503)), { status: "unavailable" });
  const resumed = await requestLoginHandoff("resume", fake({ status: "not_verified", handoff: view }), { loginId: "s", password: "p" });
  assert.deepEqual(resumed, { status: "not_verified", handoff: view });
  const sent = calls.at(-1)!;
  assert.equal(sent.url, "/api/student/login-handoff/resume");
  assert.equal(sent.init.credentials, "same-origin");
  assert.deepEqual(JSON.parse(String(sent.init.body)), { kind: "credentials", loginId: "s", password: "p" });
  assert.equal(JSON.stringify(resumed).includes("\"p\""), false);
  assert.deepEqual(await requestLoginHandoff("open", fake({ status: "open", handoff: view })), { status: "open", handoff: view });
  assert.equal(calls.at(-1)!.url, "/api/student/login-handoff");
  assert.deepEqual(await requestLoginHandoff("cancel", fake({ status: "expired", handoff: view }, 409)), { status: "expired", handoff: view });
  assert.equal(calls.at(-1)!.url, "/api/student/login-handoff/cancel");
  assert.deepEqual(await requestLoginHandoff("cancel", (async () => { throw new Error("offline"); }) as typeof fetch), { status: "unavailable" });
});
