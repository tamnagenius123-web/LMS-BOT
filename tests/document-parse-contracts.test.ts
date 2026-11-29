import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  fidelityIssues, verifyDocumentParseResult,
  type DocumentParseInput, type DocumentParseResult, type ParsedDocumentBlock,
} from "../packages/contracts/src/document-parse.js";
import { assertSparseOriginal } from "../packages/contracts/src/sparse-retrieval.js";
import type { Artifact } from "../packages/contracts/src/artifacts.js";

// SK08.1 — document parsing contracts. Synthetic fixtures only; no parser runs here.
const sha = (s: string | Uint8Array): string => createHash("sha256").update(s).digest("hex");
const source = { tenantId: "tenant-a", artifactId: "uploads/syllabus", revisionId: "r1" };
const input: DocumentParseInput = {
  source, objectKey: "uploads/tenant-a/syllabus.hwpx", sha256: sha("hwpx bytes"), byteSize: 10,
  fileType: "hwpx", origin: "upload",
};
const markdown = "# 강의계획서\n\n중간고사는 8주차.\n\n| 주 | 내용 |\n|---|---|\n| 1 | 소개 |\n";
const span = (text: string): { start: number; end: number } => {
  const start = markdown.indexOf(text);
  return { start, end: start + text.length };
};
const block = (index: number, over: Partial<ParsedDocumentBlock>): ParsedDocumentBlock => ({
  index, kind: "paragraph", text: "", level: null, markdownSpan: { start: 0, end: 1 },
  leaf: { kind: "source", ref: { ...source, anchor: { kind: "page", page: 1 } } }, ...over,
});
const result = (over: Partial<DocumentParseResult> = {}): DocumentParseResult => {
  const blocks = [
    block(0, { kind: "heading", text: "강의계획서", level: 1, markdownSpan: span("# 강의계획서") }),
    block(1, { text: "중간고사는 8주차.", markdownSpan: span("중간고사는 8주차.") }),
    block(2, { kind: "table", text: "주 내용 1 소개", markdownSpan: span("| 주 | 내용 |\n|---|---|\n| 1 | 소개 |"),
      leaf: { kind: "source", ref: { ...source, anchor: { kind: "page", page: 2 } } } }),
  ];
  return {
    markdown, blocks,
    receipt: {
      tenantId: "tenant-a", source, sourceSha256: input.sha256, fileType: "hwpx",
      parser: { id: "kordoc", version: "4.25.33" }, markdownSha256: sha(markdown),
      blockCount: blocks.length, pageCount: 2,
      fidelity: { tables: "preserved", ocrUsed: false, unsupportedConstructs: [], partial: false, pageBoundaries: "layout" },
      warnings: [], parsedAt: "2026-11-30T01:00:00+09:00",
    },
    ...over,
  };
};
const withReceipt = (r: DocumentParseResult, over: Partial<DocumentParseResult["receipt"]>): DocumentParseResult =>
  ({ ...r, receipt: { ...r.receipt, ...over } });
const withFidelity = (r: DocumentParseResult, over: Partial<DocumentParseResult["receipt"]["fidelity"]>): DocumentParseResult =>
  withReceipt(r, { fidelity: { ...r.receipt.fidelity, ...over } });

test("a well-formed parse binds every block to the original source in the SR01 leaf shape", async () => {
  const r = result();
  await verifyDocumentParseResult(input, JSON.parse(JSON.stringify(r)));
  const original: Artifact<unknown> = {
    ...source, schemaVersion: "1", kind: "upload", observedAt: "2026-11-30T00:00:00+09:00", contentHash: input.sha256,
    provenance: { state: "original", sourceLocator: "upload:syllabus.hwpx" }, state: "complete",
    producer: { pluginId: "upload", version: "1", runId: "u1", release: "dev" }, inputRefs: [], evidenceRefs: [], data: null,
  };
  for (const b of r.blocks) assertSparseOriginal(b.leaf.ref, original);
  for (const b of r.blocks) assert.equal(markdown.slice(b.markdownSpan.start, b.markdownSpan.end).includes(b.text.split(" ")[0]!), true);
  assert.deepEqual(fidelityIssues(r.receipt), []);
});

