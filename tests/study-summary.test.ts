import assert from "node:assert/strict";
import test from "node:test";
import type { Artifact } from "../packages/contracts/src/artifacts.js";
import type { DocumentParseResult, ParsedDocumentBlock } from "../packages/contracts/src/document-parse.js";
import { ModelFault, ROUTES, type ModelPort, type ModelRequest, type ModelResult } from "../packages/contracts/src/model.js";
import type { TranscriptData } from "../packages/contracts/src/speech.js";
import { summarizeDocument, summarizeTranscript } from "../packages/providers/src/study-summary.js";

// SK04 — summaries whose every point cites its source. Synthetic inputs, fake model.
const doc = { tenantId: "tenant-a", artifactId: "uploads/syllabus", revisionId: "r1" };
const blk = (index: number, text: string, page: number): ParsedDocumentBlock => ({
  index, kind: "paragraph", text, level: null, markdownSpan: { start: index * 10, end: index * 10 + 5 },
  leaf: { kind: "source", ref: { ...doc, anchor: { kind: "page", page } } },
});
const meta = { schemaVersion: "1" as const, observedAt: "2026-11-30T03:00:00+09:00", contentHash: "h", state: "complete" as const,
  producer: { pluginId: "t", version: "1", runId: "r", release: "dev" }, evidenceRefs: [] };
const parse: Artifact<DocumentParseResult> = { ...meta, tenantId: "tenant-a", artifactId: "parses/uploads/syllabus", revisionId: "p1",
  kind: "document-parse", provenance: { state: "derived", method: "kordoc@4.25.32" }, inputRefs: [doc],
  data: { markdown: "", blocks: [blk(0, "Midterm in week 8.", 1), blk(1, "Final project due week 15.", 2)], receipt: {} as DocumentParseResult["receipt"] } };
const seg = (index: number, startSeconds: number, endSeconds: number, text: string) => ({ index, startSeconds, endSeconds, text, words: [], accountedUSD: 0,
  chunk: { tenantId: "tenant-a", artifactId: `chunks/${index}`, revisionId: "c" }, result: { tenantId: "tenant-a", artifactId: `results/${index}`, revisionId: "x" } });
const transcriptData = (partial: boolean): TranscriptData => ({
  itemId: "item-1", courseKey: "CS101", contentId: "lec-3", status: partial ? "partial" : "complete", text: "",
  segments: [seg(0, 0, 600, "Today: graphs."), seg(1, 600, 1200, "BFS visits by layers.")],
  gaps: partial ? [{ index: 2, chunk: { tenantId: "tenant-a", artifactId: "chunks/2", revisionId: "c" }, startSeconds: 1200, endSeconds: 1800, reason: "provider failed" }] : [],
  accountedUSD: 0, completeness: { expected: partial ? 3 : 2, present: [0, 1], missing: partial ? [2] : [] }, occurrence: null, wordTimeFlags: [],
});
const transcript = (partial = false): Artifact<TranscriptData> => ({ ...meta, tenantId: "tenant-a", artifactId: "transcripts/lec-3", revisionId: "t1",
  kind: "transcript", provenance: { state: "derived", method: "stitch" }, inputRefs: [], data: transcriptData(partial) });

class FakeModel implements ModelPort {
  readonly requests: ModelRequest[] = [];
  constructor(private readonly answer: (units: { id: number; text: string }[]) => unknown) {}
  async generate(request: ModelRequest): Promise<ModelResult> {
    this.requests.push(request);
    return { provider: "openrouter", model: "fake", effort: request.effort, text: JSON.stringify(this.answer(JSON.parse(request.input).units)),
      receipt: { providerRequestId: "f", inputTokens: 1, outputTokens: 1, accountedUSD: 0.0001, accounting: "conservative-upper-bound" } };
  }
}
const cite = (units: { id: number; text: string }[]) => units.map(u => ({ text: `note: ${u.text}`, sources: [u.id] }));
const opts = (model: ModelPort) => ({ model, runId: "run-1", language: "ko" });

test("a document summary point cites the original document page it came from", async () => {
  const model = new FakeModel(cite);
  const s = await summarizeDocument(parse, opts(model));
  assert.deepEqual(s.source, { tenantId: "tenant-a", artifactId: "parses/uploads/syllabus", revisionId: "p1" });
  assert.equal(s.sourceKind, "document");
  assert.deepEqual(s.points.map(p => [p.text, p.anchors]), [
    ["note: Midterm in week 8.", [{ ...doc, anchor: { kind: "page", page: 1 } }]],
    ["note: Final project due week 15.", [{ ...doc, anchor: { kind: "page", page: 2 } }]]]);
  assert.deepEqual(s.coverage, { complete: true, missing: [] });
  assert.equal(model.requests[0]!.task, "summary-notes");
  assert.equal(model.requests[0]!.effort, ROUTES["summary-notes"]);
  assert.equal(model.requests[0]!.tenantId, "tenant-a");
});

test("a lecture summary point cites the transcript time span, and a partial transcript says what is missing", async () => {
  const s = await summarizeTranscript(transcript(true), opts(new FakeModel(cite)));
  assert.deepEqual(s.points[1]!.anchors, [{ tenantId: "tenant-a", artifactId: "transcripts/lec-3", revisionId: "t1",
    anchor: { kind: "time", startSeconds: 600, endSeconds: 1200 } }]);
  assert.deepEqual(s.coverage, { complete: false, missing: ["1200-1800s: provider failed"] });
  assert.deepEqual((await summarizeTranscript(transcript(false), opts(new FakeModel(cite)))).coverage, { complete: true, missing: [] });
});

test("a point that cites nothing, or a unit that was not sent, is refused rather than published unsourced", async () => {
  for (const bad of [
    () => [{ text: "floating claim", sources: [] }],
    (u: { id: number }[]) => [{ text: "x", sources: [u.length + 5] }],
    () => [{ text: "", sources: [0] }],
    () => ({ not: "an array" }),
  ]) await assert.rejects(summarizeDocument(parse, opts(new FakeModel(bad))),
    (e: unknown) => e instanceof ModelFault && e.code === "invalid_output");
});
