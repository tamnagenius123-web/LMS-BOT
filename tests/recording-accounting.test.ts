import assert from "node:assert/strict";
import test from "node:test";
import { ModelFault } from "../packages/contracts/src/model.js";
import { accountRecordingChunk } from "../packages/providers/src/recording-accounting.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";

const DAY = "2026-11-30";
const chunk = {
  tenantId: "tenant-a", chunkRevision: "rec-c1", index: 0,
  durationSeconds: 30, upperUSDPerSecond: 0.0006, connectionId: "conn-mai",
};

function open() {
  const { sql } = nodeSqlitePort();
  const counter = new SqlitePaidCounter(sql, "tenant-a", () => DAY, {
    capUSD: 5, subBudgetsUSD: { "lecture-stt": 5 }, now: () => 1_000,
  });
  return counter;
}

test("a GPT-Live session is refused before any reservation", async () => {
  const counter = open();
  let calls = 0;
  await assert.rejects(
    accountRecordingChunk(counter, "tenant-a", { ...chunk, liveSessionId: "live-1" }, async () => {
      calls += 1;
      return { value: "nope", accountedUSD: 0 };
    }),
    /retired live session/,
  );
  assert.equal(calls, 0);
  assert.deepEqual(counter.receipts(), []);
});

test("a chunk settles once, and the same revision does not transcribe or charge again", async () => {
  const counter = open();
  let calls = 0;
  const transcribe = async () => {
    calls += 1;
    return { value: "안녕하세요", accountedUSD: 0.01 };
  };
  const first = await accountRecordingChunk(counter, "tenant-a", chunk, transcribe);
  assert.equal(first.kind, "executed");
  if (first.kind === "executed") assert.equal(first.value, "안녕하세요");
  assert.equal(first.receipt.status, "settled");
  assert.equal(first.receipt.accountedUSD, 0.01);
  const second = await accountRecordingChunk(counter, "tenant-a", chunk, transcribe);
  assert.equal(second.kind, "replayed");
  assert.equal(calls, 1);
  assert.equal(counter.routeUsage(DAY)["lecture-stt"], 0.01);
  assert.equal(counter.receipts().length, 1);
});

test("an unknown provider result keeps the reservation and a replay does not dispatch again", async () => {
  const counter = open();
  let calls = 0;
  await assert.rejects(accountRecordingChunk(counter, "tenant-a", chunk, async () => {
    calls += 1;
    throw new Error("provider result unknown");
  }), /unknown/);
  const receipt = counter.receipts()[0];
  assert.equal(receipt?.status, "unknown");
  assert.equal(counter.routeUsage(DAY)["lecture-stt"], 30 * 0.0006);
  const replay = await accountRecordingChunk(counter, "tenant-a", chunk, async () => {
    calls += 1;
    return { value: "late", accountedUSD: 0 };
  });
  assert.equal(replay.kind, "replayed");
  assert.equal(calls, 1);
  assert.equal(counter.receipts()[0]?.status, "unknown");
});

test("another tenant, a changed bound, and a non-chunk are not new charges", async () => {
  const counter = open();
  let calls = 0;
  const transcribe = async () => {
    calls += 1;
    return { value: "x", accountedUSD: 0.01 };
  };
  await assert.rejects(accountRecordingChunk(counter, "tenant-a", { ...chunk, tenantId: "tenant-b" }, transcribe), /another tenant/);
  await accountRecordingChunk(counter, "tenant-a", chunk, transcribe);
  await assert.rejects(
    accountRecordingChunk(counter, "tenant-a", { ...chunk, durationSeconds: 31 }, transcribe),
    (error: unknown) => error instanceof ModelFault && error.code === "budget_wait",
  );
  assert.equal(calls, 1);
  assert.equal(counter.receipts().length, 1);
});
