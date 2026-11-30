import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import gateway, { type GatewayEnv } from "../workers/gateway/src/index.js";
import { AuthorityChanged } from "../packages/core/src/action-gateway.js";
import { ModelFault } from "../packages/contracts/src/model.js";
import { ResearchSourceChanged, type ResearchSourceReadback } from "../packages/providers/src/research-sources.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { readAppSession } from "../workers/gateway/src/browser-auth.js";
import { authorityBrowserEnv } from "../workers/gateway/src/durable/authority-env.js";
import { authorityFixture } from "./gateway-authority-fixture.js";

function fixture(t: TestContext, userId = "student") {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  const owner = { tenantId: "ssu", userId };
  const state = { verified: true, session: true, capabilities: ["read-source"],
    published: true, missing: false, reads: 0, checks: 0, opens: 0, error: null as Error | null,
    refresh: [] as boolean[], sessionOwner: owner, storeOwner: owner };
  const readback: ResearchSourceReadback = { cacheKey: "private-cache-key", notebookId: "private-notebook",
    snapshot: { tenantId: owner.tenantId, artifactId: "research-snapshot", revisionId: "snapshot-r1" },
    retrievedAt: "2099-01-01T00:00:00Z", sources: [{
      source: { tenantId: owner.tenantId, artifactId: "private-source", revisionId: "source-r1" },
      sourceHash: "private-source-hash", card: { url: "https://arxiv.org/abs/2601.00001", title: "Synthetic paper",
        year: 2026, highlights: ["Synthetic finding."] },
    }] };
  const audit = new SqliteAudit(sql);
  const env: GatewayEnv = { AUDIT: audit, APP_SESSIONS: { async readSession() {
    return state.session ? { ...state.sessionOwner, ...(state.verified && { studentMemoryVerified: true }),
      enabledCapabilities: state.capabilities, expiresAt: "2099-12-31T00:00:00Z", revokedAt: null } : null;
  } }, RESEARCH_SOURCES: { async open(principal) {
    state.opens++;
    assert.deepEqual(principal, owner);
    return { owner: state.storeOwner,
      async read(notebookId, refresh, currentAuthority) {
        state.reads++;
        state.refresh.push(refresh);
        if (!await currentAuthority()) throw new AuthorityChanged();
        if (state.error) throw state.error;
        return !state.missing && notebookId === readback.notebookId ? readback : null;
      },
      async isCurrent(value, currentAuthority) {
        state.checks++;
        if (!await currentAuthority()) throw new AuthorityChanged();
        return value.cacheKey === readback.cacheKey && state.published;
      },
    };
  } } };
  const send = async (input: unknown = {}, options: { origin?: string; cookie?: string; protocol?: string; raw?: string } = {}) => {
    const protocol = options.protocol ?? "https:";
    const response = await gateway.fetch(new Request(protocol + "//fixture.invalid/api/student/research-sources", {
      method: "POST", headers: { origin: options.origin ?? "https://fixture.invalid",
        cookie: options.cookie ?? "__Host-lms-session=" + "q".repeat(36), "content-type": "application/json" },
      body: options.raw ?? JSON.stringify({ requestId: "research-1", notebookId: readback.notebookId, ...input as object }),
    }), env);
    return { status: response.status, body: await response.json(), headers: response.headers };
  };
  return { env, state, owner, readback, audit, sql, send };
}

