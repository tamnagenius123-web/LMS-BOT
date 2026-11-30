import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { EXECUTOR_IDS, executorProfile } from "../packages/contracts/src/executor-inventory.js";

test("AR01 inventories exactly the six Round 4 executor classes", () => {
  assert.deepEqual(EXECUTOR_IDS, [
    "main-agent", "subagent", "browser-agent", "python-kernel", "deterministic-plugin", "decider",
  ]);
  assert.equal(new Set(EXECUTOR_IDS).size, 6);
  assert.equal(executorProfile("unknown"), undefined);
  assert.equal(executorProfile("toString"), undefined);
});

test("inventory exposes descriptions, not runtime grants or execution", () => {
  for (const id of EXECUTOR_IDS) {
    const actual = executorProfile(id);
    assert.ok(actual);
    assert.equal(actual.id, id);
    assert.deepEqual(Object.keys(actual).sort(), [
      "boundaryRefs", "componentRefs", "designSource", "evidence", "id", "role",
    ]);
    for (const path of [...actual.componentRefs, ...actual.boundaryRefs, actual.designSource]) {
      assert.ok(existsSync(new URL("../" + path, import.meta.url)), path);
    }
  }
});

test("component evidence and design-only subagent remain distinguishable", () => {
  const delegated = executorProfile("subagent");
  assert.equal(delegated?.evidence, "design-only");
  assert.deepEqual(delegated?.componentRefs, []);
  assert.deepEqual(delegated?.boundaryRefs, []);
  assert.equal(executorProfile("decider")?.evidence, "component");
  const browser = executorProfile("browser-agent");
  assert.equal(browser?.evidence, "component");
  assert.ok(browser.evidence === "component" && browser.boundaryRefs.includes(
    "workers/gateway/src/browser-auth.ts",
  ));
});
