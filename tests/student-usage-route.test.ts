import assert from "node:assert/strict";
import test from "node:test";
import { sessionDigest } from "../workers/gateway/src/browser-auth.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import gateway from "../workers/gateway/src/index.js";
import { authorityFixture } from "./gateway-authority-fixture.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";

const token = "a".repeat(32) + "_" + "b".repeat(64);
const tenant = "app:" + token.slice(0, 32);
const session = { tenantId: tenant, userId: tenant, studentMemoryVerified: true,
  enabledCapabilities: ["read-source"], revokedAt: null, expiresAt: "2099-11-01T00:00:00Z" };
const request = (query = "", headers: Record<string, string> = {}) => new Request(
  "https://gateway.fixture.invalid/api/student/usage" + query,
  { headers: { cookie: "__Host-lms-session=" + token, ...headers } });

test("student usage reads the authenticated identity's secret shard on the Seoul day", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2099-01-05T15:00:01Z") });
  const f = authorityFixture(); t.after(f.close);
  const identity = f.env.USER_IDENTITY.get(f.env.USER_IDENTITY.idFromName(await authorityName("identity", tenant)));
  const epoch = await identity.bind(tenant, tenant);
  await identity.putSession(tenant, await sessionDigest(token), session, epoch);
  const fakeOwner = "app:" + "c".repeat(32);
  const forged = await gateway.fetch(request("?tenantId=" + fakeOwner + "&userId=" + fakeOwner), f.env);
  assert.equal(forged.status, 400);
  assert.equal(f.secretStores.size, 0);
  const result = await gateway.fetch(request("", { "x-tenant-id": fakeOwner, "x-user-id": fakeOwner }), f.env);
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  const data = await result.json();
  assert.equal(data.day, "2099-01-06");
  assert.equal(data.metered, false);
  assert.equal(data.capUSD, 5);
  assert.equal(data.capSource, "default");
  assert.equal(data.capReached, false);
  assert.deepEqual([...f.secretStores.keys()], [await authorityName("secret", tenant)]);
  assert.deepEqual(f.secretStores.values().next().value!.sql.rows(
    "SELECT name FROM sqlite_schema WHERE type='table' AND name LIKE 'paid_%'"), []);
});

test("student usage distinguishes absent authentication from unavailable storage", async () => {
  const noCookie = await gateway.fetch(request("", { cookie: "" }));
  assert.equal(noCookie.status, 401);
  const expired = await gateway.fetch(request(), { APP_SESSIONS: { async readSession() { return null; } } });
  assert.equal(expired.status, 401);
  const unavailable = await gateway.fetch(request(), { APP_SESSIONS: { async readSession() { return session; } } });
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers.get("cache-control"), "private, no-store");
  const crossSite = await gateway.fetch(request("", { "sec-fetch-site": "cross-site" }));
  assert.equal(crossSite.status, 403);
});

test("student usage rechecks the session before disclosing the receipt totals", async t => {
  const f = authorityFixture(); t.after(f.close);
  let reads = 0;
  const response = await gateway.fetch(request(), { ...f.env, APP_SESSIONS: { async readSession() {
    return ++reads === 1 ? session : null;
  } } });
  assert.equal(reads, 2);
  assert.equal(response.status, 401);
  assert.equal((await response.json()).metered, undefined);
});

test("BK04.1: student usage reports the enforced default cap and a paid call stopped at it on the Seoul day", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2099-01-05T15:00:01Z") });
  const f = authorityFixture(); t.after(f.close);
  const identity = f.env.USER_IDENTITY.get(f.env.USER_IDENTITY.idFromName(await authorityName("identity", tenant)));
  const epoch = await identity.bind(tenant, tenant);
  await identity.putSession(tenant, await sessionDigest(token), session, epoch);
  assert.equal((await gateway.fetch(request(), f.env)).status, 200); // opens the secret shard
  const sql = f.secretStores.get(await authorityName("secret", tenant))!.sql;
  const meter = new SqlitePaidCounter(sql, tenant, () => "2099-01-06");
  await meter.run(4.9, async () => ({ value: null, accountedUSD: 4.9 }));
  await assert.rejects(meter.run(0.2, async () => ({ value: null, accountedUSD: 0.2 })), /cap reached/);
  const result = await gateway.fetch(request(), f.env);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { day: "2099-01-06", metered: true, spentUSD: 4.9, heldUSD: 0,
    capUSD: 5, capSource: "default", capReached: true, byRoute: {} });
});
