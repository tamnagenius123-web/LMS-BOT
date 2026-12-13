import { DailyCapReached, ModelFault, OwnKeyLimited, PaidCallActive, PaidOutcomeUnknown, type OwnKeyLimit, type ModelRequest, type ModelResult, type TaskKind } from "./model.js";
import type { MeteredSpeechResult, SpeechChunk, SpeechProfile } from "./speech.js";
import { studentCollectionAuthoritySchema, type StudentCollectionAuthority } from "./student-collection.js";

export const domainTasks = {
  "notice-digest.classify": ["notice-extract"],
  "study-page-builder.build": ["study-outline", "study-unit", "study-final"],
  "media-transcribe.transcribe": [],
} as const satisfies Record<string, readonly TaskKind[]>;
export type DomainPaidAction = keyof typeof domainTasks;
export type DomainModelAction = Exclude<DomainPaidAction, "media-transcribe.transcribe">;

export type DomainReply<T> = { ok: true; value: T }
  | { ok: false; code: ModelFault["code"] | OwnKeyLimit | "paid_call_active" | "outcome_unknown" | "daily_cap_reached" };
export interface DomainModelBinding {
  /** `runKey` (TF01.3): the action request that made this call, so the ledger can join a run's receipts without
   *  touching the model request id (the paid counter's replay key). */
  generate(authority: StudentCollectionAuthority, action: DomainModelAction, request: ModelRequest, runKey?: string): Promise<DomainReply<ModelResult>>;
}
export interface DomainSpeechBinding {
  transcribe(authority: StudentCollectionAuthority, chunk: SpeechChunk, profile: SpeechProfile, attempt: number): Promise<DomainReply<MeteredSpeechResult>>;
}
export interface PaidEnvelope {
  actionId: string; tenantId: string; userId: string; authority?: unknown; requestId?: string;
}

export function paidOwner(envelope?: PaidEnvelope) {
  const parsed = studentCollectionAuthoritySchema.safeParse(envelope?.authority);
  return envelope && parsed.success && parsed.data.tenantId === envelope.tenantId
    && parsed.data.userId === envelope.userId ? parsed.data : null;
}
export function unwrapDomainReply<T>(reply: DomainReply<T>): T {
  if (reply.ok) return reply.value;
  if (reply.code === "paid_call_active") throw new PaidCallActive();
  if (reply.code === "outcome_unknown") throw new PaidOutcomeUnknown();
  if (reply.code === "daily_cap_reached") throw new DailyCapReached();
  if (reply.code === "credits_exhausted" || reply.code === "rate_limited") throw new OwnKeyLimited(reply.code);
  throw new ModelFault(reply.code, "domain paid service " + reply.code);
}
