import assert from "node:assert/strict";
import test from "node:test";
import { loadEvalCorpus } from "../evals/rag07/corpus.js";
import { compareMatched } from "../evals/rag08/matched-eval.js";
import { admitForPack } from "../packages/core/src/retrieval/pack-admission.js";
import { admitRetrievalTuning, defaultStageLimits, RETRIEVAL_STAGE_LIMITS } from "../packages/core/src/retrieval-operations.js";
import { answerFromEvidence } from "../workers/study/src/grounded-answer.js";

// RAG-09: when the grounded path answers, admit candidates that score at least a fraction of the top score as well as
// those at or above the absolute threshold, so a sibling passage of a multi-source support set is not cut. The answer
// gate (abstain when nothing reaches the threshold) is unchanged. Developed on the development split only.
const unit = (id: string, score: number, protectedUnit = false) => ({ corpus: "course" as const, id, score, rank: 0, protected: protectedUnit });

test("relative admission keeps a sibling that the absolute cut drops, and changes nothing when off or when abstaining", () => {
  const order = [unit("a", 0.25), unit("b", 0.161), unit("c", 0.1), unit("z", 0), unit("p", 0, true)];
  assert.deepEqual(admitForPack(order, { thresholdPermille: 200, relativeAdmitPermille: 0 }),
    { answering: true, kept: [order[0], order[4]] });
  assert.deepEqual(admitForPack(order, { thresholdPermille: 200, relativeAdmitPermille: 600 }),
    { answering: true, kept: [order[0], order[1], order[4]] });
  // A zero score is never admitted by the relative rule, however low the fraction.
  assert.ok(!admitForPack(order, { thresholdPermille: 200, relativeAdmitPermille: 1 }).kept.some(s => s.id === "z"));
  // The answer gate is untouched: nothing at or above the threshold means no pack at all.
  const weak = [unit("a", 0.15), unit("b", 0.14)];
  assert.deepEqual(admitForPack(weak, { thresholdPermille: 200, relativeAdmitPermille: 900 }), { answering: false, kept: [] });
});

test("the knob is registered, off by default and bounded, so an untuned preset is today's behaviour", () => {
  assert.deepEqual(RETRIEVAL_STAGE_LIMITS["pack.relativeAdmitPermille"], { min: 0, max: 1000, default: 0 });
  assert.equal(defaultStageLimits()["pack.relativeAdmitPermille"], 0);
});

test("on the matched development inputs the rule recovers support with zero regressions and is admissible", async () => {
  const corpus = loadEvalCorpus();
  const base = { id: "rag05@r1", revision: 1, profileId: "rag05", stageLimits: defaultStageLimits(), rollbackOf: null };
  const proposed = { ...base, id: "rag05@r2", revision: 2, stageLimits: { ...defaultStageLimits(), "pack.relativeAdmitPermille": 600 } };
  const cmp = await compareMatched(corpus, base, proposed);
  assert.deepEqual(cmp.regressions, []);
  assert.ok(cmp.proposed.metrics.supportFinal! > cmp.base.metrics.supportFinal!, `${cmp.proposed.metrics.supportFinal} vs ${cmp.base.metrics.supportFinal}`);
  assert.equal(admitRetrievalTuning({ tenantId: "t", basePreset: base, proposedPreset: proposed, evaluation: cmp.proposed.evaluation }).status,
    "accepted_for_trial");
});

test("the grounded answer path uses the same admission rule when the active preset turns it on", async () => {
  // W22's own passages (synthetic corpus): the goal entry tops at 0.25; the lecture line scores 0.161, about 0.64 of it.
  const shortlist = [
    { corpus: "course" as const, id: "goal", text: "목표: 자료구조 기말고사 A 이상." },
    { corpus: "course" as const, id: "exam", text: "힙은 완전 이진 트리고요 삽입은 O(log n)입니다. 시험에 힙 정렬 코드 전체를 쓰라고는 안 할 거예요. 대신 시간 복잡도는 꼭 물어봅니다." },
    { corpus: "course" as const, id: "other", text: "강의 공지는 매주 월요일에 올라옵니다." },
  ];
  const budget = { tokenizerRevision: "chars-1", maxTokens: 400, countInput: (s: string) => s.length };
  const question = "자료구조 A 목표 기준으로 시험에 꼭 나오는 거 뭐야?";
  const off = await answerFromEvidence({ tenantId: "t", requestId: "r", question, shortlist }, { model: null, budget });
  const on = await answerFromEvidence({ tenantId: "t", requestId: "r", question, shortlist },
    { model: null, budget, limits: { ...defaultStageLimits(), "pack.relativeAdmitPermille": 600 } });
  const ids = (a: typeof off) => a.status === "evidence-only" ? a.evidence.map(e => e.id) : [];
  assert.deepEqual([ids(off), ids(on)], [["goal"], ["goal", "exam"]]);
});

test("the committed activation record is what the code produces: chosen on development, activated, protected run once", async () => {
  const { readFileSync } = await import("node:fs");
  const { buildActivation, renderActivation } = await import("../evals/rag09/activation.js");
  const record = await buildActivation(loadEvalCorpus());
  assert.equal(readFileSync(new URL("../evals/rag09/ACTIVATION.md", import.meta.url), "utf8"), renderActivation(record));
  assert.equal(record.chosen?.value, 600);
  assert.ok(record.sweep.every(r => r.sample.split === "development" && r.sample.significance === "not-tested"));
  assert.equal(record.activation?.status, "activated");
  assert.deepEqual(record.activation?.entries, [["seed", "rag05@r1"], ["activate", "rag05@r2"]]);
  assert.equal(record.protectedRun?.active?.queries, 90);
});
