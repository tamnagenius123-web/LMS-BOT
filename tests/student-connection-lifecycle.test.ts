import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { readAppSession, sessionDigest } from "../workers/gateway/src/browser-auth.js";
import { authorityBrowserEnv, authorityStudentConnectionEnv } from "../workers/gateway/src/durable/authority-env.js";
import type { StudentConnectionPorts } from "../workers/gateway/src/durable/user-runtime-do.js";
import type { LmsVerificationPort } from "../workers/gateway/src/student-connection.js";
import { authorityFixture } from "./gateway-authority-fixture.js";

// Actual gateway, SQLite, Identity/Secret/Runtime and encrypted vault. Only
// verification and explicit fault injection are synthetic; no external login.
const origin = "https://gateway.example";
const submitted = { loginId: "lifetime-fixture-student", password: "synthetic-lifetime-material" };
const replacement = { ...submitted, password: "synthetic-retry-material" };
const verified: LmsVerificationPort = { verify: async () => ({ status: "verified" }) };
type Fixture = ReturnType<typeof authorityFixture>;
type Failure = "unbound" | "unavailable" | "needs_user_action" | "rejected" | "exception";
const failures: Failure[] = ["unbound", "unavailable", "needs_user_action", "rejected", "exception"];
function failure(kind: Failure): LmsVerificationPort | undefined {
  if (kind === "unbound") return undefined;
  return { async verify() {
    if (kind === "exception") throw new Error("synthetic verifier exception");
    return { status: kind, reason: "synthetic verification outcome" };
  } };
}
function connect(env: unknown, cookie?: string, material = submitted) {
  return gateway.fetch(new Request(origin + "/api/student/connect", {
    method: "POST", headers: { origin, "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(material),
  }), env as never);
}
function cookieOf(response: Response): string {
  const header = response.headers.get("set-cookie");
  assert.ok(header, "verified connection must issue a cookie");
  return header.split(";")[0]!;
}
async function current(f: Fixture, cookie: string) {
  return readAppSession(cookie.split("=")[1]!, authorityBrowserEnv(f.env).APP_SESSIONS!);
}
async function status(f: Fixture, cookie: string) {
  const response = await gateway.fetch(new Request(origin + "/api/student/connection", { headers: { cookie } }), f.env);
  assert.equal(response.status, 200);
  return response.json();
}
// Compare durable state without printing envelopes, credentials or tokens even
// on assertion failure. Empty schemas created by reconstruction do not count.
function durableFingerprint(f: Fixture): string {
  const populated = [];
  for (const [name, store] of [["runtime", f.state], ...f.identityStores, ...f.secretStores] as const) {
    const tables = store.sql.rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
    for (const table of tables) {
      const rows = store.sql.rows('SELECT * FROM "' + String(table.name).replaceAll('"', '""') + '"');
      if (rows.length) populated.push([name, table.name, rows]);
    }
  }
  return createHash("sha256").update(JSON.stringify(populated)).digest("hex");
}
function credentialCount(f: Fixture): number {
  return [f.state, ...f.secretStores.values()].reduce((total, store) => {
    if (!store.sql.rows("SELECT name FROM sqlite_master WHERE name = 'credential_secrets'").length) return total;
    return total + Number(store.sql.rows("SELECT COUNT(*) AS count FROM credential_secrets")[0]!.count);
  }, 0);
}
async function seedConnection(f: Fixture, kind: "app" | "legacy"): Promise<string> {
  if (kind === "app") return cookieOf(await connect({ ...f.env, LMS_VERIFY: verified }));
  await f.runtime.studentSealCredential("ssu", submitted.loginId, submitted);
  await f.runtime.studentRecordVerification("ssu", submitted.loginId, "verified", null);
  const token = "a".repeat(64);
  await f.runtime.putSession(await sessionDigest(token), {
    tenantId: "ssu", userId: submitted.loginId, enabledCapabilities: ["read-source"],
    studentMemoryVerified: true, expiresAt: "2099-01-01T00:00:00Z", revokedAt: null,
  });
  return "__Host-lms-session=" + token;
}

test("nonverified new connections retain neither credentials nor durable attempt state", async t => {
  for (const kind of failures) await t.test(kind, async t => {
    const f = authorityFixture(); t.after(f.close);
    const before = durableFingerprint(f);
    const verifier = failure(kind);
    let duringVerification: string | undefined;
    const response = await connect({ ...f.env, LMS_VERIFY: verifier ? {
      async verify(...args: Parameters<LmsVerificationPort["verify"]>) {
        duringVerification = durableFingerprint(f);
        return verifier.verify(...args);
      },
    } : undefined });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("set-cookie"), null);
    const body = await response.json();
    assert.equal(body.credential, "absent");
    assert.equal(body.state, kind === "rejected" ? "failed" : kind === "needs_user_action" ? kind : "unconnected");
    assert.equal(body.verification.status, kind === "unbound" || kind === "exception" ? "unavailable" : kind);
    assert.equal(JSON.stringify(body).includes(submitted.password), false, "response must not expose submitted material");
    assert.equal(credentialCount(f), 0);
    if (verifier) assert.equal(duringVerification, before, "credentials must remain request-local while verification runs");
    assert.equal(durableFingerprint(f), before, "unverified attempts must not write durable identity or connection state");
    f.restart();
    assert.equal(credentialCount(f), 0);
    assert.equal(durableFingerprint(f), before);
  });
});

