import assert from "node:assert/strict";
import test from "node:test";
import {
  CLAIM_STATES, DEFAULT_LEASE_PARAMS, WORK_ITEM_STATES, type LaneProfile,
} from "../packages/contracts/src/claim-lease.js";
import {
  ack, ackTtlMinutes, claimState, commit, emptyBook, heartbeat, offer, release, transfer, workItemState,
  type LeaseBook, type LeaseResult,
} from "../packages/core/src/claim-lease.js";

const MIN = 60_000;
const T0 = Date.parse("2026-12-13T00:00:00Z");
const at = (minutes: number) => T0 + minutes * MIN;
const webhook: LaneProfile = { laneId: "lane-a", wakeMode: "webhook", executorId: "subagent" };
const other: LaneProfile = { laneId: "lane-b", wakeMode: "always-on", executorId: "subagent" };
const human: LaneProfile = { laneId: "lane-h", wakeMode: "human", executorId: "main-agent" };
const profiles = new Map([webhook, other, human].map(p => [p.laneId, p]));
const facts = { dependenciesMet: true, sourceBlocked: false, help: [], underReview: false };

function ok(result: LeaseResult): LeaseBook {
  if (!result.ok) throw new Error("expected ok, got " + result.reason);
  return result.book;
}
function refused(result: LeaseResult): string {
  assert.equal(result.ok, false);
  return result.ok ? "" : result.reason;
}
function claimOf(book: LeaseBook, laneId: string) {
  const found = book.claims.filter(c => c.stageId === "s1" && c.laneId === laneId).at(-1);
  assert.ok(found);
  return found;
}
function held(lane = webhook, minute = 0): LeaseBook {
  return ok(ack(ok(offer(emptyBook(), "s1", lane.laneId, at(minute), profiles)), "s1", lane.laneId, 1, at(minute + 1), profiles));
}

test("the runtime vocabulary is the D19 two-level state model", () => {
  assert.deepEqual(WORK_ITEM_STATES, [
    "Unclaimed", "Ready", "Assigned", "Claimed", "Working", "Blocked", "NeedsHelp", "UnderReview", "BlockedSource", "Done",
  ]);
  assert.deepEqual(CLAIM_STATES, [
    "Offered", "Active", "Working", "Stalled", "AwaitingContact", "Released", "Transferred", "Completed", "Expired",
  ]);
});

test("ACK TTL follows the wake mode", () => {
  assert.equal(ackTtlMinutes(webhook, DEFAULT_LEASE_PARAMS), 30);
  assert.equal(ackTtlMinutes(other, DEFAULT_LEASE_PARAMS), 15);
  assert.equal(ackTtlMinutes(human, DEFAULT_LEASE_PARAMS), 24 * 60);
  assert.equal(ackTtlMinutes({ ...webhook, wakeMode: "polling", pollIntervalMinutes: 10 }, DEFAULT_LEASE_PARAMS), 30);
  assert.throws(() => ackTtlMinutes({ ...webhook, wakeMode: "polling" }, DEFAULT_LEASE_PARAMS), /measured poll interval/);
});

test("an unacknowledged offer expires at its ACK TTL and the ACK is refused", () => {
  const offered = ok(offer(emptyBook(), "s1", webhook.laneId, at(0), profiles));
  assert.equal(claimState(claimOf(offered, "lane-a"), webhook, at(30)), "Offered");
  assert.equal(workItemState(offered, "s1", facts, profiles, at(30)), "Assigned");
  assert.equal(claimState(claimOf(offered, "lane-a"), webhook, at(31)), "Expired");
  assert.equal(refused(ack(offered, "s1", "lane-a", 1, at(31), profiles)), "ack-ttl-expired");
  assert.equal(workItemState(offered, "s1", facts, profiles, at(31)), "Ready");
});

test("an acknowledged claim is Active, Working on progress, Stalled after silence", () => {
  const book = held();
  assert.equal(claimState(claimOf(book, "lane-a"), webhook, at(2)), "Active");
  assert.equal(workItemState(book, "s1", facts, profiles, at(2)), "Claimed");
  const working = ok(heartbeat(book, "s1", "lane-a", 1, "progress", at(10)));
  assert.equal(claimState(claimOf(working, "lane-a"), webhook, at(20)), "Working");
  assert.equal(workItemState(working, "s1", facts, profiles, at(20)), "Working");
  assert.equal(claimState(claimOf(working, "lane-a"), webhook, at(100)), "Working");
  assert.equal(claimState(claimOf(working, "lane-a"), webhook, at(101)), "Stalled");
});

test("a silent human claim waits for contact instead of stalling", () => {
  const book = held(human);
  assert.equal(claimState(claimOf(book, "lane-h"), human, at(200)), "Active");
  assert.equal(claimState(claimOf(book, "lane-h"), human, at(1 + 24 * 60 + 1)), "AwaitingContact");
});

