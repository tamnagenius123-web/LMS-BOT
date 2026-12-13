import type { LmsDue } from "../../contracts/src/digest.js";

// U54/U127: an assignment's LMS deadline is its stored Canvas due_at, read as the KST day and time of that exact instant.
const DUE_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** The LMS deadline of a stored item: only an assignment with a well-formed due_at has one. */
export function lmsDueOf(item: { kind: string; dueAt?: string }): LmsDue | null {
  const at = item.kind === "assignment" && typeof item.dueAt === "string" && DUE_AT.test(item.dueAt) ? Date.parse(item.dueAt) : NaN;
  if (Number.isNaN(at)) return null;
  const kst = new Date(at + 9 * 3_600_000).toISOString();
  return { dueAt: item.dueAt!, date: kst.slice(0, 10), time: kst.slice(11, 16) };
}

/** U127: the LMS deadline when it names another day than a confirmed event placed on the calendar; null when they agree,
 *  when the event is not confirmed or has no day, or when there is no LMS deadline. The body's date is never replaced. */
export function lmsDueDisagreement(event: { status: string; date: string | null }, due: LmsDue | null): LmsDue | null {
  return due && event.status === "confirmed" && event.date !== null && event.date !== due.date ? due : null;
}
