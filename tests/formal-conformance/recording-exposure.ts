import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ModelFault, PaidCallActive } from "../../packages/contracts/src/model.js";
import { accountRecordingChunk } from "../../packages/providers/src/recording-accounting.js";
import { nodeSqlitePort } from "../../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../../packages/vault/src/paid-counter.js";

export async function replayRecordingExposure(): Promise<void> {
  const registry = JSON.parse(readFileSync(new URL("../../formal/claims.json", import.meta.url), "utf8"));
  const claim = registry.claims.find((entry: { id: string }) => entry.id === "governed_execution_preserves_exposure");
  assert.equal(claim?.recordingFixture, "tests/formal-conformance/recording-exposure.json");
  const { inputs, expect } = JSON.parse(readFileSync(new URL("../../" + claim.recordingFixture, import.meta.url), "utf8"));
  const model = JSON.parse(execFileSync("lake", ["env", "lean", "-DwarningAsError=true", "--run",
    "RecordingExposure.lean", JSON.stringify(inputs)], {
    cwd: fileURLToPath(new URL("../../formal/", import.meta.url)), encoding: "utf8", timeout: 90_000,
  }));
  assert.deepEqual(model, expect, "Lean ledger readback vs independent expectations");
  assert.equal(model.concurrentFitsLedger, true, "include overlapping work within the financial cap");
  assert.equal(model.overCapAdmissible, false, "include overlapping work above the cap");

  const tenant = "recording-fixture", day = "day-1";
  const dir = mkdtempSync(join(tmpdir(), "lms-recording-exposure-"));
  const file = join(dir, "recording.sqlite");
  const first = nodeSqlitePort(file), second = nodeSqlitePort(file);
  const usd = (ticks: number) => ticks / 1e9;
  const options = { capUSD: usd(inputs.cap), subBudgetsUSD: { "lecture-stt": usd(inputs.cap) }, now: () => 1000 };
  const original = new SqlitePaidCounter(first.sql, tenant, () => day, options);
  const other = new SqlitePaidCounter(second.sql, tenant, () => day, options);
  const chunk = (index: number, seconds: number) => ({
    tenantId: tenant, chunkRevision: "recording", index, durationSeconds: seconds,
    upperUSDPerSecond: usd(inputs.ratePerSecond), connectionId: "synthetic",
  });
  const readExposure = (expected: number) => {
    const row = second.sql.rows("SELECT used FROM paid_counter WHERE tenant=?", tenant)[0];
    assert.equal(Number(row?.used ?? 0) * 1e9, expected, "tenant exposure in NanoUSD");
    assert.equal((other.routeUsage(day)["lecture-stt"] ?? 0) * 1e9, expected, "recording route exposure in NanoUSD");
  };
  const blocked = async () => assert.fail("a refused or replayed recording reached transcription");
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const interrupted = new Error("synthetic unknown outcome");
  const firstChunk = chunk(0, inputs.firstSeconds);
  const tooLarge = chunk(1, inputs.tooLargeSeconds), fitting = chunk(2, inputs.fittingSeconds);
  let callbacks = 0;
  const firstOutcome = assert.rejects(accountRecordingChunk(original, tenant, firstChunk, async () => {
    callbacks++;
    await gate;
    throw interrupted;
  }), (e: unknown) => e === interrupted);
  try {
    assert.equal(callbacks, 1, "first transcription reached its callback");
    const [held] = other.receipts();
    assert.equal(held?.status, "reserved");
    readExposure(model.firstHeld);

    // The active-call lock serializes even the second chunk that the pure ledger could afford.
    for (const overlapping of [tooLarge, fitting]) {
      await assert.rejects(accountRecordingChunk(other, tenant, overlapping, blocked), PaidCallActive);
      assert.deepEqual(other.receipts(), [held]);
      readExposure(model.firstHeld);
    }

    release();
    await firstOutcome;
    const [unknown] = other.receipts();
    assert.equal(unknown?.status, "unknown");
    assert.equal(unknown.reservationId, held.reservationId);
    readExposure(model.unknownExposure);
    const replay = await accountRecordingChunk(other, tenant, firstChunk, blocked);
    assert.equal(replay.kind, "replayed");
    assert.deepEqual(replay.receipt, unknown);
    assert.equal(model.repeatAdmissible, false);
    // With the lock released, this refusal now specifically exercises the monetary limit.
    await assert.rejects(accountRecordingChunk(other, tenant, tooLarge, blocked),
      (e: unknown) => e instanceof ModelFault && !(e instanceof PaidCallActive) && e.code === "budget_wait");
    readExposure(model.unknownExposure);
    const completed = await accountRecordingChunk(other, tenant, fitting, async () => {
      callbacks++;
      readExposure(model.atSecondDispatch);
      return { value: "synthetic transcript", accountedUSD: usd(inputs.fittingActual) };
    });
    assert.equal(completed.kind, "executed");
    assert.equal(completed.receipt.status, "settled");
    assert.equal(callbacks, 2);
    readExposure(model.afterSecond);
    assert.equal(other.settleReceipt(held.reservationId, usd(inputs.lateActual)), "settled");
    readExposure(model.afterLate);
    const settled = original.receipts();
    assert.equal(settled.length, model.receiptCount);
    assert.ok(settled.every(r => r.status === "settled"));
    assert.equal(original.settleReceipt(held.reservationId, usd(inputs.lateActual)), "settled");
    assert.equal(model.duplicateUnchanged, true);
    assert.deepEqual(original.receipts(), settled);
    readExposure(model.afterLate);

    const unpriced = { ...chunk(3, 1), upperUSDPerSecond: undefined };
    assert.equal(model.unpricedAdmissible, false);
    await assert.rejects(accountRecordingChunk(other, tenant, unpriced, blocked), /invalid chunk rate/);
    await assert.rejects(accountRecordingChunk(other, tenant, { ...chunk(4, 1), liveSessionId: "retired" }, blocked), /retired live session/);
    assert.deepEqual(original.receipts(), settled);
    readExposure(model.afterLate);
    console.log("FM03.2: recording hold, unknown outcome, replay and two settlements agree with Lean. Two SQLite connections defer both overlaps while a call is active; one would fit the financial ledger.");
  } finally {
    release();
    try { await firstOutcome; } finally {
      second.close(); first.close();
      unlinkSync(file); rmdirSync(dir);
    }
  }
}
