import type { ArtifactRef } from "./artifacts.js";
import type { MeetingOccurrence } from "./timetable.js";

// Notice and date candidate extraction (F4, unit U43): the deterministic
// half of the notice pipeline. SPEC §5 draws the boundary this unit sits
// on: extraction of date expressions from a fetched body is code
// (deterministic), while classification, summarization, and semantic
// judgment are model work. This unit is the code half only — it scans a
// collected notice body (RawItem) or a stitched transcript (Transcript)
// with fixed rules and emits the date/period expressions it finds as
// candidates, each carrying the exact source span it came from. Event
// kind classification and summaries are a later unit's model work and
// are deliberately absent here; the calendar apply (U44) consumes these
// candidates.
//
// Honesty rules, from F4-R1/R3/R9:
// - The body is the evidence, never the title: only the body text (or
//   the transcript text) is scanned, and every candidate's span must
//   slice back to the candidate's own text in that source.
// - An expression the rules cannot anchor to a calendar date stays a
//   candidate with status "unresolved" and a reason — it is never
//   promoted to a fabricated appointment. "다음 시간" (next class) and a
//   bare weekday have no calendar anchor; a stated weekday that
//   contradicts the resolved date voids the resolution instead of
//   picking a side.
// - Relative expressions resolve only against the source's own
//   occurrence time (when it occurred, or when the item was modified).
//   The observed (processing) time fills in an unstated year but never
//   anchors "내일": without an occurrence time they stay unresolved.

// One date/period expression found in the source text. `date` is the
// resolved calendar date (Asia/Seoul) as YYYY-MM-DD; a period carries
// `endDate` as well. `time` is a directly attached time expression in
// 24-hour HH:mm form. All three are null while the candidate is
// unresolved, and `reason` then says why. `basis` records how a resolved
// value was derived: "absolute" (fully stated in the text), "inferred"
// (the year was filled in from the reference instant), or "relative"
// (a relative expression resolved against the reference instant).
// For a period, `date` is its start and `endDate` its end; the deadline
// is the END, and `time` belongs to `endDate`.
//
// `flags` name what a resolved candidate still leaves open, so a reader
// never mistakes a choice the text did not make for a stated fact:
// - "midnight-day-ambiguous": 자정 / 밤 12시 / 24:00. Korean usage means
//   either the start or the end of the stated day. `time` is "00:00" on
//   the stated date (the earlier reading); the day is NOT decided.
// - "time-unresolved": a time is attached but cannot be read without
//   guessing (a bare "2시" is 02:00 or 14:00). `time` stays null.
export type DateCandidateFlag = "midnight-day-ambiguous" | "time-unresolved";
export interface DateCandidate {
  text: string;
  span: { start: number; end: number };
  status: "resolved" | "unresolved";
  basis: "absolute" | "inferred" | "relative" | null;
  date: string | null;
  endDate: string | null;
  time: string | null;
  weekday: string | null;
  reason: string | null;
  flags: readonly DateCandidateFlag[];
  // Transcript sources only: the index of the transcript segment whose
  // text contains this candidate's span, so the candidate also anchors
  // to a playback range. Null for notice sources and unmappable spans.
  segmentIndex: number | null;
}

export interface NoticeDateDigestData {
  // Digests published before semester caching have no extraction key.
  cacheKey?: string;
  source: ArtifactRef;
  sourceKind: "notice" | "transcript";
  itemId: string; courseKey: string;
  // "partial" when the source is a transcript with missing chunks: the
  // candidates cover only the chunks present, so their absence proves
  // nothing. The digest artifact's own state is then "partial" too.
  sourceStatus: "complete" | "partial";
  // The instant relative expressions were resolved against, and which
  // recorded time of the source it came from. Both null only when the
  // source carried no usable time at all.
  referenceInstant: string | null;
  referenceBasis: "source-occurred-at" | "item-modified-at" | "observed-at" | null;
  candidates: readonly DateCandidate[];
}

