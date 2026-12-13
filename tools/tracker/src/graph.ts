import type { Board, BoardUnit, Estimate } from "./types.js";
import { compareIds } from "./util.js";

// Board graph: the predecessor DAG of units.json, plus the derived
// structures the OM algorithms share. A cycle is a graph-integrity
// error (Algorithm A guard), never something to silently resolve.

export type GraphIssue =
  | { readonly kind: "missing_predecessor"; readonly unitId: string; readonly predecessor: string }
  | { readonly kind: "duplicate_unit"; readonly unitId: string };

export class TrackerGraphError extends Error {
  readonly code = "GRAPH_CYCLE";
  constructor(readonly cycle: readonly string[]) {
    super(`GRAPH_CYCLE: dependency cycle ${cycle.join(" -> ")}`);
    this.name = "TrackerGraphError";
  }
}

export interface BoardGraph {
  readonly units: ReadonlyMap<string, BoardUnit>;
  /** Unit IDs in board order. */
  readonly order: readonly string[];
  /** blocks edges: unit -> units that name it as a predecessor. */
  readonly children: ReadonlyMap<string, readonly string[]>;
  /** Topological order, predecessors before dependents. */
  readonly topoOrder: readonly string[];
  readonly integrityIssues: readonly GraphIssue[];
}

export function buildGraph(board: Board): BoardGraph {
  const units = new Map<string, BoardUnit>();
  const issues: GraphIssue[] = [];
  const order: string[] = [];
  for (const unit of board.units) {
    if (units.has(unit.unit_id)) {
      issues.push({ kind: "duplicate_unit", unitId: unit.unit_id });
      continue;
    }
    units.set(unit.unit_id, unit);
    order.push(unit.unit_id);
  }
  const children = new Map<string, string[]>();
  for (const id of order) children.set(id, []);
  for (const id of order) {
    const unit = units.get(id);
    if (!unit) continue;
    for (const pred of unit.predecessors) {
      if (!units.has(pred)) {
        issues.push({ kind: "missing_predecessor", unitId: unit.unit_id, predecessor: pred });
        continue;
      }
      children.get(pred)?.push(unit.unit_id);
    }
  }
  const topoOrder = topologicalOrder(units, order);
  const frozenChildren = new Map<string, readonly string[]>();
  for (const [id, list] of children) frozenChildren.set(id, [...list].sort(compareIds));
  return { units, order, children: frozenChildren, topoOrder, integrityIssues: issues };
}

function topologicalOrder(
  units: ReadonlyMap<string, BoardUnit>,
  order: readonly string[],
): string[] {
  // Iterative DFS over predecessor edges. Post-order append gives
  // predecessors before dependents directly. A predecessor already on
  // the current path is a back-edge: the cycle, reported whole.
  const state = new Map<string, "open" | "done">();
  const topo: string[] = [];
  for (const root of order) {
    if (state.has(root)) continue;
    state.set(root, "open");
    const stack: { id: string; path: string[]; expanded: boolean }[] = [
      { id: root, path: [root], expanded: false },
    ];
    while (stack.length > 0) {
      const frame = stack.pop();
      if (!frame) break;
      if (frame.expanded) {
        state.set(frame.id, "done");
        topo.push(frame.id);
        continue;
      }
      stack.push({ ...frame, expanded: true });
      const unit = units.get(frame.id);
      if (!unit) continue;
      for (const pred of unit.predecessors) {
        if (!units.has(pred)) continue;
        const cycleStart = frame.path.indexOf(pred);
        if (cycleStart >= 0) {
          throw new TrackerGraphError([...frame.path.slice(cycleStart), pred]);
        }
        if (state.has(pred)) continue;
        state.set(pred, "open");
        stack.push({ id: pred, path: [...frame.path, pred], expanded: false });
      }
    }
  }
  return topo;
}

/** Transitive descendants (blocks closure) for every unit, computed in
 * reverse topological order. Merged descendants are included; callers
 * filter by state for the unmerged-only forms. */
