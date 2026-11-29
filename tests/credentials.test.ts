import test from "node:test";
import assert from "node:assert/strict";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import type { ActionRegistration, AuthContext } from "../packages/contracts/src/gateway.js";
import type {
  CredentialGetOutput, CredentialMaterial, CredentialRef, CredentialRevokeOutput, CredentialStoreOutput,
} from "../packages/contracts/src/credentials.js";
import {
  CredentialVault, CredentialVaultError, credentialGetAction, credentialRevokeAction, credentialStoreAction,
  isCredentialStoreInput, masterKeyFromBase64, masterKeyFromEnv,
} from "../packages/vault/src/credentials.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import type { SqlPort } from "../packages/vault/src/sql.js";

// Synthetic fixtures only — no real tenant, user, or credential values.
const NOW = "2026-11-29T00:00:00Z";
const now = (): string => NOW;
const KEY_A = Buffer.alloc(32, 7).toString("base64");
const KEY_B = Buffer.alloc(32, 9).toString("base64");
const MATERIAL: CredentialMaterial = { loginId: "20229999", password: "synthetic-pw-9f3" };
const REF: CredentialRef = { tenantId: "tenant-a", userId: "user-a", credentialId: "ssu-login" };
const AUTH: AuthContext = { tenantId: "tenant-a", userId: "user-a", enabledCapabilities: ["write-internal"] };

function setup(key = KEY_A, keyVersion = "test-v1") {
  const { sql, close } = nodeSqlitePort();
  const vault = new CredentialVault(sql, masterKeyFromBase64(key, keyVersion));
  return { sql, close, vault, audit: new SqliteAudit(sql) };
}
function dispatch<I, O>(s: { audit: SqliteAudit }, auth: AuthContext, action: ActionRegistration<I, O>,
  requestId: string, input: I) {
  return dispatchAction(auth, { actionId: action.id, pluginId: "credentials", tenantId: auth.tenantId,
    requestId, resourceRefs: [], input }, action, s.audit, now);
}

test("store and get round-trip through the gateway; stored bytes and audit rows carry no plaintext", async () => {
  const s = setup();
  try {
    const stored = await dispatch(s, AUTH, credentialStoreAction(s.vault), "req-store-1",
      { ...REF, material: MATERIAL });
    assert.deepEqual(stored, { ok: true, value: { ref: REF } });
    // Readback: what is at rest is an envelope of ciphertext fields only.
    const envelope = s.vault.storedEnvelope(REF)!;
    assert.equal(envelope.keyVersion, "test-v1");
    const rawRow = JSON.stringify(s.sql.rows("SELECT * FROM credential_secrets")[0]);
    for (const secret of [MATERIAL.password, MATERIAL.loginId]) {
      assert.ok(!JSON.stringify(envelope).includes(secret), "envelope must not contain plaintext");
      assert.ok(!rawRow.includes(secret), "stored row must not contain plaintext");
    }
    const got = await dispatch(s, AUTH, credentialGetAction(s.vault), "req-get-1", { ...REF });
    assert.equal(got.ok, true);
    if (!got.ok || got.value.status !== "leased") assert.fail("expected a lease");
    assert.deepEqual(s.vault.claimLease(got.value.lease, REF), MATERIAL);
    assert.equal(s.vault.claimLease(got.value.lease, REF), null); // single-use
    // Audit holds both admissions and no secret material anywhere.
    const auditRows = s.sql.rows("SELECT outcome, result_json FROM action_audit ORDER BY id");
    assert.deepEqual(auditRows.map(r => r.outcome), ["allowed", "allowed"]);
    for (const row of auditRows) assert.ok(!String(row.result_json).includes(MATERIAL.password));
  } finally { s.close(); }
});

test("replacing a credential overwrites its ciphertext", () => {
  const s = setup();
  try {
    s.vault.store(REF, MATERIAL);
    const first = s.vault.storedEnvelope(REF)!.ciphertext;
    const next = { loginId: MATERIAL.loginId, password: "synthetic-pw-77c" };
    s.vault.store(REF, next);
    assert.notEqual(s.vault.storedEnvelope(REF)!.ciphertext, first);
    assert.deepEqual(s.vault.retrieve(REF), next);
  } finally { s.close(); }
});

