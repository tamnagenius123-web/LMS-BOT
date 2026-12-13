import assert from "node:assert/strict";
import test from "node:test";
import { CAPABILITIES, type Capability } from "../packages/contracts/src/plugin.js";
import type { StudentUsage } from "../packages/contracts/src/student-usage.js";
import {
  checkProductTransition, PRODUCT_TASK_STATES, type CoordinationRecord, type ProductTaskRecord, type ProductTaskState,
} from "../packages/core/src/harness/task-graph.js";
import {
  effectiveCapabilities, HARNESS_COMPONENTS, nativeArtifactVerification, nativeExecutorAssignment,
  nativeModelAssignment, precheckBudget, type CapabilitySets,
} from "../packages/core/src/harness/components.js";
import { HARNESS_SATISFACTION } from "../packages/core/src/harness/satisfaction.js";

// OR05 — native harness component contracts (ROUND5_DELTA §4.3–§4.7).

test("product task state and coordination state cannot be mixed", () => {
  const coordination = { kind: "coordination", generation: 3, ownershipRef: "lane-a", state: "claimed" } as unknown as CoordinationRecord;
  // @ts-expect-error a coordination state is not a product task state
  const asState: ProductTaskState = coordination.state;
  // @ts-expect-error a coordination record is not a product task record
  const asRecord: ProductTaskRecord = coordination;
  void asState; void asRecord;
  for (const foreign of ["claimed", "leased", "ready", "draft", "succeeded", coordination.state]) {
    assert.equal(checkProductTransition("running", foreign).ok, false, `${foreign} is not a product state`);
    assert.equal(checkProductTransition(foreign, "running").ok, false);
  }
  assert.deepEqual(checkProductTransition("running", "waiting_dependency"), { ok: true },
    "a task may wait on a dependency whatever the tracker reports");
});

test("completion follows verification and terminal states stay terminal", () => {
  assert.equal(checkProductTransition("running", "completed").ok, false, "a finished model response is not completion");
  assert.equal(checkProductTransition("verifying", "completed").ok, true);
  assert.equal(checkProductTransition("awaiting_user", "completed").ok, true);
  for (const terminal of ["completed", "failed", "cancelled"] as const) {
    assert.ok(PRODUCT_TASK_STATES.every(to => !checkProductTransition(terminal, to).ok), `${terminal} is terminal`);
  }
});

const subsets = (n: number): Capability[][] =>
  Array.from({ length: n }, (_, i) => CAPABILITIES.filter((_, bit) => ((i * 7 + bit * 3) % 5) < 3 - (i % 2)));

test("effective plugin capability is exactly declared ∩ granted ∩ task ∩ runtime, never more", () => {
  const pool = subsets(6).concat([[], [...CAPABILITIES]]);
  for (const declared of pool) for (const granted of pool) for (const task of pool) for (const runtime of pool) {
    const sets: CapabilitySets = { declared, granted, task, runtime };
    const effective = effectiveCapabilities(sets);
    const expected = CAPABILITIES.filter(c => [declared, granted, task, runtime].every(s => s.includes(c)));
    assert.deepEqual([...effective].sort(), [...expected].sort());
  }
  const sets = { declared: [...CAPABILITIES], granted: ["read-source"], task: [...CAPABILITIES], runtime: [...CAPABILITIES] } as const;
  assert.deepEqual(effectiveCapabilities(sets), ["read-source"], "a broad declaration cannot widen a narrow grant");
});

test("executor assignment carries only the effective grant and refuses a capability outside it", () => {
  const capabilities: CapabilitySets = {
    declared: ["read-source", "write-internal", "execute-attendance"], granted: ["read-source", "write-internal"],
    task: ["read-source", "write-internal", "execute-attendance"], runtime: [...CAPABILITIES],
  };
  const base = { tenantId: "t1", stageId: "s1", allowedExecutors: ["subagent", "deterministic-plugin"] as const, capabilities };
  assert.deepEqual(nativeExecutorAssignment.assign({ ...base, requiredCapabilities: ["read-source"] }),
    { status: "assigned", executorId: "deterministic-plugin", effective: ["read-source", "write-internal"] },
    "design-only executors are skipped; the grant is the intersection");
  const refused = nativeExecutorAssignment.assign({ ...base, requiredCapabilities: ["execute-attendance"] });
  assert.equal(refused.status, "refused");
  assert.deepEqual(refused.status === "refused" && refused.missing, ["execute-attendance"]);
});

const usage = (spentUSD: number, heldUSD: number): StudentUsage =>
  ({ day: "2026-12-13", metered: true, spentUSD, heldUSD, capUSD: 5, byRoute: {} });
const estimate = (boundUSD: number) => ({ boundUSD, route: null, sourceRef: "bk04:estimate" });

test("budget admission refuses over budget", () => {
  assert.deepEqual(precheckBudget(usage(4.5, 0), 5, estimate(1)).status, "refused");
  assert.deepEqual(precheckBudget(usage(0, 0), 5, estimate(5.01)).status, "refused");
  assert.deepEqual(precheckBudget(usage(3, 1.5), 5, estimate(1)).status, "waiting_budget");
  assert.deepEqual(precheckBudget(usage(3, 1), 5, estimate(1)).status, "fits", "exactly the cap fits");
  assert.equal(precheckBudget(null, 5, estimate(1)).status, "unknown");
  assert.equal(precheckBudget(usage(0, 0), 5, { ...estimate(1), sourceRef: " " }).status, "refused", "an estimate names its source");
  assert.equal(precheckBudget(usage(0, 0), 5, estimate(Number.NaN)).status, "refused");
});

test("a producer cannot certify its own output; only an independent readback accepts", () => {
  const entry = { path: "out/page.html", sha256: "a".repeat(64) };
  const claim = { producerId: "study", manifest: [entry] };
  assert.equal(nativeArtifactVerification.verify(claim, { verifierId: "study", tree: [entry], sources: [] }).status, "rejected");
  assert.equal(nativeArtifactVerification.verify(claim, { verifierId: "verifier", tree: [{ ...entry, sha256: "b".repeat(64) }], sources: [] }).status, "rejected");
  const accepted = nativeArtifactVerification.verify(claim, { verifierId: "verifier", tree: [entry], sources: [entry.path] });
  assert.equal(accepted.status, "accepted");
});

test("model assignment is a proposal over the MR01 catalog, not a dispatch", () => {
  const proposal = nativeModelAssignment.propose({ tier: "medium", availableRoutes: [] });
  assert.equal(proposal.kind, "proposal");
  assert.equal(proposal.result.status, "refused", "no available route yields no candidate");
});

test("the satisfaction table covers every owner and component and names each gap", () => {
  for (const [owner, row] of Object.entries(HARNESS_SATISFACTION)) {
    assert.deepEqual(Object.keys(row).sort(), [...HARNESS_COMPONENTS].sort(), owner);
    for (const entry of Object.values(row)) assert.ok(entry.status === "satisfied" ? entry.by : entry.gap.trim());
  }
});
