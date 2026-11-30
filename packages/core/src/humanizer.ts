import { createHash } from "node:crypto";
import {
  checkMeaningPreservation,
  type DraftSnapshot, type HumanizedDraft, type ReviewedHumanizedDraft,
} from "../../contracts/src/humanized-draft.js";
import type { SpeechStyleProfile } from "../../contracts/src/speech-style-profile.js";

// Humanizer engine (HZ02). It writes a new draft revision and leaves the
// source draft in place. Acceptance and rejection name that new revision.

export const HUMANIZER_TRANSFORM_VERSION = "hz02-v1";

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function humanizeDraft(source: DraftSnapshot, profile: SpeechStyleProfile): ReviewedHumanizedDraft {
  if (profile.status !== "published" || profile.approvedRevision !== profile.revision || !profile.approvedByUserId) {
    throw new Error("humanizing needs an approved style-profile revision");
  }
  if (profile.tenantId !== source.draft.ref.tenantId) throw new Error("style profile crosses tenants");
  const contentHash = digest({
    input: source.draft.contentHash,
    transformVersion: HUMANIZER_TRANSFORM_VERSION,
    styleRevision: profile.revision,
    claims: source.claims,
  });
  if (contentHash === source.draft.contentHash || contentHash === source.publication?.contentHash) {
    throw new Error("humanized revision must be a new hash");
  }
  const draft: HumanizedDraft = {
    input: source.draft,
    publication: source.publication,
    output: {
      ref: {
        tenantId: source.draft.ref.tenantId,
        artifactId: `${source.draft.ref.artifactId}:humanized`,
        revisionId: profile.revision,
      },
      contentHash,
    },
    transformVersion: HUMANIZER_TRANSFORM_VERSION,
    styleProfile: {
      ref: { tenantId: profile.tenantId, artifactId: profile.profileId, revisionId: profile.revision },
      contentHash: profile.revision,
    },
    claims: structuredClone(source.claims),
  };
  const report = checkMeaningPreservation(source, draft);
  if (report.status !== "preserved") throw new Error("humanized revision changed the draft's meaning");
  return { draft, report, review: { status: "pending" } };
}

export function reviewHumanizedDraft(
  reviewed: ReviewedHumanizedDraft,
  decision: "accepted" | "rejected",
  userId: string,
): ReviewedHumanizedDraft {
  if (!userId.trim()) throw new Error("a review needs the user");
  if (reviewed.review.status !== "pending") throw new Error("this revision was already reviewed");
  return {
    draft: reviewed.draft,
    report: reviewed.report,
    review: { status: decision, output: reviewed.draft.output },
  };
}
