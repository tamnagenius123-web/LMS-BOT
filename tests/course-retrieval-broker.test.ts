import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import gateway from "../workers/gateway/src/index.js";
import type { CourseSearchView } from "../workers/gateway/src/retrieval-broker.js";
import { artifactRef, type Artifact } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type { RetrievalContext } from "../packages/contracts/src/retrieval.js";
import { noticePassages } from "../packages/core/src/retrieval/source-passages.js";
import { KOREAN_ANALYZER } from "../packages/core/src/retrieval/korean-terms.js";
import { CourseLexicalIndex } from "../packages/vault/src/retrieval/lexical-index.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";

async function fixture(t: TestContext, userId = "student") {
  const { sql, close } = nodeSqlitePort();
  t.after(close);
  const owner = { tenantId: "ssu", userId };
  const publication: Artifact<RawItem> = { tenantId: owner.tenantId, artifactId: "notice", revisionId: "r1",
    kind: "RawItem", schemaVersion: "1", courseKey: "cs", state: "complete", contentHash: "fixture-hash",
    observedAt: "2026-11-30", producer: { pluginId: "collector", version: "1", runId: "r", release: "1" },
    provenance: { state: "original", sourceLocator: "fixture" }, inputRefs: [], evidenceRefs: [],
    data: { tenantId: owner.tenantId, courseKey: "cs", kind: "notice", itemId: "notice", sourceId: "lms",
      title: "수업", body: "과제 마감은 금요일입니다.", bodyFetched: true, attachments: [], sourceLocator: "test", modifiedAt: "today" } };
  const passages = noticePassages(publication);
  const hit = passages[0]!.candidate;
  const lexical = new CourseLexicalIndex(sql, "generation");
  await lexical.replace(owner, publication, null, passages);
  const profile = { id: "p", revision: "r", compatibilityGroup: "g", dimensions: 1024, modelRevision: "m",
    adapterRevision: "a", tokenizerRevision: "t", pooling: "model", queryTemplate: "q", documentTemplate: "d",
    normalization: "unit", encoding: "float", truncationPolicy: "reject", priceSnapshot: "terms", payerRef: "private-payer" };
  const ctx: RetrievalContext = { ...owner, scope: { kind: "notebook", notebookId: "book" }, profile,
    now: "2026-11-30T00:00:00Z", snapshot: { tenantId: owner.tenantId, snapshotId: "snap", soulHash: "s",
      userProjectionHash: "u", memoryProjectionHash: "m", entryRevisions: [], overlay: null, createdAt: "2026-11-30T00:00:00Z",
      notebookSourceSet: { notebookId: "book", revisionId: "set" }, contextLimits: { maxEntries: 1, maxRelations: 1 } },
    sourceSet: { tenantId: owner.tenantId, notebookId: "book", revisionId: "set", sources: [artifactRef(publication)] },
    indexRevision: "generation", analyzerRevision: KOREAN_ANALYZER, chunkerRevision: lexical.chunkerRevision,
    deletionGeneration: 0, allowDerivedLearnerContext: false };
  const state = { verified: true, published: true, embed: 0, denseQuery: 0 };
  const view: CourseSearchView = { ctx, lexical, current: () => state.published
    ? { ...owner, visibility: "published", corpus: "course", source: publication, anchors: [hit.ref.anchor] } : null };
  const dense: NonNullable<CourseSearchView["dense"]> = { profile, indexRevision: ctx.indexRevision, indexedEvidence: hit,
    async embed(request, authority) {
      assert.ok(request.attemptId.length <= 256);
      assert.equal(request.items[0]?.role, "query");
      assert.equal(await authority!.current(), true);
      state.embed++;
      return { mode: "dense", profile, vectors: [Array.from({length: 1024}, (_, i) => Number(i === 0))],
        provider: "fixture", requestId: "provider-id", reservationId: "private-reservation" };
    },
    async search() { state.denseQuery++; return [hit]; } };
  const audit = new SqliteAudit(sql);
  const env = { AUDIT: audit, APP_SESSIONS: { async readSession() {
    return { ...owner, ...(state.verified && { studentMemoryVerified: true }), enabledCapabilities: ["read-source"],
      expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
  } }, COURSE_RETRIEVAL: { async open(principal: typeof owner, notebookId: string) {
    assert.deepEqual(principal, owner);
    return notebookId === "book" ? view : null;
  } } };
  let n = 0;
  const send = async (overrides: object = {}, origin = "https://fixture.invalid") => {
    const response = await gateway.fetch(new Request("https://fixture.invalid/api/student/course-search", {
      method: "POST", headers: { origin, cookie: "__Host-lms-session=" + "q".repeat(36) },
      body: JSON.stringify({ requestId: "search-" + ++n, query: "과제", notebookId: "book", limit: 3, ...overrides }),
    }), env);
    return { status: response.status, body: await response.json(), headers: response.headers };
  };
  return { state, view, dense, ctx, audit, sql, hit, send, env };
}

test("verified course search reads original Korean notice evidence from SQLite without purchasing an embedding", async t => {
  const f = await fixture(t);
  const { status, body, headers } = await f.send({ semantic: true });
  assert.equal(status, 200);
  assert.deepEqual(body, { mode: "lexical", evidence: [f.hit.ref] });
  assert.equal(headers.get("cache-control"), "private, no-store");
  f.view.dense = f.dense;
  assert.equal((await f.send()).body.mode, "lexical");
  f.view.dense = { ...f.dense, profile: { ...f.ctx.profile, tokenizerRevision: "other" } };
  assert.equal((await f.send({ semantic: true })).body.mode, "lexical");
  assert.equal(f.state.embed, 0);
  const audit = JSON.stringify(f.sql.rows("SELECT * FROM action_audit"));
  for (const privateValue of ["과제", "private-payer", "fixture-hash", "notice"]) assert.ok(!audit.includes(privateValue));
});

test("semantic search uses only the admitted space and falls back to actual lexical hits on provider refusal", async t => {
  const f = await fixture(t);
  f.view.dense = f.dense;
  assert.deepEqual((await f.send({ requestId: "q".repeat(256), semantic: true, query: "semantic-only" })).body,
    { mode: "dense", evidence: [f.hit.ref] });
  assert.deepEqual([f.state.embed, f.state.denseQuery], [1, 1]);
  f.view.dense = { ...f.dense, async embed() { return { mode: "lexical", reason: "budget" }; } };
  assert.deepEqual((await f.send({ semantic: true })).body, { mode: "lexical", evidence: [f.hit.ref] });
  assert.equal(f.state.denseQuery, 1);
});

test("the route rejects forged scope, partial sessions and notebook access changes during the audit", async t => {
  const f = await fixture(t);
  f.view.dense = f.dense;
  assert.equal((await f.send({ userId: "another" })).status, 400);
  assert.equal((await f.send({}, "https://foreign.invalid")).status, 403);
  assert.equal((await f.send({ notebookId: "another" })).status, 404);
  f.state.verified = false;
  assert.equal((await f.send({ semantic: true })).status, 401);
  f.state.verified = true;
  f.ctx.userId = "another";
  assert.equal((await f.send({ semantic: true })).status, 404);
  f.ctx.userId = "student";
  assert.equal(f.state.embed, 0);
  const complete = f.audit.complete.bind(f.audit);
  f.audit.complete = async (...args) => { await complete(...args); f.state.published = false; };
  const after = await f.send();
  assert.equal(after.status, 409);
  assert.ok(!JSON.stringify(after.body).includes("notice"));
});

test("membership in a notebook with only withdrawn evidence never sends the student's search terms", async t => {
  const f = await fixture(t);
  f.view.dense = f.dense;
  f.state.published = false;
  assert.deepEqual((await f.send({ semantic: true })).body, { mode: "lexical", evidence: [] });
  assert.equal(f.state.embed, 0);
  assert.equal(f.state.denseQuery, 0);
});

test("two students using the same request ID independently search their own notebooks on a shared tenant audit", async t => {
  const a = await fixture(t, "first"), b = await fixture(t, "second");
  b.env.AUDIT = a.audit;
  const input = { requestId: "search-1" };
  assert.equal((await a.send(input)).status, 200);
  assert.equal((await b.send(input)).status, 200);
  assert.equal(a.sql.rows("SELECT * FROM action_audit").length, 2);
});

test("course search rechecks the indexed original at payment and the verified session after audit completion", async t => {
  const f = await fixture(t);
  let sent = 0;
  f.view.dense = { ...f.dense, async embed(_request, authority) {
    f.state.published = false;
    if (await authority!.current()) sent++;
    return { mode: "lexical", reason: "unavailable" };
  } };
  assert.deepEqual((await f.send({ semantic: true })).body, { mode: "lexical", evidence: [] });
  assert.equal(sent, 0);
  f.state.published = true;
  const complete = f.audit.complete.bind(f.audit);
  f.audit.complete = async (...args) => { await complete(...args); f.state.verified = false; };
  const revoked = await f.send();
  assert.equal(revoked.status, 403);
  assert.deepEqual(revoked.body, {});
});

test("publication withdrawal during the final session read also closes an immutable source snapshot", async t => {
  const f = await fixture(t);
  let completed = false;
  const complete = f.audit.complete.bind(f.audit);
  f.audit.complete = async (...args) => { await complete(...args); completed = true; };
  const open = f.env.COURSE_RETRIEVAL.open;
  f.env.COURSE_RETRIEVAL.open = async (...args) => {
    const view = await open(...args);
    if (!view) return null;
    const row = view.current({ tenantId: view.ctx.tenantId, userId: view.ctx.userId }, f.hit.ref);
    return { ...view, current: () => row };
  };
  const read = f.env.APP_SESSIONS.readSession;
  f.env.APP_SESSIONS.readSession = async () => {
    if (completed) f.state.published = false;
    return read();
  };
  const response = await f.send();
  assert.equal(response.status, 409);
  assert.deepEqual(response.body, {});
});

test("session revocation during the final remote course lookup withholds evidence", async t => {
  const f = await fixture(t);
  let completed = false, sessionReadAfterAudit = false, revoked = false;
  const complete = f.audit.complete.bind(f.audit);
  f.audit.complete = async (...args) => { await complete(...args); completed = true; };
  const read = f.env.APP_SESSIONS.readSession;
  f.env.APP_SESSIONS.readSession = async () => {
    const session = await read();
    if (completed) sessionReadAfterAudit = true;
    return session;
  };
  const open = f.env.COURSE_RETRIEVAL.open;
  f.env.COURSE_RETRIEVAL.open = async (...args) => {
    const view = await open(...args);
    if (completed && sessionReadAfterAudit) { f.state.verified = false; revoked = true; }
    return view;
  };
  const response = await f.send();
  assert.equal(revoked, true);
  assert.equal(response.status, 403);
  assert.deepEqual(response.body, {});
});
