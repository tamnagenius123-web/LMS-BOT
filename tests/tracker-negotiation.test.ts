import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { computeClaims } from "../tools/tracker/src/claims.js";
import { buildGraph } from "../tools/tracker/src/graph.js";
import { projectNegotiations } from "../tools/tracker/src/negotiation.js";
import { buildHealthReport, renderReport } from "../tools/tracker/src/report.js";
import type { AgentProfile, Board, CoordinationEvent, NegotiationCommand } from "../tools/tracker/src/types.js";

const T0 = Date.parse("2026-11-30T00:00:00.000Z");
const MIN = 60_000;
const iso = (ms: number): string => new Date(ms).toISOString();

const board: Board = {
  revision: 1,
  units: [
    { unit_id: "A", version: "1.0.0", title: "a", predecessors: [], lane: "core", state: "claimed", claim: { owner: "holder" }, block: null },
    { unit_id: "B", version: "1.0.0", title: "b", predecessors: [], lane: "core", state: "unclaimed", claim: null, block: null },
  ],
};
const profile = (agentId: string, roles: string[] = []): AgentProfile => ({ agentId, wakeMode: "webhook", capabilities: ["core"], capacityWipHours: 8, autoAccept: [], roles });
const profiles = new Map([["holder", profile("holder")], ["req", profile("req")], ["pm", profile("pm", ["supervisor"])]]);
const neg = (eventId: string, at: number, command: NegotiationCommand): CoordinationEvent => ({ kind: "negotiation", eventId, at: iso(at), command });
const open = (kind: "join" | "takeover", generation = 1, scopes: string[] = []): NegotiationCommand => ({
  type: "open", id: "n1", kind, resource: "A", requester: "req", generation, manifestHash: "A@1.0.0",
  proposal: { scopes, children: [], evidence: ["overrun"], reason: "holder overrun" },
});

test("board claims become generation-1 grants that negotiations must cite", () => {
  const p = projectNegotiations(buildGraph(board), [neg("e1", T0, open("takeover", 7))], profiles, T0);
  assert.deepEqual(p.generations, [{ unitId: "A", holder: "holder", generation: 1 }]);
  assert.deepEqual(p.refused, [{ eventId: "e1", code: "STALE_GENERATION" }]);
  assert.equal(p.negotiations.length, 0);
});

test("holder silence escalates to the PM; a supervisor-ordered yield commits as a fenced transfer", () => {
  const events = [
    neg("e1", T0, open("takeover")),
    neg("e2", T0 + 31 * MIN, { type: "supervise", id: "n1", by: "pm", decision: "order_yield" }),
    neg("e3", T0 + 32 * MIN, { type: "commit", id: "n1", acceptedHash: "unrecorded", ttlMs: 60 * MIN }),
  ];
  const silent = projectNegotiations(buildGraph(board), events.slice(0, 1), profiles, T0 + 31 * MIN);
  assert.equal(silent.negotiations[0]?.status, "escalated");
  assert.equal(silent.negotiations[0]?.waitingOn, "supervisor");
  assert.ok(silent.actions.some((a) => a.type === "escalate" && a.target === "pm"));
  const p = projectNegotiations(buildGraph(board), events, profiles, T0 + 33 * MIN);
  assert.equal(p.negotiations[0]?.commit, "committed:COMMITTED");
  assert.deepEqual(p.generations, [{ unitId: "A", holder: "req", generation: 2 }]);
  assert.equal(p.derivedEvents.length, 1);
  const claims = computeClaims(buildGraph(board), [...events, ...p.derivedEvents], profiles, T0 + 33 * MIN);
  const a = claims.claims.filter((c) => c.unitId === "A");
  assert.deepEqual(a.map((c) => [c.agentId, c.state]), [["holder", "Transferred"], ["req", "Active"]]);
  assert.ok(claims.bans.some((b) => b.agentId === "holder" && b.unitId === "A"), "H4 cooldown applies to the yielding holder");
});

test("a non-supervisor cannot decide, and silence never transfers authority", () => {
  const events = [neg("e1", T0, open("takeover")), neg("e2", T0 + 31 * MIN, { type: "supervise", id: "n1", by: "req", decision: "approve" })];
  const p = projectNegotiations(buildGraph(board), events, profiles, T0 + 6 * 60 * MIN);
  assert.deepEqual(p.refused, [{ eventId: "e2", code: "NOT_SUPERVISOR" }]);
  assert.equal(p.negotiations[0]?.disposition, "supervisor_hold");
  assert.ok(p.actions.some((a) => a.type === "escalate" && a.target === "owner"));
  assert.deepEqual(p.generations, [{ unitId: "A", holder: "holder", generation: 1 }]);
});

