import assert from "node:assert/strict";
import test from "node:test";
import type { AuditRecord } from "../packages/contracts/src/gateway.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { ObjectAudit } from "../packages/vault/src/object-audit.js";

const record: AuditRecord = { tenantId: "synthetic-tenant", userId: "synthetic-student", requestId: "round-request",
  actionId: "lms-watch.fanout", pluginId: "lms-watch", requestHash: "synthetic-hash", outcome: "allowed",
  reason: "allowed", recordedAt: "2026-11-30T00:00:00Z" };
const completion = { execution: "succeeded" as const, resultJson: '{"ok":true}', completedAt: "2026-11-30T00:01:00Z" };

test("object audit admits exactly once across competing instances and reconstructs the first completion", async () => {
  const objects = new MemoryObjectStore();
  const claims = await Promise.all(Array.from({ length: 12 }, () => new ObjectAudit(objects).record(record)));
  assert.equal(claims.filter(row => row === null).length, 1);
  assert.ok(claims.filter(Boolean).every(row => row!.completion === null));
  await new ObjectAudit(objects).complete(record.tenantId, record.requestId, completion);
  await new ObjectAudit(objects).complete(record.tenantId, record.requestId, { ...completion, resultJson: '{"ok":false}' });
  assert.deepEqual(await new ObjectAudit(objects).record(record), { record, completion });
  assert.equal(await new ObjectAudit(objects).record({ ...record, tenantId: "another-tenant" }), null);
});

test("an audit write failure does not admit execution and a conflicting owner cannot overwrite its claim", async () => {
  const objects = new MemoryObjectStore(), put = objects.putIfMatch.bind(objects);
  objects.putIfMatch = async () => { throw new Error("synthetic audit failure"); };
  await assert.rejects(new ObjectAudit(objects).record(record), /synthetic audit failure/);
  objects.putIfMatch = put;
  assert.equal(await new ObjectAudit(objects).record(record), null);
  assert.deepEqual(await new ObjectAudit(objects).record({ ...record, userId: "another-user" }), { record, completion: null });
  await assert.rejects(new ObjectAudit(objects).complete(record.tenantId, "not-admitted", completion), /admi|missing/);
});