test("a session issued by verified student connect reads research without a write grant", async t => {
  const f = fixture(t);
  const authorities = authorityFixture();
  t.after(authorities.close);
  Object.assign(f.env, authorities.env);
  delete f.env.APP_SESSIONS;
  const origin = "https://fixture.invalid";
  const connect = async (verified: boolean) => {
    const response = await gateway.fetch(new Request(origin + "/api/student/connect", {
      method: "POST", headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ loginId: "fixture-research-login", password: "synthetic-connect-fixture" }),
    }), { ...f.env, ...(verified && { LMS_VERIFY: { verify: async () => ({ status: "verified" as const }) } }) });
    assert.equal(response.status, 200);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return cookie;
  };
  const limited = await connect(false), verified = await connect(true);
  const sessions = authorityBrowserEnv(authorities.env).APP_SESSIONS!;
  const limitedSession = await readAppSession(limited.split("=")[1]!, sessions);
  const verifiedSession = await readAppSession(verified.split("=")[1]!, sessions);
  assert.ok(limitedSession); assert.ok(verifiedSession);
  assert.deepEqual(limitedSession.enabledCapabilities, []);
  assert.equal(limitedSession.studentMemoryVerified, undefined);
  assert.deepEqual(verifiedSession.enabledCapabilities, ["read-source"]);
  assert.equal(verifiedSession.studentMemoryVerified, true);
  assert.match(verifiedSession.tenantId, /^app:[0-9a-f]{32}$/);
  assert.equal(verifiedSession.userId, verifiedSession.tenantId);
  assert.notEqual(limitedSession.tenantId, verifiedSession.tenantId);
  Object.assign(f.owner, { tenantId: verifiedSession.tenantId, userId: verifiedSession.userId });
  f.readback.snapshot.tenantId = f.owner.tenantId;
  for (const item of f.readback.sources) item.source.tenantId = f.owner.tenantId;
  assert.equal((await f.send({}, { cookie: limited })).status, 403);
  assert.equal(f.state.opens, 0, "a later verified connect does not upgrade the earlier session");
  const response = await f.send({}, { cookie: verified });
  assert.equal(response.status, 200);
  const { cacheKey: _private, ...publicReadback } = f.readback;
  assert.deepEqual(response.body, publicReadback);
  assert.equal((await f.send({ refresh: true }, { cookie: verified })).status, 200);
  assert.deepEqual(f.state.refresh, [false, true]);
  assert.equal(f.sql.rows("SELECT * FROM action_audit WHERE action_id = 'research.sources'").length, 1);
  const disconnected = await gateway.fetch(new Request(origin + "/api/student/disconnect", {
    method: "POST", headers: { origin, cookie: verified },
  }), f.env);
  assert.equal(disconnected.status, 200);
  assert.equal((await f.send({}, { cookie: verified })).status, 401);
});

test("research metadata uses the verified session owner, a redacted audited action and a fresh final source check", async t => {
  const f = fixture(t);
  const response = await f.send();
  const { cacheKey: _private, ...publicReadback } = f.readback;
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, publicReadback);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(f.state.refresh, [false]);
  assert.equal(f.state.checks, 1);
  assert.ok(f.state.opens >= 2, "disclosure reopens the owner-bound source store after audit");
  const stored = f.sql.rows("SELECT * FROM action_audit");
  assert.equal(stored.length, 1);
  assert.equal(stored[0]!.action_id, "research.sources");
  const text = JSON.stringify(stored);
  for (const hidden of [f.readback.notebookId, f.readback.cacheKey, "private-source", "arxiv.org", "Synthetic paper", "Synthetic finding"])
    assert.ok(!text.includes(hidden), "research metadata must be absent from audit: " + hidden);
});

test("reusing a request ID performs current research readback and explicit refresh stays server-scoped", async t => {
  const f = fixture(t);
  assert.equal((await f.send()).status, 200);
  assert.equal((await f.send({ refresh: true })).status, 200);
  assert.deepEqual(f.state.refresh, [false, true]);
  assert.equal(f.state.reads, 2);
  f.state.published = false;
  const stale = await f.send();
  assert.equal(stale.status, 409);
  assert.deepEqual(stale.body, {});
});

test("the research route refuses foreign origins, HTTP, missing sessions and unverified or limited capabilities before opening sources", async t => {
  const f = fixture(t);
  for (const options of [{ origin: "https://foreign.invalid" }, { protocol: "http:" }])
    assert.equal((await f.send({}, options)).status, 403);
  assert.equal((await f.send({}, { cookie: "" })).status, 401);
  f.state.session = false;
  assert.equal((await f.send()).status, 401);
  f.state.session = true;
  f.state.verified = false;
  assert.equal((await f.send()).status, 401);
  f.state.verified = true;
  for (const caps of [[], ["write-internal"]]) {
    f.state.capabilities = caps;
    assert.equal((await f.send()).status, 403);
  }
  assert.equal(f.state.opens, 0);
});

test("only an exact notebook intent is accepted, with no client query, source, body or identity fields", async t => {
  const f = fixture(t);
  for (const field of ["query", "source", "sources", "body", "tenantId", "userId", "cacheKey"])
    assert.equal((await f.send({ [field]: "forged" })).status, 400);
  for (const input of [{ refresh: "true" }, { notebookId: "" }, { requestId: "" }, { requestId: "x".repeat(257) }])
    assert.equal((await f.send(input)).status, 400);
  assert.equal((await f.send({}, { raw: "{" })).status, 400);
  assert.equal(f.state.opens, 0);
});

