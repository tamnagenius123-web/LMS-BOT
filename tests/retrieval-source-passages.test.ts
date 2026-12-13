import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { artifactRef, type Artifact } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type { DocumentParseInput, DocumentParseResult } from "../packages/contracts/src/document-parse.js";
import { noticePassages, documentPassages, transcriptPassages } from "../packages/core/src/retrieval/source-passages.js";
import type { TranscriptData } from "../packages/contracts/src/speech.js";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const data: RawItem = { tenantId: "campus", sourceId: "catalog", courseKey: "CS-10", itemId: "A-23", modifiedAt: "2026-11-01",
  kind: "assignment", title: "실습 과제 변경", sourceLocator: "lms/item/A-23", bodyFetched: true, attachments: [],
  body: "📌 1차 제출\r\n\r\n# 새 마감\r\n과제는 12월 04일까지 제출합니다.\r\n성적 반영률 20%." };
const notice: Artifact<RawItem> = { tenantId: data.tenantId, artifactId: "item/A-23", revisionId: "r1", schemaVersion: "1",
  kind: "RawItem", courseKey: data.courseKey, weekKey: "5", observedAt: "2026-11-01", contentHash: hash(data.body),
  provenance: { state: "original", sourceLocator: data.sourceLocator }, producer: { pluginId: "lms-watch", version: "1", release: "1", runId: "fixture" },
  state: "complete", inputRefs: [], evidenceRefs: [], data };

test("source spans and keys preserve the exact Korean notice, CRLF, surrogate pairs and replacement revision", () => {
  const original = noticePassages(notice);
  assert.ok(original.length);
  assert.deepEqual(original, noticePassages(notice));
  for (const passage of original) {
    assert.equal(passage.text, data.body.slice(passage.start, passage.end));
    assert.deepEqual(passage.candidate.ref.anchor, { kind: "span", start: passage.start, end: passage.end });
    assert.ok(passage.header.includes("CS-10"));
  }
  const changed = { ...notice, revisionId: "r2", contentHash: hash(data.body + " 수정"), data: { ...data, body: data.body + " 수정" } };
  assert.ok(noticePassages(changed).every(p => !original.some(old => old.id === p.id)));
  assert.throws(() => noticePassages({ ...notice, data: { ...data, courseKey: "unrelated" } }));
  assert.throws(() => noticePassages({ ...notice, state: "draft" }));
});

test("a parsed table keeps column headings, units, source page and exact parser coordinates together", async () => {
  const source = { ...notice, kind: "course-file", artifactId: "file/lesson", contentHash: hash("original file bytes") };
  const ref = artifactRef(source);
  const input: DocumentParseInput = { source: ref, objectKey: "fixture/file", sha256: source.contentHash,
    byteSize: 19, fileType: "pdf", origin: "collected-course-file" };
  const table = "| 항목 | 반영률 |\n| --- | --- |\n| 과제 | 20% |";
  const heading = "# 성적", markdown = heading + "\n\n" + table;
  const leaf = { kind: "source", ref: { ...ref, anchor: { kind: "page", page: 2 } } } as const;
  const parsed: DocumentParseResult = { markdown, blocks: [
    { index: 0, kind: "heading", text: "성적", level: 1, markdownSpan: { start: 0, end: heading.length }, leaf },
    { index: 1, kind: "table", text: "flattened summary", level: null,
      markdownSpan: { start: heading.length + 2, end: markdown.length }, leaf }], receipt: {
    tenantId: ref.tenantId, source: ref, sourceSha256: input.sha256, parser: { id: "kordoc", version: "4.25.32" },
    markdownSha256: hash(markdown), blockCount: 2, pageCount: 2, fileType: input.fileType, warnings: [], parsedAt: "2026-11-01",
    fidelity: { tables: "preserved", ocrUsed: false, partial: false, unsupportedConstructs: [], pageBoundaries: "layout" } } };
  const passages = await documentPassages(source, input, parsed);
  const row = passages.find(p => p.kind === "table")!;
  assert.equal(row.text, table);
  assert.equal(row.text, markdown.slice(row.start, row.end));
  assert.deepEqual(row.candidate.ref, leaf.ref);
  assert.match(row.header, /성적/);
  assert.deepEqual(row.fidelity, []);
  const approximate = await documentPassages(source, input, { ...parsed, receipt: { ...parsed.receipt,
    fidelity: { ...parsed.receipt.fidelity, pageBoundaries: "approximate" } } });
  assert.deepEqual(approximate.find(p => p.kind === "table")?.candidate.ref.anchor, { kind: "body" });
  assert.ok(approximate.find(p => p.kind === "table")?.fidelity.includes("page-boundaries-approximate"));
  const upgraded = { ...parsed, receipt: { ...parsed.receipt, parser: { ...parsed.receipt.parser, version: "next" } } };
  assert.notEqual((await documentPassages(source, input, upgraded)).find(p => p.kind === "table")?.id, row.id);
  const correctedPage = { ...parsed, blocks: parsed.blocks.map(block => ({ ...block,
    leaf: { ...leaf, ref: { ...ref, anchor: { kind: "page" as const, page: 1 } } } })) };
  assert.notEqual((await documentPassages(source, input, correctedPage)).find(p => p.kind === "table")?.id, row.id);
  await assert.rejects(documentPassages(source, input, { ...parsed, markdown: markdown.replace("20%", "30%") }));
  const otherFile = { ...parsed, receipt: { ...parsed.receipt, sourceSha256: hash("other bytes") } };
  await assert.rejects(documentPassages(source, input, otherFile));
  await assert.rejects(documentPassages({ ...source, revisionId: "new" }, input, parsed));
});

test("partial speech indexes only present segments and keeps uncertain timing visible", () => {
  const result = { ...artifactRef(notice), artifactId: "chunk-result" };
  const text = "도함수의 정의";
  const transcript: Artifact<TranscriptData> = { ...notice, kind: "Transcript", state: "partial",
    provenance: { state: "derived", method: "stitch" }, inputRefs: [result],
    data: { courseKey: data.courseKey, itemId: "v1", contentId: "recording", text, status: "partial",
      accountedUSD: null, occurrence: null, completeness: { expected: 2, present: [1], missing: [0] },
      gaps: [{ index: 0, chunk: result, startSeconds: 0, endSeconds: 10, reason: "unavailable" }],
      segments: [{ index: 1, chunk: result, result, text, words: [], startSeconds: 10, endSeconds: 20, accountedUSD: 0 }],
      wordTimeFlags: [{ index: 1, clamped: 1, rejected: 0 }] } };
  const [present] = transcriptPassages(transcript);
  assert.equal(present?.text, text);
  assert.deepEqual(present?.candidate.ref.anchor, { kind: "time", startSeconds: 10, endSeconds: 20 });
  assert.ok(present?.fidelity.includes("partial-transcript"));
  assert.ok(present?.fidelity.includes("adjusted-word-timing"));
  assert.throws(() => transcriptPassages({ ...transcript, data: { ...transcript.data, text: "different" } }));
  assert.throws(() => transcriptPassages({ ...transcript, data: { ...transcript.data,
    gaps: [{ ...transcript.data.gaps[0]!, endSeconds: 12 }] } }));
});
