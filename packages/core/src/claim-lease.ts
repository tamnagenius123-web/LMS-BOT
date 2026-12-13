import {
  DEFAULT_LEASE_PARAMS, type ClaimState, type LaneProfile, type LeaseParams, type WorkItemState,
} from "../../contracts/src/claim-lease.js";

// Claim leases (AR02). A stage is offered to one lane at a time under a
// monotonic assignment epoch. The lane acknowledges within its wake
// mode's ACK TTL, renews the lease by heartbeat, and commits bound to
// its epoch. A lease that goes stale may be offered to another lane:
// that bumps the epoch, so the late writer is fenced and cannot commit.
// Release, transfer and fencing ban the same stage/lane pair for the
// cooldown. Every operation is a pure function over an explicit clock;
// the clock never runs backwards. Semantics follow tools/tracker
// claims.ts (Algorithm H) in the D19 vocabulary.

type Closed = "Released" | "Transferred" | "Completed" | "Expired";

export interface Claim {
  readonly stageId: string;
  readonly laneId: string;
  readonly epoch: number;
  readonly offeredAtMs: number;
  readonly ackedAtMs: number | null;
  readonly lastAliveMs: number | null;
  readonly lastProgressMs: number | null;
  readonly closed: Closed | null;
}

export interface PairBan {
  readonly stageId: string;
  readonly laneId: string;
  readonly untilMs: number;
}

export interface LeaseBook {
  /** Highest epoch issued per stage; never decreases. */
  readonly epochs: Readonly<Record<string, number>>;
  readonly claims: readonly Claim[];
  readonly bans: readonly PairBan[];
  readonly clockMs: number;
}

export type LeaseRefusal =
  | "clock-regressed" | "stage-done" | "holder-live" | "pair-cooldown" | "stale-epoch"
  | "not-offered" | "ack-ttl-expired" | "not-holder" | "lease-stale";

export type LeaseResult = { readonly ok: true; readonly book: LeaseBook } | { readonly ok: false; readonly reason: LeaseRefusal };

export interface StageFacts {
  readonly dependenciesMet: boolean;
  readonly sourceBlocked: boolean;
  /** Open help reasons; "blocked-external" alone means Blocked, anything else NeedsHelp. */
  readonly help: readonly string[];
  readonly underReview: boolean;
}

export function emptyBook(): LeaseBook {
  return { epochs: {}, claims: [], bans: [], clockMs: Number.NEGATIVE_INFINITY };
}

export function ackTtlMinutes(lane: LaneProfile, params: LeaseParams = DEFAULT_LEASE_PARAMS): number {
  switch (lane.wakeMode) {
    case "webhook": return params.ackTtlMinutes.webhook;
    case "always-on": return params.ackTtlMinutes.alwaysOn;
    case "human": return params.ackTtlMinutes.human;
    case "polling":
      if (lane.pollIntervalMinutes === undefined) throw new Error("a polling lane needs a measured poll interval");
      return params.ackTtlMinutes.pollingMultiplier * lane.pollIntervalMinutes;
  }
}

const minutes = (fromMs: number, toMs: number) => (toMs - fromMs) / 60_000;

export function claimState(claim: Claim, lane: LaneProfile, nowMs: number, params: LeaseParams = DEFAULT_LEASE_PARAMS): ClaimState {
  if (claim.closed !== null) return claim.closed;
  if (claim.ackedAtMs === null) return minutes(claim.offeredAtMs, nowMs) > ackTtlMinutes(lane, params) ? "Expired" : "Offered";
  const human = lane.wakeMode === "human";
  const bound = human ? params.humanContactAfterMinutes : params.stalledAfterMinutes;
  const progress = claim.lastProgressMs;
  if (progress !== null && progress >= claim.ackedAtMs && minutes(progress, nowMs) <= bound) return "Working";
  const seen = Math.max(claim.ackedAtMs, claim.lastAliveMs ?? claim.ackedAtMs, progress ?? claim.ackedAtMs);
  if (minutes(seen, nowMs) <= bound) return "Active";
  return human ? "AwaitingContact" : "Stalled";
}

