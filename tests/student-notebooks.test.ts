import assert from "node:assert/strict";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { artifactRef, type Artifact } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

test("verified students list and select only their observed originals in independently versioned notebooks", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const bucket = fakeR2Bucket(), objects = r2ObjectStore(bucket), vault = new VaultStore(objects);
  const originals = new ObservedNotebookOriginals(objects, vault);
  const a = { tenantId: "ssu", userId: "first" }, b = { ...a, userId: "second" };
  let actor = a, verified = true;
  const audit = new SqliteAudit(sql);
  const env = { VAULT: bucket, AUDIT: audit, APP_SESSIONS: { async readSession() { return { ...actor,
    ...(verified ? { studentMemoryVerified: true } : {}), enabledCapabilities: ["read-source"], revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" }; } } };
  async function seed(id: string, authorized: boolean) {
    const source: Artifact<RawItem> = { tenantId: a.tenantId, artifactId: "raw/course/" + id, revisionId: "rev-" + id,
      schemaVersion: "1", kind: "RawItem", state: "complete", courseKey: "course", observedAt: "2026-01-01T00:00:00Z",
      contentHash: "fixture-" + id, provenance: { state: "original", sourceLocator: "fixture://" + id },
      producer: { pluginId: "lms-watch", version: "1", release: "fixture", runId: "run" }, inputRefs: [], evidenceRefs: [],
      data: { tenantId: a.tenantId, courseKey: "course", sourceId: "course", itemId: id, modifiedAt: "fixture", kind: "material",
        title: "Title " + id, sourceLocator: "fixture://" + id, body: "private material " + id, bodyFetched: true, attachments: [] } };
    await vault.putArtifact(source); await vault.commitHead(source, null);
    if (authorized) await originals.observe(a, source, async () => true);
    return { artifactId: source.artifactId, revisionId: source.revisionId };
  }
  const one = await seed("one", true), beyond = await seed("unseen", false);
  const send = async (intent: object) => {
    const response = await gateway.fetch(new Request("https://fixture.invalid/api/student/notebooks", { method: "POST",
      headers: { origin: "https://fixture.invalid", cookie: "__Host-lms-session=" + "q".repeat(43) },
      body: JSON.stringify({ requestId: crypto.randomUUID(), ...intent }) }), env);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return { status: response.status, data: await response.json() };
  };
  const select = (sources: typeof one[], expectedRevisionId: string | null) => send({ action: "select", notebookId: "common", sources, expectedRevisionId });
  assert.equal((await send({ action: "list-sources", userId: "second" })).status, 400);
  assert.equal((await send({ action: "select", notebookId: "common", sources: [one] })).status, 400);
  assert.deepEqual((await send({ action: "list-sources" })).data.sources, [{ ...one, title: "Title one" }]);
  assert.equal((await select([beyond], null)).status, 404);
  assert.equal((await send({ action: "read", notebookId: "common" })).status, 404);
  const kept = await select([one], null); assert.equal(kept.status, 200);
  const revision = kept.data.sourceSet.revisionId;
  assert.deepEqual(kept.data.sourceSet.sources, [artifactRef({ ...one, tenantId: "ssu" })]);
  assert.deepEqual((await send({ action: "list-notebooks" })).data.notebooks, ["common"]);
  assert.equal((await select([], "obsolete")).status, 409);
  actor = b;
  assert.deepEqual((await send({ action: "list-sources" })).data.sources, []);
  assert.deepEqual((await send({ action: "list-notebooks" })).data.notebooks, []);
  assert.equal((await send({ action: "read", notebookId: "common" })).status, 404);
  assert.equal((await select([one], null)).status, 404);
  assert.equal((await select([], null)).status, 200);
  actor = a;
  assert.equal((await send({ action: "read", notebookId: "common" })).data.sourceSet.revisionId, revision);
  const two = await seed("two", true), three = await seed("three", true);
  const page = await send({ action: "list-sources" });
  assert.equal(page.data.sources.length, 2); assert.ok(page.data.cursor);
  const next = await send({ action: "list-sources", cursor: page.data.cursor });
  assert.deepEqual([...page.data.sources, ...next.data.sources].map(ref => ref.artifactId).sort(), [one, two, three].map(ref => ref.artifactId).sort());
  assert.equal(next.data.cursor, null);
  const racing = await Promise.all([select([two], revision), select([three], revision)]);
  assert.deepEqual(racing.map(r => r.status).sort(), [200, 409]);
  const winner = racing.find(r => r.status === 200)!;
  assert.deepEqual((await send({ action: "read", notebookId: "common" })).data.sourceSet, winner.data.sourceSet);
  const admitted = bucket.put.bind(bucket);
  let expiryArmed = true;
  bucket.put = async (...args) => { const stored = await admitted(...args);
    if (expiryArmed && args[0].includes("notebook-owners/") && args[0].includes("revisions/")) { verified = false; expiryArmed = false; }
    return stored; };
  assert.equal((await select([], winner.data.sourceSet.revisionId)).status, 403);
  verified = true;
  assert.deepEqual((await send({ action: "read", notebookId: "common" })).data.sourceSet, winner.data.sourceSet);
  const complete = audit.complete.bind(audit);
  audit.complete = async (...args) => { await complete(...args); verified = false; };
  assert.equal((await send({ action: "list-sources" })).status, 403);
  assert.ok(!JSON.stringify(sql.rows("SELECT * FROM action_audit")).includes(one.artifactId));
});
