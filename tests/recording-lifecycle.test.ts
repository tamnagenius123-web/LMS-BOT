import assert from "node:assert/strict";
import test from "node:test";
import { transitionRecording } from "../packages/core/src/recording-lifecycle.js";
const initial = { tenantId: "t", sessionId: "s", revision: 0, phase: "recording" as const, lastChunkIndex: 0, pendingChunkIndexes: [1], updatedAt: "2026-11-30T00:00:00Z" };
test("connection loss is unknown, not proof of termination", () => {
  const r = transitionRecording(initial, { kind: "connection_lost" }, 0);
  assert.equal(r.status, "transitioned");
  if (r.status === "transitioned") assert.equal(r.state.phase, "unknown");
});
test("unknown session requires reconciliation before resume/stop", () => {
  const unknown = { ...initial, phase: "unknown" as const };
  assert.deepEqual(transitionRecording(unknown, { kind: "resume" }, 0), { status: "refused", reason: "reconciliation_required" });
});
test("connection loss cannot un-complete a terminal session", () => {
  const completed = { ...initial, phase: "completed" as const };
  assert.deepEqual(transitionRecording(completed, { kind: "connection_lost" }, 0), { status: "refused", reason: "illegal_transition" });
  const failed = { ...initial, phase: "failed" as const };
  assert.deepEqual(transitionRecording(failed, { kind: "connection_lost" }, 0), { status: "refused", reason: "illegal_transition" });
});
