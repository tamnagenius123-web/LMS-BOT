import type { BoardGraph } from "./graph.js";
import { allDescendants, longestPaths } from "./graph.js";
import type { OMDecision } from "./types.js";
import { omContext } from "./types.js";
import { compareIds } from "./util.js";

// Algorithm A — Critical Path Method with descendant-weighted impact,
// in the D19 lexicographic form. The tuple supersedes the Round 4
// scalar B = D x W x A: descendant weight stays one component instead
// of letting a single product stand in for criticality.
//
// Tuple (descending, stable ID ascending as the final tie-break):
//   1. critical-path exposure — longest unmerged chain through v
//   2. downstream impact B(v) = sum of w(u) over unmerged descendants
//   3. longest remaining path from v
//   4. descendant count (all descendants)
//   5. unit ID

export interface Criticality {
  readonly unitId: string;
  readonly criticalPathExposure: number;
  readonly impact: number;
  readonly longestRemainingPath: number;
  readonly descendantCount: number;
  readonly unmergedDescendantCount: number;
}

export function criticalityTuple(c: Criticality): readonly number[] {
  return [c.criticalPathExposure, c.impact, c.longestRemainingPath, c.descendantCount];
}

export function compareCriticality(a: Criticality, b: Criticality): number {
  const ta = criticalityTuple(a);
  const tb = criticalityTuple(b);
  for (let i = 0; i < ta.length; i++) {
    const d = (tb[i] ?? 0) - (ta[i] ?? 0);
    if (d !== 0) return d;
  }
  return compareIds(a.unitId, b.unitId);
}

/** Downstream weights: unit weights in v1 (the answer's basic form).
 * A different weighting is a ruleset change, not a local tweak. */
export function unitWeight(): number {
  return 1;
}

export function computeCriticality(graph: BoardGraph): ReadonlyMap<string, Criticality> {
  const descendants = allDescendants(graph);
  const paths = longestPaths(graph);
  const result = new Map<string, Criticality>();
  for (const id of graph.order) {
    const unit = graph.units.get(id);
    if (!unit) continue;
    const desc = descendants.get(id) ?? new Set<string>();
    let impact = 0;
    let unmergedCount = 0;
    for (const d of desc) {
      const du = graph.units.get(d);
      if (du && du.state !== "merged") {
        unmergedCount++;
        // A merged unit blocks nothing itself (Algorithm A: merged v
        // has impact 0); the unmerged-descendant count stays as the
        // descriptive fact regardless.
        if (unit.state !== "merged") impact += unitWeight();
      }
    }
    const ending = paths.endingAt.get(id) ?? 0;
    const starting = paths.startingFrom.get(id) ?? 0;
    result.set(id, {
      unitId: id,
      criticalPathExposure: ending === 0 || starting === 0 ? 0 : ending + starting - 1,
      impact,
      longestRemainingPath: starting,
      descendantCount: desc.size,
      unmergedDescendantCount: unmergedCount,
    });
  }
  return result;
}

/** Rank unit IDs by the Algorithm A tuple (most critical first). */
export function rankByCriticality(
  ids: readonly string[],
  criticality: ReadonlyMap<string, Criticality>,
): string[] {
  return [...ids].sort((a, b) => {
    const ca = criticality.get(a);
    const cb = criticality.get(b);
    if (ca && cb) return compareCriticality(ca, cb);
    if (ca) return -1;
    if (cb) return 1;
    return compareIds(a, b);
  });
}

// Algorithm E — dispatch ordering. The default hybrid policy is the
// answer's lexicographic form: hard deadlines first (EDD), then the
// Algorithm A tuple, then WSPT, then aging, then stable ID. Deadlines
// are used only when a real deadline exists — never fabricated.

export interface DispatchOptions {
  /** Real deadlines only: unitId -> ISO timestamp. */
  readonly deadlines?: ReadonlyMap<string, string>;
  /** Expected remaining hours per unit, for the WSPT ratio. */
  readonly expectedHours?: ReadonlyMap<string, number>;
  /** readySince per unit (ISO), for the aging component. */
  readonly readySince?: ReadonlyMap<string, string>;
}

function wsptRatio(id: string, criticality: ReadonlyMap<string, Criticality>, opts: DispatchOptions): number {
  const p = opts.expectedHours?.get(id);
  if (p === undefined || !(p > 0)) return 0;
  const impact = criticality.get(id)?.impact ?? 0;
  return impact / p;
}

export function dispatchOrder(
  readyIds: readonly string[],
  criticality: ReadonlyMap<string, Criticality>,
  opts: DispatchOptions = {},
): string[] {
  return [...readyIds].sort((a, b) => {
    const da = opts.deadlines?.get(a);
    const db = opts.deadlines?.get(b);
    if (da && db && da !== db) return da < db ? -1 : 1;
    if (da && !db) return -1;
    if (!da && db) return 1;
    const ca = criticality.get(a);
    const cb = criticality.get(b);
    if (ca && cb) {
      const c = compareCriticality(ca, cb);
      if (c !== 0) return c;
    }
    const w = wsptRatio(b, criticality, opts) - wsptRatio(a, criticality, opts);
    if (w !== 0) return w;
    const ra = opts.readySince?.get(a);
    const rb = opts.readySince?.get(b);
    if (ra && rb && ra !== rb) return ra < rb ? -1 : 1;
    if (ra && !rb) return -1;
    if (!ra && rb) return 1;
    return compareIds(a, b);
  });
}

/** Algorithm A/E as an OM decision: reorder the ready queue. */
export function evaluateDispatch(
  snapshotHash: string,
  evaluatedAt: string,
  readyIds: readonly string[],
  criticality: ReadonlyMap<string, Criticality>,
  opts: DispatchOptions = {},
): OMDecision {
  const ordered = dispatchOrder(readyIds, criticality, opts);
  return {
    context: omContext(snapshotHash, evaluatedAt),
    actions: [{ type: "reorder_queue", orderedIds: ordered }],
    evidenceRefs: ordered.map((id) => `unit:${id}`),
    abstentions: [],
    guardResults: ["dag-acyclic", "deadlines-real-only"],
  };
}
