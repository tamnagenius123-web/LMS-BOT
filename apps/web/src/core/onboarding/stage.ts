// DP03.3 U3: the first-run stage's DOM (#lms-onboarding[data-mode="stage"]), driven by controller.ts.
// - The root: role=region 'LMS-BOT 처음 안내', fixed over the viewport, after #app. While it is up #app is inert (re-applied
//   by guard() when an option swap replaces #app) and hidden by CSS (html[data-lms-onb="stage"], set before the option
//   mounts), the option chooser and main's floating 연결 button are hidden, and keys never reach the option's shortcuts.
// - The scene: one step at a time (stage-arrive.ts for 00; 01–03 are U4's, drawn here as a placeholder: the top bar
//   and the proof card at rest, so the walk works end to end). A moving step plays out while the next one comes in.
// - The dock (01–03): the only narrator and the one mascot on screen — step chip, status chip, title (the step's h2,
//   focused on every move), one line, one primary button, 건너뛰기, and the four-cell progress bar.
// - Motion (createStageMotion): every timer and animation of the stage goes through one scope, so an activation input
//   (click, Enter, Space, Esc) finishes what runs and settles every step to its end state; scrolling never does.
import { mascotEl, setMascot } from "../mascot.js";
import { animate, EASE, isReduced } from "../motion.js";
import { dockProgress } from "./flow.js";
import { EXAMPLE } from "./example.js";
import { createProofCard, renderArrive, type StepView } from "./stage-arrive.js";
import type { StageCommand, StageHost, StageStep } from "./controller.js";
import type { DataSource, MascotArt, MascotPose, OnboardingRecord, OnboardingStep } from "../types.js";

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

// ---------- the dock's words for 01–03 (U4 owns the beats; these stand in until then) ----------
interface DockWords { pose: MascotPose; word: string; title: string; desc: string; primary: string }
export const DOCK: Record<"body" | "video" | "board", DockWords> = {
  body: { pose: "done", word: "완료", title: "본문에서 찾은 휴강은 '오늘 수업'에서 바로 지워요",
    desc: "제목만 봤다면 놓쳤을 공지예요. 근거가 된 원문 줄은 늘 같이 남겨요.", primary: "다음" },
  video: { pose: "waiting-you", word: "나를 기다림", title: "날짜가 모호하면 후보까지만 올려요",
    desc: "강의 영상에서만 나온 날짜는 후보로만 올리고, 고르는 건 직접 해요.", primary: "다음" },
  board: { pose: "done", word: "완료", title: "모으는 건 에이전트, 고르고 옮기는 건 직접",
    desc: "보드·노트·캘린더는 직접 정리하는 곳이에요.", primary: "내 수업으로 채우기 →" },
};
export const STAGE_WORDS = {
  region: "LMS-BOT 처음 안내",
  today: "오늘",
  screen: EXAMPLE.screenChip,
  skip: "건너뛰기",
  toast: "지난번 보던 곳부터 이어서 보여 줘요",
  restart: "처음부터",
} as const;
/** Every visible string the stage adds beyond 00 and the example (the marker check). */
export function stageStrings(): string[] {
  return [...Object.values(STAGE_WORDS), ...Object.values(DOCK).flatMap(w => [w.word, w.title, w.desc, w.primary])];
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
}
export interface Stage extends StageHost {
  /** Keeps #app inert while the stage is up (an option swap replaces #app); context.ts calls it after every commit,
   *  route change and live change, like the account guard. */
  guard(): void;
}

