// OR05 wiring: which code satisfies each harness contract today, and which does
// not yet. "satisfied" entries are proved by the `satisfies` assertions in
// components.ts and the contract tests; "not-yet" names the gap and the unit
// that owns it. No Worker file satisfies a port yet, so none is asserted.
import type { WorkerId } from "../../../contracts/src/model-routing.js";
import type { HarnessComponent } from "./components.js";

export type Satisfaction =
  | { status: "satisfied"; by: string }
  | { status: "not-yet"; gap: string };
export type HarnessOwner = WorkerId | "core";

const notYet = (gap: string): Satisfaction => ({ status: "not-yet", gap });
const NO_PORT = notYet("no Worker operation consumes this port yet; OR08 integrates it");

export const HARNESS_SATISFACTION: Readonly<Record<HarnessOwner, Readonly<Record<HarnessComponent, Satisfaction>>>> = {
  core: {
    "task-graph": notYet("TaskGraphPort has no runtime; OR08 binds it to UserRuntimeDO"),
    "effort-policy": { status: "satisfied", by: "packages/core/src/harness/components.ts#nativeEffortPolicy" },
    "model-assignment": { status: "satisfied", by: "packages/core/src/harness/components.ts#nativeModelAssignment" },
    "executor-assignment": { status: "satisfied", by: "packages/core/src/harness/components.ts#nativeExecutorAssignment" },
    "budget-admission": notYet("read-only precheckBudget only; reservations stay in BK04 SqlitePaidCounter without the port"),
    verification: { status: "satisfied", by: "packages/core/src/harness/components.ts#nativeArtifactVerification" },
  },
  gateway: {
    "task-graph": NO_PORT, "effort-policy": NO_PORT, "model-assignment": NO_PORT, "executor-assignment": NO_PORT,
    "budget-admission": notYet("durable/* reserve through SqlitePaidCounter directly, not BudgetAdmissionPort"),
    verification: NO_PORT,
  },
  collector: { "task-graph": NO_PORT, "effort-policy": NO_PORT, "model-assignment": NO_PORT, "executor-assignment": NO_PORT, "budget-admission": NO_PORT, verification: NO_PORT },
  media: { "task-graph": NO_PORT, "effort-policy": NO_PORT, "model-assignment": NO_PORT, "executor-assignment": NO_PORT, "budget-admission": NO_PORT, verification: NO_PORT },
  digest: { "task-graph": NO_PORT, "effort-policy": NO_PORT, "model-assignment": NO_PORT, "executor-assignment": NO_PORT, "budget-admission": NO_PORT, verification: NO_PORT },
  study: { "task-graph": NO_PORT, "effort-policy": NO_PORT, "model-assignment": NO_PORT, "executor-assignment": NO_PORT, "budget-admission": NO_PORT, verification: NO_PORT },
};
