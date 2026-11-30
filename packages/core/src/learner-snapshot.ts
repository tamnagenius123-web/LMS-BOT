import {
  assertLearnerSnapshot, assertSnapshotUsable,
  type LearnerDeletionRecord, type LearnerSnapshot,
} from "../../contracts/src/learner-memory.js";

// Learner snapshot validation surface (MY05.2). The canonical
// LearnerSnapshot contract is reused without redefinition: a snapshot
// pins immutable confirmed references, mid-session updates create a
// new snapshot, and a snapshot pinning deleted material is refused
// before reuse. SPEC-UNDECIDED: the existing contract carries no
// session ID, source revision, or bounded Decider context — exact
// context composition and maximum; snapshot ID generation;
// invalidation-generation binding.

export interface LearnerSnapshotContext {
  readonly snapshot: LearnerSnapshot;
  readonly boundedDeciderContext: string;
  readonly maxContextCodePoints: number;
}
export type LearnerSnapshotValidation =
  | { readonly status: "valid"; readonly snapshot: LearnerSnapshot }
  | { readonly status: "refused"; readonly reason: "deleted_input" | "context_overflow" | "invalid_snapshot" };
export interface LearnerSnapshotPinPort {
  // ASSUMPTION: adapter seam only. An adapter must map this to the
  // actual UserRuntimeDO reference-pin API after inspection; this
  // surface claims no Durable Object persistence or conformance.
  pin(snapshot: LearnerSnapshot): Promise<void>;
}
export function validateLearnerSnapshot(
  snapshot: LearnerSnapshot, deletions: readonly LearnerDeletionRecord[],
  boundedDeciderContext: string, maxContextCodePoints: number,
): LearnerSnapshotValidation {
  try {
    assertLearnerSnapshot(snapshot);
    assertSnapshotUsable(snapshot, deletions);
  } catch (error) {
    const reason = error instanceof Error && error.message.includes("deleted") ? "deleted_input" : "invalid_snapshot";
    return { status: "refused", reason };
  }
  if (!Number.isSafeInteger(maxContextCodePoints) || maxContextCodePoints < 0 ||
      Array.from(boundedDeciderContext).length > maxContextCodePoints)
    return { status: "refused", reason: "context_overflow" };
  return { status: "valid", snapshot: { ...snapshot, entryRevisions: [...snapshot.entryRevisions],
    notebookSourceSet: snapshot.notebookSourceSet ? { ...snapshot.notebookSourceSet } : null,
    overlay: snapshot.overlay ? { ...snapshot.overlay } : null, contextLimits: { ...snapshot.contextLimits } } };
}
export async function pinLearnerSnapshot(
  input: LearnerSnapshotContext, deletions: readonly LearnerDeletionRecord[], port: LearnerSnapshotPinPort,
): Promise<LearnerSnapshotValidation> {
  const result = validateLearnerSnapshot(input.snapshot, deletions, input.boundedDeciderContext, input.maxContextCodePoints);
  if (result.status !== "valid") return result;
  await port.pin(result.snapshot);
  return result;
}
