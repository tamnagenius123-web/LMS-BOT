import type { TaskEnvelope } from "../../contracts/src/task-envelope.js";
import { scheduleTask, type TaskCheckpoint } from "./task-scheduler.js";

// Bottleneck priority (AR03): the D19 Algorithm A lexicographic tuple,
// not the Round 4 section 3.5 scalar B = D x W x A. Descending
// (critical-path exposure, downstream impact over unfinished
// descendants with unit weights, longest remaining path, descendant
// count), then stage ID ascending. Mirrors tools/tracker/src/
// criticality.ts on the product side (product packages cannot import
// tools/). Finished stages are removed first: they block nothing.

export interface Bottleneck {
  readonly stageId: string;
  readonly criticalPathExposure: number;
  readonly impact: number;
  readonly longestRemainingPath: number;
  readonly descendantCount: number;
}

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function unfinished(envelope: TaskEnvelope, checkpoint: TaskCheckpoint): Set<string> {
  return new Set(envelope.stages.map(s => s.stageId).filter(id => checkpoint.stages[id] !== "succeeded"));
}

// Algorithm A over the unfinished subgraph (finished stages block nothing).
export function rankBottlenecks(envelope: TaskEnvelope, checkpoint: TaskCheckpoint): Bottleneck[] {
  scheduleTask(envelope, checkpoint);
  const open = unfinished(envelope, checkpoint);
  const deps = new Map(envelope.stages.map(s => [s.stageId, s.dependsOn.filter(d => open.has(d))]));
  const children = new Map<string, string[]>([...open].map(id => [id, []]));
  for (const id of open) for (const d of deps.get(id)!) children.get(d)!.push(id);
  const memo = (next: (id: string) => readonly string[]) => {
    const seen = new Map<string, number>();
    const walk = (id: string): number => {
      if (!seen.has(id)) seen.set(id, 1 + Math.max(0, ...next(id).map(walk)));
      return seen.get(id)!;
    };
    return walk;
  };
  const ending = memo(id => deps.get(id)!);
  const starting = memo(id => children.get(id)!);
  const descendants = (id: string) => {
    const out = new Set<string>();
    const stack = [...children.get(id)!];
    while (stack.length) {
      const next = stack.pop()!;
      if (!out.has(next)) out.add(next), stack.push(...children.get(next)!);
    }
    return out.size;
  };
  return [...open].map(id => {
    const count = descendants(id);
    return { stageId: id, criticalPathExposure: ending(id) + starting(id) - 1, impact: count,
      longestRemainingPath: starting(id), descendantCount: count };
  }).sort((a, b) => b.criticalPathExposure - a.criticalPathExposure || b.impact - a.impact
    || b.longestRemainingPath - a.longestRemainingPath || b.descendantCount - a.descendantCount || byId(a.stageId, b.stageId));
}
