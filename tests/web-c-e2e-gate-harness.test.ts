// The option C E2E harness (tests/web-option-c-e2e-chromium.mjs + its journey steps) stopped at "connect: the form submits
// once…" after #1732: the start gate opened over the app and took the clicks. The harness contexts now start every page as
// a student who chose 나중에 in that tab, with the gate's own flag. The browser run needs Playwright + Chromium (not in CI),
// so this pins the wiring: the key is the gate's, and it is set on every context before its first page.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const gate = readFileSync("apps/web/src/options/c/start-gate.ts", "utf8");
const journey = readFileSync("tests/web-option-c-e2e-journey.mjs", "utf8");
const main = readFileSync("tests/web-option-c-e2e-chromium.mjs", "utf8");

test("the harness sets the start gate's own later flag", () => {
  const key = /const LATER = "([^"]+)";/.exec(gate)?.[1];
  assert.ok(key, "start-gate.ts names its flag");
  assert.equal(/export const START_GATE_LATER = "([^"]+)";/.exec(journey)?.[1], key);
  assert.match(journey, /export const skipStartGate = context => context\.addInitScript\(key => sessionStorage\.setItem\(key, "1"\), START_GATE_LATER\);/);
  assert.match(gate, /sessionStorage\.getItem\(LATER\) === "1"\) return "none"/, "the gate stays shut on that flag");
});

test("every harness context sets it before its first page", () => {
  const session = main.slice(main.indexOf("async function session("));
  const made = session.indexOf("browser.newContext("), set = session.indexOf("await skipStartGate(context)"), first = session.indexOf("context.newPage()");
  assert.ok(made >= 0 && set > made && first > set, "the journey's own context");
  assert.match(main, /laterRoundStep, skipStartGate \} from "\.\/web-option-c-e2e-journey\.mjs"/);
  const other = journey.slice(journey.indexOf("const other = await browser.newContext("));
  assert.ok(other.indexOf("await skipStartGate(other)") >= 0 && other.indexOf("await skipStartGate(other)") < other.indexOf("other.newPage()"),
    "the second device's context");
});
