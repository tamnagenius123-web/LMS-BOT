import assert from "node:assert/strict";
import test from "node:test";
import type { Artifact } from "../packages/contracts/src/artifacts.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";
import { StudyPublicationStore } from "../workers/study/src/publish.js";
import gateway from "../workers/gateway/src/index.js";

test("a verified private student lists and confirms only their current draft revision", async t => {
  const db = nodeSqlitePort(); t.after(db.close);
  const bucket = fakeR2Bucket(), vault = new VaultStore(r2ObjectStore(bucket));
  const tenantId = "app:" + "1".repeat(32), userId = "fixture-owner", now = "2026-01-01T00:00:00Z";
  let sessionTenant = tenantId, verified = true;
  const env = { VAULT: bucket, AUDIT: new SqliteAudit(db.sql), APP_SESSIONS: { readSession: async () =>
    ({ tenantId: sessionTenant, userId, studentMemoryVerified: verified ? true as const : undefined,
      enabledCapabilities: ["read-source" as const], revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" }) } };
  const send = (body: object) => gateway.fetch(new Request("https://fixture.invalid/api/student/study-drafts", {
    method: "POST", headers: { origin: "https://fixture.invalid", cookie: "__Host-lms-session=" + "x".repeat(32) },
    body: JSON.stringify({ requestId: crypto.randomUUID(), ...body }),
  }), env);
  const seed = async (tenant: string, week: string, revisionId: string, state: "draft" | "failed" = "draft",
    kind: Artifact<unknown>["kind"] = "StudyPageDraft") => {
    const courseKey = "fixture-course", artifactId = "study-page/" + courseKey + "/" + week;
    const ref = { tenantId: tenant, artifactId, revisionId };
    const data = { courseKey, weekKey: week, title: "Learning " + week, overview: "Fixture overview",
      units: [{ unitId: "u", header: "First unit", cue: "", body: [], summary: "Summary", readCheck: { prompt: "Ready?" },
        selfTest: [], checkpoints: [], markers: [], sourceRefs: [] }],
      sourceMap: [], integrity: { violations: state === "failed" ? ["missing source"] : [] } };
    await vault.putArtifact({ schemaVersion: "1", ...ref, kind, state, courseKey, weekKey: week, observedAt: now,
      contentHash: revisionId, inputRefs: [], evidenceRefs: [], provenance: { state: "derived", method: "fixture" },
      producer: { pluginId: "study-page-builder", version: "1", runId: "build-" + week + "-" + revisionId, release: "fixture" }, data });
    await vault.commitHead(ref, await vault.headRevision(tenant, artifactId));
    return { artifactId, revisionId };
  };
  const old = await seed(tenantId, "w1", "r1"), current = await seed(tenantId, "w1", "r2");
  const failed = await seed(tenantId, "w2", "r1", "failed");
  await seed(tenantId, "other-kind", "r1", "draft", "RawItem");
  await seed("app:" + "2".repeat(32), "peer-only", "p1");
  sessionTenant = "ssu"; assert.equal((await send({ action: "list" })).status, 403);
  sessionTenant = tenantId; verified = false; assert.equal((await send({ action: "list" })).status, 403);
  verified = true;
  const read = await send({ action: "list" }); assert.equal(read.status, 200);
  const first = await read.json();
  assert.equal(typeof first.cursor, "string");
  const second = await (await send({ action: "list", cursor: first.cursor })).json();
  assert.equal(second.cursor, null);
  const drafts = [...first.drafts, ...second.drafts];
  assert.deepEqual(drafts.map((row: { draft: unknown }) => row.draft), [current, failed]);
  assert.equal(drafts[0].publication, null);
  // TF02: each draft names the build run that produced it, so the student can rate that result.
  assert.deepEqual(drafts.map((row: { runId: unknown }) => row.runId), ["build-w1-r2", "build-w2-r1"]);
  assert.equal((await send({ action: "confirm", draft: { ...current, revisionId: "missing" } })).status, 409);
  assert.equal((await send({ action: "confirm", draft: { artifactId: "study-page/absent/w", revisionId: "r" } })).status, 404);
  assert.equal((await send({ action: "confirm", draft: old })).status, 409);
  assert.equal((await send({ action: "confirm", draft: failed })).status, 422);
  assert.equal((await send({ action: "confirm", draft: current, approver: "other" })).status, 400);
  const confirmed = await send({ action: "confirm", draft: current }); assert.equal(confirmed.status, 200);
  const { publication } = await confirmed.json();
  const reader = new StudyPublicationStore({ vault, now: () => now, release: "fixture" });
  const stored = await reader.read({ tenantId, userId, publication: { tenantId, ...publication } });
  assert.equal(stored.status, "found");
  assert.equal(stored.detail.approver, userId);
  assert.deepEqual(stored.detail.draft, { tenantId, ...current });
  assert.deepEqual((await (await send({ action: "list" })).json()).drafts[0].publication, publication);
  assert.deepEqual(await (await send({ action: "confirm", draft: current })).json(), { publication });
  assert.doesNotMatch(JSON.stringify(db.sql.rows("SELECT * FROM action_audit")), /Fixture overview|First unit|Learning w1/);
});
