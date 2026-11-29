import test from "node:test";
import assert from "node:assert/strict";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import type { ActionRegistration, ActionRequest, AuditPort, AuthContext } from "../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../packages/contracts/src/plugin.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";

// Synthetic fixtures only — no real tenant, course, or account identifiers.
const NOW = "2026-11-29T00:00:00Z";
const now = (): string => NOW;

const manifest: PluginManifest = {
  id: "echo-plugin", version: "1.0.0", contractVersion: "1",
  inputs: ["CourseBinding"], outputs: ["RawItem"], capabilities: ["read-source"],
  stages: { run: { kind: "code" } },
};
interface EchoInput { tenantId: string; value: string }
interface EchoOutput { echoed: string }

function echoAction(onExecute?: () => void): ActionRegistration<EchoInput, EchoOutput> {
  return {
    id: "echo-plugin.run", manifest, capabilities: ["read-source"],
    inputTenant: input => input.tenantId,
    execute: async input => { onExecute?.(); return { echoed: input.value }; },
  };
}
function authFor(tenantId: string, userId: string, caps: readonly AuthContext["enabledCapabilities"][number][]): AuthContext {
  return { tenantId, userId, enabledCapabilities: caps };
}
function requestFor(tenantId: string, requestId: string): ActionRequest<EchoInput> {
  return { actionId: "echo-plugin.run", pluginId: "echo-plugin", tenantId, requestId,
    resourceRefs: [], input: { tenantId, value: "hello" } };
}

test("allowed dispatch returns the action value and records an allowed audit row", async () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const audit = new SqliteAudit(sql);
    const result = await dispatchAction(authFor("tenant-a", "user-a", ["read-source"]),
      requestFor("tenant-a", "req-1"), echoAction(), audit, now);
    assert.deepEqual(result, { ok: true, value: { echoed: "hello" } });
    const rows = sql.rows("SELECT outcome, reason, user_id FROM action_audit");
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.outcome, "allowed");
    assert.equal(rows[0]!.user_id, "user-a");
  } finally { close(); }
});

test("audit record commits before the action body executes", async () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const audit = new SqliteAudit(sql);
    let observedInsideBody = -1;
    const action = echoAction(() => {
      observedInsideBody = sql.rows("SELECT COUNT(*) AS n FROM action_audit WHERE request_id = 'req-2'")[0]!.n as number;
    });
    const result = await dispatchAction(authFor("tenant-a", "user-a", ["read-source"]),
      requestFor("tenant-a", "req-2"), action, audit, now);
    assert.equal(result.ok, true);
    assert.equal(observedInsideBody, 1);
  } finally { close(); }
});

test("capability-denied dispatch returns not-ok and leaves a denial audit record", async () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const audit = new SqliteAudit(sql);
    let executed = false;
    const result = await dispatchAction(authFor("tenant-a", "user-a", []),
      requestFor("tenant-a", "req-3"), echoAction(() => { executed = true; }), audit, now);
    assert.equal(result.ok, false);
    if (!result.ok) { assert.equal(result.code, "permission_denied"); assert.match(result.reason, /capability/); }
    assert.equal(executed, false);
    const rows = sql.rows("SELECT outcome, reason FROM action_audit");
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.outcome, "denied");
    assert.match(String(rows[0]!.reason), /capability/);
  } finally { close(); }
});

test("cross-user denial: user B cannot dispatch an action scoped to tenant A", async () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const audit = new SqliteAudit(sql);
    let executed = false;
    const result = await dispatchAction(authFor("tenant-b", "user-b", ["read-source"]),
      requestFor("tenant-a", "req-4"), echoAction(() => { executed = true; }), audit, now);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "permission_denied");
    assert.equal(executed, false);
    const rows = sql.rows("SELECT outcome, reason, tenant_id, user_id FROM action_audit");
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.outcome, "denied");
    assert.equal(rows[0]!.tenant_id, "tenant-b");
    assert.equal(rows[0]!.user_id, "user-b");
  } finally { close(); }
});

test("audit failure blocks dispatch: audit_unavailable and the action never runs", async () => {
  const failingAudit: AuditPort = { record: async () => { throw new Error("store down"); } };
  let executed = false;
  const result = await dispatchAction(authFor("tenant-a", "user-a", ["read-source"]),
    requestFor("tenant-a", "req-5"), echoAction(() => { executed = true; }), failingAudit, now);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "audit_unavailable");
  assert.equal(executed, false);
});

test("unregistered action id is denied and recorded", async () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const audit = new SqliteAudit(sql);
    const request = { ...requestFor("tenant-a", "req-6"), actionId: "echo-plugin.other" };
    const result = await dispatchAction(authFor("tenant-a", "user-a", ["read-source"]),
      request, echoAction(), audit, now);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "permission_denied");
    assert.equal(sql.rows("SELECT outcome FROM action_audit")[0]!.outcome, "denied");
  } finally { close(); }
});

test("fails closed when registered capabilities do not match the manifest, or none are declared", async () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const audit = new SqliteAudit(sql);
    let executed = false;
    const attendance: PluginManifest = { ...manifest, capabilities: ["execute-attendance"] };
    // Manifest declares execute-attendance but the registration claims to need nothing.
    const hollow = { ...echoAction(() => { executed = true; }), manifest: attendance, capabilities: [] };
    const first = await dispatchAction(authFor("tenant-a", "user-a", []), requestFor("tenant-a", "req-7"), hollow, audit, now);
    assert.equal(first.ok, false);
    if (!first.ok) { assert.equal(first.code, "permission_denied"); assert.match(first.reason, /capability/); }
    // Even a user holding the capability is refused: the registration itself is inconsistent.
    const second = await dispatchAction(authFor("tenant-a", "user-a", ["execute-attendance"]),
      requestFor("tenant-a", "req-8"), hollow, audit, now);
    assert.equal(second.ok, false);
    const bare = { ...echoAction(() => { executed = true; }), manifest: { ...manifest, capabilities: [] }, capabilities: [] };
    const third = await dispatchAction(authFor("tenant-a", "user-a", ["read-source"]), requestFor("tenant-a", "req-9"), bare, audit, now);
    assert.equal(third.ok, false);
    assert.equal(executed, false);
    assert.deepEqual(sql.rows("SELECT outcome FROM action_audit").map(r => r.outcome), ["denied", "denied", "denied"]);
  } finally { close(); }
});
