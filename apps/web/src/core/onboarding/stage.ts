// DP03.3 U3: the first-run stage's DOM (#lms-onboarding[data-mode="stage"]), driven by controller.ts.
// - The root: role=region 'LMS-BOT 처음 안내', fixed over the viewport, after #app. While it is up #app is inert (re-applied
//   by guard() when an option swap replaces #app) and hidden by CSS (html[data-lms-onb="stage"], set before the option
//   mounts), the option chooser and main's floating 연결 button are hidden, and keys never reach the option's shortcuts.
// - The scene: one step at a time — stage-arrive.ts for 00, stage-beats.ts for 01–03 (one example workspace that
//   grows a region per beat; 00's proof card moves into it as the same element and the mascot flies to the dock).
//   A moving step plays out while the next one comes in.
// - The dock (01–03): the only narrator and the one mascot on screen — step chip, status chip, title (the step's h2,
//   focused on every move), one line, one primary button (its words and command follow the example's choices:
//   stage-beats.ts dockWords), 건너뛰기, and the four-cell progress bar (three example cells, then the word 연결). One
//   toast at a time sits on it: the resume toast, or 03's '보드에 올렸어요 · 예시 [되돌리기]' (over 640 px a row of the dock
//   itself); any step change takes it away.
// - Motion (createStageMotion): every timer and animation of the stage goes through one scope, so an activation input
//   (click, Enter, Space, Esc) finishes what runs and settles every step to its end state; scrolling never does.
// - U5: 04 is the workspace's '필요해요' cell holding the gate (gate.ts: the real #live-connection, borrowed); the dock
//   then says 연결 with the gate's status word and holds its one button (나중에 연결, or the landing), and Esc means
//   나중에 연결 unless focus is in a form field. Landing A starts by itself a moment after the gate says so (a cut
//   hurries it). land() hands the stage to landing.ts, which uncovers today and then calls back to close it for good.
import { mascotEl, setMascot } from "../mascot.js";
import { animate, EASE, isReduced } from "../motion.js";
import { dockProgress } from "./flow.js";
import { EXAMPLE } from "./example.js";
import { createStageGate, gateDockWords, type StageGate } from "./gate.js";
import type { GateMemory } from "./gate-sheet.js";
import type { Landing } from "./landing.js";
import { renderArrive, type StepView } from "./stage-arrive.js";
import { BEAT, dockWords, flyArc, renderBeats, type BeatStep, type BeatsView, type Handoff, type WorkStep } from "./stage-beats.js";
import { isChoice, type StageCommand, type StageHost, type StageStep } from "./controller.js";
import type { DataSource, LiveSource, MascotArt, OnboardingRecord, OnboardingStep } from "../types.js";

// ---------- motion scope ----------
export interface StageMotion {
  /** A timer cancelled by cut(); under reduced motion the delay is ×0.35 (same content, same order). */
  later(ms: number, run: () => void): void;
  /** Tracks an animation so cut() finishes it. */
  play(a: Animation | null): Animation | null;
  /** Runs once on cut() to draw the end state; the returned function drops it (the step settled by itself). */
  settle(fn: () => void): () => void;
  /** The student's activation input: finish running animations, cancel pending timers, settle. */
  cut(): void;
  /** The stage closes: drop everything, settle nothing. */
  clear(): void;
  readonly reduced: boolean;
}
export interface MotionClock {
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(id: unknown): void;
  reduced(): boolean;
}
const REDUCED_DELAY = 0.35;
/** keepForm (04): the gap kept between the form's buttons and the dock / top bar, and how long a smooth reveal runs;
 *  placeGate keeps REVEAL_GAP above the dock (as beats.reveal does). */
const KEEP_GAP = 12, KEEP_SMOOTH_MS = 700, REVEAL_GAP = 16;
const NARROW = "(max-width: 640px)";
/** Over 640 px 03's board toast is a row of the dock (showToast); there it leaves with its step at once (show). */
const TOAST_IN_DOCK = "(min-width: 641px)";
/** Landing A starts by itself this long after the gate says 내 시간표를 찾았어요 (a cut, or the dock's button, hurries it). */
const AUTO_LAND_MS = 1400;
/** Under reduced motion 04 that arrives on a passing 'wait' view (the connection read again, 연결 상태를 확인하고
 *  있어요) waits this long for the view that follows (the form) before it places itself, so the gate is placed once and
 *  the stage never jumps one way and then back (#857: 1366 768 218 → 166 → 174, 1280 720 289 → 166 → 244). An answer
 *  slower than this places the wait view first, as before. */
const REDUCED_PLACE_WAIT_MS = 600;
/** For this long after 04 places itself, the gate's cell growing or shrinking before the student touches the form places
 *  it again: the borrowed connection section reads the connection on its own and may repaint its status after the gate
 *  has already shown the form (1366 768: '확인 중' → two lines, +3px, left [연결하기] 8px above the dock). */
const FOLLOW_MS = 1000;

export function createStageMotion(clock: MotionClock = {
  setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: id => clearTimeout(id as ReturnType<typeof setTimeout>), reduced: isReduced,
}): StageMotion {
  const timers = new Set<unknown>(), running = new Set<Animation>(), settles = new Set<() => void>();
  return {
    later(ms, run) {
      const id = clock.setTimer(() => { timers.delete(id); run(); }, Math.round(clock.reduced() ? ms * REDUCED_DELAY : ms));
      timers.add(id);
    },
    play(a) {
      if (!a) return a;
      running.add(a);
      a.finished.then(() => running.delete(a), () => running.delete(a));
      return a;
    },
    settle(fn) { settles.add(fn); return () => { settles.delete(fn); }; },
    cut() {
      for (const id of timers) clock.clearTimer(id);
      timers.clear();
      for (const a of [...running]) { try { a.finish(); } catch { /* an infinite or detached animation: leave it */ } }
      running.clear();
      const fns = [...settles];
      settles.clear();
      for (const fn of fns) fn();
    },
    clear() {
      for (const id of timers) clock.clearTimer(id);
      timers.clear(); running.clear(); settles.clear();
    },
    get reduced() { return clock.reduced(); },
  };
}

