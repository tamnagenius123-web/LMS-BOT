import assert from "node:assert/strict";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { proposeExamItem, type ExamItem, type ExamItemContent } from "../packages/contracts/src/exam-prep.js";
import type { ModelPort, ModelRequest } from "../packages/contracts/src/model.js";
import { generateStudentProposal } from "../packages/providers/src/student-source-proposal.js";
import { authorityFixture } from "./gateway-authority-fixture.js";

// SK05.3 slice 2: POST /api/student/quiz-attempts for the signed-in student (same-origin, read-source capability),
// answered from the student's own store, and the board-quiz proposal that saves its validated items there while its
// cards carry only the answer-free attempt view. No model call in the attempt path.
const origin = "https://gateway.fixture.invalid", cookie = "__Host-lms-session=" + "b".repeat(43);
const tenant = "app:" + "a".repeat(32), owner = { tenantId: tenant, userId: tenant };
const session = (capabilities = ["read-source"]) => ({ async readSession() { return { tenantId: tenant, userId: tenant,
  studentMemoryVerified: true, enabledCapabilities: capabilities, revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" }; } });
const anchor = { tenantId: tenant, artifactId: "note/1", revisionId: "r3", anchor: { kind: "span" as const, start: 0, end: 20 } };
const content: ExamItemContent = { kind: "quiz", prompt: "BFS가 사용하는 자료구조는?", answer: "큐", acceptedAnswers: [],
  choices: ["스택", "큐"], correctChoice: 1, topic: "그래프 탐색", anchors: [anchor] };
const validated = async (): Promise<ExamItem> => ({ ...await proposeExamItem("quiz-1/0", content), validity: { status: "validated", reason: null } });

async function fixture(t: test.TestContext, capabilities?: string[]) {
  const f = authorityFixture(); t.after(f.close);
  const env = { ...f.env, APP_SESSIONS: session(capabilities) };
  const runtime = f.runtime;
  const item = await validated();
  await runtime.quizSave(owner, "quiz-1", [item]);
  const send = (body: unknown, headers: Record<string, string> = { origin, cookie }) => gateway.fetch(new Request(origin + "/api/student/quiz-attempts",
    { method: "POST", headers, body: JSON.stringify(body) }), env);
  const attempt = (patch = {}) => ({ quizId: "quiz-1", itemId: item.id, itemRevision: item.revision, sourceRevision: item.sourceRevision,
    choice: 0, hintShown: false, attemptKey: "a-1", ...patch });
  return { send, attempt, item };
}

test("an attempt is scored and revealed once; a retry returns the same response", async t => {
  const { send, attempt } = await fixture(t);
  const first = await send(attempt());
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("cache-control"), "private, no-store");
  const body = await first.json();
  assert.deepEqual([body.status, body.reveal.outcome, body.reveal.correctChoice, body.reveal.answer], ["admitted", "incorrect", 1, "큐"]);
  const again = await (await send(attempt({ choice: 1 }))).json();
  assert.deepEqual([again.status, again.reveal.outcome], ["repeat", "incorrect"]);
});

test("a moved revision is 409, an unknown item 404 and a malformed attempt 400, all without a reveal", async t => {
  const { send, attempt } = await fixture(t);
  const stale = await send(attempt({ itemRevision: "0".repeat(64) }));
  assert.equal(stale.status, 409); assert.doesNotMatch(await stale.text(), /큐/);
  assert.equal((await send(attempt({ itemId: "quiz-1/9" }))).status, 404);
  for (const bad of [attempt({ choice: "1" }), attempt({ hintShown: "no" }), attempt({ attemptKey: "" }), attempt({ outcome: "correct" })])
    assert.equal((await send(bad)).status, 400, JSON.stringify(bad));
});

test("a signed-out, cross-origin or non-collecting session cannot attempt", async t => {
  const { send, attempt } = await fixture(t);
  assert.equal((await send(attempt(), { origin })).status, 401);
  assert.equal((await send(attempt(), { origin: "https://evil.invalid", cookie })).status, 403);
  const locked = await fixture(t, []);
  assert.equal((await locked.send(locked.attempt())).status, 403);
});

test("a board-quiz proposal saves its validated items and its cards carry no answer field", async () => {
  const body = "📚 첫 줄\r\n\n현미경을 사용한다.";
  const quiz = { kind: "quiz", prompt: "어떤 도구?", answer: "현미경", choices: ["망원경", "현미경"], correctChoice: 1, topic: "관찰", sources: [0] };
  const leaky = { ...quiz, prompt: "현미경을 사용한다. 어떤 도구?" };
  const model: ModelPort = { async generate(r: ModelRequest) {
    return { provider: "openai", model: "synthetic", effort: r.effort,
      text: JSON.stringify(r.task === "summary-notes" ? [{ text: "도구는 현미경이다.", sources: [1] }] : [quiz, leaky]),
      receipt: { providerRequestId: r.requestId, inputTokens: 1, outputTokens: 1, accountedUSD: 0, accounting: "conservative-upper-bound" } };
  } };
  const saved: { quizId: string; items: readonly ExamItem[] }[] = [];
  const p = await generateStudentProposal({ tenantId: "student", requestId: "ask-1", kind: "board-quiz", sourceId: "own-note",
    revisionId: "r3", title: "물리", body }, model, async (quizId, items) => { saved.push({ quizId, items }); });
  assert.equal(saved.length, 1);
  assert.equal(saved[0]!.quizId, p.id);
  assert.deepEqual(saved[0]!.items.map(i => [i.prompt, i.validity.status]), [["어떤 도구?", "validated"]], "only validated items are saved");
  const step = p.steps[0] as { item?: Record<string, unknown>; quizId?: string };
  assert.equal(step.quizId, p.id);
  assert.deepEqual(Object.keys(step.item ?? {}).sort(), ["choices", "id", "kind", "prompt", "revision", "sourceRevision", "topic"]);
  assert.equal(step.item!.revision, saved[0]!.items[0]!.revision);
});
