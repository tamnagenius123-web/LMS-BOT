import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { retrievableLifecycle } from "../../packages/contracts/src/retrieval.js";

// RAG-07: the protected Korean evaluation corpus (RAG memo §5.1). Ground truth is stable source coordinates: each
// support is a (source, quote) pair that must occur exactly once in a source whose bytes are pinned by SHA-256, so
// changing chunk size never changes what counts as evidence (§5.3). This committed corpus is synthetic and has not
// been adjudicated by Korean-speaking annotators; it exercises the harness and fixtures, not real-course quality.

export const CORPUS_FAMILIES = ["course-rules", "course-terminology", "course-transcript", "course-table",
  "course-multisource", "course-unanswerable", "wiki", "episode"] as const;
export type CorpusFamily = typeof CORPUS_FAMILIES[number];
export interface EvalSource {
  id: string; corpus: "course" | "wiki" | "episode"; kind: string; text: string; sha256: string;
  domain?: string; course?: string; section?: string; term?: string; corrects?: string;
  status?: "confirmed" | "superseded" | "proposed" | "contested";
  actor?: "user" | "assistant"; date?: string; deleted?: boolean;
}
export interface EvalQuery {
  id: string; family: CorpusFamily; group: string; split: "development" | "protected"; query: string;
  expect: "answer" | "abstain";
  /** Alternative minimal support sets; each set is a list of [sourceId, verbatim quote] that must all be retrieved. */
  supports: [string, string][][];
  /** Sources that must never be presented as support for this query. */
  forbidden: string[];
  /** Critical values the answer must state exactly (dates, numbers, negations). */
  critical: string[];
}
export interface EvalCorpus { revision: string; provenance: string; sources: EvalSource[]; queries: EvalQuery[] }
export interface SupportSpan { source: string; quote: string; start: number; end: number }
export type CheckedQuery = Omit<EvalQuery, "supports"> & { supportSets: SupportSpan[][] };

const SHAPE: Record<CorpusFamily, number> = { "course-rules": 12, "course-terminology": 12, "course-transcript": 12,
  "course-table": 12, "course-multisource": 12, "course-unanswerable": 12, wiki: 24, episode: 24 };

/** Production eligibility for a corpus source (memo §2.4 step 1; RAG-10): never a deleted episode, and a learner entry
 *  only when the shared retrieval predicate admits it. The synthetic entries are the owner's own; no derived context. */
export function eligibleSource(s: EvalSource): boolean {
  return !s.deleted && (s.corpus !== "wiki" || retrievableLifecycle(s.status ?? "proposed", { confirmedByOwner: true, allowDerived: false }));
}

export function loadEvalCorpus(path = new URL("./corpus.json", import.meta.url)): EvalCorpus {
  return JSON.parse(readFileSync(path, "utf8")) as EvalCorpus;
}

export function validateEvalCorpus(corpus: EvalCorpus): { sources: Map<string, EvalSource>; queries: CheckedQuery[] } {
  const fail = (message: string): never => { throw new Error("invalid RAG-07 corpus: " + message); };
  const sources = new Map<string, EvalSource>();
  for (const s of corpus.sources) {
    if (sources.has(s.id)) fail("duplicate source " + s.id);
    if (createHash("sha256").update(s.text).digest("hex") !== s.sha256) fail("sha256 mismatch for " + s.id);
    sources.set(s.id, s);
  }
  const ids = new Set<string>(), sides = new Map<string, string>();
  const queries = corpus.queries.map((q): CheckedQuery => {
    if (ids.has(q.id)) fail("duplicate query " + q.id);
    ids.add(q.id);
    if (!CORPUS_FAMILIES.includes(q.family) || !q.query.trim() || !q.group) fail("malformed query " + q.id);
    if (sides.has(q.group) && sides.get(q.group) !== q.split) fail(`group ${q.group} is split across development and protected`);
    sides.set(q.group, q.split);
    for (const id of q.forbidden) if (!sources.has(id)) fail(`unknown source ${id} in ${q.id}`);
    if ((q.expect === "abstain") !== (q.supports.length === 0)) fail(`${q.id}: abstain queries have no support and answers have some`);
    const supportSets = q.supports.map(set => {
      if (!set.length) fail(`${q.id}: empty support set`);
      return set.map(([id, quote]) => {
        const source = sources.get(id) ?? fail(`unknown source ${id} in ${q.id}`);
        if (q.forbidden.includes(id)) fail(`${q.id}: ${id} is both support and forbidden`);
        if (source.deleted) fail(`${q.id}: deleted source ${id} cannot be support`);
        const start = source.text.indexOf(quote);
        if (!quote.trim() || start < 0 || source.text.indexOf(quote, start + 1) >= 0) fail(`${q.id}: quote must occur exactly once in ${id}`);
        return { source: id, quote, start, end: start + quote.length };
      });
    });
    return { ...q, supportSets };
  });
  for (const f of CORPUS_FAMILIES) {
    if (queries.filter(q => q.family === f).length !== SHAPE[f]) fail(`family ${f} must have ${SHAPE[f]} queries`);
  }
  const dev = queries.filter(q => q.split === "development").length;
  if (dev !== 30 || queries.length - dev !== 90) fail("split must be 30 development and 90 protected");
  return { sources, queries };
}
