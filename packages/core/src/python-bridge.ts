import type { PythonKernelScope } from "../../contracts/src/python.js";

// Trusted external-tool bridge (PK03). Python reaches the network only
// when this gate calls the action gateway. A mismatched user, a session
// that is not the kernel's, a direct URL, or a host filesystem path
// produces no dispatch.

export type PythonBridgeRefusal = "cross_user" | "forged_identity" | "denied_egress" | "shared_filesystem";

export interface PythonExternalCall {
  tenantId: string;
  userId: string;
  sessionId: string;
  actionId: string;
  egressUrl: string | null;
  filesystemPath: string | null;
}

export type PythonBridgeResult =
  | { dispatched: false; reason: PythonBridgeRefusal; auditId: null }
  | { dispatched: true; reason: null; auditId: string };

const refuse = (reason: PythonBridgeRefusal): PythonBridgeResult =>
  ({ dispatched: false, reason, auditId: null });

export async function bridgePythonExternalCall(
  scope: PythonKernelScope,
  call: PythonExternalCall,
  dispatch: (actionId: string, scope: PythonKernelScope) => Promise<string>,
): Promise<PythonBridgeResult> {
  if (call.tenantId !== scope.tenantId || call.userId !== scope.userId) return refuse("cross_user");
  if (call.sessionId !== scope.sessionId) return refuse("forged_identity");
  if (call.egressUrl !== null) return refuse("denied_egress");
  if (call.filesystemPath !== null) return refuse("shared_filesystem");
  const auditId = await dispatch(call.actionId, scope);
  return { dispatched: true, reason: null, auditId };
}
