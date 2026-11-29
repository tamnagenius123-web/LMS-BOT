import test from "node:test";
import assert from "node:assert/strict";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { ArtifactProjection } from "../packages/vault/src/sqlite-projection.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import type { Artifact } from "../packages/contracts/src/artifacts.js";
import type { SqlPort } from "../packages/vault/src/sql.js";
import { gatedStore } from "./gated-store.js";

// Synthetic fixtures only — no real tenant, course, or account identifiers.
const NOW = "2026-11-29T00:00:00Z";

function artifact(tenantId: string, artifactId: string, revisionId: string, courseKey: string): Artifact<unknown> {
  return {
    tenantId, artifactId, revisionId, schemaVersion: "1", kind: "note",
    courseKey, weekKey: "week-1", observedAt: NOW,
    contentHash: `hash-${revisionId}`,
    provenance: { state: "original", sourceLocator: "synthetic://source" },
    state: "complete",
    producer: { pluginId: "test-plugin", version: "1.0.0", runId: "run-1", release: "r1" },
    inputRefs: [], evidenceRefs: [], data: `body-${revisionId}`,
  };
}

async function committed(store: VaultStore, a: Artifact<unknown>, expected: string | null): Promise<void> {
  await store.putArtifact(a);
  const r = await store.commitHead(
    { tenantId: a.tenantId, artifactId: a.artifactId, revisionId: a.revisionId }, expected);
  assert.equal(r.status, "committed");
}

function snapshot(projection: ArtifactProjection, sql: SqlPort): unknown {
  return sql.rows(
    "SELECT tenant_id, artifact_id, revision_id, kind, course_key, week_key, state, content_hash, observed_at"
    + " FROM artifact_index ORDER BY tenant_id, artifact_id");
}

test("projection readback returns the committed head revision, tenant-scoped", async () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const store = new VaultStore(new MemoryObjectStore());
    const projection = new ArtifactProjection(sql);
    const a = artifact("tenant-a", "art-1", "rev-1", "course-1");
    await committed(store, a, null);
    await projection.projectHead(store, "tenant-a", "art-1");

    const row = projection.readBack("tenant-a", "art-1");
    assert.equal(row?.revisionId, "rev-1");
    assert.equal(row?.kind, "note");
    assert.equal(row?.courseKey, "course-1");
    assert.equal(row?.contentHash, "hash-rev-1");
    // Tenant scoping: another tenant sees nothing of tenant-a's artifact.
    assert.equal(projection.readBack("tenant-b", "art-1"), null);
    assert.deepEqual(projection.listByCourse("tenant-b", "course-1"), []);
    assert.equal(projection.listByCourse("tenant-a", "course-1").length, 1);
  } finally { close(); }
});

test("an uncommitted revision never enters the projection", async () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const store = new VaultStore(new MemoryObjectStore());
    const projection = new ArtifactProjection(sql);
    await committed(store, artifact("tenant-a", "art-1", "rev-1", "course-1"), null);
    await store.putArtifact(artifact("tenant-a", "art-1", "rev-2", "course-1")); // orphan
    await projection.projectHead(store, "tenant-a", "art-1");
    assert.equal(projection.readBack("tenant-a", "art-1")?.revisionId, "rev-1");
  } finally { close(); }
});

test("rebuild replays committed heads and reproduces identical rows", async () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const store = new VaultStore(new MemoryObjectStore());
    const projection = new ArtifactProjection(sql);
    await committed(store, artifact("tenant-a", "art-1", "rev-1", "course-1"), null);
    await committed(store, artifact("tenant-a", "art-1", "rev-2", "course-1"), "rev-1");
    await committed(store, artifact("tenant-a", "art-2", "rev-1", "course-2"), null);
    await committed(store, artifact("tenant-b", "art-1", "rev-1", "course-1"), null);
    await projection.rebuild(store, "tenant-a");
    await projection.rebuild(store, "tenant-b");
    const before = snapshot(projection, sql);
    assert.equal((before as unknown[]).length, 3);

    // Corrupt the projection; a rebuild from committed state must restore it exactly.
    sql.run("UPDATE artifact_index SET revision_id = 'bogus', content_hash = 'bogus'");
    await projection.rebuild(store, "tenant-a");
    await projection.rebuild(store, "tenant-b");
    assert.deepEqual(snapshot(projection, sql), before);
  } finally { close(); }
});

test("a slow projectHead that read an older head cannot overwrite a newer row", async () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const objects = new MemoryObjectStore();
    const store = new VaultStore(objects);
    const projection = new ArtifactProjection(sql);
    await committed(store, artifact("tenant-a", "art-1", "rev-0", "course-1"), null);

    // The slow projector has read head = rev-0 and stalls fetching the body.
    const gate = gatedStore(objects, (op, key) => op === "get" && key === "obj/tenant-a/art-1/rev-0");
    const slow = projection.projectHead(new VaultStore(gate.port), "tenant-a", "art-1");
    await gate.reached;
    await committed(store, artifact("tenant-a", "art-1", "rev-1", "course-1"), "rev-0");
    await projection.projectHead(store, "tenant-a", "art-1");
    gate.release();
    await slow;
    assert.equal(projection.readBack("tenant-a", "art-1")?.revisionId, "rev-1");
  } finally { close(); }
});

test("a slow rebuild keeps rows projected while it was reading", async () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const objects = new MemoryObjectStore();
    const store = new VaultStore(objects);
    const projection = new ArtifactProjection(sql);
    await committed(store, artifact("tenant-a", "art-1", "rev-0", "course-1"), null);

    const gate = gatedStore(objects, (op, key) => op === "get" && key === "obj/tenant-a/art-1/rev-0");
    const slow = projection.rebuild(new VaultStore(gate.port), "tenant-a");
    await gate.reached;
    await committed(store, artifact("tenant-a", "art-1", "rev-1", "course-1"), "rev-0");
    await committed(store, artifact("tenant-a", "art-2", "rev-1", "course-1"), null);
    await projection.projectHead(store, "tenant-a", "art-1");
    await projection.projectHead(store, "tenant-a", "art-2");
    gate.release();
    await slow;
    assert.equal(projection.readBack("tenant-a", "art-1")?.revisionId, "rev-1");
    assert.equal(projection.readBack("tenant-a", "art-2")?.revisionId, "rev-1");
  } finally { close(); }
});

test("rebuild repairs rows that claim more than the store has committed", async () => {
  const { sql, close } = nodeSqlitePort();
  try {
    const store = new VaultStore(new MemoryObjectStore());
    const projection = new ArtifactProjection(sql);
    await committed(store, artifact("tenant-a", "art-1", "rev-1", "course-1"), null);
    await projection.rebuild(store, "tenant-a");
    const before = snapshot(projection, sql);
    // A row ahead of the real head, and a row for an artifact with no head at all.
    sql.run("UPDATE artifact_index SET revision_id = 'bogus', head_sequence = 99");
    sql.run("INSERT INTO artifact_index SELECT tenant_id, 'art-ghost', revision_id, kind, course_key, week_key,"
      + " state, content_hash, observed_at, head_sequence FROM artifact_index");
    await projection.rebuild(store, "tenant-a");
    assert.deepEqual(snapshot(projection, sql), before);
    assert.equal(projection.readBack("tenant-a", "art-1")?.headSequence, 0);
  } finally { close(); }
});
