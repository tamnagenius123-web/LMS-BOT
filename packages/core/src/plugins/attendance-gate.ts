import type { AttendanceAction, AttendanceAttempt, AttendanceGateDecision, AttendanceOptIn, AttendanceStatus }
  from "../../../contracts/src/attendance.js";

// U34.1 pre-dispatch gate (F3-R12; owner semantics (c) on U34). Pure: plain data in, one decision out; it holds no
// ports and dispatches nothing. U34's executor calls it immediately before acting on one lecture item and acts only
// on `allow`. The checks run in a fixed order so the first missing authority is the one named:
//   opt-in (present for this course, term and action; not revoked; not expired) → school session → run lease →
//   no earlier attempt on this item still dispatched or unknown → the U33 status read for this exact item says 결석.
// An attended item stops quietly. An unread or unconfirmed marker, or a row for another item, stops and asks
// (owner semantics (c)): the executor never acts on an ambiguous or unexpected state.

export interface AttendanceGateInput {
  now: string;
  target: { courseKey: string; term: string; action: AttendanceAction; item: { week: string; lesson: string } };
  // The opt-in in force for the target's scope (its latest version), or null when none was ever granted.
  optIn: AttendanceOptIn | null;
  session: { valid: boolean };
  lease: { expiresAt: string } | null;
  // U33's status for the target item, read immediately before this decision; null when it could not be read.
  status: AttendanceStatus | null;
  priorAttempts: readonly AttendanceAttempt[];
}

const refuse = (reason: Extract<AttendanceGateDecision, { allow: false }>["reason"], ask = false): AttendanceGateDecision =>
  ({ allow: false, reason, ask });
const before = (a: string, b: string): boolean => Date.parse(a) < Date.parse(b);

export function attendanceGate(input: AttendanceGateInput): AttendanceGateDecision {
  const { now, target, optIn, status } = input;
  if (!optIn || optIn.courseKey !== target.courseKey || optIn.term !== target.term || optIn.action !== target.action)
    return refuse("no-opt-in");
  if (optIn.revokedAt !== null) return refuse("opt-in-revoked");
  if (!before(now, optIn.expiresAt) || before(now, optIn.grantedAt)) return refuse("opt-in-expired");
  if (!input.session.valid) return refuse("no-session");
  if (!input.lease || !before(now, input.lease.expiresAt)) return refuse("no-lease");
  const sameItem = (attempt: AttendanceAttempt) => attempt.courseKey === target.courseKey && attempt.term === target.term
    && attempt.action === target.action && attempt.item.week === target.item.week && attempt.item.lesson === target.item.lesson;
  if (input.priorAttempts.some(attempt => sameItem(attempt) && (attempt.state === "dispatched" || attempt.state === "unknown")))
    return refuse("prior-outcome-unknown");
  if (!status || status.state === "unconfirmed") return refuse("status-unconfirmed", true);
  if (status.evidence.week !== target.item.week || status.evidence.lesson !== target.item.lesson) return refuse("status-mismatch", true);
  if (status.state === "attended") return refuse("already-attended");
  return { allow: true, optInVersion: optIn.version };
}
