import test from "node:test";
import assert from "node:assert/strict";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import type { ActionRegistration, ActionRequest, AuditPort, AuthContext } from "../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../packages/contracts/src/plugin.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ModelFault, PaidCallActive } from "../packages/contracts/src/model.js";

// Synthetic fixtures only — no real tenant, course, or account identifiers.
const NOW = "2026-11-29T00:00:00Z";
const now = (): string => NOW;

const manifest: PluginManifest = {
  id: "echo-plugin", version: "1.0.0", contractVersion: "1",
  inputs: ["CollectionRound"], outputs: ["RawItem"], capabilities: ["read-source"],
  stages: { run: { kind: "code" } },
};
interface EchoInput { tenantId: string; value: string }
interface EchoOutput { echoed: string }

function echoAction(onExecute?: () => void): ActionRegistration<EchoInput, EchoOutput> {
  return {
    id: "echo-plugin.run", manifest, capabilities: ["read-source"],
    validateInput: (input): input is EchoInput => typeof input === "object" && input !== null,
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
  const failingAudit: AuditPort = { record: async () => { throw new Error("store down"); }, complete: async () => {} };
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

test("replaying a request id returns the stored outcome without a second audit row or execution", async () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const audit = new SqliteAudit(sql);
    let executions = 0;
    const action = echoAction(() => { executions++; });
    const auth = authFor("tenant-a", "user-a", ["read-source"]);
    const first = await dispatchAction(auth, requestFor("tenant-a", "req-10"), action, audit, now);
    const replay = await dispatchAction(auth, requestFor("tenant-a", "req-10"), action, audit, now);
    assert.deepEqual(first, { ok: true, value: { echoed: "hello" } });
    assert.deepEqual(replay, first);
    assert.equal(executions, 1);
    assert.deepEqual(sql.rows("SELECT request_id, execution FROM action_audit").map(r => ({ ...r })),
      [{ request_id: "req-10", execution: "succeeded" }]);
    // Same id, different payload: neither the stored value nor a new execution.
    const changed = { ...requestFor("tenant-a", "req-10"), input: { tenantId: "tenant-a", value: "other" } };
    const conflict = await dispatchAction(auth, changed, action, audit, now);
    assert.equal(conflict.ok, false);
    if (!conflict.ok) assert.equal(conflict.code, "request_conflict");
    // The key is per tenant: tenant B may use the same request id and gets its own execution.
    const other = await dispatchAction(authFor("tenant-b", "user-b", ["read-source"]), requestFor("tenant-b", "req-10"), action, audit, now);
    assert.equal(other.ok, true);
    assert.equal(executions, 2);
    assert.equal(sql.rows("SELECT COUNT(*) AS n FROM action_audit")[0]!.n, 2);
    // A replayed refusal stays one refusal row.
    const none = authFor("tenant-a", "user-a", []);
    await dispatchAction(none, requestFor("tenant-a", "req-11"), action, audit, now);
    const deniedAgain = await dispatchAction(none, requestFor("tenant-a", "req-11"), action, audit, now);
    assert.equal(deniedAgain.ok, false);
    if (!deniedAgain.ok) assert.equal(deniedAgain.code, "permission_denied");
    assert.equal(sql.rows("SELECT COUNT(*) AS n FROM action_audit WHERE request_id = 'req-11'")[0]!.n, 1);
    assert.equal(executions, 2);
  } finally { close(); }
});

