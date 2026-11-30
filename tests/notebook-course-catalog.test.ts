import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { artifactRef, type Artifact } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import { hashValue } from "../packages/core/src/collection.js";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";
import { NotebookSourceSetRepository } from "../packages/vault/src/learner-memory/notebooks.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { NotebookCourseCatalog } from "../packages/vault/src/retrieval/notebook-course-catalog.js";
import { CourseLexicalIndex } from "../packages/vault/src/retrieval/lexical-index.js";
import { NotebookDenseCatalog, notebookDenseGeneration } from "../packages/vault/src/retrieval/notebook-dense-catalog.js";
import { chunkPassage } from "../packages/core/src/retrieval/token-chunks.js";
import { indexCourseDocuments, type CourseDocumentTarget } from "../packages/providers/src/document-indexing.js";
import { hostedEmbeddingProfile } from "../packages/providers/src/embedding-batch.js";
import { OPENAI_EMBEDDING_MODEL } from "../packages/contracts/src/provider-connection.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";
import type { ObjectStorePort } from "../packages/vault/src/object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";

const owner = { tenantId: "fixture", userId: "one" }, peer = { ...owner, userId: "two" };
const book = "same-name";
async function fixture(t: TestContext, objects: ObjectStorePort = new MemoryObjectStore()) {
  const db = nodeSqlitePort(); t.after(db.close);
  const vault = new VaultStore(objects);
  const grants = new ObservedNotebookOriginals(objects, vault);
  const repo = (user = owner) => new NotebookSourceSetRepository(objects, vault, null, user, grants);
  const catalog = new NotebookCourseCatalog(db.sql, objects);
  const put = async (revision: string, kind: "notice" | "assignment", body: string, previous: string | null = null, artifactId = "original") => {
    const data: RawItem = { kind, itemId: "item", courseKey: "ko", tenantId: owner.tenantId, title: "수업 안내", body,
      bodyFetched: true, attachments: [], modifiedAt: "2026-11-30", sourceId: "lms", sourceLocator: "fixture" };
    const item: Artifact<RawItem> = { tenantId: owner.tenantId, artifactId, revisionId: revision, kind: "RawItem",
      schemaVersion: "1", courseKey: "ko", observedAt: "2026-11-30", state: "complete", contentHash: await hashValue(data),
      provenance: { state: "original", sourceLocator: "fixture" }, inputRefs: [], evidenceRefs: [], data,
      producer: { pluginId: "lms-watch", version: "1", runId: "fixture", release: "fixture" } };
    await vault.putArtifact(item);
    const ref = artifactRef(item);
    assert.equal((await vault.commitHead(ref, previous)).status, "committed");
    await grants.observe(owner, item, async () => true);
    return ref;
  };
  return { catalog, put, repo, objects, vault, db };
}

test("notebook ranking keeps both pinned revisions of one original and discloses bounded exact excerpts", async t => {
  const f = await fixture(t);
  const firstBody = "# 공지\n자료구조 중간고사 일정";
  const secondBody = "# 안내\n앞부분\n# 과제\n자료구조 과제 마감 " + "끝".repeat(300);
  const old = await f.put("old", "notice", firstBody), next = await f.put("next", "assignment", secondBody, "old");
  const set = await f.repo().publishSourceSet({ tenantId: owner.tenantId, notebookId: book, sources: [next, old] });
  const receipts = await Promise.all(["중간고사", "마감"].map(query => f.catalog.search(owner, book, query, 1)));
  const expected = [old, next];
  for (const [i, result] of receipts.entries()) {
    assert.ok(result); assert.equal(result.sourceSetRevisionId, set.sourceSet.revisionId);
    const saved = JSON.stringify(result);
    assert.ok(!saved.includes("수업 안내") && !saved.includes("자료구조"));
    const hits = await f.catalog.disclose(owner, book, JSON.parse(saved));
    assert.equal(hits?.length, 1);
    const hit = hits![0]!;
    assert.deepEqual(artifactRef(hit.ref), expected[i]); assert.equal(hit.title, "수업 안내");
    assert.equal(hit.ref.anchor.kind, "span");
    if (hit.ref.anchor.kind === "span") {
      const body = i === 0 ? firstBody : secondBody;
      assert.equal(hit.excerpt, body.slice(hit.ref.anchor.start, Math.min(hit.ref.anchor.end, hit.ref.anchor.start + 240)));
    }
  }
  const tables = f.db.sql.rows("SELECT name FROM sqlite_master WHERE type='table'");
  assert.deepEqual(tables, [], "search leaves no duplicate plaintext postings or old notebook revisions");
  const empty = await f.catalog.search(owner, book, "xyz-unmatched", 1);
  assert.ok(empty); assert.deepEqual(await f.catalog.disclose(owner, book, empty), []);
});

