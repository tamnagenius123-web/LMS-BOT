import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import type { AuditRecord } from "../packages/contracts/src/gateway.js";
import { domainD1Audit, domainD1Progress, type DomainD1 } from "../packages/vault/src/domain-d1.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { r2ObjectStore } from "../packages/vault/src/r2-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { studyService } from "../workers/study/src/index.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

async function fixture(t: { after(fn: () => void): void }) {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  const schema = await readFile(new URL("../packages/vault/migrations/domain-d1/0001_domain_storage.sql", import.meta.url), "utf8");
  for (const statement of schema.split(";").filter(part => part.trim())) sql.run(statement);
  const db: DomainD1 = { prepare: query => ({ bind: (...values) => ({
    async run() {
      sql.run(query, ...values);
      return { success: true, meta: { changes: Number(sql.rows("SELECT changes() AS n")[0]!.n) } };
    },
    async all<T>() { return { success: true, results: sql.rows(query, ...values) as T[] }; },
  }) }) };
  return db;
}

test("D1 admits one concurrent attempt, replays only the first completion and scopes request IDs by tenant", async t => {
  const db = await fixture(t);
  const audit = domainD1Audit(db);
  const record: AuditRecord = { tenantId: "a", userId: "student", requestId: "read", requestHash: "hash",
    actionId: "read", pluginId: "test", outcome: "allowed", reason: "allowed", recordedAt: "start" };
  const attempts = await Promise.all([audit.record(record), domainD1Audit(db).record(record)]);
  assert.deepEqual(attempts, [null, { record, completion: null }]);
  const completion = { execution: "succeeded" as const, resultJson: "{}", completedAt: "done" };
  await audit.complete("a", "read", completion);
  await audit.complete("a", "read", { ...completion, execution: "failed" });
  assert.deepEqual(await domainD1Audit(db).record({ ...record, userId: "other" }), { record, completion });
  assert.equal(await audit.record({ ...record, tenantId: "b" }), null);
});

test("D1 study progress survives reopening, preserving first marks within each owner and publication revision", async t => {
  const db = await fixture(t);
  const progress = domainD1Progress(db);
  const publication = { tenantId: "a", artifactId: "page", revisionId: "one" };
  await progress.mark("a", "student", publication, "second", "t1");
  await progress.mark("a", "student", publication, "first", "t2");
  await progress.mark("a", "student", publication, "second", "t3");
  const reopened = domainD1Progress(db);
  assert.deepEqual((await reopened.marks("a", "student", publication)).map(mark => ({ ...mark })),
    [{ unitId: "first", markedAt: "t2" }, { unitId: "second", markedAt: "t1" }]);
  assert.deepEqual(await reopened.marks("b", "student", { ...publication, tenantId: "b" }), []);
  assert.deepEqual(await reopened.marks("a", "other", publication), []);
  assert.deepEqual(await reopened.marks("a", "student", { ...publication, revisionId: "two" }), []);
});

test("study service reads back a marked unit using the raw VAULT and DOMAIN_DB bindings", async t => {
  const env = { VAULT: fakeR2Bucket(), DOMAIN_DB: await fixture(t) };
  const vault = new VaultStore(r2ObjectStore(env.VAULT));
  const publication = await vault.putArtifact({ schemaVersion: "1", kind: "StudyPagePublication", tenantId: "a",
    artifactId: "publication", revisionId: "one", state: "complete", observedAt: "t0", contentHash: "fixture",
    inputRefs: [], evidenceRefs: [], provenance: { state: "user-confirmed", userId: "student", confirmedAt: "t0" },
    producer: { pluginId: "fixture", version: "1", runId: "fixture", release: "test" },
    data: { units: [{ unitId: "intro" }] } });
  await vault.commitHead(publication, null);
  const call = async (userId: string, requestId: string, actionId: string, extra = {}) => {
    const response = await studyService.fetch(new Request("https://study.invalid/actions", { method: "POST",
      body: JSON.stringify({ requestId, tenantId: "a", userId, actionId,
        input: { tenantId: "a", userId, publication, ...extra } }) }), env);
    assert.equal(response.status, 200);
    return (await response.json()).value;
  };
  const mark = () => call("student", "mark", "study-page-progress.mark", { runId: "mark", unitId: "intro" });
  const first = await mark();
  assert.equal(first.status, "marked");
  assert.deepEqual(await mark(), first);
  const read = await call("student", "read", "study-page-progress.read");
  assert.deepEqual(read.progress, first.progress);
  const other = await call("other", "other-read", "study-page-progress.read");
  assert.equal(other.progress.units[0].read, false);
});
