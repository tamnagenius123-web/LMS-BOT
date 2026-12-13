import assert from "node:assert/strict";
import test from "node:test";
import { admitResponse } from "../packages/contracts/src/exam-prep.js";
import { ModelFault, ROUTES, type ModelPort, type ModelRequest, type ModelResult } from "../packages/contracts/src/model.js";
import type { StudySummary } from "../packages/contracts/src/study-summary.js";
import { generateExamPrep, toAnkiText } from "../packages/providers/src/exam-prep.js";

// SK05 — exam-prep sets grounded in SK04 summary anchors. Synthetic summary; fake model.
const doc = { tenantId: "tenant-a", artifactId: "uploads/notes", revisionId: "r1" };
const page = (p: number) => ({ ...doc, anchor: { kind: "page" as const, page: p } });
const summary: StudySummary = {
  source: { tenantId: "tenant-a", artifactId: "parses/uploads/notes", revisionId: "p1" }, sourceKind: "document", language: "ko",
  points: [{ text: "BFS visits nodes layer by layer.", anchors: [page(3)] }, { text: "DFS uses a stack.", anchors: [page(4)] }],
  coverage: { complete: true, missing: [] }, receipts: [],
};
const goodItems = [
  { kind: "flashcard", prompt: "BFS order?", answer: "Layer by layer", topic: "graph search", sources: [0] },
  { kind: "quiz", prompt: "Which structure does DFS use?", answer: "Stack", choices: ["Queue", "Stack", "Heap"], correctChoice: 1, topic: "graph search", sources: [1] },
  { kind: "predicted-question", prompt: "Compare BFS and DFS.", answer: "BFS: layers\tqueue; DFS: \"stack\"", topic: "graph search", sources: [0, 1] },
];
class FakeModel implements ModelPort {
  readonly requests: ModelRequest[] = [];
  constructor(private readonly items: unknown) {}
  async generate(request: ModelRequest): Promise<ModelResult> {
    this.requests.push(request);
    return { provider: "openrouter", model: "fake", effort: request.effort, text: JSON.stringify(this.items),
      receipt: { providerRequestId: "f", inputTokens: 1, outputTokens: 1, accountedUSD: 0.0001, accounting: "conservative-upper-bound" } };
  }
}
const opts = (model: ModelPort) => ({ model, runId: "run-1", language: "ko" });

test("every generated item carries the source anchors of the summary points it was built from", async () => {
  const model = new FakeModel(goodItems);
  const set = await generateExamPrep(summary, opts(model));
  assert.deepEqual(set.summarySource, summary.source);
  assert.deepEqual(set.items.map(i => [i.id, i.kind, i.anchors]), [
    ["run-1/0", "flashcard", [page(3)]], ["run-1/1", "quiz", [page(4)]], ["run-1/2", "predicted-question", [page(3), page(4)]]]);
  assert.deepEqual(set.items[1]!.choices, ["Queue", "Stack", "Heap"]);
  assert.equal(set.items[1]!.correctChoice, 1);
  const r = model.requests[0]!;
  assert.deepEqual([r.task, r.effort, r.tenantId, r.requestId], ["exam-prep", ROUTES["exam-prep"], "tenant-a", "run-1/exam-prep"]);
  assert.match(r.input, /BFS visits nodes layer by layer\./);
});

test("an ungrounded or malformed item is refused instead of entering the set", async () => {
  const base = goodItems[0]!;
  for (const bad of [
    [{ ...base, sources: [] }], [{ ...base, sources: [7] }], [{ ...base, answer: " " }], [{ ...base, kind: "essay" }],
    [{ ...goodItems[1]!, correctChoice: 3 }], [{ ...goodItems[1]!, choices: ["Stack"] , correctChoice: 0 }],
    [{ ...goodItems[1]!, choices: ["Stack", "Stack"] }], [{ ...base, choices: ["a", "b"], correctChoice: 0 }], { items: [] },
  ]) await assert.rejects(generateExamPrep(summary, opts(new FakeModel(bad))),
    (e: unknown) => e instanceof ModelFault && e.code === "invalid_output", JSON.stringify(bad));
});

test("Anki text export: one note per item, tab-separated with headers, fields quoted, topic as tag", async () => {
  const set = await generateExamPrep(summary, opts(new FakeModel(goodItems)));
  assert.equal(toAnkiText(set), [
    "#separator:tab", "#html:false", "#tags column:3",
    "BFS order?\tLayer by layer\tgraph_search sk05_flashcard",
    "\"Which structure does DFS use?\n1. Queue\n2. Stack\n3. Heap\"\tStack\tgraph_search sk05_quiz",
    "Compare BFS and DFS.\t\"BFS: layers\tqueue; DFS: \"\"stack\"\"\"\tgraph_search sk05_predicted-question",
    "",
  ].join("\n"));
});

test("the response log admits only outcomes for validated items of the set, keeping the item's topic", async () => {
  const generated = await generateExamPrep(summary, opts(new FakeModel(goodItems)));
  const quiz = { ...generated.items[1]!, validity: { status: "validated" as const, reason: null } };
  const set = { ...generated, items: [quiz] };
  const at = "2026-11-30T10:00:00+09:00";
  const input = { itemId: "run-1/1", itemRevision: quiz.revision, sourceRevision: quiz.sourceRevision, outcome: "incorrect" as const,
    answeredAt: at, hintShown: false, attemptKey: "k-1" };
  assert.deepEqual(admitResponse(set, input), { ...input, topic: "graph search", kind: "quiz" });
  assert.throws(() => admitResponse(set, { ...input, itemId: "other/9" }));
  assert.throws(() => admitResponse(set, { ...input, outcome: "maybe" as "correct" }));
  assert.throws(() => admitResponse(set, { ...input, answeredAt: "yesterday" }));
});
