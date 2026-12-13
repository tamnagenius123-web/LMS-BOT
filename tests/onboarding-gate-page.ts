// The page as the onboarding gates see it (DP03.3 repair r4), for tests that drive the real gate memory
// (gate-sheet.ts createGateMemory) instead of copying its steps: the live source's snapshot and its listeners, and the
// connection section's handle. A live change reaches every listener, as the live source emits; a click on the section's
// own collect button changes only what the handle says (collecting, collectsSent), as the section does before any live
// change. The fake answers like the real handle (student-connect.ts): collect() sends nothing while the section is busy.
import { createGateMemory } from "../apps/web/src/core/onboarding/gate-sheet.js";
import type { GateView } from "../apps/web/src/core/onboarding/flow.js";
import type {
  ConnectionHandle, ConnectionSubmission, LiveSnapshot, LiveSource, StudentConnectionView, StudentOverview,
} from "../apps/web/src/core/types.js";

export const connectionView = (patch: Partial<StudentConnectionView> = {}): StudentConnectionView => ({
  state: "connected", loginId: "test-student", credential: "sealed", verification: { status: "verified", reason: null },
  collection: { status: "not_started", reason: null }, updatedAt: null, ...patch,
});
export const UNCONNECTED = connectionView({ state: "unconnected", loginId: null, credential: "absent", verification: { status: "unavailable", reason: null } });
export const AWAITING: StudentOverview = { status: "awaiting_collection" };
/** The gateway's signed-out answers: GET /api/student/connection 200 unconnected, the overview 401. */
export const SIGNED_OUT: LiveSnapshot = { connection: UNCONNECTED, overview: { status: "sign_in_required" } };
/** The source cleared ('changing', 'changed', refresh): nothing read yet. */
export const CHECKING: LiveSnapshot = { connection: null, overview: null };
export const DOWN: LiveSnapshot = { connection: "unavailable", overview: null };
export const NOT_STARTED: LiveSnapshot = { connection: connectionView(), overview: AWAITING };
export const VERIFIED: ConnectionSubmission = { pending: false, answer: { state: "connected", verification: { status: "verified", reason: null } } };
export const UNVERIFIED: ConnectionSubmission = { pending: false, answer: { state: "unconnected", verification: { status: "unavailable", reason: "not bound yet" } } };
export const PENDING: ConnectionSubmission = { pending: true, answer: null };
export const CONSENT = "누르기 전에는 학교 LMS에서 아무것도 가져오지 않아요";
export const consent = (v: GateView) => v.lines.some(l => l.text.includes(CONSENT));

export function gatePage(start: LiveSnapshot = CHECKING) {
  const w = { snap: start, sub: null as ConnectionSubmission | null, busy: false, collecting: false, posts: 0 };
  const listeners = new Set<() => void>();
  const send = () => { if (w.busy) return false; w.posts++; w.busy = w.collecting = true; return true; };
  const handle: ConnectionHandle = {
    section: {} as HTMLElement, openForm() {}, closeForm() {}, reload() {},
    collect: send, collecting: () => w.collecting, collectsSent: () => w.posts,
    submission: () => w.sub && { pending: w.sub.pending, answer: w.sub.answer && { ...w.sub.answer, verification: { ...w.sub.answer.verification } } },
  };
  const live: LiveSource = {
    accountHost: {} as HTMLElement, connection: handle, snapshot: () => w.snap, refresh() {},
    subscribe(l) { listeners.add(l); return () => { listeners.delete(l); }; },
  };
  const memory = createGateMemory(live);
  /** A live change (the source emits) with the section's submission at that moment: what a gate paints after it. */
  const at = (snap: LiveSnapshot, sub: ConnectionSubmission | null = w.sub): GateView => {
    w.sub = sub; w.snap = snap;
    for (const l of [...listeners]) l();
    return memory.view();
  };
  /** The same live change with no gate painting after it (no gate open). */
  const quietly = (snap: LiveSnapshot, sub: ConnectionSubmission | null = w.sub): void => {
    w.sub = sub; w.snap = snap;
    for (const l of [...listeners]) l();
  };
  /** The section's own collect button (수집 시작 · 수집 다시 시도 · 다시 수집): the same request, no live change. */
  const sectionCollect = (): boolean => send();
  /** The section's request answered: it stops being busy before onChanged makes the source clear and read again. */
  const answered = (): void => { w.busy = w.collecting = false; };
  return { w, memory, at, quietly, sectionCollect, answered };
}
