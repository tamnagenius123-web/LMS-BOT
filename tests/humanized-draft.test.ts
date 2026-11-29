import assert from "node:assert/strict";
import test from "node:test";
import {
  checkMeaningPreservation, type DraftClaim, type DraftPin, type DraftSnapshot, type HumanizedDraft,
} from "../packages/contracts/src/humanized-draft.js";

const pin = (artifactId: string, revisionId: string, contentHash: string): DraftPin =>
  ({ ref: { tenantId: "fixture", artifactId, revisionId }, contentHash });
const claim: DraftClaim = {
  id: "deadline", kind: "fact", proposition: "exercise window includes Friday",
  polarity: "negated", certainty: "qualified", qualifications: ["tentative"],
  protectedValues: ["2026-12-04T18:00:00+09:00"], attribution: "Synthetic course notice",
  citations: [{ ...pin("notice", "r7", "notice-hash").ref, anchor: { kind: "span", start: 3, end: 17 } }],
};
const unresolved: DraftClaim = {
  ...claim, id: "room", proposition: "workshop room is assigned",
  polarity: "affirmed", certainty: "unresolved", qualifications: [], protectedValues: [], citations: [],
};
const source: DraftSnapshot = {
  draft: pin("draft", "r1", "input-hash"), publication: pin("published", "r2", "published-hash"),
  claims: [claim, unresolved],
};
const candidate: HumanizedDraft = {
  input: source.draft, publication: source.publication,
  output: pin("rewrite", "r1", "output-hash"), transformVersion: "fixture-v1",
  claims: [unresolved, claim],
};

test("a separate draft preserves pins and reports unresolved claims without mutating inputs", () => {
  const before = structuredClone({ source, candidate });
  const expected = { kind: "structural-only", status: "preserved", findings: [], unresolvedClaimIds: ["room"] };
  assert.deepEqual(checkMeaningPreservation(source, candidate), expected);
  assert.deepEqual(checkMeaningPreservation(source, {
    ...candidate, styleProfile: pin("approved-style", "r3", "style-hash"),
  }), expected);
  assert.deepEqual({ source, candidate }, before);
  assert.deepEqual(checkMeaningPreservation(source, candidate), expected);
});

test("input and publication identity are pinned independently of the rewrite", () => {
  assert.deepEqual(checkMeaningPreservation(source, {
    ...candidate, input: pin("draft", "r1", "other-input"),
    publication: pin("published", "r2", "other-publication"),
    output: pin("published", "r3", "output-hash"),
  }).findings, [{ code: "input-pin" }, { code: "publication-pin" }, { code: "output-pin" }]);
  assert.equal(checkMeaningPreservation(source, { ...candidate, publication: null }).status, "changed");
  assert.deepEqual(checkMeaningPreservation(source, {
    ...candidate, output: pin("rewrite", "r1", "published-hash"),
  }).findings, [{ code: "output-pin" }]);
});

test("negation, qualifications, protected values, attribution and uncertainty survive", () => {
  for (const patch of [
    { polarity: "affirmed" }, { qualifications: [] }, { certainty: "asserted" },
    { protectedValues: ["2026-12-05T18:00:00+09:00"] }, { attribution: null },
    { proposition: "exercise window includes Saturday" },
  ] satisfies Partial<DraftClaim>[]) {
    assert.deepEqual(checkMeaningPreservation(source, {
      ...candidate, claims: [{ ...claim, ...patch }, unresolved],
    }).findings, [{ code: "claim-changed", claimId: "deadline" }]);
  }
  const resolved = { ...unresolved, certainty: "asserted" } as const;
  const report = checkMeaningPreservation(source, { ...candidate, claims: [claim, resolved] });
  assert.deepEqual(report.findings, [{ code: "claim-changed", claimId: "room" }]);
  assert.deepEqual(report.unresolvedClaimIds, ["room"]);
});

test("a required citation retains its exact revision and location", () => {
  const ref = claim.citations[0]!;
  for (const citations of [
    [], [{ ...ref, revisionId: "r8" }], [{ ...ref, anchor: { kind: "span", start: 4, end: 17 } }],
  ] satisfies DraftClaim["citations"][]) {
    assert.deepEqual(checkMeaningPreservation(source, {
      ...candidate, claims: [{ ...claim, citations }, unresolved],
    }).findings, [{ code: "citation-changed", claimId: "deadline" }]);
  }
});

test("new experiences, dropped claims and duplicate IDs are surfaced", () => {
  const experience = { ...claim, id: "experience", kind: "personal-experience" } as const;
  assert.deepEqual(checkMeaningPreservation(source, {
    ...candidate, claims: [claim, claim, experience],
  }).findings, [
    { code: "duplicate-claim", claimId: "deadline" }, { code: "missing-claim", claimId: "room" },
    { code: "added-claim", claimId: "experience" },
  ]);
});
