import type { SqlPort } from "./sql.js";

// TF01.2 (TF01.A1 counter joins): inside the student's own ledger (the secret DO), each paid receipt a model
// request opened is linked to that request id. The link is append-only and never rewritten. The run recorder
// (another store) holds only request ids, so a run joins its counter record without the reservation id, the
// connection or any amount other than these derived states ever leaving the ledger.

/** A request's ledger state: "held" while any of its receipts is reserved or unknown (usd = their full bounds),
 * "settled" once every receipt is settled or overrun (usd = the accounted total; an unsent attempt settles at 0). */
export interface PaidRequestState { requestId: string; state: "held" | "settled"; usd: number }

const table = (sql: SqlPort, name: string) =>
  sql.rows("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?", name).length > 0;

/** The newest receipt row for this owner; receipts after it belong to the call about to run. */
export function paidReceiptRow(sql: SqlPort, owner: string): number {
  if (!table(sql, "paid_receipts")) return 0;
  return Number(sql.rows("SELECT MAX(rowid) AS n FROM paid_receipts WHERE tenant=?", owner)[0]?.n ?? 0);
}

/** Link every receipt opened after `since` to `requestId`. The counter admits one open reservation per owner,
 * so receipts created during the call are that call's. A receipt already linked keeps its first request. */
export function linkPaidRequests(sql: SqlPort, owner: string, requestId: string, since: number): void {
  if (!requestId.trim() || !table(sql, "paid_receipts")) return;
  sql.run(`CREATE TABLE IF NOT EXISTS paid_request_links (tenant TEXT NOT NULL, reservation TEXT NOT NULL,
    request_id TEXT NOT NULL, PRIMARY KEY (tenant, reservation))`);
  sql.run(`INSERT OR IGNORE INTO paid_request_links(tenant, reservation, request_id)
    SELECT tenant, reservation, ? FROM paid_receipts WHERE tenant=? AND rowid>? ORDER BY rowid`, requestId, owner, since);
}

// Receipts carry sub-micro amounts (e.g. 0.0057041); keep them, only removing float noise from the sum.
const exact = (usd: number) => Math.round(usd * 1e9) / 1e9;

/** TF01.3: record that `requestId` was made by the action request `runKey` (append-only). A collection run reuses its
 * model request ids across attempts, since they are the paid counter's replay key, so the run is joined through this
 * link and never by re-keying a request id. */
export function linkPaidRun(sql: SqlPort, owner: string, runKey: string, requestId: string): void {
  if (!runKey.trim() || !requestId.trim()) return;
  sql.run(`CREATE TABLE IF NOT EXISTS paid_run_links (tenant TEXT NOT NULL, run_key TEXT NOT NULL, request_id TEXT NOT NULL,
    PRIMARY KEY (tenant, run_key, request_id))`);
  sql.run("INSERT OR IGNORE INTO paid_run_links(tenant, run_key, request_id) VALUES(?,?,?)", owner, runKey, requestId);
}

// "<runKey>/*@<YYYY-MM-DD>" names every receipt of a request that run made, opened on that billing day.
const DAY_GROUP = /^(.+)\/\*@(\d{4}-\d{2}-\d{2})$/;

export function paidRequestStates(sql: SqlPort, owner: string, requestIds: readonly string[]): PaidRequestState[] {
  if (!requestIds.length || !table(sql, "paid_request_links")) return [];
  const states: PaidRequestState[] = [];
  for (const requestId of new Set(requestIds)) {
    const group = DAY_GROUP.exec(requestId);
    const receipts = group ? (table(sql, "paid_run_links") ? sql.rows(`SELECT r.status, r.bound_usd, r.accounted_usd
      FROM paid_run_links g JOIN paid_request_links l ON l.tenant=g.tenant AND l.request_id=g.request_id
      JOIN paid_receipts r ON r.tenant=l.tenant AND r.reservation=l.reservation
      WHERE g.tenant=? AND g.run_key=? AND r.day=?`, owner, group[1]!, group[2]!) : [])
      : sql.rows(`SELECT r.status, r.bound_usd, r.accounted_usd FROM paid_request_links l
      JOIN paid_receipts r ON r.tenant=l.tenant AND r.reservation=l.reservation WHERE l.tenant=? AND l.request_id=?`, owner, requestId);
    if (!receipts.length) continue;
    const open = receipts.filter(r => r.status === "reserved" || r.status === "unknown");
    const sum = (rows: typeof receipts, column: string) => exact(rows.reduce((n, r) => n + Number(r[column] ?? 0), 0));
    states.push(open.length ? { requestId, state: "held", usd: sum(open, "bound_usd") }
      : { requestId, state: "settled", usd: sum(receipts, "accounted_usd") });
  }
  return states;
}
