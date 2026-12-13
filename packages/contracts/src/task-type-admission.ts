import { TASK_TYPE_CATALOG } from "./task-type-catalog.js";
import { validateManifestFields, type ManifestFields } from "./task-type-manifest.js";

// Future task-type admission rule (TX01; ROUND5_DELTA section 1.3).
// A new type enters only through a versioned manifest reviewed by someone
// other than the agent that executes it. Admission yields a separate,
// read-only record: it never extends REGISTERED_TASK_TYPES or the catalog,
// and it grants no execution, payment or gateway authority by itself.

// Who may act on the user's behalf once a type is admitted.
export type ExecutionAuthority =
  | { kind: "no-external-action" }
  | { kind: "per-execution-approval" }
  // U34 semantics: one opt-in per course and semester, quiet execution after
  // it, and a renewed per-execution confirmation on disagreement or ambiguity.
  | {
      kind: "standing-opt-in";
      optInScope: "course-semester";
      afterOptIn: "quiet-execution";
      renewedConfirmationOn: readonly ("disagreement" | "ambiguity")[];
    };

export interface FutureTaskTypeManifest extends ManifestFields {
  schemaVersion: 1;
  manifestVersion: string; // semantic version, strictly increasing per type
  taskType: string;        // kebab-case identity outside the registered taxonomy
  executionAuthority: ExecutionAuthority;
}

export interface AdmissionReview {
  submittedBy: string; // the executing/authoring agent
  reviewerId: string;  // must be independent of the executing agent
  reviewedAt: string;
}

export interface AdmittedTaskType {
  admissionKey: string; // `${taskType}@${manifestVersion}`
  taskType: string;
  manifestVersion: string;
  manifest: Readonly<FutureTaskTypeManifest>;
  review: Readonly<AdmissionReview>;
}

export type TaskTypeAdmissionResult =
  | { status: "admitted"; admission: AdmittedTaskType }
  | { status: "refused"; reasons: readonly string[] };

// Operations that stay outside the task taxonomy (section 1.3): attendance
// reading and notification are not admitted as task types.
export const EXISTING_OPERATIONS = ["attendance-read", "attendance-notify"] as const;

// Attendance is judged only from the literal '출석' marker (domain invariant).
export const ATTENDANCE_MARKER_EVIDENCE = "literal '출석' marker on the course attendance page";
const PROGRESS = /progress|진도/i;

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const KEBAB = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i]! - pb[i]!;
  return 0;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.keys(value).sort().map(key =>
      `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

function authorityErrors(m: FutureTaskTypeManifest): string[] {
  const authority = m.executionAuthority;
  if (authority?.kind === "no-external-action" || authority?.kind === "per-execution-approval") return [];
  if (authority?.kind !== "standing-opt-in") return ["executionAuthority must be declared"];
  const errors: string[] = [];
  if (authority.optInScope !== "course-semester" || authority.afterOptIn !== "quiet-execution") {
    errors.push("standing opt-in is scoped to one course/semester with quiet execution");
  }
  const on = authority.renewedConfirmationOn;
  if (!Array.isArray(on) || on.length !== 2 || !on.includes("disagreement") || !on.includes("ambiguity")) {
    errors.push("standing opt-in must renew confirmation on disagreement and ambiguity");
  }
  if (!m.humanGates?.some(gate => /renewed confirmation/i.test(gate))) {
    errors.push("standing opt-in needs a renewed confirmation human gate");
  }
  return errors;
}

function attendanceErrors(m: FutureTaskTypeManifest): string[] {
  if (!m.taskType.startsWith("attendance-")) return [];
  const errors: string[] = [];
  if (!m.evidencePrerequisites?.includes(ATTENDANCE_MARKER_EVIDENCE)) {
    errors.push("attendance is judged from the literal '출석' marker");
  }
  const judged = [...(m.evidencePrerequisites ?? []), ...(m.observableCompletion ?? []), ...(m.outputContracts ?? [])];
  if (judged.some(entry => PROGRESS.test(entry))) errors.push("attendance is never judged from progress");
  if (m.taskType === "attendance-execute" && m.executionAuthority?.kind !== "standing-opt-in") {
    errors.push("attendance-execute is admitted only under U34's standing opt-in");
  }
  return errors;
}

export function admitTaskType(
  candidate: FutureTaskTypeManifest,
  review: AdmissionReview,
  prior: readonly AdmittedTaskType[] = [],
): TaskTypeAdmissionResult {
  const reasons: string[] = [];
  const type = candidate.taskType;
  if (candidate.schemaVersion !== 1) reasons.push("unsupported schema version");
  if (typeof type !== "string" || !KEBAB.test(type)) reasons.push("taskType must be a kebab-case identity");
  else if (TASK_TYPE_CATALOG.some(entry => entry.manifest.taskType === type)) {
    reasons.push(`${type} is already a registered task type`);
  } else if ((EXISTING_OPERATIONS as readonly string[]).includes(type)) {
    reasons.push(`${type} is an existing operation, not a task type`);
  }
  if (typeof candidate.manifestVersion !== "string" || !SEMVER.test(candidate.manifestVersion)) {
    reasons.push("manifestVersion must be a semantic version");
  }

  const reviewer = review?.reviewerId?.trim() ?? "";
  if (!reviewer || !review.submittedBy?.trim() || !review.reviewedAt?.trim()) {
    reasons.push("admission needs a reviewer, a submitter and a review time");
  } else if (reviewer === review.submittedBy.trim() || candidate.permittedExecutors?.some(e => e.trim() === reviewer)) {
    reasons.push("review must be independent of the executing agent");
  }

  reasons.push(...validateManifestFields(candidate), ...authorityErrors(candidate), ...attendanceErrors(candidate));
  if (reasons.length) return { status: "refused", reasons };

  const key = `${type}@${candidate.manifestVersion}`;
  const same = prior.find(entry => entry.admissionKey === key);
  if (same) {
    return canonical(same.manifest) === canonical(candidate)
      ? { status: "admitted", admission: same }
      : { status: "refused", reasons: [`${key} is already admitted with different content`] };
  }
  const latest = prior.filter(entry => entry.taskType === type)
    .reduce<string | null>((max, entry) => max === null || compareVersions(entry.manifestVersion, max) > 0 ? entry.manifestVersion : max, null);
  if (latest !== null && compareVersions(candidate.manifestVersion, latest) <= 0) {
    return { status: "refused", reasons: [`manifestVersion must exceed ${latest}`] };
  }
  return {
    status: "admitted",
    admission: deepFreeze({
      admissionKey: key, taskType: type, manifestVersion: candidate.manifestVersion,
      manifest: structuredClone(candidate), review: { ...review },
    }),
  };
}
