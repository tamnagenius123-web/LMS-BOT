import type { RetrievalCandidate } from "../../../contracts/src/retrieval.js";

/** RAG memo §2.4 bounded query plan, steps 3–6 without a neural reranker (memo §2.5 fallback):
 * per-corpus lexical/dense candidates, reciprocal-rank fusion within each corpus, protected
 * evidence groups that no cutoff may drop, bounded anchor/neighbor/distant additions, the
 * candidate buffer, the rerank shortlist and a receipt of every decision. Pure and deterministic. */
export type Corpus = RetrievalCandidate["corpus"];
export type Lane = "lexical" | "dense";
export type LinkKind = "anchor" | "neighbor" | "distant";
/** Memo §2.4 step 4 names these groups; "selected-source" is RAG-05.1's per-original witness. */
export type ProtectedGroupKind = "current-notice" | "correction" | "contradiction-pair" | "table-group"
  | "multi-source-support" | "selected-source";

export interface HybridLanes {
  corpus: Corpus;
  /** Eligible IDs, best first. */
  lexical: readonly string[];
  /** Null when the dense projection is unavailable: fusion then reduces to lexical order. */
  dense: readonly string[] | null;
}
export interface ProtectedGroup { id: string; kind: ProtectedGroupKind; corpus: Corpus; members: readonly string[] }
export interface CandidateLink { from: PlannedUnit; to: PlannedUnit; kind: LinkKind }
export interface HybridPlanInput {
  lanes: readonly HybridLanes[];
  protectedGroups?: readonly ProtectedGroup[];
  /** Explicit typed links; a seed expands in this order. */
  links?: readonly CandidateLink[];
}

export interface HybridPlanParameters {
  /** Lane depth per corpus (memo step 3: course 30, wiki 6, episodes 4 per lane). */
  laneDepth: Record<Corpus, number>;
  /** Memo §2.2: fixed constant such as 60, equal dense/lexical weights until tuned on development data. */
  rrfConstant: number;
  laneWeights: Record<Lane, number>;
  /** Memo step 5: at most eight anchor/neighbor/distant additions overall. */
  maxLinkAdditions: number;
  /** Memo step 5: about 64 records. */
  candidateBuffer: number;
  /** Memo step 6: at most 24 candidate units overall. */
  shortlist: number;
  /** Memo step 5 requires corpus quotas but states no numbers: every corpus with lanes needs one. */
  bufferQuotas: Partial<Record<Corpus, number>>;
}
export const MEMO_PLAN_DEFAULTS: Omit<HybridPlanParameters, "bufferQuotas"> = Object.freeze({
  laneDepth: Object.freeze({ course: 30, wiki: 6, episode: 4 }), rrfConstant: 60,
  laneWeights: Object.freeze({ lexical: 1, dense: 1 }), maxLinkAdditions: 8, candidateBuffer: 64, shortlist: 24,
});

export type CutReason = "corpus-quota" | "buffer-limit" | "shortlist-limit";
export interface PlannedUnit { corpus: Corpus; id: string }
export interface ReceiptEntry extends PlannedUnit {
  ranks: Partial<Record<Lane, number>>;
  fused: number;
  origin: "lane" | "protected" | "link";
  groups?: string[];
  link?: { from: PlannedUnit; kind: LinkKind };
  buffer: "kept" | CutReason;
  shortlist: "kept" | CutReason | "not-in-buffer";
}
export interface HybridRetrievalReceipt {
  parameters: HybridPlanParameters;
  lanes: { corpus: Corpus; lexical: { read: number; truncated: number }; dense: { read: number; truncated: number } | "unavailable" }[];
  entries: ReceiptEntry[];
  groups: { id: string; kind: ProtectedGroupKind; members: number; buffer: boolean; shortlist: boolean }[];
  links: { admitted: number; declined: number };
  overflow?: { stage: "buffer" | "shortlist"; requiredUnits: number; limit: number };
}
export interface HybridPlan {
  /** "sectioned": required evidence alone exceeds a cutoff; memo step 6 forbids pruning it silently. */
  status: "planned" | "sectioned";
  buffer: PlannedUnit[];
  shortlist: PlannedUnit[];
  receipt: HybridRetrievalReceipt;
}

