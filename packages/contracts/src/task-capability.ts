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

// T2b effort-variant preservation (MR04; delta §3.3, §1.5). Benchmark effort
// is part of the evidence identity: by default evidence counts only at the
// variant it was measured at. Crossing variants needs an approved, paired
// calibration for the same model, task class and benchmark family/version, at
// the calibration revision the caller pins. A calibration never extrapolates to
// another task class, and a stale or unapproved one is no calibration.
export interface EffortCalibrationRecord extends TaskClass {
  calibrationId: string;
  calibrationRevision: string;
  calibrationHash: string; // sha256 hex of the paired evaluation results
  modelId: string;
  providerRoute: RoutingRoute;
  benchmarkName: string;
  benchmarkVersion: string;
  fromVariant: ThinkingLevel; // the measured variant
  toVariant: ThinkingLevel; // the variant the calibration licenses
  pairedSampleCount: number; // the same items evaluated at both settings
  observedDelta: number; // score at toVariant minus score at fromVariant
  uncertainty: { low: number; high: number; level: number }; // interval on the delta
  approvalStatus: "approved" | "proposed" | "rejected";
  provenance: CapabilityProvenance;
}

// No paired calibration has been run (2026-12-13): every assignment needs
// same-variant evidence.
export const EFFORT_CALIBRATIONS: readonly EffortCalibrationRecord[] = [];

export function validateEffortCalibration(c: EffortCalibrationRecord, catalog: readonly ModelCatalogEntry[]): string[] {
  const inCatalog = catalog.some(e => e.route === c.providerRoute && e.modelId === c.modelId);
  return [...(inCatalog ? [] : [`${c.providerRoute}/${c.modelId} is not a BK10 catalog entry`]), ...calibrationShapeProblems(c)];
}

// The record's own consistency; catalog membership is checked where records
// enter the catalog (validateEffortCalibration over EFFORT_CALIBRATIONS).
function calibrationShapeProblems(c: EffortCalibrationRecord): string[] {
  const problems: string[] = [];
  if (!TASK_CAPABILITY_CLASSES.some(x => x.taskType === c.taskType && x.subShape === c.subShape))
    problems.push(`${taskClassKey(c)} is not a capability class`);
  for (const k of ["calibrationId", "calibrationRevision", "benchmarkName", "benchmarkVersion"] as const)
    if (!nonblank(c[k])) problems.push(`${k} is blank`);
  if (!SHA256.test(c.calibrationHash)) problems.push("calibration hash is not sha256 hex");
  if (c.fromVariant === c.toVariant) problems.push("a calibration pairs two different variants");
  if (!Number.isInteger(c.pairedSampleCount) || c.pairedSampleCount < 1) problems.push("paired sample count must be a positive integer");
  const u = c.uncertainty;
  if (![c.observedDelta, u.low, u.high].every(Number.isFinite) || !(u.low <= c.observedDelta && c.observedDelta <= u.high) || !(u.level > 0 && u.level < 1))
    problems.push("observed delta must lie inside a stated uncertainty interval");
  if (!nonblank(c.provenance.reference) || !DAY.test(c.provenance.retrievedAt)) problems.push("provenance needs a reference and a retrieval date");
  return problems;
}

export type EffortCompatibility =
  | { eligible: true; basis: "same-variant"; measuredVariant: ThinkingLevel; requestedLevel: ThinkingLevel; calibration: null;
      effectiveScore: number }
  | { eligible: true; basis: "calibrated"; measuredVariant: ThinkingLevel; requestedLevel: ThinkingLevel;
      calibration: EffortCalibrationRecord; effectiveScore: number }
  | { eligible: false; reason: string };

