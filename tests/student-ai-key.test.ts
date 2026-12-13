import assert from "node:assert/strict";
import test from "node:test";
import { STUDENT_AI_KEY_CONNECTION_ID } from "../packages/contracts/src/student-ai-key.js";
import { ConnectionService } from "../packages/providers/src/connection-service.js";
import { BAZE_CREDITS_URL } from "../packages/providers/src/baze-credits.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { sessionDigest } from "../workers/gateway/src/browser-auth.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import { UserSecretAuthority } from "../workers/gateway/src/durable/user-secret.js";
import gateway from "../workers/gateway/src/index.js";
import { authorityFixture } from "./gateway-authority-fixture.js";

// BK11 — the student's own SSU gateway key. Synthetic keys only; the
// fake gateway answers GET /credits/ in the measured response shape.
const owner = "app:" + "d".repeat(32);
const MASTER = Buffer.alloc(32, 5).toString("base64");
const KEY_A = "synthetic-student-key-aaaa", KEY_B = "synthetic-student-key-bbbb";
const credits = (remaining: number) => ({ object: "credit_balance",
  monthly_allocated: { quota: 10000, used: 10000 - remaining, remaining, renewal_date: "2027-01-01T00:00:00+09:00" },
  purchased: { quota: 0, used: 0, remaining: 0 }, org_granted: { quota: 0, used: 0, remaining: 0 },
  total: { quota: 10000, used: 10000 - remaining, remaining } });

function gatewayFake() {
  const seen: { url: string; authorization: string | null }[] = [];
  const state = { remaining: 9984.94, revoked: new Set<string>(), down: false };
  const http: typeof fetch = async (input, init) => {
    const authorization = new Headers(init?.headers).get("authorization");
    seen.push({ url: String(input), authorization });
    if (state.down) throw new Error("synthetic transport failure");
    if (String(input) !== BAZE_CREDITS_URL) return new Response("{}", { status: 404 });
    if (!authorization?.startsWith("Bearer synthetic-") || state.revoked.has(authorization.slice(7)))
      return Response.json({ detail: "invalid api key" }, { status: 401 });
    return Response.json(credits(state.remaining));
  };
  return { http, seen, state };
}
function authority(http: typeof fetch) {
  const db = nodeSqlitePort();
  const secret = new UserSecretAuthority(db.sql, { LMS_BOT_MASTER_KEY: MASTER }, async t => t === owner, http);
  const routes = new ConnectionService(db.sql, {
    credentials: new ProviderCredentialVault(db.sql, masterKeyFromBase64(MASTER, "v1")), checks: { async check() { return null; } } });
  return { secret, routes, close: db.close };
}
const MODELS = ["deepseek-v4.1-flash", "glm-5.3-flash"];
const CONNECTED = { status: "connected", models: MODELS, credits: { remaining: 9984.94, quota: 10000, renews: "2027-01-01" } };

test("a valid key is stored only after a credits read, selected for generation, and never echoed", async t => {
  const g = gatewayFake(), a = authority(g.http); t.after(a.close);
  assert.deepEqual(await a.secret.studentAiKeyView(owner, owner), { status: "none" });
  const view = await a.secret.studentAiKeyConnect(owner, owner, KEY_A);
  assert.deepEqual(view, CONNECTED);
  assert.equal(JSON.stringify(view).includes(KEY_A), false);
  assert.ok(g.seen.every(c => c.url === BAZE_CREDITS_URL)); // reads only, never a paid call
  const selected = a.routes.selectedConnection(owner, owner, "generation");
  assert.equal(selected?.connectionId, STUDENT_AI_KEY_CONNECTION_ID);
  assert.equal(selected?.provider, "ssu-baze");
  assert.equal(JSON.stringify(selected).includes(KEY_A), false); // metadata holds a vault ref, not the key
});

test("an invalid or unreachable key is refused and nothing is stored", async t => {
  const g = gatewayFake(), a = authority(g.http); t.after(a.close);
  assert.deepEqual(await a.secret.studentAiKeyConnect(owner, owner, "not-a-synthetic-key"), { status: "invalid", reason: null });
  g.state.down = true;
  assert.deepEqual(await a.secret.studentAiKeyConnect(owner, owner, KEY_A), { status: "unreachable" });
  assert.equal(a.routes.getConnection(owner, owner, STUDENT_AI_KEY_CONNECTION_ID), null);
  assert.equal(a.routes.selectedConnection(owner, owner, "generation"), null);
});