// ---------- 04: what the gate shows (repair r5 M1) ----------
/** A vertical extent in viewport px: [top, bottom]. */
export type Extent = readonly [number, number];
/** The parts of the stage's gate that decide what 04 shows, where they are laid out in the viewport (null: not shown). */
export interface GateParts {
  /** The chip row ('필요해요' · '학교 계정 연결 · 한 번만'). */
  head: Extent;
  title: Extent;
  /** The gate's first line under its title. */
  first: Extent | null;
  /** The trust block, from its top to the end of its first line. */
  trust: Extent | null;
  /** The form's first field with its label (a label half under the top bar is as hidden as the field). */
  field: Extent | null;
  /** The form's button row ([연결하기] [취소]). */
  row: Extent | null;
  /** The whole cell. */
  cell: Extent;
}
/** How far the stage scrolls (px, + = down) so 04 shows what matters when it arrives (`arrive`: no attempt answered yet)
 *  and after each answer: the first window below that fits in `band` (between the top bar and the dock), brought into
 *  view the nearest way inside the band less `gap` (top, bottom), or centred in the band when it fits only without the
 *  gaps (more of the gate wins over the margins). With the form open: the chip → the [연결하기] row; the title → that
 *  row; on arrival over 640 px the trust block's first line → that row (repair r8: 1280 720, where the title cannot
 *  stand with the row; who runs it and where the password goes win over the intro lines and the title, as at 360);
 *  the chip → the id field's row; the title → that row (390 844: title, trust block, id row; the form's buttons come up
 *  once the student touches it, keepForm); on arrival, at any width, the trust block's first line → the id field's row
 *  (360 740: the title may go above), then the id field's row alone — on arrival the gate has focused that field, so
 *  it and its label always stand in the band (repair r7 U1, WCAG 2.2 2.4.11); after an answer the title → its first
 *  line. Without a form: the cell, then the title → its first line. Last, the title alone. A window with the [연결하기]
 *  row keeps it `how.keep` above the band's bottom, as keepForm does (less keepForm's own 1px slack), so the student's
 *  first touch or key moves nothing (r8; 1366 768 centred chip → row with 0px to spare and keepForm then took 15px).
 *  On arrival nothing the gate names above its window (the chip, the title, the first line, the trust line) is left as
 *  a sliver at the top bar's edge: it stands in the band or goes wholly under the bar, the window's top entering the
 *  top gap if it must (r7 kept the title so; r8 the chip at 1366 768 too). After an answer the chip and title are the
 *  window's top. */
const TITLE_EDGE = 2;
/** How 04 is placed: `arrive` no attempt answered yet; `wide` over 640 px; `keep` the gap keepForm keeps between the
 *  form's [연결하기] row and the band's bottom (repair r8: a window with that row leaves it, so keepForm never moves). */
export interface PlaceHow { arrive: boolean; wide?: boolean; keep?: number; focused?: boolean }
export function gatePlacement(p: GateParts, band: Extent, how: PlaceHow, gap: Extent = [0, 0]): number {
  const span = (a: Extent | null, b: Extent | null): Extent | null => a && b ? [a[0], b[1]] : null;
  /** A window and the gap it keeps under it (one with the [연결하기] row: keepForm's, less its 1px slack). */
  const under = Math.max(0, (how.keep ?? 0) - 1), row = (w: Extent | null) => [w, under] as const, rest = (w: Extent | null) => [w, 0] as const;
  const windows = p.field ? [
    row(span(p.head, p.row)), row(span(p.title, p.row)),
    row(how.arrive && how.wide ? span(p.trust, p.row) : null),
    rest(span(p.head, p.field)), rest(span(p.title, p.field)),
    rest(how.arrive ? span(p.trust, p.field) : null),
    // On arrival the gate has focused the id field; after an answer the section may keep focus in the form (#861: the
    // emptied password field after a refusal). Either way that field stands in the band (WCAG 2.2 2.4.11).
    rest(how.arrive || how.focused ? p.field : null),
    rest(span(p.title, p.first)),
  ] : [rest(span(p.head, p.cell)), rest(span(p.title, p.first))];
  for (const [w, keep] of windows) {
    if (!w) continue;
    const h = w[1] - w[0], floor = band[1] - keep, inner: Extent = [band[0] + gap[0], Math.min(band[1] - gap[1], floor)];
    let dy: number;
    if (h <= inner[1] - inner[0]) dy = w[0] < inner[0] ? w[0] - inner[0] : w[1] > inner[1] ? w[1] - inner[1] : 0;
    else if (h <= floor - band[0]) dy = Math.min(w[0] - band[0], Math.max(w[1] - floor, w[0] - (band[0] + (band[1] - band[0] - h) / 2)));
    else continue;
    const above = (how.arrive ? [p.head, p.title, p.first, p.trust] : [p.title]).filter(x => !!x && x[0] < w[0]);
    return unslice(dy, above, band[0], w[1] - floor, w[0] - band[0]) ?? dy;
  }
  return p.title[0] - (band[0] + gap[0]);
}
/** The scroll nearest `dy` within [lo, hi] at which none of `parts` is a sliver under the band's top `top`: each stands
 *  in the band or wholly above it (TITLE_EDGE past its edge: the parts are laid-out offsets in whole pixels, the drawn
 *  glyphs are not). `dy` itself when it already is; null when no such scroll is in [lo, hi]. */
function unslice(dy: number, parts: readonly (Extent | null)[], top: number, lo: number, hi: number): number | null {
  const sliver = (d: number) => parts.some(x => !!x && x[0] - d < top && x[1] - d > top - TITLE_EDGE);
  if (!sliver(dy)) return dy;
  let best: number | null = null, off = Infinity;
  for (const x of parts) {
    if (!x) continue;
    for (const d of [x[0] - top, x[1] - top + TITLE_EDGE]) {
      if (d < lo || d > hi || Math.abs(d - dy) >= off || sliver(d)) continue;
      best = d; off = Math.abs(d - dy);
    }
  }
  return best;
}

/** The open form as keepForm reads it (viewport px): the focused field's row (its label too), the [연결하기] row, and
 *  the gate's chip row and title above them. */
export interface FormParts { field: Extent; row: Extent; head: Extent | null; title: Extent | null }
/** keepForm's move (px, + = down): the [연결하기] row ends `keep` above the band's bottom and the focused field's row starts
 *  `keep` under its top; when both cannot, the field's row wins. The move never leaves the chip or the title half under
 *  the top bar (repair r8: 1280 720's first key left the title at 30–60 under a 56px bar). Up, it goes on until they
 *  stand in the band. Down, it goes on until they are wholly under the bar whenever the field's row stays clear there
 *  (the row then keeps its gap), and only else stops short where they stand wholly in the band (r8 review: the nearest
 *  of the two stopped short at 1280 732 and left [연결하기] 2px under the dock). */
