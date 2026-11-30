import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ModelFault } from "../../packages/contracts/src/model.js";
import { nodeSqlitePort } from "../../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../../packages/vault/src/paid-counter.js";

const billion = 1_000_000_000;
const base = { digest: 1, route: 1, connection: 1, credential: 1, bound: billion };
type Binding = typeof base;
type Gate = "allow" | "deny" | "error";
type Input = { binding: Binding; gate: Gate; actual: number | null };
type Row = [outcome: string, sends: number, exposureNanoUSD: number, settledReceipts: number, outstandingReceipts: number];
const call = (gate: Gate, actual: number | null = 0, change: Partial<Binding> = {}): Input =>
  ({ binding: { ...base, ...change }, gate, actual });

// The first two rows keep their zero receipts through reopen. Changing each field separately must refuse.
const traces: Input[][] = [
  [call("deny"), call("error"), ...Object.keys(base).map(key => call("allow", 0, { [key]: key === "bound" ? billion / 2 : 2 })),
    call("allow"), call("allow"), call("allow", 0, { digest: 2 })],
  [call("deny"), call("allow", null), call("allow"), call("allow", 0, { credential: 2 })],
  [call("allow", 0, { bound: 5 * billion }), call("allow", billion / 2), call("allow", billion / 2)],
];

async function sqliteTrace(inputs: Input[]): Promise<Row[]> {
  const file = join(tmpdir(), `synthetic-guarded-attempt-${randomUUID()}.sqlite`);
  const output: Row[] = [];
  const day = "2026-11-30";
  const make = (db: ReturnType<typeof nodeSqlitePort>) => new SqlitePaidCounter(db.sql, "synthetic", () => day,
    { capUSD: 4, subBudgetsUSD: { embedding: 3, generation: 1 } });
  let sends = 0;
  try {
    for (const { binding, gate, actual } of inputs) {
      const db = nodeSqlitePort(file), peer = nodeSqlitePort(file);
      try {
        const meter = make(db), concurrent = make(peer);
        const route = binding.route === 1 ? "embedding" : "generation";
        const intent = { route, attemptId: "logical-request", requestDigest: String(binding.digest),
          connectionId: String(binding.connection), credentialVersion: binding.credential } as const;
        const bound = binding.bound / billion;
        const uncertain = new Error("synthetic transport outcome unknown");
        const unexpected = () => assert.fail("concurrent replay invoked a callback");
        let outcome: string;
        let pendingReservation: string | undefined;
        try {
          const result = await meter.runAuthorizedRoutedAttempt(intent, bound, async () => {
            const pending = await concurrent.runAuthorizedRoutedAttempt(intent, bound, unexpected, unexpected);
            assert.equal(pending.kind, "replayed");
            assert.equal(pending.receipt.status, "reserved");
            pendingReservation = pending.receipt.reservationId;
            if (gate === "error") throw new Error("synthetic authority read failed");
            return gate === "allow";
          }, async () => {
            sends++;
            if (actual === null) throw uncertain;
            return { value: true, accountedUSD: actual / billion };
          });
          outcome = result.kind === "replayed" ? "replay" : "settled";
        } catch (error) {
          if (error === uncertain) outcome = "unknown";
          else if (error instanceof ModelFault && error.code === "reauth_required") outcome = "unsent";
          else if (error instanceof ModelFault && error.code === "budget_wait")
            outcome = error.message.includes("conflicting paid attempt") ? "conflict" : "budget";
          else throw error;
        }
        const receipts = meter.receipts();
        if (["settled", "unsent", "unknown"].includes(outcome)) {
          assert.ok(pendingReservation, "each successful reservation must be visible during its gate");
          assert.ok(receipts.some(r => r.reservationId === pendingReservation));
        }
        const row = db.sql.rows("SELECT used FROM paid_counter WHERE tenant=?", "synthetic")[0];
        const settled = receipts.filter(r => r.status === "settled");
        const held = receipts.filter(r => r.status === "unknown" || r.status === "reserved");
        assert.equal(settled.length + held.length, receipts.length);
        assert.equal(Object.values(meter.routeUsage(day)).reduce((total, value) => total + value, 0), Number(row?.used ?? 0));
        output.push([outcome, sends, Number(row?.used ?? 0) * billion, settled.length, held.length]);
      } finally { peer.close(); db.close(); }
    }
    return output;
  } finally { unlinkSync(file); }
}

export async function replayGuardedAttempts(): Promise<void> {
  const lean: Row[][] = JSON.parse(execFileSync("lake", ["env", "lean", "-DwarningAsError=true", "--run", "GuardedAttempt.lean"], {
    cwd: fileURLToPath(new URL("../../formal/", import.meta.url)), input: JSON.stringify(traces) + "\n", encoding: "utf8", timeout: 90_000,
  }));
  assert.deepEqual(lean.map(trace => trace.map(row => row[0])), [
    ["unsent", "unsent", "conflict", "conflict", "conflict", "conflict", "conflict", "settled", "replay", "conflict"],
    ["unsent", "unknown", "replay", "conflict"], ["budget", "settled", "replay"],
  ]);
  assert.deepEqual(lean.map(trace => trace.at(-1)?.slice(1)), [[1, 0, 3, 0], [1, billion, 1, 1], [1, billion / 2, 1, 0]]);
  for (const [i, inputs] of traces.entries()) assert.deepEqual(await sqliteTrace(inputs), lean[i]);
  console.log("Guarded paid attempt: Lean and reopened SQLite agree on 17 admissions, dispatch counts, exposure and receipt counts.");
}
