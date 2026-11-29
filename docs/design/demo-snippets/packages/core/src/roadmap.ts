/** Roadmap events trigger a fresh API read, never blind webhook-delta replay.
 * The caller validates JSON against roadmap/units.schema.json, verifies workflow
 * identity/report provenance for the intended main-target PR, and persists mutations
 * with revision compare-and-swap. Retargeting is handled by that trusted adapter.
 * Sequence numbers are allocated before reads by the roadmap updater, not by GitHub.
 * This module observes work; it neither merges PRs nor creates another merge gate.
 */
export const UNIT_STATES = ["unclaimed", "claimed", "pr_open", "ci_running", "merged",
  "blocked_source", "blocked_authorization"] as const;
export type UnitState = typeof UNIT_STATES[number];
export type CheckName = "ci" | "policy";
export type CheckConclusion = "success" | "failure" | "cancelled" | "timed_out" |
  "neutral" | "skipped" | "action_required" | "stale";
export type CheckState = "missing" | "queued" | "in_progress" | CheckConclusion;
export interface CheckedInput {
  readonly head_sha: string;
  readonly base_sha: string; // base actually evaluated; retained as provenance
  readonly body_hash: string | null;
}
export interface CheckRun {
  readonly name: CheckName;
  readonly workflow_path: string;
  readonly run_id: number;
  readonly run_number: number;
  readonly attempt: number;
  readonly requested_head_sha: string;
  readonly status: "queued" | "in_progress" | "completed";
  readonly conclusion: CheckConclusion | null;
  // A verified report, NOT workflow_run.head_sha (policy runs on the base).
  readonly evaluated_input: CheckedInput | null;
}
export interface PullRequestSnapshot {
  readonly number: number;
  readonly unit_id: string;
  readonly status: "open" | "closed" | "merged";
  readonly head_sha: string;
  readonly base_sha: string; // observed target tip; ordinary main advances are advisory
  readonly body_hash: string;
  readonly clean_merge: boolean | null; // unknown is not a clean-merge result
  readonly checks: readonly CheckRun[];
}
export interface Observation {
  readonly sequence: number;
  readonly pr: PullRequestSnapshot | null;
}
export interface ManualBlock {
  readonly state: "blocked_source" | "blocked_authorization";
  readonly reason: string;
}
export interface RoadmapUnit {
  readonly unit_id: string;
  readonly title: string;
  readonly predecessors: readonly string[];
  readonly lane: string;
  readonly state: UnitState;
  readonly claim: { readonly owner: string } | null;
  readonly block: ManualBlock | null;
  readonly observation: Observation;
}
export interface Roadmap {
  readonly $schema?: string;
  readonly schema_version: 1;
  readonly revision: number;
  readonly source: string;
  readonly units: readonly RoadmapUnit[];
}
const ID = /^[A-Z][A-Za-z0-9]*(?:\.[0-9]+)*$/;
const SHA = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const HASH = /^[a-f0-9]{64}$/;
function requireCondition(ok: boolean, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
function positive(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}
export function parseUnitId(body: string): string {
  const sections = body.split(/^## Unit ID[ \t]*\r?$/m);
  requireCondition(sections.length === 2, "Exactly one ## Unit ID section is required");
  const id = sections[1]!.split(/^#{1,2}[ \t]+/m)[0]!.trim();
  requireCondition(ID.test(id), "Unit ID section must contain one exact ID");
  return id;
}
function latestCheck(pr: PullRequestSnapshot, name: CheckName): CheckRun | undefined {
  return pr.checks.filter(check => check.name === name &&
    check.workflow_path === `.github/workflows/${name}.yml` &&
    check.requested_head_sha === pr.head_sha)
    .sort((a, b) => b.run_number - a.run_number || b.attempt - a.attempt)[0];
}
export function checkState(pr: PullRequestSnapshot, name: CheckName): CheckState {
  const run = latestCheck(pr, name);
  if (!run) return "missing";
  if (run.status !== "completed") return run.status;
  const input = run.evaluated_input;
  // An advancing main tip does not create the rejected up-to-date-branch gate.
  if (!input || input.head_sha !== pr.head_sha || !SHA.test(input.base_sha) ||
    (name === "policy" && input.body_hash !== pr.body_hash)) return "stale";
  return run.conclusion ?? "stale";
}
export function mergeReadiness(pr: PullRequestSnapshot): {
  readonly eligible: boolean; readonly ci: CheckState; readonly policy: CheckState;
} {
  const ci = checkState(pr, "ci");
  const policy = checkState(pr, "policy");
  return { eligible: pr.status === "open" && pr.clean_merge === true &&
    ci === "success" && policy === "success", ci, policy };
}
export function deriveState(unit: RoadmapUnit): UnitState {
  const pr = unit.observation.pr;
  if (pr?.status === "merged") return "merged"; // observed fact, never inferred from green
  if (unit.block) return unit.block.state;
  if (pr?.status === "open") {
    const running = (["ci", "policy"] as const).some(name =>
      ["queued", "in_progress"].includes(checkState(pr, name)));
    return running ? "ci_running" : "pr_open"; // green is an annotation, not a new state
  }
  return unit.claim ? "claimed" : "unclaimed";
}
/** Semantic validation complements JSON Schema: graph, state, and duplicate-run checks. */
export function validateRoadmap(doc: Roadmap): void {
  requireCondition(doc.schema_version === 1 && Number.isSafeInteger(doc.revision) &&
    doc.revision >= 0 && doc.source.trim().length > 0 && doc.units.length > 0, "Invalid roadmap header");
  const nodes = new Map(doc.units.map(unit => [unit.unit_id, unit]));
  requireCondition(nodes.size === doc.units.length, "Duplicate unit ID");
  for (const unit of doc.units) {
    requireCondition(ID.test(unit.unit_id) && unit.title.trim().length > 0 &&
      unit.lane.trim().length > 0, "Invalid unit definition");
    requireCondition(new Set(unit.predecessors).size === unit.predecessors.length &&
      unit.predecessors.every(id => nodes.has(id)), "Duplicate or missing predecessor");
    requireCondition(Number.isSafeInteger(unit.observation.sequence) &&
      unit.observation.sequence >= 0, "Invalid observation sequence");
    requireCondition(!unit.claim || unit.claim.owner.trim().length > 0, "Empty claimant");
    requireCondition(!unit.block || unit.block.reason.trim().length > 0, "Empty block reason");
    const pr = unit.observation.pr;
    if (pr) {
      requireCondition(pr.unit_id === unit.unit_id && positive(pr.number) &&
        SHA.test(pr.head_sha) && SHA.test(pr.base_sha) && HASH.test(pr.body_hash),
      "Invalid PR identity/input");
      const seen = new Set<string>();
      for (const run of pr.checks) {
        const key = `${run.workflow_path}:${run.name}:${run.run_number}:${run.attempt}`;
        requireCondition(!seen.has(key) && positive(run.run_id) &&
          positive(run.run_number) && positive(run.attempt) && SHA.test(run.requested_head_sha),
        "Invalid or duplicate check observation");
        seen.add(key);
      }
    }
    requireCondition(unit.state === deriveState(unit), `State drift for ${unit.unit_id}`);
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function visit(id: string): void {
    requireCondition(!visiting.has(id), "Roadmap dependency cycle");
    if (visited.has(id)) return;
    visiting.add(id);
    for (const predecessor of nodes.get(id)!.predecessors) visit(predecessor);
    visiting.delete(id);
    visited.add(id);
  }
  for (const id of nodes.keys()) visit(id);
}
export function readyUnits(doc: Roadmap): readonly string[] {
  validateRoadmap(doc);
  const merged = new Set(doc.units.filter(unit => unit.state === "merged").map(unit => unit.unit_id));
  return doc.units.filter(unit => unit.state === "unclaimed" &&
    unit.predecessors.every(id => merged.has(id))).map(unit => unit.unit_id);
}
function mutate(doc: Roadmap, id: string, expectedRevision: number,
  change: (unit: RoadmapUnit) => RoadmapUnit): Roadmap {
  validateRoadmap(doc);
  requireCondition(doc.revision === expectedRevision, "Roadmap revision conflict; reread and retry");
  const unit = doc.units.find(candidate => candidate.unit_id === id);
  requireCondition(!!unit, `Unknown unit ${id}`);
  const changed = change(unit);
  if (changed === unit) return doc;
  const next = { ...changed, state: deriveState(changed) };
  const result = { ...doc, revision: doc.revision + 1,
    units: doc.units.map(candidate => candidate.unit_id === id ? next : candidate) };
  validateRoadmap(result);
  return result;
}
export function claimUnit(doc: Roadmap, id: string, owner: string, expectedRevision: number): Roadmap {
  return mutate(doc, id, expectedRevision, unit => {
    requireCondition(owner.trim().length > 0 && readyUnits(doc).includes(id),
      "Claim requires ready + unclaimed");
    return { ...unit, claim: { owner } };
  });
}
export function releaseClaim(doc: Roadmap, id: string, owner: string, expectedRevision: number): Roadmap {
  return mutate(doc, id, expectedRevision, unit => {
    requireCondition(unit.claim?.owner === owner && unit.state !== "merged" &&
      unit.observation.pr?.status !== "open", "Cannot release this claim");
    return { ...unit, claim: null };
  });
}
export function setBlock(doc: Roadmap, id: string, block: ManualBlock | null,
  expectedRevision: number): Roadmap {
  return mutate(doc, id, expectedRevision, unit => {
    requireCondition(unit.state !== "merged", "A merged unit needs a new corrective unit");
    return { ...unit, block };
  });
}
export function observe(doc: Roadmap, id: string, observation: Observation,
  expectedRevision: number): Roadmap {
  return mutate(doc, id, expectedRevision, unit => {
    if (observation.sequence <= unit.observation.sequence) return unit;
    const old = unit.observation.pr;
    // Merged is terminal even if a delayed close/reopen notification arrives later.
    if (old?.status === "merged" && (observation.pr?.number !== old.number ||
      observation.pr.status !== "merged")) return unit;
    requireCondition(!(old?.status === "open" && observation.pr &&
      old.number !== observation.pr.number), "Unit already has a different open PR");
    return { ...unit, observation };
  });
}
export function unitNotes(unit: RoadmapUnit): readonly string[] {
  const pr = unit.observation.pr;
  const notes: string[] = [];
  if (pr && !unit.claim) notes.push("PR observed without a recorded claim");
  if (pr) for (const name of ["ci", "policy"] as const) {
    const input = latestCheck(pr, name)?.evaluated_input;
    if (input && SHA.test(input.base_sha) && input.base_sha !== pr.base_sha) {
      notes.push(`${name} tested base ${input.base_sha}; current tip ${pr.base_sha} (advisory only)`);
    }
  }
  if (pr?.status === "merged" && (checkState(pr, "ci") !== "success" ||
    checkState(pr, "policy") !== "success")) {
    notes.push("Merge observed; current-head/body green evidence not reconstructed");
  }
  return notes;
}
export function renderGraph(doc: Roadmap): string {
  const ready = new Set(readyUnits(doc));
  const indexes = new Map(doc.units.map((unit, index) => [unit.unit_id, index]));
  const lines = ["flowchart TD"];
  doc.units.forEach((unit, index) => {
    const pr = unit.observation.pr;
    const checks = pr ? `; ci=${checkState(pr, "ci")}; policy=${checkState(pr, "policy")}` : "";
    lines.push(`  n${index}["${unit.unit_id}: ${unit.state}${ready.has(unit.unit_id) ? " (ready)" : ""}${checks}"]`);
    for (const predecessor of unit.predecessors) lines.push(`  n${indexes.get(predecessor)!} --> n${index}`);
  });
  return `${lines.join("\n")}\n`;
}
/** Only the graph workflow uses this guard. It is NEVER a code-CI path filter.
 * Generated state may change; definitions, claims and manual blocks may not.
 * The baseline skip token is a narrowly disclosed spec exception, not permission
 * to skip runtime/code CI or to perform a write from this pure module.
 */
export function isGeneratedOnlyWriteback(input: {
  readonly actor: string; readonly botActor: string; readonly changedPaths: readonly string[];
  readonly before: Roadmap; readonly after: Roadmap;
}): boolean {
  if (input.actor !== input.botActor || !input.changedPaths.length ||
    input.changedPaths.some(path => !["roadmap/units.json", "roadmap/graph.mmd"].includes(path))) return false;
  validateRoadmap(input.before);
  validateRoadmap(input.after);
  const authored = (doc: Roadmap): string => JSON.stringify({
    $schema: doc.$schema, schema_version: doc.schema_version, source: doc.source,
    units: doc.units.map(({ state: _state, observation: _observation, ...definition }) => definition)
  });
  return authored(input.before) === authored(input.after);
}
export function generatedWritebackMessage(input: Parameters<typeof isGeneratedOnlyWriteback>[0]): string {
  requireCondition(isGeneratedOnlyWriteback(input), "Refuse CI skip for non-generated changes");
  return "chore(roadmap): regenerate [skip ci]";
}