export function allDescendants(graph: BoardGraph): ReadonlyMap<string, ReadonlySet<string>> {
  const result = new Map<string, ReadonlySet<string>>();
  const reversed = [...graph.topoOrder].reverse();
  for (const id of reversed) {
    const acc = new Set<string>();
    for (const child of graph.children.get(id) ?? []) {
      acc.add(child);
      for (const d of result.get(child) ?? []) acc.add(d);
    }
    result.set(id, acc);
  }
  return result;
}

export interface LongestPaths {
  /** Longest chain of unmerged units ending at v (v included); 0 if v is merged. */
  readonly endingAt: ReadonlyMap<string, number>;
  /** Longest chain of unmerged units starting at v (v included); 0 if v is merged. */
  readonly startingFrom: ReadonlyMap<string, number>;
}

export function longestPaths(graph: BoardGraph): LongestPaths {
  const endingAt = new Map<string, number>();
  for (const id of graph.topoOrder) {
    const unit = graph.units.get(id);
    if (!unit || unit.state === "merged") {
      endingAt.set(id, 0);
      continue;
    }
    let best = 0;
    for (const pred of unit.predecessors) {
      const value = endingAt.get(pred) ?? 0;
      if (value > best) best = value;
    }
    endingAt.set(id, best + 1);
  }
  const startingFrom = new Map<string, number>();
  const reversed = [...graph.topoOrder].reverse();
  for (const id of reversed) {
    const unit = graph.units.get(id);
    if (!unit || unit.state === "merged") {
      startingFrom.set(id, 0);
      continue;
    }
    let best = 0;
    for (const child of graph.children.get(id) ?? []) {
      const value = startingFrom.get(child) ?? 0;
      if (value > best) best = value;
    }
    startingFrom.set(id, best + 1);
  }
  return { endingAt, startingFrom };
}

/** CPM expected-finish over remaining work: EF(v) = c(v) + max EF(pred).
 * Merged predecessors contribute 0 (their work is done). A unit with no
 * estimate, or with a predecessor whose EF is unknown, has EF null —
 * the duration is reported unknown, never invented. */
export function expectedFinish(
  graph: BoardGraph,
  estimates: ReadonlyMap<string, Estimate>,
  pertExpected: (e: Estimate) => number,
): ReadonlyMap<string, number | null> {
  const result = new Map<string, number | null>();
  for (const id of graph.topoOrder) {
    const unit = graph.units.get(id);
    if (!unit) continue;
    if (unit.state === "merged") {
      result.set(id, 0);
      continue;
    }
    const own = estimates.get(id);
    if (!own) {
      result.set(id, null);
      continue;
    }
    let base = 0;
    let unknown = false;
    for (const pred of unit.predecessors) {
      const predUnit = graph.units.get(pred);
      if (!predUnit) {
        unknown = true;
        break;
      }
      if (predUnit.state === "merged") continue;
      const value = result.get(pred);
      if (value === null || value === undefined) {
        unknown = true;
        break;
      }
      if (value > base) base = value;
    }
    result.set(id, unknown ? null : base + pertExpected(own));
  }
  return result;
}

export interface Frontier {
  /** Unclaimed, no board claim, every predecessor merged (T01 guard). */
  readonly ready: readonly string[];
  /** Unclaimed units still waiting on at least one unmerged predecessor. */
  readonly waiting: readonly { readonly unitId: string; readonly unmergedPredecessors: readonly string[] }[];
  /** Board blocked_source units, in board order. */
  readonly blockedSource: readonly BoardUnit[];
}

export function computeFrontier(graph: BoardGraph): Frontier {
  const ready: string[] = [];
  const waiting: { unitId: string; unmergedPredecessors: string[] }[] = [];
  const blockedSource: BoardUnit[] = [];
  for (const id of graph.order) {
    const unit = graph.units.get(id);
    if (!unit) continue;
    if (unit.state === "blocked_source") {
      blockedSource.push(unit);
      continue;
    }
    if (unit.state !== "unclaimed" || unit.claim !== null) continue;
    const unmerged = unit.predecessors.filter((pred) => {
      const predUnit = graph.units.get(pred);
      return !predUnit || predUnit.state !== "merged";
    });
    if (unmerged.length === 0) ready.push(id);
    else waiting.push({ unitId: id, unmergedPredecessors: unmerged });
  }
  return { ready, waiting, blockedSource };
}
