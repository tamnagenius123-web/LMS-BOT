import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

// DP04.23: deadlines, lectures and attendance windows are KST. Every web date label goes through apps/web/src/core/kst.ts,
// so a browser outside Korea (an exchange student, travel, a misconfigured device) sees the same date and time as one in
// Seoul. A timestamp without an offset is never re-read in the browser's own zone.
const ZONES = ["America/Los_Angeles", "Europe/London", "Pacific/Auckland", "Asia/Seoul"];
const withZone = async <T>(zone: string, run: () => Promise<T> | T): Promise<T> => {
  const before = process.env.TZ;
  process.env.TZ = zone; // Node re-reads TZ for every Date operation after it changes
  try { return await run(); } finally { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; }
};

test("KST day and time labels are identical in every browser zone, across midnight and a month end", async () => {
  const { kstDay, kstTime } = await import("../apps/web/src/core/kst.js");
  const cases: [string, string, string][] = [
    // 23:59 KST Sunday, 00:01 KST Monday (the Sunday→Monday boundary), and the last minute of September in KST
    ["2026-09-13T14:59:00Z", "2026년 9월 13일(일)", "2026년 9월 13일(일) 23:59 KST"],
    ["2026-09-13T15:01:00Z", "2026년 9월 14일(월)", "2026년 9월 14일(월) 00:01 KST"],
    ["2026-09-30T23:59:00+09:00", "2026년 9월 30일(수)", "2026년 9월 30일(수) 23:59 KST"],
    ["2026-09-30T15:01:00Z", "2026년 10월 1일(목)", "2026년 10월 1일(목) 00:01 KST"],
  ];
  for (const zone of ZONES) await withZone(zone, () => {
    for (const [iso, day, time] of cases) {
      assert.equal(kstDay(iso), day, `${zone} ${iso}`);
      assert.equal(kstTime(iso), time, `${zone} ${iso}`);
    }
  });
});

test("a timestamp without an offset is shown as written, never re-read in the browser's zone", async () => {
  const { kstDay, kstTime } = await import("../apps/web/src/core/kst.js");
  for (const zone of ZONES) await withZone(zone, () => {
    assert.equal(kstTime("2026-09-22T22:15"), "2026-09-22T22:15", zone);
    assert.equal(kstDay("2026-09-22T22:15:00"), "2026-09-22T22:15:00", zone);
    assert.equal(kstTime("not a date"), "not a date", zone);
  });
});

test("no web module formats a date on its own: every date label goes through core/kst.ts", async () => {
  const root = new URL("../apps/web/src/", import.meta.url);
  const files = (await readdir(root, { recursive: true })).filter(f => f.endsWith(".ts") && !f.endsWith(".test.ts"));
  const own = /Intl\.DateTimeFormat|toLocaleDateString|toLocaleTimeString|\)\.toLocaleString\(/;
  const offenders: string[] = [];
  for (const file of files) {
    if (file === "core/kst.ts") continue;
    (await readFile(new URL(file, root), "utf8")).split("\n").forEach((line, i) => { if (own.test(line)) offenders.push(`${file}:${i + 1}`); });
  }
  assert.deepEqual(offenders, []);
});
