import test from "node:test";
import assert from "node:assert/strict";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import type { ActionRegistration, AuthContext } from "../packages/contracts/src/gateway.js";
import type { CredentialMaterial, CredentialRef } from "../packages/contracts/src/credentials.js";
import type { SessionIssueInput, SessionIssueOutput, SessionRef } from "../packages/contracts/src/sessions.js";
import {
  CredentialVault, credentialRevokeAction, credentialStoreAction, masterKeyFromBase64,
} from "../packages/vault/src/credentials.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import {
  SessionStore, isSessionIssueInput, isSessionValidateInput, sessionIssueAction, sessionRevokeAction,
  sessionValidateAction, vaultCredentialBinding,
} from "../workers/collector/src/session.js";

// Synthetic fixtures only — no real tenant, user, credential, or session values.
// TTL_MS is a test-only policy value: the real SSU session lifetime is blank in
// the originals (ORIGINALS_FIELDS §9), and nothing here claims it as measured.
const TTL_MS = 60_000;
const KEY = Buffer.alloc(32, 7).toString("base64");
const MATERIAL: CredentialMaterial = { loginId: "20229999", password: "synthetic-pw-9f3" };
const CRED: CredentialRef = { tenantId: "tenant-a", userId: "user-a", credentialId: "ssu-login" };
const SREF: SessionRef = { tenantId: "tenant-a", userId: "user-a", service: "lms" };
const AUTH: AuthContext = { tenantId: "tenant-a", userId: "user-a", enabledCapabilities: ["write-internal"] };

function setup() {
  let nowMs = Date.parse("2026-11-29T00:00:00Z");
  const { sql, close } = nodeSqlitePort();
  const vault = new CredentialVault(sql, masterKeyFromBase64(KEY, "test-v1"));
  const store = new SessionStore(sql, { ttlMs: TTL_MS }, vaultCredentialBinding(vault), () => nowMs);
  return { sql, close, vault, store, audit: new SqliteAudit(sql),
    now: () => new Date(nowMs).toISOString(), advance: (ms: number) => { nowMs += ms; } };
}
function dispatch<I, O>(s: ReturnType<typeof setup>, auth: AuthContext,
  action: ActionRegistration<I, O>, requestId: string, input: I) {
  return dispatchAction(auth, { actionId: action.id, pluginId: "sessions", tenantId: auth.tenantId,
    requestId, resourceRefs: [], input }, action, s.audit, s.now);
}

test("U19.2 synthetic: stalled login submit and lost completion both refuse a duplicate click", { timeout: 5000 }, async t => {
  const s = setup();
  t.after(s.close);
  s.vault.store(CRED, MATERIAL);
  const registration = sessionIssueAction(s.store);
  let clicks = 0;
  let began!: () => void, finish!: () => void;
  const started = new Promise<void>(resolve => { began = resolve; });
  const renderer = new Promise<void>(resolve => { finish = resolve; });
  const syntheticSubmit = { ...registration, id: "sessions.synthetic-login-submit", execute: async (input: SessionIssueInput) => {
    clicks++;
    began();
    await renderer;
    return registration.execute(input);
  } };
  // Admission is durable. Simulate a lost completion write after the external action already ran.
  const interrupted = {
    record: s.audit.record.bind(s.audit),
    complete: async () => { throw new Error("synthetic completion unavailable"); },
  };
  const attempt = () => dispatchAction(AUTH, { tenantId: AUTH.tenantId, pluginId: "sessions",
    requestId: "fixture-login-attempt", actionId: syntheticSubmit.id, resourceRefs: [],
    input: { ...SREF, credentialId: CRED.credentialId } }, syntheticSubmit, interrupted, s.now);
  const pending = attempt();
  try {
    await started;
    const stalled = await attempt();
    assert.ok(!stalled.ok && stalled.code === "request_conflict");
    assert.equal(clicks, 1);
  } finally { finish(); }
  const unknown = await pending;
  assert.ok(!unknown.ok && unknown.code === "audit_unavailable");
  const retried = await attempt();
  assert.ok(!retried.ok && retried.code === "request_conflict");
  assert.equal(clicks, 1);
});
function dispatchCred<I, O>(s: ReturnType<typeof setup>,
  action: ActionRegistration<I, O>, requestId: string, input: I) {
  return dispatchAction(AUTH, { actionId: action.id, pluginId: "credentials", tenantId: AUTH.tenantId,
    requestId, resourceRefs: [], input }, action, s.audit, s.now);
}
async function issued(s: ReturnType<typeof setup>, ref: SessionRef = SREF): Promise<SessionIssueOutput & { status: "issued" }> {
  const result = await dispatch(s, AUTH, sessionIssueAction(s.store), `req-issue-${ref.service}-${Math.random()}`,
    { ...ref, credentialId: CRED.credentialId });
  if (!result.ok || result.value.status !== "issued") assert.fail("expected an issued handle");
  return result.value;
}

