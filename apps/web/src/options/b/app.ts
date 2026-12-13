// Option B 「스튜디오」 — the object every view module shares: the core context, the lifecycle, course lookups,
// and the shell services (agent pill, takeover sheet, panel, ⌘K, fly-to-nav) that shell.ts fills in.
import type { AppContext, Change, CourseView, RunView, StageMark, StatusTone, ViewId, ViewModel } from "../../core/types.js";
import { esc, ICON, type Life, type ThinkPill } from "./kit.js";

export interface ViewMod {
  /** Called when the view becomes visible (and on a sub-route change). */
  enter(sub: string | null): void;
  onChange(m: ViewModel, c: Change): void;
  /** View-level keyboard; return true when handled. */
  key?(e: KeyboardEvent): boolean;
  /** Called when another view takes over. */
  leave?(): void;
  dispose?(): void;
}
/** Agent entry points one view owns and the shell (⌘K, panel) triggers. */
export interface AgentHooks {
  tidy?(): void;
  quiz?(q?: string): void;
  noteAI?(kind: "note-summary" | "note-quiz" | "note-continue"): void;
}
export interface AppB {
  ctx: AppContext;
  life: Life;
  root: HTMLElement;
  m(): ViewModel;
  view: ViewId;
  sub: string | null;
  /** True while this option applies its own edit, so views skip the re-render it would trigger. */
  quiet: boolean;
  /** A date candidate 캘린더 should scroll to and flash when it next opens (the inbox C verb). */
  focusCand: string | null;
  mods: Partial<Record<ViewId, ViewMod>>;
  hooks: AgentHooks;
  go(view: ViewId, sub?: string | null): void;
  setAgent(on: boolean, label?: string): ThinkPill | null;
  openTakeover(from?: HTMLElement | null): void;
  togglePanel(force?: boolean): void;
  openCmd(from?: HTMLElement | null): void;
  /** Ghost of a row flying into a nav destination; bumps that destination's count. */
  fly(from: HTMLElement, dest: ViewId, i?: number): void;
  /** Re-collect one course (core retries; the pill and toast are the shell's). */
  retry(courseId: string): void;
  /** Core's one account panel (ctx.ui.accountSlot): 설정 holds it, and so does 오늘 on the normal URL. */
  account: AccountHolder;
}
export interface AccountHolder {
  /** Moves the panel into `el` (a DOM move; a no-op while `el` already holds it). */
  claim(el: HTMLElement): void;
  /** Parks it back outside the option (call before `el` leaves or is re-rendered). */
  release(): void;
}

export function createApp(ctx: AppContext, root: HTMLElement, life: Life): AppB {
  const noop = () => undefined;
  let park: (() => void) | null = null, holder: HTMLElement | null = null;
  const account: AccountHolder = {
    claim(el) {
      if (holder === el && park && el.querySelector(":scope > .lms-account:not([hidden])")) return;
      park = ctx.ui.accountSlot(el); holder = el;
    },
    release() { park?.(); park = null; holder = null; },
  };
  return {
    ctx, life, root, m: () => ctx.model, view: ctx.route.view, sub: ctx.route.sub, quiet: false, focusCand: null, mods: {}, hooks: {},
    go: (v, s = null) => ctx.go(v, s), setAgent: () => null, openTakeover: noop, togglePanel: noop, openCmd: noop, fly: noop, retry: noop, account,
  };
}
/** The normal URL over the student's real data (core model.source); preview is the synthetic story. */
export const isLive = (vm: ViewModel) => vm.source === "live";
/** Live: the student account in this option's words, from core's session state and verdict (BA10: '확인됨' only when
 *  the server verified the login and the timetable answered; not connected is never worded as a login to redo). */
export function liveAccountLine(vm: ViewModel): string {
  switch (vm.run.session.state) {
    case "valid": return "학교 로그인 확인됨";
    case "expired": return vm.run.verdict === "연결 전" ? "학생 계정 연결 전" : "학교 로그인 필요";
    case "checking": return "학생 계정 확인 중";
    case "unknown": return "학교 세션 모름";
  }
}
/** One honest line for an area without real data: what is missing, in core's own words (availability.reason). */
export const unavailHTML = (reason: string, cls = "") => `<p class="b-unavail${cls ? " " + cls : ""}">${ICON("unk")}<span>${esc(reason)}</span></p>`;
/** Live: a course's own detail (core's CourseView.detail: the fault, '이전 수집 결과', …), without the status word its
 *  .status pill already shows and without '새 항목 모름', which each surface prints in its own place. '' when there is none. */
export const liveWhy = (c: CourseView) => c.detail;
/** The measured round behind run.ratio (core's RunView.round; live: a stored round, `before` when it is the previous
 *  one kept after a newer attempt failed); null when core says 모름 or — (no round, no courses), so nothing is drawn as a
 *  counted fraction. */
export function liveRound(run: RunView): { done: number; total: number; before: boolean } | null {
  return run.round ? { done: run.collected, total: run.total, before: run.round.retained } : null;
}
/** Run an own edit without re-rendering the surface that made it. */
export function quietly<T>(app: AppB, fn: () => T): T {
  app.quiet = true;
  try { return fn(); } finally { app.quiet = false; }
}

// ---------- course vocabulary ----------
export const course = (app: AppB, id: string): CourseView | undefined => app.m().courses.find(c => c.id === id);
export const cname = (app: AppB, id: string) => course(app, id)?.name ?? "";
export const cvar = (app: AppB, id: string) => `var(--c-${course(app, id)?.swatch ?? "mint"})`;
export const sw = (app: AppB, id: string) => `<i class="sw" style="--c:${cvar(app, id)}"></i>`;
/** The one .status component (done / auth / fail / wait / running) used on the strip, cards and fleet. */
export const STATUS_CLS: Record<StatusTone, string> = { ok: "done", need: "auth", fail: "fail", run: "", queue: "wait" };
export function statusHTML(c: CourseView): string {
  const glyph = c.tone === "run" ? `<i class="spin"></i>` : c.tone === "ok" ? ICON("check") : c.tone === "need" ? ICON("lock") : c.tone === "fail" ? ICON("x") : "";
  return `<span class="status ${STATUS_CLS[c.tone]}">${glyph}${c.statusWord}</span>`;
}
export const PIPE: Record<StageMark, string> = { done: "ok", wait: "need", fail: "fail", run: "run", none: "" };
export const pipeHTML = (c: CourseView) => `<span class="cc-pipe" aria-hidden="true">${c.stages.map(s => `<i class="${PIPE[s]}"></i>`).join("")}</span>`;
/** Status order for the strip: needs-you first, then failures, then running, then collected. */
export const TONE_ORDER: Record<StatusTone, number> = { need: 0, fail: 1, run: 2, queue: 3, ok: 4 };
export const VIEW_NAME: Record<ViewId, string> = { today: "오늘", board: "보드", notes: "노트", calendar: "캘린더", courses: "과목", settings: "설정" };
/** "13.5" → "13:30" */
export const hm = (h: number) => `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
export const hours = (t: string) => { const [h, m] = t.split(":").map(Number); return (h ?? 0) + (m ?? 0) / 60; };
