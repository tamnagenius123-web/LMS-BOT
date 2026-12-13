import type { ReasoningEffort } from "./model.js";

// Model-routing registry (BK10). Owner directive 2026-11-29 23:56 KST:
// a Decision/routing layer that assigns generation models to work from
// (a) the models callable through the SSU gateway (BAZE) API, scored
// with Artificial Analysis (AA) benchmark results, price efficiency and
// task difficulty; (b) the owner's existing OpenAI and Anthropic API-key
// routes, registered alongside; (c) owner-set chat-session defaults —
// OpenAI route: Terra at medium effort; Anthropic route: Sonnet at
// medium effort.
//
// This layer PROPOSES assignments only. It holds no credentials (routes
// are named by connection kind, never by value), makes no calls, and
// moves no money: BK04's paid counter still enforces the US$5/user/day
// ceiling and its route sub-budgets on every actual dispatch. It is NOT
// the Decider: ambiguous-choice decisions stay with the pinned
// `perplexity/pplx-decider-v1.3` via the OpenRouter Decisions API
// (BK01's PINNED_DECIDER_MODEL), which never appears in this catalog
// and is never an assignment result.
//
// Sources, all retrieved 2026-11-30 (KST):
// - BAZE prices: BK09.1's sampler (packages/providers/src/baze-pricing.ts)
//   over the gateway catalog. The pinned catalog revision
//   (BAZE_CATALOG_REVISION) is the 2026-11-30 full re-measurement:
//   per-model DETAIL records (GET /v1/gateway/models/{id}) for all
//   145 model ids, hashed as the sha256 of the sampler's canonical
//   JSON over the detail records sorted by model id. Measured
//   counts: 145 models — 85 carry a pricing block, 69 carry
//   complete USD input+output price cards per 1M tokens (this
//   registry's priced set), and 60 carry no pricing block (all
//   audio, image and video models). Every BAZE entry below was
//   re-verified against this snapshot: ids, priced flags and
//   prices match exactly. This pin supersedes the two earlier
//   list-response revisions, b6e62d9b… (BK09.1's filed sample) and
//   ef0641d8… (this registry's original sample): their counts
//   disagreed definitionally (the list view embeds pricing only
//   for llm models) and the catalog composition has since moved.
//   Re-pin cadence: re-measure monthly, and immediately whenever
//   a routing decision depends on exact catalog membership; a
//   re-pin updates this constant and the BK09.2 contract note in
//   one PR with a decisions.tsv row. BAZE settlement still
//   follows BK09.2: the gateway-reported `deducted_credit` is
//   authoritative; the card prices here are the routing layer's
//   efficiency input, not a settlement claim.
// - AA evidence: artificialanalysis.ai model pages (public). The AA
//   Intelligence Index is an effort-variant measurement; each entry
//   records the exact AA variant name measured (the AA base entry is
//   typically the max/default-effort variant). Models AA has not
//   measured — or whose published index is null — carry `aa: null`:
//   unmeasured, never estimated, never assigned automatically.
// - Direct-route (OpenAI/Anthropic) prices: AA's published per-model
//   list prices from the same model pages. At generation time every
//   direct-route price was cross-checked equal to the model's BAZE
//   card; the two sources agree for all eight direct entries.
// - OpenRouter generation entries carry AA evidence but an unmeasured
//   price basis (no OpenRouter card was sampled), so they are
//   catalogued but never auto-assigned.

// A route is a connection kind family, never a credential. "ssu-baze"
// is the SSU gateway's own identity (BK01): a BAZE call is never
// reported as a direct OpenAI/Anthropic call.
export type RoutingRoute =
  | "ssu-baze" | "openai-api-key" | "anthropic-api-key" | "openrouter";

// Task difficulty tiers for generation work, grounded in DESIGN §7.2's
// routing table (chat/classification low, summaries medium, alignment
// and study-page production high).
export type DifficultyTier = "low" | "medium" | "high";

export type PriceBasis =
  // The BK09.1-sampled gateway model card (USD list price per 1M
  // tokens) from the named catalog revision.
  | { kind: "baze-model-card"; catalogRevision: string }
  // AA's published list price for the model, from the cited model page.
  | { kind: "aa-published-list-price"; sourceUrl: string }
  // No sourced price: the entry is catalogued but never assigned.
  | { kind: "unmeasured" };

export interface AaEvidence {
  intelligenceIndex: number;
  // The exact AA entry measured, e.g. "GPT-6.1 Terra (Max)" — AA
  // indexes are effort-variant measurements, so the variant is part
  // of the evidence, not a detail.
  variant: string;
  sourceUrl: string;
  retrievedAt: string;
}

export interface ModelCatalogEntry {
  route: RoutingRoute;
  // The exact model id as callable on that route.
  modelId: string;
  // priced:false = catalogued but not routable: no sourced price, so
  // the assignment policy can never select the entry.
  priced: boolean;
  inputPriceUsdPerMillion: number | null;
  outputPriceUsdPerMillion: number | null;
  priceBasis: PriceBasis;
  // null = AA has not published an Intelligence Index for this model
  // (unmeasured). Unmeasured entries are never assigned automatically.
  aa: AaEvidence | null;
}

