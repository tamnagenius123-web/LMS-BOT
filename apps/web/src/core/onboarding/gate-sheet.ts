// DP03.3 U2: the connection gate on its own (ctx.ui.openConnect) — a sheet over the option, outside any first-run
// stage (docs/design/ui/v3/ONBOARDING.md §9 '게이트 단독 모드').
// - The section: the real #live-connection (its form holds the app's only password field) is borrowed by a DOM move
//   (createSectionSlot, through context.ts connectSlot) and given back on close. Nothing here reads, keeps or redraws
//   what the student types; the handle (ConnectionHandle) is the only way in.
// - The words: gateView(livePhase(snapshot), …) and nothing else (flow.ts). The preview: previewGateView with the
//   preview's own not-connected notice in the slot, never '연결됨'.
// - The first read: [첫 읽기 시작] calls handle.collect() on the student's click; nothing here ever calls it by itself.
// - Layout (onboarding.css): wide, a panel dropping under the top bar (≤720px) over a scrim; ≤640px, a bottom sheet that
//   rides above the on-screen keyboard (visualViewport) and scrolls a focused field into view. role=dialog, aria-modal,
//   focus kept inside, Esc / 닫기 return focus to the opener. No mascot: the option's own pill already shows the one on
//   screen; the status is a text chip.
import { LIVE_CAPABILITIES, livePhase } from "../live-model.js";
import { animate, EASE } from "../motion.js";
import type { GateAction, GateView } from "./flow.js";
import { gateView, previewGateView } from "./flow.js";
import type { LivePhase, LiveSource, ViewId } from "../types.js";

// ---------- the borrowed section ----------
/** Borrows one node into a slot and gives it back to where it was (SPEC §3.5-2). Only the latest slot holds it: an older
 *  slot's restore is a no-op. A slot that left the document gives it back at the next guard(). */
export interface SectionSlot {
  slot(el: HTMLElement): () => void;
  guard(): void;
}
export function createSectionSlot(section: HTMLElement): SectionSlot {
  let token = 0, holder: HTMLElement | null = null, home: { parent: ParentNode; next: Node | null } | null = null;
  const restore = () => {
    token++;
    holder = null;
    if (!home) return;
    const { parent, next } = home;
    home = null;
    if (next && next.parentNode === parent) parent.insertBefore(section, next); else parent.append(section);
  };
  return {
    slot(el) {
      const mine = ++token;
      // Home is where the section sat before the first borrow, never a previous slot.
      if (!home && section.parentNode) home = { parent: section.parentNode, next: section.nextSibling };
      holder = el;
      el.append(section);
      return () => { if (mine === token) restore(); };
    },
    guard() { if (holder && !holder.isConnected) restore(); },
  };
}

// ---------- what the sheet's buttons do (DOM-free) ----------
/** Standalone there is no landing stage: the gate's `land` (and an automatic landing A) becomes 오늘로 가기. */
export type SheetCommand = "first-read" | "open-form" | "today" | "close";
export interface SheetButton { command: SheetCommand; label: string; primary: boolean }
const COMMAND: Record<GateAction | "later", SheetCommand> = { "first-read": "first-read", "open-form": "open-form", land: "today", later: "close" };
export function sheetButtons(v: GateView): SheetButton[] {
  const out: SheetButton[] = [];
  if (v.primary) out.push({ command: COMMAND[v.primary.action], label: v.primary.label, primary: true });
  else if (v.canLand === "auto") out.push({ command: "today", label: "오늘로 가기", primary: true });
  if (v.exit) out.push({ command: COMMAND[v.exit.action], label: v.exit.label, primary: false });
  return out;
}
/** Open the section's form when a form view first shows (the sheet opening, or a refused attempt); a repaint of the
 *  same view never does, so what the student is typing stays. */
export function shouldOpenForm(prev: GateView | null, next: GateView): boolean {
  return next.form && (!prev || !prev.form || prev.title !== next.title);
}
/** [첫 읽기 시작] on this page: sent → the section re-reads after the answer (checking) → idle again at the next
 *  answered phase, so a refused or unanswered request never leaves the gate saying it is still asking. */
