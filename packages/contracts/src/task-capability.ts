import type { ModelCatalogEntry, RoutingRoute } from "./model-routing.js";
import { TASK_TYPE_CATALOG } from "./task-type-catalog.js";
import type { RegisteredTaskType, TranscriptionShape } from "./task-type-manifest.js";
import { THINKING_LEVELS, type ThinkingLevel } from "./thinking-budget.js";

// Task-specific capability evidence (MR03; Astra Round 5 delta §3.2 T2a, §5.4).
// The generic AA Intelligence Index stays in the BK10 catalog as a baseline,
// but it is no longer the sole capability signal: a model is eligible for
// automatic assignment to a task class only with evidence measured for that
// exact class (TX01 task type + declared sub-shape) at the effort it will run.
// These records extend the BK10 catalog: each names a catalog entry by
// (route, modelId) and is attached to that entry's MR01 profile; there is no
// second model registry. Unmeasured means absent, and absent means excluded.
// An owner pin is a separate, explicit path (BK11) and is never read as
// evidence: "owner-pinned" records are kept for audit but never qualify.

// One capability class: a TX01 task type and, for a type that declares
// sub-shapes, exactly one of them. No parallel taxonomy is created.
export interface TaskClass { taskType: RegisteredTaskType; subShape: TranscriptionShape | null }

export const TASK_CAPABILITY_CLASSES: readonly TaskClass[] = TASK_TYPE_CATALOG.flatMap(({ manifest }): TaskClass[] =>
  manifest.subShapes?.length ? manifest.subShapes.map(subShape => ({ taskType: manifest.taskType, subShape }))
    : [{ taskType: manifest.taskType, subShape: null }]);

export const taskClassKey = (c: TaskClass): string => c.subShape ? `${c.taskType}/${c.subShape}` : c.taskType;

// The delta's evidence hierarchy, strongest first.
export type CapabilityBenchmarkSource =
  | "artificial-analysis-task-class" // AA evidence for the exact task class
  | "lms-bot-fixture-suite" // independently measured with fixed LMS-BOT fixtures
  | "matched-real-task" // matched real-task completion with explicit revisions
  | "owner-pin"; // an owner directive; a policy, not a measurement

export type CapabilityEvidenceStatus = "measured" | "calibrated" | "owner-pinned" | "unmeasured" | "stale" | "rejected";
export const AUTO_ASSIGNABLE_STATUSES: readonly CapabilityEvidenceStatus[] = ["measured", "calibrated"];

// Where the number came from: a citable reference plus the commit (for a
// repository-run suite) or the date (for an external publication).
export interface CapabilityProvenance { reference: string; commit: string | null; retrievedAt: string }

// Ties a score to the acceptance result it is meant to predict (delta §3.2
// closure measurement): the predeclared tolerance and what was observed.
export interface CapabilityCalibration { protocolRef: string; tolerance: number; observedError: number; pairedSampleCount: number }

export interface TaskCapabilityEvidence extends TaskClass {
  taskTypeVersion: string; // the TX01 manifestVersion the suite was built against
  benchmarkName: string;
  benchmarkVersion: string;
  benchmarkSource: CapabilityBenchmarkSource;
  score: number;
  sampleCount: number;
  evaluationSetHash: string; // sha256 hex of the fixed evaluation set
  measuredEffortVariant: ThinkingLevel;
  modelId: string;
  providerRoute: RoutingRoute;
  modelRevision: string;
  observedAt: string; // YYYY-MM-DD
  confidenceInterval: { low: number; high: number; level: number };
  evidenceStatus: CapabilityEvidenceStatus;
  provenance: CapabilityProvenance;
  calibration: CapabilityCalibration | null; // required when evidenceStatus is "calibrated"
}

// The measured coverage today, as of 2026-12-13: none. No task-class suite
// has been run for any catalog model, including the owner-pinned BAZE models
// deepseek-v4.1-flash and glm-5.3-flash, so every class refuses automatic
// assignment until a record with provenance lands here.
export const TASK_CAPABILITY_EVIDENCE: readonly TaskCapabilityEvidence[] = [];

const SHA256 = /^[0-9a-f]{64}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const nonblank = (s: unknown) => typeof s === "string" && s.trim().length > 0;

