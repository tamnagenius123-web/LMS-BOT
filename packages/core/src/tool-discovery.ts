import type { ArtifactRef } from "../../contracts/src/artifacts.js";
import type { PythonKernelScope } from "../../contracts/src/python.js";
import { bridgePythonExternalCall } from "./python-bridge.js";

// Bounded tool discovery (PK04.2). The model sees python.exec only.
// Inside the kernel, discover returns a short selected list, describe
// returns one tool, and call reaches the gateway so the audit exists.
// Spawn inherits the kernel scope and cannot name a model or a budget.

export const MODEL_FACING_TOOLS = ["python.exec"] as const;
export const DISCOVERY_LIMIT = 8;

export interface SelectedTool {
  toolId: string;
  version: string;
  bundleHash: string;
  help: string;
  actionIds: readonly string[];
}

const termsOf = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(term => term.length > 0);

export function discoverTools(tools: readonly SelectedTool[], query: string): SelectedTool[] {
  const terms = termsOf(query);
  if (!terms.length) return [];
  return tools.filter(tool => {
    const hay = `${tool.toolId} ${tool.help}`.toLowerCase();
    return terms.every(term => hay.includes(term));
  }).slice(0, DISCOVERY_LIMIT);
}

export function describeTool(tools: readonly SelectedTool[], toolId: string, version: string): SelectedTool {
  const found = tools.find(tool => tool.toolId === toolId && tool.version === version);
  if (!found) throw new Error("tool is not in the selected set");
  return found;
}

export async function callSelectedTool(
  tools: readonly SelectedTool[],
  scope: PythonKernelScope,
  request: { toolId: string; version: string; actionId: string },
  dispatch: (actionId: string, scope: PythonKernelScope) => Promise<string>,
): Promise<{ auditId: string }> {
  const tool = describeTool(tools, request.toolId, request.version);
  if (!tool.actionIds.includes(request.actionId)) throw new Error("action is not in the selected tool");
  const result = await bridgePythonExternalCall(scope, {
    tenantId: scope.tenantId, userId: scope.userId, sessionId: scope.sessionId,
    actionId: request.actionId, egressUrl: null, filesystemPath: null,
  }, dispatch);
  if (!result.dispatched || !result.auditId) throw new Error("gateway did not audit the call");
  return { auditId: result.auditId };
}

export function readArtifact(scope: PythonKernelScope, ref: ArtifactRef): ArtifactRef {
  if (ref.tenantId !== scope.tenantId) throw new Error("artifact belongs to another tenant");
  return { tenantId: ref.tenantId, artifactId: ref.artifactId, revisionId: ref.revisionId };
}

export function proposeArtifact(
  scope: PythonKernelScope,
  proposal: { tenantId: string; artifactId: string; lifecycle: string },
): { lifecycle: "proposed"; artifactId: string } {
  if (proposal.tenantId !== scope.tenantId) throw new Error("artifact belongs to another tenant");
  if (proposal.lifecycle !== "proposed") throw new Error("a runtime proposal stays proposed");
  return { lifecycle: "proposed", artifactId: proposal.artifactId };
}

const SPAWN_FORBIDDEN = new Set(["model", "provider", "effort", "budgetUSD", "budget"]);

export function spawnKernel(scope: PythonKernelScope, request: { kernelId: string } & Record<string, unknown>): PythonKernelScope {
  for (const key of Object.keys(request)) {
    if (SPAWN_FORBIDDEN.has(key)) throw new Error("spawn cannot choose a model or a budget");
  }
  if (typeof request.kernelId !== "string" || !request.kernelId.trim() || request.kernelId === scope.kernelId)
    throw new Error("spawn needs its own kernel id");
  return {
    tenantId: scope.tenantId, userId: scope.userId, taskId: scope.taskId,
    sessionId: scope.sessionId, kernelId: request.kernelId,
  };
}