export function formKeep(p: FormParts, band: Extent, keep: number): number {
  const lo = band[0] + keep, hi = band[1] - keep, f = p.field, r = p.row, parts = [p.head, p.title];
  const dy = f[0] < lo ? f[0] - lo : r[1] > hi ? Math.min(r[1] - hi, f[0] - lo) : 0;
  if (Math.abs(dy) <= 1) return dy;
  if (dy < 0) return unslice(dy, parts, band[0], -Infinity, dy) ?? dy;
  return unslice(dy, parts, band[0], dy, f[0] - lo) ?? unslice(dy, parts, band[0], 0, dy) ?? dy;
}

export const STAGE_WORDS = {
  region: "LMS-BOT 처음 안내",
  skip: "건너뛰기",
  toast: "지난번 보던 곳부터 이어서 보여 줘요",
  restart: "처음부터",
  /** The bar's fourth cell (repair r3 C2): three example scenes (the chip's n/3), then this word, as 00's primary says. */
  barLast: "연결",
} as const;
/** Every visible string the stage itself adds beyond 00, the beats and the example (the marker check). */
export function stageStrings(): string[] {
  return [...Object.values(STAGE_WORDS), EXAMPLE.board.toast, EXAMPLE.board.undo];
}

// ---------- the stage ----------
export interface StageDeps {
  doc: Document;
  art: MascotArt;
  mode: DataSource;
  /** The record (the dock's progress reads it). */
  record(): OnboardingRecord | null;
  command(c: StageCommand): void;
  announce(message: string): void;
  /** U5, the gate: the live source (null in the preview), the page's one gate memory (shared with the standalone sheet),
   *  context.ts connectSlot and the preview's notice. */
  live: LiveSource | null;
  gateMemory: GateMemory;
  slot(el: HTMLElement): () => void;
  previewNotice(): HTMLElement;
  /** U5, the landing (05) and the tour; the stage hands itself over in land(). */
  landing: Landing;
}
export interface Stage extends StageHost {
  /** Keeps #app inert while the stage is up (an option swap replaces #app); context.ts calls it after every commit,
   *  route change and live change, like the account guard. */
  guard(): void;
}

