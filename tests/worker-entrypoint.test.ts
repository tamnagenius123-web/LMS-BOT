import assert from "node:assert/strict";
import test from "node:test";
import type { ActionRegistration } from "../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../packages/contracts/src/plugin.js";
import { createWorkerFetch, type WorkerEnvPorts } from "../packages/core/src/worker-entrypoint.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";

const manifest: PluginManifest = {
  id: "demo", version: "0.1.0", contractVersion: "1",
  inputs: ["PingInput"], outputs: ["PingOutput"], capabilities: ["read-source"], stages: {},
};
const echoAction: ActionRegistration<unknown, unknown> = {
  id: "demo.echo", manifest, capabilities: ["read-source"],
  validateInput: (input: unknown): input is { tenantId: string } =>
    typeof input === "object" && input !== null
    && typeof (input as { tenantId?: unknown }).tenantId === "string",
  inputTenant: (input) => (input as { tenantId: string }).tenantId,
  execute: async () => ({ echoed: true }),
};

interface DemoEnv extends WorkerEnvPorts {
  BOUND?: boolean;
}
const fetchWorker = createWorkerFetch<DemoEnv>({
  worker: "demo",
  compose: (env) => (env.BOUND ? new Map([[echoAction.id, echoAction]]) : null),
});

const origin = "https://worker.example";
const envelope = {
  requestId: "request-1", tenantId: "tenant-a", userId: "student-a",
  actionId: "demo.echo", input: { tenantId: "tenant-a" },
};
const post = (body: unknown, env?: DemoEnv) =>
  fetchWorker(
    new Request(origin + "/actions", {
      method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" },
    }),
    env,
  );

test("health answers and unknown paths 404 without any ports", async () => {
  const health = await fetchWorker(new Request(origin + "/health"));
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { worker: "demo", status: "ok" });
  assert.equal((await fetchWorker(new Request(origin + "/missing"))).status, 404);
});

test("malformed bodies and envelopes are 400 before composition", async () => {
  const badJson = await fetchWorker(
    new Request(origin + "/actions", { method: "POST", body: "not-json" }),
    { BOUND: true },
  );
  assert.equal(badJson.status, 400);
  const noAction = await post({ requestId: "r", tenantId: "t", userId: "u", input: {} }, { BOUND: true });
  assert.equal(noAction.status, 400);
});

test("unbound composition or missing audit fails closed with 503", async () => {
  const { sql } = nodeSqlitePort();
  assert.equal((await post(envelope, { SQL: sql })).status, 503);
  assert.equal((await post(envelope, { BOUND: true })).status, 503);
});

test("an unregistered actionId is 404 once the worker is bound", async () => {
  const { sql } = nodeSqlitePort();
  const response = await post({ ...envelope, actionId: "demo.missing" }, { BOUND: true, SQL: sql });
  assert.equal(response.status, 404);
  assert.equal((await response.json()).code, "unknown_action");
});

test("a bound worker dispatches through the gateway and audits the call", async () => {
  const { sql } = nodeSqlitePort();
  const response = await post(envelope, { BOUND: true, SQL: sql });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, value: { echoed: true } });
  const rows = sql.rows(
    "SELECT action_id, outcome FROM action_audit WHERE tenant_id = ? AND request_id = ?",
    "tenant-a",
    "request-1",
  ).map((row) => ({ ...row }));
  assert.deepEqual(rows, [{ action_id: "demo.echo", outcome: "allowed" }]);
});
