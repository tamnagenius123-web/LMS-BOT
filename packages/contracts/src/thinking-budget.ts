import type { RoutingRoute } from "./model-routing.js";

// Five-level thinking budget (ER01, Astra Round 4 delta §0.2, §7.2): how much
// reasoning capacity an operation may use, how each route can deliver it, and
// what was actually delivered. The policy that picks a level for a task
// (base budgets, escalation, the flash-tier Max rule) is ER02, not here.
//
// Laws carried from the delta: a model cannot grant itself a higher budget,
// so resolution never goes above the requested level; and a benchmark
// measured at one effort variant is not evidence for another (BK10 gap 2).
// The level names are the delta's scenario vocabulary (Low/Medium/High/
// XHigh/Max) paired in order with its 8K-128K budget schema; K = 1024.

export const THINKING_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];
export const THINKING_BUDGET_TOKENS: Readonly<Record<ThinkingLevel, number>> = {
  low: 8_192, medium: 16_384, high: 65_536, xhigh: 98_304, max: 131_072,
};
const rank = (l: ThinkingLevel) => THINKING_LEVELS.indexOf(l);

// How a route exposes reasoning control to its adapter.
export type NativeEffortControl =
  | { kind: "effort-enum"; parameter: string; supported: readonly ThinkingLevel[] }
  | { kind: "budget-tokens"; parameter: string; maxTokens: number }
  | { kind: "none" };

// What the landed generation adapters actually send, read from their code.
// A route with no entry has no generation adapter yet.
// - openai-api-key: terra.ts posts Responses `reasoning: { effort }` with low/medium/high.
// - ssu-baze: baze.ts posts chat completions with no reasoning control at all,
//   so its delivered effort is "none" whatever level was requested.
export const LANDED_ADAPTER_CONTROLS: Readonly<Partial<Record<RoutingRoute, NativeEffortControl>>> = {
  "openai-api-key": { kind: "effort-enum", parameter: "reasoning.effort", supported: ["low", "medium", "high"] },
  "ssu-baze": { kind: "none" },
};

export type EffortResolution =
  | { status: "resolved"; requested: ThinkingLevel; effective: ThinkingLevel | "none"; budgetTokens: number | null;
      native: { parameter: string; value: string | number } | null; downgraded: boolean }
  | { status: "incompatible"; requested: ThinkingLevel; reason: string };

export function resolveEffort(requested: ThinkingLevel, control: NativeEffortControl): EffortResolution {
  if (control.kind === "none")
    return { status: "resolved", requested, effective: "none", budgetTokens: null, native: null, downgraded: true };
  const levels = control.kind === "effort-enum"
    ? control.supported.filter(l => rank(l) <= rank(requested))
    : THINKING_LEVELS.filter(l => rank(l) <= rank(requested) && THINKING_BUDGET_TOKENS[l] <= control.maxTokens);
  const effective = [...levels].sort((a, b) => rank(b) - rank(a))[0];
  if (!effective) return { status: "incompatible", requested, reason: "the route's lowest effort is above the requested budget" };
  const budgetTokens = THINKING_BUDGET_TOKENS[effective];
  return { status: "resolved", requested, effective, budgetTokens,
    native: { parameter: control.parameter, value: control.kind === "effort-enum" ? effective : budgetTokens },
    downgraded: effective !== requested };
}

// The model-effective-effort record for one call: the delivered level comes
// from the resolution (what was sent), never from the model's own claim.
export interface EffortReceipt {
  requested: ThinkingLevel; effective: ThinkingLevel | "none"; downgraded: boolean;
  budgetTokens: number | null;
  reasoningTokens: number | null; // provider-reported reasoning tokens, when the route reports them
  overBudget: boolean | null; // null when either side is unknown
}

export function effortReceipt(resolution: EffortResolution, observed: { reasoningTokens: number | null }): EffortReceipt {
  if (resolution.status !== "resolved") throw new Error("an incompatible effort was never dispatched, so it has no receipt");
  const { requested, effective, downgraded, budgetTokens } = resolution;
  const { reasoningTokens } = observed;
  return { requested, effective, downgraded, budgetTokens, reasoningTokens,
    overBudget: reasoningTokens === null || budgetTokens === null ? null : reasoningTokens > budgetTokens };
}

// The effort variant an AA entry name states, e.g. "GPT-6.1 Terra (Medium)".
// An unsuffixed entry does not state its variant and so proves nothing about
// any particular level.
export function aaVariantLevel(variant: string): ThinkingLevel | null {
  const m = /\((low|medium|high|xhigh|max)\)\s*$/i.exec(variant);
  return m ? (m[1]!.toLowerCase() as ThinkingLevel) : null;
}
export const evidenceAppliesAt = (variant: string, level: ThinkingLevel): boolean => aaVariantLevel(variant) === level;
