import assert from "node:assert/strict";
import test from "node:test";
import { beginCell, finishCell, openKernel } from "../packages/core/src/kernel-session.js";

test("variables persist across cells and the artifact is only a ref", () => {
  const opened = openKernel("kernel-1");
  const running = beginCell(opened, "cell-1");
  assert.throws(() => beginCell(running, "cell-2"), /not ready/);
  const first = finishCell(running, "cell-1", { answer: "4" }, {
    tenantId: "tenant-a", artifactId: "plot", revisionId: "r1",
  });
  assert.equal(first.artifact?.artifactId, "plot");
  assert.equal(JSON.stringify(first.session).includes("png"), false);
  const second = finishCell(beginCell(first.session, "cell-2"), "cell-2", { answer: "5" }, null);
  assert.equal(second.session.variables.answer, "5");
  assert.equal(second.session.status, "ready");
});

test("a finished cell cannot be finished again", () => {
  const running = beginCell(openKernel("kernel-1"), "cell-1");
  const done = finishCell(running, "cell-1", {}, null);
  assert.throws(() => finishCell(done.session, "cell-1", {}, null), /not the running cell/);
});