function laneOf(lanes: ReadonlyMap<string, LaneProfile>, laneId: string): LaneProfile {
  const lane = lanes.get(laneId);
  if (!lane) throw new Error("unknown lane " + laneId);
  return lane;
}

function current(book: LeaseBook, stageId: string): Claim | undefined {
  const epoch = book.epochs[stageId];
  return book.claims.find(c => c.stageId === stageId && c.epoch === epoch);
}

// Swap one claim for its successor state, optionally appending a new
// claim (which becomes the stage's current epoch) and pair bans.
function write(book: LeaseBook, nowMs: number, change: { from?: Claim; to?: Claim; add?: Claim; bans?: readonly PairBan[] }): LeaseResult {
  const claims = book.claims.map(c => (c === change.from && change.to ? change.to : c));
  if (change.add) claims.push(change.add);
  const epochs = change.add ? { ...book.epochs, [change.add.stageId]: change.add.epoch } : book.epochs;
  return { ok: true, book: { epochs, claims, bans: book.bans.concat(change.bans ?? []), clockMs: nowMs } };
}

function pairBan(claim: Claim, nowMs: number, params: LeaseParams): PairBan {
  return { stageId: claim.stageId, laneId: claim.laneId, untilMs: nowMs + params.reassignmentCooldownMinutes * 60_000 };
}

function banned(book: LeaseBook, stageId: string, laneId: string, nowMs: number): boolean {
  return book.bans.some(b => b.stageId === stageId && b.laneId === laneId && b.untilMs > nowMs);
}

function newClaim(stageId: string, laneId: string, epoch: number, nowMs: number, acked: boolean): Claim {
  return {
    stageId, laneId, epoch, offeredAtMs: nowMs, ackedAtMs: acked ? nowMs : null, lastAliveMs: null, lastProgressMs: null, closed: null,
  };
}

const refuse = (reason: LeaseRefusal): LeaseResult => ({ ok: false, reason });

// Fence check shared by every holder operation: the caller must hold
// the stage's current epoch and the claim must still be open.
function holder(book: LeaseBook, stageId: string, laneId: string, epoch: number, nowMs: number): Claim | LeaseRefusal {
  if (nowMs < book.clockMs) return "clock-regressed";
  const claim = current(book, stageId);
  if (!claim || epoch !== book.epochs[stageId]) return "stale-epoch";
  if (claim.laneId !== laneId || claim.closed !== null) return "not-holder";
  return claim;
}

export function offer(
  book: LeaseBook, stageId: string, laneId: string, nowMs: number,
  lanes: ReadonlyMap<string, LaneProfile>, params: LeaseParams = DEFAULT_LEASE_PARAMS,
): LeaseResult {
  if (nowMs < book.clockMs) return refuse("clock-regressed");
  laneOf(lanes, laneId);
  const prior = current(book, stageId);
  if (prior?.closed === "Completed") return refuse("stage-done");
  const epoch = (book.epochs[stageId] ?? 0) + 1;
  const add = newClaim(stageId, laneId, epoch, nowMs, false);
  if (!prior || prior.closed !== null) {
    return banned(book, stageId, laneId, nowMs) ? refuse("pair-cooldown") : write(book, nowMs, { add });
  }
  const state = claimState(prior, laneOf(lanes, prior.laneId), nowMs, params);
  if (state === "Offered" || state === "Active" || state === "Working") return refuse("holder-live");
  // A stale lease (Stalled, AwaitingContact, or an offer past its ACK
  // TTL) is fenced by the new epoch. A fenced holder is banned for the
  // cooldown; an offer that was never acknowledged is not.
  const bans = state === "Expired" ? [] : [pairBan(prior, nowMs, params)];
  if (banned(book, stageId, laneId, nowMs) || bans.some(b => b.laneId === laneId)) return refuse("pair-cooldown");
  return write(book, nowMs, { from: prior, to: { ...prior, closed: "Expired" }, add, bans });
}