test("issue then validate through the gateway; at rest only the handle hash exists", async () => {
  const s = setup();
  try {
    s.vault.store(CRED, MATERIAL);
    const got = await issued(s);
    assert.equal(got.expiresAt, "2026-11-29T00:01:00.000Z"); // injected clock + test TTL
    const valid = await dispatch(s, AUTH, sessionValidateAction(s.store), "req-val-1",
      { ...SREF, handle: got.handle });
    assert.deepEqual(valid, { ok: true, value: { status: "valid", expiresAt: got.expiresAt } });
    // Readback: the stored row names scope, credential binding, and times —
    // and contains neither the handle nor any credential material.
    const record = s.store.storedRecord(SREF)!;
    assert.equal(record.credentialId, CRED.credentialId);
    assert.equal(record.revokedAt, null);
    const rawRow = JSON.stringify(s.sql.rows("SELECT * FROM service_sessions")[0]);
    assert.ok(!rawRow.includes(got.handle), "stored row must not contain the handle");
    assert.ok(!rawRow.includes(MATERIAL.password) && !rawRow.includes(MATERIAL.loginId));
    assert.match(String(s.sql.rows("SELECT handle_hash FROM service_sessions")[0]!.handle_hash), /^[0-9a-f]{64}$/);
  } finally { s.close(); }
});

test("issue without a stored credential is explicitly credential_absent", async () => {
  const s = setup();
  try {
    const result = await dispatch(s, AUTH, sessionIssueAction(s.store), "req-issue-none",
      { ...SREF, credentialId: CRED.credentialId });
    assert.deepEqual(result, { ok: true, value: { status: "credential_absent" } });
    assert.equal(s.store.storedRecord(SREF), null);
  } finally { s.close(); }
});

test("expiry is decided by the injected clock, deterministically", async () => {
  const s = setup();
  try {
    s.vault.store(CRED, MATERIAL);
    const got = await issued(s);
    s.advance(TTL_MS - 1);
    assert.deepEqual(s.store.validate(SREF, got.handle), { status: "valid", expiresAt: got.expiresAt });
    s.advance(1); // exactly at expiresAt: no longer valid
    const expired = await dispatch(s, AUTH, sessionValidateAction(s.store), "req-val-exp",
      { ...SREF, handle: got.handle });
    assert.deepEqual(expired, { ok: true, value: { status: "expired" } });
  } finally { s.close(); }
});

test("revoke invalidates the handle, is idempotent, and unknown handles are absent", async () => {
  const s = setup();
  try {
    s.vault.store(CRED, MATERIAL);
    const got = await issued(s);
    const revoked = await dispatch(s, AUTH, sessionRevokeAction(s.store), "req-rev-1",
      { ...SREF, handle: got.handle });
    assert.deepEqual(revoked, { ok: true, value: { status: "revoked" } });
    assert.deepEqual(s.store.validate(SREF, got.handle), { status: "revoked" });
    const again = await dispatch(s, AUTH, sessionRevokeAction(s.store), "req-rev-2",
      { ...SREF, handle: got.handle });
    assert.deepEqual(again, { ok: true, value: { status: "revoked" } });
    const unknown = await dispatch(s, AUTH, sessionRevokeAction(s.store), "req-rev-3",
      { ...SREF, handle: "f".repeat(32) });
    assert.deepEqual(unknown, { ok: true, value: { status: "absent" } });
  } finally { s.close(); }
});

