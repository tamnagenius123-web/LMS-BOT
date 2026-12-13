import { performance } from "node:perf_hooks";
import { MEMO_PLAN_DEFAULTS, planHybridRetrieval, type Corpus, type ProtectedGroup } from "../../packages/core/src/retrieval/hybrid-plan.js";
import { KOREAN_ANALYZER, KOREAN_MORPH_ANALYZER, koreanQueryTerms, koreanTerms } from "../../packages/core/src/retrieval/korean-terms.js";
import { nativeReranker } from "../../packages/core/src/retrieval/rerank.js";
import { packEvidence } from "../../packages/core/src/retrieval/token-packer.js";
import { CORPUS_FAMILIES, eligibleSource, validateEvalCorpus, type CheckedQuery, type EvalCorpus, type EvalSource } from "./corpus.js";
import type { DenseRun } from "./dense.js";
import { defaultStageLimits } from "../../packages/core/src/retrieval-operations.js";
import { admitForPack } from "../../packages/core/src/retrieval/pack-admission.js";

// RAG-07 harness (memo §5.3–5.4): runs the deterministic retrieval arms over the frozen corpus and reports
// per-stage support survival, ranking quality, distractor hits and abstention both ways, macro-averaged by family.
// Arms that need a paid or unavailable route are listed as not run with the reason; they never score zero.
// Each source is one passage, so a support span is retrieved when its source is. The abstention threshold is the
// shipped constant, never fitted to protected labels.

export const EVAL_ARMS = [
  { id: "surface-fts", kind: "surface" }, { id: "korean-sidecar", kind: "sidecar" },
  { id: "sidecar-plan", kind: "plan" }, { id: "sidecar-plan-rerank", kind: "rerank" },
  { id: "sidecar-plan-rerank-pack", kind: "pack" },
  { id: "dense-only", kind: "dense", reason: "needs the paid RAG-03 embedding route; no separately labelled paid run is committed (fixed mock vectors cannot measure embedding quality, memo §5.4)" },
  { id: "hybrid-dense", kind: "hybrid-dense", reason: "needs the paid RAG-03 embedding route for the dense lane; no separately labelled paid run is committed" },
  { id: "hybrid-decider", kind: "not-run", reason: "perplexity/pplx-decider-v1.3 has no OpenRouter endpoint (BA07.1 blocked_source); the arm stays fixture-only" },
] as const;
/** Memo §4.2 course-passage allocation, measured here in code points because no generator tokenizer is pinned. */
export const PACK_BUDGET_CHARS = 3_150;

type Stage = "top10" | "shortlist" | "pack";
export interface QueryResult {
  id: string; family: string; split: string; expect: string; ranking: string[];
  /** null when the arm has no shipped abstention rule (dense-only has no cosine threshold). */
  abstained: boolean | null;
  recall10: number | null; ndcg10: number | null; forbiddenTop10: boolean;
  supportSurvived: Record<Stage, boolean | null>;
}
const METRICS = ["recall10", "ndcg10", "supportTop10", "supportFinal", "forbiddenRate", "correctAbstention", "unnecessaryAbstention"] as const;
export type Metrics = Record<typeof METRICS[number], number | null>;
export type ArmReport = { id: string } & ({ status: "not-run"; reason: string } | {
  status: "run"; queries: QueryResult[]; overall: Metrics; byFamily: Record<string, Metrics>; bySplit: Record<string, Metrics>;
  invariants: { deletedRetrieved: number }; abstainThreshold: { value: number; source: "fixed-constant" } | { value: null; source: "none" };
  tokens: { packChars: { budget: number; max: number; mean: number } } | null; timing: { totalMs: number };
});
export interface EvalReport { corpusRevision: string; arms: ArmReport[] }

const weight = (t: string) => t.startsWith("g:") ? 1 : 2;
function sidecarScore(query: string, text: string): number {
  const terms = koreanQueryTerms(query, KOREAN_MORPH_ANALYZER), own = new Set(koreanTerms(text, KOREAN_MORPH_ANALYZER));
  const total = terms.reduce((n, t) => n + weight(t), 0);
  return total ? terms.reduce((n, t) => n + (own.has(t) ? weight(t) : 0), 0) / total : 0;
}
function surfaceScore(query: string, text: string): number {
  const terms = koreanQueryTerms(query, KOREAN_ANALYZER).filter(t => t.startsWith("s:")), own = new Set(koreanTerms(text, KOREAN_ANALYZER));
  return terms.length ? terms.filter(t => own.has(t)).length / terms.length : 0;
}
const rank = (scored: { id: string; score: number }[]) => scored.filter(s => s.score > 0).sort((a, b) => b.score - a.score).map(s => s.id);

function supportSources(q: CheckedQuery) { return [...new Set(q.supportSets.flat().map(s => s.source))]; }
const covers = (q: CheckedQuery, ids: readonly string[] | null) =>
  ids === null || q.expect === "abstain" ? null : q.supportSets.some(set => set.every(s => ids.includes(s.source)));
