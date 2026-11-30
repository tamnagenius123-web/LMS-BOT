// Recording lifecycle contracts (VX06, state-transition model).
// Connection loss is not proof of provider termination or of
// cancelled school work: it moves a live session to `unknown`, and an
// unknown session requires reconciliation before anything else. The
// durable coordinator — persisted transitions, leases, reconnect,
// chunk reconciliation, pause/stop/drain orchestration and readback —
// is separate work in VX06's scope. SPEC-UNDECIDED: reconciliation
// authority; terminal receipt definition; chunk ordering and gap
// repair; reconnect and drain timeouts; whether `failed` can be
// recovered; durable checkpoint format; the stopping-to-draining
// drain-entry protocol (owned by the coordinator design).

export type RecordingPhase = "created" | "recording" | "paused" | "stopping" | "draining" | "completed" | "failed" | "unknown";
export interface RecordingState {
  readonly tenantId: string; readonly sessionId: string; readonly revision: number;
  readonly phase: RecordingPhase; readonly lastChunkIndex: number;
  readonly pendingChunkIndexes: readonly number[]; readonly updatedAt: string;
}
export type RecordingCommand =
  | { readonly kind: "start" } | { readonly kind: "pause" } | { readonly kind: "resume" }
  | { readonly kind: "stop" } | { readonly kind: "chunk_committed"; readonly index: number }
  | { readonly kind: "connection_lost" } | { readonly kind: "reconcile"; readonly confirmedChunkIndexes: readonly number[] };
export type RecordingTransition =
  | { readonly status: "transitioned"; readonly state: RecordingState }
  | { readonly status: "refused"; readonly reason: "illegal_transition" | "stale_revision" | "tenant_mismatch" | "reconciliation_required" };
