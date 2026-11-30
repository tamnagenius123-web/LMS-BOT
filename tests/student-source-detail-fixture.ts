import assert from "node:assert/strict";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { CollectionSnapshot, CollectionStore, RawItem, SourceSyncState } from "../packages/contracts/src/collection.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { collectorService as collector } from "../workers/collector/src/index.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import type { FanoutOutput } from "../workers/collector/src/fanout.js";
import gateway, { type GatewayEnv } from "../workers/gateway/src/index.js";
import { readAppSession } from "../workers/gateway/src/browser-auth.js";
import { authorityBrowserEnv } from "../workers/gateway/src/durable/authority-env.js";
import { knowledgeShard, UserKnowledgeMemory } from "../workers/gateway/src/durable/user-knowledge.js";
import { authorityFixture } from "./gateway-authority-fixture.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

export const DETAIL_ORIGIN = "https://source-detail.invalid";
export const DETAIL_BODY = "<img src=x onerror=window.sourceExecuted=true>\n" + "긴원문단어".repeat(45) + "\n" + "수업 원문입니다. ".repeat(55)
  + "\n기말고사 안내: 2026년 12월 3일 오후 2시. 다음 시간에 범위를 안내합니다.\n원문 마지막 문장입니다.";
export const DETAIL_TITLE = "<b>합성 공지</b> 제목만의 2099년 1월 1일";

/** Real auth/storage/collector/notebook/search code; only upstream collection and its state port are synthetic.
 * This deliberately does not pretend /student/collect can currently derive its missing round/course input. */
export async function sourceDetailFixture(courseKey = "synthetic-course", kind: "notice" | "assignment" = "notice") {
  const authorities = authorityFixture(), db = nodeSqlitePort(), bucket = fakeR2Bucket();
  const objects = r2ObjectStore(bucket), vault = new VaultStore(objects), audit = new SqliteAudit(db.sql);
  const env: GatewayEnv = { ...authorities.env, VAULT: bucket, AUDIT: audit,
    USER_KNOWLEDGE: { idFromName: name => name, get(shard) {
      return new UserKnowledgeMemory(db.sql, objects, async tenant => await knowledgeShard(tenant) === shard.toString());
    } } };
  const connect = async (verified = true, loginId = "synthetic-reader") => {
    const response = await gateway.fetch(new Request(DETAIL_ORIGIN + "/api/student/connect", { method: "POST",
      headers: { origin: DETAIL_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ loginId, password: "synthetic-only-password" }) }),
    { ...env, ...(verified && { LMS_VERIFY: { async verify() { return { status: "verified" as const }; } } }) });
    assert.equal(response.status, 200);
    // An unverified connect issues no session since #753, so it has no
    // cookie to return; callers assert that absence explicitly.
    const setCookie = response.headers.get("set-cookie");
    return setCookie ? setCookie.split(";")[0]! : null;
  };
  const cookie = await connect(); assert.ok(cookie);
  const token = cookie.slice(cookie.indexOf("=") + 1);
  const sessions = authorityBrowserEnv(env).APP_SESSIONS!;
  const owner = await readAppSession(token, sessions); assert.ok(owner);
  assert.match(owner.tenantId, /^app:[a-f0-9]{32}$/);
  assert.deepEqual(owner.enabledCapabilities, ["read-source"]);
  const current = async () => !!(await readAppSession(token, sessions))?.studentMemoryVerified;
  const target = { tenantId: owner.tenantId, courseKey, sourceId: "canvas/course", service: "canvas" as const };
  let state: SourceSyncState = { tenantId: owner.tenantId, sourceId: target.sourceId, cursor: null, seenIds: [],
    dailyBudget: { day: "2026-11-30", requestLimit: 50, requestsUsed: 0 } };
  const store: CollectionStore = {
    async load() { return structuredClone(state); },
    async consumeRequest() { state.dailyBudget = { ...state.dailyBudget, requestsUsed: state.dailyBudget.requestsUsed + 1 }; return state.dailyBudget; },
    async commitRaw(_target, artifact) {
      const previous = await vault.headRevision(owner.tenantId, artifact.artifactId);
      await vault.putArtifact(artifact);
      assert.equal((await vault.commitHead(artifact, previous)).status, "committed");
      state = { ...state, seenIds: [...state.seenIds, { itemId: artifact.data.itemId, revisionId: artifact.revisionId }] };
      return true;
    },
    async checkpointCursor(_target, cursor) { state.cursor = cursor; },
    async saveSnapshot(snapshot) { await vault.putArtifact(snapshot); await vault.commitHead(snapshot, null); },
    async loadSnapshot(tenantId, roundId) { return await vault.readHead(tenantId, "collection/" + roundId) as Artifact<CollectionSnapshot> | null; },
  };
  let round = 0, bodyReads = 0;
  async function collect(body = DETAIL_BODY): Promise<ArtifactRef> {
    const raw: RawItem = { ...target, itemId: "notice(1)", kind, title: DETAIL_TITLE, body,
      modifiedAt: "2026-11-30T01:00:00Z", bodyFetched: true, attachments: [],
      sourceLocator: "https://lms.fixture.invalid/notices/1" };
    const roundId = "round-" + ++round;
    const result = await collector.fetch(new Request("https://collector.invalid/actions", { method: "POST",
      body: JSON.stringify({ tenantId: owner!.tenantId, userId: owner!.userId, actionId: "lms-watch.fanout",
        pluginId: "lms-watch", requestId: roundId, input: { tenantId: owner!.tenantId, userId: owner!.userId,
          roundId, day: "2026-11-30", targetCourses: [target], ...(round > 1 && { diffBaselineRoundId: "round-" + (round - 1) }) } }) }),
    { OBJECTS: objects, COLLECTION_STORE: store, AUDIT: audit, STUDENT_COLLECTION_SOURCE: {
      async open(principal) { assert.equal(principal.tenantId, owner!.tenantId); assert.equal(principal.userId, owner!.userId);
        return { owner: principal, current, source: { async list() { return { items: [raw], nextCursor: null }; },
          async body() { bodyReads++; return raw; } } }; },
    } });
    assert.equal(result.status, 200);
    const response = await result.json() as { ok: boolean; value: FanoutOutput };
    assert.equal(response.ok, true); assert.equal(response.value.snapshot.data.status, "collected");
    const [ref] = response.value.snapshot.data.results[0]!.snapshot.artifactRefs; assert.ok(ref); return ref;
  }
  const source = await collect();
  const request = (path: string, body: object, session = cookie) => gateway.fetch(new Request(DETAIL_ORIGIN + path, {
    method: "POST", headers: { origin: DETAIL_ORIGIN, cookie: session, "content-type": "application/json" },
    body: JSON.stringify({ requestId: crypto.randomUUID(), ...body }) }), env);
  return { env, authorities, db, vault, objects, audit, owner, cookie, connect, request, collect, source,
    bodyReads: () => bodyReads, close() { db.close(); authorities.close(); } };
}