// U112: the settings pane re-reads the view after a refused or unanswered new key, so this is the contract it relies on:
// a rotation that fails never touches the stored key, the view still names that key, and generation keeps using it.
test("a refused or unanswered rotation keeps the stored key, its view and its route", async t => {
  const g = gatewayFake(), a = authority(g.http); t.after(a.close);
  await a.secret.studentAiKeyConnect(owner, owner, KEY_A);
  const before = a.routes.getConnection(owner, owner, STUDENT_AI_KEY_CONNECTION_ID)!;
  assert.deepEqual(await a.secret.studentAiKeyConnect(owner, owner, "not-a-synthetic-key"), { status: "invalid", reason: null });
  assert.deepEqual(await a.secret.studentAiKeyView(owner, owner), CONNECTED);
  assert.equal(a.routes.getConnection(owner, owner, STUDENT_AI_KEY_CONNECTION_ID)!.credentialVersion, before.credentialVersion);
  assert.equal(a.routes.selectedConnection(owner, owner, "generation")?.connectionId, STUDENT_AI_KEY_CONNECTION_ID);
  assert.equal(g.seen.at(-1)!.authorization, `Bearer ${KEY_A}`); // the view read the old key, not the refused one
  g.state.down = true;
  assert.deepEqual(await a.secret.studentAiKeyConnect(owner, owner, KEY_B), { status: "unreachable" });
  assert.deepEqual(await a.secret.studentAiKeyView(owner, owner), { status: "unreachable" }); // stored, not checkable
  assert.equal(a.routes.getConnection(owner, owner, STUDENT_AI_KEY_CONNECTION_ID)!.credentialVersion, before.credentialVersion);
  g.state.down = false;
  assert.deepEqual(await a.secret.studentAiKeyView(owner, owner), CONNECTED);
});

test("an unanswered first key stores nothing, so the view reads none, never a kept key", async t => {
  const g = gatewayFake(), a = authority(g.http); t.after(a.close);
  g.state.down = true;
  assert.deepEqual(await a.secret.studentAiKeyConnect(owner, owner, KEY_A), { status: "unreachable" });
  assert.deepEqual(await a.secret.studentAiKeyView(owner, owner), { status: "none" });
});

test("credits below one call's masking charge read as budget_wait with the meter shown", async t => {
  const g = gatewayFake(), a = authority(g.http); t.after(a.close);
  await a.secret.studentAiKeyConnect(owner, owner, KEY_A);
  g.state.remaining = 3.2;
  assert.deepEqual(await a.secret.studentAiKeyView(owner, owner),
    { status: "budget_wait", models: MODELS, credits: { remaining: 3.2, quota: 10000, renews: "2027-01-01" } });
  g.state.remaining = 9000; // the monthly renewal recovers without any student action
  assert.equal((await a.secret.studentAiKeyView(owner, owner)).status, "connected");
});

test("a key revoked at the gateway reads as reauth_required; a new key rotates it; disconnect clears it", async t => {
  const g = gatewayFake(), a = authority(g.http); t.after(a.close);
  await a.secret.studentAiKeyConnect(owner, owner, KEY_A);
  g.state.revoked.add(KEY_A);
  assert.deepEqual(await a.secret.studentAiKeyView(owner, owner), { status: "reauth_required" });
  assert.deepEqual(await a.secret.studentAiKeyConnect(owner, owner, KEY_B), CONNECTED);
  const rotated = a.routes.getConnection(owner, owner, STUDENT_AI_KEY_CONNECTION_ID)!;
  assert.equal(rotated.credentialVersion, 2);
  assert.equal(g.seen.at(-1)!.authorization, `Bearer ${KEY_B}`);
  assert.deepEqual(await a.secret.studentAiKeyDisconnect(owner, owner), { status: "none" });
  assert.deepEqual(await a.secret.studentAiKeyView(owner, owner), { status: "none" });
  assert.equal(a.routes.selectedConnection(owner, owner, "generation"), null);
  assert.deepEqual(await a.secret.studentAiKeyConnect(owner, owner, KEY_A.replace("aaaa", "cccc")), CONNECTED); // reconnect after disconnect
});