test("stored postings, noncanonical spans and a substituted source hash cannot supply notebook evidence", async t => {
  const f = await fixture(t), ref = await f.put("one", "assignment", "시험 시간은 두 시입니다.");
  await f.repo().publishSourceSet({ tenantId: owner.tenantId, notebookId: book, sources: [ref] });
  new CourseLexicalIndex(f.db.sql, "dirty");
  f.db.sql.run("INSERT INTO course_lex_passage VALUES(?,?,?,?,?,?,?)", owner.tenantId, owner.userId, "dirty",
    ref.artifactId, ref.revisionId, "forged", JSON.stringify({ title: "poison", text: "opaque" }));
  f.db.sql.run("INSERT INTO course_lex_term VALUES(?,?,?,?,?,?,?)", owner.tenantId, owner.userId, "dirty", "s:opaque",
    ref.artifactId, ref.revisionId, "forged");
  const unmatched = await f.catalog.search(owner, book, "opaque", 4); assert.ok(unmatched);
  assert.deepEqual(await f.catalog.disclose(owner, book, unmatched), []);
  const found = await f.catalog.search(owner, book, "시험", 4); assert.ok(found);
  const [hit] = found.hits; assert.ok(hit);
  for (const changed of [{ ...hit, contentHash: "other" },
    { ...hit, ref: { ...ref, anchor: { kind: "span" as const, start: 0, end: 2 } } },
    { ...hit, ref: { ...hit.ref, artifactId: "other" } }]) {
    assert.equal(await f.catalog.disclose(owner, book, { ...found, hits: [changed] }), null);
  }
});

test("withdrawing the notebook while its original is being hydrated suppresses content", async t => {
  const f = await fixture(t), ref = await f.put("one", "notice", "시험 자료");
  const repo = f.repo(), draft = { tenantId: owner.tenantId, notebookId: book, sources: [ref] };
  await repo.publishSourceSet(draft);
  const receipt = await f.catalog.search(owner, book, "시험", 4); assert.ok(receipt);
  const read = f.objects.get.bind(f.objects);
  let reads = 0;
  f.objects.get = async key => {
    const value = await read(key);
    if (key.startsWith("obj/") && ++reads === 1) await repo.publishSourceSet({ ...draft, sources: [] });
    return value;
  };
  assert.equal(await f.catalog.disclose(owner, book, receipt), null);
  assert.equal(reads, 1);
});

test("same-name notebook, removed source, missing original and withdrawn grant cannot disclose an earlier receipt", async t => {
  const f = await fixture(t);
  const ref = await f.put("one", "notice", "공지 · 시험");
  const draft = { tenantId: owner.tenantId, notebookId: book, sources: [ref] };
  await f.repo().publishSourceSet(draft); await f.repo(peer).publishSourceSet({ ...draft, sources: [] });
  const receipt = await f.catalog.search(owner, book, "시험", 4); assert.ok(receipt);
  assert.equal(await f.catalog.current(owner, book, receipt.sourceSetRevisionId), true);
  assert.equal(await f.catalog.current(peer, book, receipt.sourceSetRevisionId), false);
  assert.equal(await f.catalog.disclose(peer, book, receipt), null);
  await f.repo().publishSourceSet({ ...draft, sources: [] }); assert.equal(await f.catalog.disclose(owner, book, receipt), null);
  assert.equal(await f.catalog.current(owner, book, receipt.sourceSetRevisionId), false);
  await f.repo().publishSourceSet(draft); const current = await f.catalog.search(owner, book, "시험", 4); assert.ok(current);
  const [grant] = await f.objects.list("memory/fixture/observed-originals/");
  const record = await f.objects.get(grant!); assert.ok(record);
  await f.objects.delete(grant!); assert.equal(await f.catalog.disclose(owner, book, current), null);
  await f.objects.put(grant!, record.body); await f.vault.deleteHead(owner.tenantId, ref.artifactId);
  assert.equal(await f.catalog.disclose(owner, book, current), null);
});