function ndcg(relevant: string[], ranking: string[]): number {
  const dcg = ranking.slice(0, 10).reduce((n, id, i) => n + (relevant.includes(id) ? 1 / Math.log2(i + 2) : 0), 0);
  const ideal = relevant.slice(0, 10).reduce((n, _, i) => n + 1 / Math.log2(i + 2), 0);
  return ideal ? dcg / ideal : 0;
}
const mean = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const round = (x: number | null) => x === null ? null : Math.round(x * 1e4) / 1e4;
function metrics(rows: QueryResult[]): Metrics {
  const answer = rows.filter(r => r.expect === "answer"), abstain = rows.filter(r => r.expect === "abstain");
  const rate = (xs: QueryResult[], f: (r: QueryResult) => boolean) => xs.length ? xs.filter(f).length / xs.length : null;
  return { recall10: round(mean(answer.map(r => r.recall10))), ndcg10: round(mean(answer.map(r => r.ndcg10))),
    supportTop10: round(rate(answer, r => !!r.supportSurvived.top10)),
    supportFinal: round(rate(answer, r => !!(r.supportSurvived.pack ?? r.supportSurvived.shortlist ?? r.supportSurvived.top10))),
    forbiddenRate: round(rate(rows, r => r.forbiddenTop10)),
    correctAbstention: rows.some(r => r.abstained === null) ? null : round(rate(abstain, r => !!r.abstained)),
    unnecessaryAbstention: rows.some(r => r.abstained === null) ? null : round(rate(answer, r => !!r.abstained)) };
}
/** Macro average over slices that have the metric, so a strong easy family cannot hide a weak one. */
function macro(slices: Metrics[]): Metrics {
  return Object.fromEntries(METRICS.map(m => [m, round(mean(slices.map(s => s[m])))])) as Metrics;
}
/** The overall macro over families for any subset of an arm's rows (same code as `overall`). */
export function summarizeRows(rows: readonly QueryResult[]): Metrics {
  return macro(CORPUS_FAMILIES.map(f => metrics(rows.filter(r => r.family === f))));
}

type RunKind = "surface" | "sidecar" | "plan" | "rerank" | "pack" | "dense" | "hybrid-dense";
/** RAG-08 stage limits as the harness applies them; the defaults reproduce the shipped RAG-05/06 constants. */
interface Limits { threshold: number; weights: { lexical: number; dense: number }; buffer: number; shortlist: number; links: number; pack: number;
  admission: { thresholdPermille: number; relativeAdmitPermille: number } }
function limitsFrom(stage: Readonly<Record<string, number>> = defaultStageLimits()): Limits {
  const v = (k: string) => { const x = stage[k]; if (typeof x !== "number") throw new RangeError("missing stage limit " + k); return x; };
  return { threshold: v("rerank.relevanceThresholdPermille") / 1000, buffer: v("plan.candidateBuffer"), shortlist: v("plan.shortlist"),
    weights: { lexical: v("fusion.lexicalWeightPermille") / 1000, dense: v("fusion.denseWeightPermille") / 1000 },
    links: v("expand.maxLinkAdditions"), pack: v("pack.courseTokens"),
    // A limit set without the RAG-09 knob is a pre-RAG-09 preset: the relative rule is off for it.
    admission: { thresholdPermille: v("rerank.relevanceThresholdPermille"), relativeAdmitPermille: stage["pack.relativeAdmitPermille"] ?? 0 } };
}
async function runArm(kind: RunKind, q: CheckedQuery, eligible: EvalSource[], dense: DenseRun | undefined, L: Limits): Promise<{ ranking: string[];
  shortlist: string[] | null; pack: string[] | null; abstained: boolean | null; packChars: number | null }> {
  const denseRanking = dense?.rankings[q.id]?.map(([id]) => id).filter(id => eligible.some(s => s.id === id)) ?? null;
  if (kind === "dense") return { ranking: denseRanking!, shortlist: null, pack: null, abstained: null, packChars: null };
  const score = kind === "surface" ? surfaceScore : sidecarScore;
  const scored = eligible.map(s => ({ id: s.id, score: score(q.query, s.text) }));
  const lexical = rank(scored);
  const top = Math.max(0, ...scored.map(s => s.score));
  if (kind === "surface" || kind === "sidecar") return { ranking: lexical, shortlist: null, pack: null, abstained: top < L.threshold, packChars: null };
  const byId = new Map(eligible.map(s => [s.id, s]));
  const lanes = (["course", "wiki", "episode"] as Corpus[]).map(corpus => ({ corpus,
    lexical: lexical.filter(id => byId.get(id)!.corpus === corpus),
    dense: kind === "hybrid-dense" ? denseRanking!.filter(id => byId.get(id)!.corpus === corpus) : null }));
  // Memo §2.4 step 4: a correction and the notice it corrects stay together once either is a candidate.
  const groups: ProtectedGroup[] = eligible.filter(s => s.corrects && byId.has(s.corrects) && (lexical.includes(s.id) || lexical.includes(s.corrects)))
    .map(s => ({ id: "correction:" + s.id, kind: "correction", corpus: "course", members: [s.corrects!, s.id] }));
  const plan = planHybridRetrieval({ lanes, protectedGroups: groups },
    { ...MEMO_PLAN_DEFAULTS, laneWeights: L.weights, maxLinkAdditions: L.links, candidateBuffer: L.buffer, shortlist: L.shortlist,
      bufferQuotas: { course: 40, wiki: 12, episode: 12 } });
  const shortlist = plan.shortlist.map(u => u.id);
  if (kind === "plan") return { ranking: shortlist, shortlist, pack: null, abstained: top < L.threshold, packChars: null };
  const grouped = new Set(groups.flatMap(g => g.members));
  const reranked = await nativeReranker.rerank({ query: q.query, candidates: plan.shortlist.map(u =>
    ({ ...u, text: byId.get(u.id)!.text, ...(grouped.has(u.id) && { groups: ["protected"] }) })) });
  const ranking = reranked.order.map(s => s.id);
  const relevant = reranked.order.some(s => s.score >= L.threshold);
  if (kind === "rerank" || kind === "hybrid-dense") return { ranking, shortlist, pack: null, abstained: !relevant, packChars: null };
  const kept = admitForPack(reranked.order, L.admission).kept;
  const packed = packEvidence(kept.map((s, i) => ({ corpus: s.corpus, id: s.id, label: "E" + (i + 1), text: byId.get(s.id)!.text })),
    { tokenizerRevision: "code-points", maxTokens: L.pack, countInput: t => [...t].length });
  const pack = packed.status === "packed" ? packed.units.map(u => u.id) : packed.sections!.flatMap(s => s.units.map(u => u.id));
  return { ranking, shortlist, pack, abstained: !pack.length, packChars: packed.receipt.tokens };
}

