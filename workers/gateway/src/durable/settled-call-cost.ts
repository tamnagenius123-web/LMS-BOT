import type { ModelResult, ProviderId } from "../../../../packages/contracts/src/model.js";
import type { RoutingRoute } from "../../../../packages/contracts/src/model-routing.js";
import type { RegisteredTaskType } from "../../../../packages/contracts/src/task-type-manifest.js";
import { costObservationFromReceipt } from "../../../../packages/providers/src/task-cost-receipts.js";
import { SqlitePaidCounter } from "../../../../packages/vault/src/paid-counter.js";
import type { SqlPort } from "../../../../packages/vault/src/sql.js";

// MR05 inside the secret DO: the BK04 receipt a paid call settled is matched by its insertion order
// (the counter admits one open reservation per owner, so a receipt created during the call is that
// call's) and turned into an observation with costObservationFromReceipt. Only the derived figures
// are attached to the result; the receipt, its connection and its reservation id stay here.

const ROUTE_OF: Partial<Record<ProviderId, RoutingRoute>> = {
  "ssu-baze": "ssu-baze", openai: "openai-api-key", anthropic: "anthropic-api-key", openrouter: "openrouter",
};

export function lastReceiptRow(sql: SqlPort, owner: string): number {
  if (!sql.rows("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='paid_receipts'").length) return 0;
  return Number(sql.rows("SELECT MAX(rowid) AS n FROM paid_receipts WHERE tenant=?", owner)[0]?.n ?? 0);
}

/** True once a paid reservation opened after `before` may have reached the provider: any receipt
 * except an attempt the counter proved unsent (released before its transport was invoked). */
export function paidAttemptSince(sql: SqlPort, owner: string, before: number): boolean {
  const tables = new Set(sql.rows("SELECT name FROM sqlite_schema WHERE type='table'").map(row => String(row.name)));
  if (!tables.has("paid_receipts")) return false;
  if (!tables.has("paid_attempts")) return sql.rows("SELECT 1 FROM paid_receipts WHERE tenant=? AND rowid>? LIMIT 1", owner, before).length > 0;
  return sql.rows(`SELECT 1 FROM paid_receipts r WHERE r.tenant=? AND r.rowid>? AND NOT EXISTS
    (SELECT 1 FROM paid_attempts a WHERE a.tenant=r.tenant AND a.reservation=r.reservation AND a.unsent=1) LIMIT 1`, owner, before).length > 0;
}

export function withSettledCost(sql: SqlPort, owner: string, before: number, result: ModelResult,
  taskType: RegisteredTaskType, priceRevision: string, requestId: string): ModelResult {
  const { settled: _, ...plain } = result;
  const route = ROUTE_OF[result.provider];
  const rows = route ? sql.rows("SELECT reservation FROM paid_receipts WHERE tenant=? AND rowid>? ORDER BY rowid", owner, before) : [];
  if (!route || rows.length !== 1) return plain;
  const receipt = new SqlitePaidCounter(sql, owner, () => "").receipts().find(r => r.reservationId === String(rows[0]!.reservation));
  if (!receipt) return plain;
  const observed = costObservationFromReceipt(receipt, {
    taskType, subShape: null, reservationId: receipt.reservationId, completionId: requestId, attempt: 1,
    modelId: result.model, route, effort: result.effort,
    tokens: { input: result.receipt.inputTokens, output: result.receipt.outputTokens, cacheRead: 0, cacheWrite: 0 },
    outcome: "accepted", priceRevision,
  });
  if (observed.status !== "observed") return plain;
  const o = observed.observation;
  return { ...plain, settled: { route: o.route, settledUSD: o.settledUSD, native: o.native, inputTokens: o.tokens.input, outputTokens: o.tokens.output } };
}
