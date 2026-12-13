import assert from "node:assert/strict";
import test from "node:test";
import { ATTENDANCE_ACTION, ATTENDANCE_SOURCE_LOCATOR, type AttendanceAttempt, type AttendanceEvidence, type AttendanceOptIn,
  type AttendanceStatus } from "../packages/contracts/src/attendance.js";
import { attendanceGate, type AttendanceGateInput } from "../packages/core/src/plugins/attendance-gate.js";

// U34.1: the pure pre-dispatch gate (F3-R12; owner semantics (c)). It dispatches nothing; it only says whether the
// executor (U34) may act on one lecture item now, and if not, the named reason and whether to stop and ask.
const NOW = "2026-12-14T10:00:00+09:00";
const scope = { courseKey: "2026-2/SYN-101/01", term: "2026-2", action: ATTENDANCE_ACTION };
const optIn = (patch: Partial<AttendanceOptIn> = {}): AttendanceOptIn => ({ ...scope, version: 1,
  grantedAt: "2026-12-01T09:00:00+09:00", expiresAt: "2026-12-31T23:59:59+09:00", revokedAt: null, ...patch });
const evidence = (week = "3", lesson = "1"): AttendanceEvidence => ({ sourceLocator: ATTENDANCE_SOURCE_LOCATOR,
  selector: "td.xnlaltas-table-column-attendance_status", week, lesson });
const status = (state: "attended" | "not-attended" | "unconfirmed", week = "3", lesson = "1"): AttendanceStatus =>
  state === "attended" ? { state, marker: "출석", observedAt: NOW, evidence: evidence(week, lesson) }
    : state === "not-attended" ? { state, marker: "결석", observedAt: NOW, evidence: evidence(week, lesson) }
      : { state, marker: null, reason: "status-cell-empty", observedAt: NOW, evidence: evidence(week, lesson) };
const attempt = (state: AttendanceAttempt["state"], lesson = "1"): AttendanceAttempt => ({ attemptKey: `a-${state}-${lesson}`, ...scope,
  item: { week: "3", lesson }, optInVersion: 1, preDispatch: status("not-attended", "3", lesson), state,
  postAction: state === "reconciled" ? status("attended", "3", lesson) : null, createdAt: NOW, updatedAt: NOW });
const input = (patch: Partial<AttendanceGateInput> = {}): AttendanceGateInput => ({ now: NOW, target: { ...scope, item: { week: "3", lesson: "1" } },
  optIn: optIn(), session: { valid: true }, lease: { expiresAt: "2026-12-14T10:05:00+09:00" }, status: status("not-attended"),
  priorAttempts: [], ...patch });
const refused = (patch: Partial<AttendanceGateInput>) => attendanceGate(input(patch));

// tasks.md U34 red cases: these must never allow a dispatch.
test("no valid opt-in, a revoked one, or an expired one refuses", () => {
  assert.deepEqual(refused({ optIn: null }), { allow: false, reason: "no-opt-in", ask: false });
  assert.deepEqual(refused({ optIn: optIn({ version: 2, revokedAt: "2026-12-10T09:00:00+09:00" }) }), { allow: false, reason: "opt-in-revoked", ask: false });
  assert.deepEqual(refused({ optIn: optIn({ expiresAt: "2026-12-13T23:59:59+09:00" }) }), { allow: false, reason: "opt-in-expired", ask: false });
  assert.deepEqual(refused({ optIn: optIn({ courseKey: "2026-2/SYN-102/01" }) }), { allow: false, reason: "no-opt-in", ask: false });
  assert.deepEqual(refused({ optIn: optIn({ term: "2026-1" }) }), { allow: false, reason: "no-opt-in", ask: false });
});

test("a second dispatch while an earlier attempt's outcome is unknown or unread is refused", () => {
  for (const state of ["dispatched", "unknown"] as const)
    assert.deepEqual(refused({ priorAttempts: [attempt(state)] }), { allow: false, reason: "prior-outcome-unknown", ask: false });
  // a reconciled attempt, or an outstanding one on another lesson, does not block this item
  assert.equal(attendanceGate(input({ priorAttempts: [attempt("reconciled"), attempt("unknown", "2")] })).allow, true);
});

test("no session or no live lease refuses", () => {
  assert.deepEqual(refused({ session: { valid: false } }), { allow: false, reason: "no-session", ask: false });
  assert.deepEqual(refused({ lease: null }), { allow: false, reason: "no-lease", ask: false });
  assert.deepEqual(refused({ lease: { expiresAt: "2026-12-14T09:59:59+09:00" } }), { allow: false, reason: "no-lease", ask: false });
});

test("already attended stops quietly; an unconfirmed marker or a different item stops and asks", () => {
  assert.deepEqual(refused({ status: status("attended") }), { allow: false, reason: "already-attended", ask: false });
  assert.deepEqual(refused({ status: status("unconfirmed") }), { allow: false, reason: "status-unconfirmed", ask: true });
  assert.deepEqual(refused({ status: null }), { allow: false, reason: "status-unconfirmed", ask: true });
  assert.deepEqual(refused({ status: status("not-attended", "4", "1") }), { allow: false, reason: "status-mismatch", ask: true });
});

test("only a standing opt-in, a session, a lease, no outstanding attempt and a read 결석 for this item allow, naming the version", () => {
  assert.deepEqual(attendanceGate(input({ optIn: optIn({ version: 3 }) })), { allow: true, optInVersion: 3 });
});

test("the gate is pure: same input, same answer, and the input is left as it was", () => {
  const value = input({ priorAttempts: [attempt("reconciled")] }), copy = structuredClone(value);
  assert.deepEqual(attendanceGate(value), attendanceGate(value));
  assert.deepEqual(value, copy);
});