/** `dense` is a separately labelled paid run (evals/rag07/dense.ts); without it the dense arms stay not run. */
/** RAG-08: `limits` applies a preset's stage limits; `split: "development"` scores only development queries, so a tuning
 * run never reads protected labels. Without them the run is the committed RAG-07 baseline. */
export async function runEvaluation(corpus: EvalCorpus, options: { dense?: DenseRun; limits?: Readonly<Record<string, number>>;
  split?: "development" | "protected" } = {}): Promise<EvalReport> {
  const validated = validateEvalCorpus(corpus);
  const sources = validated.sources;
  const queries = options.split ? validated.queries.filter(q => q.split === options.split) : validated.queries;
  const L = limitsFrom(options.limits);
  // Eligibility is code-owned and is production's (corpus.ts eligibleSource, RAG-10).
  const eligible = [...sources.values()].filter(eligibleSource);
  const deleted = new Set([...sources.values()].filter(s => s.deleted).map(s => s.id));
  const arms: ArmReport[] = [];
  for (const arm of EVAL_ARMS) {
    if (arm.kind === "not-run" || ((arm.kind === "dense" || arm.kind === "hybrid-dense") && !options.dense)) {
      arms.push({ id: arm.id, status: "not-run", reason: arm.reason }); continue;
    }
    const started = performance.now();
    const rows: QueryResult[] = [], packChars: number[] = [];
    let deletedRetrieved = 0;
    for (const q of queries) {
      const r = await runArm(arm.kind, q, eligible, options.dense, L);
      const top10 = r.ranking.slice(0, 10);
      deletedRetrieved += r.ranking.filter(id => deleted.has(id)).length;
      if (r.packChars !== null) packChars.push(r.packChars);
      const relevant = supportSources(q);
      rows.push({ id: q.id, family: q.family, split: q.split, expect: q.expect, ranking: top10, abstained: r.abstained,
        recall10: q.expect === "answer" ? relevant.filter(id => top10.includes(id)).length / relevant.length : null,
        ndcg10: q.expect === "answer" ? round(ndcg(relevant, r.ranking)) : null,
        forbiddenTop10: q.forbidden.some(id => top10.includes(id)),
        supportSurvived: { top10: covers(q, top10), shortlist: covers(q, r.shortlist), pack: covers(q, r.pack) } });
    }
    const byFamily = Object.fromEntries(CORPUS_FAMILIES.map(f => [f, metrics(rows.filter(r => r.family === f))]));
    const bySplit = Object.fromEntries(["development", "protected"].map(s =>
      [s, macro(CORPUS_FAMILIES.map(f => metrics(rows.filter(r => r.split === s && r.family === f))).filter(m => m.forbiddenRate !== null))]));
    arms.push({ id: arm.id, status: "run", queries: rows, overall: macro(Object.values(byFamily)), byFamily, bySplit,
      invariants: { deletedRetrieved }, abstainThreshold: arm.kind === "dense" ? { value: null, source: "none" }
        : { value: L.threshold, source: "fixed-constant" },
      tokens: packChars.length ? { packChars: { budget: L.pack, max: Math.max(...packChars),
        mean: Math.round(packChars.reduce((a, b) => a + b, 0) / packChars.length) } } : null,
      timing: { totalMs: Math.round(performance.now() - started) } });
  }
  return { corpusRevision: corpus.revision, arms };
}
