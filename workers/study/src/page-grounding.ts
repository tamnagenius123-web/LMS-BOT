import { artifactRef, refKey, type Artifact, type EvidenceRef } from "../../../packages/contracts/src/artifacts.js";
import type { StudyGrounding, StudyUnit } from "../../../packages/contracts/src/study.js";
import { checkClaims } from "../../../packages/core/src/retrieval/claim-support.js";

// RAG-06 in the F5 page build: the unit writer is the generator, and this pass is the claim-support check over
// what it wrote (RAG memo §2.6). Each model-written body block is a claim citing its evidence member; the
// quote is the source text at the block's anchor. A block that fails (its numbers are not in that source) is
// removed. Verbatim quote blocks keep their existing F5-R6 check. Members the writer cited only through
// removed text become explicit missing coverage.

export const GROUNDING_MISSING_NOTE = "이 자료에 대한 설명은 출처 확인을 통과하지 못해 뺐어요.";
const CHECKED_KINDS = new Set(["generated-interpretation", "body"]);

function cites(unit: StudyUnit): EvidenceRef[] {
  return [...unit.body.map(b => b.evidence), ...unit.selfTest.map(s => s.evidence),
    ...unit.checkpoints.map(c => c.evidence), ...unit.markers.map(m => m.evidence)];
}

/** `sourceText` returns a member's readable text, or null when the build cannot read it. */
export function groundStudyUnits(units: readonly StudyUnit[], content: readonly Artifact<unknown>[],
  sourceText: (member: Artifact<unknown>) => string | null): { units: StudyUnit[]; grounding: StudyGrounding; violations: string[] } {
  const byRef = new Map(content.map(m => [refKey(m), m]));
  const report = { checked: 0, unchecked: 0, removed: [] as { unitId: string; block: number; reason: string }[] };
  const violations: string[] = [];
  const grounded = units.map(unit => {
    const body = unit.body.filter((block, index) => {
      const member = byRef.get(refKey(block.evidence));
      // Evidence outside the pack is already an F5 integrity violation; quotes keep the verbatim rule.
      if (!CHECKED_KINDS.has(block.kind) || !member) return true;
      const text = sourceText(member);
      const anchor = block.evidence.anchor;
      const quote = text === null || anchor.kind === "page" ? null : anchor.kind === "span" ? text.slice(anchor.start, anchor.end) : text;
      if (!quote) { report.unchecked++; return true; }
      report.checked++;
      const { removed } = checkClaims([{ text: block.text, citations: [{ evidence: "E1", quote }] }],
        [{ corpus: "course", id: refKey(member), label: "E1", text: quote }]);
      if (!removed.length) return true;
      report.removed.push({ unitId: unit.unitId, block: index, reason: removed[0]!.reason });
      return false;
    });
    if (unit.body.length && !body.length) violations.push(`${unit.unitId}: no body block survived the source check (RAG-06)`);
    return { ...unit, body };
  });
  const before = new Set(units.flatMap(cites).map(refKey)), after = new Set(grounded.flatMap(cites).map(refKey));
  const missing = content.filter(m => before.has(refKey(m)) && !after.has(refKey(m)))
    .map(m => ({ member: artifactRef(m), note: GROUNDING_MISSING_NOTE }));
  return { units: grounded, grounding: { ...report, missing }, violations };
}
