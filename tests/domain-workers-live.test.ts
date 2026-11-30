import assert from "node:assert/strict";
import test from "node:test";
import type { AuditEntry, AuditRecord } from "../packages/contracts/src/gateway.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { collectorService as collector } from "../workers/collector/src/index.js";
import digest from "../workers/digest/src/index.js";
import gateway from "../workers/gateway/src/index.js";
import media from "../workers/media/src/index.js";
import study from "../workers/study/src/index.js";

// DP02 wiring evidence: every domain worker serves health, fails closed
// with 503 while its composition ports are unbound, and — with ports
// bound — resolves its real registrations, dispatches them through the
// action gateway (a shape-invalid input is denied by the gateway, which
// proves dispatch happened) and writes the audit row. Domain-valid
// executions are covered by each action's own unit tests.
const origin = "https://worker.example";

interface WorkerCase {
  name: string;
  worker: { fetch: (request: Request, env?: never) => Promise<Response> };
  actionId: string;
}
const cases: WorkerCase[] = [
  { name: "collector", worker: collector as WorkerCase["worker"], actionId: "timetable-sync.read" },
  { name: "digest", worker: digest as WorkerCase["worker"], actionId: "notice-digest.extract" },
  { name: "media", worker: media as WorkerCase["worker"], actionId: "media-stitch.stitch" },
  { name: "study", worker: study as WorkerCase["worker"], actionId: "study-page-publish.read" },
];

const postActions = (worker: WorkerCase["worker"], body: unknown, env?: unknown) =>
  worker.fetch(
    new Request(origin + "/actions", {
      method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" },
    }),
    env as never,
  );

for (const { name, worker, actionId } of cases) {
  test(`${name} entrypoint: health, 503 unbound, dispatch + audit when bound`, async () => {
    const health = await worker.fetch(new Request(origin + "/health"));
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { worker: name, status: "ok" });

    const envelope = {
      requestId: `request-${name}`, tenantId: "tenant-a", userId: "student-a", actionId, input: {},
    };
    const unbound = await postActions(worker, envelope, {});
    assert.equal(unbound.status, 503);
    assert.equal((await unbound.json()).code, "worker_unavailable");

    const { sql } = nodeSqlitePort();
    const env = { OBJECTS: new MemoryObjectStore(), SQL: sql };
    const dispatched = await postActions(worker, envelope, env);
    assert.equal(dispatched.status, 403);
    const result = await dispatched.json();
    assert.equal(result.ok, false);
    assert.equal(result.code, "permission_denied");
    const rows = sql.rows(
      "SELECT action_id FROM action_audit WHERE tenant_id = ? AND request_id = ?",
      "tenant-a",
      `request-${name}`,
    ).map((row) => ({ ...row }));
    assert.deepEqual(rows, [{ action_id: actionId }]);

    const unknown = await postActions(worker, { ...envelope, actionId: "nope.missing" }, env);
    assert.equal(unknown.status, 404);
    assert.equal((await unknown.json()).code, "unknown_action");
  });
}

test("gateway /actions resolves the envelope actionId from its registry", async () => {
  const records: AuditRecord[] = [];
  const audit = {
    async record(record: AuditRecord): Promise<AuditEntry | null> {
      records.push(record);
      return null;
    },
    async complete(): Promise<void> {},
  };
  const env = { AUDIT: audit };
  const base = { requestId: "request-gw", tenantId: "tenant-a", userId: "student-a", input: { tenantId: "tenant-a" } };
  const legacy = await postActions(gateway as WorkerCase["worker"], base, env);
  assert.equal(legacy.status, 200);
  const named = await postActions(
    gateway as WorkerCase["worker"],
    { ...base, requestId: "request-gw-2", actionId: "gateway.ping" },
    env,
  );
  assert.equal(named.status, 200);
  const unknown = await postActions(
    gateway as WorkerCase["worker"],
    { ...base, requestId: "request-gw-3", actionId: "gateway.bogus" },
    env,
  );
  assert.equal(unknown.status, 404);
  assert.equal((await unknown.json()).code, "unknown_action");
  assert.deepEqual(records.map((r) => r.actionId), ["gateway.ping", "gateway.ping"]);
});
