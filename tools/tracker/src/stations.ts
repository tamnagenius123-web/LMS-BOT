import type { Criticality } from "./criticality.js";
import type { BoardGraph } from "./graph.js";
import type { OMDecision, WorkClass } from "./types.js";
import { omContext } from "./types.js";
import { compareIds, mean, percentileNearestRank } from "./util.js";

// Algorithm B — Theory-of-Constraints station analysis. A station is
// a capability or work class. The bottleneck is the station where
// work accumulates, decided lexicographically (D15): blocked
// downstream exposure first, then backlog age, then utilization.
// Utilization is never invented: when completions cannot be separated
// from waiting, the station is LOW_CONFIDENCE and rho is UNKNOWN.

export interface CompletionRecord {
  readonly unitId: string;
  readonly workClass: WorkClass;
  readonly startedAt: string;
  readonly completedAt: string;
  /** True when the record's service time is separable from waiting;
   * false marks the station's rates as low-confidence. */
  readonly serviceSeparable: boolean;
}

export interface StationStats {
  readonly station: WorkClass;
  readonly arrivals: number;
  readonly completions: number;
  readonly lambdaPerDay: number | null;
  readonly muPerDay: number | null;
  /** Utilization rho = lambda / mu; null = UNKNOWN (mu is zero or the
   * completion evidence is not service-separable). */
  readonly rho: number | null;
  readonly queueDepth: number;
  readonly backlogAgeP80Hours: number | null;
  readonly blockedExposure: number;
  readonly confidence: "stable" | "provisional" | "low_confidence" | "insufficient";
}

const DAY_MS = 86_400_000;

export function stationStats(
  graph: BoardGraph,
  criticality: ReadonlyMap<string, Criticality>,
  history: readonly CompletionRecord[],
  windowDays: number,
  nowMs: number,
  /** Ages (hours) of the items currently queued at each station, when
   * the caller can supply them; backlog age is null without them —
   * completed cycle times are not backlog ages and are not reused. */
  queuedAgesHours?: ReadonlyMap<WorkClass, readonly number[]>,
): ReadonlyMap<WorkClass, StationStats> {
  const windowStart = nowMs - windowDays * DAY_MS;
  const stations = new Set<WorkClass>();
  for (const unit of graph.units.values()) stations.add(unit.lane);
  const result = new Map<WorkClass, StationStats>();
  for (const station of stations) {
    const inWindow = history.filter((h) => {
      const t = Date.parse(h.completedAt);
      return h.workClass === station && t >= windowStart && t <= nowMs;
    });
    const arrivals = history.filter((h) => {
      const t = Date.parse(h.startedAt);
      return h.workClass === station && t >= windowStart && t <= nowMs;
    }).length;
    const completions = inWindow.length;
    const separable = inWindow.every((h) => h.serviceSeparable);
    const lambda = windowDays > 0 ? arrivals / windowDays : null;
    const mu = windowDays > 0 ? completions / windowDays : null;
    const rho = mu !== null && mu > 0 && lambda !== null && separable ? lambda / mu : null;

    let queueDepth = 0;
    let blockedExposure = 0;
    for (const unit of graph.units.values()) {
      if (unit.lane !== station || unit.state === "merged") continue;
      if (unit.claim !== null) continue;
      queueDepth++;
      blockedExposure += criticality.get(unit.unit_id)?.impact ?? 0;
    }
    const backlogAges = queuedAgesHours?.get(station) ?? [];
    const confidence: StationStats["confidence"] =
      completions === 0
        ? "insufficient"
        : !separable
          ? "low_confidence"
          : completions < 10
            ? "provisional"
            : "stable";
    result.set(station, {
      station,
      arrivals,
      completions,
      lambdaPerDay: lambda,
      muPerDay: mu,
      rho,
      queueDepth,
      backlogAgeP80Hours: percentileNearestRank(backlogAges, 80),
      blockedExposure,
      confidence,
    });
  }
  return result;
}

/** Bottleneck order (D15 lexicographic): blocked exposure desc,
 * backlog age p80 desc, utilization desc with UNKNOWN last, id asc. */
export function rankStations(stats: ReadonlyMap<WorkClass, StationStats>): StationStats[] {
  return [...stats.values()].sort((a, b) => {
    if (b.blockedExposure !== a.blockedExposure) return b.blockedExposure - a.blockedExposure;
    const ageA = a.backlogAgeP80Hours ?? -1;
    const ageB = b.backlogAgeP80Hours ?? -1;
    if (ageB !== ageA) return ageB - ageA;
    if (a.rho === null && b.rho !== null) return 1;
    if (a.rho !== null && b.rho === null) return -1;
    if (a.rho !== null && b.rho !== null && b.rho !== a.rho) return b.rho - a.rho;
    return compareIds(a.station, b.station);
  });
}

export function evaluateStations(
  snapshotHash: string,
  evaluatedAt: string,
  stats: ReadonlyMap<WorkClass, StationStats>,
): OMDecision {
  const ranked = rankStations(stats);
  const top = ranked[0];
  const actions: OMDecision["actions"][number][] = [];
  const abstentions: string[] = [];
  if (top && top.confidence !== "insufficient" && top.queueDepth > 0) {
    actions.push({
      type: "report_bottleneck",
      station: top.station,
      reason: `blocked exposure ${top.blockedExposure}, queue ${top.queueDepth}, confidence ${top.confidence}`,
    });
  }
  for (const s of ranked) {
    if (s.confidence === "insufficient") abstentions.push(`station:${s.station}: no completions in window`);
    if (s.confidence === "low_confidence") abstentions.push(`station:${s.station}: LOW_CONFIDENCE — service time not separable from waiting`);
  }
  return {
    context: omContext(snapshotHash, evaluatedAt),
    actions,
    evidenceRefs: ranked.map((s) => `station:${s.station}`),
    abstentions,
    guardResults: ["rho-unknown-when-mu-zero", "author-never-verifier"],
  };
}

export function meanServiceHours(history: readonly CompletionRecord[]): number | null {
  return mean(history.map((h) => (Date.parse(h.completedAt) - Date.parse(h.startedAt)) / 3_600_000));
}