export interface ExtractDateCandidatesInput {
  tenantId: string; userId: string; runId: string; source: ArtifactRef;
}
export type ExtractDateCandidatesOutput =
  | { status: "extracted"; digest: ArtifactRef; detail: NoticeDateDigestData }
  | { status: "refused"; reason: string };

// Calendar apply (F4, unit U44): the deterministic half that turns
// EVERY digest candidate into one internal calendar event — none is
// dropped. The state vocabulary is the spec's (F4 plan: proposed /
// confirmed / cancelled / superseded); the agent proposes, the user
// confirms:
// - A candidate applies as a "confirmed" event only when nothing is
//   left open: it is resolved, carries no flag, and its date+time slot
//   for the course is not held by a different confirmed event.
// - Everything else is a "proposed" event — the item waiting for the
//   user's confirmation — with the open point in `reason`: an
//   unresolved candidate (no placement; a date is never fabricated,
//   F4-R9), a flagged candidate (`candidate.flags` names what the text
//   did not decide), or a slot conflict (the holder is named; nothing
//   is forced).
// - A changed notice supersedes the prior event revision: the same
//   event key advances to a new revision whose `supersedesRevision`
//   names the revision it replaces, instead of an unrelated duplicate
//   appearing (F4-R10). The replaced revision stays readable on the
//   chain — that chain is what "superseded" means here.
// - Cancellation is a state transition, never a deletion: when a newer
//   digest revision of the same source no longer contains the candidate
//   an event was applied from (the expression was removed), the event
//   advances to a "cancelled"
//   revision with the reason recorded, and its earlier revisions stay
//   readable. The cancellation lands on the event and its exact class
//   occurrence; the timetable itself is never modified (F4-R2).
//
// Event identity is a stable semantic key: the digest chain of one
// source item plus the candidate's ordinal in that digest (U43 emits
// candidates in span order, deterministically), so re-applying the same
// digest is a no-op and a changed notice updates the same events.

export type CalendarEventStatus = "proposed" | "confirmed" | "cancelled";

// The exact meeting occurrence an event lands on, when its date is one
// of the course's meeting days in the U29 timetable. The meetings are
// the timetable's own period wording, carried verbatim — the timetable
// artifact is evidence, never edited by an apply (F4-R2).
export type CalendarOccurrence = MeetingOccurrence;

export interface CalendarEventData {
  eventKey: string;
  status: CalendarEventStatus;
  // Why the event is proposed (what the user must confirm) or
  // cancelled; null exactly when the event is confirmed.
  reason: string | null;
  courseKey: string; itemId: string;
  // The candidate's ordinal in its digest, and the candidate itself,
  // verbatim — the event opens its exact source span through `source`.
  candidateIndex: number;
  candidate: DateCandidate;
  // Where the event sits on the calendar. For a period candidate the
  // event is its DEADLINE: `date` is the period's end, `time` the time
  // attached to that end, and `periodStart` the period's first day.
  // A single date has `periodStart` null. All three are null while the
  // candidate is unresolved — the event is then a proposal with no
  // placement, never a guessed one.
  date: string | null;
  time: string | null;
  periodStart: string | null;
  // The digest revision this event revision was applied from, and that
  // digest's own source revision (the notice or transcript).
  digest: ArtifactRef;
  source: ArtifactRef;
  occurrence: CalendarOccurrence | null;
  // The prior head revision of this same event that this revision
  // replaces (an update or a cancellation), or null when this revision
  // created the event.
  supersedesRevision: string | null;
  // U82: present only on the effective event derived from the student's own decision (내가 확정) on a proposal: the
  // date and time above are then the student's, and `school` is what the school's text said, kept for the student to see.
  decidedBy?: CalendarStudentDecision;
}