export function createStage(d: StageDeps): Stage {
  const { doc } = d;
  const motion = createStageMotion();
  let open = false, root: HTMLElement | null = null, scene: HTMLElement | null = null, view: StepView | null = null;
  let dockWrap: HTMLElement | null = null, dock: DockParts | null = null, toastEl: HTMLElement | null = null, resize: ResizeObserver | null = null;
  let unbind: (() => void)[] = [];
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text = ""): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag); e.className = css; if (text) e.textContent = text; return e;
  };
  const button = (css: string, label: string, command: StageCommand) => {
    const b = make("button", css, label); b.type = "button"; b.dataset.command = command;
    b.addEventListener("click", () => d.command(command));
    return b;
  };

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
    const el = host();
    el.replaceChildren();
    el.hidden = false; el.inert = false;
    el.dataset.mode = "stage";
    el.setAttribute("role", "region");
    el.setAttribute("aria-label", STAGE_WORDS.region);
    scene = make("div", "lms-onb__scene");
    dockWrap = make("div", "lms-onb__dockwrap");
    el.append(scene, dockWrap);
    root = el; open = true;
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

  function bind(): void {
    const on = <T extends EventTarget>(t: T, type: string, fn: (e: Event) => void, capture = false) => {
      t.addEventListener(type, fn, capture); unbind.push(() => t.removeEventListener(type, fn, capture));
    };
    // Activation inputs cut the stage's motion to its end state; scrolling and pointer moves never do.
    on(root!, "click", () => motion.cut(), true);
    on(doc, "keydown", e => {
      const k = e as KeyboardEvent, t = k.target;
      if (!open || !root || (t instanceof Element && t.closest("dialog[open]"))) return;
      if (k.key === "Escape") { k.preventDefault(); k.stopPropagation(); motion.cut(); d.command("skip"); return; }
      if (k.key === "Enter" || k.key === " ") motion.cut();
      // Keys aimed at the hidden option (focus on body) never reach its shortcuts.
      if (!(t instanceof Node) || !root.contains(t)) k.stopPropagation();
    }, true);
    // Keys typed in the stage stop here: the option's window/document shortcuts never see them.
    on(root!, "keydown", e => e.stopPropagation());
    if (doc.fonts) on(doc.fonts, "loadingdone", displayFace);
  }

  // ---------- the dock ----------
  interface DockParts { el: HTMLElement; cells: HTMLElement[]; mascot: HTMLImageElement; chip: HTMLElement; word: HTMLElement; title: HTMLElement; desc: HTMLElement; primary: HTMLButtonElement }
  function buildDock(): DockParts {
    const el = make("div", "lms-onb-dock");
    el.setAttribute("role", "group");
    el.setAttribute("aria-labelledby", "lms-onb-step-title");
    const bar = make("ol", "lms-onb-dock__bar");
    bar.setAttribute("aria-hidden", "true");
    const cells = [0, 1, 2, 3].map(() => bar.appendChild(make("li", "")));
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
    const primary = button("lms-onb-btn lms-onb-btn--primary", "", "advance");
    acts.append(primary, button("lms-onb-dock__skip", STAGE_WORDS.skip, "skip"));
    el.append(bar, slot, textCol, acts);
    return { el, cells, mascot, chip, word, title, desc, primary };
  }
  function paintDock(step: "body" | "video" | "board", still: boolean): DockParts {
    const first = !dock;
    if (!dock) { dock = buildDock(); dockWrap!.append(dock.el); }
    const w = DOCK[step], r = d.record();
    const p = r ? dockProgress(r) : { chip: null, cells: ["todo", "todo", "todo", "todo"] as const };
    dock.cells.forEach((c, i) => { c.dataset.cell = p.cells[i] ?? "todo"; });
    dock.chip.textContent = p.chip ?? "";
    dock.word.textContent = w.word;
    dock.el.dataset.pose = w.pose;
    setMascot(dock.mascot, { pose: w.pose, src: d.art[w.pose], word: w.word });
    if (still) dock.mascot.removeAttribute("data-enter"); // a resume draws at rest: no entry spring
    dock.title.textContent = w.title;
    dock.desc.textContent = w.desc;
    dock.primary.textContent = w.primary;
    dock.el.hidden = false;
    if (first && !still) motion.play(animate(dock.el, [{ opacity: 0, transform: "translateY(24px)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: EASE.sheet, fill: "backwards" }));
    return dock;
  }

  /** 01–03 until U4: the stage's top bar and the 00 card at rest — an honest frame for the dock, nothing more. */
  function renderBeat(host: HTMLElement): StepView {
    const el = make("section", "lms-onb-beat");
    el.setAttribute("aria-labelledby", "lms-onb-step-title");
    const top = make("header", "lms-onb-top");
    top.append(make("b", "lms-onb-top__today", STAGE_WORDS.today), make("span", "lms-onb-screen", STAGE_WORDS.screen));
    const body = make("div", "lms-onb-beat__body");
    body.append(createProofCard(doc, motion, { replay: false, play: false }).el);
    el.append(top, body);
    host.append(el);
    return {
      el, heading: el, title: "",
      leave() { el.inert = true; const a = animate(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: EASE.linear }); return a ? a.finished.then(() => undefined, () => undefined) : Promise.resolve(); },
    };
  }

  function show(step: StageStep, how: { resume: boolean; from: OnboardingStep | null }): void {
    if (step === "gate") return; // the gate is U5's (until then the controller hands it to the standalone sheet)
    if (!open) openRoot();
    const el = root!, prev = view;
    el.dataset.step = step;
    if (prev && how.from !== null) {
      // Moving on: the old step plays out over the new one (the scene stacks its children), then goes.
      prev.el.classList.add("is-leaving");
      void prev.leave().then(() => prev.el.remove());
    } else prev?.el.remove();
    if (step === "arrive") {
      if (dock) dock.el.hidden = true;
      view = renderArrive(scene!, { doc, art: d.art, motion, command: d.command, waitFonts: d.mode === "preview" }, { resume: how.resume });
    } else {
      view = renderBeat(scene!);
      const parts = paintDock(step, how.resume);
      view = { ...view, heading: parts.title, title: parts.title.textContent ?? "" };
    }
    if (how.from !== null) {
      // A step the student moved to: its heading takes focus and the one line is announced (00's first open takes nothing).
      view.heading.focus({ preventScroll: true });
      d.announce(view.title);
      if (view.heading.getBoundingClientRect().top < 0) view.heading.scrollIntoView({ block: "nearest" });
    }
  }

  function toast(on: boolean): void {
    if (!on) {
      const t = toastEl; toastEl = null;
      if (t) { const a = animate(t, [{ opacity: 1 }, { opacity: 0, transform: "translateY(6px)" }], { duration: 160 }); if (a) void a.finished.then(() => t.remove(), () => t.remove()); else t.remove(); }
      return;
    }
    if (!open || toastEl || !dockWrap) return;
    const t = make("div", "lms-onb-toast");
    t.setAttribute("role", "status");
    t.append(make("p", "lms-onb-toast__text", STAGE_WORDS.toast), button("lms-onb-toast__btn", STAGE_WORDS.restart, "restart"));
    dockWrap.prepend(t);
    toastEl = t;
  }

  function close(how: "static" | "exit"): void {
    if (!open || !root) return;
    const el = root;
    open = false;
    motion.clear();
    for (const off of unbind.splice(0)) off();
    resize?.disconnect(); resize = null;
    doc.querySelector<HTMLElement>("#app")?.removeAttribute("inert");
    const done = () => {
      if (open) return; // reopened meanwhile (a replay): the new stage owns the root
      el.hidden = true; el.inert = false; el.replaceChildren();
      delete el.dataset.mode; delete el.dataset.step;
      el.removeAttribute("role"); el.removeAttribute("aria-label"); el.removeAttribute("data-display-face"); el.style.removeProperty("--lms-onb-dock-h");
      for (const a of el.getAnimations()) a.cancel();
    };
    root = null; scene = null; view = null; dock = null; dockWrap = null; toastEl = null;
    if (how === "static") { done(); return; }
    el.inert = true;
    const a = animate(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: EASE.linear, fill: "forwards" });
    if (a) void a.finished.then(done, done); else done();
    // The student lands on the option's today: its heading takes focus once html[data-lms-onb] is gone (next microtask).
    queueMicrotask(() => {
      const h = [...doc.querySelectorAll<HTMLElement>("#app h1")].find(x => x.getClientRects().length > 0 && getComputedStyle(x).visibility !== "hidden");
      if (!h) return;
      if (!h.hasAttribute("tabindex")) h.tabIndex = -1;
      h.focus({ preventScroll: true });
    });
  }

  return { show, close, toast, guard, get open() { return open; } };
}
