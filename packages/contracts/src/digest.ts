import type { ArtifactRef } from "./artifacts.js";
import type { Weekday } from "./timetable.js";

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
// - Relative expressions resolve only against a recorded reference
//   instant taken from the source artifact itself (when it occurred,
//   when the item was modified, or when it was observed — the basis is
//   stored with the digest). Without one they stay unresolved.

// One date/period expression found in the source text. `date` is the
// resolved calendar date (Asia/Seoul) as YYYY-MM-DD; a period carries
// `endDate` as well. `time` is a directly attached time expression in
// 24-hour HH:mm form. All three are null while the candidate is
// unresolved, and `reason` then says why. `basis` records how a resolved
// value was derived: "absolute" (fully stated in the text), "inferred"
// (the year was filled in from the reference instant), or "relative"
// (a relative expression resolved against the reference instant).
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
  // Transcript sources only: the index of the transcript segment whose
  // text contains this candidate's span, so the candidate also anchors
  // to a playback range. Null for notice sources and unmappable spans.
  segmentIndex: number | null;
}

export interface NoticeDateDigestData {
  source: ArtifactRef;
  sourceKind: "notice" | "transcript";
  itemId: string; courseKey: string;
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

// Calendar apply (F4, unit U44): the deterministic half that turns a
// digest's resolved candidates into the service's internal calendar
// events. The state vocabulary is the spec's (F4 plan: proposed /
// confirmed / cancelled / superseded):
// - A resolved candidate applies as a "confirmed" event, unless its
//   date+time slot for the course is already held by a different
//   confirmed event — conflicting dates stay "proposed" (F4-R9), with
//   the holder named in `reason`; nothing is forced.
// - An unresolved candidate never becomes an event (F4-R9).
// - A changed notice supersedes the prior event revision: the same
//   event key advances to a new revision whose `supersedesRevision`
//   names the revision it replaces, instead of an unrelated duplicate
//   appearing (F4-R10). The replaced revision stays readable on the
//   chain — that chain is what "superseded" means here.
// - Cancellation is a state transition, never a deletion: when a newer
//   digest revision of the same source no longer resolves the candidate
//   an event was applied from (the expression was removed, or it no
//   longer anchors to a date), the event advances to a "cancelled"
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
export interface CalendarOccurrence {
  courseKey: string; date: string; dayOfWeek: Weekday;
  meetings: readonly { periodText: string; room: string }[];
}

export interface CalendarEventData {
  eventKey: string;
  status: CalendarEventStatus;
  // Why the event is proposed or cancelled; null for a plain confirmed
  // event and for a confirmed update.
  reason: string | null;
  courseKey: string; itemId: string;
  // The candidate's ordinal in its digest, and the candidate itself,
  // verbatim — the event opens its exact source span through `source`.
  candidateIndex: number;
  candidate: DateCandidate;
  // The digest revision this event revision was applied from, and that
  // digest's own source revision (the notice or transcript).
  digest: ArtifactRef;
  source: ArtifactRef;
  occurrence: CalendarOccurrence | null;
  // The prior head revision of this same event that this revision
  // replaces (an update or a cancellation), or null when this revision
  // created the event.
  supersedesRevision: string | null;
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
      changes: readonly CalendarEventChange[];
      unresolvedSkipped: readonly number[] }
  | { status: "refused"; reason: string };

export interface ReadCalendarEventInput {
  tenantId: string; userId: string; event: ArtifactRef;
}
export type ReadCalendarEventOutput =
  | { status: "found"; event: ArtifactRef; detail: CalendarEventData }
  | { status: "absent" };
