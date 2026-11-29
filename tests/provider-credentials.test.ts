import assert from "node:assert/strict";
import test from "node:test";
import type {
  ProviderCredentialPayload, ProviderCredentialRef,
} from "../packages/contracts/src/provider-credentials.js";
import { CredentialVaultError, masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import {
  ProviderCredentialVault, isProviderCredentialPayload,
} from "../packages/vault/src/provider-credentials.js";

// Synthetic fixtures only — no real tenant, user, connection, or key values.
const KEY_A = Buffer.alloc(32, 7).toString("base64");
const KEY_B = Buffer.alloc(32, 9).toString("base64");
const REF: ProviderCredentialRef = { tenantId: "tenant-a", userId: "user-a", connectionId: "conn-openai-1" };
const PAYLOADS: readonly ProviderCredentialPayload[] = [
  { kind: "openai-api-key", apiKey: "sk-synthetic-openai-0001" },
  { kind: "anthropic-api-key", apiKey: "sk-synthetic-anthropic-0002" },
  { kind: "openrouter-api-key", apiKey: "sk-synthetic-openrouter-0003" },
  { kind: "ssu-baze-api-key", apiKey: "baze-synthetic-0004" },
  { kind: "chatgpt-sign-in", accessToken: "oauth-access-synthetic-0005", refreshToken: "oauth-refresh-synthetic-0006" },
  { kind: "google-workspace", accessToken: "oauth-access-synthetic-0007", refreshToken: "oauth-refresh-synthetic-0008" },
];
const secretStrings = (p: ProviderCredentialPayload): string[] =>
  "apiKey" in p ? [p.apiKey] : [p.accessToken, p.refreshToken!];

function setup(key = KEY_A, keyVersion = "test-v1") {
  const { sql, close } = nodeSqlitePort();
  const vault = new ProviderCredentialVault(sql, masterKeyFromBase64(key, keyVersion));
  return { sql, close, vault };
}

test("round-trip per payload kind; at rest and in readback there is ciphertext only", () => {
  const s = setup();
  try {
    for (const [i, payload] of PAYLOADS.entries()) {
      const ref = { ...REF, connectionId: `conn-${i}` };
      assert.equal(s.vault.store(ref, payload), 1);
      assert.deepEqual(s.vault.retrieve(ref), payload);
      assert.deepEqual(s.vault.retrieve(ref, 1), payload);
      const envelope = s.vault.storedEnvelope(ref)!;
      assert.equal(envelope.kind, payload.kind);
      assert.equal(envelope.credentialVersion, 1);
      const rawRow = JSON.stringify(s.sql.rows("SELECT * FROM provider_credential_secrets")[i]);
      for (const secret of secretStrings(payload)) {
        assert.ok(!JSON.stringify(envelope).includes(secret), "envelope must not contain plaintext");
        assert.ok(!rawRow.includes(secret), "stored row must not contain plaintext");
      }
    }
  } finally { s.close(); }
});

test("rotation bumps the version: old-version reads and pre-rotation leases fail", () => {
  const s = setup();
  try {
    const first = PAYLOADS[0]!;
    const next: ProviderCredentialPayload = { kind: "openai-api-key", apiKey: "sk-synthetic-rotated-0010" };
    assert.equal(s.vault.store(REF, first), 1);
    const staleLease = s.vault.lease(REF)!;
    assert.equal(s.vault.store(REF, next), 2);
    assert.equal(s.vault.currentVersion(REF), 2);
    assert.throws(() => s.vault.retrieve(REF, 1),
      (e: unknown) => e instanceof CredentialVaultError && e.code === "credential_version_stale");
    assert.deepEqual(s.vault.retrieve(REF, 2), next);
    assert.deepEqual(s.vault.retrieve(REF), next);
    assert.equal(s.vault.claimLease(staleLease, REF), null); // issued under version 1
    const lease = s.vault.lease(REF)!;
    assert.deepEqual(s.vault.claimLease(lease, REF), next);
    assert.equal(s.vault.claimLease(lease, REF), null); // single-use
  } finally { s.close(); }
});

test("transplanted rows fail: another user, another connection, or a relabelled kind cannot decrypt", () => {
  const s = setup();
  try {
    s.vault.store(REF, PAYLOADS[0]!);
    const envelope = JSON.stringify(s.vault.storedEnvelope(REF));
    s.sql.run("INSERT INTO provider_credential_secrets(tenant_id, user_id, connection_id, envelope) VALUES(?,?,?,?)",
      REF.tenantId, "user-b", REF.connectionId, envelope);
    assert.throws(() => s.vault.retrieve({ ...REF, userId: "user-b" }), CredentialVaultError);
    s.sql.run("INSERT INTO provider_credential_secrets(tenant_id, user_id, connection_id, envelope) VALUES(?,?,?,?)",
      REF.tenantId, REF.userId, "conn-other", envelope);
    assert.throws(() => s.vault.retrieve({ ...REF, connectionId: "conn-other" }), CredentialVaultError);
    // Relabelling the stored kind breaks the AAD binding to the sealed kind.
    const parsed = JSON.parse(envelope) as { kind: string };
    parsed.kind = "anthropic-api-key";
    s.sql.run("INSERT INTO provider_credential_secrets(tenant_id, user_id, connection_id, envelope) VALUES(?,?,?,?)",
      REF.tenantId, REF.userId, "conn-relabel", JSON.stringify(parsed));
    s.sql.run("INSERT INTO provider_credential_versions(tenant_id, user_id, connection_id, version) VALUES(?,?,?,1)",
      REF.tenantId, REF.userId, "conn-relabel");
    assert.throws(() => s.vault.retrieve({ ...REF, connectionId: "conn-relabel" }), CredentialVaultError);
    assert.deepEqual(s.vault.retrieve(REF), PAYLOADS[0]); // the original is untouched
  } finally { s.close(); }
});

test("a rolled-back envelope row fails against the monotonic version counter", () => {
  const s = setup();
  try {
    s.vault.store(REF, PAYLOADS[0]!);
    const v1 = JSON.stringify(s.vault.storedEnvelope(REF));
    s.vault.store(REF, { kind: "openai-api-key", apiKey: "sk-synthetic-rotated-0011" });
    s.sql.run("UPDATE provider_credential_secrets SET envelope = ? WHERE connection_id = ?", v1, REF.connectionId);
    assert.throws(() => s.vault.retrieve(REF),
      (e: unknown) => e instanceof CredentialVaultError && e.code === "credential_integrity");
    assert.throws(() => s.vault.retrieve(REF, 1), CredentialVaultError);
  } finally { s.close(); }
});

test("revoke removes envelope and version: later reads are absent and outstanding leases claim nothing", () => {
  const s = setup();
  try {
    s.vault.store(REF, PAYLOADS[0]!);
    const lease = s.vault.lease(REF)!;
    assert.equal(s.vault.revoke(REF), true);
    assert.equal(s.vault.retrieve(REF), null);
    assert.equal(s.vault.storedEnvelope(REF), null);
    assert.equal(s.vault.currentVersion(REF), null);
    assert.equal(s.vault.claimLease(lease, REF), null);
    assert.equal(s.vault.revoke(REF), false);
    // A fresh store after revocation starts again at version 1.
    assert.equal(s.vault.store(REF, PAYLOADS[0]!), 1);
  } finally { s.close(); }
});

test("cross-user reads find nothing and a cross-user revoke removes nothing", () => {
  const s = setup();
  try {
    s.vault.store(REF, PAYLOADS[0]!);
    const peer = { ...REF, userId: "user-b" };
    assert.equal(s.vault.retrieve(peer), null);
    assert.equal(s.vault.storedEnvelope(peer), null);
    assert.equal(s.vault.lease(peer), null);
    assert.equal(s.vault.revoke(peer), false);
    assert.deepEqual(s.vault.retrieve(REF), PAYLOADS[0]);
    const otherTenant = { ...REF, tenantId: "tenant-b" };
    assert.equal(s.vault.retrieve(otherTenant), null);
  } finally { s.close(); }
});

test("payloads are typed exactly: a key in the school-password shape or for the sign-in kind is refused", () => {
  const s = setup();
  try {
    const bad: unknown[] = [
      { kind: "chatgpt-sign-in", apiKey: "sk-synthetic-nope" },        // sign-in carries OAuth tokens, never a key
      { kind: "chatgpt-sign-in", accessToken: "" },                    // empty token
      { kind: "chatgpt-sign-in", accessToken: "tok", password: "x" },  // password-shaped field
      { kind: "openai-api-key", password: "synthetic-pw" },            // school-password shape, not a provider payload
      { kind: "openai-api-key", loginId: "20229999", apiKey: "sk-x" }, // school material keys
      { kind: "openai-api-key", apiKey: "" },                          // empty key
      { kind: "openai-api-key", apiKey: "sk-x", extra: 1 },            // unknown key
      { kind: "unknown-kind", apiKey: "sk-x" },                        // not a connection kind
      { apiKey: "sk-x" },                                              // missing kind
    ];
    for (const payload of bad) {
      assert.equal(isProviderCredentialPayload(payload), false, JSON.stringify(payload));
      assert.throws(() => s.vault.store(REF, payload as ProviderCredentialPayload), CredentialVaultError);
    }
    assert.equal(s.vault.storedEnvelope(REF), null);
  } finally { s.close(); }
});

test("wrong master key and wrong key version fail closed", () => {
  const s = setup();
  try {
    s.vault.store(REF, PAYLOADS[0]!);
    const wrongKey = new ProviderCredentialVault(s.sql, masterKeyFromBase64(KEY_B, "test-v1"));
    assert.throws(() => wrongKey.retrieve(REF), CredentialVaultError);
    const wrongVersion = new ProviderCredentialVault(s.sql, masterKeyFromBase64(KEY_A, "test-v2"));
    assert.throws(() => wrongVersion.retrieve(REF), CredentialVaultError);
  } finally { s.close(); }
});
