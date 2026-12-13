import assert from "node:assert/strict";
import test from "node:test";
import { admitRetry, reconcileEffect, type EffectAttempt } from "../packages/core/src/effect-retry.js";

const uncertain: EffectAttempt = {
  idempotencyKey: "send-1", digest: "body-a", kind: "external-effect", status: "uncertain",
};

test("a transport failure can run again, and the same success replays", () => {
  const failed: EffectAttempt = { idempotencyKey: "post-1", digest: "req-a", kind: "transport", status: "failed" };
  assert.equal(admitRetry([failed], { idempotencyKey: "post-1", digest: "req-a", kind: "transport" }), "run");
  const done: EffectAttempt = { ...failed, status: "succeeded" };
  assert.equal(admitRetry([done], { idempotencyKey: "post-1", digest: "req-a", kind: "transport" }), "replay");
  assert.throws(() => admitRetry([done], { idempotencyKey: "post-1", digest: "req-b", kind: "transport" }), /different work/);
});

test("an uncertain external effect is reconciled before another try", () => {
  assert.throws(() => admitRetry([uncertain], { idempotencyKey: "send-1", digest: "body-a", kind: "external-effect" }), /reconcile/);
  const known = reconcileEffect(uncertain, "failed");
  assert.equal(known.status, "failed");
  assert.equal(admitRetry([known], { idempotencyKey: "send-1", digest: "body-a", kind: "external-effect" }), "run");
  assert.throws(() => reconcileEffect({ ...uncertain, kind: "transport", status: "failed" }, "failed"), /uncertain external/);
});
