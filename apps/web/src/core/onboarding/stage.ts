// DP03.3 U3: the first-run stage's DOM (#lms-onboarding[data-mode="stage"]), driven by controller.ts.
// - The root: role=region 'LMS-BOT 처음 안내', fixed over the viewport, after #app. While it is up #app is inert (re-applied
//   by guard() when an option swap replaces #app) and hidden by CSS (html[data-lms-onb="stage"], set before the option
//   mounts), the option chooser and main's floating 연결 button are hidden, and keys never reach the option's shortcuts.
// - The scene: one step at a time — stage-arrive.ts for 00, stage-beats.ts for 01–03 (one example workspace that
//   grows a region per beat; 00's proof card moves into it as the same element and the mascot flies to the dock).
//   A moving step plays out while the next one comes in.
// - The dock (01–03): the only narrator and the one mascot on screen — step chip, status chip, title (the step's h2,
//   focused on every move), one line, one primary button (its words and command follow the example's choices:
//   stage-beats.ts dockWords), 건너뛰기, and the four-cell progress bar. One toast at a time sits on it: the resume
//   toast, or 03's '보드에 올렸어요 · 예시 [되돌리기]'; any step change takes it away.
// - Motion (createStageMotion): every timer and animation of the stage goes through one scope, so an activation input
//   (click, Enter, Space, Esc) finishes what runs and settles every step to its end state; scrolling never does.
import { mascotEl, setMascot } from "../mascot.js";
import { animate, EASE, isReduced } from "../motion.js";
import { dockProgress } from "./flow.js";
import { EXAMPLE } from "./example.js";
import { renderArrive, type StepView } from "./stage-arrive.js";
import { BEAT, dockWords, flyArc, renderBeats, type BeatStep, type BeatsView, type Handoff } from "./stage-beats.js";
import { isChoice, type StageCommand, type StageHost, type StageStep } from "./controller.js";
import type { DataSource, MascotArt, OnboardingRecord, OnboardingStep } from "../types.js";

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

export const STAGE_WORDS = {
  region: "LMS-BOT 처음 안내",
  skip: "건너뛰기",
  toast: "지난번 보던 곳부터 이어서 보여 줘요",
  restart: "처음부터",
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
  let unbind: (() => void)[] = [];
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
  interface DockParts { el: HTMLElement; cells: HTMLElement[]; mascot: HTMLImageElement; chip: HTMLElement; word: HTMLElement; title: HTMLElement; desc: HTMLElement; primary: HTMLButtonElement; command: StageCommand }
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
    const primary = make("button", "lms-onb-btn lms-onb-btn--primary");
    primary.type = "button";
    const parts: DockParts = { el, cells, mascot, chip, word, title, desc, primary, command: "advance" };
    primary.addEventListener("click", () => run(parts.command)); // the command follows the dock's words (paintDock)
    acts.append(primary, button("lms-onb-dock__skip", STAGE_WORDS.skip, "skip"));
    el.append(bar, slot, textCol, acts);
    return parts;
  }
  /** Draws the dock for `step` from the record (its progress and example choices); `working`: 01's agent is still
   *  acting; `still`: a resume, so the mascot draws at rest. No motion here: show() raises the dock the first time. */
  function paintDock(step: BeatStep, phase: "working" | "rest" | "still"): DockParts {
    if (!dock) { dock = buildDock(); dockWrap!.append(dock.el); }
    const r = d.record();
    const w = dockWords(step, r?.example ?? { pick: null, boarded: false }, phase === "working");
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
    dock.el.hidden = false;
    return dock;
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
    if (step === "gate") return; // the gate is U5's (until then the controller hands it to the standalone sheet)
    if (!open) openRoot();
    const el = root!, prev = view, moving = how.from !== null;
    el.dataset.step = step;
    if (toastEl?.dataset.kind === "board") toast(false); // 03's toast never outlives its step
    if (step === "arrive") {
      drop(prev, moving);
      if (beats) el.scrollTop = 0; // 처음부터 from a scrolled workspace: 00 starts at its top
      beats = null;
      if (dock) dock.el.hidden = true;
      view = renderArrive(scene!, { doc, art: d.art, motion, command: run, waitFonts: d.mode === "preview" }, { resume: how.resume });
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
        beats = renderBeats(scene!, { doc, motion, command: run, record: d.record, layer: el }, step, { still, handoff });
        drop(prev, moving);
      }
      const first = !dock || dock.el.hidden;
      const working = step === "body" && how.from === "arrive" && !still;
      const parts = paintDock(step, still ? "still" : working ? "working" : "rest");
      if (working) {
        // 01's agent acts (stage-beats.ts BEAT.body), then says 완료; a cut settles it at once.
        const done = () => { off(); if (open && root?.dataset.step === "body") paintDock("body", "rest"); };
        const off = motion.settle(done);
        motion.later(BEAT.body.done, done);
      }
      if (first && !still) enterDock(parts, mascotFrom, mascotSrc);
      const b = beats;
      view = { el: b.el, heading: parts.title, title: parts.title.textContent ?? "", leave: () => b.leave() };
    }
    if (moving) {
      // A step the student moved to: its heading takes focus and the one line is announced (00's first open takes nothing).
      view.heading.focus({ preventScroll: true });
      d.announce(view.title);
      if (view.heading.getBoundingClientRect().top < 0) view.heading.scrollIntoView({ block: "nearest" });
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
    dockWrap.prepend(t);
    toastEl = t;
    if (kind === "board") motion.play(animate(t, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: BEAT.moves.toast, fill: "backwards" }));
  }
  function toast(on: boolean): void { if (on) showToast("resume"); else dropToast(); }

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
    root = null; scene = null; view = null; beats = null; dock = null; dockWrap = null; toastEl = null;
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