test("re-issue replaces the previous handle; sessions stay separate per service (F1-R8)", async () => {
  const s = setup();
  try {
    s.vault.store(CRED, MATERIAL);
    const first = await issued(s);
    const second = await issued(s);
    assert.notEqual(first.handle, second.handle);
    assert.deepEqual(s.store.validate(SREF, first.handle), { status: "unknown" });
    assert.equal(s.store.validate(SREF, second.handle).status, "valid");
    const usaint: SessionRef = { ...SREF, service: "usaint" };
    const other = await issued(s, usaint);
    assert.equal(s.store.validate(usaint, other.handle).status, "valid");
    assert.deepEqual(s.store.validate(usaint, second.handle), { status: "unknown" }); // lms handle, wrong slot
    s.store.revoke(SREF, second.handle);
    assert.equal(s.store.validate(usaint, other.handle).status, "valid"); // lms revoke leaves usaint alone
  } finally { s.close(); }
});

test("credential revoke and replacement both invalidate dependent sessions (F1-R11)", async () => {
  const s = setup();
  try {
    await dispatchCred(s, credentialStoreAction(s.vault), "req-cred-1", { ...CRED, material: MATERIAL });
    const lms = await issued(s);
    const usaint = await issued(s, { ...SREF, service: "usaint" });
    // Replacement: same credential id, new material → new envelope fingerprint.
    s.vault.store(CRED, { loginId: MATERIAL.loginId, password: "synthetic-pw-77c" });
    assert.deepEqual(s.store.validate(SREF, lms.handle), { status: "credential_changed" });
    assert.deepEqual(s.store.validate({ ...SREF, service: "usaint" }, usaint.handle),
      { status: "credential_changed" });
    // Revoke via the U18 gateway action: fingerprint becomes null.
    const fresh = await issued(s); // binds to the replacement credential
    assert.equal(s.store.validate(SREF, fresh.handle).status, "valid");
    await dispatchCred(s, credentialRevokeAction(s.vault), "req-cred-revoke", { ...CRED });
    assert.deepEqual(s.store.validate(SREF, fresh.handle), { status: "credential_changed" });
  } finally { s.close(); }
});

test("cross-tenant dispatch is denied before execution and recorded; cross-user handles find nothing", async () => {
  const s = setup();
  try {
    s.vault.store(CRED, MATERIAL);
    const intruder: AuthContext = { tenantId: "tenant-b", userId: "user-b", enabledCapabilities: ["write-internal"] };
    const denied = await dispatch(s, intruder, sessionIssueAction(s.store), "req-x-1",
      { ...SREF, credentialId: CRED.credentialId });
    assert.equal(denied.ok, false);
    if (!denied.ok) assert.equal(denied.code, "permission_denied");
    assert.equal(s.store.storedRecord(SREF), null); // the action body never ran
    const rows = s.sql.rows("SELECT outcome, reason, tenant_id FROM action_audit");
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.outcome, "denied");
    assert.match(String(rows[0]!.reason), /tenant/);
    // Same tenant, different user: the gateway refuses user-b acting on user-a's
    // slot — no issue into it, no validation of or revoke against its handle (F1-R10).
    const got = await issued(s);
    const peer: AuthContext = { tenantId: "tenant-a", userId: "user-b", enabledCapabilities: ["write-internal"] };
    const refused = { ok: false, code: "permission_denied", reason: "user mismatch" };
    assert.deepEqual(await dispatch(s, peer, sessionIssueAction(s.store), "req-x-2",
      { ...SREF, credentialId: CRED.credentialId }), refused);
    assert.deepEqual(await dispatch(s, peer, sessionValidateAction(s.store), "req-x-3",
      { ...SREF, handle: got.handle }), refused);
    assert.deepEqual(await dispatch(s, peer, sessionRevokeAction(s.store), "req-x-4",
      { ...SREF, handle: got.handle }), refused);
    assert.deepEqual(s.store.validate(SREF, got.handle), { status: "valid", expiresAt: got.expiresAt });
  } finally { s.close(); }
});

