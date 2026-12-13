import assert from "node:assert/strict";
import test from "node:test";
import { artifactRef, type Artifact } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type { PublicationLookup, RetrievalContext } from "../packages/contracts/src/retrieval.js";
import { documentPassages, noticePassages } from "../packages/core/src/retrieval/source-passages.js";
import { markdownToHwpx } from "kordoc";
import { createHash } from "node:crypto";
import { KordocDocumentParser } from "../packages/providers/src/document-parse.js";
import { koreanQueryTerms, koreanTerms, KOREAN_ANALYZER, KOREAN_MORPH_ANALYZER } from "../packages/core/src/retrieval/korean-terms.js";
import { CourseLexicalIndex, PASSAGE_REVISION } from "../packages/vault/src/retrieval/lexical-index.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";

const owner = { tenantId: "campus", userId: "student" };
function collected(artifactId: string, revisionId: string, body: string): Artifact<RawItem> {
  const courseKey = "CS-10";
  return { ...owner, artifactId, revisionId, courseKey, schemaVersion: "1", kind: "RawItem", state: "complete",
    observedAt: "2026-10-01", contentHash: "digest-" + revisionId, provenance: { state: "original", sourceLocator: "fixture" },
    producer: { pluginId: "collector", version: "1", runId: "run", release: "1" }, inputRefs: [], evidenceRefs: [],
    data: { tenantId: owner.tenantId, courseKey, itemId: artifactId, sourceId: "fixture", modifiedAt: "2026-10-01",
      kind: "notice", title: "주간 안내", body, bodyFetched: true, sourceLocator: "fixture", attachments: [] } };
}
const old = collected("TA-01", "r1", "과제는 11월 2일까지 제출하세요.");
const amendment = collected("TA-01", "r2", "과제 마감이 12월 4일로 변경되었습니다. 반영률은 20%입니다.");
const distractor = collected("TA-02", "r1", "오늘의 수업은 출석 확인입니다.");
function context(sources: Artifact<RawItem>[]): RetrievalContext {
  return { ...owner, scope: { kind: "course", courseKey: "CS-10" }, indexRevision: "fixture-index",
    chunkerRevision: PASSAGE_REVISION, analyzerRevision: KOREAN_ANALYZER, deletionGeneration: 3,
    snapshot: { snapshotId: "snap", tenantId: owner.tenantId, soulHash: "s", userProjectionHash: "u", memoryProjectionHash: "m",
      entryRevisions: [], notebookSourceSet: { notebookId: "book", revisionId: "source-set" }, overlay: null,
      contextLimits: { maxEntries: 4, maxRelations: 2 }, createdAt: "2026-11-01T00:00:00Z" },
    sourceSet: { tenantId: owner.tenantId, notebookId: "book", revisionId: "source-set", sources: sources.map(artifactRef) },
    now: "2026-11-01T00:00:00Z", allowDerivedLearnerContext: false,
    profile: { id: "fixture", revision: "1", compatibilityGroup: "fixture", modelRevision: "test",
      adapterRevision: "1", tokenizerRevision: "1", pooling: "mean", normalization: "l2", dimensions: 8,
      queryTemplate: "q", documentTemplate: "d", encoding: "float32", truncationPolicy: "reject", priceSnapshot: "fixture", payerRef: "test" } };
}

test("Korean short terms, exact IDs, percentages and spacing variants survive shared query and document preprocessing", () => {
  const terms = koreanTerms("과제는 20%입니다. 자료 구조 CS-101 / x=2");
  for (const query of ["과제", "20%", "자료구조", "CS-101", "x=2"]) {
    assert.ok(koreanQueryTerms(query).some(t => terms.includes(t)), query);
  }
  assert.ok(!koreanQueryTerms("과제").includes("g:과"));
});

