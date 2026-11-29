import { ModelFault } from "../../contracts/src/model.js";
import type { Metered, PaidMeter } from "../../contracts/src/model.js";
import type { SqlPort } from "./sql.js";
export class SqlitePaidCounter implements PaidMeter {
  constructor(private readonly sql: SqlPort, private readonly tenant: string, private readonly day: () => string) {
    sql.run(`CREATE TABLE IF NOT EXISTS paid_counter (
      tenant TEXT PRIMARY KEY, day TEXT NOT NULL, used REAL NOT NULL,
      busy INTEGER NOT NULL, frozen INTEGER NOT NULL)`);
  }
  async run<T>(boundUSD: number, call: () => Promise<Metered<T>>): Promise<T> {
    if (!Number.isFinite(boundUSD) || boundUSD <= 0 || boundUSD > 5) throw new ModelFault("budget_wait", "invalid charge bound");
    const day = this.day();
    this.sql.transaction(() => {
      this.sql.run("INSERT OR IGNORE INTO paid_counter VALUES(?,?,0,0,0)", this.tenant, day);
      const row = this.sql.rows("SELECT * FROM paid_counter WHERE tenant=?", this.tenant)[0]!;
      if (row.busy || row.frozen) throw new ModelFault("budget_wait", "paid call active or accounting needs readback");
      const used = row.day === day ? Number(row.used) : 0;
      if (used + boundUSD > 5) throw new ModelFault("budget_wait", "daily model plus STT cap reached");
      this.sql.run("UPDATE paid_counter SET day=?,used=?,busy=1 WHERE tenant=?", day, used + boundUSD, this.tenant);
    });
    try {
      const { value, accountedUSD } = await call();
      if (!Number.isFinite(accountedUSD) || accountedUSD < 0 || accountedUSD > boundUSD) {
        this.sql.run("UPDATE paid_counter SET frozen=1 WHERE tenant=?", this.tenant);
        throw new ModelFault("budget_wait", "charge bound disproved; reconcile before further paid calls");
      }
      this.sql.run("UPDATE paid_counter SET used=used-?+? WHERE tenant=?", boundUSD, accountedUSD, this.tenant);
      return value;
    } finally {
      // An unknown outcome keeps the full debit. A crash keeps busy=1 for explicit receipt readback.
      this.sql.run("UPDATE paid_counter SET busy=0 WHERE tenant=?", this.tenant);
    }
  }
}