test("the secret authority refuses another tenant's key operations", async t => {
  const g = gatewayFake(), a = authority(g.http); t.after(a.close);
  const other = "app:" + "e".repeat(32);
  await assert.rejects(a.secret.studentAiKeyConnect(other, other, KEY_A), /scope/);
  await assert.rejects(a.secret.studentAiKeyConnect(owner, owner, "short"), /shape/);
  assert.equal(g.seen.length, 0);
});

// --- the /api/student/ai-key routes ---
const token = "d".repeat(32) + "_" + "f".repeat(64);
const tenant = "app:" + token.slice(0, 32);
const session = { tenantId: tenant, userId: tenant, studentMemoryVerified: true,
  enabledCapabilities: ["read-source"], revokedAt: null, expiresAt: "2099-11-01T00:00:00Z" };
const ORIGIN = "https://gateway.fixture.invalid";
const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => new Request(ORIGIN + path, {
  method, body: body === undefined ? undefined : JSON.stringify(body),
  headers: { cookie: "__Host-lms-session=" + token, ...(method === "POST" ? { origin: ORIGIN } : {}), ...headers } });

test("the student routes register, read and disconnect through the session's own secret shard", async t => {
  const g = gatewayFake(); t.mock.method(globalThis, "fetch", g.http);
  const f = authorityFixture(); t.after(f.close);
  const identity = f.env.USER_IDENTITY.get(f.env.USER_IDENTITY.idFromName(await authorityName("identity", tenant)));
  await identity.putSession(tenant, await sessionDigest(token), session, await identity.bind(tenant, tenant));
  const posted = await gateway.fetch(call("POST", "/api/student/ai-key", { key: KEY_A }), f.env);
  assert.equal(posted.status, 200);
  assert.equal(posted.headers.get("cache-control"), "private, no-store");
  const text = await posted.text();
  assert.equal(text.includes(KEY_A), false);
  assert.deepEqual(JSON.parse(text), CONNECTED);
  assert.deepEqual([...f.secretStores.keys()], [await authorityName("secret", tenant)]);
  assert.deepEqual(await (await gateway.fetch(call("GET", "/api/student/ai-key"), f.env)).json(), CONNECTED);
  assert.deepEqual(await (await gateway.fetch(call("POST", "/api/student/ai-key/disconnect"), f.env)).json(), { status: "none" });
});

test("the student routes keep the origin, session and body fences and never reflect the key", async t => {
  const g = gatewayFake(); t.mock.method(globalThis, "fetch", g.http);
  const env = { APP_SESSIONS: { async readSession() { return session; } } };
  assert.equal((await gateway.fetch(call("POST", "/api/student/ai-key", { key: KEY_A }, { origin: "https://evil.invalid" }), env)).status, 403);
  assert.equal((await gateway.fetch(call("POST", "/api/student/ai-key/disconnect", undefined, { origin: "" }), env)).status, 403);
  assert.equal((await gateway.fetch(call("GET", "/api/student/ai-key", undefined, { "sec-fetch-site": "cross-site" }), env)).status, 403);
  assert.equal((await gateway.fetch(call("POST", "/api/student/ai-key", { key: KEY_A }, { cookie: "" }), env)).status, 401);
  for (const body of [{}, { key: "" }, { key: KEY_A, extra: 1 }, { key: "has space inside" }]) {
    const r = await gateway.fetch(call("POST", "/api/student/ai-key", body), env);
    assert.equal(r.status, 400);
    assert.equal((await r.text()).includes(KEY_A), false);
  }
  assert.equal((await gateway.fetch(call("GET", "/api/student/ai-key?tenantId=x"), env)).status, 400);
  assert.equal((await gateway.fetch(call("DELETE", "/api/student/ai-key"), env)).status, 404);
  const unavailable = await gateway.fetch(call("POST", "/api/student/ai-key", { key: KEY_A }), env); // no secret binding
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.text()).includes(KEY_A), false);
  assert.equal(g.seen.length, 0);
});
