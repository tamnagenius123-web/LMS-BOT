import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LIVE_OPT_IN, liveSpendRefusal } from "./live-terra-opt-in.js";

// The live rehearsal itself is never executed here: only its opt-in rule and its position in the script.
test("the live rehearsal refuses to spend unless the explicit opt-in flag is set to 1", () => {
  assert.match(liveSpendRefusal({ OPENAI_API_KEY: "synthetic-test-key" }) ?? "", new RegExp(LIVE_OPT_IN));
  assert.match(liveSpendRefusal({ [LIVE_OPT_IN]: "true" }) ?? "", new RegExp(LIVE_OPT_IN));
  assert.equal(liveSpendRefusal({ [LIVE_OPT_IN]: "1" }), undefined);
});

test("the live rehearsal checks the opt-in before it reads the key or reaches the network", () => {
  const source = readFileSync(new URL("./live-terra-check.ts", import.meta.url), "utf8");
  const guard = source.indexOf("liveSpendRefusal(process.env)");
  assert.ok(guard > 0);
  for (const later of ["process.env.OPENAI_API_KEY", "fetch(", "new TerraTestAdapter("])
    assert.ok(source.indexOf(later) > guard, `${later} must come after the opt-in guard`);
});
