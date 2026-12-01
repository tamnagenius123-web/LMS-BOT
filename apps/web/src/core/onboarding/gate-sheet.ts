// DP03.3 U2: the connection gate on its own (ctx.ui.openConnect) — a sheet over the option, outside any first-run
// stage (docs/design/ui/v3/ONBOARDING.md §9 '게이트 단독 모드').
// - The section: the real #live-connection (its form holds the app's only password field) is borrowed by a DOM move
//   (createSectionSlot, through context.ts connectSlot) and given back on close. Nothing here reads, keeps or redraws
//   what the student types; the handle (ConnectionHandle) is the only way in. Closing does what the form's 취소 does
//   (handle.closeForm), so no typed password stays behind.
// - The words: gateView(livePhase(snapshot), …) and nothing else (flow.ts). The preview: previewGateView with the
//   preview's own not-connected notice in the slot, never '연결됨'.
// - The first read: [첫 읽기 시작] calls handle.collect() on the student's click; nothing here ever calls it by itself.
//   The section's own 수집 시작 sends the same request, so a collect in flight (handle.collecting) counts as the first
//   read wherever the gate offers it.
// - Layout (onboarding.css): wide, a panel dropping under the top bar (≤720px) over a scrim; ≤640px, a bottom sheet that
//   rides above the on-screen keyboard (visualViewport) and scrolls a focused field into view. role=dialog, aria-modal,
//   focus kept inside, Esc / 닫기 return focus to the opener. While it is open its keys are its own wherever focus is (a
//   window capture listener added before any option mounts), so no option shortcut fires behind it. No mascot: the
//   option's own pill already shows the one on screen; the status is a text chip.
import { LIVE_CAPABILITIES, livePhase } from "../live-model.js";
import { animate, EASE } from "../motion.js";
import type { GateAction, GateView } from "./flow.js";
import { gateView, previewGateView } from "./flow.js";
import type { ConnectionSubmission, LiveConnection, LivePhase, LiveSource, ViewId } from "../types.js";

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
 *  answered phase, so a refused or unanswered request never leaves the gate saying it is still asking. DP03.3 repair
 *  R14: answered at a verified phase whose collection is still not_started (`notStarted`), the request did not go through
 *  (a 503, a timeout): 'missed' — the gate says so and offers the click again until it is pressed. */
export type FirstRead = "idle" | "sent" | "answering" | "missed";
export function firstReadAfter(state: FirstRead, phase: LivePhase, notStarted = false): FirstRead {
  if (state === "sent" && phase === "checking") return "answering";
  if (state === "answering" && phase !== "checking") return phase === "verified" && notStarted ? "missed" : "idle";
  return state;
}
/** gateView's GateContext from the first-read state: in flight, or answered without going through. */
export function firstReadContext(state: FirstRead): { requested: boolean; missed: boolean } {
  return { requested: state === "sent" || state === "answering", missed: state === "missed" };
}
/** The snapshot's connection is verified and its collection still not_started (for firstReadAfter). */
export function stillNotStarted(connection: LiveConnection): boolean {
  return typeof connection === "object" && connection !== null && connection.verification.status === "verified" && connection.collection.status === "not_started";
}
/** The section's own 수집 시작 sends the same request as [첫 읽기 시작] (ConnectionHandle.collecting). While the gate
 *  offers the first read (`offered`: its view's primary is first-read), a collect in flight is that first read whichever
 *  button sent it, so the gate never keeps saying nothing is fetched beside the section's '수집 중이에요.'. */
export function firstReadSeen(state: FirstRead, collecting: boolean, offered: boolean): FirstRead {
  return (state === "idle" || state === "missed") && collecting && offered ? "sent" : state;
}
/** Whether the last submit's answer (ConnectionHandle.submission) is spent, so the gate passes no submission to
 *  gateView. An answer stands in for the phase only until the server's own state answers after it: a verified answer
 *  (the session exists) at the first phase that is not checking, so a later re-read (after a collect, a resume) that is
 *  still checking or fails is never dressed as '학교 로그인을 확인했어요'; any answer once a stored phase answers (a
 *  session exists and its record speaks). Without a session the phase returns to signed-out, through a transient
 *  server-unavailable, so a refused or unverified answer stays the only record of the attempt. A new attempt starts over. */
