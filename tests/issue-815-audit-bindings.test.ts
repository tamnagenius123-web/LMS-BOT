import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type { NoticeDateDigestData } from "../packages/contracts/src/digest.js";
import type { Timetable } from "../packages/contracts/src/timetable.js";
import { hashValue } from "../packages/core/src/collection.js";
import type { DomainD1 } from "../packages/vault/src/domain-d1.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { r2ObjectStore } from "../packages/vault/src/r2-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { digestService } from "../workers/digest/src/index.js";
import { mediaService } from "../workers/media/src/index.js";
import { studyService } from "../workers/study/src/index.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

// Issue #815 completion conditions, through the service entrypoints with
// the exact bindings the deployment declares: VAULT (R2) plus the D1
// audit store as DOMAIN_DB (migration packages/vault/migrations/
// domain-d1/0001_domain_storage.sql). No paid calls: the envelopes below
// carry no funding authority, so MODEL/SPEECH stay unbound by design.

const ORIGIN = "https://worker.example";
const NOW = "2026-11-29T00:00:00Z";
const COURSE = "2099-1/SYN-101/01";
const DEADLINE_BODY = "과제 제출 마감은 12월 7일(월) 오후 11시 59분까지입니다.";

async function d1Fixture(t: { after(fn: () => void): void }): Promise<{ db: DomainD1; sql: ReturnType<typeof nodeSqlitePort>["sql"]; close: () => void }> {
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
  return { db, sql, close };
}

type Service = { fetch(request: Request, env?: never): Promise<Response> };
const post = (service: Service, body: unknown, env?: unknown) =>
  service.fetch(new Request(ORIGIN + "/actions", {
    method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" },
  }), env as never);

const envelope = (requestId: string, actionId: string, input: unknown) =>
  ({ requestId, tenantId: "tenant-a", userId: "user-a", actionId, input });

async function publishNotice(vault: VaultStore, itemId: string, body: string): Promise<ArtifactRef> {
  const data: RawItem = { tenantId: "tenant-a", sourceId: "syn-source", courseKey: COURSE,
    itemId, modifiedAt: "2026-11-25T09:00:00+09:00", kind: "notice",
    body, title: "일정 안내", sourceLocator: `fixture://notice/${itemId}`,
    bodyFetched: true, attachments: [] };
  const contentHash = await hashValue(data);
  const ref: ArtifactRef = { tenantId: "tenant-a", artifactId: `raw/syn-source/${itemId}`, revisionId: contentHash };
  await vault.putArtifact({ schemaVersion: "1", ...ref, kind: "RawItem", courseKey: COURSE,
    observedAt: NOW, contentHash,
    provenance: { state: "original", sourceLocator: `fixture://notice/${itemId}` }, state: "complete",
    producer: { pluginId: "lms-watch", version: "0.1.0", runId: "fixture", release: "test" },
    inputRefs: [], evidenceRefs: [], data });
  const current = await vault.readHeadEntry("tenant-a", ref.artifactId);
  await vault.commitHead(ref, current?.artifact.revisionId ?? null);
  return ref;
}

async function publishTimetable(vault: VaultStore): Promise<ArtifactRef> {
  const data: Timetable = { term: "2099-1",
    courses: [{ courseKey: COURSE, courseCode: "SYN-101", title: "합성 강의", section: "01",
      meetings: [{ dayOfWeek: "mon", periodText: "3교시", room: "SYN-301" }] }],
    capture: { sourceLocator: "fixture://timetable", records: [] } };
  const contentHash = await hashValue(data);
  const ref: ArtifactRef = { tenantId: "tenant-a", artifactId: "timetable/user-a/2099-1", revisionId: contentHash };
  await vault.putArtifact({ schemaVersion: "1", ...ref, kind: "Timetable",
    observedAt: NOW, contentHash,
    provenance: { state: "original", sourceLocator: "fixture://timetable" }, state: "complete",
    producer: { pluginId: "timetable-sync", version: "0.1.0", runId: "fixture", release: "test" },
    inputRefs: [], evidenceRefs: [], data });
  await vault.commitHead(ref, null);
  return ref;
}

