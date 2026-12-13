import { ModelFault, PaidOutcomeUnknown, type ModelPort, type ModelResult } from "../../../packages/contracts/src/model.js";
import type { TaskRunId } from "../../../packages/contracts/src/task-run.js";
import type { FailureCause } from "../../../packages/vault/src/task-telemetry.js";
import { studyCostSummary } from "../../study/src/study-cost.js";
import type { UserRuntimeNamespaceLike } from "./durable/user-runtime-do.js";
import { ownerMethod } from "./durable/runtime-scope.js";

// TF01 run for a generating route (assignment drafts, agent proposals): the calls made in this request
// give the route, model and settled cost (MR05; unknown stays null), filed under the owner in the runtime DO.
// Recording never changes the route's answer, and no prompt, output or error text is stored.
export interface CapturedRun { port: ModelPort; calls: ModelResult[]; attempted: number; dispatched: boolean; started: number;
  requests: string[] } // TF01.2: the request ids of calls that may have reached the provider, each joining one ledger record

// A model fault that stops the call before the provider is reached (budget or concurrency refusal,
// a request outside its bounds) is a refusal, not a failed run.
const BEFORE_DISPATCH = new Set<ModelFault["code"]>(["budget_wait", "invalid_input"]);

export function capturing(model: ModelPort): CapturedRun {
  const run: CapturedRun = { calls: [], attempted: 0, dispatched: false, started: Date.now(), requests: [], port: { async generate(request) {
    run.attempted += 1;
    try {
      const result = await model.generate(request);
      run.calls.push(result); run.dispatched = true; run.requests.push(request.requestId);
      return result;
    } catch (error) {
      if (error instanceof PaidOutcomeUnknown || !(error instanceof ModelFault) || !BEFORE_DISPATCH.has(error.code)) {
        run.dispatched = true; run.requests.push(request.requestId);
      }
      throw error;
    }
  } } };
  return run;
}

// Failure classes counted as TF01 failure runs: the provider failed or its outcome is unknown
// (provider_error / unknown_outcome), the model answered but the answer was unusable (parse_error),
// or authority changed after the model ran (policy_refusal). A refusal before any dispatch is not a run.
export function failureCause(error: unknown, run: CapturedRun): FailureCause | null {
  if (!run.dispatched) return null;
  if (error instanceof PaidOutcomeUnknown) return "unknown_outcome"; // a paid call may have been sent; its outcome is unknown
  if (error instanceof ModelFault) {
    if (error.code === "provider_failed") return "provider_error";
    if (error.code === "invalid_output") return "parse_error";
    if (error.code === "reauth_required" || BEFORE_DISPATCH.has(error.code)) return "policy_refusal";
    return "unknown_outcome";
  }
  // The model returned (every attempted call produced a result) and the route then rejected the outcome.
  return run.calls.length === run.attempted ? "parse_error" : "unknown_outcome";
}

export async function recordGeneration(env: { USER_RUNTIME?: UserRuntimeNamespaceLike }, owner: { tenantId: string; userId: string },
  attemptId: TaskRunId, taskType: string, run: CapturedRun, failure: FailureCause | null = null, logicalRun?: string): Promise<void> {
  if (!run.dispatched) return; // a replay or a refusal that never reached the model is not a run
  // A call that failed after dispatch has no settled receipt here, so its cost is unknown.
  const calls = [...run.calls.map(c => ({ task: "form-draft" as const, effort: c.effort, accountedUSD: 0, ...(c.settled ? { settled: c.settled } : {}) })),
    ...Array.from({ length: run.attempted - run.calls.length }, () => ({ task: "form-draft" as const, effort: "unknown", accountedUSD: 0 }))];
  const cost = studyCostSummary({ model: run.calls.at(-1)?.model ?? "", accountedUSD: 0, calls });
  try {
    if (env.USER_RUNTIME) await ownerMethod(env.USER_RUNTIME, "recordTaskRun")(owner, { attemptId, taskType,
      outcome: failure ? "failure" : "success", failureCause: failure, route: cost.route, model: cost.model, settledUSD: cost.accountedUSD,
      durationMs: Math.max(0, Date.now() - run.started), day: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date()),
      paidRequests: [...new Set(run.requests)], ...logicalRun ? { logicalRun } : {} });
  } catch {}
}