test("SQLite returns source pointers for the current notebook, rejects stale writers and checks deletion before disclosure", async () => {
  const db = nodeSqlitePort();
  try {
    const index = new CourseLexicalIndex(db.sql, "fixture-index");
    const live = new Map([old, distractor].map(s => [s.artifactId, s]));
    const lookup: PublicationLookup = (principal, r) => {
      const source = "artifactId" in r && live.get(r.artifactId);
      if (!source || principal.userId !== owner.userId) return null;
      return { ...owner, visibility: "published", corpus: "course", source,
        anchors: noticePassages(source).map(p => p.candidate.ref.anchor) };
    };
    await index.replace(owner, old, null, noticePassages(old));
    await index.replace(owner, distractor, null, noticePassages(distractor));
    const before = index.search(context([old, distractor]), "과제", 5, lookup);
    assert.deepEqual(before.receipt.accepted.map(hit => hit.ref), [noticePassages(old)[0]!.candidate.ref]);
    assert.ok(!JSON.stringify(before).includes("제출하세요"));
    assert.equal(index.search(context([old]), "출석", 5, lookup).matches.length, 0);
    assert.equal(index.search({ ...context([old]), userId: "another" }, "과제", 5, lookup).matches.length, 0);
    await index.replace(owner, amendment, "r1", noticePassages(amendment));
    await index.replace(owner, amendment, "r1", noticePassages(amendment));
    await assert.rejects(index.replace(owner, old, null, noticePassages(old)));
    live.set(amendment.artifactId, amendment);
    assert.equal(index.search(context([old]), "과제", 5, lookup).matches.length, 0);
    const reopened = new CourseLexicalIndex(db.sql, "fixture-index");
    const found = reopened.search(context([amendment]), "20%", 5, lookup);
    assert.equal(found.matches.length, 1);
    assert.equal(found.matches[0]?.candidate.ref.revisionId, "r2");
    assert.equal(reopened.search(context([amendment]), "20%", 5, () => null).matches.length, 0);
    assert.throws(() => reopened.search({ ...context([amendment]), analyzerRevision: "old" }, "과제", 5, lookup));
    reopened.withdraw(owner, artifactRef(amendment));
    await assert.rejects(reopened.replace(owner, amendment, "r1", noticePassages(amendment)));
    assert.equal(reopened.search(context([amendment]), "과제", 5, lookup).matches.length, 0);
    const missing = collected("unseen", "r1", "출석");
    reopened.withdraw(owner, artifactRef(missing));
    await assert.rejects(reopened.replace(owner, missing, null, noticePassages(missing)));
  } finally { db.close(); }
});

test("Korean table lookup round-trips through real HWPX parsing, postings and the original table coordinates", async () => {
  const bytes = new Uint8Array(await markdownToHwpx("# 수업 계획\n\n| 항목 | 반영률 |\n| --- | --- |\n| 발표 | 35% |"));
  const sha = createHash("sha256").update(bytes).digest("hex");
  const file = { ...collected("syllabus", "hwpx-r1", ""), kind: "course-file", contentHash: sha };
  const input = { source: artifactRef(file), sha256: sha, objectKey: "course/syllabus", byteSize: bytes.length,
    fileType: "hwpx" as const, origin: "upload" as const };
  const parsed = await new KordocDocumentParser().parse(input, bytes);
  if (parsed.status !== "parsed") assert.fail("synthetic HWPX fixture failed to parse");
  const passages = await documentPassages(file, input, parsed.result);
  const db = nodeSqlitePort();
  try {
    const limits = { tokenizerRevision: "fixture-codepoints", maxTokens: 42, countInput: (s: string) => [...s].length };
    const index = new CourseLexicalIndex(db.sql, "fixture-index", limits);
    const base = context([file]);
    const active = { ...base, chunkerRevision: index.chunkerRevision, profile: { ...base.profile, tokenizerRevision: limits.tokenizerRevision } };
    assert.throws(() => new CourseLexicalIndex(db.sql, "fixture-index", { ...limits, maxTokens: 43 }));
    limits.countInput = () => { throw new Error("cannot mutate a registered generation"); };
    await index.replace(owner, file, null, passages);
    assert.throws(() => index.search({ ...active, profile: base.profile }, "발표", 1, () => null));
    const found = index.search(active, "반영률 35%", 1, () => ({ ...owner, corpus: "course",
      visibility: "published", source: file, anchors: passages.map(p => p.candidate.ref.anchor) }));
    const match = found.matches[0]!;
    assert.equal(match.kind, "table");
    const header = match.support ? parsed.result.markdown.slice(match.support.start, match.support.end) : "";
    const supported = header + parsed.result.markdown.slice(match.start, match.end);
    assert.match(supported, /항목.*반영률/);
    assert.match(supported, /발표.*35%/);
    assert.deepEqual(found.receipt.accepted[0]?.ref, match.candidate.ref);
  } finally { db.close(); }
});

test("a morphology generation indexes source-established aliases and refuses an incompatible fallback generation", async () => {
  const db = nodeSqlitePort();
  try {
    const source = collected("DS-10", "r1", "너비 우선 탐색(BFS)은 그래프를 순회합니다.");
    const passages = noticePassages(source);
    const index = new CourseLexicalIndex(db.sql, "fixture-index", undefined, KOREAN_MORPH_ANALYZER);
    await index.replace(owner, source, null, passages);
    const active = { ...context([source]), analyzerRevision: KOREAN_MORPH_ANALYZER };
    const lookup: PublicationLookup = () => ({ ...owner, visibility: "published", corpus: "course", source,
      anchors: passages.map(p => p.candidate.ref.anchor) });
    assert.equal(index.search(active, "너비우선탐색", 1, lookup).matches[0]?.candidate.ref.artifactId, "DS-10");
    assert.equal(db.sql.rows("SELECT term FROM course_lex_term WHERE term='a:bfs'").length, 1);
    assert.throws(() => new CourseLexicalIndex(db.sql, "fixture-index", undefined, KOREAN_ANALYZER));
    assert.throws(() => index.search(context([source]), "BFS", 1, lookup));
  } finally { db.close(); }
});
