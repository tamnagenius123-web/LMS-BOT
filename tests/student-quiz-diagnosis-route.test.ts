import assert from "node:assert/strict";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { proposeExamItem } from "../packages/contracts/src/exam-prep.js";
import { authorityFixture } from "./gateway-authority-fixture.js";

// SK07.1 slice 2: GET /api/student/quiz-diagnosis returns the signed-in student's own provisional diagnosis from their
// own QuizAttempts store. Read only: same origin, session cookie, read-source capability, no query string, private
// no-store. No model call, no learner-memory write.
const origin = "https://gateway.fixture.invalid", cookie = "__Host-lms-session=" + "b".repeat(43);
const tenant = "app:" + "a".repeat(32), owner = { tenantId: tenant, userId: tenant };
const session = (capabilities = ["read-source"]) => ({ async readSession() { return { tenantId: tenant, userId: tenant,
  studentMemoryVerified: true, enabledCapabilities: capabilities, revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" }; } });

async function fixture(t: test.TestContext, capabilities?: string[]) {
  const f = authorityFixture(); t.after(f.close);
  const env = { ...f.env, APP_SESSIONS: session(capabilities) };
  const read = (path = "/api/student/quiz-diagnosis", headers: Record<string, string> = { cookie, "sec-fetch-site": "same-origin" }) =>
    gateway.fetch(new Request(origin + path, { method: "GET", headers }), env);
  return { f, read };
}

async function answerWrong(f: ReturnType<typeof authorityFixture>, quizId: string) {
  const content = { kind: "quiz" as const, prompt: "BFS?", answer: "큐", acceptedAnswers: [], choices: ["스택", "큐"], correctChoice: 1,
    topic: "그래프", anchors: [{ tenantId: tenant, artifactId: "n", revisionId: "r", anchor: { kind: "body" as const } }] };
  const it = { ...await proposeExamItem(quizId + "/0", content), validity: { status: "validated" as const, reason: null } };
  await f.runtime.quizSave(owner, quizId, [it]);
  await f.runtime.quizAnswer(owner, { quizId, itemId: it.id, itemRevision: it.revision, sourceRevision: it.sourceRevision, choice: 0,
    hintShown: false, attemptKey: quizId });
}

test("no stored responses reads as no diagnosis", async t => {
  const { read } = await fixture(t);
  const response = await read();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), { status: "no_responses" });
});

test("the student's own responses read back as item feedback and a provisional hypothesis with its label", async t => {
  const { f, read } = await fixture(t);
  await answerWrong(f, "quiz-a");
  const one = await (await read()).json();
  assert.deepEqual([one.status, one.items.length, one.hypotheses.length], ["ok", 1, 0], "one response: review this item only");
  await answerWrong(f, "quiz-b");
  const two = await (await read()).json();
  assert.deepEqual(two.hypotheses.map((h: { topic: string; uncertainty: string }) => [h.topic, h.uncertainty]),
    [["그래프", "잠정 · 서로 다른 퀴즈 2개에서 힌트 없이 틀림 · 기준 2개 (보정 실험)"]]);
});

test("a signed-out, cross-site, non-collecting or query-carrying read is refused", async t => {
  const { read } = await fixture(t);
  assert.equal((await read("/api/student/quiz-diagnosis", { "sec-fetch-site": "same-origin" })).status, 401);
  assert.equal((await read("/api/student/quiz-diagnosis", { cookie, "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await read("/api/student/quiz-diagnosis", { cookie, origin: "https://evil.invalid" })).status, 403);
  assert.equal((await read("/api/student/quiz-diagnosis?topic=x")).status, 400);
  const locked = await fixture(t, []);
  assert.equal((await locked.read()).status, 403);
});