const CORPORA: readonly Corpus[] = ["course", "wiki", "episode"];
const key = (corpus: Corpus, id: string) => corpus + "\u0000" + id;
const count = (n: unknown, min = 0) => Number.isSafeInteger(n) && (n as number) >= min;

function check(p: HybridPlanParameters, corpora: Set<Corpus>) {
  const ok = CORPORA.every(c => count(p.laneDepth[c])) && Number.isFinite(p.rrfConstant) && p.rrfConstant > 0 &&
    (["lexical", "dense"] as const).every(l => Number.isFinite(p.laneWeights[l]) && p.laneWeights[l] >= 0) &&
    count(p.maxLinkAdditions) && count(p.candidateBuffer, 1) && count(p.shortlist, 1) && p.shortlist <= p.candidateBuffer &&
    [...corpora].every(c => count(p.bufferQuotas[c]));
  if (!ok) throw new RangeError("invalid hybrid plan parameters");
}

export function planHybridRetrieval(input: HybridPlanInput, parameters: HybridPlanParameters): HybridPlan {
  const corpora = new Set(input.lanes.map(l => l.corpus));
  if (corpora.size !== input.lanes.length) throw new RangeError("one lane set per corpus");
  check(parameters, corpora);
  const entries = new Map<string, ReceiptEntry>();
  const lanes: HybridRetrievalReceipt["lanes"] = [];
  const read = (corpus: Corpus, lane: Lane, ids: readonly string[]) => {
    const depth = parameters.laneDepth[corpus];
    let rank = 0, truncated = 0;
    const seen = new Set<string>();
    for (const id of ids) {
      if (typeof id !== "string" || !id) throw new RangeError("invalid candidate id");
      if (seen.has(id)) continue;
      seen.add(id);
      if (rank === depth) { truncated++; continue; }
      rank++;
      const k = key(corpus, id);
      const entry = entries.get(k) ?? { corpus, id, ranks: {}, fused: 0, origin: "lane" as const, buffer: "buffer-limit" as CutReason, shortlist: "not-in-buffer" as const };
      entry.ranks[lane] = rank;
      entry.fused += parameters.laneWeights[lane] / (parameters.rrfConstant + rank);
      entries.set(k, entry);
    }
    return { read: rank, truncated };
  };
  for (const l of input.lanes) {
    lanes.push({ corpus: l.corpus, lexical: read(l.corpus, "lexical", l.lexical), dense: l.dense ? read(l.corpus, "dense", l.dense) : "unavailable" });
  }

  const groups = input.protectedGroups ?? [];
  if (new Set(groups.map(g => g.id)).size !== groups.length || groups.some(g => !g.id || !g.members.length)) throw new RangeError("invalid protected group");
  for (const g of groups) {
    if (!corpora.has(g.corpus)) throw new RangeError("protected group outside planned corpora");
    for (const id of g.members) {
      const k = key(g.corpus, id);
      const entry = entries.get(k) ?? { corpus: g.corpus, id, ranks: {}, fused: 0, origin: "protected" as const, buffer: "buffer-limit" as CutReason, shortlist: "not-in-buffer" as const };
      entry.groups ??= [];
      if (!entry.groups.includes(g.id)) entry.groups.push(g.id);
      entries.set(k, entry);
    }
  }
  // Fused score, then corpus order, then UTF-8 binary ID order (RAG-05.1's lexical tie rule).
  const order = (a: ReceiptEntry, b: ReceiptEntry) => b.fused - a.fused ||
    CORPORA.indexOf(a.corpus) - CORPORA.indexOf(b.corpus) || Buffer.compare(Buffer.from(a.id), Buffer.from(b.id));
  const ranked = [...entries.values()].sort(order);
  const position = new Map(ranked.map((e, i) => [key(e.corpus, e.id), i]));
  const orderedGroups = [...groups].sort((a, b) => Math.min(...a.members.map(m => position.get(key(a.corpus, m))!)) -
    Math.min(...b.members.map(m => position.get(key(b.corpus, m))!)) || Buffer.compare(Buffer.from(a.id), Buffer.from(b.id)));
  const required: ReceiptEntry[] = [];
  for (const g of orderedGroups) {
    const members = g.members.map(m => entries.get(key(g.corpus, m))!).sort(order);
    for (const m of members) if (!required.includes(m)) required.push(m);
  }

  // Candidate buffer: required evidence first, never trimmed; discretionary records fill the rest under quotas.
  const buffer: ReceiptEntry[] = [];
  const used: Partial<Record<Corpus, number>> = {};
  const linksFrom = new Map<string, CandidateLink[]>();
  for (const link of input.links ?? []) {
    const k = key(link.from.corpus, link.from.id), list = linksFrom.get(k) ?? [];
    list.push(link); linksFrom.set(k, list);
  }
  const links = { admitted: 0, declined: 0 };
  const room = (corpus: Corpus): CutReason | null => buffer.length >= parameters.candidateBuffer ? "buffer-limit"
    : (used[corpus] ?? 0) >= parameters.bufferQuotas[corpus]! ? "corpus-quota" : null;
  const admit = (e: ReceiptEntry) => { e.buffer = "kept"; buffer.push(e); };
  const expand = (seed: ReceiptEntry) => {
    for (const link of linksFrom.get(key(seed.corpus, seed.id)) ?? []) {
      const { corpus, id } = link.to;
      if (!corpora.has(corpus) || typeof id !== "string" || !id) { links.declined++; continue; }
      const existing = entries.get(key(corpus, id));
      if (existing?.buffer === "kept") continue;
      if (links.admitted >= parameters.maxLinkAdditions || room(corpus)) { links.declined++; continue; }
      const target = existing ?? { corpus, id, ranks: {}, fused: 0, origin: "link" as const, buffer: "kept" as const, shortlist: "not-in-buffer" as const };
      target.link = { from: { corpus: seed.corpus, id: seed.id }, kind: link.kind };
      if (!existing) entries.set(key(corpus, id), target);
      used[corpus] = (used[corpus] ?? 0) + 1;
      links.admitted++;
      admit(target);
    }
  };
  for (const e of required) admit(e);
  for (const e of required) expand(e);
  for (const e of ranked) {
    if (e.buffer === "kept") continue;
    const cut = room(e.corpus);
    if (cut) { e.buffer = cut; continue; }
    used[e.corpus] = (used[e.corpus] ?? 0) + 1;
    admit(e);
    expand(e);
  }

  // Rerank shortlist: required evidence first, then the buffer's discretionary order.
  let overflow: HybridRetrievalReceipt["overflow"];
  if (required.length > parameters.candidateBuffer) overflow = { stage: "buffer", requiredUnits: required.length, limit: parameters.candidateBuffer };
  else if (required.length > parameters.shortlist) overflow = { stage: "shortlist", requiredUnits: required.length, limit: parameters.shortlist };
  const shortlist: ReceiptEntry[] = [];
  for (const e of buffer) {
    if (!overflow && shortlist.length < parameters.shortlist) { e.shortlist = "kept"; shortlist.push(e); }
    else e.shortlist = "shortlist-limit";
  }
  const unit = ({ corpus, id }: ReceiptEntry): PlannedUnit => ({ corpus, id });
  return {
    status: overflow ? "sectioned" : "planned",
    buffer: buffer.map(unit), shortlist: shortlist.map(unit),
    receipt: {
      parameters, lanes, entries: [...entries.values()].sort((a, b) => (position.get(key(a.corpus, a.id)) ?? Infinity) -
        (position.get(key(b.corpus, b.id)) ?? Infinity) || buffer.indexOf(a) - buffer.indexOf(b)),
      groups: groups.map(g => ({ id: g.id, kind: g.kind, members: g.members.length,
        buffer: g.members.every(m => entries.get(key(g.corpus, m))!.buffer === "kept"),
        shortlist: g.members.every(m => entries.get(key(g.corpus, m))!.shortlist === "kept") })),
      links, ...(overflow && { overflow }),
    },
  };
}

/** Counts-only view of a receipt for audit journals: no candidate IDs, source locators or query text. */
export function summarizeHybridReceipt(receipt: HybridRetrievalReceipt) {
  const tally = (stage: "buffer" | "shortlist") => receipt.entries.reduce<Record<string, number>>((n, e) => {
    n[e[stage]] = (n[e[stage]] ?? 0) + 1; return n;
  }, {});
  return { lanes: receipt.lanes, buffer: tally("buffer"), shortlist: tally("shortlist"), links: receipt.links,
    groups: receipt.groups.map(({ kind, members, buffer, shortlist }) => ({ kind, members, buffer, shortlist })),
    ...(receipt.overflow && { overflow: receipt.overflow }) };
}