test("missing, unconfigured, foreign-owner, budget and stale research outcomes expose no metadata", async t => {
  const f = fixture(t);
  assert.equal((await f.send({ notebookId: "unknown" })).status, 404);
  for (const [error, expected] of [[new ModelFault("budget_wait", "private budget details"), 429],
    [new ResearchSourceChanged(), 409], [new AuthorityChanged(), 403], [new Error("private provider details"), 503]] as const) {
    f.state.error = error;
    const result = await f.send();
    assert.equal(result.status, expected);
    assert.deepEqual(result.body, {});
  }
  f.state.error = null;
  f.state.storeOwner = { ...f.owner, userId: "other-user" };
  assert.equal((await f.send()).status, 403);
  f.state.storeOwner = f.owner;
  delete f.env.RESEARCH_SOURCES;
  assert.equal((await f.send()).status, 503);
  assert.ok(!JSON.stringify(f.sql.rows("SELECT * FROM action_audit")).includes("private provider details"));
});

test("audit availability gates dispatch, and authority is checked again after admission", async t => {
  const f = fixture(t);
  delete f.env.AUDIT;
  assert.equal((await f.send()).status, 503);
  assert.equal(f.state.reads, 0);
  f.env.AUDIT = f.audit;
  const record = f.audit.record.bind(f.audit);
  f.audit.record = async value => { const result = await record(value); f.state.verified = false; return result; };
  assert.equal((await f.send()).status, 403);
  assert.equal(f.state.reads, 0);
});

test("audit storage failures prevent dispatch or final metadata disclosure", async t => {
  const f = fixture(t);
  const record = f.audit.record.bind(f.audit);
  f.audit.record = async () => { throw new Error("synthetic audit admission failure"); };
  assert.equal((await f.send()).status, 503);
  assert.equal(f.state.reads, 0);
  f.audit.record = record;
  f.audit.complete = async () => { throw new Error("synthetic audit completion failure"); };
  const failed = await f.send();
  assert.equal(failed.status, 503);
  assert.deepEqual(failed.body, {});
  assert.equal(f.state.reads, 1);
  assert.equal(f.state.checks, 0);
});

for (const change of ["source", "session", "owner"] as const) {
  test(`a ${change} change during audit completion prevents research disclosure`, async t => {
    const f = fixture(t);
    const complete = f.audit.complete.bind(f.audit);
    f.audit.complete = async (...args) => {
      await complete(...args);
      if (change === "source") f.state.published = false;
      if (change === "session") f.state.session = false;
      if (change === "owner") f.state.sessionOwner = { ...f.owner, userId: "another" };
    };
    const response = await f.send();
    assert.equal(response.status, change === "source" ? 409 : 403);
    assert.deepEqual(response.body, {});
  });
}

test("a source withdrawn during the final session read is checked after that read", async t => {
  const f = fixture(t);
  let completed = false;
  const complete = f.audit.complete.bind(f.audit);
  f.audit.complete = async (...args) => { await complete(...args); completed = true; };
  const read = f.env.APP_SESSIONS!.readSession;
  f.env.APP_SESSIONS!.readSession = async (...args) => {
    if (completed) f.state.published = false;
    return read(...args);
  };
  const response = await f.send();
  assert.equal(response.status, 409);
  assert.deepEqual(response.body, {});
});

for (const change of ["session", "owner", "read-source", "verification"] as const) {
  test(`a ${change} change during final source validation prevents research disclosure`, async t => {
    const f = fixture(t);
    const open = f.env.RESEARCH_SOURCES!.open;
    f.env.RESEARCH_SOURCES!.open = async owner => {
      const store = await open(owner);
      return store && { ...store, async isCurrent(...args) {
        const current = await store.isCurrent(...args);
        if (change === "session") f.state.session = false;
        else if (change === "owner") f.state.sessionOwner = { ...f.owner, userId: "another" };
        else if (change === "verification") f.state.verified = false;
        else f.state.capabilities = f.state.capabilities.filter(cap => cap !== change);
        return current;
      } };
    };
    const response = await f.send();
    assert.equal(f.state.checks, 1, "the source validator accepted the snapshot before authority changed");
    assert.equal(response.status, 403);
    assert.deepEqual(response.body, {});
  });
}

test("two students can use the same research request ID in a shared tenant audit", async t => {
  const a = fixture(t, "first"), b = fixture(t, "second");
  b.env.AUDIT = a.audit;
  assert.equal((await a.send()).status, 200);
  assert.equal((await b.send()).status, 200);
  assert.equal(a.sql.rows("SELECT * FROM action_audit").length, 2);
});
