// U33a (F3-R14): in-service attendance and deadline reminders with a shown and
// acknowledged record. Inputs are only U33's AttendanceStatus and U44's calendar
// event. Reminders read; they never act on attendance, and nothing leaves the service.

import type { AttendanceEvidence, AttendanceStatus } from "./attendance.js";
import type { ArtifactRef } from "./artifacts.js";
import type { CalendarEventData } from "./digest.js";

export type ReminderKind = "attendance" | "deadline";

// A window the student set: remind `leadMinutes` before the deadline. The spec
// leaves window values blank, so there is no default; no windows means no reminder.
export interface ReminderWindow { kind: ReminderKind; leadMinutes: number }
export interface ReminderWindowSetting { windows: readonly ReminderWindow[]; updatedAt: string | null }

// The calendar event is the deadline. For an attendance subject it is that item's
// attendance-period deadline; the caller pairs the two, the scheduler never guesses.
export type ReminderSubject =
  | { kind: "deadline"; event: CalendarEventData }
  | { kind: "attendance"; event: CalendarEventData; status: AttendanceStatus };

export interface Reminder {
  // Dedup identity: one reminder per (kind, event, window, due time) for a user, ever (U64: a moved deadline is a new reminder).
  key: string;
  kind: ReminderKind;
  eventKey: string;
  courseKey: string;
  itemId: string;
  leadMinutes: number;
  dueAt: string; // the deadline, ISO 8601 in KST
  dueTimeStated: boolean; // false: the event gave a date only and dueAt is that day's 23:59 KST
  opensAt: string; // dueAt minus leadMinutes
  // The attendance state the reminder was emitted on (never "attended"); null for a deadline.
  attendanceState: Exclude<AttendanceStatus["state"], "attended"> | null;
  source: ArtifactRef; // the event's own source (notice or transcript)
  attendanceEvidence: AttendanceEvidence | null;
  // U82: set when the deadline is a date the student confirmed (내가 확정), not one the school's text stated.
  decidedBy?: "student";
}

// The stored record of one emitted reminder. shownAt and acknowledgedAt are set once.
export interface ReminderReceipt {
  reminder: Reminder;
  emittedAt: string;
  shownAt: string | null;
  acknowledgedAt: string | null;
}

// The student route's list answer. Receipts are the reminders whose event still stands. nextOpensAt (U83) is when the
// next reminder not yet emitted opens, KST ISO 8601, or null when none will; a list at that time emits it. Additive:
// an answer without it means the same as null.
export interface ReminderListAnswer {
  setting: ReminderWindowSetting;
  receipts: readonly ReminderReceipt[];
  nextOpensAt?: string | null;
  // U138: the server's own instant when it answered. A page times nextOpensAt from it (nextOpensAt − asOf after the
  // answer arrived), never from the device clock, which may be minutes off.
  asOf?: string;
}

// U116: set-windows names the setting it was edited from (base: that setting's updatedAt, null when none was saved).
// A stale base, or a save that lost to another at the same instant, is refused with the setting stored now.
export interface ReminderWindowsChanged { status: "changed"; setting: ReminderWindowSetting }