export interface CalendarStudentDecision {
  by: "student";
  event: ArtifactRef; // the event revision the student decided on
  open: readonly string[]; // what the school's text left open when the student decided
  school: { status: CalendarEventStatus; reason: string | null; date: string | null; time: string | null };
}

export interface CalendarEventChange {
  eventKey: string; event: ArtifactRef; candidateIndex: number;
  change: "created" | "updated" | "cancelled" | "proposed" | "unchanged";
}

export interface ApplyCalendarInput {
  tenantId: string; userId: string; runId: string;
  digest: ArtifactRef;
  // Optional U29 timetable revision: when present, events whose date
  // is a meeting day of their course link that exact occurrence.
  timetable?: ArtifactRef;
}
export type ApplyCalendarOutput =
  | { status: "applied"; digest: ArtifactRef;
      // One entry per candidate of the digest, in candidate order,
      // followed by cancellations of events whose candidate is gone.
      changes: readonly CalendarEventChange[] }
  | { status: "refused"; reason: string };

export interface ReadCalendarEventInput {
  tenantId: string; userId: string; event: ArtifactRef;
}
export type ReadCalendarEventOutput =
  | { status: "found"; event: ArtifactRef; detail: CalendarEventData }
  | { status: "absent" };

export interface ListCalendarEventsInput { tenantId: string; userId: string; cursor?: string }
export interface ListCalendarEventsOutput {
  events: readonly CalendarEventData[]; cursor: string | null;
  // DP04.34, aligned with `events`: each event's head revision and the student's decision on it. `decision` is null when
  // there is none or it was undone; `decisionStale` is true when the latest decision was made on an older revision of
  // the event (the notice changed), so it no longer applies and the event reads as its own status again.
  // U118: `decisionRevision` is the decision chain's head revision (null when the event never had a decision); a decide
  // request names it back as its `decisionBase`.
  heads?: readonly { event: ArtifactRef; decision: CalendarDecisionData | null; decisionStale: boolean; decisionRevision: string | null }[];
}

// Student decisions on proposed events (DP04.34; F4-R2, F4-R9: the agent proposes, the user confirms). A decision is
// stored on its own chain beside the event (`calendar-decisions/<event artifactId>`), so the source text, the event and
// calendar-apply's own status are never rewritten. Each decision names the exact event revision it was made on.
// - "confirmed": the student confirms a proposed event on a date the candidate itself names; a time is kept only when
//   the event carries one (never invented). `open` records what the source left open (the candidate's flags,
//   "unresolved", or the conflict's holding event) so the confirmation reads as the student's, not the school's.
// - "dismissed": the student sets the proposal aside. "none": an undo, back to 제안. History stays on the chain.
export type CalendarDecisionKind = "confirmed" | "dismissed" | "none";
export interface CalendarDecisionData {
  eventKey: string;
  event: ArtifactRef;
  decision: CalendarDecisionKind;
  date: string | null;
  time: string | null;
  open: readonly string[];
  supersedesRevision: string | null;
}
export interface DecideCalendarEventInput {
  tenantId: string; userId: string; runId: string;
  event: ArtifactRef;
  decision: "confirm" | "dismiss" | "undo";
  date?: string;
  // U118: the decision revision the student's row was shown (null for none). A different current one is refused as
  // "changed", so a press in a stale tab never silently replaces a newer decision.
  decisionBase: string | null;
}
export type DecideCalendarEventOutput =
  | { status: "decided"; decision: ArtifactRef; detail: CalendarDecisionData }
  // The named event revision is not the head any more (the notice changed) or the event is gone: nothing is recorded,
  // and the current head comes back so the student decides on what is there now.
  | { status: "moved"; current: ArtifactRef | null }
  // U118: the decision changed since the student's row was shown (another tab or device): nothing is recorded, and the
  // current decision (null when none stands) and its revision come back so the row shows what stands now.
  | { status: "changed"; current: CalendarDecisionData | null; decisionRevision: string | null }
  | { status: "refused"; reason: string };