test("revoke deletes the credential: later gets are explicitly absent and outstanding leases claim nothing", async () => {
  const s = setup();
  try {
    await dispatch(s, AUTH, credentialStoreAction(s.vault), "req-store-2", { ...REF, material: MATERIAL });
    const got = await dispatch(s, AUTH, credentialGetAction(s.vault), "req-get-2", { ...REF });
    if (!got.ok || got.value.status !== "leased") assert.fail("expected a lease");
    const lease = got.value.lease;
    assert.equal(s.vault.claimLease(lease, { ...REF, credentialId: "other" }), null); // scope-bound claim
    const revoked = await dispatch(s, AUTH, credentialRevokeAction(s.vault), "req-revoke-1", { ...REF });
    assert.deepEqual(revoked, { ok: true, value: { status: "revoked" } });
    assert.equal(s.vault.storedEnvelope(REF), null);
    assert.equal(s.vault.retrieve(REF), null);
    const after = await dispatch(s, AUTH, credentialGetAction(s.vault), "req-get-3", { ...REF });
    assert.deepEqual(after, { ok: true, value: { status: "absent" } });
    const again = await dispatch(s, AUTH, credentialRevokeAction(s.vault), "req-revoke-2", { ...REF });
    assert.deepEqual(again, { ok: true, value: { status: "absent" } });
    const outcomes = s.sql.rows("SELECT outcome FROM action_audit ORDER BY id").map(r => r.outcome);
    assert.deepEqual(outcomes, ["allowed", "allowed", "allowed", "allowed", "allowed"]);
  } finally { s.close(); }
});

test("cross-tenant dispatch is denied before execution and recorded; cross-user reads find nothing", async () => {
  const s = setup();
  try {
    const intruder: AuthContext = { tenantId: "tenant-b", userId: "user-b", enabledCapabilities: ["write-internal"] };
    const denied = await dispatch(s, intruder, credentialStoreAction(s.vault), "req-x-1",
      { ...REF, material: MATERIAL });
    assert.equal(denied.ok, false);
    if (!denied.ok) assert.equal(denied.code, "permission_denied");
    assert.equal(s.vault.storedEnvelope(REF), null); // the action body never ran
    const rows = s.sql.rows("SELECT outcome, reason, tenant_id, user_id FROM action_audit");
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.outcome, "denied");
    assert.match(String(rows[0]!.reason), /tenant/);
    assert.equal(rows[0]!.tenant_id, "tenant-b");
    // Same tenant, different user: the gateway refuses user-b naming user-a's
    // credential before the vault is read, overwritten, or revoked (F1-R10).
    s.vault.store(REF, MATERIAL);
    const peer: AuthContext = { tenantId: "tenant-a", userId: "user-b", enabledCapabilities: ["write-internal"] };
    const refused = { ok: false, code: "permission_denied", reason: "user mismatch" };
    assert.deepEqual(await dispatch(s, peer, credentialGetAction(s.vault), "req-x-2", { ...REF }), refused);
    assert.deepEqual(await dispatch(s, peer, credentialStoreAction(s.vault), "req-x-3",
      { ...REF, material: { loginId: "20220000", password: "synthetic-other" } }), refused);
    assert.deepEqual(await dispatch(s, peer, credentialRevokeAction(s.vault), "req-x-4", { ...REF }), refused);
    assert.deepEqual(s.vault.retrieve(REF), MATERIAL);
  } finally { s.close(); }
});

test("wrong key, tampered ciphertext, and transplanted rows all fail authentication", () => {
  const s = setup();
  try {
    s.vault.store(REF, MATERIAL);
    const wrongKey = new CredentialVault(s.sql, masterKeyFromBase64(KEY_B, "test-v1"));
    assert.throws(() => wrongKey.retrieve(REF), CredentialVaultError);
    const wrongVersion = new CredentialVault(s.sql, masterKeyFromBase64(KEY_A, "test-v2"));
    assert.throws(() => wrongVersion.retrieve(REF), CredentialVaultError);
    // Transplant: user-a's envelope copied under user-b's scope cannot decrypt (AAD binding).
    const envelope = JSON.stringify(s.vault.storedEnvelope(REF));
    s.sql.run("INSERT INTO credential_secrets(tenant_id, user_id, credential_id, envelope) VALUES(?,?,?,?)",
      REF.tenantId, "user-b", REF.credentialId, envelope);
    assert.throws(() => s.vault.retrieve({ ...REF, userId: "user-b" }), CredentialVaultError);
    // Tamper: flip one ciphertext character in place.
    const parsed = JSON.parse(envelope) as { ciphertext: string };
    parsed.ciphertext = (parsed.ciphertext.startsWith("A") ? "B" : "A") + parsed.ciphertext.slice(1);
    s.sql.run("UPDATE credential_secrets SET envelope = ? WHERE user_id = 'user-a'", JSON.stringify(parsed));
    assert.throws(() => s.vault.retrieve(REF), CredentialVaultError);
  } finally { s.close(); }
});