test("failed retries preserve verified app and legacy credentials, records and sessions", async t => {
  for (const owner of ["app", "legacy"] as const) for (const kind of failures) await t.test(owner + " " + kind, async t => {
    const f = authorityFixture(); t.after(f.close);
    const cookie = await seedConnection(f, owner);
    const before = durableFingerprint(f), readback = await status(f, cookie);
    const response = await connect({ ...f.env, LMS_VERIFY: failure(kind) }, cookie, replacement);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("set-cookie"), null);
    assert.equal((await response.json()).credential, "absent");
    assert.equal(durableFingerprint(f), before, "failed retry must preserve every durable authority value");
    f.restart();
    assert.ok(await current(f, cookie), "previous verified session must remain usable after failed retry");
    assert.deepEqual(await status(f, cookie), readback);
  });
});

test("a different submitted school account cannot replace a verified app owner", async t => {
  const f = authorityFixture(); t.after(f.close);
  const cookie = await seedConnection(f, "app"), before = durableFingerprint(f);
  let calls = 0;
  const response = await connect({ ...f.env, LMS_VERIFY: { async verify() { calls++; return { status: "verified" }; } } },
    cookie, { ...replacement, loginId: "different-fixture-student" });
  assert.equal(response.status, 409);
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal(calls, 0);
  assert.equal(durableFingerprint(f), before);
  assert.ok(await current(f, cookie));
});

