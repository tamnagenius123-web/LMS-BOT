import assert from "node:assert/strict";
import test from "node:test";
import { TenantDurableStore } from "../packages/vault/src/tenant-durable.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";

test("a record persists for its tenant and is hidden after revocation", () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const store = new TenantDurableStore(sql);
    store.put("tenant-a", "identity", "session-1", "active");
    const again = new TenantDurableStore(sql);
    assert.equal(again.read("tenant-a", "identity", "session-1"), "active");
    again.revoke("tenant-a", "identity", "session-1");
    assert.equal(again.read("tenant-a", "identity", "session-1"), null);
    assert.throws(() => again.put("tenant-a", "identity", "session-1", "again"), /revoked/);
  } finally { close(); }
});

test("another tenant cannot read or revoke the record", () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const store = new TenantDurableStore(sql);
    store.put("tenant-a", "secret", "cred-1", "ciphertext");
    assert.throws(() => store.read("tenant-b", "secret", "cred-1"), /cross-tenant/);
    assert.throws(() => store.revoke("tenant-b", "secret", "cred-1"), /cross-tenant/);
    assert.equal(store.read("tenant-a", "secret", "cred-1"), "ciphertext");
  } finally { close(); }
});
