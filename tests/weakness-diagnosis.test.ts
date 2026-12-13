import assert from "node:assert/strict";
import test from "node:test";
import type { ExamItem, QuizResponse, ResponseLogEntry } from "../packages/contracts/src/exam-prep.js";

// SK07.1 (memo SK07.D1, DiagnosticEvidenceGate): a deterministic, item-level and provisional diagnosis of the student's
// own stored quiz responses. One response supports only "review this item"; a skipped item is only an unanswered prompt;
// a hinted wrong answer stays item-level; a topic hypothesis needs unhinted wrong answers in distinct quizzes (a named
// calibration experiment), names its observations and shows its uncertainty; stale or unvalidated items are excluded;
// no responses means no diagnosis. No model call and no learner-memory proposal.
const core = () => import("../packages/core/src/weakness-diagnosis.js");
const item = (id: string, topic: string, status: ExamItem["validity"]["status"] = "validated"): ExamItem => ({ id, revision: "rev-" + id,
  sourceRevision: "src-" + id, kind: "quiz", prompt: "질문 " + id, answer: "a", acceptedAnswers: [], choices: ["a", "b"], correctChoice: 0,
  topic, anchors: [], validity: status === "rejected" ? { status, reason: "ambiguous" } : { status, reason: null } });
let n = 0;
const response = (quizId: string, it: ExamItem, outcome: ResponseLogEntry["outcome"], hintShown = false, revision = it.revision): QuizResponse =>
  ({ quizId, entry: { itemId: it.id, itemRevision: revision, sourceRevision: it.sourceRevision, outcome, hintShown, attemptKey: "k" + n++,
    answeredAt: `2026-12-1${n % 9}T10:00:00+09:00`, topic: it.topic, kind: "quiz" } });

test("no responses means no diagnosis", async () => {
  const { diagnoseResponses } = await core();
  assert.deepEqual(diagnoseResponses([], []), { status: "no_responses" });
});

test("one wrong response supports only reviewing that item, never a topic hypothesis", async () => {
  const { diagnoseResponses } = await core();
  const a = item("q1/0", "미분");
  const out = diagnoseResponses([response("q1", a, "incorrect")], [a]);
  assert.equal(out.status, "ok");
  assert.deepEqual(out.status === "ok" && out.items.map(i => [i.itemId, i.feedback]), [["q1/0", "review_item"]]);
  assert.deepEqual(out.status === "ok" && out.hypotheses, []);
});

test("a skipped item is an unanswered prompt only and never counts as evidence", async () => {
  const { diagnoseResponses } = await core();
  const a = item("q1/0", "미분"), b = item("q2/0", "미분"), c = item("q3/0", "미분");
  const out = diagnoseResponses([response("q1", a, "skipped"), response("q2", b, "skipped"), response("q3", c, "skipped")], [a, b, c]);
  assert.deepEqual(out.status === "ok" && out.items.map(i => i.feedback), ["unanswered", "unanswered", "unanswered"]);
  assert.deepEqual(out.status === "ok" && out.hypotheses, []);
});

test("hinted wrong answers stay item-level and never support a topic hypothesis", async () => {
  const { diagnoseResponses } = await core();
  const a = item("q1/0", "미분"), b = item("q2/0", "미분"), c = item("q3/0", "미분");
  const out = diagnoseResponses([response("q1", a, "incorrect", true), response("q2", b, "incorrect", true), response("q3", c, "incorrect", true)], [a, b, c]);
  assert.deepEqual(out.status === "ok" && out.items.map(i => [i.feedback, i.observation.hinted]), [["review_item", true], ["review_item", true], ["review_item", true]]);
  assert.deepEqual(out.status === "ok" && out.hypotheses, []);
});

test("several wrong items in one quiz are not independent: one quiz is one observation of the topic", async () => {
  const { diagnoseResponses } = await core();
  const items = [item("q1/0", "미분"), item("q1/1", "미분"), item("q1/2", "미분")];
  const out = diagnoseResponses(items.map(i => response("q1", i, "incorrect")), items);
  assert.deepEqual(out.status === "ok" && out.hypotheses, []);
});

