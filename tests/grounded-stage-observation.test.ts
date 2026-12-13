import assert from "node:assert/strict";
import test from "node:test";
import type { ModelPort } from "../packages/contracts/src/model.js";
import { answerFromEvidence } from "../workers/study/src/grounded-answer.js";
import { observeGroundedAnswer } from "../workers/study/src/stage-observation.js";

const budget = { tokenizerRevision: "chars-1", maxTokens: 400, countInput: (s: string) => s.length };
const shortlist = [
  { corpus: "course" as const, id: "secret-source-id", text: "중간고사 반영률은 30%이며 기말고사 반영률은 40%입니다." },
  { corpus: "course" as const, id: "other-source-id", text: "강의 공지는 매주 월요일에 올라옵니다." },
];
const model: ModelPort = { async generate(req) {
  const e = (JSON.parse(req.input) as { evidence: { id: string }[] }).evidence[0]!.id;
  return { provider: "openrouter", model: "fixture-model", effort: req.effort, text: JSON.stringify({ claims: [
    { text: "중간고사는 30%입니다.", citations: [{ evidence: e, quote: "중간고사 반영률은 30%" }] },
    { text: "기말고사는 50%입니다.", citations: [{ evidence: e, quote: "기말고사 반영률은 40%" }] }] }),
    receipt: { providerRequestId: "fx", inputTokens: 321, outputTokens: 45, accountedUSD: 0.0012, accounting: "conservative-upper-bound" } };
} };
const question = "중간고사 반영률은 몇 %인가요?";

test("an answered request reports tokens and cost per stage, counts only", async () => {
  const answer = await answerFromEvidence({ tenantId: "t", requestId: "r", question, shortlist }, { model, budget });
  const o = observeGroundedAnswer(answer);
  assert.deepEqual(o, { status: "answered",
    rerank: { arm: "native", requested: "native", candidates: 2, fallback: null, inputTokens: null },
    pack: { tokenizerRevision: "chars-1", maxTokens: 400, tokens: o.pack!.tokens, requiredUnits: 0, keptDiscretionary: 1, dropped: 0 },
    generation: { inputTokens: 321, outputTokens: 45, accountedUSD: 0.0012 },
    claims: { kept: 1, removed: 1 }, totals: { paidCalls: 1, accountedUSD: 0.0012 } });
  assert.ok(o.pack!.tokens > 0 && o.pack!.tokens <= 400);
  // Observability must not carry what the student asked or which sources were read.
  const text = JSON.stringify(o);
  for (const secret of ["secret-source-id", "other-source-id", "중간고사", question]) assert.ok(!text.includes(secret), secret);
});

test("a not-found request reports that no paid stage ran", async () => {
  const answer = await answerFromEvidence({ tenantId: "t", requestId: "r", question: "기숙사 신청 기간", shortlist }, { model, budget });
  assert.deepEqual(observeGroundedAnswer(answer), { status: "not-found",
    rerank: { arm: "native", requested: "native", candidates: 2, fallback: null, inputTokens: null },
    pack: null, generation: null, claims: null, totals: { paidCalls: 0, accountedUSD: 0 } });
});