test("digest calendar-apply.read: 503 unbound, proper refusal (not 503) with VAULT+SQL and with VAULT+DOMAIN_DB", async t => {
  const unbound = await post(digestService as unknown as Service,
    envelope("r-unbound", "calendar-apply.read", {}), {});
  assert.equal(unbound.status, 503);
  assert.equal((await unbound.json()).code, "worker_unavailable");

  // VAULT + SQL (the SqliteAudit surface).
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  const sqlEnv = { VAULT: fakeR2Bucket(), SQL: sql };
  const refusedSql = await post(digestService as unknown as Service,
    envelope("r-sql", "calendar-apply.read", {}), sqlEnv);
  assert.notEqual(refusedSql.status, 503);
  assert.equal(refusedSql.status, 403);
  assert.equal(sql.rows("SELECT action_id FROM action_audit WHERE tenant_id=? AND request_id=?",
    "tenant-a", "r-sql").length, 1);

  // VAULT + DOMAIN_DB (the D1 surface the deployment binds).
  const d1 = await d1Fixture(t);
  const d1Env = { VAULT: fakeR2Bucket(), DOMAIN_DB: d1.db };
  const refusedD1 = await post(digestService as unknown as Service,
    envelope("r-d1", "calendar-apply.read", {}), d1Env);
  assert.notEqual(refusedD1.status, 503);
  assert.equal(refusedD1.status, 403);
  assert.equal(d1.sql.rows("SELECT request_id FROM domain_action_audit WHERE tenant=? AND request_id=?",
    "tenant-a", "r-d1").length, 1);
  // The D1 audit records the same request once; a replay answers from it.
  const replay = await post(digestService as unknown as Service,
    envelope("r-d1", "calendar-apply.read", {}), d1Env);
  assert.equal(replay.status, 403);
  assert.deepEqual(await replay.json(), await refusedD1.json());
});

test("digest calendar-apply.read reaches 200 for an applied event with VAULT+DOMAIN_DB", async t => {
  const d1 = await d1Fixture(t);
  const env = { VAULT: fakeR2Bucket(), DOMAIN_DB: d1.db };
  const serviceVault = new VaultStore(r2ObjectStore(env.VAULT));
  const timetable = await publishTimetable(serviceVault);
  const notice = await publishNotice(serviceVault, "item-1", DEADLINE_BODY);
  const call = async (requestId: string, actionId: string, input: unknown) => {
    const response = await post(digestService as unknown as Service, envelope(requestId, actionId, input), env);
    assert.equal(response.status, 200, `${actionId} -> ${response.status}: ${JSON.stringify(await response.clone().json())}`);
    return await response.json();
  };
  const extracted = await call("extract-1", "notice-digest.extract",
    { tenantId: "tenant-a", userId: "user-a", runId: "run-1", source: notice });
  assert.equal(extracted.value.status, "extracted");
  const digest = extracted.value.digest as ArtifactRef;
  const applied = await call("apply-1", "calendar-apply.apply",
    { tenantId: "tenant-a", userId: "user-a", runId: "run-1", digest, timetable });
  assert.equal(applied.value.status, "applied");
  assert.equal(applied.value.changes.length, 1);
  assert.equal(applied.value.changes[0].change, "created");
  const eventRef = applied.value.changes[0].event as ArtifactRef;
  const read = await call("read-1", "calendar-apply.read",
    { tenantId: "tenant-a", userId: "user-a", event: eventRef });
  assert.equal(read.value.status, "found");
  assert.equal(read.value.detail.status, "confirmed");
  assert.equal(read.value.detail.candidate.date, "2026-12-07");
  assert.equal(read.value.detail.candidate.time, "23:59");
  // The read was audited into the D1 table, not the vault.
  const completion = JSON.parse(String(d1.sql.rows("SELECT completion FROM domain_action_audit WHERE tenant=? AND request_id=?",
    "tenant-a", "read-1")[0]?.completion));
  assert.equal(completion.execution, "succeeded");
});

test("study study-page-publish.read reaches 200 with VAULT+DOMAIN_DB", async t => {
  const d1 = await d1Fixture(t);
  const env = { VAULT: fakeR2Bucket(), DOMAIN_DB: d1.db };
  const vault = new VaultStore(r2ObjectStore(env.VAULT));
  const owner = { tenantId: "tenant-a", userId: "user-a" };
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
  const read = await post(studyService as unknown as Service,
    envelope("pub-read", "study-page-publish.read", { ...owner, publication }), env);
  assert.equal(read.status, 200);
  assert.deepEqual((await read.json()).value, { status: "found", publication, detail });
  // Progress marks land in the D1 page_progress table via DOMAIN_DB.
  const mark = await post(studyService as unknown as Service,
    envelope("pub-mark", "study-page-progress.mark",
      { ...owner, publication, runId: "mark", unitId: "unit-1" }), env);
  assert.equal(mark.status, 200);
  assert.equal(d1.sql.rows("SELECT unit_id FROM page_progress WHERE tenant=? AND user_id=?",
    "tenant-a", "user-a").length, 1);
});

test("without MODEL/SPEECH the paid actions stay unregistered (unknown_action 404)", async t => {
  const d1 = await d1Fixture(t);
  const env = { VAULT: fakeR2Bucket(), DOMAIN_DB: d1.db };
  for (const [service, actionId] of [
    [digestService, "notice-digest.classify"],
    [studyService, "study-page-builder.build"],
    [mediaService, "media-transcribe.transcribe"],
  ] as const) {
    const response = await post(service as unknown as Service,
      envelope(`no-model-${actionId}`, actionId, { tenantId: "tenant-a", userId: "user-a" }), env);
    assert.equal(response.status, 404, `${actionId} -> ${response.status}`);
    assert.equal((await response.json()).code, "unknown_action");
  }
});
