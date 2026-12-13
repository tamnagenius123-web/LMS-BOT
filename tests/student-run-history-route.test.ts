import assert from "node:assert/strict";
import test from "node:test";
import { sessionDigest } from "../workers/gateway/src/browser-auth.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import gateway from "../workers/gateway/src/index.js";
import { parseRunHistory } from "../packages/vault/src/run-history.js";
import { authorityFixture } from "./gateway-authority-fixture.js";

const token = "a".repeat(32) + "_" + "b".repeat(64);
const tenant = "app:" + token.slice(0, 32);
const other = "app:" + "c".repeat(32);
const session = { tenantId: tenant, userId: tenant, studentMemoryVerified: true,
  enabledCapabilities: ["read-source"], revokedAt: null, expiresAt: "2099-11-01T00:00:00Z" };
const request = (query = "", headers: Record<string, string> = {}) => new Request(
  "https://gateway.fixture.invalid/api/student/runs" + query,
  { headers: { cookie: "__Host-lms-session=" + token, ...headers } });
const run = (attemptId: string, settledUSD: number | null, outcome: "success" | "failure" = "success") => ({
  attemptId, taskType: "assignment-draft", outcome, failureCause: outcome === "failure" ? "unknown_outcome" as const : null,
  route: "generation", model: "fixture/model", settledUSD, durationMs: 900, day: "2099-01-06",
});

async function signedIn(t: test.TestContext) {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2099-01-05T15:00:01Z") });
  const f = authorityFixture(); t.after(f.close);
  const identity = f.env.USER_IDENTITY.get(f.env.USER_IDENTITY.idFromName(await authorityName("identity", tenant)));
  await identity.putSession(tenant, await sessionDigest(token), session, await identity.bind(tenant, tenant));
  return f;
}

test("run history returns only the signed-in student's own attempts, through the field whitelist", async t => {
  const f = await signedIn(t);
  await f.runtime.recordTaskRun({ tenantId: tenant, userId: tenant }, run("mine#unknown/2099-01-06", null, "failure"));
  await f.runtime.recordTaskRun({ tenantId: tenant, userId: tenant }, run("mine", 0.02));
  await f.runtime.recordTaskRun({ tenantId: other, userId: other }, run("theirs", 0.5));
  const forged = await gateway.fetch(request("?tenantId=" + other), f.env);
  assert.equal(forged.status, 400);
  const response = await gateway.fetch(request("", { "x-tenant-id": other, "x-user-id": other }), f.env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const text = await response.text();
  for (const leaked of ["theirs", "mine", other, tenant, "attemptId"]) assert.equal(text.includes(leaked), false, leaked);
  const body = parseRunHistory(JSON.parse(text));
  assert.ok(body, "the body passes the strict wire schema");
  assert.equal(body.day, "2099-01-06");
  assert.equal(body.runs.length, 1);
  assert.deepEqual(body.runs[0]!.attempts.map(a => [a.outcome, a.settledUSD, a.reason]),
    [["failure", null, "결과를 확인하지 못했습니다"], ["success", 0.02, null]]);
  // No student ledger exists, so the unknown attempt has no held reserve behind it.
  assert.deepEqual(body.today, { day: "2099-01-06", settledUSD: 0.02, heldUSD: 0, unknownCostAttempts: 1, totalUSD: null,
    reconciliation: "unreconciled", issues: ["unknown_cost_not_held"] });
});

test("run history refuses absent sessions, foreign origins and bodies, and rechecks the session before disclosure", async t => {
  assert.equal((await gateway.fetch(request("", { cookie: "" }))).status, 401);
  assert.equal((await gateway.fetch(request(), { APP_SESSIONS: { async readSession() { return null; } } })).status, 401);
  assert.equal((await gateway.fetch(request(), { APP_SESSIONS: { async readSession() { return session; } } })).status, 503);
  assert.equal((await gateway.fetch(request("", { "sec-fetch-site": "cross-site" }))).status, 403);
  assert.equal((await gateway.fetch(request("", { origin: "https://evil.invalid" }))).status, 403);
  const f = await signedIn(t);
  let reads = 0;
  const revoked = await gateway.fetch(request(), { ...f.env, APP_SESSIONS: { async readSession() {
    return ++reads === 1 ? session : null;
  } } });
  assert.equal(reads, 2);
  assert.equal(revoked.status, 401);
  assert.equal((await revoked.json()).runs, undefined);
});
