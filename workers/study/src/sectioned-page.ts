import type { RerankCandidate } from "../../../packages/core/src/retrieval/rerank.js";
import { answerFromEvidence, type GroundedAnswer, type GroundedDeps } from "./grounded-answer.js";

// RAG-06: a study page is not one ordinary answer (RAG memo §2.4 step 8, §4.2). It follows an explicit coverage
// checklist; each section gets its own retrieval shortlist, its own budgeted pack and its own request. A section
// the sources do not cover is shown as missing, with the reason, instead of being filled from the model.

export const MISSING_SECTION_NOTE = "이 부분은 올린 자료에서 찾지 못했어요.";
export interface CoverageSection { id: string; title: string; query: string; shortlist: readonly RerankCandidate[] }
type Written = Extract<GroundedAnswer, { status: "answered" }>;
type EvidenceOnly = Extract<GroundedAnswer, { status: "evidence-only" }>;
export type PageSection = { id: string; title: string } & (
  | { status: "written"; claims: Written["claims"]; map: Written["map"]; removed: Written["removed"]; evidence: Written["evidence"] }
  | { status: "evidence-only"; reason: EvidenceOnly["reason"]; evidence: EvidenceOnly["evidence"] }
  | { status: "missing"; reason: "not-found" | "too-broad"; note: string });
export interface SectionedPage {
  sections: PageSection[];
  coverage: { required: number; written: number; evidenceOnly: number; missing: string[] };
}

export async function buildSectionedPage(request: { tenantId: string; requestId: string; sections: readonly CoverageSection[] },
  deps: GroundedDeps): Promise<SectionedPage> {
  if (!request.sections.length || new Set(request.sections.map(s => s.id)).size !== request.sections.length) {
    throw new RangeError("invalid coverage checklist");
  }
  const sections: PageSection[] = [];
  for (const s of request.sections) {
    const head = { id: s.id, title: s.title };
    const answer = await answerFromEvidence({ tenantId: request.tenantId, requestId: request.requestId + ":" + s.id,
      question: s.query, shortlist: s.shortlist }, deps);
    if (answer.status === "answered") {
      sections.push({ ...head, status: "written", claims: answer.claims, map: answer.map, removed: answer.removed, evidence: answer.evidence });
    } else if (answer.status === "evidence-only") {
      sections.push({ ...head, status: "evidence-only", reason: answer.reason, evidence: answer.evidence });
    } else sections.push({ ...head, status: "missing", reason: answer.status, note: MISSING_SECTION_NOTE });
  }
  return { sections, coverage: { required: sections.length, written: sections.filter(s => s.status === "written").length,
    evidenceOnly: sections.filter(s => s.status === "evidence-only").length,
    missing: sections.filter(s => s.status === "missing").map(s => s.id) } };
}
