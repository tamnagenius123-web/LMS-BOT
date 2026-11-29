import assert from "node:assert/strict";
import test from "node:test";
import { requireListedGap } from "./formal-conformance/budget-gap.js";

test("a listed SQLite/Lean gap stays green and an unlisted one fails", () => {
  assert.equal(requireListedGap("match", ["settled"], ["settled"], undefined), "match");
  assert.equal(requireListedGap(
    "next-day",
    ["frozen"],
    ["open"],
    "SQLite starts a new daily bucket; Lean keeps the unresolved bound",
  ), "listed");
  assert.throws(
    () => requireListedGap("new", ["a"], ["b"], undefined),
    /unlisted SQLite\/Lean disagreement/,
  );
  assert.throws(() => requireListedGap("stale", ["a"], ["a"], "no longer different"), /does not differ/);
});