test("unhinted wrong answers in distinct quizzes make a provisional hypothesis that names its observations and uncertainty", async () => {
  const { diagnoseResponses, TOPIC_HYPOTHESIS_MIN_INDEPENDENT_QUIZZES } = await core();
  assert.equal(TOPIC_HYPOTHESIS_MIN_INDEPENDENT_QUIZZES, 2);
  const a = item("q1/0", "미분"), b = item("q2/0", "미분"), c = item("q2/1", "적분"), d = item("q3/0", "미분");
  const out = diagnoseResponses([response("q1", a, "incorrect"), response("q2", b, "incorrect"), response("q2", c, "incorrect"),
    response("q3", d, "incorrect", true)], [a, b, c, d]);
  assert.equal(out.status, "ok");
  const [h, ...rest] = out.status === "ok" ? out.hypotheses : [];
  assert.equal(rest.length, 0, "적분 has one quiz only");
  assert.deepEqual([h!.topic, h!.status, h!.observations.map(o => o.itemId)], ["미분", "provisional", ["q1/0", "q2/0", "q3/0"]]);
  assert.deepEqual(h!.basis, { unhintedWrongQuizzes: 2, hintedWrong: 1, skipped: 0, correct: 0 });
  assert.equal(h!.uncertainty, "잠정 · 서로 다른 퀴즈 2개에서 힌트 없이 틀림 · 기준 2개 (보정 실험)");
});

test("a later correct answer on the topic is kept in the basis, and only the first response per item is scored", async () => {
  const { diagnoseResponses } = await core();
  const a = item("q1/0", "미분"), b = item("q2/0", "미분"), c = item("q3/0", "미분");
  const out = diagnoseResponses([response("q1", a, "incorrect"), response("q1", a, "correct"), response("q2", b, "incorrect"),
    response("q3", c, "correct")], [a, b, c]);
  const [h] = out.status === "ok" ? out.hypotheses : [];
  assert.deepEqual(h!.basis, { unhintedWrongQuizzes: 2, hintedWrong: 0, skipped: 0, correct: 1 });
  assert.deepEqual(out.status === "ok" && out.items.filter(i => i.itemId === "q1/0").length, 1);
});

test("responses to a rejected, unvalidated or moved item are excluded and counted as excluded", async () => {
  const { diagnoseResponses } = await core();
  const rejected = item("q1/0", "미분", "rejected"), proposed = item("q2/0", "미분", "proposed"), moved = item("q3/0", "미분");
  const out = diagnoseResponses([response("q1", rejected, "incorrect"), response("q2", proposed, "incorrect"),
    response("q3", moved, "incorrect", false, "rev-old")], [rejected, proposed, moved]);
  assert.deepEqual(out, { status: "ok", items: [], hypotheses: [], excluded: 3 });
});

test("the diagnosis reads the student's own stored responses through the runtime Durable Object", async () => {
  const { UserRuntimeDO } = await import("../workers/gateway/src/durable/user-runtime-do.js");
  const { storageFixture } = await import("./gateway-authority-fixture.js");
  const { proposeExamItem } = await import("../packages/contracts/src/exam-prep.js");
  const runtime = new UserRuntimeDO(storageFixture());
  const owner = { tenantId: "app:s", userId: "app:s" }, other = { tenantId: "app:p", userId: "app:p" };
  const content = { kind: "quiz" as const, prompt: "BFS?", answer: "큐", acceptedAnswers: [], choices: ["스택", "큐"], correctChoice: 1,
    topic: "그래프", anchors: [{ tenantId: "app:s", artifactId: "n", revisionId: "r", anchor: { kind: "body" as const } }] };
  for (const quizId of ["quiz-a", "quiz-b"]) {
    const it = { ...await proposeExamItem(quizId + "/0", content), validity: { status: "validated" as const, reason: null } };
    await runtime.quizSave(owner, quizId, [it]);
    await runtime.quizAnswer(owner, { quizId, itemId: it.id, itemRevision: it.revision, sourceRevision: it.sourceRevision, choice: 0,
      hintShown: false, attemptKey: quizId });
  }
  const mine = await runtime.quizDiagnosis(owner);
  assert.deepEqual(mine.status === "ok" && mine.hypotheses.map(h => h.topic), ["그래프"]);
  assert.deepEqual(await runtime.quizDiagnosis(other), { status: "no_responses" });
});
