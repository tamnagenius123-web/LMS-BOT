import type {
  RecordingCommand, RecordingState, RecordingTransition,
} from "../../contracts/src/recording-lifecycle.js";

// VX06 lifecycle transition model (pure; persistence is the separate
// coordinator's work). Landing reconciliation vs the source draft:
// `connection_lost` from a terminal phase (`completed` / `failed`) is
// refused as an illegal transition — a late or out-of-order event
// must not un-complete a finished session. From any live phase it
// still moves the session to `unknown`, never to a terminal state.

export function transitionRecording(state: RecordingState, command: RecordingCommand, expectedRevision: number): RecordingTransition {
  if (state.revision !== expectedRevision) return { status: "refused", reason: "stale_revision" };
  let phase = state.phase;
  if (command.kind === "connection_lost") {
    if (phase === "completed" || phase === "failed")
      return { status: "refused", reason: "illegal_transition" };
    phase = "unknown";
  }
  else if (phase === "unknown" && command.kind !== "reconcile") return { status: "refused", reason: "reconciliation_required" };
  else if (command.kind === "start" && phase === "created") phase = "recording";
  else if (command.kind === "pause" && phase === "recording") phase = "paused";
  else if (command.kind === "resume" && phase === "paused") phase = "recording";
  else if (command.kind === "stop" && (phase === "recording" || phase === "paused")) phase = "stopping";
  else if (command.kind === "chunk_committed" && phase === "draining") {
    return { status: "transitioned", state: { ...state, revision: state.revision + 1,
      lastChunkIndex: Math.max(state.lastChunkIndex, command.index),
      pendingChunkIndexes: state.pendingChunkIndexes.filter(i => i !== command.index) } };
  } else if (command.kind === "reconcile" && phase === "unknown") phase = "draining";
  else return { status: "refused", reason: "illegal_transition" };
  return { status: "transitioned", state: { ...state, phase, revision: state.revision + 1 } };
}
