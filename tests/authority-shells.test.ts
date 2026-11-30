import assert from "node:assert/strict";
import test from "node:test";
import { UserIdentityDO, UserKnowledgeDO, UserSecretDO } from "../packages/vault/src/authority-shells.js";
import { TenantDurableStore } from "../packages/vault/src/tenant-durable.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";

test("identity, secret, and knowledge shells keep their tenant and honor revocation", () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const store = new TenantDurableStore(sql);
    const identity = new UserIdentityDO(store, "tenant-a");
    const secret = new UserSecretDO(store, "tenant-a");
    const knowledge = new UserKnowledgeDO(store, "tenant-a");
    identity.put("session-1", "active");
    secret.put("cred-1", "ciphertext");
    knowledge.put("head-1", "rev-1");
    assert.equal(identity.read("session-1"), "active");
    secret.revoke("cred-1");
    assert.equal(secret.read("cred-1"), null);
    assert.throws(() => new UserKnowledgeDO(store, "tenant-b").read("head-1"), /cross-tenant/);
    assert.equal(knowledge.read("head-1"), "rev-1");
  } finally { close(); }
});
