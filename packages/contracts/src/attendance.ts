// U33 (F3-R9, F3-R13): one observed attendance status per item, judged only by the
// literal '출석' marker in the 출결현황 status cell (ORIGINALS_FIELDS §2, BA11).
// A progress rate is never an input to this type. Anything not positively observed
// is "unconfirmed" with a reason; nothing is guessed.

// The only page this status is read from, with placeholders only (BA11 register).
export const ATTENDANCE_SOURCE_LOCATOR = "https://canvas.ssu.ac.kr/courses/<canvas_id>/external_tools/73";

export type AttendanceUnconfirmedReason =
  | "status-cell-missing" // the row has no td.xnlaltas-table-column-attendance_status
  | "status-cell-empty" // the third observed form: an empty status cell (미결)
  | "marker-span-missing" // the cell has content but no status span as a direct child
  | "marker-ambiguous" // more than one status span in one cell
  | "marker-unknown-class" // a status span whose class is neither attendance nor absent
  | "marker-text-mismatch" // a known class whose trimmed text is not its literal word
  | "form-unobserved"; // a 지각 or 유고결석 form: never observed as a row, so never judged

export interface AttendanceEvidence {
  sourceLocator: typeof ATTENDANCE_SOURCE_LOCATOR;
  // The CSS selector that matched: the attended or absent marker, or the status cell.
  selector: string;
  // Week (주차) and lesson (차시) cell text as read, trimmed; null when the cell is absent.
  week: string | null;
  lesson: string | null;
}

interface AttendanceObservation {
  // ISO 8601 time the page content was observed (supplied by the caller that read it).
  observedAt: string;
  evidence: AttendanceEvidence;
}

export type AttendanceStatus =
  | (AttendanceObservation & { state: "attended"; marker: "출석" })
  | (AttendanceObservation & { state: "not-attended"; marker: "결석" })
  // marker carries the trimmed cell or span text as observed, or null when there was none.
  | (AttendanceObservation & { state: "unconfirmed"; marker: string | null; reason: AttendanceUnconfirmedReason });

// U34.1 (F3-R11, F3-R12; owner semantics (c) on U34): the student opts in once per course and term; after that the
// executor (U34) may attend quietly, and stops and asks when the marker disagrees with expectation or is ambiguous.
// The opt-in is the only authority to act. Every grant and revoke is a new version; nothing is ever overwritten.
// This unit records and gates; it never plays a video, clicks the check bar or writes to the LMS.

// The F3-R10 action sequence (play to completion, then the learning-status check bar). The only action scope.
export const ATTENDANCE_ACTION = "online-attendance" as const;
export type AttendanceAction = typeof ATTENDANCE_ACTION;

export interface AttendanceOptIn {
  courseKey: string;
  term: string;
  action: AttendanceAction;
  // 1 for the first grant; each later grant or revoke of the same scope is the next integer.
  version: number;
  // ISO 8601 time the grant in force was made, and the end of its validity (the term's end).
  grantedAt: string;
  expiresAt: string;
  // ISO 8601 time this version revoked the grant; null while the grant stands.
  revokedAt: string | null;
}

// planned: verified and about to act. dispatched: the action ran and its outcome is not read back yet.
// unknown: the action may or may not have run (a lost answer, a crash). reconciled: the post-action status was read.
export type AttendanceDispatchState = "planned" | "dispatched" | "unknown" | "reconciled";

export interface AttendanceAttempt {
  // Idempotency key of one action on one lecture item: the same item never gets two live attempts.
  attemptKey: string;
  courseKey: string;
  term: string;
  action: AttendanceAction;
  // The lecture item, as U33 reads its row: week (주차) and lesson (차시).
  item: { week: string; lesson: string };
  optInVersion: number;
  // The U33 status verified immediately before dispatch, and the U33 readback after acting (null until read).
  preDispatch: AttendanceStatus;
  state: AttendanceDispatchState;
  postAction: AttendanceStatus | null;
  createdAt: string;
  updatedAt: string;
}

// Why the gate refuses. Each is a named stop; the ones marked ask need the student before any attempt.
export type AttendanceGateRefusal =
  | "no-opt-in" // nothing granted for this course, term and action
  | "opt-in-revoked"
  | "opt-in-expired"
  | "no-session" // no current school session to act in
  | "no-lease" // no run lease held for this attempt
  | "prior-outcome-unknown" // an earlier attempt on this item was dispatched or is unknown, not yet reconciled
  | "already-attended" // the literal 출석 is already displayed
  | "status-unconfirmed" // ask: the marker cannot be read with certainty
  | "status-mismatch"; // ask: the observed row is not the item expected

export type AttendanceGateDecision =
  | { allow: true; optInVersion: number }
  | { allow: false; reason: AttendanceGateRefusal; ask: boolean };

// U34.1: the student route's readback. One row per course in the current overview; a course whose id is not a
// timetable key with a known term end is listed as not eligible and can never be opted in. A stored opt-in whose
// course left the overview is still listed, so it can always be seen and revoked.
export interface AttendanceAutomationCourse {
  courseId: string;
  name: string | null; // null for a stored opt-in whose course is not in the current overview
  eligible: boolean;
  optIn: AttendanceOptIn | null;
  attempts: AttendanceAttempt[];
}
export interface AttendanceAutomationList { courses: AttendanceAutomationCourse[] }
export interface AttendanceOptInChange { optIn: AttendanceOptIn | null; changed: boolean }