test("invalid inputs are refused by validateInput and recorded as denials", async () => {
  const s = setup();
  try {
    s.vault.store(CRED, MATERIAL);
    const cases: unknown[] = [
      { ...SREF, credentialId: CRED.credentialId, extra: "nope" }, // unknown key
      { ...SREF, credentialId: "" },                               // empty credential id
      { ...SREF, service: "gmail", credentialId: CRED.credentialId }, // not a school system
      { ...SREF, handle: "" },                                     // empty handle (validate shape)
      { tenantId: SREF.tenantId, userId: SREF.userId, service: "lms" }, // missing handle
    ];
    assert.equal(isSessionIssueInput(cases[0]), false);
    assert.equal(isSessionIssueInput(cases[1]), false);
    assert.equal(isSessionIssueInput(cases[2]), false);
    assert.equal(isSessionValidateInput(cases[3]), false);
    assert.equal(isSessionValidateInput(cases[4]), false);
    for (const [i, input] of cases.entries()) {
      const result = i < 3
        ? await dispatch(s, AUTH, sessionIssueAction(s.store), `req-bad-${i}`, input as never)
        : await dispatch(s, AUTH, sessionValidateAction(s.store), `req-bad-${i}`, input as never);
      assert.equal(result.ok, false);
      if (!result.ok) { assert.equal(result.code, "permission_denied"); assert.match(result.reason, /invalid/); }
    }
    assert.equal(s.store.storedRecord(SREF), null);
    const denied = s.sql.rows("SELECT COUNT(*) AS n FROM action_audit WHERE outcome = 'denied'")[0]!.n;
    assert.equal(denied, cases.length);
  } finally { s.close(); }
});

test("audit never holds the issued handle, an issue replay is refused, and validate is never answered from a stored row", async () => {
  const s = setup();
  try {
    s.vault.store(CRED, MATERIAL);
    const issue = () => dispatch(s, AUTH, sessionIssueAction(s.store), "req-issue-fixed",
      { ...SREF, credentialId: CRED.credentialId });
    const first = await issue();
    if (!first.ok || first.value.status !== "issued") assert.fail("expected an issued handle");
    const handle = first.value.handle;
    // F1-R13: the stored outcome keeps the shape but not the bearer handle.
    const stored = JSON.parse(String(s.sql.rows("SELECT result_json FROM action_audit")[0]!.result_json));
    assert.deepEqual(stored, { ok: true, value: { status: "issued", handle: "[redacted]", expiresAt: first.value.expiresAt } });
    // A replay neither re-discloses the handle nor issues another one.
    const replay = await issue();
    assert.equal(replay.ok, false);
    if (!replay.ok) assert.equal(replay.code, "request_conflict");
    assert.deepEqual(s.store.validate(SREF, handle), { status: "valid", expiresAt: first.value.expiresAt });
    // A reused validate request id observes the current state, not the stored one.
    const validate = () => dispatch(s, AUTH, sessionValidateAction(s.store), "req-val-fixed", { ...SREF, handle });
    assert.deepEqual(await validate(), { ok: true, value: { status: "valid", expiresAt: first.value.expiresAt } });
    assert.equal(s.store.revoke(SREF, handle), true);
    assert.deepEqual(await validate(), { ok: true, value: { status: "revoked" } });
    assert.ok(!JSON.stringify(s.sql.rows("SELECT * FROM action_audit")).includes(handle));
  } finally { s.close(); }
});