// The pinned catalog revision: the 2026-11-30 full detail-record
// measurement (see Sources above for its definition, the measured
// counts and the re-pin cadence). Every BAZE entry in this
// registry carries this revision in its price basis.
export const BAZE_CATALOG_REVISION = "d7defae3f674ec55f4e10bef3baeddce1c0f7a935efd7ff574153120db6f2286";

// The comparison key for price efficiency: USD per 1M input tokens plus
// USD per 1M output tokens. A single transparent sum, stated here so
// two readers always reproduce the same ranking; it is a routing
// comparison key, not a predicted bill (metering is BK04's).
export function costKeyUsdPerMillion(entry: ModelCatalogEntry): number | null {
  if (!entry.priced || entry.inputPriceUsdPerMillion === null || entry.outputPriceUsdPerMillion === null)
    return null;
  return entry.inputPriceUsdPerMillion + entry.outputPriceUsdPerMillion;
}

// Difficulty bars over the AA Intelligence Index, set from the measured
// distribution in this catalog (retrieved 2026-11-30): the cheapest
// measured models cluster at II 24–37, competent summarization-class
// models at 31–55, and study-production-class models above 45. A bar
// is a policy threshold, not a benchmark claim: a model below the bar
// is not "bad", it is not assigned to that tier automatically.
export const TIER_BARS: Readonly<Record<DifficultyTier, number>> = {
  low: 15,
  medium: 30,
  high: 45,
};

// Deterministic route preference when cost and score tie exactly: the
// school gateway route first (its credits are the owner's school
// allocation), then the owner's direct API-key routes, then OpenRouter.
export const ROUTE_PREFERENCE: readonly RoutingRoute[] = [
  "ssu-baze", "openai-api-key", "anthropic-api-key", "openrouter",
];

// The five Workers (gateway, collector, media, digest, study) and the
// generation tasks each routes, with the DESIGN §7.2 effort for the
// task class. Deterministic/code stages (session, diff, attendance,
// persistence) and STT have no row here: they take no reasoning effort
// (DESIGN §7.2) and are not model-routed.
export type WorkerId = "gateway" | "collector" | "media" | "digest" | "study";

export interface WorkerTaskProfile {
  worker: WorkerId;
  task: string;
  tier: DifficultyTier;
  effort: ReasoningEffort;
}

export const WORKER_TASK_PROFILES: readonly WorkerTaskProfile[] = [
  // Interactive chat: latency-sensitive, low–medium difficulty. The
  // owner's pinned per-route defaults below govern the basic chat
  // session; this row is the automatic fallback tier.
  { worker: "gateway", task: "chat-session", tier: "medium", effort: "medium" },
  // Structured extraction from LMS/유세인트 surfaces (timetable
  // irregular-input parsing assist, notice field extraction).
  { worker: "collector", task: "structured-extraction", tier: "low", effort: "low" },
  // Video highlight selection over code-extracted candidates.
  { worker: "media", task: "highlight-selection", tier: "medium", effort: "medium" },
  // Transcript/material alignment: cross-source comparison (DESIGN
  // §7.2 rates alignment high).
  { worker: "media", task: "transcript-alignment", tier: "high", effort: "high" },
  // Notice classification, summaries, deadlines, cancellations.
  { worker: "digest", task: "notice-digest", tier: "medium", effort: "medium" },
  // Study-page production: source synthesis, the review product's core.
  { worker: "study", task: "study-page", tier: "high", effort: "high" },
];

// Owner-set defaults for the basic chat session agent (directive
// 2026-11-29 23:56 KST). A pinned default is owner policy: it resolves
// without consulting the AA bar, and its AA evidence is recorded for
// information, never as a gate. Routes without a pin return null from
// resolveChatDefault and fall back to the automatic policy.
// - OpenAI: Terra = gpt-6.1-terra (the Terra tier confirmed on the
//   owner's key), medium effort. AA measures GPT-6.1 Terra (Medium)
//   at II 38.11 (retrieved 2026-11-30).
// - Anthropic: Sonnet = claude-sonnet-5-5, medium effort (owner
//   clarification 2026-11-30 00:15 KST: "Sonnet" in the directive
//   means the 5.5 model, and likewise "Opus" means
//   claude-opus-5-5). AA measures Claude Sonnet 5.5 at II 54.73 for
//   its Max variant (registered in this catalog); no medium-effort
//   measurement is recorded, so the default records its at-effort
//   AA index as unmeasured rather than borrowing the max number.
//   Correction — 2026-11-30 (supplement to this pin note; this
//   note supersedes the rationale recorded for the pin in
//   decisions.tsv 2026-11-30 00:17 KST): the pin stands, but its
//   basis is corrected. The 00:17 row quoted the owner's reason
//   as "cheaper"; on the prices recorded in this registry the two
//   models are identical (claude-sonnet-5 and claude-sonnet-5-5
//   both $2 input / $10 output per 1M tokens), so list price is
//   not the basis. The owner's corrected basis (decision
//   2026-11-30 02:37 KST): per-task cost is lower because the
//   smarter model reaches equivalent quality with fewer tokens
//   and retries, and any cost comparison for this pin must
//   include cache read and cache write costs, not list price
//   alone.
export interface ChatSessionDefault {
  route: RoutingRoute;
  modelId: string;
  effort: ReasoningEffort;
  aaIntelligenceIndexAtEffort: number | null;
  aaVariantAtEffort: string | null;
}

