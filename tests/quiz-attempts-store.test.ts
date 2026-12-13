import assert from "node:assert/strict";
import test from "node:test";
import { proposeExamItem, type ExamItem, type ExamItemContent } from "../packages/contracts/src/exam-prep.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";

// SK05.3 store: a board quiz's validated items are saved in the student's own per-user store when offered; an attempt
// is scored server-side from the student's choice (the client never states the outcome), stored once per attempt key,
// and only then is the answer revealed with its accepted alternatives and source anchor. A non-validated or moved item
// is refused, never scored. No model call; nothing is written to learner memory.
const store = async (t: test.TestContext) => {
  const { QuizAttempts } = await import("../packages/vault/src/quiz-attempts.js");
  const { sql, close } = nodeSqlitePort(); t.after(close);
  let now = Date.parse("2026-12-13T09:00:00+09:00");
  return { quizzes: new QuizAttempts(sql, () => now), sql, tick: () => { now += 60_000; } };
};
const owner = { tenantId: "app:student", userId: "app:student" }, other = { tenantId: "app:peer", userId: "app:peer" };
const anchor = { tenantId: "app:student", artifactId: "note/1", revisionId: "r3", anchor: { kind: "span" as const, start: 0, end: 20 } };
const content: ExamItemContent = { kind: "quiz", prompt: "BFS가 사용하는 자료구조는?", answer: "큐", acceptedAnswers: ["대기열"],
  choices: ["스택", "큐", "힙"], correctChoice: 1, topic: "그래프 탐색", anchors: [anchor] };
const validated = async (id = "quiz-1/0", patch: Partial<ExamItemContent> = {}): Promise<ExamItem> =>
  ({ ...await proposeExamItem(id, { ...content, ...patch }), validity: { status: "validated", reason: null } });
const attempt = (item: ExamItem, patch = {}) => ({ quizId: "quiz-1", itemId: item.id, itemRevision: item.revision,
  sourceRevision: item.sourceRevision, choice: 0, hintShown: false, attemptKey: "a-1", ...patch });

test("an attempt is scored from the choice on the server, stored once, and reveals the answer, alternatives and anchor", async t => {
  const { quizzes } = await store(t);
  const item = await validated();
  quizzes.save(owner, "quiz-1", [item]);
  const wrong = quizzes.answer(owner, attempt(item, { choice: 0, hintShown: true }));
  assert.equal(wrong.status, "admitted");
  assert.deepEqual(wrong.status === "admitted" && wrong.reveal, { outcome: "incorrect", correctChoice: 1, answer: "큐",
    acceptedAnswers: ["대기열"], anchors: [anchor] });
  assert.deepEqual(wrong.status === "admitted" && [wrong.entry.hintShown, wrong.entry.itemRevision, wrong.entry.sourceRevision, wrong.entry.outcome],
    [true, item.revision, item.sourceRevision, "incorrect"]);
  const right = quizzes.answer(owner, attempt(item, { choice: 1, attemptKey: "a-2" }));
  assert.equal(right.status === "admitted" && right.reveal.outcome, "correct");
  assert.equal(quizzes.answer(owner, attempt(item, { choice: null, attemptKey: "a-3" })).status === "admitted"
    && quizzes.responses(owner, "quiz-1").at(-1)!.outcome, "skipped");
});

test("a retry with the same attempt key returns the first response and stores nothing new", async t => {
  const { quizzes, tick } = await store(t);
  const item = await validated();
  quizzes.save(owner, "quiz-1", [item]);
  const first = quizzes.answer(owner, attempt(item, { choice: 0 }));
  tick();
  const again = quizzes.answer(owner, attempt(item, { choice: 1 }));
  assert.equal(again.status, "repeat");
  assert.deepEqual(again.status === "repeat" && again.entry, first.status === "admitted" && first.entry);
  assert.equal(quizzes.responses(owner, "quiz-1").length, 1);
});

test("the answer is not revealed for an item that was never attempted, and a client cannot state its own outcome", async t => {
  const { quizzes } = await store(t);
  const item = await validated();
  quizzes.save(owner, "quiz-1", [item]);
  assert.deepEqual(quizzes.reveal(owner, "quiz-1", item.id), { status: "not_attempted" });
  const forged = quizzes.answer(owner, { ...attempt(item, { choice: 0 }), outcome: "correct" } as never);
  assert.equal(forged.status === "admitted" && forged.entry.outcome, "incorrect", "the outcome comes from the stored item");
  assert.equal(quizzes.reveal(owner, "quiz-1", item.id).status, "revealed");
});

test("a response to a moved item revision or source revision is refused and never stored", async t => {
  const { quizzes } = await store(t);
  const item = await validated();
  quizzes.save(owner, "quiz-1", [item]);
  for (const patch of [{ itemRevision: "0".repeat(64) }, { sourceRevision: "0".repeat(64) }]) {
    const out = quizzes.answer(owner, attempt(item, patch));
    assert.deepEqual(out, { status: "refused", reason: "stale" }, JSON.stringify(patch));
  }
  assert.deepEqual(quizzes.responses(owner, "quiz-1"), []);
});

test("only validated items are saved; an unvalidated or unknown item cannot be answered", async t => {
  const { quizzes } = await store(t);
  const valid = await validated(), proposed = { ...await validated("quiz-1/1"), validity: { status: "proposed" as const, reason: null } };
  quizzes.save(owner, "quiz-1", [valid, proposed]);
  assert.deepEqual(quizzes.answer(owner, attempt(proposed, { attemptKey: "p" })), { status: "refused", reason: "not_found" });
  assert.deepEqual(quizzes.answer(owner, attempt(valid, { quizId: "quiz-9" })), { status: "refused", reason: "not_found" });
  assert.deepEqual(quizzes.answer(owner, attempt(valid, { choice: 7 })), { status: "refused", reason: "invalid" });
});

test("a saved quiz is fixed: saving again never replaces its items", async t => {
  const { quizzes } = await store(t);
  const item = await validated();
  quizzes.save(owner, "quiz-1", [item]);
  quizzes.save(owner, "quiz-1", [await validated("quiz-1/0", { answer: "스택", correctChoice: 0 })]);
  const out = quizzes.answer(owner, attempt(item, { choice: 1 }));
  assert.equal(out.status === "admitted" && out.reveal.outcome, "correct");
});

test("another student can neither answer nor read a student's quiz", async t => {
  const { quizzes } = await store(t);
  const item = await validated();
  quizzes.save(owner, "quiz-1", [item]);
  quizzes.answer(owner, attempt(item));
  assert.deepEqual(quizzes.answer(other, attempt(item, { attemptKey: "x" })), { status: "refused", reason: "not_found" });
  assert.deepEqual(quizzes.responses(other, "quiz-1"), []);
  assert.deepEqual(quizzes.reveal(other, "quiz-1", item.id), { status: "not_attempted" });
});

test("the runtime Durable Object keeps quizzes per student behind its RPC methods", async () => {
  const { UserRuntimeDO } = await import("../workers/gateway/src/durable/user-runtime-do.js");
  const { storageFixture } = await import("./gateway-authority-fixture.js");
  const runtime = new UserRuntimeDO(storageFixture());
  const item = await validated();
  await runtime.quizSave(owner, "quiz-1", [item]);
  const out = await runtime.quizAnswer(owner, attempt(item, { choice: 1 }));
  assert.equal(out.status === "admitted" && out.reveal.outcome, "correct");
  assert.deepEqual(await runtime.quizAnswer(other, attempt(item, { attemptKey: "x" })), { status: "refused", reason: "not_found" });
});
