import assert from "node:assert/strict";
import test from "node:test";
import { advanceContainer, startContainer } from "../packages/core/src/kernel-container.js";

const pin = "sha256:" + "ab".repeat(32);

test("a container starts only on the pinned image and can become ready", () => {
  const started = startContainer("kernel-1", pin, pin);
  assert.equal(started.status, "starting");
  assert.equal(started.imageDigest, pin);
  const ready = advanceContainer(started, "ready");
  assert.equal(ready.status, "ready");
  assert.equal(advanceContainer(ready, "stopped").status, "stopped");
});

test("a different image and a destroyed container are refused", () => {
  const other = "sha256:" + "cd".repeat(32);
  assert.throws(() => startContainer("kernel-1", pin, other), /pin/);
  const destroyed = advanceContainer(advanceContainer(startContainer("kernel-1", pin, pin), "ready"), "destroyed");
  assert.throws(() => advanceContainer(destroyed, "starting"), /destroyed/);
});
