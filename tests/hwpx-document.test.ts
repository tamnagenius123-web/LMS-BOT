import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { markdownToHwpx, parse } from "kordoc";
import type { DocumentParseInput } from "../packages/contracts/src/document-parse.js";
import { ModelFault, ROUTES, type ModelPort, type ModelRequest, type ModelResult } from "../packages/contracts/src/model.js";
import { HwpxDocumentService } from "../packages/providers/src/hwpx-document.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";

// SK14 — HWPX drafts through kordoc (SK08.2 engine). Synthetic forms built with kordoc's markdownToHwpx.
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
async function form(markdown: string) {
  const bytes = new Uint8Array(await markdownToHwpx(markdown));
  const objects = new MemoryObjectStore();
  await objects.put("uploads/tenant-a/form.hwpx", bytes);
  const input: DocumentParseInput = { source: { tenantId: "tenant-a", artifactId: "uploads/form", revisionId: "r1" },
    objectKey: "uploads/tenant-a/form.hwpx", sha256: sha(bytes), byteSize: bytes.length, fileType: "hwpx", origin: "upload" };
  return { bytes, objects, input, service: new HwpxDocumentService(objects) };
}
const FORM = "# 과제 제출서\n\n| 성명 |  |\n| --- | --- |\n| 학번 |  |\n| 과목명 | ____ |\n";
const texts = async (b: Uint8Array) => { const p = await parse(new Uint8Array(b).buffer); assert.ok(p.success); return p.blocks.map(x => x.table ? x.table.cells.flat().map(c => c.text).join("|") : x.text).join("\n"); };

class FakeModel implements ModelPort {
  readonly requests: ModelRequest[] = [];
  constructor(private readonly answer: unknown) {}
  async generate(request: ModelRequest): Promise<ModelResult> {
    this.requests.push(request);
    return { provider: "openrouter", model: "fake", effort: request.effort, text: JSON.stringify(this.answer),
      receipt: { providerRequestId: "f", inputTokens: 1, outputTokens: 1, accountedUSD: 0.0001, accounting: "conservative-upper-bound" } };
  }
}

test("template intake detects fillable fields from the parsed form, including fully blank value cells", async () => {
  const { service, input } = await form(FORM);
  const intake = await service.intakeTemplate(input);
  assert.deepEqual(intake.template, input.source);
  assert.deepEqual(intake.fields.map(f => [f.label, f.empty]).sort(), [["과목명", true], ["성명", true], ["학번", true]]);
});

test("intake refuses bytes that differ from the source revision, and a non-HWPX template", async () => {
  const { service, input, objects } = await form(FORM);
  await objects.put(input.objectKey, new Uint8Array([1, 2, 3]));
  await assert.rejects(service.intakeTemplate(input), /differ from the source revision/);
  await assert.rejects(service.intakeTemplate({ ...input, fileType: "pdf" }), /HWPX/);
});

test("drafted values may only name detected fields; filling stores a validated draft and leaves the original untouched", async () => {
  const { service, input, objects, bytes } = await form(FORM);
  const intake = await service.intakeTemplate(input);
  const model = new FakeModel({ "성명": "김학생", "과목명": "자료구조" });
  const drafted = await service.draftValues(intake, "자료구조 과제 제출, 학번은 비워 둠", { model, runId: "run-1" });
  assert.deepEqual(drafted.values, { "성명": "김학생", "과목명": "자료구조" });
  const r = model.requests[0]!;
  assert.deepEqual([r.task, r.effort, r.tenantId, r.requestId], ["form-draft", ROUTES["form-draft"], "tenant-a", "run-1/form-draft"]);
  const draft = await service.fillForm(input, drafted.values);
  assert.equal(draft.state, "draft");
  assert.deepEqual([...draft.filled].sort(), ["과목명", "성명"]);
  assert.deepEqual(draft.unmatched, []);
  assert.equal(draft.validation.ok, true);
  const stored = await objects.get(draft.objectKey);
  assert.ok(stored);
  assert.equal(sha(stored.body), draft.sha256);
  assert.match(await texts(stored.body), /김학생/);
  assert.deepEqual((await objects.get(input.objectKey))!.body, bytes);
  await assert.rejects(service.draftValues(intake, "x", { model: new FakeModel({ "주소": "서울" }), runId: "run-2" }),
    (e: unknown) => e instanceof ModelFault && e.code === "invalid_output");
  await assert.rejects(service.draftValues(intake, "x", { model: new FakeModel({ "성명": 3 }), runId: "run-3" }),
    (e: unknown) => e instanceof ModelFault && e.code === "invalid_output");
});

test("a value whose label the form does not have is reported unmatched, not silently dropped", async () => {
  const { service, input } = await form(FORM);
  const draft = await service.fillForm(input, { "성명": "김학생", "주소": "서울" });
  assert.deepEqual(draft.unmatched, ["주소"]);
});

test("structured content generates a new validated .hwpx draft, stored write-once by content hash", async () => {
  const { service } = await form(FORM);
  const draft = await service.generateFromMarkdown("tenant-a", "# 보고서\n\n그래프 탐색 정리.\n\n| 방법 | 자료구조 |\n| --- | --- |\n| BFS | 큐 |\n");
  assert.equal(draft.kind, "generated");
  assert.equal(draft.template, null);
  assert.equal(draft.validation.ok, true);
  assert.equal(draft.objectKey, `drafts/hwpx/tenant-a/${draft.sha256}.hwpx`);
  const again = await service.generateFromMarkdown("tenant-a", "# 보고서\n\n그래프 탐색 정리.\n\n| 방법 | 자료구조 |\n| --- | --- |\n| BFS | 큐 |\n");
  assert.equal(again.objectKey, `drafts/hwpx/tenant-a/${again.sha256}.hwpx`, "a replay stores (or finds) its own content-addressed object without error");
});
