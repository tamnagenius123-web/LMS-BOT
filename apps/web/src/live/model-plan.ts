// The student's model and reasoning level per task tier on their own SSU gateway key:
//   GET  /api/student/model-plan          → StudentModelPlanView (the plan, the models the key may use, the tasks per tier)
//   POST /api/student/model-plan {plan}   → the saved view, or 400 when the key cannot use the plan
// The view mirrors packages/contracts/src/student-model-plan.ts.
import { z } from "zod";
import type { StudentModelPlan, StudentModelPlanView } from "../../../../packages/contracts/src/student-model-plan.js";

const effort = z.enum(["low", "medium", "high"]);
const choice = z.object({ modelId: z.string().min(1).max(80), reasoning: effort.nullable() }).strict();
const plan = z.object({ low: choice, medium: choice, high: choice }).strict();
const task = z.enum(["daily-chat", "route-choice", "notice-extract", "study-outline", "study-unit", "study-final",
  "paper-translate", "figure-explain", "summary-notes", "exam-prep", "form-draft", "notebook-answer"]);
const view = z.object({
  plan, source: z.enum(["default", "student"]), availability: z.enum(["key", "catalog"]),
  options: z.array(z.object({ modelId: z.string().min(1).max(80), inputUsdPerMillion: z.number().nonnegative(),
    outputUsdPerMillion: z.number().nonnegative(), intelligenceIndex: z.number().nullable(), reasoning: z.boolean() }).strict()).max(200),
  tasks: z.object({ low: z.array(task), medium: z.array(task), high: z.array(task) }).strict(),
}).strict() satisfies z.ZodType<StudentModelPlanView>;

export type PlanRead = { kind: "view"; view: StudentModelPlanView } | { kind: "refused" } | { kind: "signed_out" } | { kind: "no_answer" };

async function call(init: RequestInit, fetcher: typeof fetch): Promise<PlanRead> {
  try {
    const response = await fetcher("/api/student/model-plan", { credentials: "same-origin", cache: "no-store", redirect: "error",
      signal: AbortSignal.timeout(20_000), ...init, headers: { accept: "application/json", ...(init.body ? { "content-type": "application/json" } : {}) } });
    if (response.status === 401) return { kind: "signed_out" };
    if (response.status === 400) return { kind: "refused" };
    if (!response.ok) return { kind: "no_answer" };
    const parsed = view.safeParse(await response.json());
    return parsed.success ? { kind: "view", view: parsed.data } : { kind: "no_answer" };
  } catch { return { kind: "no_answer" }; }
}

export const readModelPlan = (fetcher: typeof fetch = fetch) => call({ method: "GET" }, fetcher);
export const saveModelPlan = (next: StudentModelPlan, fetcher: typeof fetch = fetch) =>
  call({ method: "POST", body: JSON.stringify({ plan: next }) }, fetcher);
