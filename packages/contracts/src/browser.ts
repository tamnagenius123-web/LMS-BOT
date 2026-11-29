import { z } from "zod";
import type { SessionService } from "./sessions.js";

// These values are identifiers for server-owned records, never commands.
export const browserRefSchema = z.string().min(1).max(256).regex(/^[\p{L}\p{N}_.:/%-]+$/u);
const ref = browserRefSchema;
const schoolService = z.enum({ lms: "lms", canvas: "canvas", usaint: "usaint" } as const satisfies
  Record<SessionService, SessionService>);
export const MAX_BROWSER_ACTIONS = 24;
export const MAX_BROWSER_DECISIONS = 12;
const instant = z.iso.datetime({ offset: true });
const controlEpoch = z.number().int().nonnegative();

// The gateway supplies this scope from an admitted task. A valid JSON
// representation alone establishes neither app identity nor a control lease.
export const browserScopeSchema = z.strictObject({
  tenantId: ref, userId: ref, taskId: ref, service: schoolService,
});
export const browserProfileRefSchema = z.strictObject({
  profileId: ref, service: schoolService, authRevision: ref.nullable(), credentialFingerprint: ref,
});
export type BrowserProfileRef = z.infer<typeof browserProfileRefSchema>;

export const browserTaskSchema = browserScopeSchema.extend({
  parentRunId: ref, courseKey: ref.nullable(), goal: z.enum(["probe-session", "read-source", "discover-media"]),
  sourcePlanRef: ref, expectedResultSchema: ref, profile: browserProfileRefSchema, overlayVersion: ref,
  maxActions: z.number().int().positive().max(MAX_BROWSER_ACTIONS),
  maxDecisionCalls: z.number().int().nonnegative().max(MAX_BROWSER_DECISIONS), deadline: instant,
}).refine(task => task.profile.service === task.service);
export type BrowserTask = z.infer<typeof browserTaskSchema>;

const browserPhase = z.enum(["queued", "observing", "deciding", "acting", "verifying", "awaiting_auth",
  "handoff_pending", "human_control", "recovering", "waiting_budget", "source_required", "completed",
  "failed", "cancelled"]);
export type BrowserPhase = z.infer<typeof browserPhase>;

const observationScope = browserScopeSchema.extend({
  observationId: ref, browserInstanceId: ref, controlEpoch, pageId: ref, frameId: ref, documentId: ref,
});
const refs = z.array(ref).max(512).refine(items => new Set(items).size === items.length);

// Only the origin is serialized. Paths, userinfo, query and fragment can
// contain school authentication or student data; target routes live in recipes.
const originOnly = z.string().max(512).refine(value => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && value === url.origin;
  } catch { return false; }
});
export const browserObservationSchema = observationScope.extend({
  observedAt: instant, sanitizedUrl: originOnly, semanticText: z.string().max(24_000)
    .refine(value => new TextEncoder().encode(value).length <= 24_000),
  omittedContent: z.boolean(), refs, screenshotRef: ref.nullable(),
});
export type BrowserObservation = z.infer<typeof browserObservationSchema>;

const browserOperation = z.enum(["open-observed-link", "activate-read-control", "read-body",
  "scroll", "wait", "request-takeover", "stop"]);
export const browserCandidateSchema = observationScope.extend({
  choiceId: ref, description: z.string().trim().min(1).max(500), operation: browserOperation,
  targetRef: ref.nullable(), compiledRecipeId: ref, postconditionId: ref,
}).refine(candidate => {
  switch (candidate.operation) {
    case "activate-read-control":
    case "open-observed-link": return candidate.targetRef !== null;
    case "wait":
    case "request-takeover":
    case "stop": return candidate.targetRef === null;
    default: return true;
  }
});
export type BrowserCandidate = z.infer<typeof browserCandidateSchema>;

const selectionSchema = z.strictObject({ choiceId: ref });
const optionsSchema = z.array(browserCandidateSchema).min(1).max(12);

// Only selection is model-controlled. The controller reads current from
// the live driver and loads offered from its own stored candidate set.
// A downstream action still requires a valid lease and audited admission.
export function resolveBrowserChoice(task: BrowserTask, current: BrowserObservation,
  offered: readonly unknown[], selection: unknown): BrowserCandidate {
  const observation = browserObservationSchema.parse(current);
  const choice = selectionSchema.parse(selection);
  const candidates = optionsSchema.parse(offered);
  const taskScopeFields = browserScopeSchema.keyof().options;
  if (taskScopeFields.some(key => task[key] !== observation[key]))
    throw new Error("browser observation does not match the admitted task");
  const observedFields = observationScope.keyof().options;
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (observedFields.some(key => candidate[key] !== observation[key]))
      throw new Error("browser candidate belongs to a different observation");
    if (candidate.targetRef !== null && !observation.refs.includes(candidate.targetRef))
      throw new Error("target is absent from the current observation");
    if (seen.has(candidate.choiceId)) throw new Error("ambiguous browser choice");
    seen.add(candidate.choiceId);
  }
  const selected = candidates.find(c => c.choiceId === choice.choiceId);
  if (!selected) throw new Error("unknown browser choice");
  return selected;
}

export const browserStepReceiptSchema = browserScopeSchema.extend({
  stepId: ref, observationId: ref, choiceId: ref, auditId: ref,
  outcome: z.enum(["verified", "not_satisfied", "unknown", "refused"]),
  postObservationId: ref.nullable(), evidenceRefs: refs, modelReceiptRef: ref.nullable(),
}).refine(receipt => receipt.outcome !== "verified" || (receipt.postObservationId !== null
  && receipt.postObservationId !== receipt.observationId && receipt.evidenceRefs.length > 0));
export type BrowserStepReceipt = z.infer<typeof browserStepReceiptSchema>;

export const takeoverLeaseSchema = browserScopeSchema.extend({
  browserInstanceId: ref, controlEpoch, requestId: ref, leaseId: ref, expiresAt: instant,
});
export type TakeoverLease = z.infer<typeof takeoverLeaseSchema>;

const browserResultSchema = z.discriminatedUnion("phase", [
  z.strictObject({ taskId: ref, phase: z.literal("completed"),
    result: z.strictObject({ tenantId: ref, artifactId: ref, revisionId: ref }),
    receipt: browserStepReceiptSchema.safeExtend({ outcome: z.literal("verified"), postObservationId: ref }),
  }),
  z.strictObject({ taskId: ref, phase: browserPhase.exclude(["completed"]), reason: z.string().min(1).max(500) }),
]);
export type BrowserResult = z.infer<typeof browserResultSchema>;

// A transport response cannot complete another student's task. The parent
// still reads the referenced evidence to establish its own source coverage.
export function parseBrowserResult(task: BrowserTask, value: unknown): BrowserResult {
  const result = browserResultSchema.parse(value);
  if (result.taskId !== task.taskId) throw new Error("result belongs to another browser task");
  if (result.phase === "completed" && (result.result.tenantId !== task.tenantId
    || browserScopeSchema.keyof().options.some(key => task[key] !== result.receipt[key])))
    throw new Error("result or receipt belongs to another browser task scope");
  return result;
}

export interface BrowserPort {
  run(task: BrowserTask): Promise<BrowserResult>;
}