test("a receipt that does not bind the exact input document is refused", async () => {
  const r = result();
  await assert.rejects(verifyDocumentParseResult(input, withReceipt(r, { sourceSha256: sha("other") })), /source/);
  await assert.rejects(verifyDocumentParseResult(input, withReceipt(r, { source: { ...source, revisionId: "r2" } })), /source/);
  await assert.rejects(verifyDocumentParseResult(input, withReceipt(r, { tenantId: "tenant-b" })), /tenant/);
  await assert.rejects(verifyDocumentParseResult(input, withReceipt(r, { fileType: "pdf" })), /file type/);
  await assert.rejects(verifyDocumentParseResult(input, withReceipt(r, { markdownSha256: sha("tampered") })), /markdown/);
  await assert.rejects(verifyDocumentParseResult(input, withReceipt(r, { parser: { id: "", version: "1" } })), /parser/);
  await assert.rejects(verifyDocumentParseResult({ ...input, fileType: "unknown" as never }, r), /file type/);
});

test("block leaves must cite the same source revision at a page or body anchor within the document", async () => {
  const r = result();
  const swap = (i: number, b: Partial<ParsedDocumentBlock>) => ({ ...r, blocks: r.blocks.map((x, j) => (j === i ? { ...x, ...b } : x)) });
  const leaf = (ref: object) => ({ kind: "source" as const, ref: { ...source, anchor: { kind: "page" as const, page: 1 }, ...ref } });
  await assert.rejects(verifyDocumentParseResult(input, swap(1, { leaf: leaf({ revisionId: "r0" }) })), /source revision/);
  await assert.rejects(verifyDocumentParseResult(input, swap(1, { leaf: leaf({ tenantId: "tenant-b" }) })), /source revision/);
  await assert.rejects(verifyDocumentParseResult(input, swap(1, { leaf: leaf({ anchor: { kind: "page", page: 3 } }) })), /page/);
  await assert.rejects(verifyDocumentParseResult(input, swap(1, { leaf: leaf({ anchor: { kind: "span", start: 0, end: 4 } }) })), /anchor/);
  await assert.rejects(verifyDocumentParseResult(input, swap(1, { leaf: { kind: "episode", ref: { tenantId: "tenant-a", sessionId: "s", turnRevision: "t" } } as never })), /source leaf/);
  const bodyAnchored = swap(1, { leaf: leaf({ anchor: { kind: "body" } }) });
  await verifyDocumentParseResult(input, bodyAnchored);
});

test("blocks keep reading order and stay inside, without overlapping, the markdown they came from", async () => {
  const r = result();
  const [a, b, c] = r.blocks as [ParsedDocumentBlock, ParsedDocumentBlock, ParsedDocumentBlock];
  await assert.rejects(verifyDocumentParseResult(input, { ...r, blocks: [b, a, c] }), /order/);
  await assert.rejects(verifyDocumentParseResult(input, { ...r, blocks: [a, { ...b, markdownSpan: { start: 2, end: 9 } }, c] }), /span/);
  await assert.rejects(verifyDocumentParseResult(input, { ...r, blocks: [a, b, { ...c, markdownSpan: { start: 0, end: markdown.length + 1 } }] }), /span/);
  await assert.rejects(verifyDocumentParseResult(input, withReceipt(r, { blockCount: 2 })), /block count/);
  await assert.rejects(verifyDocumentParseResult(input, { ...r, blocks: [{ ...a, level: null }, b, c] }), /heading level/);
  await assert.rejects(verifyDocumentParseResult(input, { ...r, blocks: [a, { ...b, level: 2 }, c] }), /heading level/);
});

test("fidelity flags must agree with the blocks, and every degradation is surfaced to consumers", async () => {
  const r = result();
  await assert.rejects(verifyDocumentParseResult(input, withFidelity(r, { tables: "none-present" })), /table/);
  const noTable = { ...r, blocks: r.blocks.slice(0, 2), receipt: { ...r.receipt, blockCount: 2 } };
  await assert.rejects(verifyDocumentParseResult(input, noTable), /table/);
  await verifyDocumentParseResult(input, withFidelity(noTable, { tables: "none-present" }));
  const degraded = withFidelity(r, { tables: "degraded", ocrUsed: true, unsupportedConstructs: ["ole-object"], partial: true,
    pageBoundaries: "approximate" });
  await verifyDocumentParseResult(input, degraded);
  assert.deepEqual(fidelityIssues(degraded.receipt), ["tables-degraded", "ocr-used", "unsupported:ole-object", "partial-parse",
    "page-boundaries-approximate"]);
  await assert.rejects(verifyDocumentParseResult(input, withFidelity(r, { pageBoundaries: "none" })), /page/);
  await assert.rejects(verifyDocumentParseResult(input, withFidelity(r, { unsupportedConstructs: ["x", "x"] })), /unsupported/);
});
