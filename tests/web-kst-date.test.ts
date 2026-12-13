import assert from "node:assert/strict";
import test from "node:test";
import { kstDate } from "../apps/web/src/core/kst.js";

test("U87: an instant's KST calendar day, also before 09:00 KST; anything without an offset is shown as written", () => {
  assert.equal(kstDate("2026-12-05T23:30:00Z"), "2026-12-06", "a mail at 08:30 KST");
  assert.equal(kstDate("2026-12-11T15:10:00.000Z"), "2026-12-12", "a recording at 00:10 KST");
  assert.equal(kstDate("2026-12-06T08:30:00+09:00"), "2026-12-06");
  assert.equal(kstDate("2026-12-06T14:59:59Z"), "2026-12-06", "23:59:59 KST stays on its day");
  assert.equal(kstDate("2026-12-06T08:30:00"), "2026-12-06T08:30:00", "no offset: never read in the browser's zone");
  assert.equal(kstDate("2026-12-06"), "2026-12-06");
});
