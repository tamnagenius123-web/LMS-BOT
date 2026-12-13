import { z } from "zod";
import type { ArtifactRef, EvidenceRef } from "./artifacts.js";
import { browserRefSchema } from "./browser.js";
import type { CourseTarget } from "./collection.js";

// The collector compares source labels in NFC and escapes only the two key delimiters.
// Changing this encoding would change keys on timetables and notes already in the vault.
export const normalizeCoursePart = (value: string): string => value.normalize("NFC").trim().replace(/\s+/g, " ");
export const escapeTimetableKeyPart = (value: string): string => value.replace(/[%/]/g, encodeURIComponent);
export const courseKeyOf = (term: string, courseCode: string, section: string): string =>
  [term, courseCode, section].map(part => escapeTimetableKeyPart(normalizeCoursePart(part))).join("/");

export function timetableTermFromKey(key: string): string | null {
  const parts = key.split("/");
  if (parts.length !== 3) return null;
  try {
    const [term, code, section] = parts.map(decodeURIComponent);
    if (!term || !code || !section || courseKeyOf(term, code, section) !== key) return null;
    return term;
  } catch { return null; }
}

export const timetableCourseKeySchema = z.string().max(256).regex(/^\P{Cc}+$/u)
  .refine(key => timetableTermFromKey(key) !== null);
// Existing overview providers can also use opaque identifiers that predate composite timetable keys.
export const studentCourseIdSchema = z.union([browserRefSchema, timetableCourseKeySchema]);

// DP04.29: the academic term an overview describes. The id is the collector's configured ACTIVE_TERM, never a guess
// from dates; the label is the Korean name for the known "YYYY-N" shape and the id itself for anything else.
export const academicTermSchema = z.strictObject({
  id: z.string().min(1).max(32).regex(/^\P{Cc}+$/u), label: z.string().min(1).max(40).regex(/^[^<>\p{Cc}]+$/u),
});
export type AcademicTerm = z.infer<typeof academicTermSchema>;
export function academicTermOf(rawId: string): AcademicTerm | null {
  const id = normalizeCoursePart(rawId);
  if (!id) return null;
  const known = /^(\d{4})-([12])$/.exec(id);
  return { id, label: known ? `${known[1]}학년도 ${known[2]}학기` : id };
}

export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

const WEEKDAYS: readonly Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
// A real calendar date written YYYY-MM-DD (the Asia/Seoul local date of a class), or null.
export function weekdayOfDate(date: string): Weekday | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const [y, m, d] = date.split("-").map(Number), at = new Date(Date.UTC(y!, m! - 1, d!));
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== m! - 1 || at.getUTCDate() !== d) return null;
  return WEEKDAYS[(at.getUTCDay() + 6) % 7]!;
}

// The exact meeting occurrence of a course on a date (U29): the date must be one of the
// course's meeting days, and the meetings are the timetable's own period wording, verbatim.
export interface MeetingOccurrence {
  courseKey: string; date: string; dayOfWeek: Weekday;
  meetings: readonly { periodText: string; room: string }[];
}
export function meetingOccurrence(timetable: Pick<Timetable, "courses">, courseKey: string,
  date: string): MeetingOccurrence | null {
  const dayOfWeek = weekdayOfDate(date), course = timetable.courses.find(c => c.courseKey === courseKey);
  if (!dayOfWeek || !course) return null;
  const meetings = course.meetings.filter(m => m.dayOfWeek === dayOfWeek)
    .map(m => ({ periodText: m.periodText, room: m.room }));
  return meetings.length ? { courseKey, date, dayOfWeek, meetings } : null;
}

// Where a user's synced timetable (and its binding set) for one term is stored.
// The user ID is an identity, not captured text: it is escaped, never trimmed.
export const timetableArtifactId = (kind: "timetable" | "bindings", userId: string, term: string): string =>
  `${kind}/${escapeTimetableKeyPart(userId)}/${escapeTimetableKeyPart(normalizeCoursePart(term))}`;

