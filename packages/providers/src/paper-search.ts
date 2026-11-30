import type { SqlitePaidCounter } from "../../vault/src/paid-counter.js";

// Paper search (SK01). The decider structures the request, Exa REST
// returns the hits, and the decider re-ranks those hits. A card can
// cite only a URL Exa returned. The search charge uses the existing
// paid counter's reserve-then-settle path.

export const PAPER_DOMAINS = ["arxiv.org", "openreview.net", "dbpia.co.kr", "riss.kr", "scholar.google.com"] as const;

export interface PaperQuery {
  query: string;
  category: "research paper";
  domains: readonly string[];
  yearFrom: number | null;
  yearTo: number | null;
}

export interface ExaHit {
  url: string;
  title: string;
  year: number | null;
  highlights: readonly string[];
}

export interface PaperCard {
  url: string;
  title: string;
  year: number | null;
  highlights: readonly string[];
}

export interface PaperSearchResult {
  query: PaperQuery;
  cards: readonly PaperCard[];
  rejected: readonly { url: string; reason: string }[];
}

export interface PaperSearchPorts {
  interpret(request: string): Promise<PaperQuery>;
  search(query: PaperQuery): Promise<readonly ExaHit[]>;
  rerank(query: PaperQuery, hits: readonly ExaHit[]): Promise<{
    order: readonly string[];
    rejected: readonly { url: string; reason: string }[];
  }>;
}

function normalize(query: PaperQuery): PaperQuery {
  if (query.category !== "research paper") throw new Error("category must be research paper");
  if (!query.query.trim()) throw new Error("paper query is empty");
  const domains = PAPER_DOMAINS.filter(domain => query.domains.includes(domain));
  if (!domains.length) throw new Error("paper query has no allowed domain");
  if (query.yearFrom !== null && query.yearTo !== null && query.yearFrom > query.yearTo)
    throw new Error("paper year range is reversed");
  return { query: query.query.trim(), category: "research paper", domains, yearFrom: query.yearFrom, yearTo: query.yearTo };
}

export async function searchPapers(
  request: string,
  ports: PaperSearchPorts,
  counter: SqlitePaidCounter,
  boundUSD: number,
  settledUSD: number,
): Promise<PaperSearchResult> {
  const paid = await counter.run(boundUSD, async () => {
    const query = normalize(await ports.interpret(request));
    const hits = await ports.search(query);
    const ranked = await ports.rerank(query, hits);
    return { value: { query, hits, ranked }, accountedUSD: settledUSD };
  });
  const byUrl = new Map(paid.hits.map(hit => [hit.url, hit]));
  const rejected = new Map<string, string>();
  for (const item of paid.ranked.rejected) {
    rejected.set(item.url, byUrl.has(item.url) ? item.reason : "not returned by search");
  }
  const cards: PaperCard[] = [];
  for (const url of paid.ranked.order) {
    const hit = byUrl.get(url);
    if (!hit) {
      rejected.set(url, "not returned by search");
      continue;
    }
    if (rejected.has(url) && byUrl.has(url) && paid.ranked.rejected.some(item => item.url === url)) continue;
    cards.push({ url: hit.url, title: hit.title, year: hit.year, highlights: [...hit.highlights] });
  }
  return {
    query: paid.query,
    cards,
    rejected: [...rejected].map(([url, reason]) => ({ url, reason })),
  };
}