test("invalid inputs are refused by validateInput and recorded as denials", async () => {
  const s = setup();
  try {
    const action = credentialStoreAction(s.vault);
    const cases: unknown[] = [
      { ...REF, material: MATERIAL, extra: "nope" },              // unknown key
      { ...REF, material: { loginId: MATERIAL.loginId } },        // missing password
      { ...REF, material: { loginId: MATERIAL.loginId, password: "" } }, // empty password
      { ...REF, credentialId: "", material: MATERIAL },           // empty credential id
      { ...REF, material: { ...MATERIAL, hint: "x" } },           // unknown material key
    ];
    for (const [i, input] of cases.entries()) {
      assert.equal(isCredentialStoreInput(input), false);
      const result = await dispatch(s, AUTH, action, `req-bad-${i}`, input as never);
      assert.equal(result.ok, false);
      if (!result.ok) { assert.equal(result.code, "permission_denied"); assert.match(result.reason, /invalid/); }
    }
    assert.equal(s.vault.storedEnvelope(REF), null);
    const denied = s.sql.rows("SELECT COUNT(*) AS n FROM action_audit WHERE outcome = 'denied'")[0]!.n;
    assert.equal(denied, cases.length);
  } finally { s.close(); }
});

test("key source rejects missing and malformed master keys", () => {
  assert.throws(() => masterKeyFromEnv({}, "LMS_BOT_TEST_KEY", "v1"), CredentialVaultError);
  assert.throws(() => masterKeyFromBase64(Buffer.alloc(16, 1).toString("base64"), "v1"), CredentialVaultError);
  const port = masterKeyFromEnv({ LMS_BOT_TEST_KEY: KEY_A }, "LMS_BOT_TEST_KEY", "v1");
  assert.equal(port.keyVersion, "v1");
  assert.equal(port.masterKey().length, 32);
  const badPort: { keyVersion: string; masterKey(): Uint8Array } =
    { keyVersion: "v1", masterKey: () => new Uint8Array(8) };
  const { sql, close } = nodeSqlitePort();
  try {
    const vault = new CredentialVault(sql as SqlPort, badPort);
    assert.throws(() => vault.store(REF, MATERIAL), CredentialVaultError);
  } finally { close(); }
});

test("audit rows cannot test password guesses: the request hash ignores the password and replays are refused", async () => {
  const s = setup();
  try {
    const store = (requestId: string, password: string) => dispatch(s, AUTH, credentialStoreAction(s.vault), requestId,
      { ...REF, material: { loginId: MATERIAL.loginId, password } });
    assert.equal((await store("req-h-1", MATERIAL.password)).ok, true);
    assert.equal((await store("req-h-2", "synthetic-other-pw")).ok, true);
    // Two stores differing only in the password hash alike, so the hash confirms no guess —
    // including after revoke, when the audit row is all that remains.
    const hashes = s.sql.rows("SELECT request_hash FROM action_audit ORDER BY id").map(r => r.request_hash);
    assert.equal(hashes[0], hashes[1]);
    // The hash can no longer tell a retransmission from a changed password, so a replay fails closed.
    const replay = await store("req-h-1", MATERIAL.password);
    assert.equal(replay.ok, false);
    if (!replay.ok) assert.equal(replay.code, "request_conflict");
    assert.deepEqual(s.vault.retrieve(REF), { loginId: MATERIAL.loginId, password: "synthetic-other-pw" });
    // The lease is a bearer value too: redacted at rest, never re-served.
    const get = () => dispatch(s, AUTH, credentialGetAction(s.vault), "req-h-3", { ...REF });
    const got = await get();
    if (!got.ok || got.value.status !== "leased") assert.fail("expected a lease");
    assert.ok(!JSON.stringify(s.sql.rows("SELECT * FROM action_audit")).includes(got.value.lease));
    const again = await get();
    assert.equal(again.ok, false);
    if (!again.ok) assert.equal(again.code, "request_conflict");
  } finally { s.close(); }
});