// One meeting as captured: the day and the source's own period wording.
// Exact period values come from capture (F2 source gaps), so the wording is
// retained verbatim. It is never parsed or guessed into clock times; the only
// clock times a meeting can carry come from a versioned, cited period table
// below, by exact periodText match (decision rows, issue #819 part B; U29.2).
export interface TimetableMeeting { dayOfWeek: Weekday; periodText: string; room: string }

// The school's period -> clock-time table, as a versioned artifact. "published" cites the school page it was read
// from; entries keep that page's order, which is the period order. "unspecified" means no school source has been
// cited: it has no entries, so every meeting's clock time stays an explicit unknown (null).
export const clockTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const periodEntrySchema = z.strictObject({ periodText: z.string().min(1).max(300), start: clockTimeSchema, end: clockTimeSchema })
  .refine(entry => entry.start < entry.end, "a period must end after it starts");
const unspecifiedRef = z.strictObject({ status: z.literal("unspecified"), version: z.string().min(1).max(80), source: z.null() });
const publishedRef = z.strictObject({
  status: z.literal("published"), version: z.string().min(1).max(80),
  source: z.strictObject({ url: z.url({ protocol: /^https?$/ }), retrievedOn: z.iso.date() }),
});
// What an overview names: which table (version) its clock times came from, and its citation.
export const periodTableRefSchema = z.discriminatedUnion("status", [unspecifiedRef, publishedRef]);
export const periodTableSchema = z.discriminatedUnion("status", [
  unspecifiedRef.extend({ entries: z.tuple([]) }),
  publishedRef.extend({ entries: z.array(periodEntrySchema).min(1).max(40)
    .refine(entries => new Set(entries.map(e => e.periodText)).size === entries.length, "period wording must be unique") }),
]);
export type PeriodTable = z.infer<typeof periodTableSchema>;
export type PeriodTableRef = z.infer<typeof periodTableRefSchema>;

// Soongsil University's class periods (U29.2), from the school's own timetable: u-Saint 개인수업시간표조회
// (WebDynpro ZCMW2102), observed 2026-12-13 (BA11, tests/fixtures/ssu-observed/usaint-timetable.html). Its column 1
// labels each grid row 'N 교시 (HH:MM-HH:MM)'; each entry is that label verbatim, in grid order, with the clock times
// the label states. Nothing is guessed: any other wording ('3-4' ranges, merged periods, spacing variants) maps to
// null. Convention for the u-Saint capture (BA12.2): one meeting per grid row, with the row label verbatim as
// periodText, so a captured meeting matches its entry exactly. The citation names the app, never a session id.
export const SOONGSIL_PERIOD_TABLE: PeriodTable = periodTableSchema.parse({
  status: "published", version: "ssu-periods/usaint-zcmw2102-2026-12-13",
  source: { url: "https://ecc.ssu.ac.kr:8443/sap/bc/webdynpro/SAP/ZCMW2102", retrievedOn: "2026-12-13" },
  entries: [
    { periodText: "1 교시 (08:00-08:50)", start: "08:00", end: "08:50" },
    { periodText: "2 교시 (09:00-10:15)", start: "09:00", end: "10:15" },
    { periodText: "3 교시 (10:30-11:45)", start: "10:30", end: "11:45" },
    { periodText: "4 교시 (12:00-13:15)", start: "12:00", end: "13:15" },
    { periodText: "5 교시 (13:30-14:45)", start: "13:30", end: "14:45" },
    { periodText: "6 교시 (15:00-16:15)", start: "15:00", end: "16:15" },
    { periodText: "7 교시 (16:30-17:45)", start: "16:30", end: "17:45" },
    { periodText: "8 교시 (18:00-19:15)", start: "18:00", end: "19:15" },
    { periodText: "9 교시 (19:30-20:45)", start: "19:30", end: "20:45" },
    { periodText: "10 교시 (21:00-22:15)", start: "21:00", end: "22:15" },
  ],
});