// The T2b gate for one evidence record (which fixes the model, the task class
// and the measured variant) at the requested level. Same variant passes as
// measured. Otherwise only an approved calibration at `calibrationRevision`
// for this exact model, class, benchmark and variant pair is admissible, and
// the score it yields is the measured score shifted by the delta's LOWER
// uncertainty bound, never by the point estimate. A null revision admits no
// calibration at all.
export function isEvidenceEligible(evidence: TaskCapabilityEvidence, requestedLevel: ThinkingLevel,
  calibrationRevision: string | null, calibrations: readonly EffortCalibrationRecord[]): EffortCompatibility {
  const measuredVariant = evidence.measuredEffortVariant;
  if (measuredVariant === requestedLevel)
    return { eligible: true, basis: "same-variant", measuredVariant, requestedLevel, calibration: null, effectiveScore: evidence.score };
  const pair = calibrations.filter(c => c.providerRoute === evidence.providerRoute && c.modelId === evidence.modelId
    && c.taskType === evidence.taskType && c.subShape === evidence.subShape && c.benchmarkName === evidence.benchmarkName
    && c.benchmarkVersion === evidence.benchmarkVersion && c.fromVariant === measuredVariant && c.toVariant === requestedLevel);
  const refuse = (why: string): EffortCompatibility =>
    ({ eligible: false, reason: `evidence measured at ${measuredVariant} is not evidence at ${requestedLevel}: ${why}` });
  if (pair.length === 0) return refuse("no paired calibration for this model, task class and benchmark");
  if (calibrationRevision === null) return refuse("no calibration revision is pinned");
  const current = pair.filter(c => c.calibrationRevision === calibrationRevision);
  if (current.length === 0) return refuse(`calibration is stale (not at revision ${calibrationRevision})`);
  const approved = current.find(c => c.approvalStatus === "approved" && calibrationShapeProblems(c).length === 0);
  if (!approved) return refuse("calibration is not approved or not valid");
  return { eligible: true, basis: "calibrated", measuredVariant, requestedLevel, calibration: approved,
    effectiveScore: evidence.score + approved.uncertainty.low };
}

export interface CalibrationContext { revision: string | null; records: readonly EffortCalibrationRecord[] }
export const NO_CALIBRATION: CalibrationContext = { revision: null, records: [] };

export type TaskCapabilityEligibility =
  | { eligible: true; evidence: TaskCapabilityEvidence; compatibility: Extract<EffortCompatibility, { eligible: true }> }
  | { eligible: false; reason: string };

// Exact-class eligibility over one model's records at the level it will run.
// Evidence for another class, another sub-shape, another benchmark or an older
// task-type version is never borrowed; owner-pinned, unmeasured, stale and
// rejected records never qualify; another effort variant counts only through
// isEvidenceEligible. The best effective score decides.
export function taskCapabilityEligibility(records: readonly TaskCapabilityEvidence[], req: TaskCapabilityRequirement,
  level: ThinkingLevel, calibration: CalibrationContext = NO_CALIBRATION): TaskCapabilityEligibility {
  const key = taskClassKey(req);
  const current = TASK_TYPE_CATALOG.find(x => x.manifest.taskType === req.taskType)?.manifest.manifestVersion;
  const matching = records.filter(r => r.taskType === req.taskType && r.subShape === req.subShape
    && r.benchmarkName === req.benchmarkName && r.taskTypeVersion === current && AUTO_ASSIGNABLE_STATUSES.includes(r.evidenceStatus));
  if (matching.length === 0) return { eligible: false, reason: `no ${req.benchmarkName} evidence for ${key} measured at ${level}` };
  const reasons: string[] = [];
  const usable: { evidence: TaskCapabilityEvidence; compatibility: Extract<EffortCompatibility, { eligible: true }> }[] = [];
  for (const evidence of matching) {
    const compatibility = isEvidenceEligible(evidence, level, calibration.revision, calibration.records);
    if (compatibility.eligible) usable.push({ evidence, compatibility }); else reasons.push(compatibility.reason);
  }
  if (usable.length === 0) return { eligible: false, reason: `no ${req.benchmarkName} evidence for ${key} usable at ${level} (${reasons.join("; ")})` };
  const best = usable.sort((a, b) => b.compatibility.effectiveScore - a.compatibility.effectiveScore
    || b.evidence.observedAt.localeCompare(a.evidence.observedAt))[0]!;
  if (best.compatibility.effectiveScore < req.minScore)
    return { eligible: false, reason: `${req.benchmarkName} ${best.compatibility.effectiveScore} for ${key} at ${level} is below ${req.minScore}` };
  return { eligible: true, ...best };
}