test("a thrown action is recorded as a failed execution and replays as that failure", async () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const audit = new SqliteAudit(sql);
    let executions = 0;
    class FixtureFault extends Error { override name = "FixtureFault"; code = "source_unavailable"; }
    const action = { ...echoAction(), execute: async (): Promise<EchoOutput> => {
      executions++; throw new FixtureFault("message that may carry sensitive detail"); } };
    const auth = authFor("tenant-a", "user-a", ["read-source"]);
    const result = await dispatchAction(auth, requestFor("tenant-a", "req-12"), action, audit, now);
    assert.equal(result.ok, false);
    if (!result.ok) { assert.equal(result.code, "execution_failed"); assert.match(result.reason, /^execution_failed:/); }
    const row = sql.rows("SELECT outcome, execution, result_json, completed_at FROM action_audit")[0]!;
    assert.equal(row.outcome, "allowed");
    assert.equal(row.execution, "failed");
    assert.equal(row.completed_at, NOW);
    assert.doesNotMatch(String(row.result_json), /FixtureFault|source_unavailable/);
    assert.doesNotMatch(String(row.result_json), /sensitive detail/);
    assert.deepEqual(await dispatchAction(auth, requestFor("tenant-a", "req-12"), action, audit, now), result);
    assert.equal(executions, 1);
  } finally { close(); }
});

test("failure responses and audit replays retain known classifications without arbitrary diagnostic fields", async () => {
  const canary = "SYNTHETIC_DIAGNOSTIC_CANARY";
  const { sql, close } = nodeSqlitePort();
  try {
    const codes = ["invalid_input", "reauth_required", "provider_failed", "invalid_output", "budget_wait", "speech_provider_required"] as const;
    const cases: Array<{ fault: unknown; code: string }> = [
      ...codes.map(code => ({ fault: Object.assign(new ModelFault(code, canary), { name: canary }), code })),
      { fault: Object.assign(new PaidCallActive(), { message: canary, name: canary }), code: "paid_call_active" },
      { fault: Object.assign(new Error(canary), { name: canary, code: canary }), code: "execution_failed" },
      { fault: canary, code: "execution_failed" },
      { fault: { code: "provider_failed", toString() { throw new Error(canary); } }, code: "execution_failed" },
      { fault: Object.assign(new ModelFault("provider_failed", canary), { code: "constructor" }), code: "execution_failed" },
    ];
    const unreadable = new ModelFault("provider_failed", canary);
    Object.defineProperty(unreadable, "code", { get() { throw new Error(canary); } });
    cases.push({ fault: unreadable, code: "execution_failed" });
    for (const [index, { fault, code }] of cases.entries()) {
      let executions = 0;
      const action = { ...echoAction(), execute: async (): Promise<EchoOutput> => { executions++; throw fault; } };
      const auth = authFor("tenant-a", "user-a", ["read-source"]), request = requestFor("tenant-a", `safe-failure-${index}`);
      const audit = new SqliteAudit(sql);
      const result = await dispatchAction(auth, request, action, audit, now);
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.code, "execution_failed");
        assert.ok(result.reason.startsWith(code + ":"));
      }
      assert.equal(JSON.stringify(result).includes(canary), false);
      assert.deepEqual(await dispatchAction(auth, request, action, audit, now), result);
      assert.equal(executions, 1);
    }
    assert.equal(JSON.stringify(sql.rows("SELECT * FROM action_audit")).includes(canary), false);
  } finally { close(); }
});

test("an admitted request whose outcome was never recorded is not executed again", async () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const inner = new SqliteAudit(sql);
    const audit: AuditPort = { record: r => inner.record(r), complete: async () => { throw new Error("store down"); } };
    let executions = 0;
    const action = echoAction(() => { executions++; });
    const auth = authFor("tenant-a", "user-a", ["read-source"]);
    const first = await dispatchAction(auth, requestFor("tenant-a", "req-13"), action, audit, now);
    assert.equal(first.ok, false);
    if (!first.ok) assert.equal(first.code, "audit_unavailable");
    const again = await dispatchAction(auth, requestFor("tenant-a", "req-13"), action, inner, now);
    assert.equal(again.ok, false);
    if (!again.ok) assert.equal(again.code, "request_conflict");
    assert.equal(executions, 1);
  } finally { close(); }
});

