import assert from "node:assert/strict";
import test from "node:test";
import { proposeExamItem, type ExamItem, type ExamItemContent } from "../packages/contracts/src/exam-prep.js";
import type { ModelPort, ModelRequest } from "../packages/contracts/src/model.js";
import { generateStudentProposal } from "../packages/providers/src/student-source-proposal.js";

// SK05.2 (memo SK05.G1, ItemValidityGate): between generation and use, deterministic checks decide whether an item is
// answerable from its declared material. Passing items become validated; failing items become rejected with a typed
// reason and are never offered. One fixture per memo violation plus an anchor to a stale source revision. No model call.
const gate = () => import("../packages/core/src/item-validity-gate.js");
const source = { tenantId: "student", artifactId: "own-note", revisionId: "r3" };
const TEXT = "BFS는 큐를 사용한다.\n바나나는 노랗다. 단, 덜 익으면 초록색이다.\nDFS는 스택을 사용한다. 재귀 호출도 스택을 쓴다.";
const span = (needle: string, revisionId = "r3") => {
  const start = TEXT.indexOf(needle);
  assert.ok(start >= 0, needle);
  return { ...source, revisionId, anchor: { kind: "span" as const, start, end: start + needle.length } };
};
const quiz = (patch: Partial<ExamItemContent> = {}): ExamItemContent => ({ kind: "quiz", prompt: "BFS가 사용하는 자료구조는?",
  answer: "큐", acceptedAnswers: [], choices: ["스택", "큐", "힙"], correctChoice: 1, topic: "그래프 탐색",
  anchors: [span("BFS는 큐를 사용한다.")], ...patch });
const item = (patch: Partial<ExamItemContent> = {}) => proposeExamItem("run/0", quiz(patch));
const sources = [{ ...source, text: TEXT }];
const verdict = async (i: ExamItem) => (await gate()).validateExamItem(i, sources).validity;

test("an item answerable from its anchored text is validated, its revision unchanged", async () => {
  const valid = await item();
  const out = (await gate()).validateExamItem(valid, sources);
  assert.deepEqual(out.validity, { status: "validated", reason: null });
  assert.equal(out.revision, valid.revision);
});

test("violation: two choices are supported by the material but one is accepted (ambiguous)", async () => {
  assert.deepEqual(await verdict(await item({ prompt: "DFS 또는 재귀 호출이 쓰는 것은?", answer: "스택", choices: ["스택", "재귀 호출"],
    correctChoice: 0, anchors: [span("DFS는 스택을 사용한다. 재귀 호출도 스택을 쓴다.")] })), { status: "rejected", reason: "ambiguous" });
});

test("violation: the accepted answer omits the source's exception (not supported by the anchored text)", async () => {
  assert.deepEqual(await verdict(await item({ kind: "flashcard", prompt: "바나나는 무슨 색인가?", answer: "항상 노랗다", choices: null, correctChoice: null,
    anchors: [span("바나나는 노랗다. 단, 덜 익으면 초록색이다.")] })), { status: "rejected", reason: "answer_unsupported" });
});

test("violation: the answer is visible before the attempt (the prompt contains it)", async () => {
  assert.deepEqual(await verdict(await item({ prompt: "BFS는 큐를 사용한다. BFS의 자료구조는?" })), { status: "rejected", reason: "answer_in_prompt" });
});

test("an anchor to a stale source revision is rejected", async () => {
  assert.deepEqual(await verdict(await item({ anchors: [span("BFS는 큐를 사용한다.", "r2")] })), { status: "rejected", reason: "stale_source" });
});

test("an anchor that does not resolve to the declared source is rejected", async () => {
  assert.deepEqual(await verdict(await item({ anchors: [{ ...source, artifactId: "other", anchor: { kind: "span", start: 0, end: 4 } }] })),
    { status: "rejected", reason: "anchor_unresolved" });
  assert.deepEqual(await verdict(await item({ anchors: [{ ...source, anchor: { kind: "span", start: 0, end: TEXT.length + 1 } }] })),
    { status: "rejected", reason: "anchor_unresolved" });
});

test("a quiz without distinct non-empty choices and one correct index in range is rejected", async () => {
  for (const patch of [{ choices: ["큐", "큐"] }, { choices: ["큐", " "] }, { correctChoice: 3 }, { choices: null }])
    assert.deepEqual(await verdict(await item(patch)), { status: "rejected", reason: "invalid_choices" }, JSON.stringify(patch));
});

test("an accepted alternative the material does not support is rejected", async () => {
  assert.deepEqual(await verdict(await item({ acceptedAnswers: ["대기열"] })), { status: "rejected", reason: "alternative_unsupported" });
  assert.deepEqual(await verdict(await item({ acceptedAnswers: ["큐 "] })), { status: "validated", reason: null }, "normalized match");
});

// The board-quiz proposal offers only validated items and states how many were rejected and why.
const BODY = "📚 첫 줄\r\n\n현미경을 사용한다.";
const input = { tenantId: "student", requestId: "ask-1", kind: "board-quiz", sourceId: "own-note", revisionId: "r3", title: "물리", body: BODY } as const;
const good = { kind: "quiz", prompt: "어떤 도구?", answer: "현미경", choices: ["망원경", "현미경"], correctChoice: 1, topic: "관찰", sources: [0] };
const leaky = { ...good, prompt: "현미경을 사용한다. 어떤 도구?" };
const unsupported = { ...good, answer: "망원경", correctChoice: 0 };
function mock(quizzes: unknown[]) {
  const calls: ModelRequest[] = [];
  const model: ModelPort = { async generate(r) {
    calls.push(r);
    return { provider: "openai", model: "synthetic", effort: r.effort,
      text: JSON.stringify(r.task === "summary-notes" ? [{ text: "도구는 현미경이다.", sources: [1] }] : quizzes),
      receipt: { providerRequestId: r.requestId, inputTokens: 3, outputTokens: 3, accountedUSD: 0, accounting: "conservative-upper-bound" } };
  } };
  return { calls, model };
}

test("the board quiz offers only validated items and states how many were rejected and why", async () => {
  const { model, calls } = mock([good, leaky, unsupported]);
  const p = await generateStudentProposal(input, model);
  assert.equal(calls.length, 2, "no repair call: rejected items are dropped");
  assert.deepEqual(p.steps.map(s => s.title), ["어떤 도구?"]);
  assert.deepEqual((p as { validation?: unknown }).validation, { offered: 1, rejected: 2,
    reasons: [{ reason: "answer_in_prompt", count: 1 }, { reason: "answer_unsupported", count: 1 }] });
  assert.equal(p.steps[0]!.text, "1. 망원경\n2. 현미경", "SK05.3: the card lists the choices; the answer waits for the attempt");
});

test("a board quiz with no validated item is refused as unusable output", async () => {
  await assert.rejects(generateStudentProposal(input, mock([leaky, unsupported]).model), /no quiz item passed validation/);
});
