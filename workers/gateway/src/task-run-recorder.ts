import type { ModelPort, ModelResult } from "../../../packages/contracts/src/model.js";
import type { TaskRunId } from "../../../packages/contracts/src/task-run.js";
import { studyCostSummary } from "../../study/src/study-cost.js";
import type { UserRuntimeNamespaceLike } from "./durable/user-runtime-do.js";

// TF01 run for a generating route (assignment drafts, agent proposals): the calls made in this request
// give the route, model and settled cost (MR05; unknown stays null), filed under the owner in the runtime DO.
// Recording never changes the route's answer.
export function capturing(model: ModelPort): { port: ModelPort; calls: ModelResult[]; started: number } {
  const calls: ModelResult[] = [];
  return { calls, started: Date.now(), port: { async generate(request) { const result = await model.generate(request); calls.push(result); return result; } } };
}

export async function recordGeneration(env: { USER_RUNTIME?: UserRuntimeNamespaceLike }, owner: { tenantId: string; userId: string },
  attemptId: TaskRunId, taskType: string, calls: readonly ModelResult[], started: number): Promise<void> {
  if (calls.length === 0) return; // a replay that made no model call is not a new run
  const cost = studyCostSummary({ model: calls[calls.length - 1]!.model, accountedUSD: 0,
    calls: calls.map(c => ({ task: "form-draft" as const, effort: c.effort, accountedUSD: 0, ...(c.settled ? { settled: c.settled } : {}) })) });
  try {
    await env.USER_RUNTIME?.get(env.USER_RUNTIME.idFromName("gateway")).recordTaskRun?.(owner, { attemptId, taskType,
      outcome: "success", failureCause: null, route: cost.route, model: cost.model, settledUSD: cost.accountedUSD,
      durationMs: Math.max(0, Date.now() - started), day: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date()) });
  } catch {}
}
