import assert from "node:assert/strict";
import test from "node:test";
import { activatePreset, activePreset, rollbackPreset, seedPresetLog } from "../packages/core/src/retrieval/preset-log.js";
import { defaultStageLimits } from "../packages/core/src/retrieval-operations.js";

const T0 = "2026-12-14T00:00:00Z", T1 = "2026-12-14T01:00:00Z", T2 = "2026-12-14T02:00:00Z", T3 = "2026-12-14T03:00:00Z";
const evaluation = (presetId: string, hash = "h1") => ({ evaluationId: "e-" + presetId, presetId, matchedInputHash: hash,
  recall: 0.9, citationCorrectness: null, wrongCourseRetrieval: 0.2, tokens: 100, costUSD: 0, latencyMs: 10 });
function proposeFrom(log: ReturnType<typeof seedPresetLog>, limits: Record<string, number>, hash = "h1") {
  const base = activePreset(log);
  const proposed = { id: base.profileId + "@r" + (base.revision + 1), revision: base.revision + 1, profileId: base.profileId,
    stageLimits: { ...defaultStageLimits(), ...limits }, rollbackOf: null };
  return { tenantId: "t", basePreset: base, proposedPreset: proposed, evaluation: evaluation(proposed.id, hash) };
}

test("a seeded tenant runs the shipped defaults; a clean, non-regressing proposal activates as the next revision", () => {
  const log = seedPresetLog("rag05", T0);
  assert.deepEqual(activePreset(log).stageLimits, defaultStageLimits());
  const result = activatePreset(log, proposeFrom(log, { "plan.shortlist": 20 }), { matchedInputHash: "h1", regressions: [] }, T1);
  assert.equal(result.status, "activated");
  if (result.status !== "activated") return;
  assert.equal(activePreset(result.log).revision, 2);
  assert.equal(activePreset(result.log).stageLimits["plan.shortlist"], 20);
  assert.deepEqual(result.log.entries.map(e => e.action), ["seed", "activate"]);
  // Append-only: the earlier log value is unchanged and frozen.
  assert.equal(log.entries.length, 1);
  assert.ok(Object.isFrozen(result.log.entries) && Object.isFrozen(activePreset(result.log).stageLimits));
});

test("activation refuses a stale base, a policy refusal, an unmatched evaluation and any regression", () => {
  const log = seedPresetLog("rag05", T0);
  const ok = proposeFrom(log, { "plan.shortlist": 20 });
  const moved = activatePreset(log, ok, { matchedInputHash: "h1", regressions: [] }, T1);
  assert.ok(moved.status === "activated");
  if (moved.status !== "activated") return;
  // Replaying the same proposal after the head moved is refused rather than applied twice.
  assert.deepEqual(activatePreset(moved.log, ok, { matchedInputHash: "h1", regressions: [] }, T2), { status: "refused", reason: "stale_base" });
  assert.deepEqual(activatePreset(log, proposeFrom(log, { "eligibility.includeDeleted": 1 }), { matchedInputHash: "h1", regressions: [] }, T1),
    { status: "refused", reason: "authority_change" });
  assert.deepEqual(activatePreset(log, ok, { matchedInputHash: "other", regressions: [] }, T1), { status: "refused", reason: "unmatched_evaluation" });
  assert.deepEqual(activatePreset(log, ok, { matchedInputHash: "h1", regressions: ["support survival fell"] }, T1),
    { status: "refused", reason: "regression", regressions: ["support survival fell"] });
});

test("rollback restores an earlier preset as a new revision that names it, and the trail keeps every step", () => {
  const seeded = seedPresetLog("rag05", T0);
  const a = activatePreset(seeded, proposeFrom(seeded, { "plan.shortlist": 20 }), { matchedInputHash: "h1", regressions: [] }, T1);
  assert.ok(a.status === "activated");
  if (a.status !== "activated") return;
  const back = rollbackPreset(a.log, "rag05@r1", T2);
  assert.equal(back.status, "rolled_back");
  if (back.status !== "rolled_back") return;
  const head = activePreset(back.log);
  assert.deepEqual([head.revision, head.rollbackOf, head.stageLimits], [3, "rag05@r1", defaultStageLimits()]);
  assert.deepEqual(back.log.entries.map(e => [e.action, e.preset.id]), [["seed", "rag05@r1"], ["activate", "rag05@r2"], ["rollback", "rag05@r3"]]);
  assert.deepEqual(rollbackPreset(back.log, "rag05@r1", T3), { status: "refused", reason: "already_active" });
  assert.deepEqual(rollbackPreset(back.log, "nope", T3), { status: "refused", reason: "unknown_preset" });
  // Tuning resumes from the rolled-back head as an ordinary next revision.
  assert.equal(activatePreset(back.log, proposeFrom(back.log, { "plan.shortlist": 16 }), { matchedInputHash: "h1", regressions: [] }, T3).status,
    "activated");
});
