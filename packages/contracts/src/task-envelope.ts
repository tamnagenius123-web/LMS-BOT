import type { ArtifactRef } from "./artifacts.js";

// Task envelope (OR01). The shape of one task: stages, dependencies,
// state, artifact contracts, deadlines, verification requirements and
// human gates. The eleven-type task taxonomy is not in the Round 4
// delta, so this contract does not name task kinds.

export const TASK_STATES = [
  "draft", "ready", "running", "blocked", "waiting-for-human", "succeeded", "failed",
] as const;
export type TaskState = (typeof TASK_STATES)[number];

export const ARTIFACT_ROLES = ["input", "output"] as const;
export type ArtifactRole = (typeof ARTIFACT_ROLES)[number];

export interface TaskArtifactContract {
  role: ArtifactRole;
  ref: ArtifactRef | null;
  required: boolean;
}

export interface TaskDeadline {
  kind: "start" | "due";
  at: string;
}

export interface VerificationRequirement {
  requirementId: string;
  satisfied: boolean;
}

export interface HumanGate {
  gateId: string;
  requirement: string;
  approvedByUserId: string | null;
}

export interface TaskStage {
  stageId: string;
  dependsOn: readonly string[];
  state: TaskState;
  artifacts: readonly TaskArtifactContract[];
  deadlines: readonly TaskDeadline[];
  verification: readonly VerificationRequirement[];
  humanGates: readonly HumanGate[];
}

export interface TaskEnvelope {
  tenantId: string;
  taskId: string;
  state: TaskState;
  stages: readonly TaskStage[];
}

const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

function instant(value: string): number {
  if (!STAMP.test(value) || Number.isNaN(Date.parse(value))) throw new Error("deadline must be an ISO time with offset");
  return Date.parse(value);
}

export function assertTaskEnvelope(envelope: TaskEnvelope): void {
  if (!envelope.tenantId || !envelope.taskId) throw new Error("task envelope needs a tenant and a task id");
  if (!TASK_STATES.includes(envelope.state)) throw new Error("unknown task state");
  if (!envelope.stages.length) throw new Error("task envelope needs a stage");
  const ids = envelope.stages.map(stage => stage.stageId);
  if (ids.some(id => !id) || new Set(ids).size !== ids.length) throw new Error("stage ids must be unique");
  const known = new Set(ids);
  for (const stage of envelope.stages) {
    if (!TASK_STATES.includes(stage.state)) throw new Error("unknown task state");
    if (stage.dependsOn.some(id => id === stage.stageId || !known.has(id))) {
      throw new Error("stage dependency is missing or cyclic");
    }
    for (const artifact of stage.artifacts) {
      if (!ARTIFACT_ROLES.includes(artifact.role)) throw new Error("unknown artifact role");
      if (artifact.required && artifact.role === "input" && artifact.ref === null) {
        throw new Error("a required input names an artifact");
      }
      if (artifact.ref && artifact.ref.tenantId !== envelope.tenantId) {
        throw new Error("artifact contract crosses tenants");
      }
    }
    const start = stage.deadlines.find(deadline => deadline.kind === "start");
    const due = stage.deadlines.find(deadline => deadline.kind === "due");
    if (start) instant(start.at);
    if (due) instant(due.at);
    if (start && due && instant(due.at) < instant(start.at)) throw new Error("a due deadline precedes its start");
    for (const requirement of stage.verification) {
      if (!requirement.requirementId.trim()) throw new Error("verification requirement needs an id");
    }
    for (const gate of stage.humanGates) {
      if (!gate.gateId.trim() || !gate.requirement.trim()) throw new Error("human gate needs an id and a requirement");
      if (gate.approvedByUserId !== null && !gate.approvedByUserId.trim()) throw new Error("human gate approval needs a user");
    }
    if (stage.state === "succeeded" && stage.humanGates.some(gate => gate.approvedByUserId === null)) {
      throw new Error("a succeeded stage still has an open human gate");
    }
    if (stage.state === "succeeded" && stage.verification.some(requirement => !requirement.satisfied)) {
      throw new Error("a succeeded stage still has an open verification requirement");
    }
  }
  if (hasCycle(envelope.stages)) throw new Error("stage dependency is missing or cyclic");
  if (envelope.state === "succeeded" && envelope.stages.some(stage => stage.state !== "succeeded")) {
    throw new Error("a succeeded task still has an unfinished stage");
  }
  if (envelope.stages.some(stage => stage.state === "waiting-for-human")
    && (envelope.state === "succeeded" || envelope.state === "failed")) {
    throw new Error("a closed task still waits on a human gate");
  }
}

function hasCycle(stages: readonly TaskStage[]): boolean {
  const deps = new Map(stages.map(stage => [stage.stageId, stage.dependsOn]));
  const seen = new Set<string>();
  const stack = new Set<string>();
  const visit = (id: string): boolean => {
    if (stack.has(id)) return true;
    if (seen.has(id)) return false;
    stack.add(id);
    for (const next of deps.get(id) ?? []) if (visit(next)) return true;
    stack.delete(id);
    seen.add(id);
    return false;
  };
  return stages.some(stage => visit(stage.stageId));
}