export const CHAT_SESSION_DEFAULTS: readonly ChatSessionDefault[] = [
  {
    route: "openai-api-key", modelId: "gpt-6.1-terra", effort: "medium",
    aaIntelligenceIndexAtEffort: 38.11, aaVariantAtEffort: "GPT-6.1 Terra (Medium)",
  },
  {
    route: "anthropic-api-key", modelId: "claude-sonnet-5-5", effort: "medium",
    aaIntelligenceIndexAtEffort: null, aaVariantAtEffort: null,
  },
];

export function resolveChatDefault(route: RoutingRoute): ChatSessionDefault | null {
  return CHAT_SESSION_DEFAULTS.find(d => d.route === route) ?? null;
}

export interface ModelAssignment {
  route: RoutingRoute;
  modelId: string;
  tier: DifficultyTier;
  effort: ReasoningEffort;
  intelligenceIndex: number;
  costKeyUsdPerMillion: number;
}

// Owner pin for the SSU BAZE generation route (BK11; owner directive
// 2026-12-13: "deepseek 최신버전 flash, glm 5.3 flash를 high 사고수준으로").
// A pin is owner policy and OVERRIDES TIER_BARS explicitly: neither
// model clears the high bar (deepseek-v4.1-flash II 32.4, glm-5.3-flash
// II 27.74, both < 45), and the bars themselves stay unchanged for the
// automatic policy. Every BAZE call sends reasoning_effort "high"
// whatever the task tier; the tier only picks the model. Speech is not
// pinned here: BAZE serves no lecture-stt.
// `requestCapHonored` is measured (2026-12-13): deepseek-v4.1-flash
// stops at max_tokens (reasoning included); glm-5.3-flash ignores both
// max_tokens and max_completion_tokens, so its admission bound must use
// the model card's max_output_tokens instead of the request bound.
// `reasoningHeadroomTokens`: at reasoning_effort high, reasoning tokens
// are inside completion_tokens and deepseek stops at max_tokens, so a
// caller's text budget alone can be spent entirely on reasoning
// (measured: 40/40 reasoning, empty reply). The port sends max_tokens =
// the caller's budget + this headroom and counts both in admission.
// Measured reasoning shares on 2026-12-13: 89 of 573, 102 of 112, 26 of
// 29, 561 of 562 (glm, uncapped). 4096 covers them with margin at about
// US$0.005 of extra admission bound on deepseek.
export interface BazeOwnerPinModel {
  modelId: string;
  requestCapHonored: boolean;
  cardMaxOutputTokens: number;
}

export interface BazeOwnerPin {
  route: "ssu-baze";
  reasoningEffort: "high";
  reasoningHeadroomTokens: number;
  tierModels: Readonly<Record<DifficultyTier, string>>;
  models: readonly BazeOwnerPinModel[];
  overridesTierBars: true;
}

export const BAZE_OWNER_PIN: BazeOwnerPin = {
  route: "ssu-baze",
  reasoningEffort: "high",
  reasoningHeadroomTokens: 4096,
  tierModels: { low: "glm-5.3-flash", medium: "deepseek-v4.1-flash", high: "deepseek-v4.1-flash" },
  models: [
    { modelId: "deepseek-v4.1-flash", requestCapHonored: true, cardMaxOutputTokens: 384_000 },
    { modelId: "glm-5.3-flash", requestCapHonored: false, cardMaxOutputTokens: 131_072 },
  ],
  overridesTierBars: true,
};

export interface OwnerPinnedAssignment {
  status: "owner_pinned";
  assignment: ModelAssignment;
  bar: number;
  clearsBar: boolean;
  reason: string;
}

