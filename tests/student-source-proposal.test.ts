import assert from "node:assert/strict";
import test from "node:test";
import type { ModelPort, ModelRequest } from "../packages/contracts/src/model.js";
import { generateStudentProposal } from "../packages/providers/src/student-source-proposal.js";
import { summarizeStudentText } from "../packages/providers/src/study-summary.js";

const input = { tenantId: "student", requestId: "ask-1", kind: "note-summary", sourceId: "own-note", revisionId: "r3",
  title: "물리", body: "📚 첫 줄\r\n\n현미경을 사용한다." } as const;
const quiz = { kind: "quiz", prompt: "어떤 도구?", answer: "현미경", choices: ["망원경", "현미경"], correctChoice: 1, topic: "관찰", sources: [0] };
const summary = [{ text: "도구는 현미경이다.", sources: [1] }];
function mock(summaryAnswer: unknown = summary, quizAnswer: unknown = [quiz]) {
  const calls: ModelRequest[] = [];
  const model: ModelPort = { async generate(r) {
    calls.push(r);
    return { provider: "openai", model: "synthetic", effort: r.effort,
      text: JSON.stringify(r.task === "summary-notes" ? summaryAnswer : quizAnswer),
      receipt: { providerRequestId: r.requestId, inputTokens: 3, outputTokens: 3, accountedUSD: 0, accounting: "conservative-upper-bound" } };
  } };
  return { calls, model };
}

test("summary uses actual student text and keeps the cited revision and UTF-16 offsets", async () => {
  const { model, calls } = mock();
  const ref = { tenantId: input.tenantId, artifactId: input.sourceId, revisionId: input.revisionId };
  const out = await summarizeStudentText(ref, input.body, { model, runId: "read", language: "한국어" });
  assert.deepEqual(JSON.parse(calls[0]!.input).units.map((u: { text: string }) => u.text), ["📚 첫 줄", "현미경을 사용한다."]);
  assert.deepEqual(out.points[0]!.anchors, [{ ...ref, anchor: { kind: "span", start: input.body.indexOf("현미경"), end: input.body.length } }]);
  const p = await generateStudentProposal(input, model);
  assert.equal(p.kind, "note-summary"); assert.equal(p.summary, summary[0]!.text);
  assert.deepEqual(p.steps.map(s => [s.kind, s.sourceId, s.text]), [["add-block", input.sourceId, summary[0]!.text]]);
  assert.equal(calls.length, 2);
});

test("board quiz requests only quizzes using the summary and returns options and the correct answer from SK05", async () => {
  const { model, calls } = mock();
  const p = await generateStudentProposal({ ...input, kind: "board-quiz" }, model);
  assert.deepEqual(calls.map(c => c.task), ["summary-notes", "exam-prep"]);
  assert.notEqual(calls[0]!.requestId, calls[1]!.requestId);
  assert.deepEqual(JSON.parse(calls[1]!.input).points, [{ id: 0, text: summary[0]!.text }]);
  assert.equal(p.steps.length, 1);
  assert.equal(p.steps[0]!.kind, "add-card"); assert.equal(p.steps[0]!.sourceId, input.sourceId);
  assert.equal(p.steps[0]!.title, quiz.prompt);
  for (const s of ["망원경", "현미경"]) assert.ok(p.steps[0]!.text.includes(s));
  assert.ok(!p.steps[0]!.text.includes("정답"), "SK05.3: the answer stays hidden until the attempt");
  assert.equal((await generateStudentProposal({ ...input, kind: "board-quiz" }, model)).id, p.id);
});

test("rejects oversized or empty source before model admission, and rejects output without valid grounding", async () => {
  const { model, calls } = mock();
  for (const body of [" ", "x".repeat(32_001)]) await assert.rejects(generateStudentProposal({ ...input, body }, model));
  assert.equal(calls.length, 0);
  for (const invalid of [[], [{ text: "없는 줄", sources: [99] }]]) {
    const bad = mock(invalid);
    await assert.rejects(generateStudentProposal({ ...input, kind: "board-quiz" }, bad.model));
    assert.equal(bad.calls.length, 1);
  }
  const flash = mock(summary, [{ kind: "flashcard", prompt: "도구", answer: "현미경", topic: "관찰", sources: [0] }]);
  await assert.rejects(generateStudentProposal({ ...input, kind: "board-quiz" }, flash.model));
});
