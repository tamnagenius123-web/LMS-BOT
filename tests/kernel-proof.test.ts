import test from "node:test";
import assert from "node:assert/strict";
import { openKernel } from "../packages/core/src/kernel-session.js";
import { readKernelRef, restartKernel, runSourceSkill } from "../packages/core/src/kernel-proof.js";

const source = { tenantId: "tenant-a", artifactId: "source-1", revisionId: "rev-9" };
const approved = new Set(["pkg-1"]);

test("a source skill returns the exact ref and readback survives a restart", () => {
  const ran = runSourceSkill(openKernel("kernel-1"), "cell-1", source, "pkg-1", approved);
  assert.equal(ran.session.status, "ready");
  assert.deepEqual(ran.session.variables, {});
  assert.deepEqual(ran.ref, source);
  restartKernel("kernel-1");
  assert.deepEqual(readKernelRef(ran.ref, "pkg-1", approved), source);
  assert.throws(() => readKernelRef(ran.ref, "pkg-2", approved), /not approved/);
});
