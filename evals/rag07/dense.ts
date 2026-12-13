import { performance } from "node:perf_hooks";
import { QWEN_EMBEDDING_MODEL } from "../../packages/contracts/src/provider-connection.js";
import { hostedEmbeddingProfile, MAX_EMBEDDING_INPUTS, prepareEmbeddingBatch, readEmbeddingVectors } from "../../packages/providers/src/embedding-batch.js";
import { loadEmbeddingTokenizer } from "../../packages/runtime/src/embedding-tokenizers.js";
import { eligibleSource, validateEvalCorpus, type EvalCorpus } from "./corpus.js";

// RAG-07 slice 4: the dense lane for the dense-only and hybrid-dense arms, as a separately labelled paid run (memo §5).
// The route is the RAG-03 pin (qwen/qwen3-embedding-8b at 1,024 dimensions) and batches go through the production
// helpers and the pinned Qwen tokenizer, so queries carry the same instruction prefix, batches the same token limits and
// vectors the same checks as RAG-05. A hard cap is checked in code before every call against 1.5 times the pinned
// tokenizer's count, before the run starts and again before each call. Deleted
// sources are never sent. Only per-query rankings are kept: vectors are not committed.

export const RUN_CAP_LIMIT_USD = 1;
export class SpendCapExceeded extends Error {}
export class SpendCap {
  spentUsd = 0;
  constructor(readonly capUsd: number, readonly usdPerToken: number) {
    if (!(capUsd > 0 && capUsd <= RUN_CAP_LIMIT_USD) || !(usdPerToken > 0 && Number.isFinite(usdPerToken))) throw new RangeError("invalid spend cap");
  }
  reserve(upperTokens: number): void {
    if (this.spentUsd + upperTokens * this.usdPerToken > this.capUsd) throw new SpendCapExceeded(`spend cap ${this.capUsd} USD would be exceeded`);
  }
  settle(costUsd: number): void { this.spentUsd += costUsd; }
}
/** One embeddings request: `input` strings in order; the reply as the provider returned it. */
export type EmbedCall = (input: string[]) => Promise<{ model: string; id?: string; usage: { prompt_tokens: number; cost?: number }; data: unknown }>;
export interface DenseRun {
  label: string; model: string; dimensions: number; usdPerToken: number; calls: number; promptTokens: number; costUsd: number;
  latencyMs: { total: number; p50: number; p95: number };
  /** query id → [source id, cosine] for every eligible source, best first (ties by source order). */
  rankings: Record<string, [string, number][]>;
}

/** Headroom over the pinned tokenizer's count for the pre-call reservation. */
export const CAP_TOKEN_HEADROOM = 1.5;
const percentile = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))] ?? 0;

export async function embedCorpus(corpus: EvalCorpus, call: EmbedCall, cap: SpendCap): Promise<DenseRun> {
  const { sources, queries } = validateEvalCorpus(corpus);
  const tokenizer = await loadEmbeddingTokenizer(QWEN_EMBEDDING_MODEL);
  const profile = hostedEmbeddingProfile({ model: QWEN_EMBEDDING_MODEL, modelRevision: "openrouter-listing",
    tokenizerRevision: tokenizer.revision, priceSnapshot: "openrouter-listing", payerRef: "rag07-eval" });
  const upperTokens = (input: string[]) => Math.ceil(input.reduce((n, t) => n + tokenizer.countInput(t), 0) * CAP_TOKEN_HEADROOM);
  const eligible = [...sources.values()].filter(eligibleSource);
  const items = [
    ...eligible.map(s => ({ key: "s:" + s.id, role: "document" as const,
      text: [s.corpus, s.kind, s.course, s.section, s.term].filter(Boolean).join(" · ") + "\n" + s.text })),
    ...queries.map(q => ({ key: "q:" + q.id, role: "query" as const, text: q.query })),
  ];
  // Reserve the whole run first, then each call: nothing is sent unless the whole run fits under the cap.
  const batches: { keys: string[]; input: string[] }[] = [];
  for (let i = 0; i < items.length; i += MAX_EMBEDDING_INPUTS) {
    const slice = items.slice(i, i + MAX_EMBEDDING_INPUTS);
    batches.push({ keys: slice.map(x => x.key), input: prepareEmbeddingBatch(profile, profile, slice, tokenizer).input });
  }
  cap.reserve(batches.reduce((n, b) => n + upperTokens(b.input), 0));
  const vectors = new Map<string, number[]>();
  const latencies: number[] = [];
  let promptTokens = 0, calls = 0;
  for (const batch of batches) {
    cap.reserve(upperTokens(batch.input));
    const started = performance.now();
    const reply = await call(batch.input);
    latencies.push(performance.now() - started);
    calls++;
    const cost = reply.usage?.cost;
    if (typeof cost !== "number" || !Number.isFinite(cost) || cost < 0) throw new Error("embedding charge unknown; run stopped");
    cap.settle(cost);
    if (reply.model !== QWEN_EMBEDDING_MODEL) throw new Error("unexpected embedding model " + reply.model);
    promptTokens += reply.usage.prompt_tokens;
    const read = readEmbeddingVectors(reply.data, batch.input.length);
    if (!read) throw new Error("malformed embedding vectors; run stopped");
    batch.keys.forEach((k, i) => vectors.set(k, read[i]!));
  }
  const dot = (a: number[], b: number[]) => a.reduce((n, x, i) => n + x * b[i]!, 0);
  const rankings: DenseRun["rankings"] = {};
  for (const q of queries) {
    const qv = vectors.get("q:" + q.id)!;
    rankings[q.id] = eligible.map((s, i) => ({ id: s.id, i, cos: Math.round(dot(qv, vectors.get("s:" + s.id)!) * 1e4) / 1e4 }))
      .sort((a, b) => b.cos - a.cos || a.i - b.i).map(r => [r.id, r.cos]);
  }
  return { label: "paid run, separately labelled (memo §5); synthetic corpus", model: QWEN_EMBEDDING_MODEL, dimensions: 1024,
    usdPerToken: cap.usdPerToken, calls, promptTokens, costUsd: Math.round(cap.spentUsd * 1e10) / 1e10,
    latencyMs: { total: Math.round(latencies.reduce((a, b) => a + b, 0)), p50: Math.round(percentile(latencies, 0.5)),
      p95: Math.round(percentile(latencies, 0.95)) }, rankings };
}