export type FirstRead = "idle" | "sent" | "answering";
export function firstReadAfter(state: FirstRead, phase: LivePhase): FirstRead {
  if (state === "sent" && phase === "checking") return "answering";
  if (state === "answering" && phase !== "checking") return "idle";
  return state;
}

// ---------- the sheet ----------
export interface GateSheetDeps {
  doc: Document;
  /** Live: the source (snapshot, connection handle). Null in the preview. */
  live: LiveSource | null;
  /** context.ts connectSlot: borrows the live section into the slot; the returned function gives it back. */
  slot(el: HTMLElement): () => void;
  /** The preview's not-connected notice for the slot (context.ts previewNotice). */
  previewNotice(): HTMLElement;
  go(view: ViewId): void;
  announce(message: string): void;
}
export interface GateSheet {
  /** `closed` (DP03.3 U3, the first-run stage handing its gate step to this sheet) runs once when the sheet closes, or
   *  at once when it cannot open. */
  open(returnFocus?: HTMLElement | null, closed?: () => void): void;
  close(): void;
  readonly opened: boolean;
}

const NARROW = "(max-width: 640px)";
const DOT: Record<GateView["steps"][number]["state"], string> = { done: "✓", fail: "!", todo: "", run: "", later: "", unknown: "?" };
const FOCUSABLE = "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, a[href], [tabindex]:not([tabindex='-1'])";

