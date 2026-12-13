import assert from "node:assert/strict";
import test from "node:test";
import type { ExamItem, ExamPrepSet, ResponseInput } from "../packages/contracts/src/exam-prep.js";
import type { ModelPort, ModelRequest, ModelResult } from "../packages/contracts/src/model.js";
import type { StudySummary } from "../packages/contracts/src/study-summary.js";
import { generateExamPrep } from "../packages/providers/src/exam-prep.js";

// SK05.1 (memo SK05.C1): exam items carry a content revision, their source revision and accepted alternatives, and a
// validity status; the attempt view hides every answer; a response binds the exact item and source revision, hint
// exposure and an idempotent attempt key; a rejected or unvalidated item is never answered or scored as weakness.
// Synthetic summary and fake model; no model call.
const contract = () => import("../packages/contracts/src/exam-prep.js");
const doc = { tenantId: "tenant-a", artifactId: "uploads/notes", revisionId: "r1" };
const page = (p: number, revisionId = "r1") => ({ ...doc, revisionId, anchor: { kind: "page" as const, page: p } });
const summary: StudySummary = {
  source: { tenantId: "tenant-a", artifactId: "parses/uploads/notes", revisionId: "p1" }, sourceKind: "document", language: "ko",
  points: [{ text: "BFS visits nodes layer by layer.", anchors: [page(3)] }, { text: "DFS uses a stack.", anchors: [page(4)] }],
  coverage: { complete: true, missing: [] }, receipts: [],
};
const raw = [
  { kind: "flashcard", prompt: "BFS order?", answer: "Layer by layer", topic: "graph search", sources: [0] },
  { kind: "quiz", prompt: "Which structure does DFS use?", answer: "Stack", choices: ["Queue", "Stack", "Heap"], correctChoice: 1, topic: "graph search", sources: [1] },
];
const model: ModelPort = { async generate(request: ModelRequest): Promise<ModelResult> {
  return { provider: "openrouter", model: "fake", effort: request.effort, text: JSON.stringify(raw),
    receipt: { providerRequestId: "f", inputTokens: 1, outputTokens: 1, accountedUSD: 0.0001, accounting: "conservative-upper-bound" } };
} };
const generated = () => generateExamPrep(summary, { model, runId: "run-1", language: "ko" });
const validated = (item: ExamItem): ExamItem => ({ ...item, validity: { status: "validated", reason: null } });
const rejected = (item: ExamItem): ExamItem => ({ ...item, validity: { status: "rejected", reason: "ambiguous" } });
const withItems = (set: ExamPrepSet, items: ExamItem[]): ExamPrepSet => ({ ...set, items });
const answer = (item: ExamItem, patch: Partial<ResponseInput> = {}): ResponseInput => ({ itemId: item.id, itemRevision: item.revision,
  sourceRevision: item.sourceRevision, outcome: "incorrect", answeredAt: "2026-11-30T10:00:00+09:00", hintShown: false, attemptKey: "attempt-1", ...patch });
const HEX = /^[a-f0-9]{64}$/;

test("a generated item is proposed, with a content revision, its source revision and no alternatives yet", async () => {
  const set = await generated();
  for (const item of set.items) {
    assert.deepEqual(item.validity, { status: "proposed", reason: null }, "validation is SK05.2, so generation only proposes");
    assert.match(item.revision, HEX); assert.match(item.sourceRevision, HEX);
    assert.deepEqual(item.acceptedAnswers, []);
  }
  assert.notEqual(set.items[0]!.revision, set.items[1]!.revision);
});

test("the item revision follows the item's content and the source revision follows its anchors' revisions", async () => {
  const { examItemRevision, sourceRevisionOf } = await contract();
  const [item] = (await generated()).items;
  const same = await examItemRevision(item!);
  assert.equal(same, item!.revision, "same content, same revision");
  assert.notEqual(await examItemRevision({ ...item!, answer: "Breadth first" }), same, "a changed answer is a new revision");
  assert.notEqual(await examItemRevision({ ...item!, acceptedAnswers: ["BFS"] }), same, "a new accepted alternative is a new revision");
  assert.equal(await sourceRevisionOf([page(3)]), item!.sourceRevision);
  assert.notEqual(await sourceRevisionOf([page(3, "r2")]), item!.sourceRevision, "a new source revision changes it");
});