test("the search uses the pinned Korean morphology and source-established bilingual alias", async t => {
  const f = await fixture(t);
  const plain = await f.put("a", "notice", "너비 우선 탐색. 다듬개살.");
  const alias = await f.put("z", "assignment", "너비 우선 탐색(BFS). 다듬개를.", "a");
  await f.repo().publishSourceSet({ tenantId: owner.tenantId, notebookId: book, sources: [plain, alias] });
  for (const query of ["너비우선탐색", "다듬개"]) {
    const receipt = await f.catalog.search(owner, book, query, 1); assert.ok(receipt);
    assert.deepEqual(artifactRef(receipt.hits[0]!.ref), alias);
  }
});

test("a source-set head changed while checking its grants cannot pass the final notebook fence", async t => {
  const f = await fixture(t), ref = await f.put("one", "notice", "보유 시험");
  const repo = f.repo(), draft = { tenantId: owner.tenantId, notebookId: book, sources: [ref] };
  const { sourceSet } = await repo.publishSourceSet(draft);
  const read = f.objects.get.bind(f.objects);
  let withdrawn = false;
  f.objects.get = async key => {
    const value = await read(key);
    if (!withdrawn && key.includes("/observed-originals/")) {
      withdrawn = true; await repo.publishSourceSet({ ...draft, sources: [] });
    }
    return value;
  };
  assert.equal(await f.catalog.current(owner, book, sourceSet.revisionId), false);
  assert.ok(withdrawn);
});

test("an older notebook with 21 pins still finds the last original with bounded concurrent reads", async t => {
  const f = await fixture(t), sources = [];
  for (let i = 0; i < 21; i++) sources.push(await f.put("one", "notice", i === 20 ? "퀴즈 마감" : "다른 공지", null, "source-" + i));
  await f.repo().publishSourceSet({ tenantId: owner.tenantId, notebookId: book, sources });
  const read = f.objects.get.bind(f.objects);
  let active = 0, maximum = 0;
  f.objects.get = async key => {
    if (!key.startsWith("obj/")) return read(key);
    maximum = Math.max(maximum, ++active);
    try { await new Promise<void>(resolve => setImmediate(resolve)); return await read(key); }
    finally { active--; }
  };
  const found = await f.catalog.search(owner, book, "퀴즈", 1);
  assert.equal(found?.hits[0]?.ref.artifactId, "source-20");
  assert.ok(maximum > 0 && maximum <= 4);
});

test("losing an observed grant while reading the exact original discards its bytes", async t => {
  const f = await fixture(t), ref = await f.put("one", "assignment", "자료구조");
  const [grant] = await f.objects.list("memory/fixture/observed-originals/");
  const original = f.objects.get.bind(f.objects);
  f.objects.get = async key => {
    const result = await original(key);
    if (key.startsWith("obj/")) await f.objects.delete(grant!);
    return result;
  };
  const observed = new ObservedNotebookOriginals(f.objects, f.vault);
  assert.equal(await observed.readObserved(owner, ref), null);
});

test("unpublishing the vault head while reading its original withholds a notebook receipt", async t => {
  const f = await fixture(t), ref = await f.put("one", "notice", "원문 시험");
  const { sourceSet } = await f.repo().publishSourceSet({ tenantId: owner.tenantId, notebookId: book, sources: [ref] });
  const read = f.objects.get.bind(f.objects);
  let removed = false;
  f.objects.get = async key => {
    const value = await read(key);
    if (!removed && key.startsWith("obj/")) { removed = true; await f.vault.deleteHead(owner.tenantId, ref.artifactId); }
    return value;
  };
  assert.equal(await f.catalog.current(owner, book, sourceSet.revisionId), false);
  assert.ok(removed);
});

test("long original excerpts show the answer to exact and inflected queries, with a leading excerpt for title-only hits", async t => {
  const f = await fixture(t);
  const lead = "도서 분류와 목록 작성 방법을 설명합니다. ".repeat(22);
  const tail = "일반 예시는 이후에 이어집니다. ".repeat(25);
  const exact = "수강정정 마감은 목요일 오후입니다.", inflected = "다듬개에서는 화요일 실습을 시작합니다.";
  const code = "HW-1 제출일은 금요일입니다.";
  const body = "HW-10은 지난 과제입니다. " + lead + exact + tail + inflected + tail + code;
  const ref = await f.put("one", "notice", body);
  await f.repo().publishSourceSet({ tenantId: owner.tenantId, notebookId: book, sources: [ref] });
  for (const [query, answer] of [["수강정정 마감", exact], ["다듬개를", inflected], ["수업 안내", null], ["HW-1", code]] as const) {
    const receipt = await f.catalog.search(owner, book, query, 1); assert.ok(receipt);
    assert.ok(!JSON.stringify(receipt).includes(query));
    const matches = await f.catalog.disclose(owner, book, receipt, query);
    const hit = matches?.[0]; assert.ok(hit);
    assert.deepEqual(hit.ref.anchor, { kind: "span", start: 0, end: body.length });
    assert.ok(hit.excerpt.length <= 240 && body.includes(hit.excerpt));
    if (answer) assert.ok(hit.excerpt.includes(answer), "excerpt must retain the matching answer");
    else assert.equal(hit.excerpt, body.slice(0, 240));
  }
});

