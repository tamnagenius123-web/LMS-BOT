import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
// @ts-expect-error The standalone formal runner has no declaration file.
import { selectConformanceClaims, runConformanceFixtures } from "../formal/ci/conformance-plan.mjs";
// @ts-expect-error The standalone affected selector has no declaration file.
import { needsLean } from "../ci/affected/scope.mjs";

const registry = JSON.parse(readFileSync("formal/claims.json", "utf8"));
const memory = "canonical_memory_consumption_safe";
const promotion = "promotion_preserves_boundary";
const budget = "governed_execution_preserves_exposure";

test("affected conformance selects only relevant fixtures, in registry order", () => {
  assert.deepEqual(selectConformanceClaims(registry, null), [memory, promotion, budget]);
  assert.deepEqual(selectConformanceClaims(registry, ["formal/claims.json"]), [memory, promotion, budget]);
  assert.deepEqual(selectConformanceClaims(registry, ["packages/vault/src/vault-store.ts"]), [memory]);
  assert.deepEqual(selectConformanceClaims(registry, ["workers/gateway/src/memory-broker.ts"]), [memory]);
  assert.deepEqual(selectConformanceClaims(registry, ["packages/vault/src/learner-memory/dependent-copies.ts"]), [memory]);
  assert.deepEqual(selectConformanceClaims(registry, ["packages/core/src/action-gateway.ts"]), [promotion, budget]);
  assert.deepEqual(selectConformanceClaims(registry, ["tests/formal-conformance/budget-gap.ts"]), [budget]);
  assert.deepEqual(selectConformanceClaims(registry, ["tests/registry-graph.test.ts"]), [promotion]);
  assert.deepEqual(selectConformanceClaims(registry, ["tests/formal-conformance/memory-ownership.ts"]), [memory]);
  assert.deepEqual(selectConformanceClaims(registry, ["packages/vault/src/sql.ts"]), []);
});

test("the hosted selector invokes the runner for every declared implementation and fixture", () => {
  const proposed = structuredClone(registry);
  // Supporting evidence may live outside the conventional formal fixture directory.
  proposed.claims[2].extraFixture = "tests/elsewhere/extra.json";
  for (const claim of proposed.claims.filter((entry: {status: string}) => entry.status === "model-checked")) {
    const fixturePaths = Object.entries(claim).filter(([key]) => key.endsWith("Fixture")).map(([, path]) => path);
    for (const path of [...claim.implementation, claim.fixture, ...fixturePaths]) {
      assert.equal(needsLean([path], proposed), true, String(path));
      assert.ok(selectConformanceClaims(proposed, [path]).includes(claim.id), String(path));
    }
  }
});

test("running a process without the named fixture evidence cannot produce an observation", () => {
  for (const id of [memory, promotion, budget]) {
    assert.throws(() => runConformanceFixtures(registry, [id], () => ""), /fixture/i);
  }
  const wrong = "FM07_FIXTURE " + JSON.stringify({ claimId: budget }) + "\n";
  assert.throws(() => runConformanceFixtures(registry, [memory], () => wrong), /fixture/i);
  const valid = "FM07_FIXTURE " + JSON.stringify({ claimId: memory }) + "\n";
  assert.throws(() => runConformanceFixtures(registry, [memory], () => valid + valid), /fixture/i);
});
