import assert from "node:assert/strict";
import test from "node:test";
import { ModelFault, type ModelPort, type ModelRequest } from "../packages/contracts/src/model.js";
import type { RerankCandidate } from "../packages/core/src/retrieval/rerank.js";
import type { PackBudget } from "../packages/core/src/retrieval/token-packer.js";
import { answerFromEvidence, NOT_FOUND_MESSAGE } from "../workers/study/src/grounded-answer.js";
import { buildSectionedPage, MISSING_SECTION_NOTE } from "../workers/study/src/sectioned-page.js";

// Fixture model outputs only: no provider is called.
function fixtureModel(reply: (req: ModelRequest) => string) {
  const calls: ModelRequest[] = [];
  const port: ModelPort = { async generate(req) { calls.push(req); return { provider: "openrouter", model: "fixture-model",
    effort: req.effort, text: reply(req),
    receipt: { providerRequestId: "fx-" + calls.length, inputTokens: 100, outputTokens: 50, accountedUSD: 0.001, accounting: "conservative-upper-bound" } }; } };
  return { port, calls };
}
const budget: PackBudget = { tokenizerRevision: "chars-1", maxTokens: 400, countInput: s => s.length };
const unit = (id: string, text: string, groups?: string[]): RerankCandidate => ({ corpus: "course", id, text, ...(groups && { groups }) });
const shortlist = [
  unit("weekly", "강의 공지는 매주 월요일에 올라옵니다."),
  unit("grading", "중간고사 반영률은 30%이며 기말고사 반영률은 40%입니다."),
  unit("scope", "중간고사 범위는 3주차부터 7주차까지입니다."),
];
const base = { tenantId: "t1", requestId: "r1" };
const evidenceOf = (req: ModelRequest) => (JSON.parse(req.input) as { evidence: { id: string; text: string }[] }).evidence;

test("a cited answer: reranked, packed, generated from fixture output and source-checked claim by claim", async () => {
  const { port, calls } = fixtureModel(req => {
    const e = evidenceOf(req).find(p => p.text.includes("반영률"))!.id;
    return JSON.stringify({ claims: [
      { text: "중간고사는 성적의 30%를 차지합니다.", citations: [{ evidence: e, quote: "중간고사 반영률은 30%" }] },
      { text: "중간고사는 35%라는 설명도 있습니다.", citations: [{ evidence: e, quote: "중간고사 반영률은 30%" }] },
    ] });
  });
  const result = await answerFromEvidence({ ...base, question: "중간고사 반영률은 몇 %인가요?", shortlist }, { model: port, budget });
  assert.equal(result.status, "answered");
  if (result.status !== "answered") return;
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.task, "notebook-answer");
  // Below-threshold passages never reach the model.
  assert.ok(evidenceOf(calls[0]!).every(p => !p.text.includes("월요일")));
  assert.deepEqual(result.claims.map(c => c.text), ["중간고사는 성적의 30%를 차지합니다."]);
  assert.equal(result.claims[0]!.support[0]!.id, "grading");
  assert.deepEqual(result.removed.map(r => r.reason), ["number-not-in-source"]);
  assert.deepEqual(Object.keys(result.map), ["C1"]);
  assert.equal(result.rerank.arm, "native");
  assert.ok(result.pack.tokens <= budget.maxTokens);
});

test("nothing above the relevance threshold: the answer says it is not in the sources and no model call is made", async () => {
  const { port, calls } = fixtureModel(() => { throw new Error("must not be called"); });
  const result = await answerFromEvidence({ ...base, question: "기숙사 신청 기간은 언제인가요?", shortlist }, { model: port, budget });
  assert.equal(result.status, "not-found");
  assert.equal(result.status === "not-found" && result.message, NOT_FOUND_MESSAGE);
  assert.equal(calls.length, 0);
});

test("no supported claim, no route or a provider fault returns the evidence without generated text", async () => {
  const unsupported = fixtureModel(() => JSON.stringify({ claims: [{ text: "시험은 50%입니다.", citations: [] }] }));
  const r1 = await answerFromEvidence({ ...base, question: "중간고사 반영률", shortlist }, { model: unsupported.port, budget });
  assert.equal(r1.status === "evidence-only" && r1.reason, "no_supported_claim");
  const r2 = await answerFromEvidence({ ...base, question: "중간고사 반영률", shortlist }, { model: null, budget });
  assert.equal(r2.status === "evidence-only" && r2.reason, "no_route");
  const faulty: ModelPort = { async generate() { throw new ModelFault("budget_wait", "daily cap"); } };
  const r3 = await answerFromEvidence({ ...base, question: "중간고사 반영률", shortlist }, { model: faulty, budget });
  assert.equal(r3.status === "evidence-only" && r3.reason, "budget_wait");
  const garbage = fixtureModel(() => "not json");
  const r4 = await answerFromEvidence({ ...base, question: "중간고사 반영률", shortlist }, { model: garbage.port, budget });
  assert.equal(r4.status === "evidence-only" && r4.reason, "invalid_output");
  assert.ok(r4.status === "evidence-only" && r4.evidence.some(e => e.id === "grading"));
});

test("a sectioned page writes covered sections and marks uncovered ones honestly as missing", async () => {
  const { port, calls } = fixtureModel(req => {
    const [first] = evidenceOf(req);
    const quote = first!.text.slice(0, 12);
    return JSON.stringify({ claims: [{ text: quote + " 라고 안내되어 있습니다.", citations: [{ evidence: first!.id, quote }] }] });
  });
  const page = await buildSectionedPage({ ...base, sections: [
    { id: "grading", title: "성적 반영", query: "중간고사 반영률", shortlist },
    { id: "scope", title: "시험 범위", query: "중간고사 범위 주차", shortlist },
    { id: "makeup", title: "결시 처리", query: "결시 사유서 제출", shortlist },
  ] }, { model: port, budget });
  assert.deepEqual(page.sections.map(s => [s.id, s.status]), [["grading", "written"], ["scope", "written"], ["makeup", "missing"]]);
  const missing = page.sections[2]!;
  assert.equal(missing.status === "missing" && missing.note, MISSING_SECTION_NOTE);
  assert.equal(missing.status === "missing" && missing.reason, "not-found");
  assert.deepEqual(page.coverage, { required: 3, written: 2, evidenceOnly: 0, missing: ["makeup"] });
  // Each section is separately budgeted and requested; the uncovered one spends nothing.
  assert.deepEqual(calls.map(c => c.requestId), ["r1:grading", "r1:scope"]);
  for (const s of page.sections) if (s.status === "written") assert.ok(s.claims.every(c => c.support.length > 0));
});