/** True only when the table lists `next` directly after `first` (entries keep the source's period order), so a reader
 *  may draw the two as one block; any wording the table does not hold is never consecutive. */
export function periodsConsecutive(table: PeriodTable, first: string, next: string): boolean {
  const i = table.entries.findIndex(e => e.periodText === first);
  return i >= 0 && table.entries[i + 1]?.periodText === next;
}

/** Exact periodText match only; any other wording (spacing, ranges, merged periods) stays unknown. */
export function clockTimeOf(table: PeriodTable, periodText: string): { start: string; end: string } | null {
  const entry = table.entries.find(e => e.periodText === periodText);
  return entry ? { start: entry.start, end: entry.end } : null;
}

// One row of a captured timetable response. A course's identity on this side
// is (courseCode, section) within the synced term — never its title, which
// different courses can share.
export interface TimetableRecord {
  courseCode: string; title: string; section: string;
  meetings: readonly TimetableMeeting[];
}

// An observed binding candidate: this timetable identity was seen attached
// to this service course. section is null when the observation captured the
// course but not which section it belongs to; a null-section mapping can
// never bind a specific section (it stays a candidate, F2-R8).
export interface CourseMappingRecord {
  term: string; courseCode: string; section: string | null;
  service: CourseTarget["service"]; sourceId: string;
}

// A normalized course: duplicate capture rows for one identity are merged
// (meetings unioned, exact duplicates dropped) and courseKey is derived
// deterministically from term/courseCode/section, so the same capture
// always normalizes to the same course set.
export interface TimetableCourse {
  courseKey: string; courseCode: string; title: string; section: string;
  meetings: readonly TimetableMeeting[];
}

// The stored timetable: normalized courses plus the capture they came from,
// verbatim, so a stored normalized meeting opens its original capture.
export interface Timetable {
  term: string; courses: readonly TimetableCourse[];
  capture: { sourceLocator: string; records: readonly TimetableRecord[] };
}

// A binding rests on term/section/source identity only. Anything short of
// exactly one section-exact mapping leaves the course unresolved with its
// candidates named — never bound by title similarity (F2-R1, F2-R8).
export type CourseBinding =
  | { status: "bound"; term: string; section: string; target: CourseTarget; source: EvidenceRef }
  | { status: "unresolved"; courseKey: string; candidates: readonly CourseTarget[]; reason: string; source: EvidenceRef;
      // Set when the course is unwatched because its mappings contradict each other (as
      // opposed to none being observed): the same section on two services, two sources on
      // one service, or one source claimed by more than one section.
      conflict?: BindingConflict };
export type BindingConflict = "multiple-services" | "multiple-sources" | "shared-source";
export interface CourseBindingSet { term: string; bindings: readonly CourseBinding[] }

export interface TimetableSyncInput {
  tenantId: string; userId: string; syncId: string; term: string;
  capture: { sourceLocator: string; records: readonly TimetableRecord[] };
  mappings: readonly CourseMappingRecord[];
}
// The sync result names the stored revisions and the watched course set:
// targets are exactly the bound bindings, in course order; every other
// course is listed under unresolved with its reason.
export interface TimetableSyncOutput {
  status: "synced"; timetable: ArtifactRef; bindings: ArtifactRef;
  targets: readonly CourseTarget[];
  unresolved: readonly { courseKey: string; reason: string }[];
  // The unresolved courses that are unwatched because of a mapping conflict, with the
  // contradicting candidates named — a conflict is a visible result, not a silent gap.
  conflicts: readonly { courseKey: string; conflict: BindingConflict; candidates: readonly CourseTarget[] }[];
}
export interface TimetableReadInput { tenantId: string; userId: string; term: string }
export type TimetableReadOutput =
  | { status: "found"; observedAt: string; timetable: Timetable; bindings: readonly CourseBinding[] }
  | { status: "absent" };