test("the attempt view shows the question but never the answer, the correct choice or an alternative", async () => {
  const { toAttemptItem } = await contract();
  const quiz = validated({ ...(await generated()).items[1]!, acceptedAnswers: ["a stack (LIFO)"] });
  const view = toAttemptItem(quiz);
  assert.deepEqual(view, { id: quiz.id, revision: quiz.revision, sourceRevision: quiz.sourceRevision, kind: "quiz",
    prompt: "Which structure does DFS use?", choices: ["Queue", "Stack", "Heap"], topic: "graph search" });
  assert.doesNotMatch(JSON.stringify(view), /correctChoice|acceptedAnswers|"answer"|LIFO/);
});

test("a proposed or rejected item has no attempt view", async () => {
  const { toAttemptItem } = await contract();
  const [item] = (await generated()).items;
  assert.throws(() => toAttemptItem(item!), /not validated/);
  assert.throws(() => toAttemptItem(rejected(item!)), /rejected/);
});

test("a response to a not-yet-validated item is refused", async () => {
  const { admitResponse } = await contract();
  const set = await generated();
  assert.throws(() => admitResponse(set, answer(set.items[0]!)), /not validated/);
});

test("a response to a rejected item is refused", async () => {
  const { admitResponse } = await contract();
  const set = await generated(), item = rejected(set.items[0]!);
  assert.throws(() => admitResponse(withItems(set, [item]), answer(item)), /rejected/);
});

test("a response to a stale item revision or a stale source revision is refused", async () => {
  const { admitResponse } = await contract();
  const set = await generated(), item = validated(set.items[0]!), current = withItems(set, [item]);
  assert.throws(() => admitResponse(current, answer(item, { itemRevision: "0".repeat(64) })), /stale item revision/);
  assert.throws(() => admitResponse(current, answer(item, { sourceRevision: "0".repeat(64) })), /stale source revision/);
});

test("a response must state hint exposure and carry a client attempt key", async () => {
  const { admitResponse } = await contract();
  const set = await generated(), item = validated(set.items[0]!), current = withItems(set, [item]);
  assert.throws(() => admitResponse(current, answer(item, { hintShown: undefined as unknown as boolean })), /hint exposure/);
  for (const attemptKey of ["", " ", "x".repeat(257)]) assert.throws(() => admitResponse(current, answer(item, { attemptKey })), /attempt key/);
});

test("an admitted response binds the exact item and source revision, hint exposure and its attempt key", async () => {
  const { admitResponse } = await contract();
  const set = await generated(), item = validated(set.items[1]!);
  assert.deepEqual(admitResponse(withItems(set, [item]), answer(item, { hintShown: true })), { itemId: item.id, itemRevision: item.revision,
    sourceRevision: item.sourceRevision, outcome: "incorrect", answeredAt: "2026-11-30T10:00:00+09:00", hintShown: true,
    attemptKey: "attempt-1", topic: "graph search", kind: "quiz" });
});

test("a repeated attempt key returns the first entry instead of admitting a second one", async () => {
  const { admitResponse } = await contract();
  const set = await generated(), item = validated(set.items[0]!), current = withItems(set, [item]);
  const first = admitResponse(current, answer(item));
  const again = admitResponse(current, answer(item, { outcome: "correct", answeredAt: "2026-11-30T10:05:00+09:00" }), [first]);
  assert.deepEqual(again, first);
  assert.notDeepEqual(admitResponse(current, answer(item, { attemptKey: "attempt-2", outcome: "correct" }), [first]), first);
});

test("a response to an item rejected afterwards is never counted as weakness or mastery", async () => {
  const { admitResponse } = await contract();
  const { diagnoseResponses } = await import("../packages/core/src/weakness-diagnosis.js");
  const { topicMastery } = await import("../packages/core/src/study-plan.js");
  const set = await generated(), item = validated(set.items[0]!);
  const missed = admitResponse(withItems(set, [item]), answer(item));
  const valid = diagnoseResponses([{ quizId: "run-1", entry: missed }], [item]);
  assert.equal(valid.status === "ok" && valid.items.length, 1, "while the item is valid, the miss is item-level feedback");
  assert.deepEqual(diagnoseResponses([{ quizId: "run-1", entry: missed }], [rejected(item)]),
    { status: "ok", items: [], hypotheses: [], excluded: 1 }, "a rejected item is never evidence about the student");
  assert.deepEqual(topicMastery([missed], [rejected(item)]), []);
  assert.equal(topicMastery([missed], [item])[0]!.incorrect, 1);
});
