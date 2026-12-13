import assert from "node:assert/strict";
import test from "node:test";
import { DECIDER_MODEL, DECIDER_TOKEN_CEILING, nativeReranker, selectReranker, type DeciderScoringPort,
  type RerankCandidate } from "../packages/core/src/retrieval/rerank.js";

const unit = (id: string, text: string, groups?: string[]): RerankCandidate =>
  ({ corpus: "course", id, text, ...(groups && { groups }) });
const shortlist = [
  unit("u1", "강의 일정은 매주 월요일에 공지됩니다."),
  unit("u2", "중간고사 반영률은 30%이며 기말고사는 40%입니다."),
  unit("u3", "출석은 '출석' 표시로만 판정합니다.", ["notice"]),
  unit("u4", "중간고사 범위는 3주차부터 7주차까지입니다."),
];
const query = "중간고사 반영률은 몇 %인가요?";
const chars = (text: string) => text.length;

test("the shipped default is the deterministic native reranker and it never drops a candidate", async () => {
  const port = selectReranker();
  assert.equal(port.arm, "native");
  const first = await port.rerank({ query, candidates: shortlist });
  assert.deepEqual(first, await selectReranker().rerank({ query, candidates: shortlist }));
  assert.equal(first.receipt.arm, "native");
  assert.equal(first.receipt.requested, "native");
  assert.equal(first.order.length, shortlist.length);
  assert.deepEqual(first.order.map(s => s.id).slice(0, 2), ["u2", "u4"]);
  assert.deepEqual(first.order.map(s => s.rank), [1, 2, 3, 4]);
  // A protected unit that scores zero is still present and labelled; learned order never removes it.
  const notice = first.order.find(s => s.id === "u3")!;
  assert.equal(notice.protected, true);
  assert.ok(first.order.every(s => s.score >= 0 && s.score <= 1));
});

test("native ties keep the incoming fused order", async () => {
  const tied = await nativeReranker.rerank({ query: "무관한 질문", candidates: shortlist });
  assert.deepEqual(tied.order.map(s => s.id), ["u1", "u2", "u3", "u4"]);
  assert.ok(tied.order.every(s => s.score === 0));
});

test("the shortlist is bounded and unique", async () => {
  const many = Array.from({ length: 25 }, (_, i) => unit("x" + i, "본문"));
  await assert.rejects(nativeReranker.rerank({ query, candidates: many }), RangeError);
  await assert.rejects(nativeReranker.rerank({ query, candidates: [shortlist[0]!, shortlist[0]!] }), RangeError);
  await assert.rejects(nativeReranker.rerank({ query: " ", candidates: shortlist }), RangeError);
});

function fixtureDecider(reply: (ids: string[]) => Awaited<ReturnType<DeciderScoringPort["score"]>>) {
  const calls: Parameters<DeciderScoringPort["score"]>[0][] = [];
  const port: DeciderScoringPort = { async score(request) { calls.push(request); return reply(request.questions.map(q => q.id)); } };
  return { port, calls };
}

test("the Decider arm is an explicit experiment: pinned non-free model, independent questions in pinned order", async () => {
  const { port, calls } = fixtureDecider(ids => ({ model: DECIDER_MODEL,
    scores: ids.map(id => ({ id, score: id === "q4" ? 0.9 : id === "q2" ? 0.7 : 0.1 })) }));
  const reranker = selectReranker({ arm: "decider", decider: { port, countInput: chars } });
  assert.equal(reranker.arm, "decider");
  const result = await reranker.rerank({ query, candidates: shortlist });
  assert.equal(DECIDER_MODEL, "perplexity/pplx-decider-v1.3");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.model, DECIDER_MODEL);
  // Positional question ids: no internal candidate ID or locator leaves for the provider.
  assert.deepEqual(calls[0]!.questions.map(q => q.id), ["q1", "q2", "q3", "q4"]);
  assert.deepEqual(calls[0]!.questions.map(q => q.passage), shortlist.map(c => c.text));
  assert.ok(calls[0]!.questions.every(q => q.query === query));
  assert.deepEqual(result.order.map(s => s.id), ["u4", "u2", "u1", "u3"]);
  assert.deepEqual(result.receipt, { arm: "decider", requested: "decider", model: DECIDER_MODEL,
    candidates: 4, inputTokens: result.receipt.inputTokens });
  assert.ok(result.receipt.inputTokens! > 0);
});

test("every Decider failure falls back to the native order with an honest reason and no second call", async () => {
  const native = await nativeReranker.rerank({ query, candidates: shortlist });
  const cases: [string, DeciderScoringPort, string][] = [
    ["provider-failed", { score: async () => { throw new Error("404 No endpoints found"); } }, "provider failure"],
    ["unpinned-model", fixtureDecider(ids => ({ model: DECIDER_MODEL + ":free", scores: ids.map(id => ({ id, score: 0.5 })) })).port, ":free route"],
    ["invalid-output", fixtureDecider(ids => ({ model: DECIDER_MODEL, scores: ids.slice(1).map(id => ({ id, score: 0.5 })) })).port, "missing score"],
    ["invalid-output", fixtureDecider(ids => ({ model: DECIDER_MODEL, scores: ids.map(id => ({ id, score: 2 })) })).port, "score outside [0,1]"],
    ["invalid-output", fixtureDecider(ids => ({ model: DECIDER_MODEL, scores: [...ids, ids[0]!].map(id => ({ id, score: 0.5 })) })).port, "duplicate score"],
  ];
  for (const [reason, port, label] of cases) {
    const result = await selectReranker({ arm: "decider", decider: { port, countInput: chars } }).rerank({ query, candidates: shortlist });
    assert.deepEqual(result.order, native.order, label);
    assert.equal(result.receipt.arm, "native", label);
    assert.equal(result.receipt.requested, "decider", label);
    assert.equal(result.receipt.fallback, reason, label);
  }
});

test("the 12,000-token reranking ceiling counts query repetition and instructions before any call", async () => {
  assert.equal(DECIDER_TOKEN_CEILING, 12_000);
  const { port, calls } = fixtureDecider(ids => ({ model: DECIDER_MODEL, scores: ids.map(id => ({ id, score: 0.5 })) }));
  // Each passage is short, but 24 repetitions of a long query exceed the ceiling.
  const long = Array.from({ length: 24 }, (_, i) => unit("p" + i, "짧은 본문"));
  const result = await selectReranker({ arm: "decider", decider: { port, countInput: chars } })
    .rerank({ query: "질".repeat(500), candidates: long });
  assert.equal(calls.length, 0);
  assert.equal(result.receipt.fallback, "token-ceiling");
  assert.equal(result.order.length, 24);
});
