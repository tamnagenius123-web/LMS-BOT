import assert from "node:assert/strict";
import test from "node:test";
import type { PythonKernelScope } from "../packages/contracts/src/python.js";
import { bridgePythonExternalCall, type PythonExternalCall } from "../packages/core/src/python-bridge.js";

const scope: PythonKernelScope = {
  tenantId: "tenant-a", userId: "student-1", taskId: "task-1", sessionId: "session-1", kernelId: "kernel-1",
};

const call = (over: Partial<PythonExternalCall> = {}): PythonExternalCall => ({
  tenantId: scope.tenantId, userId: scope.userId, sessionId: scope.sessionId,
  actionId: "drive.read", egressUrl: null, filesystemPath: null, ...over,
});

const spy = () => {
  const seen: string[] = [];
  const dispatch = async (actionId: string, bound: PythonKernelScope): Promise<string> => {
    seen.push(`${bound.tenantId}:${bound.userId}:${actionId}`);
    return "audit-1";
  };
  return { seen, dispatch };
};

test("a scoped action is dispatched once through the gateway under the kernel identity", async () => {
  const { seen, dispatch } = spy();
  const result = await bridgePythonExternalCall(scope, call(), dispatch);
  assert.deepEqual(result, { dispatched: true, reason: null, auditId: "audit-1" });
  assert.deepEqual(seen, ["tenant-a:student-1:drive.read"]);
});

test("a cross-user call, a forged session, direct egress, or a host path causes zero dispatch", async () => {
  const cases: [Partial<PythonExternalCall>, string][] = [
    [{ userId: "student-2" }, "cross_user"],
    [{ tenantId: "tenant-b" }, "cross_user"],
    [{ sessionId: "session-forged" }, "forged_identity"],
    [{ egressUrl: "https://example.test/hook" }, "denied_egress"],
    [{ filesystemPath: "/tmp/browser-profile/Cookies" }, "shared_filesystem"],
  ];
  for (const [over, reason] of cases) {
    const { seen, dispatch } = spy();
    const result = await bridgePythonExternalCall(scope, call(over), dispatch);
    assert.equal(result.dispatched, false, reason);
    if (!result.dispatched) assert.equal(result.reason, reason);
    assert.deepEqual(seen, [], reason);
  }
});
