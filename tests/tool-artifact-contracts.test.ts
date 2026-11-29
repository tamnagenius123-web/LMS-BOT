import assert from "node:assert/strict";
import test from "node:test";
import type { Capability } from "../packages/contracts/src/plugin.js";
import {
  parseToolManifest, parseSkillBundle, type ToolManifest, type SkillBundle,
} from "../packages/contracts/src/tool-artifact.js";
import {
  admitPythonCell, parsePythonCellReceipt, PYTHON_MAX_CAPTURED_OUTPUT_BYTES, PYTHON_MAX_CELL_SOURCE_BYTES,
  type PythonKernelState,
} from "../packages/contracts/src/python.js";

// PK01 (PRIME §3, §2.2): manifests, skills and cells cross the trusted
// boundary as untyped JSON; these tests pin what the boundary refuses.
const roundTrip = <T>(v: T): unknown => JSON.parse(JSON.stringify(v));
const H = (c: string): string => c.repeat(64);
const at = (artifactId: string, revisionId = "r1") => ({ tenantId: "t1", artifactId, revisionId });
const actions = new Map<string, readonly Capability[]>([
  ["source.read", ["read-source"]],
  ["note.save", ["write-internal"]],
]);
const manifest: ToolManifest = {
  schemaVersion: "1", toolId: "week-outline", version: "1.2.0",
  bundle: at("tools/week-outline", "1.2.0"), bundleHash: H("a"),
  module: "lms_user_tools.week_outline", entrypoint: "run",
  inputSchemaRef: at("schemas/week-outline-in"), outputSchemaRef: at("schemas/week-outline-out"),
  imageAbi: "py3.12-lms-1", dependencyLockHash: H("b"),
  effects: [{ actionId: "source.read", capability: "read-source" }, { actionId: "note.save", capability: "write-internal" }],
  readback: { sourceRefsRequired: true, postconditionActionIds: ["note.save"] },
  fixtureRefs: [at("fixtures/week-outline-missing-body")], lifecycle: "proposed",
};
const skill: SkillBundle = {
  schemaVersion: "1", skillId: "weekly-review", version: "0.1.0",
  bundle: at("skills/weekly-review", "0.1.0"), bundleHash: H("c"),
  tool: { toolId: "week-outline", version: "1.2.0", bundleHash: H("a") },
  instructions: at("skills/weekly-review/SKILL.md"), modules: ["lms_user_tools.week_outline.render"],
  exampleRefs: [at("examples/weekly-review-1")], lifecycle: "proposed",
};
const kernel: PythonKernelState = {
  scope: { tenantId: "t1", userId: "u1", taskId: "task1", sessionId: "s1", kernelId: "k1" },
  kernelEpoch: 3, status: "ready",
};

test("a well-formed manifest, skill, cell and receipt cross JSON unchanged", () => {
  assert.deepEqual(parseToolManifest(roundTrip(manifest), actions), manifest);
  assert.deepEqual(parseSkillBundle(roundTrip(skill), manifest), skill);
  const pure = { ...manifest, effects: [], readback: { sourceRefsRequired: true, postconditionActionIds: [] } };
  assert.deepEqual(parseToolManifest(roundTrip(pure), actions), pure);
  const request = admitPythonCell(kernel, "cell-7", { cell: "x = 1\nx + 1", expectedKernelEpoch: 3 });
  assert.deepEqual(request, { ...kernel.scope, cellId: "cell-7", kernelEpoch: 3, source: "x = 1\nx + 1" });
  const receipt = { ...kernel.scope, cellId: "cell-7", kernelEpoch: 3, nextKernelEpoch: 3, outcome: "completed",
    summary: "2", capturedBytes: 1, truncated: false, outputRef: null, auditIds: [] };
  assert.deepEqual(parsePythonCellReceipt(request, roundTrip(receipt)), receipt);
});

test("unknown effects are refused: capability, unregistered action, or a capability the action lacks", () => {
  const bad = (effects: unknown) => () => parseToolManifest({ ...manifest, effects, readback: { ...manifest.readback, postconditionActionIds: [] } }, actions);
  assert.throws(bad([{ actionId: "source.read", capability: "send-email" }]));
  assert.throws(bad([{ actionId: "shell.exec", capability: "read-source" }]), /unregistered action/);
  assert.throws(bad([{ actionId: "source.read", capability: "execute-attendance" }]), /does not register/);
  assert.throws(bad([manifest.effects[0], manifest.effects[0]]), /duplicate effect/);
  assert.throws(() => parseToolManifest({ ...manifest, readback: { sourceRefsRequired: true, postconditionActionIds: ["source.write"] } }, actions),
    /readback names an undeclared action/);
});

