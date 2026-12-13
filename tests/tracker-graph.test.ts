import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { computeCriticality } from "../tools/tracker/src/criticality.js";
import { allDescendants, buildGraph, computeFrontier, expectedFinish, longestPaths, TrackerGraphError } from "../tools/tracker/src/graph.js";
import type { Board, Estimate } from "../tools/tracker/src/types.js";

// expectedFinish takes the PERT mean as a parameter; the test supplies
// its own so this file does not depend on the Algorithm F module.
const pertMean = (e: Estimate): number => (e.optimistic + 4 * e.mostLikely + e.pessimistic) / 6;

// Real board snapshot (trimmed): revision 170, 220 units, measured
// 2026-11-30 from docs/design/demo-snippets/roadmap/units.json.
const board = JSON.parse(
  readFileSync(new URL("./tracker-fixtures/board-snapshot.json", import.meta.url), "utf8"),
) as Board;

test("real board: revision and state counts match the measured snapshot", () => {
  assert.equal(board.revision, 170);
  assert.equal(board.units.length, 220);
  const byState = new Map<string, number>();
  for (const u of board.units) byState.set(u.state, (byState.get(u.state) ?? 0) + 1);
  assert.equal(byState.get("merged"), 108);
  assert.equal(byState.get("blocked_source"), 9);
  assert.equal(byState.get("claimed"), 9);
});

test("real board: frontier ready set is exactly the unclaimed units with all predecessors merged", () => {
  const graph = buildGraph(board);
  assert.deepEqual(graph.integrityIssues, []);
  const frontier = computeFrontier(graph);
  assert.equal(frontier.blockedSource.length, 9);
  assert.equal(frontier.ready.length, 14);
  const units = new Map(board.units.map((u) => [u.unit_id, u]));
  for (const id of frontier.ready) {
    const unit = units.get(id);
    assert.ok(unit);
    assert.equal(unit.state, "unclaimed");
    assert.equal(unit.claim, null);
    for (const pred of unit.predecessors) {
      assert.equal(units.get(pred)?.state, "merged", `${id} ready but predecessor ${pred} is not merged`);
    }
  }
  // Independent recomputation of the ready set, straight from the JSON.
  const expected = board.units
    .filter(
      (u) =>
        u.state === "unclaimed" &&
        u.claim === null &&
        u.predecessors.every((p) => units.get(p)?.state === "merged"),
    )
    .map((u) => u.unit_id);
  assert.deepEqual([...frontier.ready].sort(), [...expected].sort());
});

test("real board: BA03.1 descendant closure matches an independent brute-force computation", () => {
  const graph = buildGraph(board);
  const descendants = allDescendants(graph);
  // Brute force written independently of the module under test.
  const children = new Map<string, string[]>();
  for (const u of board.units) {
    for (const p of u.predecessors) {
      const list = children.get(p) ?? [];
      list.push(u.unit_id);
      children.set(p, list);
    }
  }
  const seen = new Set<string>();
  const stack = ["BA03.1"];
  while (stack.length > 0) {
    const next = stack.pop();
    if (next === undefined) break;
    for (const child of children.get(next) ?? []) {
      if (!seen.has(child)) {
        seen.add(child);
        stack.push(child);
      }
    }
  }
  assert.equal(seen.size, 114);
  assert.deepEqual([...(descendants.get("BA03.1") ?? [])].sort(), [...seen].sort());
  const criticality = computeCriticality(graph);
  const ba = criticality.get("BA03.1");
  assert.ok(ba);
  assert.equal(ba.descendantCount, 114);
  assert.equal(ba.unmergedDescendantCount, 72);
  // BA03.1 itself is merged in this snapshot, and a merged unit
  // blocks nothing: its Algorithm A impact is 0 by the rule, while
  // the descriptive unmerged-descendant count above stays factual.
  assert.equal(ba.impact, 0);
});

test("synthetic: a dependency cycle fails with GRAPH_CYCLE and names the cycle", () => {
  const cyclic: Board = {
    revision: 1,
    units: [
      { unit_id: "A", version: "1", title: "a", predecessors: ["C"], lane: "dev", state: "unclaimed", claim: null, block: null },
      { unit_id: "B", version: "1", title: "b", predecessors: ["A"], lane: "dev", state: "unclaimed", claim: null, block: null },
      { unit_id: "C", version: "1", title: "c", predecessors: ["B"], lane: "dev", state: "unclaimed", claim: null, block: null },
    ],
  };
  assert.throws(
    () => buildGraph(cyclic),
    (err: unknown) => err instanceof TrackerGraphError && err.code === "GRAPH_CYCLE" && err.cycle.includes("A"),
  );
});

test("synthetic: a missing predecessor is an integrity issue and the unit is not ready", () => {
  const broken: Board = {
    revision: 1,
    units: [
      { unit_id: "X", version: "1", title: "x", predecessors: ["GHOST"], lane: "dev", state: "unclaimed", claim: null, block: null },
    ],
  };
  const graph = buildGraph(broken);
  assert.deepEqual(graph.integrityIssues, [{ kind: "missing_predecessor", unitId: "X", predecessor: "GHOST" }]);
  const frontier = computeFrontier(graph);
  assert.deepEqual(frontier.ready, []);
  assert.equal(frontier.waiting.length, 1);
});

test("synthetic: longest paths and expected finish over a small chain", () => {
  const chain: Board = {
    revision: 1,
    units: [
      { unit_id: "A", version: "1", title: "a", predecessors: [], lane: "dev", state: "merged", claim: null, block: null },
      { unit_id: "B", version: "1", title: "b", predecessors: ["A"], lane: "dev", state: "unclaimed", claim: null, block: null },
      { unit_id: "C", version: "1", title: "c", predecessors: ["B"], lane: "dev", state: "unclaimed", claim: null, block: null },
      { unit_id: "D", version: "1", title: "d", predecessors: ["B"], lane: "dev", state: "unclaimed", claim: null, block: null },
    ],
  };
  const graph = buildGraph(chain);
  const paths = longestPaths(graph);
  assert.equal(paths.endingAt.get("C"), 2);
  assert.equal(paths.startingFrom.get("B"), 2);
  assert.equal(paths.endingAt.get("A"), 0); // merged contributes 0
  const estimates = new Map([
    ["B", { optimistic: 1, mostLikely: 2, pessimistic: 3 }],
    ["C", { optimistic: 2, mostLikely: 2, pessimistic: 2 }],
  ]);
  const ef = expectedFinish(graph, estimates, pertMean);
  assert.equal(ef.get("B"), 2);
  assert.equal(ef.get("C"), 4);
  assert.equal(ef.get("D"), null); // no estimate: unknown, never invented
  // An unmerged unit's impact counts its unmerged descendants (C, D).
  const criticality = computeCriticality(graph);
  assert.equal(criticality.get("B")?.impact, 2);
  assert.equal(criticality.get("B")?.criticalPathExposure, 2);
});
