// DP04.57: the synthetic live scenario (apps/web/scripts/check-scenarios.mjs) answers the app's reads for check.mjs and
// the Chromium containment checks (tests/live-failure-injection.mjs). Those run outside ci, so a contract change that
// leaves a fixture behind showed up only as unrelated containment failures (usage "unknown" even when healthy). This
// test keeps each fixture parseable by the same parser the app uses, so the drift is caught in ci.
import assert from "node:assert/strict";
import test from "node:test";
import { USAGE } from "../apps/web/scripts/check-scenarios.mjs";
import { parseStudentUsage } from "../packages/contracts/src/student-usage.js";

test("the scenario's daily usage is a valid student usage report (BK04.1: capSource and capReached are required)", () => {
  const parsed = parseStudentUsage(USAGE);
  assert.ok(parsed, "the app would read the scenario's usage as unknown");
  assert.equal(parsed.spentUSD, 0.42);
});
