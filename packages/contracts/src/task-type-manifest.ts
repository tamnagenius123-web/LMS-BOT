import type { TaskStage } from "./task-envelope.js";

export const REGISTERED_TASK_TYPES = [
  "collection",
  "transcription",
  "notice-calendar-extraction",
  "study-page",
  "essay-draft",
  "presentation",
  "problem-set",
  "spreadsheet",
  "professor-email-draft",
  "recording-rolling-transcription",
  "live-verification",
] as const;

export type RegisteredTaskType =
  (typeof REGISTERED_TASK_TYPES)[number];

// Stable source identities in ROUND5_DELTA section 1.2.
export const TASK_TYPE_SOURCE_IDS = {
  collection: "T-01", transcription: "T-02", "notice-calendar-extraction": "T-03",
  "study-page": "T-04", "essay-draft": "T-05", presentation: "T-06",
  "problem-set": "T-07", spreadsheet: "T-08", "professor-email-draft": "T-09",
  "recording-rolling-transcription": "T-10", "live-verification": "T-11",
} as const satisfies Record<RegisteredTaskType, string>;

export const TRANSCRIPTION_SHAPES = [
  "lecture-stt",
  "general-transcription",
] as const;

export type TranscriptionShape =
  (typeof TRANSCRIPTION_SHAPES)[number];

export type ManifestEffort =
  | "Low"
  | "Medium"
  | "High"
  | "XHigh"
  | "Max";

export interface ManifestStage
  extends Pick<TaskStage, "stageId" | "dependsOn"> {
  description: string;
  execution: "deterministic" | "reasoning" | "stt";
}

export interface TaskTypeManifest {
  schemaVersion: 1;
  manifestVersion: string;
  taskType: RegisteredTaskType;
  subShapes?: readonly TranscriptionShape[];
  inputs: readonly string[];
  evidencePrerequisites: readonly string[];
  stages: readonly ManifestStage[];
  pluginConnections: readonly string[];
  effortProfile: ManifestEffort;
  permittedExecutors: readonly string[];
  humanGates: readonly string[];
  retrySemantics: {
    retry: string;
    idempotency: string;
  };
  outputContracts: readonly string[];
  observableCompletion: readonly string[];
  actionGatewayInteraction: string;
  bk04Interaction: string;
}

const TASK_TYPES = new Set<string>(REGISTERED_TASK_TYPES);

const EFFORTS = new Set<string>([
  "Low", "Medium", "High", "XHigh", "Max",
]);

const EXECUTIONS = new Set<string>([
  "deterministic", "reasoning", "stt",
]);

function nonblank(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function nonemptyStrings(value: unknown): value is readonly string[] {
  return Array.isArray(value)
    && value.length > 0
    && value.every(nonblank)
    && new Set(value).size === value.length;
}

export function validateManifestGraph(stages: readonly ManifestStage[]): string[] {
  if (!Array.isArray(stages) || stages.length === 0) return ["stages must not be empty"];
  const errors: string[] = [];
  const byId = new Map<string, ManifestStage>();
  for (const stage of stages) {
    if (!stage || !nonblank(stage.stageId) || !nonblank(stage.description)
      || !EXECUTIONS.has(stage.execution) || !Array.isArray(stage.dependsOn)
      || !stage.dependsOn.every(nonblank)) {
      errors.push("invalid stage");
      continue;
    }
    if (byId.has(stage.stageId)) {
      errors.push(`duplicate stage: ${stage.stageId}`);
      continue;
    }
    if (new Set(stage.dependsOn).size !== stage.dependsOn.length) {
      errors.push(`duplicate dependency: ${stage.stageId}`);
    }
    byId.set(stage.stageId, stage);
  }

  const pending = new Map<string, number>();
  const consumers = new Map<string, string[]>();
  for (const stage of byId.values()) {
    pending.set(stage.stageId, stage.dependsOn.length);
    for (const dependency of stage.dependsOn) {
      if (!byId.has(dependency)) {
        errors.push(`dangling dependency: ${stage.stageId} -> ${dependency}`);
        continue;
      }
      const children = consumers.get(dependency) ?? [];
      children.push(stage.stageId);
      consumers.set(dependency, children);
    }
  }
  if (errors.length) return errors;

  const ready = [...pending].filter(([, degree]) => degree === 0).map(([id]) => id);
  for (let i = 0; i < ready.length; i++) {
    const parent = ready[i];
    if (parent === undefined) break;
    for (const child of consumers.get(parent) ?? []) {
      const next = (pending.get(child) ?? 0) - 1;
      pending.set(child, next);
      if (next === 0) ready.push(child);
    }
  }
  return ready.length === byId.size ? [] : ["cyclic dependency in stage graph"];
}

// The descriptor fields every manifest must carry, shared by the registered
// catalog and the future-type admission rule (ROUND5_DELTA section 1.3).
export type ManifestFields = Omit<TaskTypeManifest, "schemaVersion" | "manifestVersion" | "taskType" | "subShapes">;

export function validateManifestFields(manifest: ManifestFields): string[] {
  const errors: string[] = [];
  const mandatory = [
    "inputs", "evidencePrerequisites", "pluginConnections", "permittedExecutors",
    "humanGates", "outputContracts", "observableCompletion",
  ] as const;
  for (const key of mandatory) {
    if (!nonemptyStrings(manifest[key])) errors.push(`${key} must contain unique nonempty entries`);
  }
  if (!EFFORTS.has(manifest.effortProfile)) errors.push("invalid effort profile");
  if (!nonblank(manifest.retrySemantics?.retry)) errors.push("missing retry semantics");
  if (!nonblank(manifest.retrySemantics?.idempotency)) errors.push("missing idempotency semantics");
  if (!nonblank(manifest.actionGatewayInteraction)) errors.push("missing action gateway interaction");
  if (!nonblank(manifest.bk04Interaction)) errors.push("missing BK04 interaction");
  errors.push(...validateManifestGraph(manifest.stages));
  return errors;
}

// Structural validation of statically typed registry entries only.
// This is not an untrusted JSON parser or an execution/admission check.
export function validateTaskTypeManifest(manifest: TaskTypeManifest): string[] {
  const errors: string[] = [];
  if (manifest.schemaVersion !== 1) errors.push("unsupported schema version");
  if (!nonblank(manifest.manifestVersion)) errors.push("manifestVersion must not be empty");
  if (!TASK_TYPES.has(manifest.taskType)) errors.push("unregistered task type");

  const shapes = manifest.subShapes;
  if (manifest.taskType === "transcription") {
    if (!Array.isArray(shapes) || shapes.length !== TRANSCRIPTION_SHAPES.length
      || !TRANSCRIPTION_SHAPES.every(shape => shapes.includes(shape))) {
      errors.push("transcription requires both registered shapes");
    }
  } else if (shapes !== undefined) {
    errors.push("transcription shapes belong to transcription only");
  }

  errors.push(...validateManifestFields(manifest));
  return errors;
}
