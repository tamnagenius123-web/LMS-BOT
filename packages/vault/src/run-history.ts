import { z } from "zod";
import { FAILURE_CAUSES, type TaskRollup, type TaskRunView } from "./task-telemetry.js";

// TF01.1: the signed-in student's own run history. Attempts are grouped by logical run; a retry
// that succeeded keeps the failed attempt and its cost. Today's total reconciles to settled plus
// still-held, or says it is unreconciled (RunAccountingGate) — it is never tidied to look whole.
export const RUN_HISTORY_DAYS = 7;
export const RUN_HISTORY_LIMIT = 100;

const usd = z.number().nonnegative();
const day = z.iso.date();
const attemptSchema = z.strictObject({
  taskType: z.string().min(1).max(64), day,
  outcome: z.enum(["success", "failure"]), failureCause: z.enum(FAILURE_CAUSES).nullable(), reason: z.string().max(64).nullable(),
  route: z.string().max(64).nullable(), model: z.string().max(128).nullable(),
  settledUSD: usd.nullable(), heldUSD: usd, durationMs: z.number().int().nonnegative(),
});
const runSchema = z.strictObject({
  taskType: z.string().min(1).max(64), trigger: z.enum(["student", "collection"]),
  outcome: z.enum(["success", "failure"]), attempts: z.array(attemptSchema).min(1),
});
const ISSUES = ["settled_mismatch", "unknown_cost_not_held"] as const;
const todaySchema = z.strictObject({
  day, settledUSD: usd, heldUSD: usd, unknownCostAttempts: z.number().int().nonnegative(), totalUSD: usd.nullable(),
  reconciliation: z.enum(["reconciled", "unreconciled"]), issues: z.array(z.enum(ISSUES)),
}).refine(t => (t.reconciliation === "reconciled") === (t.issues.length === 0)
  && (t.totalUSD === null) === (t.reconciliation === "unreconciled"));
const historySchema = z.strictObject({ day, runs: z.array(runSchema).max(RUN_HISTORY_LIMIT), today: todaySchema });

export type RunHistory = z.infer<typeof historySchema>;
export type RunHistoryRun = RunHistory["runs"][number];
export type RunHistoryToday = RunHistory["today"];
/** The student's own paid ledger for the day, as the usage authority reports it. */
export interface DayCounter { metered: boolean; spentUSD: number; heldUSD: number }

export function parseRunHistory(value: unknown): RunHistory | null {
  const result = historySchema.safeParse(value);
  return result.success ? result.data : null;
}

// Retries of one logical run share a recorded logical-run key (TF01.2), or else the attempt prefix before "#"
// (e.g. "<run>#unknown/<day>"). The key itself is a correlator and never leaves the server.
const logicalRun = (attempt: TaskRunView): string => attempt.logicalRun !== null ? "run:" + attempt.logicalRun
  : "attempt:" + attempt.attemptId.split("#", 1)[0]!;
const micro = (usd: number): number => Math.round(usd * 1e6);
const money = (usd: number): number => micro(usd) / 1e6;

// TF01.3: runs a committed collection round starts on its own (study pages, lecture media); every other run is a
// request the student made.
const COLLECTION_TASKS = new Set(["study-page", "lecture-media"]);

/** Attempts arrive oldest first; logical runs leave newest first, their attempts oldest first. */
function group(attempts: readonly TaskRunView[]): RunHistoryRun[] {
  const runs = new Map<string, { last: number; attempts: TaskRunView[] }>();
  attempts.forEach((attempt, index) => {
    const key = logicalRun(attempt), run = runs.get(key);
    if (run) { run.attempts.push(attempt); run.last = index; } else runs.set(key, { last: index, attempts: [attempt] });
  });
  return [...runs.values()].sort((a, b) => b.last - a.last).map(run => ({
    taskType: run.attempts[0]!.taskType,
    trigger: COLLECTION_TASKS.has(run.attempts[0]!.taskType) ? "collection" as const : "student" as const,
    outcome: run.attempts.some(a => a.outcome === "success") ? "success" as const : "failure" as const,
    // Whitelist: the attempt identifier is a correlator, so it never leaves the server.
    attempts: run.attempts.map(a => ({ taskType: a.taskType, day: a.day, outcome: a.outcome, failureCause: a.failureCause,
      reason: a.reason, route: a.route, model: a.model, settledUSD: a.settledUSD, heldUSD: a.heldUSD, durationMs: a.durationMs })),
  }));
}

function reconcile(rollup: TaskRollup, counter: DayCounter): RunHistoryToday {
  const settledUSD = money(rollup.settledUSD), heldUSD = counter.metered ? money(counter.heldUSD) : 0;
  const issues: (typeof ISSUES)[number][] = [];
  if (counter.metered && micro(settledUSD) !== micro(counter.spentUSD)) issues.push("settled_mismatch");
  // An unknown cost needs a reserve behind it: its own linked hold, or (for an unlinked attempt) the ledger's.
  if (rollup.unheldUnknown > 0 && heldUSD === 0) issues.push("unknown_cost_not_held");
  return { day: rollup.day, settledUSD, heldUSD, unknownCostAttempts: rollup.unknownCost,
    totalUSD: issues.length ? null : money(settledUSD + heldUSD),
    reconciliation: issues.length ? "unreconciled" : "reconciled", issues };
}

export function buildRunHistory(today: string, attempts: readonly TaskRunView[], rollup: TaskRollup, counter: DayCounter): RunHistory {
  if (rollup.day !== today) throw new Error("rollup is for another day");
  return { day: today, runs: group(attempts), today: reconcile(rollup, counter) };
}
