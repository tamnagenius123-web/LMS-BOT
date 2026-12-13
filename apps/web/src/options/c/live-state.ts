// Option C 「크롬」 · what the board and notes can honestly offer on the normal URL (DP04.4). DOM-free so node tests
// read it directly (kit.ts touches document at load). Every word comes from the view model or names a real route.
import type { ViewModel } from "../../core/types.js";
import { studentInboxHtml, studentInboxLabel } from "../../live/inbox.js";

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c));

/** The live agent accepts only note-summary and board-quiz (workers/gateway student-agent-proposals.ts): on the board
 *  that is the note quiz (board-quiz.ts). Board tidy has no live route, so it says so; the agent's own state decides. */
export function boardAgent(vm: ViewModel): { quiz: boolean; reason: string; tidy: string; retry: boolean } {
  const av = vm.availability.agent, quiz = av.state === "ok";
  // core words a failed proposal read as '…읽지 못했어요 · 다시 확인하면 새로 읽어요': only then is a 다시 확인 offered
  return { quiz, reason: av.reason, retry: av.state === "unavailable" && /읽지 못했어요/.test(av.reason), tidy: quiz ? "보드 정리 제안은 아직 연결 전이에요 · 노트로 퀴즈 만들기는 쓸 수 있어요" : av.reason };
}

/** The 수집함's caption: core's inbox label (첫 수집 · 새 소식 n건 · 전체 모름), never the preview's 오늘. */
export const trayCaption = (vm: ViewModel): string => studentInboxLabel(vm);

/** DP04.8: the 수집함 subtitle in live. It asks the student to open bodies only when the read shows items; with none
 *  (empty, failed, loading) it is dropped, because the list itself states core's reason. */
export const traySubtitle = (vm: ViewModel): string => vm.inbox.length ? "최근 수집한 원문이에요 · 본문을 열어 확인해 주세요" : "";

/** The 수집함 list in live: core's read when there is one, else one line naming the state with core's reason. */
export function trayHtml(vm: ViewModel): string {
  const av = vm.availability.inbox;
  if (av.state === "loading") return `<p class="tray-state" data-state="loading" role="status"><span class="spin" aria-hidden="true"></span><span>${esc(av.reason)}</span></p>`;
  if (av.state !== "ok") return `<p class="tray-state" data-state="${av.state}">${esc(av.reason)}</p>`;
  const partial = vm.inboxRead?.count == null;
  return `<div class="tray-read" data-state="${partial ? "partial" : "ok"}">${studentInboxHtml(vm)}</div>`;
}

/** Live notes have no in-page AI block: the real note-summary proposal is in 설정 · 강의 노트 (course-notes.ts). */
export function noteAgentHtml(vm: ViewModel): string {
  const av = vm.availability.agent;
  return av.state === "ok"
    ? '<a class="pk btn-link" href="#settings" data-note-agent>설정 · 강의 노트에서 요약 제안 받기</a>'
    : `<span class="pk note-agent-off" data-note-agent>${esc(av.reason)}</span>`;
}

/** What the study draft's hold-to-confirm key does, read with it (aria-describedby) and shown under it. */
export const HOLD_HINT = "약 1초 동안 누르고 있으면 확정돼요 · 키보드는 Space나 Enter를 누르고 있어요. 확정하기 전까지는 초안이에요.";
