import assert from "node:assert/strict";
import test from "node:test";
import type { PythonKernelScope } from "../packages/contracts/src/python.js";
import {
  DISCOVERY_LIMIT, MODEL_FACING_TOOLS, callSelectedTool, describeTool, discoverTools,
  proposeArtifact, readArtifact, spawnKernel, type SelectedTool,
} from "../packages/core/src/tool-discovery.js";

const scope: PythonKernelScope = {
  tenantId: "tenant-a", userId: "student-1", taskId: "task-1", sessionId: "session-1", kernelId: "kernel-1",
};
const tools: SelectedTool[] = [
  { toolId: "notice.dates", version: "1.0.0", bundleHash: "a".repeat(64), help: "Read notice dates from a course source.", actionIds: ["notice.read"] },
  { toolId: "drive.upload", version: "1.0.0", bundleHash: "b".repeat(64), help: "Upload one recording revision.", actionIds: ["drive.write"] },
  ...Array.from({ length: 10 }, (_, i) => ({
    toolId: `extra.${i}`, version: "1.0.0", bundleHash: "c".repeat(64),
    help: "notice extra filler", actionIds: ["extra.run"],
  })),
];

test("the model-facing surface is python.exec, and discovery returns selected help only", () => {
  assert.deepEqual(MODEL_FACING_TOOLS, ["python.exec"]);
  assert.deepEqual(discoverTools(tools, ""), []);
  const found = discoverTools(tools, "notice");
  assert.ok(found.length <= DISCOVERY_LIMIT);
  assert.ok(found.every(tool => tool.help.includes("notice") || tool.toolId.includes("notice")));
  assert.equal(JSON.stringify(found).includes("inputSchema"), false);
  assert.equal(describeTool(tools, "notice.dates", "1.0.0").actionIds[0], "notice.read");
  assert.throws(() => describeTool(tools, "missing", "1.0.0"), /selected set/);
});

test("a selected action is audited once, and an unlisted action is not dispatched", async () => {
  const seen: string[] = [];
  const dispatch = async (actionId: string) => {
    seen.push(actionId);
    return "audit-9";
  };
  const result = await callSelectedTool(tools, scope, { toolId: "notice.dates", version: "1.0.0", actionId: "notice.read" }, dispatch);
  assert.deepEqual(result, { auditId: "audit-9" });
  assert.deepEqual(seen, ["notice.read"]);
  await assert.rejects(
    callSelectedTool(tools, scope, { toolId: "notice.dates", version: "1.0.0", actionId: "notice.write" }, dispatch),
    /selected tool/,
  );
  assert.deepEqual(seen, ["notice.read"]);
});

test("reads stay in the tenant, proposals stay proposed, and spawn inherits scope without a budget", () => {
  const ref = { tenantId: "tenant-a", artifactId: "recordings/1", revisionId: "r1" };
  assert.deepEqual(readArtifact(scope, ref), ref);
  assert.throws(() => readArtifact(scope, { ...ref, tenantId: "tenant-b" }), /another tenant/);
  assert.deepEqual(proposeArtifact(scope, { tenantId: "tenant-a", artifactId: "drafts/1", lifecycle: "proposed" }),
    { lifecycle: "proposed", artifactId: "drafts/1" });
  assert.throws(() => proposeArtifact(scope, { tenantId: "tenant-a", artifactId: "drafts/1", lifecycle: "active" }), /proposed/);
  const child = spawnKernel(scope, { kernelId: "kernel-2" });
  assert.equal(child.tenantId, scope.tenantId);
  assert.equal(child.userId, scope.userId);
  assert.equal(child.sessionId, scope.sessionId);
  assert.equal(child.kernelId, "kernel-2");
  assert.equal(JSON.stringify(child).includes("budget"), false);
  assert.throws(() => spawnKernel(scope, { kernelId: "kernel-3", budgetUSD: 1 }), /budget/);
  assert.throws(() => spawnKernel(scope, { kernelId: "kernel-3", model: "gpt" }), /model/);
});