test("a live holder cannot be displaced; a stale one is fenced by a new epoch", () => {
  const book = held();
  assert.equal(refused(offer(book, "s1", other.laneId, at(50), profiles)), "holder-live");
  const renewed = ok(heartbeat(book, "s1", "lane-a", 1, "alive", at(80)));
  assert.equal(refused(offer(renewed, "s1", other.laneId, at(160), profiles)), "holder-live");
  const reassigned = ok(offer(renewed, "s1", other.laneId, at(171), profiles));
  assert.equal(reassigned.epochs["s1"], 2);
  assert.equal(claimState(claimOf(reassigned, "lane-a"), webhook, at(171)), "Expired");
  assert.equal(refused(commit(reassigned, "s1", "lane-a", 1, at(172), profiles)), "stale-epoch");
  assert.equal(refused(heartbeat(reassigned, "s1", "lane-a", 1, "alive", at(172))), "stale-epoch");
  const taken = ok(ack(reassigned, "s1", "lane-b", 2, at(173), profiles));
  const done = ok(commit(taken, "s1", "lane-b", 2, at(174), profiles));
  assert.equal(claimState(claimOf(done, "lane-b"), other, at(175)), "Completed");
  assert.equal(workItemState(done, "s1", facts, profiles, at(175)), "Done");
  assert.equal(refused(offer(done, "s1", webhook.laneId, at(500), profiles)), "stage-done");
});

test("a stalled holder that was not yet reassigned still cannot commit", () => {
  const book = held();
  assert.equal(refused(commit(book, "s1", "lane-a", 1, at(92), profiles)), "lease-stale");
  assert.equal(refused(commit(book, "s1", "lane-b", 1, at(10), profiles)), "not-holder");
  assert.equal(ok(commit(book, "s1", "lane-a", 1, at(91), profiles)).claims.at(-1)?.closed, "Completed");
});

test("release and transfer ban the same pair for the 2-hour cooldown", () => {
  const released = ok(release(held(), "s1", "lane-a", 1, at(10)));
  assert.equal(claimState(claimOf(released, "lane-a"), webhook, at(11)), "Released");
  assert.equal(refused(offer(released, "s1", webhook.laneId, at(129), profiles)), "pair-cooldown");
  assert.equal(ok(offer(released, "s1", webhook.laneId, at(130), profiles)).epochs["s1"], 2);
  assert.equal(ok(offer(released, "s1", other.laneId, at(11), profiles)).epochs["s1"], 2);

  const moved = ok(transfer(held(), "s1", "lane-a", 1, "lane-b", at(20)));
  assert.equal(claimState(claimOf(moved, "lane-a"), webhook, at(21)), "Transferred");
  assert.equal(claimState(claimOf(moved, "lane-b"), other, at(21)), "Active");
  assert.equal(refused(commit(moved, "s1", "lane-a", 1, at(21), profiles)), "stale-epoch");
  assert.equal(refused(transfer(moved, "s1", "lane-b", 2, "lane-a", at(30))), "pair-cooldown");
});

test("a fenced stale holder is also banned from the same stage for the cooldown", () => {
  const reassigned = ok(offer(held(), "s1", other.laneId, at(92), profiles));
  const lapsed = at(92 + 16);
  assert.equal(claimState(claimOf(reassigned, "lane-b"), other, lapsed), "Expired");
  assert.equal(refused(offer(reassigned, "s1", webhook.laneId, lapsed, profiles)), "pair-cooldown");
  assert.equal(ok(offer(reassigned, "s1", webhook.laneId, at(92 + 120), profiles)).epochs["s1"], 3);
});

test("work item state composes help, review and source facts over the claims", () => {
  const book = held();
  assert.equal(workItemState(emptyBook(), "s1", { ...facts, dependenciesMet: false }, profiles, at(0)), "Unclaimed");
  assert.equal(workItemState(book, "s1", { ...facts, sourceBlocked: true }, profiles, at(2)), "BlockedSource");
  assert.equal(workItemState(book, "s1", { ...facts, help: ["blocked-external"] }, profiles, at(2)), "Blocked");
  assert.equal(workItemState(book, "s1", { ...facts, help: ["stuck", "blocked-external"] }, profiles, at(2)), "NeedsHelp");
  assert.equal(workItemState(book, "s1", { ...facts, underReview: true }, profiles, at(2)), "UnderReview");
});

test("the clock never runs backwards and replay is deterministic", () => {
  const book = held();
  assert.equal(refused(heartbeat(book, "s1", "lane-a", 1, "alive", at(0))), "clock-regressed");
  assert.deepEqual(held(), book);
  assert.equal(refused(ack(book, "s1", "lane-a", 1, at(3), profiles)), "not-offered");
});

test("runtime vocabulary and defaults do not drift from the tracker statement", async () => {
  const tracker = await import("../tools/tracker/src/types.js");
  const { negotiation: _n, agingIntervalMinutes: _a, maxAgeBonus: _m, recentProgressWindowMinutes: _r, systemWipCap: _s, ...shared } =
    tracker.DEFAULT_PARAMS;
  assert.deepEqual(shared, DEFAULT_LEASE_PARAMS);
});
