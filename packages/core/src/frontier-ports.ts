import type { LaneProfile } from "../../contracts/src/claim-lease.js";
import type { TaskEnvelope } from "../../contracts/src/task-envelope.js";
import { rankBottlenecks } from "./bottleneck.js";
import type { LeaseBook } from "./claim-lease.js";
import type { BottleneckSignalPort, ReadyFrontierPort } from "./harness/task-graph.js";
import { computeFrontier } from "./ready-frontier.js";
import type { TaskCheckpoint } from "./task-scheduler.js";

// AR03 behind the OR05 coordination ports (ROUND5_DELTA section 4.4).
// The ports name only a graph revision; the caller supplies the
// snapshot stored for that revision. An answer is always computed from
// the requested revision: an unknown or mismatched snapshot is refused
// rather than answered from another state. No task or claim state is
// defined here: the frontier and the ranking are AR03's.

export interface FrontierSnapshot {
  readonly graphRevision: number;
  readonly envelope: TaskEnvelope;
  readonly checkpoint: TaskCheckpoint;
  readonly book: LeaseBook;
  readonly lanes: readonly LaneProfile[];
  readonly nowMs: number;
}

export type SnapshotSource = (graphRevision: number) => Promise<FrontierSnapshot | null>;

async function load(source: SnapshotSource, graphRevision: number): Promise<FrontierSnapshot> {
  const snapshot = await source(graphRevision);
  if (!snapshot) throw new Error(`no snapshot for graph revision ${graphRevision}`);
  if (snapshot.graphRevision !== graphRevision) {
    throw new Error(`snapshot is for graph revision ${snapshot.graphRevision}, not ${graphRevision}`);
  }
  return snapshot;
}

export function readyFrontierPort(source: SnapshotSource): ReadyFrontierPort {
  return {
    version: 1,
    async frontier(graphRevision) {
      const s = await load(source, graphRevision);
      return { graphRevision, ready: computeFrontier(s.envelope, s.checkpoint, s.book, s.lanes, s.nowMs).ready };
    },
  };
}

// The signal reference carries the revision and the full tuple, so a
// consumer can show why a stage ranks where it does.
export function bottleneckSignalPort(source: SnapshotSource): BottleneckSignalPort {
  return {
    version: 1,
    async rank({ graphRevision }) {
      const s = await load(source, graphRevision);
      return rankBottlenecks(s.envelope, s.checkpoint).filter(r => r.impact > 0).map(r => ({
        stageId: r.stageId,
        signalRef: `ar03-bottleneck/v1/${graphRevision}/${r.stageId}/`
          + [r.criticalPathExposure, r.impact, r.longestRemainingPath, r.descendantCount].join(","),
      }));
    },
  };
}
