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
