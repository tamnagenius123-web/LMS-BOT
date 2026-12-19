import type { ReasoningEffort, TaskKind } from "./model.js";
import { ROUTES } from "./model.js";
import { BAZE_OWNER_PIN, type DifficultyTier, type ModelCatalogEntry } from "./model-routing.js";

// The student's own choice of model and reasoning level per task tier on
// their SSU gateway key (owner 2026-12-19: the gateway pins neither — any
// model its /models list grants the key, reasoning_effort low|medium|high,
// docs.mindlogic.ai/docs/ssu/api-gateway: getting-started/models and
// reference/chat-completions). The owner pin (BK11) stays the default a
// student starts from; nothing here changes the tier a task runs at.

export const PLAN_TIERS: readonly DifficultyTier[] = ["low", "medium", "high"];
export const PLAN_REASONING: readonly ReasoningEffort[] = ["low", "medium", "high"];

// null = the model takes no reasoning control: the request carries no reasoning_effort.
export interface StudentModelChoice { modelId: string; reasoning: ReasoningEffort | null }
export type StudentModelPlan = Readonly<Record<DifficultyTier, StudentModelChoice>>;

export interface StudentModelOption {
  modelId: string;
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
  intelligenceIndex: number | null;
  reasoning: boolean;
}

export interface StudentModelPlanView {
  plan: StudentModelPlan;
  source: "default" | "student";
  // key: the key's own /models list confirmed each option; catalog: that list
  // could not be read, so the options are the priced catalog alone.
  availability: "key" | "catalog";
  options: StudentModelOption[];
  tasks: Readonly<Record<DifficultyTier, TaskKind[]>>;
}

// LLM models the gateway's model table marks without reasoning ("사고 —",
// getting-started/models, 2026-11-10 table) plus the audio chat model.
export const BAZE_NO_REASONING_MODELS: ReadonlySet<string> = new Set([
  "gpt-audio-1.5", "grok-4.7", "google/gemma-4-31B-it", "google/gemma-3-27b-it", "sonar-pro", "sonar-reasoning-pro",
]);
// Priced catalog entries that are not chat models.
const NOT_CHAT: ReadonlySet<string> = new Set(["gpt-audio-1.5"]);

export const DEFAULT_STUDENT_MODEL_PLAN: StudentModelPlan = Object.freeze(Object.fromEntries(PLAN_TIERS.map(tier =>
  [tier, Object.freeze({ modelId: BAZE_OWNER_PIN.tierModels[tier], reasoning: BAZE_OWNER_PIN.reasoningEffort })])) as
  Record<DifficultyTier, StudentModelChoice>);

export function planTasks(): Record<DifficultyTier, TaskKind[]> {
  const out: Record<DifficultyTier, TaskKind[]> = { low: [], medium: [], high: [] };
  for (const [task, tier] of Object.entries(ROUTES) as [TaskKind, DifficultyTier][]) out[tier].push(task);
  return out;
}

// Priced BAZE chat models, narrowed to the key's own list when it was read.
export function bazePlanOptions(catalog: readonly ModelCatalogEntry[], available: ReadonlySet<string> | null): StudentModelOption[] {
  return catalog.filter(e => e.route === "ssu-baze" && e.priced && e.inputPriceUsdPerMillion !== null
      && e.outputPriceUsdPerMillion !== null && !NOT_CHAT.has(e.modelId) && (!available || available.has(e.modelId)))
    .map(e => ({ modelId: e.modelId, inputUsdPerMillion: e.inputPriceUsdPerMillion!, outputUsdPerMillion: e.outputPriceUsdPerMillion!,
      intelligenceIndex: e.aa?.intelligenceIndex ?? null, reasoning: !BAZE_NO_REASONING_MODELS.has(e.modelId) }))
    .sort((a, b) => a.modelId.localeCompare(b.modelId));
}

// A plan from untrusted input: exactly the three tiers, each a listed option,
// reasoning one of the three levels, or null exactly when the model takes none.
export function parseStudentModelPlan(input: unknown, options: readonly StudentModelOption[]): StudentModelPlan | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  if (Object.keys(raw).length !== PLAN_TIERS.length || !PLAN_TIERS.every(t => Object.hasOwn(raw, t))) return null;
  const plan: Partial<Record<DifficultyTier, StudentModelChoice>> = {};
  for (const tier of PLAN_TIERS) {
    const c = raw[tier];
    if (!c || typeof c !== "object" || Array.isArray(c)) return null;
    const { modelId, reasoning, ...rest } = c as Record<string, unknown>;
    if (Object.keys(rest).length) return null;
    const option = options.find(o => o.modelId === modelId);
    if (!option) return null;
    if (option.reasoning ? !PLAN_REASONING.includes(reasoning as ReasoningEffort) : reasoning !== null) return null;
    plan[tier] = { modelId: option.modelId, reasoning: reasoning as ReasoningEffort | null };
  }
  return plan as StudentModelPlan;
}
