import assert from "node:assert/strict";
import test from "node:test";
import type { CalendarDecisionData, CalendarEventData } from "../packages/contracts/src/digest.js";
import { decidedEvent } from "../packages/core/src/calendar-decided.js";

// U82: the one fold every date reader uses (reminders, the Google export, the removed-item gate).
const T = "tenant-a";
const proposal: CalendarEventData = {
  eventKey: "c#i#0", status: "proposed", reason: "the source text leaves this open (time-unresolved)", courseKey: "c", itemId: "i",
  candidateIndex: 0, candidate: { text: "12월 17일 2시", span: { start: 0, end: 9 }, status: "resolved", basis: "absolute",
    date: "2026-12-17", endDate: null, time: null, weekday: null, reason: null, flags: ["time-unresolved"], segmentIndex: null },
  date: "2026-12-17", time: null, periodStart: null, digest: { tenantId: T, artifactId: "d", revisionId: "r" },
  source: { tenantId: T, artifactId: "n", revisionId: "r" }, occurrence: null, supersedesRevision: null,
};
const decision = (kind: CalendarDecisionData["decision"], date: string | null = "2026-12-17"): CalendarDecisionData => ({
  eventKey: "c#i#0", event: { tenantId: T, artifactId: "calendar-events/x", revisionId: "ev-1" }, decision: kind,
  date: kind === "confirmed" ? date : null, time: null, open: ["time-unresolved"], supersedesRevision: null });

test("a student confirmation is the effective date, labelled as the student's, with the school's own values kept", () => {
  const out = decidedEvent(proposal, { decision: decision("confirmed"), decisionStale: false })!;
  assert.equal(out.status, "confirmed"); assert.equal(out.reason, null);
  assert.deepEqual([out.date, out.time], ["2026-12-17", null]);
  assert.deepEqual(out.decidedBy, { by: "student", event: decision("confirmed").event, open: ["time-unresolved"],
    school: { status: "proposed", reason: proposal.reason, date: "2026-12-17", time: null } });
  assert.deepEqual(out.candidate, proposal.candidate, "the school's text is never rewritten");
  assert.equal(proposal.status, "proposed", "the stored event is not mutated");
});

test("a dismissal removes the event; no decision, an undone one or a stale one leaves it as the school said", () => {
  assert.equal(decidedEvent(proposal, { decision: decision("dismissed") }), null);
  for (const head of [undefined, null, { decision: null }, { decision: decision("confirmed"), decisionStale: true },
    { decision: decision("dismissed"), decisionStale: true }]) assert.equal(decidedEvent(proposal, head), proposal);
});

test("a decision never changes an event that is not a proposal, nor another event's", () => {
  const confirmed = { ...proposal, status: "confirmed" as const, reason: null, time: "10:00" };
  assert.equal(decidedEvent(confirmed, { decision: decision("dismissed") }), confirmed);
  assert.equal(decidedEvent({ ...proposal, eventKey: "other" }, { decision: decision("confirmed") })?.status, "proposed");
});