async function checkDenseReuseAndWithdrawal(t: TestContext, withdrawal: "observed grant" | "published original") {
  const f = await fixture(t, r2ObjectStore(fakeR2Bucket()));
  const one = await f.put("one", "notice", "# 첫째\n중간고사 범위입니다.\n# 둘째\n완전히 다른 수업 장소입니다.");
  const { sourceSet } = await f.repo().publishSourceSet({ tenantId: owner.tenantId, notebookId: book, sources: [one] });
  const dense = new NotebookDenseCatalog(f.db.sql, f.objects), terms = { revision: "fixture-tokenizer", countInput: (s: string) => s.length };
  const profile = hostedEmbeddingProfile({ model: OPENAI_EMBEDDING_MODEL, modelRevision: "fixture-model", tokenizerRevision: terms.revision, priceSnapshot: "price", payerRef: "owner-route" });
  const pin = { notebookId: book, sourceSetRevisionId: sourceSet.revisionId, profile, indexRevision: await notebookDenseGeneration(owner, book, profile) };
  assert.equal(await dense.coverage(owner, pin), false);
  assert.deepEqual(await dense.sources(owner, pin), [one]);
  assert.equal(await dense.sources(peer, pin), null);
  assert.equal(await dense.documents(peer, pin, one), null);
  assert.equal(await dense.documents(owner, { ...pin, indexRevision: "unregistered" }, one), null);
  const doc = await dense.documents(owner, pin, one); assert.ok(doc);
  const chunks = doc.passages.flatMap(p => chunkPassage(p, { tokenizerRevision: terms.revision, maxTokens: 1000, countInput: terms.countInput }));
  const layout = chunks.map(p => ({ id: p.id, mode: p.mode, tokens: terms.countInput(p.input) }));
  const axis = (i: number) => Array.from({ length: 1024 }, (_, j) => Number(i === j));
  let sent = 0;
  const meter = new SqlitePaidCounter(f.db.sql, "fixture-ledger", () => "2026-11-30", { capUSD: 1, subBudgetsUSD: { embedding: 1 } });
  const job = { source: one, indexRevision: pin.indexRevision, index: profile };
  const target: CourseDocumentTarget = { read: async () => ({ contentHash: doc.contentHash, passages: chunks }),
    state: async b => {
      assert.equal(await dense.batchState(owner, pin, { ...b, inputDigest: "substituted" }, layout), "paused");
      assert.equal(await dense.batchState(owner, pin, b, [...layout].reverse()), "paused");
      assert.equal(await dense.batchState(peer, pin, b, layout), "paused");
      return dense.batchState(owner, pin, b, layout);
    },
    publishIfCurrent: async (b, r) => {
      assert.equal(await dense.publish(owner, pin, b, layout, { ...r, vectors: [axis(5)] }), false);
      assert.equal(await dense.publish(owner, pin, b, layout, r), true);
      assert.equal(await dense.publish(owner, pin, b, layout, { ...r, reservationId: "other" }), false);
      return dense.publish(owner, pin, b, layout, r);
    } };
  const index = (work = job, destination = target) => indexCourseDocuments(owner, work, destination, terms, async req => {
    const attempt = await meter.runRoutedAttempt({ route: "embedding", connectionId: profile.payerRef, credentialVersion: 1,
      attemptId: req.attemptId, requestDigest: await hashValue(req.items) }, 0.001, async () => {
      sent++; return { value: req.items.map((_, i) => axis(i)), accountedUSD: 0.0001 };
    });
    if (attempt.kind === "replayed") return { mode: "lexical", reason: "prior-attempt" };
    return { mode: "dense", profile, vectors: attempt.value, requestId: "synthetic-provider", provider: "fixture", reservationId: attempt.receipt.reservationId };
  });
  assert.equal((await index()).status, "complete"); assert.equal((await index()).status, "complete"); assert.equal(sent, 1);
  assert.equal(await dense.coverage(owner, pin), true);
  const receipt = await new NotebookDenseCatalog(f.db.sql, f.objects).search(owner, pin, axis(1), 1); assert.ok(receipt);
  assert.deepEqual(receipt.hits[0]?.ref, doc.passages[1]!.candidate.ref);
  assert.ok(!(JSON.stringify(receipt).includes("장소")));
  assert.match((await f.catalog.disclose(owner, book, receipt))![0]!.excerpt, /장소/);
  const sibling = "another-book";
  const selected = await f.repo().publishSourceSet({ tenantId: owner.tenantId, notebookId: sibling, sources: [one] });
  const otherPin = { ...pin, notebookId: sibling, sourceSetRevisionId: selected.sourceSet.revisionId,
    indexRevision: await notebookDenseGeneration(owner, sibling, profile) };
  assert.equal(await dense.search(peer, pin, axis(1), 1), null);
  assert.equal(await dense.search(owner, { ...pin, profile: { ...profile, payerRef: "another" } }, axis(1), 1), null);
  await f.repo().publishSourceSet({ tenantId: owner.tenantId, notebookId: book, sources: [] });
  assert.equal(await dense.coverage(owner, pin), false);
  assert.equal(await dense.search(owner, pin, axis(1), 1), null);
  assert.equal(await f.catalog.disclose(owner, book, receipt), null);
  assert.equal(await dense.coverage(owner, otherPin), true, "the sibling keeps its still-selected paid vectors");
  const otherTarget: CourseDocumentTarget = { ...target, state: b => dense.batchState(owner, otherPin, b, layout),
    publishIfCurrent: (b, r) => dense.publish(owner, otherPin, b, layout, r) };
  assert.equal((await index({ ...job, indexRevision: otherPin.indexRevision }, otherTarget)).status, "complete");
  assert.equal(sent, 1);
  assert.deepEqual(meter.receipts().map(r => [r.status, r.accountedUSD]), [["settled", 0.0001]]);
  await f.repo().publishSourceSet({ tenantId: owner.tenantId, notebookId: sibling, sources: [] });
  assert.equal(await dense.coverage(owner, otherPin), false);
  const restored = await f.repo().publishSourceSet({ tenantId: owner.tenantId, notebookId: sibling, sources: [one] });
  otherPin.sourceSetRevisionId = restored.sourceSet.revisionId;
  assert.equal(await dense.coverage(owner, otherPin), true, "deselecting every notebook does not consume another paid attempt on reselection");
  assert.equal((await index(job, otherTarget)).status, "complete"); assert.equal(sent, 1);
  const stamp = await dense.coverageStamp(owner, otherPin);
  assert.equal(stamp?.count, 2);
  assert.equal(await dense.coverageStamp(peer, otherPin), null);
  f.db.sql.run("CREATE TEMP TABLE saved_vectors AS SELECT * FROM notebook_dense_vector");
  f.db.sql.run("DELETE FROM notebook_dense_vector WHERE chunk=?", layout[0]!.id);
  assert.equal(await dense.coverage(owner, otherPin), true);
  const partial = await dense.coverageStamp(owner, otherPin);
  assert.equal(partial?.count, 1); assert.notEqual(partial!.digest, stamp!.digest);
  f.db.sql.run("DELETE FROM notebook_dense_vector");
  f.db.sql.run("INSERT INTO notebook_dense_vector SELECT * FROM saved_vectors ORDER BY chunk DESC");
  assert.deepEqual(await new NotebookDenseCatalog(f.db.sql, f.objects).coverageStamp(owner, otherPin), stamp);
  f.db.sql.run("UPDATE notebook_dense_vector SET seal=? WHERE chunk=?", "broken", layout[0]!.id);
  assert.equal(await dense.coverageStamp(owner, otherPin), null, "one corrupted row invalidates the original stamp");
  f.db.sql.run("UPDATE notebook_dense_vector SET vector=?", JSON.stringify(axis(5)));
  assert.equal(await dense.coverage(owner, otherPin), false, "a replaced vector cannot authorize a query purchase");
  if (withdrawal === "published original") {
    await f.vault.deleteHead(owner.tenantId, one.artifactId);
  } else {
    const [grant] = await f.objects.list("memory/fixture/observed-originals/");
    assert.ok(grant); await f.objects.delete(grant);
  }
  assert.equal(await dense.coverage(owner, otherPin), false);
  assert.equal(f.db.sql.rows("SELECT count(*) AS n FROM notebook_dense_vector")[0]?.n, 0);
}

for (const withdrawal of ["observed grant", "published original"] as const) {
  test(`an owner's notebooks reuse one purchase and evict that revision after losing the ${withdrawal}`,
    t => checkDenseReuseAndWithdrawal(t, withdrawal));
}
