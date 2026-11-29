import assert from "node:assert/strict";
import test from "node:test";
import type { Artifact } from "../packages/contracts/src/artifacts.js";
import type { DocumentParseResult, ParsedDocumentBlock } from "../packages/contracts/src/document-parse.js";
import { ModelFault, ROUTES, type ModelPort, type ModelRequest, type ModelResult } from "../packages/contracts/src/model.js";
import { translatePaper } from "../packages/providers/src/paper-translate.js";

// SK10 — paper translation over SK08.2 parse output. Synthetic paper; fake model port.
const source = { tenantId: "tenant-a", artifactId: "uploads/paper", revisionId: "r1" };
const blk = (index: number, kind: ParsedDocumentBlock["kind"], text: string, page = 1): ParsedDocumentBlock => ({
  index, kind, text, level: kind === "heading" ? 1 : null, markdownSpan: { start: index * 10, end: index * 10 + 5 },
  leaf: { kind: "source", ref: { ...source, anchor: { kind: "page", page } } },
});
const blocks = [
  blk(0, "heading", "Introduction"), blk(1, "paragraph", "Graphs model relations."),
  blk(2, "image", "![fig1](image_001.png)"), blk(3, "paragraph", "Figure 1: A small directed graph."),
  blk(4, "heading", "Method", 2), blk(5, "table", "| n | time |\n| 1 | 2 |", 2), blk(6, "paragraph", "We count edges.", 2),
  blk(7, "heading", "References", 3), blk(8, "paragraph", "[1] Knuth, D. The Art of Computer Programming. 1968.", 3),
];
const parse: Artifact<DocumentParseResult> = {
  tenantId: "tenant-a", artifactId: "parses/uploads/paper", revisionId: "r1.kordoc-4.25.32.abc", schemaVersion: "1",
  kind: "document-parse", observedAt: "2026-11-30T03:00:00+09:00", contentHash: "h", provenance: { state: "derived", method: "kordoc@4.25.32" },
  state: "complete", producer: { pluginId: "sk08-document-parse", version: "1", runId: "p", release: "dev" },
  inputRefs: [source], evidenceRefs: [], data: { markdown: "", blocks, receipt: {} as DocumentParseResult["receipt"] },
};

class FakeModel implements ModelPort {
  readonly requests: ModelRequest[] = [];
  wrongLength = false;
  async generate(request: ModelRequest): Promise<ModelResult> {
    this.requests.push(request);
    const text = request.task === "figure-explain" ? "그래프의 방향성을 보여 주는 그림이다."
      : JSON.stringify((JSON.parse(request.input).blocks as string[]).map(t => `[ko] ${t}`).slice(this.wrongLength ? 1 : 0));
    return { provider: "openrouter", model: "fake", effort: request.effort, text,
      receipt: { providerRequestId: `fake-${this.requests.length}`, inputTokens: 1, outputTokens: 1, accountedUSD: 0.0001, accounting: "conservative-upper-bound" } };
  }
}
const run = (model: ModelPort) => translatePaper(parse, { model, runId: "run-1", targetLanguage: "ko" });

test("each section is translated in one call and every block keeps its place, kind and source anchor", async () => {
  const model = new FakeModel();
  const out = await run(model);
  assert.deepEqual(out.blocks.map(b => [b.sourceIndex, b.kind]), blocks.map(b => [b.index, b.kind]));
  for (const b of out.blocks) assert.deepEqual(b.leaf, blocks[b.sourceIndex]!.leaf);
  assert.equal(out.blocks[1]!.translation, "[ko] Graphs model relations.");
  assert.equal(out.blocks[1]!.sourceText, "Graphs model relations.");
  assert.equal(out.blocks[5]!.translation, "[ko] | n | time |\n| 1 | 2 |");
  const translateCalls = model.requests.filter(r => r.task === "paper-translate");
  assert.equal(translateCalls.length, 2, "Introduction and Method sections; References is not sent");
  for (const r of model.requests) {
    assert.equal(r.tenantId, "tenant-a");
    assert.equal(r.effort, ROUTES[r.task]);
  }
  assert.equal(new Set(model.requests.map(r => r.requestId)).size, model.requests.length);
  assert.deepEqual(out.source, source);
  assert.deepEqual(out.parse, { tenantId: parse.tenantId, artifactId: parse.artifactId, revisionId: parse.revisionId });
  assert.equal(out.receipts.length, model.requests.length);
});

test("the references section is left exactly as parsed so citations stay unchanged", async () => {
  const out = await run(new FakeModel());
  assert.deepEqual(out.blocks.slice(7).map(b => [b.translation, b.untranslatedReason]),
    [[null, "reference-metadata"], [null, "reference-metadata"]]);
  assert.equal(out.blocks[8]!.sourceText, blocks[8]!.text);
});

test("a figure explanation is a separate, labelled interpretation, never a replacement for source text", async () => {
  const model = new FakeModel();
  const out = await run(model);
  assert.deepEqual(out.interpretations, [{ figureIndex: 2, captionIndex: 3, label: "interpretation",
    explanation: "그래프의 방향성을 보여 주는 그림이다.", leaf: blocks[2]!.leaf }]);
  assert.equal(out.blocks[2]!.translation, null);
  assert.equal(out.blocks[2]!.untranslatedReason, "figure");
  const explain = model.requests.find(r => r.task === "figure-explain")!;
  assert.match(explain.input, /Figure 1: A small directed graph\./);
});

test("a model answer that does not cover every block is refused instead of misaligning translations", async () => {
  const model = new FakeModel();
  model.wrongLength = true;
  await assert.rejects(run(model), (e: unknown) => e instanceof ModelFault && e.code === "invalid_output");
});
