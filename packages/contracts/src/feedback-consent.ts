// Feedback consent / retention / opt-out contracts (FB02,
// eligibility slice). Deletion is not hiding: once a deletion
// tombstone commits, the event is ineligible for learning, and once
// consent is revoked, even earlier events stop being eligible — an
// old event cannot replay after opt-out. The durable deletion and
// tombstone writer is MY03.2's scope; consent is never inferred from
// product use. SPEC-UNDECIDED: default consent state; retention
// duration; event- vs user- vs purpose-scoped deletion; tombstone
// persistence and generation allocation; treatment of derived
// aggregates; exact reset semantics.

export interface FeedbackConsent {
  readonly tenantId: string; readonly userId: string; readonly revision: number;
  readonly learningAllowed: boolean; readonly grantedAt: string | null;
  readonly revokedAt: string | null; readonly retentionUntil: string | null;
}
export interface FeedbackEventRef { readonly tenantId: string; readonly eventId: string; readonly revision: string }
export interface FeedbackDeletionTombstone {
  readonly tenantId: string; readonly userId: string; readonly generation: number;
  readonly deletedEventRefs: readonly FeedbackEventRef[]; readonly committedAt: string;
}
export type FeedbackEligibility =
  | { readonly eligible: true; readonly generation: number }
  | { readonly eligible: false; readonly reason: "no_consent" | "revoked" | "deleted" | "expired" | "tenant_mismatch" };
