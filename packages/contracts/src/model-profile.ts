import { MODEL_CATALOG, type ModelCatalogEntry, type RoutingRoute } from "./model-routing.js";
import {
  EFFORT_CALIBRATIONS, TASK_CAPABILITY_EVIDENCE, type EffortCalibrationRecord, type TaskCapabilityEvidence,
} from "./task-capability.js";
import { LANDED_ADAPTER_CONTROLS, aaVariantLevel, type NativeEffortControl, type ThinkingLevel } from "./thinking-budget.js";

// Task-specific model profiles (MR01): a consumer adapter over the BK10
// catalog, which stays the sole model catalog (Round 4 delta §2: Round 4
// adds consumers and policy layers, not a competing registry). It adds the
// fields the delta found missing (§2 gaps 1-4):
// - benchmark identity per suite, bound to the effort variant measured, so
//   evidence at one effort is never used for another (gap 2, ER01);
// - model capability: the reasoning control the route's landed adapter sends;
// - modality, never guessed: an entry with AA evidence is a text model (AA's
//   Intelligence Index measures language models); every other entry is
//   unclassified and not routable until a modality-specific profile exists
//   (gap 4: image models wait for IM01's billing profile);
// - a cost profile priced against a task's own token shape, not the sum key (gap 3).
// Only the AA Intelligence Index is in the catalog today; task-specific
// suites (gap 1) are added as evidence lands, and a requirement naming a
// suite with no evidence is simply not met.

export const AA_INTELLIGENCE_INDEX = "aa-intelligence-index";

export interface BenchmarkEvidence {
  suite: string;
  score: number;
  variant: string; // the exact measured entry name
  level: ThinkingLevel | null; // the effort variant it states; null = not stated
  sourceUrl: string;
  retrievedAt: string;
}

export interface TaskModelProfile {
  route: RoutingRoute;
  modelId: string;
  benchmarks: readonly BenchmarkEvidence[];
  reasoningControl: NativeEffortControl | null; // null = no generation adapter on this route yet
  modality: "text" | "unclassified";
  // From the vendor's own model name: "flash" names the vendor's fast tier
  // (the delta's flash-tier Max rule, ER02); every other name is standard.
  tier: "flash" | "standard";
  cost: { inputUsdPerMillion: number; outputUsdPerMillion: number } | null; // null = unpriced
  routable: boolean; // priced text model with benchmark evidence
  // MR03: this entry's task-class capability records (empty = no task class
  // measured, so no automatic assignment for any class).
  taskCapabilities: readonly TaskCapabilityEvidence[];
  // MR04: this entry's paired effort calibrations (empty = same-variant evidence only).
  effortCalibrations: readonly EffortCalibrationRecord[];
}

export function profileOf(entry: ModelCatalogEntry,
  evidence: readonly TaskCapabilityEvidence[] = TASK_CAPABILITY_EVIDENCE,
  calibrations: readonly EffortCalibrationRecord[] = EFFORT_CALIBRATIONS): TaskModelProfile {
  const benchmarks: BenchmarkEvidence[] = entry.aa ? [{ suite: AA_INTELLIGENCE_INDEX, score: entry.aa.intelligenceIndex,
    variant: entry.aa.variant, level: aaVariantLevel(entry.aa.variant), sourceUrl: entry.aa.sourceUrl, retrievedAt: entry.aa.retrievedAt }] : [];
  const cost = entry.priced && entry.inputPriceUsdPerMillion !== null && entry.outputPriceUsdPerMillion !== null
    ? { inputUsdPerMillion: entry.inputPriceUsdPerMillion, outputUsdPerMillion: entry.outputPriceUsdPerMillion } : null;
  const modality = entry.aa ? "text" : "unclassified";
  return { route: entry.route, modelId: entry.modelId, benchmarks, reasoningControl: LANDED_ADAPTER_CONTROLS[entry.route] ?? null,
    modality, tier: /flash/i.test(entry.modelId) ? "flash" : "standard", cost,
    routable: modality === "text" && cost !== null && benchmarks.length > 0,
    taskCapabilities: evidence.filter(e => e.providerRoute === entry.route && e.modelId === entry.modelId),
    effortCalibrations: calibrations.filter(c => c.providerRoute === entry.route && c.modelId === entry.modelId) };
}

export const MODEL_PROFILES: readonly TaskModelProfile[] = MODEL_CATALOG.map(e => profileOf(e));

// Expected USD for one call with the task's token shape: a large-input,
// small-output task and its reverse rank differently. A routing estimate,
// not a bill (BK04 meters the actual charge).
export function expectedCostUsd(profile: TaskModelProfile, shape: { inputTokens: number; outputTokens: number }): number | null {
  if (!profile.cost) return null;
  const usd = (shape.inputTokens * profile.cost.inputUsdPerMillion + shape.outputTokens * profile.cost.outputUsdPerMillion) / 1_000_000;
  return Math.round(usd * 1e9) / 1e9;
}

export interface TaskBenchmarkRequirement { suite: string; level: ThinkingLevel; minScore: number }
export type Qualification = { qualified: true; evidence: BenchmarkEvidence } | { qualified: false; reason: string };

export function qualifiesFor(profile: TaskModelProfile, req: TaskBenchmarkRequirement): Qualification {
  const evidence = profile.benchmarks.find(b => b.suite === req.suite && b.level === req.level);
  if (!evidence) return { qualified: false, reason: `no ${req.suite} evidence measured at ${req.level}` };
  if (evidence.score < req.minScore)
    return { qualified: false, reason: `${req.suite} ${evidence.score} at ${req.level} is below ${req.minScore}` };
  return { qualified: true, evidence };
}
