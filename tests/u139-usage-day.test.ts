// U139: the Seoul-midnight usage re-read is scheduled from the device clock, but the counter's day is the server's. With
// a fast device clock the re-read lands before the server's day rolls over and still names yesterday, so the card kept
// yesterday's spend (and 일일 한도에 닿아…) until the tab was hidden and shown again. After the re-read, while the answer
// still names the previous Seoul day, it reads again every 60 s, at most 15 times; a slow clock needs no retry.
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { bindUsageDay } from "../apps/web/src/live/source.js";

const KST = 9 * 3_600_000;
const seoulDay = (t: number) => new Date(t + KST).toISOString().slice(0, 10);
const START = Date.parse("2026-09-15T14:50:00Z"); // 23:50 KST on the server's clock

/** The server answers with the Seoul day of the real clock (Date, mocked); the device clock is real + skew. */
function rig(t: TestContext, skewMs: number, serverDay: () => string = () => seoulDay(Date.now())) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: START });
  const reads: { at: string; day: string }[] = [];
  let day = "2026-09-15";
  const source = {
    async refreshUsage() { day = serverDay(); reads.push({ at: new Date().toISOString().slice(11, 19), day }); },
    snapshot: () => ({ usage: { status: "ready" as const, value: { day } } }),
  };
  const stop = bindUsageDay(globalThis as unknown as Window, source as never, () => Date.now() + skewMs);
  /** Advances the mocked clock second by second, letting each read's promise settle. */
  const run = async (ms: number) => {
    for (let i = 0; i < ms / 1000; i++) { t.mock.timers.tick(1000); for (let k = 0; k < 4; k++) await Promise.resolve(); }
  };
  return { reads, stop, run, day: () => day };
}

test("a fast device clock: the early re-read names yesterday, so it reads again each minute until the server's day rolls", async t => {
  const r = rig(t, 7 * 60_000); // the device is 7 minutes fast: its 00:00:01 KST is the server's 23:53:01
  await r.run(30 * 60_000);
  assert.equal(r.reads[0]!.at, "14:53:01", "the first re-read is at the device's midnight");
  assert.equal(r.reads[0]!.day, "2026-09-15", "and the server still names yesterday then");
  assert.equal(r.day(), "2026-09-16", "the card reaches the new Seoul day without being hidden and shown");
  const first = r.reads.findIndex(x => x.day === "2026-09-16");
  assert.ok(first > 0 && Date.parse(`2026-09-15T${r.reads[first]!.at}Z`) - Date.parse("2026-09-15T15:00:00Z") <= 60_000,
    `the new day is read within a minute of the server's rollover (${r.reads[first]!.at})`);
  assert.equal(r.reads.filter(x => x.day === "2026-09-16").length, 1, "and once it is read, the retries stop");
  r.stop();
});

test("a slow device clock: the re-read lands after the rollover and needs no retry", async t => {
  const r = rig(t, -7 * 60_000);
  await r.run(30 * 60_000);
  assert.deepEqual(r.reads, [{ at: "15:07:01", day: "2026-09-16" }]);
  r.stop();
});

test("the retries are bounded: a server that never rolls over is asked at most 15 more times, then the next midnight", async t => {
  const r = rig(t, 7 * 60_000, () => "2026-09-15");
  await r.run(40 * 60_000);
  assert.equal(r.reads.length, 16, `one re-read and 15 retries (${r.reads.length})`);
  r.stop();
  await r.run(5 * 60_000);
  assert.equal(r.reads.length, 16, "unbound");
});