// Resolves the BAZE owner pin for one tier against the catalog. The
// result always names the bar and whether the pinned model clears it,
// so an override is a visible policy outcome, never a silent change of
// the bar. Refuses (null) when the pinned model is not a priced,
// AA-measured catalog entry on the BAZE route.
export function resolveBazeOwnerPin(
  catalog: readonly ModelCatalogEntry[], tier: DifficultyTier,
): OwnerPinnedAssignment | null {
  const modelId = BAZE_OWNER_PIN.tierModels[tier];
  const entry = catalog.find(e => e.route === "ssu-baze" && e.modelId === modelId);
  const cost = entry ? costKeyUsdPerMillion(entry) : null;
  if (!entry || entry.aa === null || cost === null) return null;
  const bar = TIER_BARS[tier], ii = entry.aa.intelligenceIndex, clearsBar = ii >= bar;
  return {
    status: "owner_pinned",
    assignment: { route: "ssu-baze", modelId, tier, effort: BAZE_OWNER_PIN.reasoningEffort, intelligenceIndex: ii, costKeyUsdPerMillion: cost },
    bar, clearsBar,
    reason: clearsBar
      ? `owner pin ${modelId} clears the ${tier} bar (II ${ii} >= ${bar})`
      : `owner pin ${modelId} overrides the ${tier} bar (II ${ii} < ${bar}); the bar is unchanged for automatic assignment`,
  };
}

export type AssignmentResult =
  | { status: "assigned"; assignment: ModelAssignment }
  // No candidate cleared the tier bar. The strongest measured, priced
  // candidate is returned explicitly flagged: escalation is a visible
  // policy outcome, never a silent downgrade of the bar and never a
  // silent substitution of an unmeasured model.
  | { status: "escalated"; assignment: ModelAssignment; bar: number; reason: string }
  | { status: "refused"; code: "no_measured_candidate"; tier: DifficultyTier; reason: string };

function tierEffort(tier: DifficultyTier): ReasoningEffort {
  return tier;
}

// The assignment policy: among catalog entries that are priced AND
// AA-measured, pick the cheapest whose Intelligence Index clears the
// tier bar. Ordering is total and deterministic: cost key ascending,
// then Intelligence Index descending (a tie on price buys the stronger
// model), then ROUTE_PREFERENCE, then model id. Unpriced and
// unmeasured entries are invisible to this function by construction.
export function assignModel(
  catalog: readonly ModelCatalogEntry[],
  tier: DifficultyTier,
  routes?: readonly RoutingRoute[],
): AssignmentResult {
  const bar = TIER_BARS[tier];
  const eligible = catalog
    .filter(e => (routes === undefined || routes.includes(e.route))
      && e.aa !== null && costKeyUsdPerMillion(e) !== null)
    .map(e => ({
      entry: e,
      cost: costKeyUsdPerMillion(e)!,
      ii: e.aa!.intelligenceIndex,
    }));
  if (eligible.length === 0) {
    return {
      status: "refused", code: "no_measured_candidate", tier,
      reason: `no priced, AA-measured model is catalogued for tier ${tier}; assignment refuses rather than guessing`,
    };
  }
  const byPolicy = [...eligible].sort((a, b) =>
    (a.cost - b.cost) || (b.ii - a.ii)
    || (ROUTE_PREFERENCE.indexOf(a.entry.route) - ROUTE_PREFERENCE.indexOf(b.entry.route))
    || (a.entry.modelId < b.entry.modelId ? -1 : a.entry.modelId > b.entry.modelId ? 1 : 0));
  const clearing = byPolicy.find(c => c.ii >= bar);
  if (clearing) {
    return {
      status: "assigned",
      assignment: {
        route: clearing.entry.route, modelId: clearing.entry.modelId, tier,
        effort: tierEffort(tier), intelligenceIndex: clearing.ii,
        costKeyUsdPerMillion: clearing.cost,
      },
    };
  }
  const strongest = [...eligible].sort((a, b) =>
    (b.ii - a.ii) || (a.cost - b.cost)
    || (ROUTE_PREFERENCE.indexOf(a.entry.route) - ROUTE_PREFERENCE.indexOf(b.entry.route))
    || (a.entry.modelId < b.entry.modelId ? -1 : a.entry.modelId > b.entry.modelId ? 1 : 0))[0]!;
  return {
    status: "escalated",
    assignment: {
      route: strongest.entry.route, modelId: strongest.entry.modelId, tier,
      effort: tierEffort(tier), intelligenceIndex: strongest.ii,
      costKeyUsdPerMillion: strongest.cost,
    },
    bar,
    reason: `no priced, AA-measured model clears the ${tier} bar (II >= ${bar}); escalated to the strongest measured candidate instead of lowering the bar silently`,
  };
}

// Resolve one worker task profile through the automatic policy. The
// gateway chat-session row resolves the same way when no route is
// pinned; when the user's connection route has an owner pin, callers
// use resolveChatDefault first (the pin governs).
export function assignForWorkerTask(
  catalog: readonly ModelCatalogEntry[],
  worker: WorkerId,
  task: string,
): { profile: WorkerTaskProfile; result: AssignmentResult } | null {
  const profile = WORKER_TASK_PROFILES.find(p => p.worker === worker && p.task === task);
  if (!profile) return null;
  return { profile, result: assignModel(catalog, profile.tier) };
}

