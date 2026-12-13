import assert from "node:assert/strict";
import test from "node:test";
import type { AuditEntry, AuditRecord } from "../packages/contracts/src/gateway.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { collectorService as collector } from "../workers/collector/src/index.js";
import digestHttp, { digestService as digest } from "../workers/digest/src/index.js";
import gateway from "../workers/gateway/src/index.js";
import mediaHttp, { mediaService as media } from "../workers/media/src/index.js";
import studyHttp, { studyService as study } from "../workers/study/src/index.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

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

for (const [name, worker, actionId] of [
  ["digest", digestHttp, "calendar-apply.read"],
  ["study", studyHttp, "study-page-publish.read"],
  ["media", mediaHttp, "media-stitch.stitch"],
] as const) {
  test(`${name} public fetch rejects action envelopes before accessing bindings`, async () => {
    const ports = new Proxy({}, { get() { throw new Error("public request accessed a trusted binding"); } });
    const response = await postActions(worker, { requestId: "public-request", tenantId: "tenant-a",
      userId: "student-a", actionId, input: {} }, ports);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { worker: name, status: "not_found" });
    const health = await worker.fetch(new Request(origin + "/health"), ports);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { worker: name, status: "ok" });
  });
}

test("study reads a committed publication from VAULT and records the read in trusted SQL", async t => {
  const db = nodeSqlitePort(); t.after(db.close);
  const env = { VAULT: fakeR2Bucket(), SQL: db.sql };
  const vault = new VaultStore(r2ObjectStore(env.VAULT));
  const owner = { tenantId: "fixture-tenant", userId: "fixture-student" };
  const detail = { courseKey: "synthetic-course", weekKey: "1", approver: owner.userId,
    draft: { tenantId: owner.tenantId, artifactId: "draft", revisionId: "r1" }, units: [{ unitId: "unit-1" }],
    rendering: { status: "verified", method: "render-to-structure", units: 1, blocks: 1, note: "fixture" },
    supersedesRevision: null };
  const publication = await vault.putArtifact({ schemaVersion: "1", tenantId: owner.tenantId,
    artifactId: "fixture-publication", revisionId: "r1", contentHash: "fixture", kind: "StudyPagePublication",
    observedAt: "2099-01-01T00:00:00Z", state: "complete", inputRefs: [detail.draft], evidenceRefs: [],
    provenance: { state: "user-confirmed", userId: owner.userId, confirmedAt: "2099-01-01T00:00:00Z" },
    producer: { pluginId: "fixture", version: "1", runId: "fixture", release: "test" }, data: detail });
  await vault.commitHead(publication, null);
  const envelope = { ...owner, requestId: "publication-read", actionId: "study-page-publish.read",
    input: { ...owner, publication } };
  const read = await postActions(study, envelope, env);
  assert.equal(read.status, 200);
  assert.deepEqual(await read.json(), { ok: true, value: { status: "found", publication, detail } });
  assert.equal(db.sql.rows("SELECT execution FROM action_audit WHERE tenant_id=? AND request_id=?",
    owner.tenantId, envelope.requestId)[0]?.execution, "succeeded");
  const build = await postActions(study, { ...envelope, actionId: "study-page-builder.build" }, env);
  assert.equal(build.status, 404);
  assert.equal((await build.json()).code, "unknown_action");
});

test("media dispatch reads VAULT and replays its durable audit without a speech provider", async () => {
  const env = { VAULT: fakeR2Bucket() }, vault = new VaultStore(r2ObjectStore(env.VAULT));
  const owner = { tenantId: "media-tenant", userId: "fixture-student" };
  const bundle = await vault.putArtifact({ schemaVersion: "1", tenantId: owner.tenantId, artifactId: "bundle",
    revisionId: "r1", kind: "MediaBundle", state: "failed", observedAt: "2099-01-01T00:00:00Z", contentHash: "fixture",
    provenance: { state: "derived", method: "fixture" }, inputRefs: [], evidenceRefs: [],
    producer: { pluginId: "fixture", version: "1", runId: "fixture", release: "test" },
    data: { itemId: "synthetic", courseKey: "synthetic-course", contentId: "fixture", original: null,
      audio: null, failure: "synthetic missing track" } });
  await vault.commitHead(bundle, null);
  const envelope = { ...owner, actionId: "media-stitch.stitch", requestId: "stitch-1",
    input: { ...owner, bundle, runId: "run" } };
  const first = await postActions(media, envelope, env);
  assert.equal(first.status, 200);
  const result = await first.json();
  assert.equal(result.value.status, "refused");
  assert.match(result.value.reason, /synthetic missing track/);
  await vault.deleteHead(owner.tenantId, bundle.artifactId);
  const replay = await postActions(media, envelope, env);
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), result);
  const fresh = await postActions(media, { ...envelope, requestId: "stitch-2" }, env);
  assert.equal((await fresh.json()).code, "execution_failed");
  const speech = await postActions(media, { ...envelope, actionId: "media-transcribe.transcribe" }, env);
  assert.equal(speech.status, 404);
  assert.equal((await speech.json()).code, "unknown_action");
});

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
