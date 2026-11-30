import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Metered, PaidMeter } from "../../../packages/contracts/src/model.js";
import type { BudgetState } from "../../orchestration/kernel/budget.js";
import { headroom, initBudget, markUnknown, reserve, scopeKey, setCap, settle } from "../../orchestration/kernel/budget.js";

// Orchestration-layer spend ledger: the owner's US$3 total cap (no reset,
// decided 2026-11-30) over every paid call the tracker makes (today only
// the residual Decider). One write-ahead record file per call under
// tools/orchestration/state/spend/ — append-only, so concurrent lanes add
// files instead of editing a shared one, and the merged history is the
// ledger. Admission replays every record through the orchestration
// kernel's reservation reducer (budget.ts, P14): settled + reserved +
// unknown exposure + this call's maximum must stay within the cap. A call
// whose outcome is unknown keeps its full reserved maximum — no refund.
// The reservation uses the model's paid price even on a free route, so
// the cap holds if that route starts charging.

export const NANO_PER_USD = 1_000_000_000;
export const LEDGER_OWNER = "owner";
const PROJECT_SCOPE = scopeKey("project", "lms-bot-orchestration");
const PERIOD = "total"; // no reset: a single period that never rolls over

export interface SpendPolicy {
  readonly capUsd: number;
  /** Reservation price per million input tokens (the pinned model's paid price). */
  readonly reserveUsdPerMillionInput: number;
  /** Hard bound on one call's serialized input, bytes (also its token upper bound). */
  readonly maxInputBytes: number;
}

export interface SpendRecord {
  readonly receiptId: string;
  readonly at: string;
  readonly route: string;
  readonly packetHash: string;
  readonly maxChargeNano: string;
  readonly status: "reserved" | "settled" | "unknown";
  readonly actualNano: string | null;
  readonly resolvedModel: string | null;
}

export function usdToNano(usd: number): bigint {
  if (!Number.isFinite(usd) || usd < 0) throw new RangeError(`invalid USD amount ${usd}`);
  return BigInt(Math.ceil(usd * NANO_PER_USD - 1e-6));
}

/** Upper bound of one call's charge: input bytes bound tokens from above. */
export function maxChargeNano(inputBytes: number, policy: SpendPolicy): bigint {
  const bytes = Math.max(inputBytes, 1);
  return BigInt(Math.ceil((bytes * policy.reserveUsdPerMillionInput * NANO_PER_USD) / 1_000_000));
}

/** Replay the records into the kernel ledger; any refusal is a corrupt ledger. */
export function replay(records: readonly SpendRecord[], policy: SpendPolicy): BudgetState {
  let s = initBudget({ owners: [LEDGER_OWNER], certifiers: [], period: PERIOD });
  for (const scope of [PROJECT_SCOPE, scopeKey("period", PERIOD)]) {
    const r = setCap(s, { scope, cap: usdToNano(policy.capUsd), authorizedBy: LEDGER_OWNER });
    if (!r.ok) throw new Error(`spend ledger: ${r.code}`);
    s = r.value;
  }
  const ordered = [...records].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.receiptId < b.receiptId ? -1 : 1));
  for (const rec of ordered) {
    const held = reserve(s, { reservationId: rec.receiptId, opId: rec.receiptId, scopes: [PROJECT_SCOPE], maxCharge: BigInt(rec.maxChargeNano) });
    // A recorded call was already admitted; replay keeps its exposure even
    // if a later cap change would refuse it now.
    if (!held.ok) throw new Error(`spend ledger: record ${rec.receiptId} cannot be replayed (${held.code})`);
    s = held.value.state;
    if (rec.status === "settled" && rec.actualNano !== null) {
      const st = settle(s, { reservationId: rec.receiptId, receiptId: rec.receiptId, actual: BigInt(rec.actualNano), nowMs: Date.parse(rec.at) });
      if (!st.ok) throw new Error(`spend ledger: ${rec.receiptId} ${st.code}`);
      s = st.value.state;
    } else {
      const u = markUnknown(s, rec.receiptId, "process_death");
      if (!u.ok) throw new Error(`spend ledger: ${rec.receiptId} ${u.code}`);
      s = u.value;
    }
  }
  return s;
}

export async function loadSpendRecords(dir: string): Promise<SpendRecord[]> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const out: SpendRecord[] = [];
  for (const name of names.filter((n) => n.endsWith(".json")).sort()) {
    out.push(JSON.parse(await readFile(join(dir, name), "utf8")) as SpendRecord);
  }
  return out;
}

export function remainingNano(state: BudgetState): bigint {
  const left = headroom(state, PROJECT_SCOPE);
  return left === null ? 0n : left;
}

async function writeRecord(dir: string, rec: SpendRecord): Promise<void> {
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${rec.receiptId}.json`);
  await writeFile(path + ".tmp", JSON.stringify(rec, null, 2) + "\n", "utf8");
  await rename(path + ".tmp", path);
}

export class SpendBudgetExceeded extends Error {}

/** PaidMeter over the spend ledger. The record is written (reserved at its
 * maximum) before the call is awaited, settled from the provider's own
 * usage afterwards, and left as unknown exposure if the call fails. */
export class SpendLedgerMeter implements PaidMeter {
  constructor(
    private readonly dir: string,
    private readonly policy: SpendPolicy,
    private readonly call: {
      readonly receiptId: string; readonly route: string; readonly packetHash: string; readonly inputBytes: number;
      readonly now: () => Date; readonly resolvedModel?: () => string | null;
    },
  ) {}

  async run<T>(boundUSD: number, call: () => Promise<Metered<T>>): Promise<T> {
    if (this.call.inputBytes > this.policy.maxInputBytes) throw new SpendBudgetExceeded(`input ${this.call.inputBytes} bytes exceeds ${this.policy.maxInputBytes}`);
    const max = maxChargeNano(this.call.inputBytes, this.policy);
    if (max > usdToNano(boundUSD)) throw new SpendBudgetExceeded("call maximum exceeds the caller's bound");
    const state = replay(await loadSpendRecords(this.dir), this.policy);
    const admitted = reserve(state, { reservationId: this.call.receiptId, opId: this.call.receiptId, scopes: [PROJECT_SCOPE], maxCharge: max });
    if (!admitted.ok) throw new SpendBudgetExceeded(`spend cap: ${admitted.code}`);
    const base = { receiptId: this.call.receiptId, route: this.call.route, packetHash: this.call.packetHash, maxChargeNano: max.toString(), resolvedModel: null };
    await writeRecord(this.dir, { ...base, at: this.call.now().toISOString(), status: "reserved", actualNano: null });
    let metered: Metered<T>;
    try {
      metered = await call();
    } catch (err) {
      await writeRecord(this.dir, { ...base, at: this.call.now().toISOString(), status: "unknown", actualNano: null });
      throw err;
    }
    await writeRecord(this.dir, {
      ...base, at: this.call.now().toISOString(), status: "settled", actualNano: usdToNano(metered.accountedUSD).toString(),
      resolvedModel: this.call.resolvedModel?.() ?? null,
    });
    return metered.value;
  }
}
