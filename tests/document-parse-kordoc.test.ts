import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { markdownToHwpx } from "kordoc";
import {
  fidelityIssues, verifyDocumentParseResult, type DocumentParseInput, type DocumentParseResult,
} from "../packages/contracts/src/document-parse.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import {
  DocumentParseService, KORDOC_VERSION, KordocDocumentParser, kordocEngine, type KordocEngine,
} from "../packages/providers/src/document-parse.js";

// SK08.2 — kordoc adapter. Fixtures are synthetic HWPX files produced by
// kordoc's own Markdown→HWPX writer; no real student document is used.
const sha = (b: Uint8Array): string => createHash("sha256").update(b).digest("hex");
const SYLLABUS = "# 강의계획서\n\n중간고사는 8주차에 본다.\n\n| 주 | 내용 |\n|---|---|\n| 1 | 소개 |\n| 2 | 자료구조 |\n";

async function setup(markdown = SYLLABUS, engine: KordocEngine = kordocEngine) {
  const bytes = new Uint8Array(await markdownToHwpx(markdown));
  const objects = new MemoryObjectStore();
  await objects.put("uploads/tenant-a/syllabus.hwpx", bytes);
  const input: DocumentParseInput = {
    source: { tenantId: "tenant-a", artifactId: "uploads/syllabus", revisionId: "r1" },
    objectKey: "uploads/tenant-a/syllabus.hwpx", sha256: sha(bytes), byteSize: bytes.length, fileType: "hwpx", origin: "upload",
  };
  const vault = new VaultStore(objects);
  const service = new DocumentParseService(objects, vault, new KordocDocumentParser(engine, () => Date.parse("2026-11-30T02:00:00+09:00")));
  return { bytes, objects, vault, input, service };
}

test("a HWPX upload parses into SR01-bound blocks and lands in the vault with its receipt", async () => {
  const s = await setup();
  const out = await s.service.parseAndStore(s.input);
  if (out.status !== "stored") return assert.fail(JSON.stringify(out));
  const result = out.artifact.data;
  await verifyDocumentParseResult(s.input, result);
  assert.deepEqual(result.blocks.map(b => [b.kind, b.level]), [["heading", 1], ["paragraph", null], ["table", null]]);
  assert.equal(result.blocks[1]!.text, "중간고사는 8주차에 본다.");
  assert.match(result.markdown, /\| 2 \| 자료구조 \|/);
  assert.deepEqual(result.receipt.parser, { id: "kordoc", version: KORDOC_VERSION });
  assert.deepEqual(result.receipt.fidelity, { tables: "preserved", ocrUsed: false, unsupportedConstructs: [], partial: false,
    pageBoundaries: "approximate" });
  assert.deepEqual(fidelityIssues(result.receipt), ["page-boundaries-approximate"]);
  assert.deepEqual(out.artifact.provenance, { state: "derived", method: `kordoc@${KORDOC_VERSION}` });
  assert.deepEqual(out.artifact.inputRefs, [s.input.source]);
  assert.deepEqual(await s.vault.readRevision(out.artifact), out.artifact);
  assert.deepEqual((await s.objects.get(s.input.objectKey))!.body, s.bytes, "the original file is untouched");
});

test("re-parsing the same revision is a replay, not a second artifact", async () => {
  const s = await setup();
  const first = await s.service.parseAndStore(s.input);
  const again = await s.service.parseAndStore(s.input);
  assert.equal(first.status, "stored");
  assert.equal(again.status, "already-stored");
  assert.deepEqual("artifact" in again && again.artifact, "artifact" in first && first.artifact);
});

test("bytes that differ from the source revision are refused before the parser runs", async () => {
  let calls = 0;
  const spy: KordocEngine = { ...kordocEngine, parse: async b => { calls++; return kordocEngine.parse(b); } };
  const s = await setup(SYLLABUS, spy);
  await assert.rejects(s.service.parseAndStore({ ...s.input, sha256: "0".repeat(64) }), /source revision/);
  await assert.rejects(s.service.parseAndStore({ ...s.input, objectKey: "uploads/none" }), /not stored/);
  assert.equal(calls, 0);
});

test("a parser failure or a different detected format stores nothing", async () => {
  const s = await setup();
  const garbage = new TextEncoder().encode("not a document");
  await s.objects.put("uploads/tenant-a/garbage.hwpx", garbage);
  const bad = await s.service.parseAndStore({ ...s.input, objectKey: "uploads/tenant-a/garbage.hwpx", sha256: sha(garbage), byteSize: garbage.length });
  assert.equal(bad.status, "failed");
  const mislabeled = await s.service.parseAndStore({ ...s.input, fileType: "pdf" });
  assert.equal(mislabeled.status, "failed");
  assert.deepEqual(await s.objects.list("parses/"), []);
});

test("kordoc warnings become fidelity flags a consumer can refuse on", async () => {
  const degraded: KordocEngine = {
    ...kordocEngine,
    parse: async b => {
      const r = await kordocEngine.parse(b);
      if (!r.success) return r;
      return { ...r, metadata: { ...r.metadata, pageMode: "layout" }, warnings: [
        { code: "OCR_APPLIED", message: "ocr", page: 1 }, { code: "TRUNCATED_TABLE", message: "cut" },
        { code: "SKIPPED_OLE", message: "ole" }, { code: "PARTIAL_PARSE", message: "partial" }] };
    },
  };
  const s = await setup(SYLLABUS, degraded);
  const out = await s.service.parseAndStore(s.input);
  if (out.status !== "stored") return assert.fail(JSON.stringify(out));
  const r: DocumentParseResult = out.artifact.data;
  assert.deepEqual(fidelityIssues(r.receipt), ["tables-degraded", "ocr-used", "unsupported:SKIPPED_OLE", "partial-parse"]);
  assert.deepEqual(r.receipt.warnings.map(w => [w.code, w.page]), [["OCR_APPLIED", 1], ["TRUNCATED_TABLE", null], ["SKIPPED_OLE", null], ["PARTIAL_PARSE", null]]);
});
