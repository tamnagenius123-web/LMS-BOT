import type { HandoffView } from "../../../../packages/contracts/src/login-handoff.js";
import { browserUiState, sortBrowserTimeline, type BrowserTimelineEvent, type BrowserUiState } from "./status-model.js";

// BA10 live feed: the only typed backend source of browser status today is
// the #833 login-handoff view (GET /api/student/login-handoff). Running,
// budget, uncertain and completed feeds arrive with BA08/BA13; until then
// they render from fixtures only. Mapping rules:
// - open → waiting_auth; takeover is not available in the app until BA13
//   mounts the takeover routes, so takeoverAvailable is false;
// - resumed → running ("continuing"), never completed: completion needs a
//   task receipt, which a handoff does not carry;
// - expired / cancelled → failed with the reason; none → no card.
// The handoff carries no closing time, so the timeline shows only what it
// states (when it opened); nothing is invented.

export interface BrowserStatusFeed {
  readonly state: BrowserUiState;
  readonly deadline: string | null;
  readonly timeline: readonly BrowserTimelineEvent[];
}

const LABEL = "학교 로그인 마치기";
const FAILED: Record<"expired" | "cancelled", string> = {
  // Same words as the connection panel's handoff box (student-connect.ts, DP04.5) for the same lease.
  expired: "인계 시간이 지났어요 · 다시 시작해 주세요", cancelled: "인계를 취소했어요",
};

export function handoffStatus(view: HandoffView): BrowserStatusFeed | null {
  if (view.state === "none" || !view.handoffId) return null;
  const taskId = view.handoffId;
  const state: BrowserUiState = view.state === "open" ? { kind: "waiting_auth", taskId, label: LABEL, takeoverAvailable: false }
    : view.state === "resumed" ? { kind: "running", taskId, label: LABEL }
    : { kind: "failed", taskId, label: LABEL, reason: FAILED[view.state] };
  const timeline: BrowserTimelineEvent[] = view.openedAt
    ? [{ eventId: `${taskId}:opened`, taskId, at: view.openedAt, state: "waiting_auth", summary: "학교 로그인이 필요해요" }] : [];
  return { state: browserUiState(state), deadline: view.state === "open" ? view.deadline : null, timeline: sortBrowserTimeline(timeline) };
}