test("malformed refs, hashes and module paths are refused", () => {
  const cases: Record<string, unknown> = {
    bundleHash: "abc", dependencyLockHash: H("G"), module: "os; import subprocess", entrypoint: "run()",
    version: "1.2", inputSchemaRef: { tenantId: "t1", artifactId: "has space", revisionId: "r1" },
    outputSchemaRef: { tenantId: "t1", artifactId: "x" }, fixtureRefs: [], lifecycle: "trusted",
  };
  for (const [field, value] of Object.entries(cases))
    assert.throws(() => parseToolManifest({ ...manifest, [field]: value }, actions), field);
  assert.throws(() => parseToolManifest({ ...manifest, grants: ["write-internal"] }, actions), "unknown field");
  assert.throws(() => parseToolManifest({ ...manifest, fixtureRefs: [{ ...at("fixtures/x"), tenantId: "t2" }] }, actions), /tenant/);
  assert.throws(() => parseToolManifest({ ...manifest, fixtureRefs: [at("f"), at("f")] }, actions), /duplicate/);
});

test("a skill binds to the exact manifest and to modules inside its package", () => {
  for (const tool of [{ ...skill.tool, version: "1.2.1" }, { ...skill.tool, bundleHash: H("d") }, { ...skill.tool, toolId: "other" }])
    assert.throws(() => parseSkillBundle({ ...skill, tool }, manifest), /exact manifest/);
  for (const modules of [["lms_user_tools.week_outline_evil"], ["lms_user_tools"], []])
    assert.throws(() => parseSkillBundle({ ...skill, modules }, manifest));
  assert.throws(() => parseSkillBundle({ ...skill, instructions: { ...skill.instructions, tenantId: "t2" } }, manifest), /tenant/);
});

test("a cell is admitted only for the current epoch of a ready kernel, with authority from kernel state", () => {
  assert.throws(() => admitPythonCell(kernel, "c", { cell: "1", expectedKernelEpoch: 2 }), /stale kernel epoch/);
  assert.throws(() => admitPythonCell(kernel, "c", { cell: "1", expectedKernelEpoch: 4 }), /stale kernel epoch/);
  assert.throws(() => admitPythonCell(kernel, "c", { cell: "1", expectedKernelEpoch: 3, tenantId: "t2" }));
  for (const status of ["busy", "starting", "destroyed"] as const)
    assert.throws(() => admitPythonCell({ ...kernel, status }, "c", { cell: "1", expectedKernelEpoch: 3 }), /not ready/);
  assert.throws(() => admitPythonCell(kernel, "c", { cell: "é".repeat(PYTHON_MAX_CELL_SOURCE_BYTES / 2 + 1), expectedKernelEpoch: 3 }));
  assert.throws(() => admitPythonCell(kernel, "bad id", { cell: "1", expectedKernelEpoch: 3 }));
});

test("a receipt must answer this cell, and an uncertain end makes the old variables visibly gone", () => {
  const request = admitPythonCell(kernel, "cell-7", { cell: "loop()", expectedKernelEpoch: 3 });
  const base = { ...kernel.scope, cellId: "cell-7", kernelEpoch: 3, nextKernelEpoch: 3, outcome: "completed",
    summary: "", capturedBytes: 0, truncated: false, outputRef: null, auditIds: [] };
  for (const [field, value] of [["cellId", "cell-8"], ["userId", "u2"], ["kernelId", "k2"], ["taskId", "task2"]] as const)
    assert.throws(() => parsePythonCellReceipt(request, { ...base, [field]: value }), new RegExp(`another cell: ${field}`));
  assert.throws(() => parsePythonCellReceipt(request, { ...base, kernelEpoch: 2, nextKernelEpoch: 2 }), /another cell: kernelEpoch/);
  assert.throws(() => parsePythonCellReceipt(request, { ...base, nextKernelEpoch: 4 }));
  for (const outcome of ["timed_out", "cancelled", "kernel_reset"]) {
    assert.throws(() => parsePythonCellReceipt(request, { ...base, outcome }), outcome);
    assert.equal(parsePythonCellReceipt(request, { ...base, outcome, nextKernelEpoch: 4 }).nextKernelEpoch, 4);
  }
  assert.throws(() => parsePythonCellReceipt(request, { ...base, capturedBytes: PYTHON_MAX_CAPTURED_OUTPUT_BYTES + 1 }));
  assert.throws(() => parsePythonCellReceipt(request, { ...base, outputRef: { ...at("out/1"), tenantId: "t2" } }), /tenant/);
  assert.throws(() => parsePythonCellReceipt(request, { ...base, auditIds: ["a1", "a1"] }));
});