export function ack(
  book: LeaseBook, stageId: string, laneId: string, epoch: number, nowMs: number,
  lanes: ReadonlyMap<string, LaneProfile>, params: LeaseParams = DEFAULT_LEASE_PARAMS,
): LeaseResult {
  const claim = holder(book, stageId, laneId, epoch, nowMs);
  if (typeof claim === "string") return refuse(claim);
  if (claim.ackedAtMs !== null) return refuse("not-offered");
  if (claimState(claim, laneOf(lanes, laneId), nowMs, params) === "Expired") return refuse("ack-ttl-expired");
  return write(book, nowMs, { from: claim, to: { ...claim, ackedAtMs: nowMs } });
}

// A heartbeat renews the lease. "progress" also marks the claim Working.
export function heartbeat(
  book: LeaseBook, stageId: string, laneId: string, epoch: number, signal: "alive" | "progress", nowMs: number,
): LeaseResult {
  const claim = holder(book, stageId, laneId, epoch, nowMs);
  if (typeof claim === "string") return refuse(claim);
  if (claim.ackedAtMs === null) return refuse("not-holder");
  const to = signal === "alive" ? { ...claim, lastAliveMs: nowMs } : { ...claim, lastProgressMs: nowMs };
  return write(book, nowMs, { from: claim, to });
}

// Commit is bound to the epoch, and the lease must be fresh: a stalled
// holder that has not yet been replaced still cannot commit.
export function commit(
  book: LeaseBook, stageId: string, laneId: string, epoch: number, nowMs: number,
  lanes: ReadonlyMap<string, LaneProfile>, params: LeaseParams = DEFAULT_LEASE_PARAMS,
): LeaseResult {
  const claim = holder(book, stageId, laneId, epoch, nowMs);
  if (typeof claim === "string") return refuse(claim);
  const state = claimState(claim, laneOf(lanes, laneId), nowMs, params);
  if (state !== "Active" && state !== "Working") return refuse(state === "Offered" ? "not-holder" : "lease-stale");
  return write(book, nowMs, { from: claim, to: { ...claim, closed: "Completed" } });
}

export function release(
  book: LeaseBook, stageId: string, laneId: string, epoch: number, nowMs: number, params: LeaseParams = DEFAULT_LEASE_PARAMS,
): LeaseResult {
  const claim = holder(book, stageId, laneId, epoch, nowMs);
  if (typeof claim === "string") return refuse(claim);
  return write(book, nowMs, { from: claim, to: { ...claim, closed: "Released" }, bans: [pairBan(claim, nowMs, params)] });
}

// Transfer hands an acknowledged claim to another lane under a new
// epoch, so the previous holder is fenced.
export function transfer(
  book: LeaseBook, stageId: string, fromLaneId: string, epoch: number, toLaneId: string, nowMs: number,
  params: LeaseParams = DEFAULT_LEASE_PARAMS,
): LeaseResult {
  const claim = holder(book, stageId, fromLaneId, epoch, nowMs);
  if (typeof claim === "string") return refuse(claim);
  if (claim.ackedAtMs === null) return refuse("not-holder");
  if (banned(book, stageId, toLaneId, nowMs)) return refuse("pair-cooldown");
  return write(book, nowMs, {
    from: claim, to: { ...claim, closed: "Transferred" }, add: newClaim(stageId, toLaneId, epoch + 1, nowMs, true),
    bans: [pairBan(claim, nowMs, params)],
  });
}

// WorkItem state is computed from the stage facts and its claims, never
// stored (tracker claims.ts composition order).
export function workItemState(
  book: LeaseBook, stageId: string, facts: StageFacts, lanes: ReadonlyMap<string, LaneProfile>, nowMs: number,
  params: LeaseParams = DEFAULT_LEASE_PARAMS,
): WorkItemState {
  const claim = current(book, stageId);
  const state = claim ? claimState(claim, laneOf(lanes, claim.laneId), nowMs, params) : null;
  if (state === "Completed") return "Done";
  if (facts.sourceBlocked) return "BlockedSource";
  if (facts.help.length) return facts.help.every(r => r === "blocked-external") ? "Blocked" : "NeedsHelp";
  if (facts.underReview && (state === "Active" || state === "Working")) return "UnderReview";
  if (state === "Working") return "Working";
  if (state === "Active" || state === "Stalled" || state === "AwaitingContact") return "Claimed";
  if (state === "Offered") return "Assigned";
  return facts.dependenciesMet ? "Ready" : "Unclaimed";
}