// Boundary check for a record before it may enter the catalog; returns the
// problems found (empty = valid). Catalog membership is checked against the
// BK10 entries passed in.
export function validateTaskCapabilityEvidence(e: TaskCapabilityEvidence, catalog: readonly ModelCatalogEntry[]): string[] {
  const problems: string[] = [];
  const manifest = TASK_TYPE_CATALOG.find(x => x.manifest.taskType === e.taskType)?.manifest;
  if (!manifest) return [`unregistered task type ${String(e.taskType)}`];
  const shapes = manifest.subShapes ?? [];
  if (shapes.length > 0 && (e.subShape === null || !shapes.includes(e.subShape)))
    problems.push(`${e.taskType} evidence must name one declared sub-shape (${shapes.join(", ")})`);
  if (shapes.length === 0 && e.subShape !== null) problems.push(`${e.taskType} declares no sub-shapes`);
  if (e.taskTypeVersion !== manifest.manifestVersion)
    problems.push(`task type version ${e.taskTypeVersion} is not the catalog's ${manifest.manifestVersion}`);
  if (!catalog.some(c => c.route === e.providerRoute && c.modelId === e.modelId))
    problems.push(`${e.providerRoute}/${e.modelId} is not a BK10 catalog entry`);
  for (const k of ["benchmarkName", "benchmarkVersion", "modelRevision"] as const) if (!nonblank(e[k])) problems.push(`${k} is blank`);
  if (!THINKING_LEVELS.includes(e.measuredEffortVariant)) problems.push("measured effort variant is not a thinking level");
  if (!DAY.test(e.observedAt)) problems.push("observedAt is not a date");
  if (!nonblank(e.provenance.reference) || !DAY.test(e.provenance.retrievedAt)) problems.push("provenance needs a reference and a retrieval date");
  if (e.benchmarkSource === "lms-bot-fixture-suite" && !(e.provenance.commit && /^[0-9a-f]{40}$/.test(e.provenance.commit)))
    problems.push("a repository fixture suite must cite the full commit it ran at");
  if ((e.benchmarkSource === "owner-pin") !== (e.evidenceStatus === "owner-pinned"))
    problems.push("owner-pin source and owner-pinned status go together");
  if (AUTO_ASSIGNABLE_STATUSES.includes(e.evidenceStatus)) {
    if (!SHA256.test(e.evaluationSetHash)) problems.push("evaluation set hash is not sha256 hex");
    if (!Number.isInteger(e.sampleCount) || e.sampleCount < 1) problems.push("sample count must be a positive integer");
    const ci = e.confidenceInterval;
    if (![e.score, ci.low, ci.high].every(Number.isFinite) || !(ci.low <= e.score && e.score <= ci.high) || !(ci.level > 0 && ci.level < 1))
      problems.push("score must lie inside a stated confidence interval");
  }
  if (e.evidenceStatus === "calibrated") {
    const c = e.calibration;
    if (!c || !nonblank(c.protocolRef) || !(c.pairedSampleCount >= 1) || !(c.observedError <= c.tolerance))
      problems.push("calibrated evidence needs a calibration within its predeclared tolerance");
  }
  return problems;
}

// What a task asks of a model: the class, the class benchmark and its bar.
export interface TaskCapabilityRequirement extends TaskClass { benchmarkName: string; minScore: number }

export type TaskCapabilityEligibility =
  | { eligible: true; evidence: TaskCapabilityEvidence }
  | { eligible: false; reason: string };

// Exact-class, same-variant eligibility over one model's records. Evidence
// for another class, another sub-shape, another effort variant or an older
// task-type version is never borrowed; owner-pinned, unmeasured, stale and
// rejected records never qualify.
export function taskCapabilityEligibility(records: readonly TaskCapabilityEvidence[], req: TaskCapabilityRequirement,
  level: ThinkingLevel): TaskCapabilityEligibility {
  const key = taskClassKey(req);
  const current = TASK_TYPE_CATALOG.find(x => x.manifest.taskType === req.taskType)?.manifest.manifestVersion;
  const matching = records.filter(r => r.taskType === req.taskType && r.subShape === req.subShape
    && r.benchmarkName === req.benchmarkName && r.measuredEffortVariant === level
    && r.taskTypeVersion === current && AUTO_ASSIGNABLE_STATUSES.includes(r.evidenceStatus));
  if (matching.length === 0) return { eligible: false, reason: `no ${req.benchmarkName} evidence for ${key} measured at ${level}` };
  const best = [...matching].sort((a, b) => b.score - a.score || b.observedAt.localeCompare(a.observedAt))[0]!;
  if (best.score < req.minScore)
    return { eligible: false, reason: `${req.benchmarkName} ${best.score} for ${key} at ${level} is below ${req.minScore}` };
  return { eligible: true, evidence: best };
}
