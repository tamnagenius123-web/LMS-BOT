import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { changedFiles, resolveCheckedOutBase } from "../../ci/affected/scope.mjs";

const memory = "canonical_memory_consumption_safe";
const promotion = "promotion_preserves_boundary";
const budget = "governed_execution_preserves_exposure";
const fixtureDir = "tests/formal-conformance/";
const budgetRunner = fixtureDir + "budget.ts";
const budgetBoundaries = fixtureDir + "budget-boundaries.ts";
const budgetActions = fixtureDir + "actions.ts";

export function conformanceChangedPaths(root, env) {
  if (env.GITHUB_EVENT_NAME !== "pull_request") return null;
  try {
    const base = resolveCheckedOutBase(env, (rev) => execFileSync(
      "git", ["rev-parse", "--verify", rev], { cwd: root, encoding: "utf8" }).trim());
    return base ? changedFiles(base, root) : null;
  } catch {
    return null;
  }
}

export function selectConformanceClaims(registry, changedPaths) {
  const proved = registry.claims.filter(claim => claim.status === "model-checked");
  if (changedPaths === null) return proved.map(claim => claim.id);
  const selected = new Set();
  for (const path of changedPaths) {
    const matching = proved.filter(claim => claim.implementation.includes(path) || claim.fixture === path
      || Object.entries(claim).some(([field, value]) => field.endsWith("Fixture") && value === path)
      || claim.model === path || Object.hasOwn(claim.modelDependencies, path));
    if (matching.length) {
      for (const claim of matching) selected.add(claim.id);
    } else if (path === "formal/MemoryOwnershipReplay.lean" || path === "formal/LmsBot/MemoryRestore.lean") {
      selected.add(memory);
    } else if (path.startsWith(fixtureDir) || path === "formal/BudgetReplay.lean" || path === "formal/ActionReplay.lean"
      || path === "packages/contracts/src/formal-trace.ts") {
      selected.add(budget);
    } else if (path.startsWith("formal/") || path === "scripts/ci/formal.mjs" || path === "ci/affected/scope.mjs"
      || Object.hasOwn(registry.sources, path)) {
      return proved.map(claim => claim.id);
    }
  }
  return proved.map(claim => claim.id).filter(id => selected.has(id));
}

function readObservation(output, claimId) {
  const lines = output.split(/\r?\n/).filter(line => line.startsWith("FM07_FIXTURE "));
  assert.equal(lines.length, 1, "expected one executed fixture result for " + claimId);
  const result = JSON.parse(lines[0].slice("FM07_FIXTURE ".length));
  assert.equal(result.claimId, claimId, "fixture reported a different claim");
  return result;
}

export function runConformanceFixtures(registry, selectedIds, execute) {
  return selectedIds.map(id => {
    const claim = registry.claims.find(entry => entry.id === id);
    assert.ok(claim?.fixture, "missing named fixture for " + id);
    if (id === promotion) {
      assert.equal(claim.fixture, "tests/registry-graph.test.ts");
      const tap = execute(["--test", "--test-reporter=tap", claim.fixture]);
      // Node can return success for an empty file or an all-skipped suite. Require
      // the real production assertions which justify the two reported paths.
      for (const name of [
        "registry resolves a registered action and rejects unknown ids and duplicates",
        "a resolved action validates its input at the gateway: malformed or forged request input never reaches the plugin",
      ]) {
        assert.ok(tap.split(/\r?\n/).some(line => /^ok \d+ - /.test(line) && line.endsWith(" - " + name)),
          "missing executed promotion fixture test: " + name);
      }
      return { claimId: id, observedTraceCount: 0, matchedTraceCount: 0, mismatchCount: 0,
        excludedTraceCount: 0, productionModulePaths: ["packages/core/src/plugin-registry.ts", "packages/core/src/action-gateway.ts"],
        knownGaps: ["The registry and gateway tests exercise production behavior without a Lean promotion trace comparator."],
        status: "fixture-passed" };
    }
    if (id === memory) {
      assert.equal(claim.fixture, fixtureDir + "memory-ownership.ts");
      return readObservation(execute([claim.fixture]), id);
    }
    assert.equal(id, budget, "missing fixture runner for " + id);
    assert.equal(claim.fixture, fixtureDir + "budget-traces.json");
    const result = readObservation(execute([budgetRunner]), id);
    execute([budgetBoundaries]);
    execute([budgetActions]);
    return result;
  });
}
