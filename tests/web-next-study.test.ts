import assert from "node:assert/strict";
import test from "node:test";
import type { CalendarPage } from "../apps/web/src/live/applied-calendar.js";
import { deadlineLabel, entryLine, nextStudyPlan, nextStudyState } from "../apps/web/src/live/next-study.js";
import type { DraftPage } from "../apps/web/src/live/study-drafts.js";
import type { StudentOverview } from "../apps/web/src/student-live.js";

// SK06.1: the next-study adapter over the overview, study drafts and applied calendar the web already reads.
const overview: StudentOverview = { status: "ready", updatedAt: null, courses: [
  { id: "A", name: "과목 A", schedule: null, room: null }, { id: "B", name: "과목 B", schedule: null, room: null }] };
const row = (id: string, courseKey: string, weekKey: string, patch: object = {}) => ({ draft: { artifactId: `study/${id}`, revisionId: "r1" },
  title: `${id} 복습`, overview: "", courseKey, weekKey, state: "draft" as const, observedAt: "2026-09-14T00:00:00Z", publication: null,
  units: [], violations: [], ...patch });
const drafts: DraftPage = { cursor: null, drafts: [row("a2", "A", "2026-W38"), row("b1", "B", "2026-W37"), row("a1", "A", "2026-W37"),
  row("bad", "A", "2026-W36", { violations: ["uncited"] }), row("failed", "B", "2026-W36", { state: "failed" }), row("other", "Z", "2026-W30")] };
const event = (eventKey: string, courseKey: string, date: string | null, status: "confirmed" | "proposed" | "cancelled") =>
  ({ eventKey, courseKey, status, date, time: null, periodStart: null, reason: null, source: { artifactId: "n", revisionId: "1" },
    candidate: {} as never });
const calendar = (patch: Partial<CalendarPage> = {}): CalendarPage => ({ state: "ready", pending: false, cursor: null, events: [
  event("past", "A", "2026-09-10", "confirmed"), event("a-final", "A", "2026-09-30", "confirmed"),
  event("b-cand", "B", "2026-09-20", "proposed"), event("b-cancel", "B", "2026-09-16", "cancelled")], ...patch });
const TODAY = "2026-09-15";

test("no courses and courses without study pages say so instead of inventing actions", () => {
  assert.deepEqual(nextStudyState({ overview: null, drafts, calendar: calendar() }, TODAY), { kind: "no-courses" });
  assert.deepEqual(nextStudyState({ overview: { status: "ready", courses: [], updatedAt: null }, drafts, calendar: calendar() }, TODAY), { kind: "no-courses" });
  assert.deepEqual(nextStudyState({ overview, drafts: { cursor: null, drafts: [row("x", "A", "2026-W37", { state: "failed" })] }, calendar: calendar() }, TODAY), { kind: "no-pages" });
});

test("actions are usable study pages of enrolled courses, ordered by confirmed deadline then week, with labelled deadlines", async () => {
  const state = nextStudyState({ overview, drafts, calendar: calendar() }, TODAY);
  assert.equal(state.kind, "ready"); if (state.kind !== "ready") return;
  assert.equal(state.calendar, "fresh");
  const plan = await nextStudyPlan(state.input);
  assert.deepEqual(plan.remaining.map(e => e.id), ["study/a1", "study/a2", "study/b1"], "A has the confirmed deadline; then week order");
  assert.deepEqual(plan.remaining.map(e => deadlineLabel(e, "fresh")), ["마감 9/30(수) · 확정", "마감 9/30(수) · 확정", "마감 후보 9/20(일) · 확인 전"]);
  assert.ok(plan.remaining.every(e => e.evidence && e.evidence.revisionId === "r1"));
  assert.equal(plan.timeBox, null);
  assert.equal(plan.reason, "decider_unavailable");
});

test("a pending, paged or unavailable calendar is stale: deadlines are unknown, never absent", async () => {
  for (const cal of [calendar({ pending: true }), calendar({ cursor: "more" }), calendar({ state: "unavailable" })]) {
    const state = nextStudyState({ overview, drafts, calendar: cal }, TODAY);
    assert.equal(state.kind === "ready" && state.calendar, "stale");
    if (state.kind !== "ready") continue;
    const plan = await nextStudyPlan(state.input);
    assert.equal(plan.deadlines, "unknown");
    assert.ok(plan.remaining.every(e => e.deadline === null && deadlineLabel(e, "stale") === "마감 모름"));
  }
  // No calendar read at all (calendarPage is a no-op until the account is verified): unknown, never "reading".
  const unread = nextStudyState({ overview, drafts, calendar: undefined }, TODAY);
  assert.equal(unread.kind === "ready" && unread.calendar, "unread");
  if (unread.kind === "ready") assert.ok((await nextStudyPlan(unread.input)).remaining.every(e => e.deadline === null && deadlineLabel(e, "unread") === "마감 모름"));
  const loading = nextStudyState({ overview, drafts, calendar: calendar({ state: "loading" }) }, TODAY);
  assert.equal(loading.kind === "ready" && loading.calendar, "loading");
});

// U124: a row names the course week the way the 복습 노트 page does (weekWords): an ISO week key is its Monday–Sunday
// dates, never the ISO week number as N주차; an unreadable key is 주 모름, never the raw key.
test("a row names its week by its dates, not the ISO week number", async () => {
  const state = nextStudyState({ overview, drafts, calendar: calendar() }, TODAY);
  if (state.kind !== "ready") throw new Error(state.kind);
  const plan = await nextStudyPlan(state.input), name = (k: string) => k === "A" ? "과목 A" : "과목 B";
  assert.deepEqual(plan.remaining.map(e => entryLine(e, name)), ["a1 복습 · 과목 A · 9/7(월)–9/13(일)",
    "a2 복습 · 과목 A · 9/14(월)–9/20(일)", "b1 복습 · 과목 B · 9/7(월)–9/13(일)"]);
  const odd = { ...plan.remaining[0]!, evidence: { ...plan.remaining[0]!.evidence!, weekKey: "spring" } };
  assert.equal(entryLine(odd, name), "a1 복습 · 과목 A · 주 모름");
});