test("an unrelated verified account survives a new failed connection", async t => {
  const f = authorityFixture(); t.after(f.close);
  const cookie = await seedConnection(f, "app"), before = durableFingerprint(f);
  const response = await connect({ ...f.env, LMS_VERIFY: failure("unavailable") }, undefined,
    { ...replacement, loginId: "other-fixture-student" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal(durableFingerprint(f), before);
  f.restart();
  assert.ok(await current(f, cookie));
  assert.equal((await status(f, cookie)).verification.status, "verified");
});

test("a delayed failed retry cannot damage a newer verified reconnect", async t => {
  for (const kind of ["rejected", "needs_user_action", "exception"] as const) await t.test(kind, async t => {
    const f = authorityFixture(); t.after(f.close);
    const cookie = await seedConnection(f, "app");
    let entered!: () => void, release!: () => void;
    const reading = new Promise<void>(resolve => { entered = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    const slow = connect({ ...f.env, LMS_VERIFY: { async verify() {
      entered(); await gate;
      return failure(kind)!.verify("unused", "unused", replacement);
    } } }, cookie, replacement);
    await reading;
    let newer: Response, afterWinner: string;
    try {
      newer = await connect({ ...f.env, LMS_VERIFY: verified }, cookie, replacement);
      afterWinner = durableFingerprint(f);
    }
    finally { release(); }
    const late = await slow;
    assert.equal(newer.status, 200);
    const newCookie = cookieOf(newer);
    assert.equal(late.status, 200);
    assert.equal(late.headers.get("set-cookie"), null);
    f.restart();
    assert.ok(await current(f, newCookie));
    assert.equal((await status(f, newCookie)).verification.status, "verified");
    assert.equal(durableFingerprint(f), afterWinner);
    assert.equal(await current(f, cookie), null);
  });
});

test("only one verified reconnect from the same source session can commit", async t => {
  for (const owner of ["app", "legacy"] as const) await t.test(owner, async t => {
    const f = authorityFixture(); t.after(f.close);
    const cookie = await seedConnection(f, owner);
    let entered!: () => void, release!: () => void;
    const reading = new Promise<void>(resolve => { entered = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    const slow = connect({ ...f.env, LMS_VERIFY: { async verify() { entered(); await gate; return { status: "verified" }; } } }, cookie, replacement);
    await reading;
    let faster: Response;
    try { faster = await connect({ ...f.env, LMS_VERIFY: verified }, cookie, replacement); }
    finally { release(); }
    const slower = await slow;
    assert.equal(faster.status, 200, "the first verified completion wins");
    const winner = cookieOf(faster);
    assert.equal(slower.headers.get("set-cookie"), null, "late verification cannot mint another session");
    assert.ok(slower.status >= 400);
    f.restart();
    assert.ok(await current(f, winner));
    assert.equal(await current(f, cookie), null);
    assert.equal(credentialCount(f), 1);
  });
});

test("verified attempts remove their credential and sessions after a persistence-stage fault", async t => {
  for (const owner of ["app", "legacy"] as const)
  for (const fault of ["seal", "record", "status", "session-before", "session-after"] as const) await t.test(owner + " " + fault, async t => {
    const f = authorityFixture(); t.after(f.close);
    const cookie = owner === "legacy" ? await seedConnection(f, owner) : undefined;
    const real = authorityStudentConnectionEnv(f.env)!;
    let issuedDigest: string | undefined, issuedTenant: string | undefined;
    const ports: StudentConnectionPorts = { ...real,
      async sealCredential(...args) { await real.sealCredential(...args); if (fault === "seal") throw new Error("synthetic post-seal fault"); },
      async recordVerification(...args) { await real.recordVerification(...args); if (fault === "record") throw new Error("synthetic post-record fault"); },
      async connectionStatus(...args) { const result = await real.connectionStatus(...args); if (fault === "status") throw new Error("synthetic readback fault"); return result; },
      async putSession(...args) {
        if (fault === "session-before") throw new Error("synthetic pre-session fault");
        await real.putSession(...args);
        issuedDigest = args[0]; issuedTenant = (args[1] as { tenantId: string }).tenantId;
        if (fault === "session-after") throw new Error("synthetic post-session fault");
      },
    };
    const response = await connect({ ...f.env, LMS_VERIFY: verified, STUDENT_CONNECTION: ports }, cookie);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("set-cookie"), null);
    assert.equal(credentialCount(f), 0, "failed completion must not leave a sealed credential");
    f.restart();
    assert.equal(credentialCount(f), 0);
    if (issuedDigest) assert.equal(await authorityBrowserEnv(f.env).APP_SESSIONS!.readSession(issuedDigest,
      owner === "app" ? issuedTenant : undefined), null,
      "a session written before a failed response must be revoked");
  });
});

test("a failed preparation never acquires authority to abort an existing connection", async t => {
  const f = authorityFixture(); t.after(f.close);
  const cookie = await seedConnection(f, "app"), before = durableFingerprint(f);
  const real = authorityStudentConnectionEnv(f.env)!;
  let aborted = 0;
  const ports: StudentConnectionPorts = { ...real,
    async prepareIdentity() { throw new Error("synthetic preparation refusal"); },
    async abortConnection(...args) { aborted++; await real.abortConnection!(...args); },
  };
  const response = await connect({ ...f.env, LMS_VERIFY: verified, STUDENT_CONNECTION: ports }, cookie, replacement);
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal(aborted, 0);
  assert.equal(durableFingerprint(f), before);
  f.restart();
  assert.ok(await current(f, cookie));
});

test("an Identity cleanup outage does not skip deleting the failed attempt's Secret credential", async t => {
  const f = authorityFixture(); t.after(f.close);
  let identityCleanupCalls = 0;
  const env = { ...f.env, USER_IDENTITY: { ...f.env.USER_IDENTITY,
    get(id: Parameters<typeof f.env.USER_IDENTITY.get>[0]) {
      const authority = f.env.USER_IDENTITY.get(id);
      return new Proxy(authority, { get(target, key) {
        if (key === "revokeOwnerSessions") return async () => {
          identityCleanupCalls++;
          throw new Error("synthetic Identity cleanup outage");
        };
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      } });
    },
  } };
  const real = authorityStudentConnectionEnv(env)!;
  const response = await connect({ ...env, LMS_VERIFY: verified, STUDENT_CONNECTION: { ...real,
    async sealCredential(...args: Parameters<StudentConnectionPorts["sealCredential"]>) {
      await real.sealCredential(...args);
      throw new Error("synthetic post-seal fault");
    },
  } });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal(identityCleanupCalls, 1);
  assert.equal(credentialCount(f), 0);
  f.restart();
  assert.equal(credentialCount(f), 0);
});

test("a Secret cleanup outage still revokes the failed attempt's already-written session", async t => {
  const f = authorityFixture(); t.after(f.close);
  let secretCleanupCalls = 0, issuedDigest = "", issuedTenant = "";
  const env = { ...f.env, USER_SECRET: { ...f.env.USER_SECRET,
    get(id: Parameters<typeof f.env.USER_SECRET.get>[0]) {
      const authority = f.env.USER_SECRET.get(id);
      return new Proxy(authority, { get(target, key) {
        if (key === "studentRevokeCredential") return async () => {
          secretCleanupCalls++;
          throw new Error("synthetic Secret cleanup outage");
        };
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      } });
    },
  } };
  const real = authorityStudentConnectionEnv(env)!;
  const response = await connect({ ...env, LMS_VERIFY: verified, STUDENT_CONNECTION: { ...real,
    async putSession(...args: Parameters<StudentConnectionPorts["putSession"]>) {
      await real.putSession(...args);
      issuedDigest = args[0]; issuedTenant = (args[1] as { tenantId: string }).tenantId;
      throw new Error("synthetic post-session fault");
    },
  } });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal(secretCleanupCalls, 1);
  // A permanently unavailable Secret authority cannot promise deletion. The
  // independent Identity cleanup must still close read authorization.
  assert.equal(credentialCount(f), 1);
  f.restart();
  assert.ok(issuedDigest);
  assert.equal(await authorityBrowserEnv(f.env).APP_SESSIONS!.readSession(issuedDigest, issuedTenant), null);
});

test("an older captured cleanup epoch cannot revoke a newer authority commit", async t => {
  // Exercise the actual authority composition across reconstructed ports;
  // deterministic tokens are synthetic session fixtures, never external cookies.
  for (const owner of ["app", "legacy"] as const) await t.test(owner, async t => {
    const f = authorityFixture(); t.after(f.close);
    const cookie = await seedConnection(f, owner), session = await current(f, cookie);
    assert.ok(session);
    const { tenantId, userId } = session;
    const first = authorityStudentConnectionEnv(f.env)!;
    const firstEpoch = await first.prepareIdentity!(tenantId, userId, await sessionDigest(cookie.split("=")[1]!));
    await first.sealCredential(tenantId, userId, submitted);
    await first.recordVerification(tenantId, userId, "verified", null);
    const tokenA = (owner === "app" ? tenantId.slice(4) + "_" : "") + "b".repeat(64);
    await first.putSession(await sessionDigest(tokenA), session);
    f.restart();
    const newer = authorityStudentConnectionEnv(f.env)!;
    const nextEpoch = await newer.prepareIdentity!(tenantId, userId, await sessionDigest(tokenA));
    assert.ok(nextEpoch > firstEpoch);
    await newer.sealCredential(tenantId, userId, replacement);
    await newer.recordVerification(tenantId, userId, "verified", null);
    const tokenB = (owner === "app" ? tenantId.slice(4) + "_" : "") + "c".repeat(64);
    await newer.putSession(await sessionDigest(tokenB), session);
    const before = durableFingerprint(f);
    await assert.rejects(() => first.abortConnection!(tenantId, userId, firstEpoch));
    assert.equal(durableFingerprint(f), before, "stale cleanup must preserve newer encrypted material and session rows");
    f.restart();
    assert.ok(await current(f, "__Host-lms-session=" + tokenB));
    assert.equal((await status(f, "__Host-lms-session=" + tokenB)).verification.status, "verified");
    assert.equal(credentialCount(f), 1);
  });
});