// The routable model catalog. BAZE entries stand at the pinned
// BAZE_CATALOG_REVISION snapshot (145 models: 69 with complete
// price cards, 76 without a complete card — of those, 16 carry a
// partial pricing block and 60 carry none); direct-route and
// OpenRouter entries follow. See the header for sources and the
// AA-variant rule.
export const MODEL_CATALOG: readonly ModelCatalogEntry[] = [
  { route: "ssu-baze", modelId: "bytedance/seedance-1-pro", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "bytedance/seedance-1.0-pro/fast", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "bytedance/seedance-2.0", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "bytedance/seedance-2.0/fast", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "bytedance/seedance-2.0/mini", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "bytedance/seedance-2.5", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "bytedance/seedance-2.5/flash", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "bytedance/seedream-4", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "bytedance/seedream-5-5", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "bytedance/seedream-5-flash", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "bytedance/seedream-5-pro", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "bytedance/seedream/v5/pro/layerize", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "claude-fable-5", priced: true, inputPriceUsdPerMillion: 10, outputPriceUsdPerMillion: 50,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "claude-fable-5-1", priced: true, inputPriceUsdPerMillion: 10, outputPriceUsdPerMillion: 50,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "claude-fable-5-2", priced: true, inputPriceUsdPerMillion: 8, outputPriceUsdPerMillion: 40,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 64.77, variant: "Claude Fable 5.2 (Max, Default Fallback)", sourceUrl: "https://artificialanalysis.ai/models/claude-fable-5-2", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "claude-haiku-4-5-20251001", priced: true, inputPriceUsdPerMillion: 1, outputPriceUsdPerMillion: 5,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "claude-haiku-5-5", priced: true, inputPriceUsdPerMillion: 0.1, outputPriceUsdPerMillion: 0.5,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 36.54, variant: "Claude Haiku 5.5 (Max)", sourceUrl: "https://artificialanalysis.ai/models/claude-haiku-5-5", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "claude-opus-4-6", priced: true, inputPriceUsdPerMillion: 5, outputPriceUsdPerMillion: 25,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "claude-opus-4-7", priced: true, inputPriceUsdPerMillion: 5, outputPriceUsdPerMillion: 25,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "claude-opus-4-8", priced: true, inputPriceUsdPerMillion: 5, outputPriceUsdPerMillion: 25,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "claude-opus-5", priced: true, inputPriceUsdPerMillion: 5, outputPriceUsdPerMillion: 25,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 44.16, variant: "Claude Opus 5 (Max)", sourceUrl: "https://artificialanalysis.ai/models/claude-opus-5", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "claude-opus-5-5", priced: true, inputPriceUsdPerMillion: 4, outputPriceUsdPerMillion: 20,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 59.12, variant: "Claude Opus 5.5 (Max, Default Fallback)", sourceUrl: "https://artificialanalysis.ai/models/claude-opus-5-5", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "claude-sonnet-4-6", priced: true, inputPriceUsdPerMillion: 3, outputPriceUsdPerMillion: 15,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "claude-sonnet-5", priced: true, inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 10,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "claude-sonnet-5-5", priced: true, inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 10,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 54.73, variant: "Claude Sonnet 5.5 (Max, Default Fallback)", sourceUrl: "https://artificialanalysis.ai/models/claude-sonnet-5-5", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "deepseek-v4-pro", priced: true, inputPriceUsdPerMillion: 2.4, outputPriceUsdPerMillion: 4.8,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 23.06, variant: "DeepSeek V4 Pro 0813 (Max)", sourceUrl: "https://artificialanalysis.ai/models/deepseek-v4-pro", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "deepseek-v4.1-flash", priced: true, inputPriceUsdPerMillion: 0.3, outputPriceUsdPerMillion: 1.2,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 32.4, variant: "DeepSeek V4.1 Flash 1017 (Max)", sourceUrl: "https://artificialanalysis.ai/models/deepseek-v4-1-flash-1017", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "elevenlabs-music", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "elevenlabs-sfx", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "fal-ai/bytedance/seedream/v4.5", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "fal-ai/bytedance/seedream/v5/lite", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "fal-ai/fast-sdxl", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "fal-ai/flux-2-pro", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "fal-ai/flux-pro/v1.1", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "fal-ai/ideogram/v3", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "fal-ai/kling-video/o3", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "fal-ai/kling-video/v2.5-turbo/pro", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "fal-ai/kling-video/v3", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "fal-ai/minimax/hailuo-02", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "fal-ai/pixverse/v5", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "fal-ai/recraft/v4/text-to-image", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "fal-ai/vidu/q3", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gemini-2.5-flash-image", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gemini-3-pro-image-preview", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gemini-3.1-flash-image-preview", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gemini-3.1-flash-lite", priced: true, inputPriceUsdPerMillion: 0.25, outputPriceUsdPerMillion: 1.5,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 6.16, variant: "Gemini 3.1 Flash-Lite", sourceUrl: "https://artificialanalysis.ai/models/gemini-3-1-flash-lite-preview", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "gemini-3.1-flash-lite-image", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gemini-3.1-flash-tts-preview", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gemini-3.1-pro-preview", priced: true, inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 12,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gemini-3.5-flash", priced: true, inputPriceUsdPerMillion: 1.5, outputPriceUsdPerMillion: 9,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gemini-3.5-flash-lite", priced: true, inputPriceUsdPerMillion: 0.3, outputPriceUsdPerMillion: 2.5,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gemini-3.6-flash", priced: true, inputPriceUsdPerMillion: 0.75, outputPriceUsdPerMillion: 3.75,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gemini-3.7-flash", priced: true, inputPriceUsdPerMillion: 0.75, outputPriceUsdPerMillion: 3.75,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gemini-3.8-flash", priced: true, inputPriceUsdPerMillion: 0.75, outputPriceUsdPerMillion: 3.75,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gemini-3.8-flash-tts", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gemini-3.8-live", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gemini-3.8-live-extended-thinking", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gemini-4-argon", priced: true, inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 10,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 50.51, variant: "Gemini 4 Argon (High)", sourceUrl: "https://artificialanalysis.ai/models/gemini-4-argon", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "gemini-4-carbon", priced: true, inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 10,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 60.13, variant: "Gemini 4 Carbon (High)", sourceUrl: "https://artificialanalysis.ai/models/gemini-4-carbon", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "gemini-4-hydrogen", priced: true, inputPriceUsdPerMillion: 1.5, outputPriceUsdPerMillion: 7.5,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 54.07, variant: "Gemini 4 Hydrogen (Xhigh)", sourceUrl: "https://artificialanalysis.ai/models/gemini-4-hydrogen", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "gemini-4-neon", priced: true, inputPriceUsdPerMillion: 3, outputPriceUsdPerMillion: 15,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 61.55, variant: "Gemini 4 Neon (Xhigh)", sourceUrl: "https://artificialanalysis.ai/models/gemini-4-neon", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "gemini-embedding-2", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gemini-nano-banana-2.1", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "glm-5.2", priced: true, inputPriceUsdPerMillion: 1.4, outputPriceUsdPerMillion: 4.4,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "glm-5.3", priced: true, inputPriceUsdPerMillion: 1.4, outputPriceUsdPerMillion: 4.4,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 31.55, variant: "GLM-5.3 (Max)", sourceUrl: "https://artificialanalysis.ai/models/glm-5-3", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "glm-5.3-flash", priced: true, inputPriceUsdPerMillion: 0.15, outputPriceUsdPerMillion: 0.5,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 27.74, variant: "GLM-5.3-Flash (Max)", sourceUrl: "https://artificialanalysis.ai/models/glm-5-3-flash", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "google/gemini-omni-flash/v1.1", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "google/gemini-omni-flash/v1.2", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "google/gemma-3-27b-it", priced: true, inputPriceUsdPerMillion: 0.08, outputPriceUsdPerMillion: 0.16,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "google/gemma-4-31B-it", priced: true, inputPriceUsdPerMillion: 0.2, outputPriceUsdPerMillion: 0.4,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-5.1", priced: true, inputPriceUsdPerMillion: 1.25, outputPriceUsdPerMillion: 10,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-5.2", priced: true, inputPriceUsdPerMillion: 1.75, outputPriceUsdPerMillion: 14,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-5.2-pro", priced: true, inputPriceUsdPerMillion: 21, outputPriceUsdPerMillion: 168,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-5.4", priced: true, inputPriceUsdPerMillion: 2.5, outputPriceUsdPerMillion: 15,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-5.4-mini", priced: true, inputPriceUsdPerMillion: 0.75, outputPriceUsdPerMillion: 4.5,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-5.4-nano", priced: true, inputPriceUsdPerMillion: 0.2, outputPriceUsdPerMillion: 1.25,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-5.4-pro", priced: true, inputPriceUsdPerMillion: 30, outputPriceUsdPerMillion: 180,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-5.5", priced: true, inputPriceUsdPerMillion: 5, outputPriceUsdPerMillion: 30,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-5.6-luna", priced: true, inputPriceUsdPerMillion: 0.2, outputPriceUsdPerMillion: 1.2,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 23.79, variant: "GPT-5.6 Luna (Max)", sourceUrl: "https://artificialanalysis.ai/models/gpt-5-6-luna", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "gpt-5.6-sol", priced: true, inputPriceUsdPerMillion: 4, outputPriceUsdPerMillion: 20,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-5.6-terra", priced: true, inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 12,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-6-astra", priced: true, inputPriceUsdPerMillion: 10, outputPriceUsdPerMillion: 50,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-6-luna", priced: true, inputPriceUsdPerMillion: 0.1, outputPriceUsdPerMillion: 0.5,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 27.86, variant: "GPT-6 Luna (Max)", sourceUrl: "https://artificialanalysis.ai/models/gpt-6-luna", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "gpt-6-luna-decisions", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-6-sol", priced: true, inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 10,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 44.1, variant: "GPT-6 Sol (Max)", sourceUrl: "https://artificialanalysis.ai/models/gpt-6-sol", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "gpt-6.1-sol", priced: true, inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 10,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-6.1-terra", priced: true, inputPriceUsdPerMillion: 1, outputPriceUsdPerMillion: 5,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 51.39, variant: "GPT-6.1 Terra (Max)", sourceUrl: "https://artificialanalysis.ai/models/gpt-6-1-terra", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "gpt-6.2-astra", priced: true, inputPriceUsdPerMillion: 8, outputPriceUsdPerMillion: 40,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 62.19, variant: "GPT-6.2 Astra (Max)", sourceUrl: "https://artificialanalysis.ai/models/gpt-6-2-astra", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "gpt-6.2-sol", priced: true, inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 10,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 57.26, variant: "GPT-6.2 Sol (Max)", sourceUrl: "https://artificialanalysis.ai/models/gpt-6-2-sol", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "gpt-audio-1.5", priced: true, inputPriceUsdPerMillion: 2.5, outputPriceUsdPerMillion: 10,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-image-2", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-image-2.5-flare", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-image-2.5-sunburst", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-image-2.6-flare", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-image-2.6-sunburst", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-live-1", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-realtime-2.1", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "gpt-realtime-2.1-mini", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "grok-4-1-fast", priced: true, inputPriceUsdPerMillion: 0.2, outputPriceUsdPerMillion: 0.5,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "grok-4.5", priced: true, inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 6,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "grok-4.6", priced: true, inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 6,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "grok-4.7", priced: true, inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 6,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 35.37, variant: "Grok 4.7 (Xhigh)", sourceUrl: "https://artificialanalysis.ai/models/grok-4-7", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "grok-voice-3.0", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "happyhorse-1.1-t2v", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "ideogram/v4/fast", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "jev-1.13.0", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "jev-1.14.0", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "kimi-k3", priced: true, inputPriceUsdPerMillion: 3, outputPriceUsdPerMillion: 15,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "kimi-k3.1-pro", priced: true, inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 10,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 46.55, variant: "Kimi K3.1 Pro", sourceUrl: "https://artificialanalysis.ai/models/kimi-k3-1-pro", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "kling/v4", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "lightricks/ltx-2.5/fast", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "lightricks/ltx-2.5/pro", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "luma/agent/ray/v3.2", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "lyria-3-clip-preview", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "lyria-3-pro-preview", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "minimax/h3-max", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "minimax/h3-max-turbo", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "muse-spark-1.3", priced: true, inputPriceUsdPerMillion: 1.25, outputPriceUsdPerMillion: 4.25,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "qwen-image-3.0", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "qwen-image-3.0-pro", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "qwen3-rerank", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "qwen3.7-max", priced: true, inputPriceUsdPerMillion: 2.5, outputPriceUsdPerMillion: 7.5,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "qwen3.7-plus", priced: true, inputPriceUsdPerMillion: 0.4, outputPriceUsdPerMillion: 1.6,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "qwen3.7-text-embedding", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "qwen3.8-flash", priced: true, inputPriceUsdPerMillion: 0.15, outputPriceUsdPerMillion: 0.47,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 28.47, variant: "Qwen3.8-Flash-Next", sourceUrl: "https://artificialanalysis.ai/models/qwen3-8-flash-next", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "qwen3.8-max", priced: true, inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 6,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "qwen4-max", priced: true, inputPriceUsdPerMillion: 1.5, outputPriceUsdPerMillion: 4.5,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: { intelligenceIndex: 42.79, variant: "Qwen4 Max", sourceUrl: "https://artificialanalysis.ai/models/qwen4-max", retrievedAt: "2026-11-30" } },
  { route: "ssu-baze", modelId: "seed-2-0-lite-260428", priced: true, inputPriceUsdPerMillion: 0.25, outputPriceUsdPerMillion: 2,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "seed-2-0-pro-260328", priced: true, inputPriceUsdPerMillion: 0.5, outputPriceUsdPerMillion: 3,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "solar-mini4", priced: true, inputPriceUsdPerMillion: 0.1, outputPriceUsdPerMillion: 0.4,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "solar-pro3", priced: true, inputPriceUsdPerMillion: 0.15, outputPriceUsdPerMillion: 0.6,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "solar-pro4", priced: true, inputPriceUsdPerMillion: 0.3, outputPriceUsdPerMillion: 1.2,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "sonar-pro", priced: true, inputPriceUsdPerMillion: 3, outputPriceUsdPerMillion: 15,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "sonar-reasoning-pro", priced: true, inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 8,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "stt-async-v5", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "stt-async-v6", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "text-embedding-3-large", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "text-embedding-3-small", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "text-embedding-v4", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "tongyi-embedding-vision-plus", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "wan3.0-video", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "wan3.0-video-prime", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "xai/grok-imagine-image/v2.0/text-to-image", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "xai/grok-imagine-video", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "ssu-baze", modelId: "z-image-turbo", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "baze-model-card", catalogRevision: BAZE_CATALOG_REVISION }, aa: null },
  { route: "openai-api-key", modelId: "gpt-6.2-astra", priced: true, inputPriceUsdPerMillion: 8, outputPriceUsdPerMillion: 40,
    priceBasis: { kind: "aa-published-list-price", sourceUrl: "https://artificialanalysis.ai/models/gpt-6-2-astra" }, aa: { intelligenceIndex: 62.19, variant: "GPT-6.2 Astra (Max)", sourceUrl: "https://artificialanalysis.ai/models/gpt-6-2-astra", retrievedAt: "2026-11-30" } },
  { route: "openai-api-key", modelId: "gpt-6.2-sol", priced: true, inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 10,
    priceBasis: { kind: "aa-published-list-price", sourceUrl: "https://artificialanalysis.ai/models/gpt-6-2-sol" }, aa: { intelligenceIndex: 57.26, variant: "GPT-6.2 Sol (Max)", sourceUrl: "https://artificialanalysis.ai/models/gpt-6-2-sol", retrievedAt: "2026-11-30" } },
  { route: "openai-api-key", modelId: "gpt-6.1-terra", priced: true, inputPriceUsdPerMillion: 1, outputPriceUsdPerMillion: 5,
    priceBasis: { kind: "aa-published-list-price", sourceUrl: "https://artificialanalysis.ai/models/gpt-6-1-terra" }, aa: { intelligenceIndex: 51.39, variant: "GPT-6.1 Terra (Max)", sourceUrl: "https://artificialanalysis.ai/models/gpt-6-1-terra", retrievedAt: "2026-11-30" } },
  { route: "openai-api-key", modelId: "gpt-6-luna", priced: true, inputPriceUsdPerMillion: 0.1, outputPriceUsdPerMillion: 0.5,
    priceBasis: { kind: "aa-published-list-price", sourceUrl: "https://artificialanalysis.ai/models/gpt-6-luna" }, aa: { intelligenceIndex: 27.86, variant: "GPT-6 Luna (Max)", sourceUrl: "https://artificialanalysis.ai/models/gpt-6-luna", retrievedAt: "2026-11-30" } },
  { route: "anthropic-api-key", modelId: "claude-sonnet-5", priced: true, inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 10,
    priceBasis: { kind: "aa-published-list-price", sourceUrl: "https://artificialanalysis.ai/models/claude-sonnet-5" }, aa: null },
  { route: "anthropic-api-key", modelId: "claude-sonnet-5-5", priced: true, inputPriceUsdPerMillion: 2, outputPriceUsdPerMillion: 10,
    priceBasis: { kind: "aa-published-list-price", sourceUrl: "https://artificialanalysis.ai/models/claude-sonnet-5-5" }, aa: { intelligenceIndex: 54.73, variant: "Claude Sonnet 5.5 (Max, Default Fallback)", sourceUrl: "https://artificialanalysis.ai/models/claude-sonnet-5-5", retrievedAt: "2026-11-30" } },
  { route: "anthropic-api-key", modelId: "claude-opus-5-5", priced: true, inputPriceUsdPerMillion: 4, outputPriceUsdPerMillion: 20,
    priceBasis: { kind: "aa-published-list-price", sourceUrl: "https://artificialanalysis.ai/models/claude-opus-5-5" }, aa: { intelligenceIndex: 59.12, variant: "Claude Opus 5.5 (Max, Default Fallback)", sourceUrl: "https://artificialanalysis.ai/models/claude-opus-5-5", retrievedAt: "2026-11-30" } },
  { route: "anthropic-api-key", modelId: "claude-haiku-5-5", priced: true, inputPriceUsdPerMillion: 0.1, outputPriceUsdPerMillion: 0.5,
    priceBasis: { kind: "aa-published-list-price", sourceUrl: "https://artificialanalysis.ai/models/claude-haiku-5-5" }, aa: { intelligenceIndex: 36.54, variant: "Claude Haiku 5.5 (Max)", sourceUrl: "https://artificialanalysis.ai/models/claude-haiku-5-5", retrievedAt: "2026-11-30" } },
  { route: "openrouter", modelId: "gpt-6.1-terra", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "unmeasured" }, aa: { intelligenceIndex: 51.39, variant: "GPT-6.1 Terra (Max)", sourceUrl: "https://artificialanalysis.ai/models/gpt-6-1-terra", retrievedAt: "2026-11-30" } },
  { route: "openrouter", modelId: "claude-sonnet-5-5", priced: false, inputPriceUsdPerMillion: null, outputPriceUsdPerMillion: null,
    priceBasis: { kind: "unmeasured" }, aa: { intelligenceIndex: 54.73, variant: "Claude Sonnet 5.5 (Max, Default Fallback)", sourceUrl: "https://artificialanalysis.ai/models/claude-sonnet-5-5", retrievedAt: "2026-11-30" } },];
