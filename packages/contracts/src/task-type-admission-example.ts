import { ATTENDANCE_MARKER_EVIDENCE, type FutureTaskTypeManifest } from "./task-type-admission.js";

// The worked admission example of ROUND5_DELTA section 1.3: attendance-execute
// under U34's decided semantics. It is a candidate for admitTaskType, not a
// twelfth registered type, and it grants no authority on its own.
// attendance-read and attendance-notify stay separate existing operations.
export const ATTENDANCE_EXECUTE_EXAMPLE: FutureTaskTypeManifest = {
  schemaVersion: 1,
  manifestVersion: "1.0.0",
  taskType: "attendance-execute",
  inputs: ["course identity", "semester", "scheduled attendance session"],
  evidencePrerequisites: [
    "the user's standing opt-in for this course and semester",
    ATTENDANCE_MARKER_EVIDENCE,
    "attendance session identity and window",
  ],
  stages: [
    { stageId: "opt-in-check", description: "Confirm the standing opt-in for this course and semester", execution: "deterministic", dependsOn: [] },
    { stageId: "observe", description: "Read the attendance page for the session", execution: "deterministic", dependsOn: ["opt-in-check"] },
    { stageId: "judge", description: "Judge the session from the literal attendance marker only", execution: "deterministic", dependsOn: ["observe"] },
    { stageId: "execute", description: "Quietly perform the attendance action when expected and unambiguous", execution: "deterministic", dependsOn: ["judge"] },
    { stageId: "readback", description: "Read back the attendance marker after the action", execution: "deterministic", dependsOn: ["execute"] },
  ],
  pluginConnections: ["attendance plugin (execute-attendance capability)", "Browser Agent"],
  effortProfile: "Low",
  permittedExecutors: ["attendance executor"],
  humanGates: [
    "one opt-in per course and semester",
    "renewed confirmation when the marker disagrees with expectation or the state is ambiguous",
    "revocation stops further execution",
  ],
  retrySemantics: {
    retry: "Bounded: at most one action per session within one course/semester opt-in; an uncertain outcome is read back before any retry",
    idempotency: "Keyed by course, semester and attendance session; a session already marked is not acted on again",
  },
  outputContracts: ["attendance attempt receipt with the marker read back"],
  observableCompletion: ["the attendance marker read back after the action matches the attempt receipt"],
  actionGatewayInteraction: "The attendance write goes through the action gateway under the standing opt-in; revocation closes it",
  bk04Interaction: "Deterministic stages make no paid model call; BK04 admits nothing here",
  executionAuthority: {
    kind: "standing-opt-in",
    optInScope: "course-semester",
    afterOptIn: "quiet-execution",
    renewedConfirmationOn: ["disagreement", "ambiguity"],
  },
};