const NO_SESSION: ReadonlySet<LivePhase> = new Set<LivePhase>(["checking", "server-unavailable", "signed-out"]);
export function answerSpent(spent: boolean, sub: ConnectionSubmission | null, phase: LivePhase): boolean {
  if (!sub?.answer) return false;
  if (spent) return true;
  if (phase === "checking") return false;
  return sub.answer.verification.status === "verified" || !NO_SESSION.has(phase);
}

// ---------- what a gate remembers between paints (DOM-free) ----------
/** One memory for both gates (the stage's 04 cell, gate.ts, and this sheet), so a truth fix reaches both at once (DP03.3
 *  repair r2: the U2 fixes truth-4 / ux-1 and code-1 had reached the sheet only). It holds the first-read state and
 *  whether the last submit's answer is spent; the view comes from gateView and nothing else. */
export interface GateMemory {
  /** Every snapshot of the live source, the gate open or not: firstReadAfter moves the first read, answerSpent spends
   *  the answer (a verified answer is spent at the first stored phase, so it must see that phase when it comes). */
  observe(): void;
  /** The view to paint now: the unspent answer and the first read; a collect of the section in flight where this view
   *  offers [첫 읽기 시작] is that first read (truth-4 / ux-1), so the view is computed again with it. The preview's
   *  view without a live source. */
  view(): GateView;
  /** The student's click on [첫 읽기 시작], and only that: handle.collect() once; nothing while the first read is asked
   *  or the section is busy (collect() returns false and sends nothing). True when the request went out. */
  firstRead(): boolean;
  /** The gate opens (code-2): an answer already there was given to an earlier opening, so it is spent and the gate paints
   *  the current connection (signed-out: the form, again). A submit still in flight is not answered yet and stays this
   *  opening's. */
  opened(): void;
}
export function createGateMemory(live: LiveSource | null): GateMemory {
  let first: FirstRead = "idle", spent = false;
  const submission = () => live?.connection?.submission() ?? null;
  return {
    observe() {
      if (!live) return;
      const snap = live.snapshot(), phase = livePhase(snap);
      spent = answerSpent(spent, submission(), phase);
      if (first !== "idle") first = firstReadAfter(first, phase, stillNotStarted(snap.connection));
    },
    view() {
      if (!live) return previewGateView(LIVE_CAPABILITIES);
      const snap = live.snapshot(), phase = livePhase(snap), sub = submission();
      spent = answerSpent(spent, sub, phase);
      const at = () => gateView(phase, snap.connection, snap.overview, LIVE_CAPABILITIES, { submission: spent ? null : sub, ...firstReadContext(first) });
      const v = at();
      const seen = firstReadSeen(first, live.connection?.collecting() ?? false, v.primary?.action === "first-read");
      if (seen === first) return v;
      first = seen;
      return at();
    },
    firstRead() {
      const handle = live?.connection;
      if (!handle || (first !== "idle" && first !== "missed") || !handle.collect()) return false;
      first = "sent";
      return true;
    },
    opened() { spent = !!submission()?.answer; },
  };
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
  let opened = false, scheduled = false, shown: GateView | null = null;
  const memory = createGateMemory(live);
  let restore: (() => void) | null = null, opener: HTMLElement | null = null, inerted: HTMLElement[] = [], unbind: (() => void)[] = [];
  let onClosed: (() => void) | null = null;
  let root: HTMLElement | null = null, panel: HTMLElement | null = null;
  // The sheet's parts, made by build() on every open (the sheet is emptied on close).
  const part = {} as Record<"chip" | "word" | "title" | "lines" | "why" | "whyBody" | "steps" | "slot" | "acts", HTMLElement>;

  // Every snapshot moves the first-read state and spends the submit's answer, open or not, so no answer is missed while
  // the sheet is closed.
  live?.subscribe(() => { memory.observe(); schedule(); });
  // ux-2: the sheet is modal, so while it is open every key is its own, wherever focus is (a click on its text, or a
  // [취소] that hides the focused button, drops focus to <body>), and no option shortcut ever sees it. Options bind theirs
  // on window or document, some in the capture phase, when they mount; core's boot makes this sheet before any option
  // mounts, and listeners on one target and phase run in the order they were added, so this one runs first.
  win?.addEventListener("keydown", e => { if (opened) trap(e); }, true);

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
    // The gate's first line describes it (repair R18; paint() gives that line the id).
    p.setAttribute("aria-describedby", "lms-gate-desc");
    // A click on the sheet's own text keeps focus in the dialog instead of dropping it to <body> (never in the Tab order).
    p.tabIndex = -1;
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
    // The section's own buttons change what runs (its 수집 시작 sets collecting() before any live change): repaint after
    // the click, once the section's own handler has run.
    part.slot.addEventListener("click", e => { if ((e.target as Element | null)?.closest?.("button")) schedule(); });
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

  function paint(): void {
    if (!opened || !panel) return;
    const v = memory.view(), prev = shown;
    shown = v;
    panel.dataset.pose = v.pose;
    part.chip.textContent = v.chip;
    part.word.textContent = v.word;
    part.title.textContent = v.title;
    part.lines.replaceChildren(...v.lines.filter(l => !l.aux).map(l => make("p", l.trust ? "lms-gate__trust" : "", l.text)));
    part.lines.firstElementChild?.setAttribute("id", "lms-gate-desc");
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
    if (c === "first-read") { memory.firstRead(); schedule(); }
    else if (c === "open-form") handle?.openForm();
    else if (c === "close") close();
    else { close(); d.go("today"); }
  }

  function trap(e: KeyboardEvent): void {
    // A modal <dialog> opened from the sheet keeps its own keys.
    const t = e.target;
    if (t instanceof Element && !root?.contains(t) && t.closest("dialog[open]")) return;
    // No page listener after this one sees the key (no option shortcut, wherever focus is); the browser's own handling
    // of it (typing, Enter in the form, Space on a button) is untouched.
    e.stopImmediatePropagation();
    if (e.key === "Escape") { e.preventDefault(); close(); return; }
    if (e.key !== "Tab" || !panel) return;
    const f = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(el => el.getClientRects().length && !el.closest("[hidden]"));
    if (!f.length) { e.preventDefault(); return; }
    const at = doc.activeElement, firstEl = f[0]!, lastEl = f[f.length - 1]!;
    // The panel itself and its title can hold focus (a click on the sheet's text) without being in the Tab order, so
    // anything that is not one of the focusables, apart from the title, counts as outside: Shift+Tab from the panel
    // would otherwise leave the page.
    const outside = !(at instanceof HTMLElement) || !f.includes(at);
    if (e.shiftKey && (at === firstEl || (outside && at !== part.title))) { e.preventDefault(); lastEl.focus(); }
    else if (!e.shiftKey && (at === lastEl || (outside && at !== part.title))) { e.preventDefault(); firstEl.focus(); }
  }
  function bind(): void {
    const on = <T extends EventTarget>(t: T | null | undefined, type: string, fn: (e: Event) => void) => {
      if (!t) return; t.addEventListener(type, fn); unbind.push(() => t.removeEventListener(type, fn));
    };
    // Keys: the window capture listener made with the sheet (above), not the panel's, so they reach trap() from <body> too.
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
      // The keyboard opening (the visual viewport shrinking) keeps the focused field in view (repair R9).
      const f = doc.activeElement;
      if (narrow?.matches && f instanceof HTMLElement && panel.contains(f) && f.matches("input, textarea, select")) f.scrollIntoView({ block: "center" });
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
    // code-2: an answer given before this opening is not replayed as if it were current (the form comes back).
    memory.opened();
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
    // Every way out (나중에 연결, Esc, 닫기, the scrim, a route change) does what the form's 취소 does before the section
    // goes back: a password typed here never waits in the page for the next opening (security-1).
    live?.connection?.closeForm();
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
