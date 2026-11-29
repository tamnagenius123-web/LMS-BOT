// Retry and reconciliation (OR03). A transport failure may be tried
// again. An uncertain external effect is reconciled before another try.
// The idempotency key is the identity of one piece of work.

export type RetryKind = "transport" | "external-effect";
export type EffectStatus = "succeeded" | "failed" | "uncertain";

export interface EffectAttempt {
  idempotencyKey: string;
  digest: string;
  kind: RetryKind;
  status: EffectStatus;
}

export function reconcileEffect(attempt: EffectAttempt, observed: "succeeded" | "failed"): EffectAttempt {
  if (attempt.kind !== "external-effect" || attempt.status !== "uncertain") {
    throw new Error("only an uncertain external effect is reconciled");
  }
  return { ...attempt, status: observed };
}

export function admitRetry(
  log: readonly EffectAttempt[],
  next: { idempotencyKey: string; digest: string; kind: RetryKind },
): "run" | "replay" {
  const prior = log.find(row => row.idempotencyKey === next.idempotencyKey);
  if (!prior) return "run";
  if (prior.digest !== next.digest || prior.kind !== next.kind) {
    throw new Error("idempotency key was used for different work");
  }
  if (prior.kind === "external-effect" && prior.status === "uncertain") {
    throw new Error("reconcile the external effect before retry");
  }
  return prior.status === "succeeded" ? "replay" : "run";
}
