import { refKey, type ArtifactRef, type EvidenceRef } from "./artifacts.js";

export interface DraftPin {
  readonly ref: ArtifactRef;
  readonly contentHash: string;
}

export interface DraftClaim {
  readonly id: string;
  readonly kind: "fact" | "personal-experience";
  readonly proposition: string;
  readonly polarity: "affirmed" | "negated";
  readonly certainty: "asserted" | "qualified" | "unresolved";
  readonly qualifications: readonly string[];
  readonly protectedValues: readonly string[];
  readonly attribution: string | null;
  readonly citations: readonly EvidenceRef[];
}

export interface DraftSnapshot {
  readonly draft: DraftPin;
  readonly publication: DraftPin | null;
  readonly claims: readonly DraftClaim[];
}

export interface HumanizedDraft {
  readonly input: DraftPin;
  readonly publication: DraftPin | null;
  readonly output: DraftPin;
  readonly transformVersion: string;
  readonly styleProfile?: DraftPin;
  readonly claims: readonly DraftClaim[];
}

export type MeaningFinding =
  | { readonly code: "input-pin" | "publication-pin" | "output-pin" | "style-pin" | "transform-version" }
  | { readonly code: "duplicate-claim" | "missing-claim" | "added-claim" | "claim-changed" | "citation-changed" |
      "citation-scope"; readonly claimId: string };

export interface MeaningPreservationReport {
  readonly kind: "structural-only";
  readonly status: "preserved" | "changed";
  readonly findings: readonly MeaningFinding[];
  readonly unresolvedClaimIds: readonly string[];
}

export type ReviewedHumanizedDraft = {
  readonly draft: HumanizedDraft;
  readonly report: MeaningPreservationReport;
  readonly review: { readonly status: "pending" } |
    { readonly status: "accepted" | "rejected"; readonly output: DraftPin };
};

const present = (value: string): boolean => typeof value === "string" && value.trim().length > 0;
const validPin = ({ ref, contentHash }: DraftPin): boolean =>
  [ref.tenantId, ref.artifactId, ref.revisionId, contentHash].every(present);
const samePin = (left: DraftPin | null, right: DraftPin | null): boolean =>
  left === null || right === null ? left === right :
    refKey(left.ref) === refKey(right.ref) && left.contentHash === right.contentHash;

function citationKey(ref: EvidenceRef): string {
  const a = ref.anchor;
  const location = a.kind === "body" ? ["body"]
    : a.kind === "page" ? ["page", a.page]
    : a.kind === "span" ? ["span", a.start, a.end]
    : ["time", a.startSeconds, a.endSeconds];
  return JSON.stringify([refKey(ref), location]);
}

function claimMeaning(claim: DraftClaim): string {
  return JSON.stringify([claim.kind, claim.proposition, claim.polarity, claim.certainty,
    [...claim.qualifications].sort(), [...claim.protectedValues].sort(), claim.attribution]);
}

/** Compare structured claims from resolved snapshots. This does not inspect the prose or verify artifact bytes. */
export function checkMeaningPreservation(source: DraftSnapshot, candidate: HumanizedDraft): MeaningPreservationReport {
  const findings: MeaningFinding[] = [];
  const tenant = source.draft.ref.tenantId;
  if (!validPin(source.draft) || !samePin(source.draft, candidate.input)) findings.push({ code: "input-pin" });
  if (!samePin(source.publication, candidate.publication)
    || (source.publication && (!validPin(source.publication) || source.publication.ref.tenantId !== tenant))) {
    findings.push({ code: "publication-pin" });
  }
  const output = candidate.output.ref;
  if (!validPin(candidate.output) || output.tenantId !== tenant
    || output.artifactId === source.draft.ref.artifactId || output.artifactId === source.publication?.ref.artifactId
    || candidate.output.contentHash === source.draft.contentHash
    || candidate.output.contentHash === source.publication?.contentHash) findings.push({ code: "output-pin" });
  if (!present(candidate.transformVersion)) findings.push({ code: "transform-version" });
  if (candidate.styleProfile && (!validPin(candidate.styleProfile)
    || candidate.styleProfile.ref.tenantId !== tenant)) findings.push({ code: "style-pin" });

  function index(claims: readonly DraftClaim[]): Map<string, DraftClaim> {
    const result = new Map<string, DraftClaim>();
    for (const claim of claims) {
      if (result.has(claim.id)) findings.push({ code: "duplicate-claim", claimId: claim.id });
      else result.set(claim.id, claim);
      if (claim.citations.some(ref => ref.tenantId !== tenant)) {
        findings.push({ code: "citation-scope", claimId: claim.id });
      }
    }
    return result;
  }
  const before = index(source.claims);
  const after = index(candidate.claims);
  for (const [id, original] of before) {
    const revised = after.get(id);
    if (!revised) {
      findings.push({ code: "missing-claim", claimId: id });
      continue;
    }
    if (claimMeaning(original) !== claimMeaning(revised)) findings.push({ code: "claim-changed", claimId: id });
    if (JSON.stringify(original.citations.map(citationKey).sort())
      !== JSON.stringify(revised.citations.map(citationKey).sort())) {
      findings.push({ code: "citation-changed", claimId: id });
    }
  }
  for (const id of after.keys()) {
    if (!before.has(id)) findings.push({ code: "added-claim", claimId: id });
  }
  const unresolvedClaimIds = [...new Set([...source.claims, ...candidate.claims]
    .filter(claim => claim.certainty === "unresolved").map(claim => claim.id))];
  return { kind: "structural-only", status: findings.length ? "changed" : "preserved", findings, unresolvedClaimIds };
}
