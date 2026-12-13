import type { EvidenceRef } from "./artifacts.js";
import type { LearnerScope } from "./learner-memory.js";

/** Student-visible fields from an entry already attributed to the session owner. */
export interface MemoryReviewItem {
  operationId: string;
  artifactId: string;
  revisionId: string;
  contentHash: string;
  state: "proposed" | "confirmed" | "active_derived" | "contested";
  /** Publication timestamp of the confirmed revision shown on this card. */
  updatedAt?: string;
  statement: string;
  scope: LearnerScope;
  reason: string | null;
  expiresAt: string | null;
  evidence: Omit<EvidenceRef, "tenantId">[];
}

export interface MemoryReviewPage {
  items: MemoryReviewItem[];
  next: string | null;
}