export function createStage(d: StageDeps): Stage {
  const { doc } = d;
  const motion = createStageMotion();
  let open = false, root: HTMLElement | null = null, scene: HTMLElement | null = null, view: StepView | null = null, beats: BeatsView | null = null;
  let dockWrap: HTMLElement | null = null, dock: DockParts | null = null, toastEl: HTMLElement | null = null, resize: ResizeObserver | null = null;
  let unbind: (() => void)[] = [], gate: StageGate | null = null;
  /** land() until the landing uncovers today: the stage has handed itself over (open is false) but is still on screen
   *  and #app still inert, so keys still never reach the option (repair r6, keys-landing-window). */
  let landing = false;
  /** The open form's keep (keepForm below): its listeners while the gate is up; smoothUntil: a smooth reveal runs;
   *  engaged: the student touched the form (a tap, a key, typing) since the gate last placed itself (repair r5). */
  let keepOff: (() => void) | null = null, smoothUntil = 0, engaged = false;
  /** Where a smooth placement is taking the stage's scroll while it runs (until smoothUntil; placeGate). */
  let placeTo: number | null = null;
  /** A reduced-motion arrival's placement held for the view that follows (REDUCED_PLACE_WAIT_MS). */
  let placeWait: ReturnType<typeof setTimeout> | undefined;
  /** The last placement: when it ran and the gate cell's height it measured (FOLLOW_MS). */
  let placedAt = 0, placedH = 0;
  /** The student submitted the form and has not touched it since: the answers that follow are placed even though the
   *  section keeps focus in the form (#861: a refusal keeps the form open and focuses the emptied password field, which
   *  is not the student typing). */
  let answering = false;
  /** The dock at 04 knows whether the gate's title is on screen (repair r5 M2); a scroll re-checks it once a frame. */
  let dockSeen = false, seenFrame = 0;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text = ""): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag); e.className = css; if (text) e.textContent = text; return e;
  };
  const button = (css: string, label: string, command: StageCommand) => {
    const b = make("button", css, label); b.type = "button"; b.dataset.command = command;
    b.addEventListener("click", () => run(command));
    return b;
  };

  /** Every stage button runs through here. An example choice (pick, board) writes the record through the flow and
   *  never moves the step: the workspace and the dock then redraw from the record, with the choice's motion. */
  function run(c: StageCommand): void {
    const before = d.record();
    d.command(c);
    const after = d.record();
    if (!isChoice(c) || !open || !beats || !after || after === before) return;
    const step = after.step;
    if (step !== "video" && step !== "board") return;
    beats.chose(c);
    paintDock(step, "rest");
    // The button that had focus may be on its way out (the toast's 되돌리기): the dock's primary takes it.
    const a = doc.activeElement;
    if (dock && (!a || a === doc.body || !a.isConnected || toastEl?.contains(a) || !(a as HTMLElement).getClientRects?.().length)) dock.primary.focus({ preventScroll: true });
    if (c === "board") showToast("board");
    else if (c === "unboard") toast(false);
    else d.announce(dock?.title.textContent ?? "");
    // The choice stays in view above the dock and its toast: at 390 the board toast would otherwise rise over card 1's
    // own buttons, the ones the student just pressed.
    const chosen = c === "board" || c === "unboard" ? scene?.querySelector<HTMLElement>(".lms-onb-act--board")
      : scene?.querySelector<HTMLElement>(".lms-onb-cand[aria-pressed='true']");
    // Over 640 px the board toast is a row of the dock, so the dock grows: 02's picked chip stays clear of it too while
    // the board button does (repair r3 C5).
    const picked = c === "board" && doc.defaultView?.matchMedia(TOAST_IN_DOCK).matches ? scene?.querySelector<HTMLElement>(".lms-onb-cand[aria-pressed='true']") ?? undefined : undefined;
    if (chosen) beats.reveal(chosen, false, picked);
  }

  function host(): HTMLElement {
    let el = doc.querySelector<HTMLElement>("#lms-onboarding");
    if (!el) {
      el = make("div", ""); el.id = "lms-onboarding"; el.hidden = true;
      const app = doc.querySelector("#app");
      if (app) app.after(el); else doc.body.append(el);
    }
    return el;
  }
  function guard(): void {
    if (!open) return;
    const app = doc.querySelector<HTMLElement>("#app");
    if (app && !app.inert) app.inert = true;
  }

  function openRoot(): void {
    d.landing.close(); // a replay from the landing's slot or dock: the stage covers today again
    const el = host();
    el.replaceChildren();
    el.hidden = false; el.inert = false;
    el.dataset.mode = "stage";
    el.setAttribute("role", "region");
    el.setAttribute("aria-label", STAGE_WORDS.region);
    scene = make("div", "lms-onb__scene");
    dockWrap = make("div", "lms-onb__dockwrap");
    el.append(scene, dockWrap);
    root = el; open = true; landing = false; // a replay over a landing: the new stage owns the keys
    guard();
    bind();
    displayFace();
    // The dock (and the toast above it) reserve their height under the scene (--lms-onb-dock-h).
    if (typeof ResizeObserver === "function") {
      resize = new ResizeObserver(() => { if (root && dockWrap) root.style.setProperty("--lms-onb-dock-h", `${Math.round(dockWrap.getBoundingClientRect().height)}px`); });
      resize.observe(dockWrap);
    }
  }

  /** Whether the stage's display face (the first family of --lms-ui-font-display) is a webfont that loaded: then it
   *  draws at its own weight (font-synthesis: none); otherwise the fallback keeps its bold. Rechecked as fonts load. */
  function displayFace(): void {
    if (!root || !doc.fonts) return;
    const first = getComputedStyle(root).getPropertyValue("--lms-ui-font-display").split(",")[0]?.replace(/["']/g, "").trim() ?? "";
    let loaded = false;
    doc.fonts.forEach(f => { if (f.status === "loaded" && f.family.replace(/["']/g, "").trim() === first) loaded = true; });
    root.toggleAttribute("data-display-face", loaded);
  }

  // Keys (repair r2, R1-stage-keys-leak): while the stage is up every key is the stage's, wherever focus is (00 leaves it
  // on <body>), and no option shortcut ever sees it. Options bind theirs on window or document, some in the capture phase,
  // when they mount; boot() makes the stage before createSwitcher mounts any option, and listeners on one target and
  // phase run in the order they were added, so this one runs first (gate-sheet.ts does the same for the sheet). While a
  // landing plays, until it uncovers today, the stage is still what is on screen: keys still stop here, and do nothing
  // else (no skip, no cut: the landing plays out).
  doc.defaultView?.addEventListener("keydown", e => { if (open) keys(e); else if (landing) e.stopImmediatePropagation(); }, true);
  function keys(k: KeyboardEvent): void {
    const t = k.target;
    // A modal <dialog> opened from the stage (the preview gate's 연결 화면 미리 보기) keeps its own keys.
    if (!root || (t instanceof Element && t.closest("dialog[open]"))) return;
    // No page listener after this one sees the key; the browser's own handling of it (typing in the gate's fields, Enter
    // submitting its form, Enter or Space on a button, Tab) is untouched. A key in the gate's form is the student's own
    // touch of it: keepForm may bring the form's buttons up from then on (the gate's listeners never see the key).
    k.stopImmediatePropagation();
    if (root.dataset.step === "gate" && t instanceof Element && t.closest("form") && gate?.el.contains(t)) engaged = true;
    if (k.key === "Escape") {
      // At the gate Esc is 나중에 연결 (the flow reads skip so), but never while the student types in the form.
      if (root.dataset.step === "gate" && t instanceof Element && t.closest("input, textarea, select")) return;
      k.preventDefault(); motion.cut(); d.command("skip");
    } else if (k.key === "Enter" || k.key === " ") motion.cut();
  }

  function bind(): void {
    const on = <T extends EventTarget>(t: T, type: string, fn: (e: Event) => void, capture = false) => {
      t.addEventListener(type, fn, capture); unbind.push(() => t.removeEventListener(type, fn, capture));
    };
    // Activation inputs cut the stage's motion to its end state (keys: keys() above); scrolling and pointer moves never do.
    on(root!, "click", () => motion.cut(), true);
    on(root!, "scroll", watchSeen);
    if (doc.fonts) on(doc.fonts, "loadingdone", displayFace);
  }

  // ---------- the dock ----------
  interface DockParts { el: HTMLElement; cells: HTMLElement[]; mascot: HTMLImageElement; chip: HTMLElement; word: HTMLElement; title: HTMLElement; desc: HTMLElement; primary: HTMLButtonElement; skip: HTMLButtonElement; command: StageCommand }
  function buildDock(): DockParts {
    const el = make("div", "lms-onb-dock");
    el.setAttribute("role", "group");
    el.setAttribute("aria-labelledby", "lms-onb-step-title");
    const bar = make("ol", "lms-onb-dock__bar");
    bar.setAttribute("aria-hidden", "true");
    const cells = [0, 1, 2, 3].map(i => bar.appendChild(make("li", "", i === 3 ? STAGE_WORDS.barLast : "")));
    const slot = make("div", "lms-onb-dock__mascot");
    const mascot = mascotEl({ pose: "reading", src: d.art.reading, word: "" }, 64);
    slot.append(mascot);
    const textCol = make("div", "lms-onb-dock__text");
    const meta = make("p", "lms-onb-dock__meta");
    const chip = make("span", "lms-onb-dock__chip"), word = make("span", "lms-onb-dock__word");
    meta.append(chip, word);
    const title = make("h2", "lms-onb-dock__title");
    title.id = "lms-onb-step-title"; title.tabIndex = -1;
    const desc = make("p", "lms-onb-dock__desc");
    textCol.append(meta, title, desc);
    const acts = make("div", "lms-onb-dock__acts");
    const primary = make("button", "lms-onb-btn lms-onb-btn--primary");
    primary.type = "button";
    const skip = button("lms-onb-dock__skip", STAGE_WORDS.skip, "skip");
    const parts: DockParts = { el, cells, mascot, chip, word, title, desc, primary, skip, command: "advance" };
    primary.addEventListener("click", () => run(parts.command)); // the command follows the dock's words (paintDock)
    acts.append(primary, skip);
    el.append(bar, slot, textCol, acts);
    return parts;
  }
  /** Draws the dock for `step` from the record (its progress and example choices); `working`: 01's agent is still
   *  acting; `still`: a resume, so the mascot draws at rest. No motion here: show() raises the dock the first time. */
  function paintDock(step: WorkStep, phase: "working" | "rest" | "still"): DockParts {
    if (!dock) { dock = buildDock(); dockWrap!.append(dock.el); }
    const r = d.record();
    // 04: the gate's own status word and pose, and its one dock button (건너뛰기 is 나중에 연결 there); the gate's first
    // view comes from gate.start(), which show() runs before it paints the dock.
    const gv = step === "gate" ? gate?.view ?? null : null;
    if (step === "gate" && !gv) return dock;
    if (gv) dockSeen = titleSeen();
    const w = gv ? gateDockWords(gv, d.mode, dockSeen) : dockWords(step as BeatStep, r?.example ?? { pick: null, boarded: false }, phase === "working");
    const p = r ? dockProgress(r) : { chip: null, cells: ["todo", "todo", "todo", "todo"] as const };
    dock.cells.forEach((c, i) => { c.dataset.cell = p.cells[i] ?? "todo"; });
    dock.chip.textContent = p.chip ?? "";
    dock.word.textContent = w.word;
    dock.el.dataset.pose = w.pose;
    setMascot(dock.mascot, { pose: w.pose, src: d.art[w.pose], word: w.word });
    if (phase === "still") dock.mascot.removeAttribute("data-enter"); // a resume draws at rest: no entry spring
    dock.title.textContent = w.title;
    dock.desc.textContent = w.desc;
    dock.primary.textContent = w.primary;
    dock.primary.dataset.command = w.command;
    dock.command = w.command;
    dock.primary.classList.toggle("lms-onb-btn--primary", !w.quiet);
    dock.primary.classList.toggle("lms-onb-btn--ghost", w.quiet);
    dock.primary.hidden = !w.primary;
    dock.skip.hidden = step === "gate";
    dock.el.hidden = false;
    return dock;
  }

  // ---------- 04: the gate in the workspace ----------
  function gateCell(): HTMLElement {
    if (gate) return gate.el;
    gate = createStageGate({
      doc, live: d.live, memory: d.gateMemory, motion, slot: d.slot, previewNotice: d.previewNotice, announce: d.announce,
      changed(v, prev) {
        if (!open || root?.dataset.step !== "gate" || !dock) return;
        paintDock("gate", "rest");
        if (v.canLand === "auto" && prev?.canLand !== "auto") autoLand();
        // A real answer (a new title): the gate's top comes back into view, unless the student is typing in the form. A
        // field the section just hid with its form (the answer to a submit) is not being typed in, even while it still
        // holds focus until the browser moves it.
        const a = doc.activeElement;
        const typing = a instanceof HTMLElement && a.matches("input, textarea, select") && !!gate?.el.contains(a) && !a.closest("[hidden]") && a.getClientRects().length > 0;
        // After this paint: the gate opens the form (its id field takes focus, without a scroll) right after telling the
        // stage; then the stage places the gate with the form it opened (placeGate).
        // A submit's passing 'wait' view (학교 로그인을 확인하고 있어요) is not placed: the answer that follows is, once (R8C).
        if (prev && prev.title !== v.title && gate && (!typing || (answering && v.next !== "wait"))) queueMicrotask(() => { if (open && gate && root?.dataset.step === "gate") placeGate(gate, false); });
      },
    });
    keepOff = watchForm(gate.el);
    return gate.el;
  }
  /** The band between the top bar and the dock (and the 390 tabbar while it shows, and the on-screen keyboard's edge),
   *  less the gaps. Laid-out sizes for the top bar and the tabbar: they slide in when 04 is the first scene (00 바로
   *  연결), and the slide is not where they stand. The 1440 sidebar (.lms-onb-nav at the left) bounds nothing. */
  function band(gapTop: number, gapBottom: number): Extent {
    const vv = globalThis.visualViewport, edge = vv ? Math.min(innerHeight, vv.offsetTop + vv.height) : innerHeight;
    const bar = root?.querySelector<HTMLElement>(".lms-onb-top");
    const lo = (root?.getBoundingClientRect().top ?? 0) + (bar?.getClientRects().length ? bar.offsetHeight : 0);
    const nav = doc.defaultView?.matchMedia(NARROW).matches ? root?.querySelector<HTMLElement>(".lms-onb-nav") : null;
    const navTop = nav?.getClientRects().length ? innerHeight - nav.offsetHeight : edge;
    const dockTop = dockWrap?.getClientRects().length ? dockWrap.getBoundingClientRect().top : edge;
    return [lo + gapTop, Math.min(edge, dockTop, navTop) - gapBottom];
  }
  /** The gate's parts where they are laid out (viewport px), so a rise still running (the cell, its lines: translateY
   *  only) does not move the target by its offset: each box less the translation of every transformed box from it up
   *  to the stage's root. Fractional, as drawn: summed offsetTops round at every level. */
  function gateParts(g: StageGate): GateParts | null {
    if (!root || !g.el.getClientRects().length) return null;
    const r = root, win = doc.defaultView;
    const lift = (el: Element) => {
      let t = 0;
      for (let n: Element | null = el; n && n !== r; n = n.parentElement) {
        const m = win?.getComputedStyle(n).transform;
        if (m && m !== "none") t += new DOMMatrixReadOnly(m).m42;
      }
      return t;
    };
    const y = (el: HTMLElement) => el.getBoundingClientRect().top - lift(el);
    const ext = (el: HTMLElement | null | undefined): Extent | null => el?.getClientRects().length ? [y(el), y(el) + el.getBoundingClientRect().height] : null;
    const trustEl = g.el.querySelector<HTMLElement>(".lms-gate__trust");
    let trust: Extent | null = null;
    if (trustEl?.getClientRects().length) {
      const rg = doc.createRange(); rg.selectNodeContents(trustEl);
      const line = [...rg.getClientRects()].find(q => q.height > 1 && q.width > 1);
      if (line) trust = [y(trustEl), y(trustEl) + line.bottom - trustEl.getBoundingClientRect().top];
    }
    // The field that holds focus (the section moves it, #861: a refusal focuses the emptied password field), else the
    // first: placing the gate around another field could leave the focused one under the dock.
    const form = formIn(g), active = doc.activeElement;
    const input = active instanceof HTMLElement && active.matches("input:not([type=hidden])") && !!form?.contains(active) ? active
      : form?.querySelector<HTMLElement>("input:not([type=hidden])");
    const head = ext(g.el.querySelector<HTMLElement>(".lms-onb-needs__head")), title = ext(g.heading), cell = ext(g.el);
    if (!head || !title || !cell) return null;
    return { head, title, cell, trust, first: ext(g.el.querySelector<HTMLElement>(".lms-gate__lines p:not(.lms-gate__trust)")),
      field: ext(input?.closest("label") ?? input), row: ext(form?.querySelector<HTMLElement>(":scope > .live-actions")) };
  }
  /** Focus is on a field of the section's open form. */
  function focusInForm(g: StageGate): boolean {
    const a = doc.activeElement, form = formIn(g);
    return a instanceof HTMLElement && a.matches("input:not([type=hidden])") && !!form?.contains(a);
  }
  /** 04 comes into view (repair r5 M1): when it arrives (a step to it, a reload at it) and after each answer the stage
   *  places the gate itself (gatePlacement: the chip → [연결하기] when it fits; the title, the trust block and the id
   *  field at 390; the trust block's first line and the focused id field, the title above, at 360 (r7); after an answer
   *  its title and first line, with the id field when both fit). The gate's own focus on the id field does not scroll
   *  (preventScroll), and keepForm stays out until the student touches the form. */
  function placeGate(g: StageGate, still: boolean): void {
    clearTimeout(placeWait); placeWait = undefined;
    if (!root) return;
    engaged = false;
    const p = gateParts(g);
    if (!p) return;
    placedAt = performance.now(); placedH = g.el.getBoundingClientRect().height;
    // A smooth placement still on its way (the gate's first view, then the form it opens a moment later) is measured
    // where it ends: from mid-way the next window may already look in view and the first one's target would stand
    // (repair r8: 1280 720's 03 → 04 kept the checking view's scroll and left [연결하기] under the dock).
    const now = root.scrollTop, from = placeTo !== null && performance.now() < smoothUntil ? placeTo : now, off = from - now;
    const at = (e: Extent | null): Extent | null => e && [e[0] - off, e[1] - off];
    const q: GateParts = off ? { head: at(p.head)!, title: at(p.title)!, first: at(p.first), trust: at(p.trust), field: at(p.field), row: at(p.row), cell: at(p.cell)! } : p;
    const wide = !doc.defaultView?.matchMedia(NARROW).matches;
    const to = from + gatePlacement(q, band(0, 0), { arrive: g.view?.steps[0]?.state === "todo", wide, keep: KEEP_GAP, focused: focusInForm(g) }, [KEEP_GAP, REVEAL_GAP]);
    if (off && Math.abs(to - from) <= 1) return; // the running placement already ends there
    const smooth = !still && !motion.reduced && Math.abs(to - now) > 1;
    smoothUntil = smooth ? performance.now() + KEEP_SMOOTH_MS : 0;
    placeTo = smooth ? to : null;
    if (Math.abs(to - now) > 1) root.scrollTo({ top: Math.round(to), behavior: smooth ? "smooth" : "auto" });
    if (smooth) setTimeout(() => keepForm(), KEEP_SMOOTH_MS + 20);
  }
  /** While the section's form is open in the gate and focus is in it, its submit row ([연결하기] [취소]) ends above the
   *  dock, the 390 tabbar and the on-screen keyboard's edge (visualViewport), once the student touched the form (a tap,
   *  a key, typing: `engaged`) or the viewport changed (the keyboard): the layout under the form changing after that —
   *  the dock folding to its button row, focus moving between the fields — runs it again; the gate's own first focus,
   *  and the student's own scrolling, never do (repair r5 M1: it dragged 04's title and trust block off screen). The
   *  focused field's row (its label too) has priority: when the button row cannot fit as well, that row stays under the
   *  top bar. */
  function keepForm(viewport = false): void {
    if (!open || !root || root.dataset.step !== "gate" || !gate || performance.now() < smoothUntil || !(engaged || viewport)) return;
    const form = formIn(gate), a = doc.activeElement;
    if (!form || !(a instanceof HTMLElement) || !form.contains(a)) return;
    const row = form.querySelector<HTMLElement>(":scope > .live-actions") ?? form.querySelector<HTMLElement>("button[type=submit]")?.parentElement ?? null;
    const input = a.matches("input, textarea, select") ? a : form.querySelector<HTMLElement>("input:not([type=hidden])");
    const box = (el: Element | null | undefined) => el?.getClientRects().length ? el.getBoundingClientRect() : null;
    const r = box(row), f = box(input?.closest("label") ?? input);
    if (!r || !f) return;
    const ext = (q: DOMRect | null): Extent | null => q && [q.top, q.bottom];
    const dy = formKeep({ field: [f.top, f.bottom], row: [r.top, r.bottom], head: ext(box(gate.el.querySelector(".lms-onb-needs__head"))), title: ext(box(gate.heading)) },
      band(0, 0), KEEP_GAP);
    if (Math.abs(dy) > 1) root.scrollBy({ top: Math.round(dy), behavior: "auto" });
  }
  /** 04 placed itself a moment ago and the student has not touched the form: a cell that changed size since is placed
   *  again (FOLLOW_MS). */
  function follow(): void {
    const g = gate;
    if (!open || !g || engaged || placeWait !== undefined || root?.dataset.step !== "gate" || performance.now() - placedAt > FOLLOW_MS) return;
    if (Math.abs(g.el.getBoundingClientRect().height - placedH) > 0.5) placeGate(g, false);
  }
  /** keepForm's triggers: the student's own touch of the form (a tap, a button, typing; keys() marks a key), the gate's
   *  and the dock's size, focus coming into the gate, and the (visual) viewport's size. */
  function watchForm(el: HTMLElement): () => void {
    let frame = 0, viewport = false;
    const soon = (vp = false) => { viewport ||= vp; if (!frame) frame = requestAnimationFrame(() => { frame = 0; const v = viewport; viewport = false; keepForm(v); }); };
    const touched = (e: Event) => { answering = false; if (e.target instanceof Element && e.target.closest("form, button")) { engaged = true; soon(); } };
    const typed = () => { answering = false; soon(); };
    const submitted = () => { answering = true; };
    const focused = (e: Event) => { if (e.target instanceof Node && el.contains(e.target)) soon(); };
    const resized = () => soon(true);
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => { soon(); follow(); }) : null;
    ro?.observe(el);
    if (dockWrap) ro?.observe(dockWrap);
    const vv = globalThis.visualViewport;
    el.addEventListener("pointerdown", touched, true);
    el.addEventListener("input", typed, true);
    el.addEventListener("submit", submitted, true);
    doc.addEventListener("focusin", focused);
    addEventListener("resize", resized);
    vv?.addEventListener("resize", resized);
    return () => {
      ro?.disconnect(); cancelAnimationFrame(frame);
      el.removeEventListener("pointerdown", touched, true); el.removeEventListener("input", typed, true); el.removeEventListener("submit", submitted, true);
      doc.removeEventListener("focusin", focused); removeEventListener("resize", resized); vv?.removeEventListener("resize", resized);
    };
  }
  /** Whether the gate's title stands inside the band between the top bar and the dock (repair r5 M2: the dock does not
   *  say it again beside it). */
  function titleSeen(): boolean {
    const t = gate?.heading;
    if (!root || !t?.getClientRects().length) return false;
    const r = t.getBoundingClientRect(), [lo, hi] = band(0, 0);
    return r.top >= lo - 1 && r.bottom <= hi + 1;
  }
  /** A scroll at 04: the dock's words follow whether the gate's title is on screen, once a frame. */
  function watchSeen(): void {
    if (seenFrame || root?.dataset.step !== "gate") return;
    seenFrame = requestAnimationFrame(() => {
      seenFrame = 0;
      if (open && dock && gate?.view && root?.dataset.step === "gate" && titleSeen() !== dockSeen) paintDock("gate", "rest");
    });
  }
  /** The section's form while it is open in the gate: with the trust lines beside it the gate is taller than the band
   *  between the top bar and the dock, and the form (the field the gate focused, 연결하기) is what must stand clear. */
  const formIn = (g: StageGate): HTMLElement | undefined => g.el.querySelector<HTMLElement>("form:not([hidden])") ?? undefined;
  function closeGate(): void { keepOff?.(); keepOff = null; release(gate); gate = null; }
  /** Every way the stage's gate gives the borrowed section back (a step back, 나중에 연결, Esc, the landing, a route change)
   *  first does what the form's 취소 does, as the standalone sheet does on close: a password typed at 04 never waits in
   *  the page for the next opening (U1+U2 review security-1). */
  function release(g: StageGate | null): void {
    if (!g) return;
    d.live?.connection?.closeForm();
    g.close();
  }
  /** Landing A: a moment to read 내 시간표를 찾았어요 with its ✓, then it lands by itself; a cut lands at once. */
  function autoLand(): void {
    const go = () => { off(); if (open && root?.dataset.step === "gate") run("land"); };
    const off = motion.settle(go);
    motion.later(AUTO_LAND_MS, go);
  }

  /** 00 → 01: the mascot flies from 00 to the dock (a copy, never [data-lms-mascot]; the dock's waits unseen until it
   *  lands), and the dock rises. Reduced motion: no flight, the dock's mascot fades in. */
  function enterDock(parts: DockParts, from: DOMRect | null, src: HTMLElement | undefined): void {
    const target = parts.mascot.getBoundingClientRect(); // before the rise moves it
    if (from && src instanceof HTMLImageElement && root && !motion.reduced && target.width) {
      const copy = src.cloneNode() as HTMLImageElement;
      copy.removeAttribute("data-lms-mascot"); copy.removeAttribute("data-enter"); copy.removeAttribute("class"); copy.removeAttribute("style");
      copy.dataset.lmsMascotFlight = "";
      parts.mascot.removeAttribute("data-enter");
      motion.play(animate(parts.mascot, [{ opacity: 0 }, { opacity: 0, offset: 0.96 }, { opacity: 1 }], { duration: BEAT.moves.mascot, easing: EASE.linear }));
      flyArc(root, motion, copy, from, target, { duration: BEAT.moves.mascot, lift: 72, scaleTo: target.width / from.width });
    }
    motion.play(animate(parts.el, [{ opacity: 0, transform: "translateY(24px)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: EASE.sheet, fill: "backwards" }));
  }

  function drop(prev: StepView | null, moving: boolean): void {
    if (!prev) return;
    if (moving) {
      // Moving on: the old step plays out over the new one (the scene stacks its children), then goes.
      prev.el.classList.add("is-leaving");
      void prev.leave().then(() => prev.el.remove());
    } else prev.el.remove();
  }

  function show(step: StageStep, how: { resume: boolean; from: OnboardingStep | null }): void {
    if (!open) openRoot();
    const el = root!, prev = view, moving = how.from !== null;
    el.dataset.step = step;
    // 03's toast never outlives its step. Over 640 px it is a row of the dock and 04 places its gate against the dock in
    // this same task, so it goes at once (repair r8: its 160ms fade left the dock 52px taller while placeGate measured);
    // at 640 px and under it stands above the dock and leaves with toast(false) as before r8 (r8 review: going at once
    // there moved nothing). On 03 → 04 the focused gate field hides it at once (onboarding.css, max-width 640px), so
    // that path paints no fade there, the same as before r8 (r10 verification v10-1).
    if (toastEl?.dataset.kind === "board") {
      if (doc.defaultView?.matchMedia(TOAST_IN_DOCK).matches) { toastEl.remove(); toastEl = null; } else toast(false);
    }
    if (step !== "gate") closeGate(); // 처음부터 from the gate: the section goes home
    if (step === "arrive") {
      drop(prev, moving);
      if (beats) el.scrollTop = 0; // 처음부터 from a scrolled workspace: 00 starts at its top
      beats = null;
      if (dock) dock.el.hidden = true;
      view = renderArrive(scene!, { doc, art: d.art, motion, command: run }, { resume: how.resume });
    } else {
      const still = how.resume || !moving;
      let mascotFrom: DOMRect | null = null, mascotSrc: HTMLElement | undefined;
      if (beats && prev?.el === beats.el) beats.to(step, { still });
      else {
        // 00 → 01: the proof card moves on as the same element; where it and the mascot stood is measured first.
        let handoff: Handoff | null = null;
        if (prev?.card && how.from === "arrive" && !still) {
          handoff = { card: prev.card, from: prev.card.getBoundingClientRect() };
          mascotFrom = prev.mascot?.getBoundingClientRect() ?? null; mascotSrc = prev.mascot;
        }
        el.scrollTop = 0;
        beats = renderBeats(scene!, { doc, motion, command: run, record: d.record, layer: el, gate: gateCell }, step, { still, handoff });
        drop(prev, moving);
      }
      const first = !dock || dock.el.hidden;
      // 04: the gate borrows the section and paints once its cell is in the workspace (its form may take focus).
      if (step === "gate") gateCell(), gate!.start({ still });
      const working = step === "body" && how.from === "arrive" && !still;
      const parts = paintDock(step, still ? "still" : working ? "working" : "rest");
      // The gate's first view may already be the found timetable (a connected student replaying): landing A starts by
      // itself then too, not only when an answer changes the view.
      if (step === "gate" && gate?.view?.canLand === "auto") autoLand();
      if (working) {
        // 01's agent acts (stage-beats.ts BEAT.body), then says 완료; a cut settles it at once.
        const done = () => { off(); if (open && root?.dataset.step === "body") paintDock("body", "rest"); };
        const off = motion.settle(done);
        motion.later(BEAT.body.done, done);
      }
      if (first && !still) enterDock(parts, mascotFrom, mascotSrc);
      const b = beats, g = step === "gate" ? gate : null;
      view = g ? { el: b.el, heading: g.heading, title: g.view?.title ?? "", leave: () => b.leave() }
        : { el: b.el, heading: parts.title, title: parts.title.textContent ?? "", leave: () => b.leave() };
      if (g) {
        // The form opens where the gate asks (its id field takes focus without a scroll, SPEC §7); the stage then places
        // the gate (placeGate, repair r5 M1): from its chip to [연결하기] when that fits between the top bar and the dock
        // (1440), else its title and trust block first (390; the dock folds to its button row while a field has focus,
        // and the form's buttons come up once the student touches the form).
        const into = g.enter();
        if (still) requestAnimationFrame(() => placeGate(g, true));
        else if (motion.reduced && g.view?.next === "wait") placeWait = setTimeout(() => { if (open && gate === g && root?.dataset.step === "gate") placeGate(g, false); }, REDUCED_PLACE_WAIT_MS);
        else placeGate(g, false);
        if (into === "form" && moving) { d.announce(view.title); return; }
      }
    }
    if (moving) {
      // A step the student moved to: its heading takes focus and the one line is announced (00's first open takes nothing).
      // 04 has placed itself (placeGate): the heading's own scroll would cut that smooth placement short (repair r8). It
      // is above the viewport here when the student scrolled 03 down, the gate's cell opening above them (r10, R8E).
      view.heading.focus({ preventScroll: true });
      d.announce(view.title);
      if (step !== "gate" && view.heading.getBoundingClientRect().top < 0) view.heading.scrollIntoView({ block: "nearest" });
    }
  }

  function dropToast(): void {
    const t = toastEl; toastEl = null;
    if (t) { const a = animate(t, [{ opacity: 1 }, { opacity: 0, transform: "translateY(6px)" }], { duration: 160 }); if (a) void a.finished.then(() => t.remove(), () => t.remove()); else t.remove(); }
  }
  /** One toast at a time on the dock: the resume toast, or 03's board toast (it rises; 되돌리기 undoes the example). */
  function showToast(kind: "resume" | "board"): void {
    if (!open || !dockWrap || toastEl?.dataset.kind === kind) return;
    if (toastEl) { toastEl.remove(); toastEl = null; }
    const t = make("div", "lms-onb-toast");
    t.dataset.kind = kind;
    t.setAttribute("role", "status");
    if (kind === "resume") t.append(make("p", "lms-onb-toast__text", STAGE_WORDS.toast), button("lms-onb-toast__btn", STAGE_WORDS.restart, "restart"));
    else t.append(make("p", "lms-onb-toast__text", EXAMPLE.board.toast), button("lms-onb-toast__btn", EXAMPLE.board.undo, "unboard"));
    // 03's board toast above a wide dock sat on 02's candidate chips and the card's lines (repair r3 C5): over 640 px it is
    // a row of the dock itself, so it covers no scene text and the scene reserves its height with the dock's. At 390 it
    // stays above the dock (the reveal keeps the chosen control clear of it).
    if (kind === "board" && dock && doc.defaultView?.matchMedia(TOAST_IN_DOCK).matches) dock.el.append(t);
    else dockWrap.prepend(t);
    toastEl = t;
    if (kind === "board") motion.play(animate(t, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: BEAT.moves.toast, fill: "backwards" }));
  }
  function toast(on: boolean): void { if (on) showToast("resume"); else dropToast(); }

  /** Stops the stage's own life (keys, timers, the dock's height) and forgets its parts; the DOM stays until finish(). */
  function detach(): { el: HTMLElement; gate: StageGate | null } | null {
    if (!open || !root) return null;
    const el = root, g = gate;
    open = false;
    motion.clear();
    for (const off of unbind.splice(0)) off();
    resize?.disconnect(); resize = null;
    keepOff?.(); keepOff = null;
    clearTimeout(placeWait); placeWait = undefined;
    cancelAnimationFrame(seenFrame); seenFrame = 0;
    root = null; scene = null; view = null; beats = null; dock = null; dockWrap = null; toastEl = null; gate = null;
    return { el, gate: g };
  }
  /** Empties the root for good and gives the borrowed section back (unless a replay reopened the stage meanwhile). */
  function finish(el: HTMLElement, g: StageGate | null): void {
    release(g);
    if (open) return; // reopened meanwhile (a replay): the new stage owns the root
    el.hidden = true; el.inert = false; el.replaceChildren();
    delete el.dataset.mode; delete el.dataset.step; delete el.dataset.landing;
    el.removeAttribute("role"); el.removeAttribute("aria-label"); el.removeAttribute("data-display-face"); el.style.removeProperty("--lms-onb-dock-h");
    for (const a of el.getAnimations()) a.cancel();
  }

  /** No landing (a route change, another tab, a returning student): gone at once. */
  function close(): void {
    const s = detach();
    if (!s) return;
    doc.querySelector<HTMLElement>("#app")?.removeAttribute("inert");
    finish(s.el, s.gate);
  }

  /** 05: landing.ts takes over the root (it reads its cells, mascot and examples), uncovers today, and closes it. */
  function land(how: { still: boolean }, reveal: () => void): void {
    const parts = dock, s = detach();
    if (!s) { d.landing.play(null, how, reveal); return; }
    if (parts) parts.el.inert = true;
    s.el.querySelector(".lms-onb-toast")?.remove();
    // While the examples leave the dock may say so (landing.ts decides: only once a connection was tried).
    const say = (line: string) => { if (parts) { parts.title.textContent = line; parts.desc.textContent = ""; } };
    landing = true;
    d.landing.play({ root: s.el, gate: s.gate?.view ?? null, say, leave: () => finish(s.el, s.gate) }, how, () => {
      landing = false;
      doc.querySelector<HTMLElement>("#app")?.removeAttribute("inert");
      reveal();
    });
  }

  return { show, close, toast, guard, land, tour: () => d.landing.tour(), get open() { return open; } };
}
