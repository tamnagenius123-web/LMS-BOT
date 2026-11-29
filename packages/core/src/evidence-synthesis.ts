import { formatCitation, type Citation, type PaperMetadata } from "./citations.js";

// Evidence synthesis (SK12). Every row cites a paper in the retrieved
// set. A claim with no retrieved paper is a research gap. The agreement
// counts are that set's size, not a smoothed total.

export type PaperStance = "support" | "oppose" | "mixed";

export interface RetrievedPaper extends PaperMetadata {
  stance: PaperStance;
  claim: string;
}

export interface SynthesisRow {
  claim: string;
  stance: PaperStance;
  url: string;
  citation: Citation;
}

export interface EvidenceSynthesis {
  question: string;
  rows: readonly SynthesisRow[];
  gaps: readonly string[];
  agreement: {
    support: number;
    oppose: number;
    mixed: number;
    denominator: number;
  };
}

export function synthesizeEvidence(input: {
  question: string;
  papers: readonly RetrievedPaper[];
  wantedClaims?: readonly string[];
}): EvidenceSynthesis {
  if (!input.question.trim()) throw new Error("synthesis needs a question");
  const urls = new Set<string>();
  const rows: SynthesisRow[] = [];
  const agreement = { support: 0, oppose: 0, mixed: 0, denominator: input.papers.length };
  for (const paper of input.papers) {
    const url = paper.url.trim();
    if (!url) throw new Error("retrieved paper has no url");
    if (!paper.claim.trim()) throw new Error("retrieved paper has no claim");
    if (urls.has(url)) throw new Error("duplicate retrieved paper");
    urls.add(url);
    agreement[paper.stance] += 1;
    rows.push({
      claim: paper.claim.trim(),
      stance: paper.stance,
      url,
      citation: formatCitation(paper, "apa"),
    });
  }
  const supported = new Set(rows.map(row => row.claim));
  const gaps = (input.wantedClaims ?? []).map(claim => claim.trim()).filter(claim => claim.length > 0 && !supported.has(claim));
  return { question: input.question.trim(), rows, gaps, agreement };
}
