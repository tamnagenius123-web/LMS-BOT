import assert from "node:assert/strict";
import test from "node:test";
import { grantConsent, interruptCapture, openCapture, pauseCapture, startCapture, stopCapture } from "../packages/core/src/capture-session.js";

test("capture starts only after consent, and stop releases the buffer", () => {
  const idle = openCapture();
  assert.throws(() => startCapture(idle), /consent/);
  const recording = startCapture(grantConsent(idle));
  assert.equal(recording.buffered, true);
  const stopped = stopCapture(recording);
  assert.equal(stopped.released, true);
  assert.equal(stopped.buffered, false);
});

test("an interruption discards unacknowledged audio and does not mark the work cancelled", () => {
  const recording = startCapture(grantConsent(openCapture()));
  const paused = pauseCapture(recording);
  const interrupted = interruptCapture(paused);
  assert.equal(interrupted.buffered, false);
  assert.equal(interrupted.acknowledged, false);
  assert.equal(interrupted.state, "consented");
});
