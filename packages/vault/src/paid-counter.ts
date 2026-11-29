import { randomUUID } from "node:crypto";
import { ModelFault } from "../../contracts/src/model.js";
import type { Metered, PaidMeter } from "../../contracts/src/model.js";
import type { SqlPort } from "./sql.js";

export interface PaidCounterOptions {
  capUSD?: number;       // the user's daily model plus STT cap (DESIGN §7.4); US$5 unless set
  staleAfterMs?: number; // must exceed the longest paid call; an older reservation is treated as crashed
  now?: () => number;
}
// One row per tenant: the day bucket, the debit, and the single open reservation (id, bound, start).
// Fail-closed within a day: an unknown outcome keeps its full bound and an overrun freezes spending.
// A new day starts from zero. There is no receipt readback: PaidMeter carries no provider request id.
export class SqlitePaidCounter implements PaidMeter {
  private readonly capUSD: number;
  private readonly staleAfterMs: number;
  private readonly now: () => number;
  constructor(private readonly sql: SqlPort, private readonly tenant: string, private readonly day: () => string,
    options: PaidCounterOptions = {}) {
    this.capUSD = options.capUSD ?? 5;
    this.staleAfterMs = options.staleAfterMs ?? 600_000;
    this.now = options.now ?? Date.now;
    if (!Number.isFinite(this.capUSD) || this.capUSD <= 0) throw new ModelFault("budget_wait", "invalid daily cap");
    sql.run(`CREATE TABLE IF NOT EXISTS paid_counter (
      tenant TEXT PRIMARY KEY, day TEXT NOT NULL, used REAL NOT NULL,
      busy INTEGER NOT NULL, frozen INTEGER NOT NULL, overrun REAL NOT NULL,
      reservation TEXT, bound REAL, since INTEGER)`);
  }
  async run<T>(boundUSD: number, call: () => Promise<Metered<T>>): Promise<T> {
    if (!Number.isFinite(boundUSD) || boundUSD <= 0 || boundUSD > this.capUSD) throw new ModelFault("budget_wait", "invalid charge bound");
    const day = this.day(), reservation = randomUUID();
    this.sql.transaction(() => {
      this.sql.run("INSERT OR IGNORE INTO paid_counter(tenant,day,used,busy,frozen,overrun) VALUES(?,?,0,0,0,0)", this.tenant, day);
      const row = this.sql.rows("SELECT * FROM paid_counter WHERE tenant=?", this.tenant)[0]!;
      // A crashed call never clears busy. Once stale it is recovered: the lock goes, its bound stays debited.
      if (row.busy && this.now() - Number(row.since) <= this.staleAfterMs)
        throw new ModelFault("budget_wait", "paid call active");
      const sameDay = row.day === day;
      if (sameDay && row.frozen) throw new ModelFault("budget_wait", "charge bound disproved today; paid calls resume next day");
      const used = sameDay ? Number(row.used) : 0;
      if (used + boundUSD > this.capUSD) throw new ModelFault("budget_wait", "daily model plus STT cap reached");
      this.sql.run("UPDATE paid_counter SET day=?,used=?,busy=1,frozen=0,overrun=?,reservation=?,bound=?,since=? WHERE tenant=?",
        day, used + boundUSD, sameDay ? Number(row.overrun) : 0, reservation, boundUSD, this.now(), this.tenant);
    });
    try {
      const { value, accountedUSD } = await call();
      // Settle against the day bucket that took the debit; a bucket that has rolled over is left alone.
      const settle = (statement: string, ...values: number[]) =>
        this.sql.run(`UPDATE paid_counter SET ${statement} WHERE tenant=? AND day=?`, ...values, this.tenant, day);
      if (!Number.isFinite(accountedUSD) || accountedUSD < 0) {
        settle("frozen=1");
        throw new ModelFault("budget_wait", "charge unknown; full bound kept and paid calls stopped for today");
      }
      settle("used=used-?+?", boundUSD, accountedUSD);
      if (accountedUSD > boundUSD) {
        settle("frozen=1,overrun=overrun+?", accountedUSD - boundUSD);
        throw new ModelFault("budget_wait", "charge bound disproved; overrun recorded and paid calls stopped for today");
      }
      return value;
    } finally {
      // An unknown outcome keeps the full debit. Only the reservation's owner releases the lock.
      this.sql.run("UPDATE paid_counter SET busy=0 WHERE tenant=? AND reservation=?", this.tenant, reservation);
    }
  }
}
