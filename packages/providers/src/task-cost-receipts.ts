import type { TaskCostObservation } from "../../contracts/src/task-cost.js";
import type { PaidReceipt } from "../../vault/src/paid-counter.js";

// MR05 receipt feed: one BK04 paid-counter receipt plus what the dispatcher
// recorded about the call becomes one cost observation. The settled figure is
// the receipt's accountedUSD and native units exactly as BK04 settled them;
// for BAZE that is BK11's settlement of the gateway's deducted credits, which
// this unit consumes and never recomputes (C20 owns the conversion). A
// reserved or unknown receipt has no authoritative settlement yet, so it is
// not cost evidence; its bound stays held by BK04 meanwhile.

export type CostDispatchRecord = Omit<TaskCostObservation, "settledUSD" | "native" | "settledDay">;

export type CostObservationResult =
  | { status: "observed"; observation: TaskCostObservation }
  | { status: "not-settled"; reservationId: string; reason: string };

export function costObservationFromReceipt(receipt: PaidReceipt, dispatch: CostDispatchRecord): CostObservationResult {
  const refuse = (reason: string): CostObservationResult => ({ status: "not-settled", reservationId: receipt.reservationId, reason });
  if (dispatch.reservationId !== receipt.reservationId) return refuse("the dispatch record names another reservation");
  if (receipt.route !== "generation") return refuse(`receipt route ${String(receipt.route)} is not generation`);
  if (receipt.status !== "settled" && receipt.status !== "overrun") return refuse(`receipt is ${receipt.status}, not settled`);
  if (receipt.accountedUSD === null) return refuse("settled receipt carries no accounted amount");
  const native = receipt.nativeAmount !== null && receipt.nativeUnit !== null ? { amount: receipt.nativeAmount, unit: receipt.nativeUnit } : null;
  return { status: "observed", observation: { ...dispatch, settledUSD: receipt.accountedUSD, native, settledDay: receipt.day } };
}