test("join keeps the holder and the generation; overlapping and cooled-down claims are refused", () => {
  const events: CoordinationEvent[] = [
    neg("e1", T0, open("join", 1, ["units/A/ui/"])),
    neg("e2", T0 + MIN, { type: "respond", id: "n1", by: "holder", response: "accept" }),
    neg("e3", T0 + 2 * MIN, { type: "commit", id: "n1", ttlMs: MIN }),
    { kind: "claim", eventId: "c1", at: iso(T0 + 3 * MIN), unitId: "B", agentId: "x", role: "primary", epoch: 0, writeScope: ["units/A/"] },
    { kind: "claim", eventId: "c2", at: iso(T0 + 4 * MIN), unitId: "B", agentId: "y", role: "primary", epoch: 0 },
    { kind: "release", eventId: "c3", at: iso(T0 + 5 * MIN), unitId: "B", agentId: "y" },
    { kind: "claim", eventId: "c4", at: iso(T0 + 6 * MIN), unitId: "B", agentId: "y", role: "primary", epoch: 0 },
  ];
  const p = projectNegotiations(buildGraph(board), events, profiles, T0 + 7 * MIN);
  assert.equal(p.negotiations[0]?.commit, "committed:COMMITTED");
  assert.deepEqual(p.generations, [{ unitId: "A", holder: "holder", generation: 1 }]);
  assert.deepEqual(p.refused, [{ eventId: "c1", code: "SCOPE_OVERLAP" }, { eventId: "c4", code: "COOLDOWN" }]);
});

test("an event with an unusable timestamp is refused by the authoritative clock, not turned into a grant", () => {
  const bad: CoordinationEvent = { kind: "claim", eventId: "c-bad", at: "not-a-time", unitId: "B", agentId: "x", role: "primary", epoch: 0 };
  const p = projectNegotiations(buildGraph(board), [bad], profiles, T0);
  assert.deepEqual(p.refused, [{ eventId: "c-bad", code: "CLOCK_REGRESSION" }]);
  assert.deepEqual(p.generations, [{ unitId: "A", holder: "holder", generation: 1 }]);
});

test("yield signals for an open takeover come from recorded PERT estimates, never invented", () => {
  const est = (agentId: string, h: number): CoordinationEvent => ({ kind: "estimate", eventId: "est-" + agentId, at: iso(T0), unitId: "A", agentId, estimate: { optimistic: h, mostLikely: h, pessimistic: h } });
  const withEst = projectNegotiations(buildGraph(board), [est("holder", 10), est("req", 2), neg("e1", T0, open("takeover"))], profiles, T0 + MIN);
  const a = withEst.actions.find((x) => x.type === "negotiation_proposal");
  assert.equal(a?.type === "negotiation_proposal" && a.recommendation, "propose_takeover");
  const without = projectNegotiations(buildGraph(board), [neg("e1", T0, open("takeover"))], profiles, T0 + MIN);
  const b = without.actions.find((x) => x.type === "negotiation_proposal");
  assert.equal(b?.type === "negotiation_proposal" && b.recommendation, "no_action");
  assert.ok(b?.type === "negotiation_proposal" && b.reasons.includes("missing:holderRemainingMin"));
});

test("the health report carries and renders the negotiation section", () => {
  const { report } = buildHealthReport(board, [neg("e1", T0, open("takeover"))], profiles, T0 + MIN);
  assert.equal(report.negotiation.negotiations.length, 1);
  const text = renderReport(report);
  assert.match(text, /claim negotiations — open 1, closed 0/);
  assert.match(text, /n1 {2}A takeover req -> holder holder g1: awaiting_holder, waiting on holder/);
});

test("installation conformance: the vendored kernel matches its manifest byte for byte", () => {
  const dir = new URL("../tools/orchestration/", import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL("MANIFEST.json", dir), "utf8")) as { files: Record<string, string> };
  for (const [file, hash] of Object.entries(manifest.files)) {
    const actual = createHash("sha256").update(readFileSync(new URL("kernel/" + file, dir))).digest("hex");
    assert.equal(actual, hash, `${file} drifted from the installed kernel; re-install from upstream instead of editing`);
  }
  assert.deepEqual(readdirSync(new URL("kernel/", dir)).sort(), Object.keys(manifest.files).sort());
});
