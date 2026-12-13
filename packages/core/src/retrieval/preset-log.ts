import type { RetrievalPreset, RetrievalTuningProposal, TuningDecision } from "../../../contracts/src/retrieval-operations.js";
import { admitRetrievalTuning, defaultStageLimits } from "../retrieval-operations.js";

// RAG-08 activation and rollback: an append-only log of preset revisions with one head. Nothing is ever edited or
// removed; every change, including a rollback, is a new entry with the next revision number. A proposal activates
// only when it is based on the current head, the admission policy accepts it, its evaluation is the matched-input
// one, and that matched comparison found no regression. A rollback restores an earlier preset's limits as a new
// revision whose rollbackOf names the restored preset, so the trail of what ran when stays complete.

export interface PresetLogEntry {
  readonly action: "seed" | "activate" | "rollback";
  readonly preset: RetrievalPreset;
  readonly at: string;
  /** For an activation: the matched-input evaluation it was admitted on. */
  readonly matchedInputHash?: string;
}
export interface PresetLog { readonly entries: readonly PresetLogEntry[] }
export type ActivationRefusal = Extract<TuningDecision, { status: "refused" }>["reason"]
  | "stale_base" | "unmatched_evaluation" | "regression";
export type ActivationResult =
  | { readonly status: "activated"; readonly log: PresetLog }
  | { readonly status: "refused"; readonly reason: ActivationRefusal; readonly regressions?: readonly string[] };
export type RollbackResult =
  | { readonly status: "rolled_back"; readonly log: PresetLog }
  | { readonly status: "refused"; readonly reason: "unknown_preset" | "already_active" };

const freeze = (entries: PresetLogEntry[]): PresetLog => Object.freeze({ entries: Object.freeze(entries) });
const sameLimits = (a: RetrievalPreset, b: RetrievalPreset) =>
  JSON.stringify(Object.entries(a.stageLimits).sort()) === JSON.stringify(Object.entries(b.stageLimits).sort());

/** Revision 1 holds the shipped defaults, so an untouched tenant runs exactly the released retrieval. */
export function seedPresetLog(profileId: string, at: string): PresetLog {
  return freeze([{ action: "seed", at,
    preset: Object.freeze({ id: profileId + "@r1", revision: 1, profileId, stageLimits: Object.freeze(defaultStageLimits()), rollbackOf: null }) }]);
}

export function activePreset(log: PresetLog): RetrievalPreset {
  const head = log.entries.at(-1);
  if (!head) throw new Error("empty preset log");
  return head.preset;
}

export function activatePreset(log: PresetLog, proposal: RetrievalTuningProposal,
  comparison: { readonly matchedInputHash: string; readonly regressions: readonly string[] }, at: string): ActivationResult {
  const head = activePreset(log);
  if (proposal.basePreset.id !== head.id || proposal.basePreset.revision !== head.revision || !sameLimits(proposal.basePreset, head))
    return { status: "refused", reason: "stale_base" };
  const decision = admitRetrievalTuning(proposal);
  if (decision.status === "refused") return { status: "refused", reason: decision.reason };
  if (comparison.matchedInputHash !== proposal.evaluation.matchedInputHash) return { status: "refused", reason: "unmatched_evaluation" };
  if (comparison.regressions.length) return { status: "refused", reason: "regression", regressions: [...comparison.regressions] };
  const preset = Object.freeze({ ...decision.preset, stageLimits: Object.freeze({ ...decision.preset.stageLimits }) });
  return { status: "activated", log: freeze([...log.entries, { action: "activate", preset, at, matchedInputHash: comparison.matchedInputHash }]) };
}

export function rollbackPreset(log: PresetLog, toPresetId: string, at: string): RollbackResult {
  const head = activePreset(log);
  const target = log.entries.find(e => e.preset.id === toPresetId)?.preset;
  if (!target) return { status: "refused", reason: "unknown_preset" };
  if (sameLimits(target, head)) return { status: "refused", reason: "already_active" };
  const revision = head.revision + 1;
  const preset = Object.freeze({ id: head.profileId + "@r" + revision, revision, profileId: head.profileId,
    stageLimits: Object.freeze({ ...target.stageLimits }), rollbackOf: target.id });
  return { status: "rolled_back", log: freeze([...log.entries, { action: "rollback", preset, at }]) };
}