test("user binding: an input naming another user of the same tenant is refused, declared or not", async () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const audit = new SqliteAudit(sql);
    let executions = 0;
    const undeclared = echoAction(() => { executions++; });
    const declared = { ...undeclared, inputUser: (input: EchoInput & { owner?: string }) => input.owner ?? "" };
    const auth = authFor("tenant-a", "user-b", ["read-source"]);
    const send = (action: typeof undeclared, requestId: string, extra: object) => dispatchAction(auth,
      { ...requestFor("tenant-a", requestId), input: { tenantId: "tenant-a", value: "hello", ...extra } }, action, audit, now);
    const refused = { ok: false, code: "permission_denied", reason: "user mismatch" };
    assert.deepEqual(await send(declared, "req-u1", { owner: "user-a" }), refused);
    assert.deepEqual(await send(undeclared, "req-u2", { userId: "user-a" }), refused); // undeclared fails closed
    assert.equal(executions, 0);
    assert.equal((await send(declared, "req-u3", { owner: "user-b" })).ok, true);
    assert.equal((await send(undeclared, "req-u4", { userId: "user-b" })).ok, true);
    assert.deepEqual(sql.rows("SELECT reason FROM action_audit ORDER BY id").map(r => r.reason),
      ["user mismatch", "user mismatch", "allowed", "allowed"]);
  } finally { close(); }
});

test("declared secret fields are redacted from the audit row; a non-replayable action always re-executes", async () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const audit = new SqliteAudit(sql);
    let executions = 0;
    const base = echoAction(() => { executions++; });
    const secretive: ActionRegistration<EchoInput, { echoed: string; inner: { token: string } }> = { ...base,
      secretInput: ["value"], secretResult: ["inner.token", "missing.path"],
      execute: async input => { executions++; return { echoed: "public", inner: { token: `tok-${input.value}` } }; } };
    const auth = authFor("tenant-a", "user-a", ["read-source"]);
    const first = await dispatchAction(auth, requestFor("tenant-a", "req-s1"), secretive, audit, now);
    assert.deepEqual(first, { ok: true, value: { echoed: "public", inner: { token: "tok-hello" } } }); // the caller still gets it
    const row = sql.rows("SELECT request_hash, result_json FROM action_audit")[0]!;
    assert.deepEqual(JSON.parse(String(row.result_json)), { ok: true, value: { echoed: "public", inner: { token: "[redacted]" } } });
    const other = { ...requestFor("tenant-a", "req-s2"), input: { tenantId: "tenant-a", value: "different" } };
    await dispatchAction(auth, other, secretive, audit, now);
    assert.equal(sql.rows("SELECT request_hash FROM action_audit WHERE request_id = 'req-s2'")[0]!.request_hash, row.request_hash);
    const replay = await dispatchAction(auth, requestFor("tenant-a", "req-s1"), secretive, audit, now);
    assert.equal(replay.ok, false);
    if (!replay.ok) assert.equal(replay.code, "request_conflict");
    assert.equal(executions, 2);
    // Non-replayable: the same request id runs again and returns the fresh value, on one audit row.
    let counter = 0;
    const reader = { ...base, nonReplayable: true, execute: async () => ({ echoed: String(++counter) }) };
    assert.deepEqual(await dispatchAction(auth, requestFor("tenant-a", "req-r1"), reader, audit, now), { ok: true, value: { echoed: "1" } });
    assert.deepEqual(await dispatchAction(auth, requestFor("tenant-a", "req-r1"), reader, audit, now), { ok: true, value: { echoed: "2" } });
    assert.equal(sql.rows("SELECT COUNT(*) AS n FROM action_audit WHERE request_id = 'req-r1'")[0]!.n, 1);
    // A request id is still bound to one request: a different payload under it conflicts.
    const changed = await dispatchAction(auth, { ...requestFor("tenant-a", "req-r1"), input: { tenantId: "tenant-a", value: "x" } }, reader, audit, now);
    assert.equal(changed.ok, false);
    if (!changed.ok) assert.equal(changed.code, "request_conflict");
  } finally { close(); }
});