export function createGateSheet(d: GateSheetDeps): GateSheet {
  const { doc, live } = d;
  const win = doc.defaultView;
  let opened = false, scheduled = false, shown: GateView | null = null, first: FirstRead = "idle";
  let restore: (() => void) | null = null, opener: HTMLElement | null = null, inerted: HTMLElement[] = [], unbind: (() => void)[] = [];
  let onClosed: (() => void) | null = null;
  let root: HTMLElement | null = null, panel: HTMLElement | null = null;
  // The sheet's parts, made by build() on every open (the sheet is emptied on close).
  const part = {} as Record<"chip" | "word" | "title" | "lines" | "why" | "whyBody" | "steps" | "slot" | "acts", HTMLElement>;

  // Every snapshot moves the first-read state, open or not, so no answer is missed while the sheet is closed.
  live?.subscribe(() => {
    if (first !== "idle") first = firstReadAfter(first, livePhase(live.snapshot()));
    schedule();
  });

  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text = ""): HTMLElementTagNameMap[K] => {
    const el = doc.createElement(tag); el.className = css; if (text) el.textContent = text; return el;
  };
  function host(): HTMLElement {
    let el = doc.querySelector<HTMLElement>("#lms-onboarding");
    if (!el) {
      // The stage root sits after #app (check.mjs reads [data-lms-region] document-wide; the stage never uses it).
      el = make("div", ""); el.id = "lms-onboarding"; el.hidden = true;
      const app = doc.querySelector("#app");
      if (app) app.after(el); else doc.body.append(el);
    }
    return el;
  }
  function build(el: HTMLElement): HTMLElement {
    const scrim = make("div", "lms-gate__scrim");
    scrim.addEventListener("click", () => close());
    const p = make("div", "lms-gate");
    p.setAttribute("role", "dialog"); p.setAttribute("aria-modal", "true"); p.setAttribute("aria-labelledby", "lms-gate-title");
    const head = make("div", "lms-gate__head");
    part.chip = make("span", "lms-gate__chip");
    part.word = make("span", "lms-gate__word");
    const x = make("button", "lms-gate__close");
    x.type = "button"; x.setAttribute("aria-label", "닫기");
    const glyph = make("span", "", "×");
    glyph.setAttribute("aria-hidden", "true");
    x.append(glyph);
    x.addEventListener("click", () => close());
    head.append(part.chip, part.word, x);
    part.title = make("h2", "lms-gate__title"); part.title.id = "lms-gate-title"; part.title.tabIndex = -1;
    part.lines = make("div", "lms-gate__lines");
    part.why = make("details", "lms-gate__why");
    part.whyBody = make("div", "lms-gate__why-body");
    part.why.append(make("summary", "", "자세히"), part.whyBody);
    part.steps = make("ol", "lms-gate__steps");
    part.slot = make("div", "lms-gate__slot");
    part.acts = make("div", "lms-gate__acts");
    part.acts.addEventListener("click", e => {
      const b = (e.target as Element).closest<HTMLButtonElement>("button[data-command]");
      if (b) run(b.dataset.command as SheetCommand);
    });
    p.append(head, part.title, part.lines, part.why, part.steps, part.slot, part.acts);
    el.replaceChildren(scrim, p);
    el.dataset.mode = "gate"; el.dataset.step = "gate"; el.hidden = false;
    return p;
  }

  function view(): GateView {
    if (!live) return previewGateView(LIVE_CAPABILITIES);
    const snap = live.snapshot();
    return gateView(livePhase(snap), snap.connection, snap.overview, LIVE_CAPABILITIES,
      { submission: live.connection?.submission() ?? null, requested: first !== "idle" });
  }
  function paint(): void {
    if (!opened || !panel) return;
    const v = view(), prev = shown;
    shown = v;
    panel.dataset.pose = v.pose;
    part.chip.textContent = v.chip;
    part.word.textContent = v.word;
    part.title.textContent = v.title;
    part.lines.replaceChildren(...v.lines.filter(l => !l.aux).map(l => make("p", "", l.text)));
    // The server's own words (verbatim, may be English) are secondary detail, behind 자세히, never the status.
    const aux = v.lines.filter(l => l.aux);
    part.why.hidden = !aux.length;
    part.whyBody.replaceChildren(...aux.map(l => make("p", "", l.text)));
    part.steps.replaceChildren(...v.steps.map((s, i) => {
      const li = make("li", "lms-gate__step");
      li.dataset.state = s.state;
      const dot = make("span", "lms-gate__dot", DOT[s.state] || String(i + 1));
      dot.setAttribute("aria-hidden", "true");
      li.append(dot, make("span", "lms-gate__label", s.label));
      if (s.note) li.append(make("span", "lms-gate__note", s.note));
      return li;
    }));
    const had = part.acts.contains(doc.activeElement) ? (doc.activeElement as HTMLElement).dataset.command ?? null : null;
    part.acts.replaceChildren(...sheetButtons(v).map(b => {
      const el = make("button", b.primary ? "lms-gate__btn lms-gate__btn--primary" : "lms-gate__btn", b.label);
      el.type = "button"; el.dataset.command = b.command;
      return el;
    }));
    if (had) (part.acts.querySelector<HTMLElement>(`[data-command="${had}"]`) ?? part.title).focus({ preventScroll: true });
    if (prev && prev.title !== v.title) d.announce(v.title);
    if (live?.connection && shouldOpenForm(prev, v)) live.connection.openForm();
  }
  function schedule(): void {
    if (scheduled || !opened) return;
    scheduled = true;
    // After the section's own synchronous work (it hides its form right after its callbacks), then once per burst.
    queueMicrotask(() => { scheduled = false; paint(); });
  }
  function run(c: SheetCommand): void {
    const handle = live?.connection ?? null;
    if (c === "first-read") { if (handle && first === "idle" && handle.collect()) first = "sent"; schedule(); }
    else if (c === "open-form") handle?.openForm();
    else if (c === "close") close();
    else { close(); d.go("today"); }
  }

  function trap(e: KeyboardEvent): void {
    // Option shortcuts never see keys typed in the sheet.
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); close(); return; }
    if (e.key !== "Tab" || !panel) return;
    const f = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(el => el.getClientRects().length && !el.closest("[hidden]"));
    if (!f.length) { e.preventDefault(); return; }
    const at = doc.activeElement, firstEl = f[0]!, lastEl = f[f.length - 1]!;
    if (e.shiftKey && (at === firstEl || !panel.contains(at))) { e.preventDefault(); lastEl.focus(); }
    else if (!e.shiftKey && (at === lastEl || !panel.contains(at))) { e.preventDefault(); firstEl.focus(); }
  }
  function bind(): void {
    const on = <T extends EventTarget>(t: T | null | undefined, type: string, fn: (e: Event) => void) => {
      if (!t) return; t.addEventListener(type, fn); unbind.push(() => t.removeEventListener(type, fn));
    };
    on(panel, "keydown", e => trap(e as KeyboardEvent));
    // Focus that leaves the sheet (not into a modal dialog opened from it) comes back to its heading.
    on(doc, "focusin", e => {
      const t = e.target as Node | null;
      if (opened && root && t && !root.contains(t) && !(t instanceof Element && t.closest("dialog[open]"))) part.title.focus({ preventScroll: true });
    });
    on(win, "hashchange", () => close());
    const narrow = win?.matchMedia(NARROW);
    on(panel, "focusin", e => {
      const t = e.target;
      if (narrow?.matches && t instanceof HTMLElement && t.matches("input, textarea, select")) t.scrollIntoView({ block: "center" });
    });
    const vv = win?.visualViewport;
    const lift = () => {
      if (!vv || !win || !panel) return;
      panel.style.setProperty("--lms-gate-lift", `${Math.max(0, Math.round(win.innerHeight - vv.height - vv.offsetTop))}px`);
      panel.style.setProperty("--lms-gate-vh", `${Math.round(vv.height)}px`);
    };
    on(vv, "resize", lift); on(vv, "scroll", lift);
    lift();
  }

  function open(returnFocus?: HTMLElement | null, closed?: () => void): void {
    if (opened) { part.title.focus({ preventScroll: true }); return; }
    const el = host();
    // The first-run stage (data-mode=stage) has its own gate; this sheet never replaces it.
    if (!el.hidden && el.dataset.mode === "stage") { closed?.(); return; }
    const handle = live?.connection ?? null;
    if (live && !handle) { console.error("openConnect: the connection section is not mounted"); d.go("settings"); closed?.(); return; }
    onClosed = closed ?? null;
    const active = doc.activeElement;
    opener = returnFocus ?? (active instanceof HTMLElement && active !== doc.body ? active : null);
    root = el; panel = build(el); opened = true; shown = null;
    if (handle) restore = d.slot(part.slot); else part.slot.append(d.previewNotice());
    // aria-modal is the contract; inert keeps the option and the chooser out of reach of focus and assistive tech too.
    inerted = ["#app", ".lms-switcher"].map(s => doc.querySelector<HTMLElement>(s)).filter((x): x is HTMLElement => !!x && !x.inert);
    for (const x of inerted) x.inert = true;
    bind();
    paint();
    if (!panel.contains(doc.activeElement)) part.title.focus({ preventScroll: true });
    const narrow = win?.matchMedia(NARROW).matches ?? false;
    animate(panel, narrow ? [{ opacity: 0, transform: "translateY(24px)" }, { opacity: 1, transform: "none" }]
      : [{ opacity: 0, transform: "translateY(-12px)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: EASE.sheet, fill: "backwards" });
    animate(el.firstElementChild, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: "backwards" });
  }
  function close(): void {
    if (!opened) return;
    opened = false; shown = null;
    restore?.(); restore = null;
    for (const off of unbind.splice(0)) off();
    for (const x of inerted.splice(0)) x.inert = false;
    if (root) { root.hidden = true; root.replaceChildren(); delete root.dataset.mode; delete root.dataset.step; }
    root = null; panel = null;
    const back = opener; opener = null;
    back?.focus({ preventScroll: true });
    const after = onClosed; onClosed = null;
    // The opener can be gone (an option repainted it) or hidden (a closed panel): the needs band's button stands in.
    if (!back || doc.activeElement !== back) doc.querySelector<HTMLElement>('#app [data-lms-region="needs"] button:not([disabled])')?.focus({ preventScroll: true });
    after?.();
  }

  return { open, close, get opened() { return opened; } };
}
