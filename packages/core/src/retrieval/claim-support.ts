import type { PlannedUnit } from "./hybrid-plan.js";
import type { PackedUnit } from "./token-packer.js";

/** RAG memo §2.6: every externally checkable claim carries a support set, and before anything is shown code checks
 * citation membership in the packed evidence, that each quote is verbatim in its source span, and that every number
 * the claim states appears in a cited quote. A claim that fails any check is removed and reported, never shown.
 * These checks do not prove entailment; they reject what the evidence cannot have said. */
export interface ProposedClaim { text: string; citations: readonly { evidence: string; quote: string }[] }
export interface ClaimSupportEntry extends PlannedUnit {
  label: string;
  quote: string;
  /** Half-open UTF-16 offsets of the quote inside the packed unit's text. */
  start: number;
  end: number;
}
export interface SupportedClaim { id: string; text: string; support: ClaimSupportEntry[] }
export type ClaimRemoval = "no-citation" | "unknown-evidence" | "quote-not-in-source" | "number-not-in-source";
export interface ClaimCheck {
  claims: SupportedClaim[];
  removed: { id: string; text: string; reason: ClaimRemoval }[];
  /** claim id → evidence labels, for kept claims only. */
  map: Record<string, string[]>;
}

const MIN_QUOTE = 4;
const numbers = (text: string) => new Set(text.normalize("NFKC").match(/\d+(?:[.,]\d+)*/g) ?? []);

function check(claim: ProposedClaim, units: ReadonlyMap<string, PackedUnit>): SupportedClaim["support"] | ClaimRemoval {
  if (!claim.citations.length) return "no-citation";
  const support: ClaimSupportEntry[] = [];
  for (const { evidence, quote } of claim.citations) {
    const unit = units.get(evidence);
    if (!unit) return "unknown-evidence";
    const start = quote.trim().length >= MIN_QUOTE ? unit.text.indexOf(quote) : -1;
    if (start < 0) return "quote-not-in-source";
    support.push({ corpus: unit.corpus, id: unit.id, label: unit.label, quote, start, end: start + quote.length });
  }
  const cited = new Set(support.flatMap(s => [...numbers(s.quote)]));
  for (const n of numbers(claim.text)) if (!cited.has(n)) return "number-not-in-source";
  return support;
}

export function checkClaims(proposed: readonly ProposedClaim[], pack: readonly PackedUnit[]): ClaimCheck {
  const units = new Map(pack.map(u => [u.label, u]));
  const result: ClaimCheck = { claims: [], removed: [], map: {} };
  proposed.forEach((claim, i) => {
    const id = "C" + (i + 1), text = claim.text.trim();
    const support = check(claim, units);
    if (typeof support === "string") { result.removed.push({ id, text, reason: support }); return; }
    result.claims.push({ id, text, support });
    result.map[id] = [...new Set(support.map(s => s.label))];
  });
  return result;
}
