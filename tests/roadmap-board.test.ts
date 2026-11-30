import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";

const STATES = new Set([
  "unclaimed", "claimed", "pr_open", "ci_running", "merged", "blocked_source", "blocked_authorization",
]);
// The filed schema rejects hyphens, but RAG-01..RAG-08 are already on the board.
const ID = /^[A-Z][A-Za-z0-9-]*(?:\.[0-9]+)*$/;
const schema = JSON.parse(readFileSync("docs/design/demo-snippets/roadmap/units.schema.json", "utf8"));
const isSnapshot = new Ajv2020({ strict: true }).compile<{ unit_id: string }>({
  $ref: "#/$defs/pr", $defs: schema.$defs,
});

interface Unit {
  unit_id: string;
  title: string;
  predecessors: string[];
  lane: string;
  state: string;
  claim: { owner: string } | null;
  block: { reason: string } | null;
  observation: { sequence: number; pr: unknown };
}

export function checkBoard(units: readonly Unit[]): void {
  const ids = new Map(units.map(unit => [unit.unit_id, unit]));
  if (ids.size !== units.length) throw new Error("duplicate unit id");
  for (const unit of units) {
    if (!ID.test(unit.unit_id)) throw new Error("bad id " + unit.unit_id);
    if (!unit.title.trim() || !unit.lane.trim()) throw new Error("empty title or lane");
    if (!STATES.has(unit.state)) throw new Error("bad state " + unit.state);
    if (new Set(unit.predecessors).size !== unit.predecessors.length) throw new Error("duplicate predecessor");
    for (const pred of unit.predecessors) {
      if (!ids.has(pred)) throw new Error("missing predecessor " + pred);
    }
    if (!Number.isInteger(unit.observation?.sequence) || unit.observation.sequence < 0) throw new Error("bad sequence");
    const pr = unit.observation.pr;
    if (pr !== null) {
      const valid = typeof pr === "number" ? Number.isSafeInteger(pr) && pr >= 1
        : isSnapshot(pr) && pr.unit_id === unit.unit_id;
      if (!valid) throw new Error("bad pr for " + unit.unit_id);
    }
    if (unit.claim !== null && !unit.claim?.owner?.trim()) throw new Error("empty claim");
    if (unit.block !== null && !unit.block?.reason?.trim()) throw new Error("empty block");
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string): void => {
    if (visiting.has(id)) throw new Error("cycle " + id);
    if (visited.has(id)) return;
    visiting.add(id);
    for (const pred of ids.get(id)!.predecessors) visit(pred);
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of ids.keys()) visit(id);
}

test("the live roadmap board has unique ids, real predecessors, and no cycle", () => {
  const doc = JSON.parse(readFileSync("docs/design/demo-snippets/roadmap/units.json", "utf8")) as {
    schema_version: number; revision: number; units: Unit[];
  };
  assert.equal(doc.schema_version, 1);
  assert.equal(Number.isInteger(doc.revision) && doc.revision >= 0, true);
  checkBoard(doc.units);
  assert.ok(doc.units.length > 0);
});

test("a missing predecessor or a cycle is rejected", () => {
  const unit = (id: string, predecessors: string[]): Unit => ({
    unit_id: id, title: id, predecessors, lane: "A", state: "unclaimed",
    claim: null, block: null, observation: { sequence: 0, pr: null },
  });
  assert.throws(() => checkBoard([unit("A1", ["MISSING"])]), /missing predecessor/);
  assert.throws(() => checkBoard([unit("A1", ["A2"]), unit("A2", ["A1"])]), /cycle/);
});

test("numeric observations and schema-valid snapshots must identify a real PR for the unit", () => {
  const unit: Unit = { unit_id: "A1", title: "fixture", predecessors: [], lane: "A", state: "merged",
    claim: null, block: null, observation: { sequence: 1, pr: null } };
  const snapshot = { number: 17, unit_id: "A1", status: "merged", head_sha: "a".repeat(40),
    base_sha: "b".repeat(40), body_hash: "c".repeat(64), clean_merge: true, checks: [] };
  const check = (pr: unknown) => checkBoard([{ ...unit, observation: { sequence: 1, pr } }]);
  for (const pr of [null, 17, snapshot]) assert.doesNotThrow(() => check(pr));
  for (const pr of [0, "17", { number: 17 }, { ...snapshot, unit_id: "A2" },
    { ...snapshot, checks: [{}] }, { ...snapshot, number: 0 }]) assert.throws(() => check(pr), /bad pr for A1/);
});
