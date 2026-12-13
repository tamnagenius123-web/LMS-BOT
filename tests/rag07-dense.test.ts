import assert from "node:assert/strict";
import test from "node:test";
import { loadEvalCorpus } from "../evals/rag07/corpus.js";
import { embedCorpus, SpendCap, SpendCapExceeded, type EmbedCall } from "../evals/rag07/dense.js";
import { runEvaluation } from "../evals/rag07/harness.js";

// Fixture embedding route only: deterministic unit vectors from a text hash. No network, no spend.
function fakeVector(text: string): number[] {
  const v = Array.from({ length: 1024 }, (_, i) => Math.sin((i + 1) * [...text].reduce((h, c) => (h * 31 + c.codePointAt(0)!) % 9973, 7)));
  const norm = Math.hypot(...v);
  return v.map(x => x / norm);
}
function fixtureRoute(model = "qwen/qwen3-embedding-8b") {
  const sent: string[][] = [];
  const call: EmbedCall = async input => {
    sent.push(input);
    return { model, id: "gen-fixture-" + sent.length, usage: { prompt_tokens: input.join("").length, cost: input.join("").length * 1e-8 },
      data: input.map((t, index) => ({ index, embedding: fakeVector(t) })) };
  };
  return { call, sent };
}
const corpus = loadEvalCorpus();

test("the spend cap refuses before any call when the upper-bound estimate would exceed it", async () => {
  const route = fixtureRoute();
  await assert.rejects(embedCorpus(corpus, route.call, new SpendCap(1e-9, 1e-8)), SpendCapExceeded);
  assert.equal(route.sent.length, 0);
  assert.throws(() => new SpendCap(1.01, 1e-8), RangeError);
});

test("the paid run embeds only eligible text, uses the RAG-05 query instruction and records usage, cost and latency", async () => {
  const route = fixtureRoute();
  const run = await embedCorpus(corpus, route.call, new SpendCap(1, 1e-8));
  const all = route.sent.flat();
  // Queries may mention deleted topics; no document input may carry a deleted episode's text.
  const documents = all.filter(t => !t.startsWith("Instruct: "));
  // 50 non-deleted sources minus 5 learner entries production would not admit (RAG-10).
  assert.equal(documents.length, 45);
  assert.ok(!documents.some(t => t.includes("통계 약점 메모를 남김") || t.includes("개인 일정 메모를 남김")), "deleted episodes are never sent");
  assert.ok(route.sent.every(batch => batch.length <= 6));
  assert.equal(all.filter(t => t.startsWith("Instruct: Given a Korean university course query")).length, 120);
  assert.equal(run.model, "qwen/qwen3-embedding-8b");
  assert.equal(run.calls, route.sent.length);
  assert.equal(run.promptTokens, all.join("").length);
  assert.ok(run.costUsd > 0 && run.costUsd <= 1);
  assert.ok(run.latencyMs.p50 >= 0 && run.latencyMs.p95 >= run.latencyMs.p50);
  assert.equal(Object.keys(run.rankings).length, 120);
  assert.ok(Object.values(run.rankings).every(r => r.length === 45 && !r.some(([id]) => id === "e5" || id === "e10")));
  assert.match(run.label, /paid/);
});

test("a response from another model or with malformed vectors stops the run instead of being scored", async () => {
  await assert.rejects(embedCorpus(corpus, fixtureRoute("qwen/qwen3-embedding-8b:free").call, new SpendCap(1, 1e-8)), /model/);
  const bad: EmbedCall = async input => ({ model: "qwen/qwen3-embedding-8b", usage: { prompt_tokens: 1, cost: 0 },
    data: input.map((_, index) => ({ index, embedding: [1, 2, 3] })) });
  await assert.rejects(embedCorpus(corpus, bad, new SpendCap(1, 1e-8)), /vectors/);
});

test("with a dense run the dense arms are scored like the others; without one they stay not run", async () => {
  const dense = await embedCorpus(corpus, fixtureRoute().call, new SpendCap(1, 1e-8));
  const report = await runEvaluation(corpus, { dense });
  const only = report.arms.find(a => a.id === "dense-only")!, hybrid = report.arms.find(a => a.id === "hybrid-dense")!;
  assert.ok(only.status === "run" && hybrid.status === "run");
  if (only.status !== "run" || hybrid.status !== "run") return;
  assert.equal(only.queries.length, 120);
  // No shipped cosine threshold exists, so dense-only abstention is not scored rather than scored as zero.
  assert.equal(only.overall.correctAbstention, null);
  assert.equal(hybrid.abstainThreshold.source, "fixed-constant");
  assert.equal(only.invariants.deletedRetrieved + hybrid.invariants.deletedRetrieved, 0);
  assert.equal(report.arms.find(a => a.id === "hybrid-decider")!.status, "not-run");
  const without = await runEvaluation(corpus);
  assert.equal(without.arms.find(a => a.id === "dense-only")!.status, "not-run");
});
