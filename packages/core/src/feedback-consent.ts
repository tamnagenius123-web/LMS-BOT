import type {
  FeedbackConsent, FeedbackDeletionTombstone, FeedbackEligibility, FeedbackEventRef,
} from "../../contracts/src/feedback-consent.js";

// FB02 learning-eligibility evaluation: consent, retention and the
// committed deletion tombstone are all consulted on every read, so
// revocation and deletion take effect for already-collected events.

export function feedbackEligibility(
  consent: FeedbackConsent | null, event: FeedbackEventRef, tombstone: FeedbackDeletionTombstone | null, now: string,
): FeedbackEligibility {
  if (consent && consent.tenantId !== event.tenantId) return { eligible: false, reason: "tenant_mismatch" };
  if (!consent) return { eligible: false, reason: "no_consent" };
  if (!consent.learningAllowed) return { eligible: false, reason: "revoked" };
  if (consent.retentionUntil !== null && now > consent.retentionUntil) return { eligible: false, reason: "expired" };
  if (tombstone && (tombstone.tenantId !== event.tenantId ||
      tombstone.deletedEventRefs.some(r => r.eventId === event.eventId && r.revision === event.revision)))
    return { eligible: false, reason: "deleted" };
  return { eligible: true, generation: tombstone?.generation ?? 0 };
}
