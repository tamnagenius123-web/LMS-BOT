// DP03.3 U2: the connection gate on its own (ctx.ui.openConnect) — a sheet over the option, outside any first-run
// stage (docs/design/ui/v3/ONBOARDING.md §9 '게이트 단독 모드').
// - The section: the real #live-connection (its form holds the app's only password field) is borrowed by a DOM move
//   (createSectionSlot, through context.ts connectSlot) and given back on close. Nothing here reads, keeps or redraws
//   what the student types; the handle (ConnectionHandle) is the only way in. Closing does what the form's 취소 does
//   (handle.closeForm), so no typed password stays behind. While a gate holds it, its id field is also described by that
//   gate's trust line (describeIdField, repair r6).
// - The words: gateView(livePhase(snapshot), …) and nothing else (flow.ts). The preview: previewGateView with the
//   preview's own not-connected notice in the slot, never '연결됨'.
// - The first read: [첫 읽기 시작] calls handle.collect() on the student's click; nothing here ever calls it by itself.
//   The section's own 수집 시작 sends the same request, so a collect it sent (handle.collectsSent, handle.collecting)
//   counts as the first read wherever the first read was the way on. What the gate remembers is the page's one
//   GateMemory (createGateMemory below; context.ts hands the same one to the stage's gate).
// - Layout (onboarding.css): wide, a panel dropping under the top bar (≤720px) over a scrim; ≤640px, a bottom sheet that
//   rides above the on-screen keyboard (visualViewport) and scrolls a focused field into view. role=dialog, aria-modal,
//   focus kept inside, Esc / 닫기 return focus to the opener. While it is open its keys are its own wherever focus is (a
//   window capture listener added before any option mounts), so no option shortcut fires behind it. No mascot: the
//   option's own pill already shows the one on screen; the status is a text chip.
import { LIVE_CAPABILITIES, livePhase } from "../live-model.js";
import { animate, EASE } from "../motion.js";
import { afterOverlayPops, overlayClosed, overlayOpened } from "../back.js";
import type { GateAction, GateView } from "./flow.js";
import { gateView, previewGateView } from "./flow.js";
import type { ConnectionSubmission, LiveConnection, LivePhase, LiveSource, ViewId } from "../types.js";
import { composing } from "../ime.js";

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

/** While a gate holds the section, the id field (the one the gate's form focuses first) is also described by the gate's
 *  trust line (who runs the site, where the password goes: trustBlock), so a screen reader says it when focus lands
 *  there (repair r6, the UX re-audit). Additive: the field's own aria-describedby stays as it was; the returned function
 *  takes back only `id`, when the gate gives the section back. */
export function describeIdField(section: HTMLElement, id: string): () => void {
  const field = section.querySelector<HTMLElement>("input[name='loginId']");
  if (!field) return () => {};
  const ids = () => (field.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
  if (!ids().includes(id)) field.setAttribute("aria-describedby", [...ids(), id].join(" "));
  return () => {
    const rest = ids().filter(x => x !== id);
    if (rest.length) field.setAttribute("aria-describedby", rest.join(" ")); else field.removeAttribute("aria-describedby");
  };
}
/** The trust line's id in each gate (the stage's 04 cell, this sheet): what describeIdField points the id field at. */
export const TRUST_LINE_ID = { stage: "lms-onb-gate-trust", sheet: "lms-gate-trust" } as const;
/** How many of the trust block's lines (flow.ts TRUST, a line each) describe the id field: who runs the site and where
 *  the password goes — what the student weighs as they type it (repair r7 U4: all three, ~190 characters, were read on
 *  every focus). The third (a stored password never shows again; 연결 해제 deletes it) stays in the block, in reading
 *  order before the form. */
const DESCRIBED_LINES = 2;
/** The gate's trust block, drawn as one block as before; `id` (TRUST_LINE_ID) is on its first DESCRIBED_LINES lines. */
export function trustBlock(doc: Document, text: string, id: string): HTMLElement {
  const block = doc.createElement("p"), said = doc.createElement("span"), lines = text.split("\n");
  block.className = "lms-gate__trust";
  said.id = id;
  said.textContent = lines.slice(0, DESCRIBED_LINES).join("\n");
  block.append(said);
  if (lines.length > DESCRIBED_LINES) block.append("\n" + lines.slice(DESCRIBED_LINES).join("\n"));
  return block;
}

const DOT: Record<GateView["steps"][number]["state"], string> = { done: "✓", fail: "!", todo: "", run: "", later: "", unknown: "?" };
/** The gate's words as both gates draw them (DP04.28, #858: the stage's cell and this sheet each drew them): its lines
 *  (the trust block's first lines describe the id field under `trustId`), the server's own words (verbatim, may be
 *  English) as secondary detail behind 자세히, never the status, and ① → ② → ③. Returns each step's dot, in order. */
export function paintGateWords(doc: Document, part: { lines: HTMLElement; why: HTMLElement; whyBody: HTMLElement; steps: HTMLElement },
  v: GateView, trustId: string): HTMLElement[] {
  const make = (tag: string, css: string, text = ""): HTMLElement => { const e = doc.createElement(tag); e.className = css; if (text) e.textContent = text; return e; };
  part.lines.replaceChildren(...v.lines.filter(l => !l.aux).map(l => l.trust ? trustBlock(doc, l.text, trustId) : make("p", "", l.text)));
  const aux = v.lines.filter(l => l.aux);
  part.why.hidden = !aux.length;
  part.whyBody.replaceChildren(...aux.map(l => make("p", "", l.text)));
  const dots: HTMLElement[] = [];
  part.steps.replaceChildren(...v.steps.map((s, i) => {
    const li = make("li", "lms-gate__step");
    li.dataset.state = s.state;
    const dot = make("span", "lms-gate__dot", DOT[s.state] || String(i + 1));
    dot.setAttribute("aria-hidden", "true");
    li.append(dot, make("span", "lms-gate__label", s.label));
    if (s.note) li.append(make("span", "lms-gate__note", s.note));
    dots.push(dot);
    return li;
  }));
  return dots;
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
/** This page's first read as the gate tells it: sent → the section re-reads after the answer (checking) → idle again at
 *  the next answered phase, so a refused or unanswered request never leaves the gate saying it is still asking. DP03.3
 *  repair R14: answered at a verified phase whose collection is still not_started (`notStarted`), the request did not go
 *  through (a 503, a timeout): 'missed' — the gate says so and offers the click again until it is pressed, and only while
 *  the server still says not_started. */
export type FirstRead = "idle" | "sent" | "answering" | "missed";
export function firstReadAfter(state: FirstRead, phase: LivePhase, notStarted = false): FirstRead {
  if (state === "sent" && phase === "checking") return "answering";
  if (state === "answering" && phase !== "checking") return phase === "verified" && notStarted ? "missed" : "idle";
  if (state === "missed" && phase === "verified" && !notStarted) return "idle";
  return state;
}
/** The snapshot's connection is verified and its collection still not_started (for firstReadAfter). */
function stillNotStarted(connection: LiveConnection): boolean {
  return typeof connection === "object" && connection !== null && connection.verification.status === "verified" && connection.collection.status === "not_started";
}
/** Whether the last submit's answer is spent: the server's own state has answered after it, so the gate passes no
 *  submission to gateView. An answer stands in for the phase only until the server's own state answers after
 *  it: a verified answer (the session exists) at the first phase that is not checking, so a later re-read (after a
 *  collect, a resume) that is still checking or fails is never dressed as '학교 로그인을 확인했어요'; any answer once a
 *  stored phase answers (a session exists and its record speaks). Without a session the phase returns to signed-out,
 *  through a transient server-unavailable, so a refused or unverified answer stays the only record of the attempt. A new
 *  attempt starts over. */
const NO_SESSION: ReadonlySet<LivePhase> = new Set<LivePhase>(["checking", "server-unavailable", "signed-out"]);
export function answerSpent(spent: boolean, sub: ConnectionSubmission | null, phase: LivePhase): boolean {
  if (!sub?.answer) return false;
  if (spent) return true;
  if (phase === "checking") return false;
  return sub.answer.verification.status === "verified" || !NO_SESSION.has(phase);
}
/** The phases where no verified session speaks for the account any more (signed out or disconnected, refused, waiting
 *  for the student at the school, unverified, expired): a first read asked for before belongs to that connection only. */
const ENDS_CONNECTION: ReadonlySet<LivePhase> = new Set<LivePhase>(["signed-out", "rejected", "needs-user", "unverified", "reauth"]);

// ---------- what the gates remember between paints (DOM-free) ----------
/** One memory for the page (context.ts makes it with the live source and hands it to both gates: the stage's 04 cell,
 *  gate.ts, and this sheet), so what one gate saw is what the other says (DP03.3 repair r2 made one memory per gate;
 *  r4: a first read the stage sent and lost is known to the sheet opened right after). It follows every snapshot of the
 *  live source itself, a gate open or not. It holds:
 *  - the first read (FirstRead), tied to one connection: a new submit, 연결 해제 (submission() back to null) or a phase
 *    with no verified session ends it, so a fresh account never hears about a request made for another (gate-1);
 *  - any collect the section sent (ConnectionHandle.collectsSent), whichever button, gate open or not: one sent where
 *    the first read was the way on (verified + not_started, or this page's verified answer while the phase catches up)
 *    is that first read, even if no gate saw it in flight (gate-2);
 *  - whether the last submit's answer is spent: by the server's own later state (answerSpent), or by a gate opening
 *    after it (opened(), code-2).
 *  The view comes from gateView and nothing else, and painting changes nothing here. */
export interface GateMemory {
  /** The view to paint now: the unspent answer, the first read, and a collect of the section in flight (where the first
   *  read was the way on it is that first read; elsewhere gateView says a re-read is being asked for). The preview's view
   *  without a live source. */
  view(): GateView;
  /** The student's click on [첫 읽기 시작], and only that: handle.collect() once; nothing while the first read is asked
   *  or the section is busy (collect() returns false and sends nothing). True when the request went out. */
  firstRead(): boolean;
  /** A gate opens (code-2): an answer already there was given to an earlier opening, so it is spent and the gate paints
   *  the current connection (signed-out: the form, again). A submit still in flight is not answered yet and stays this
   *  opening's. The first read is the connection's, not the opening's: it stays. */
  opened(): void;
}
export function createGateMemory(live: LiveSource | null): GateMemory {
  let first: FirstRead = "idle", settled = false, stale = false, attempt = false, offered = false;
  let sent = live?.connection?.collectsSent() ?? 0;
  const submission = () => live?.connection?.submission() ?? null;
  function observe(): void {
    if (!live) return;
    const snap = live.snapshot(), phase = livePhase(snap), sub = submission();
    // The connection changed: a new attempt goes out, 연결 해제 clears the answer, or no verified session speaks.
    if (sub?.pending || (attempt && !sub) || ENDS_CONNECTION.has(phase)) { first = "idle"; offered = false; }
    attempt = !!sub;
    // A collect sent since the last change (either button; it is counted as it goes out, so one answered before any gate
    // repainted still counts), judged where it was sent: the state before this change.
    const n = live.connection?.collectsSent() ?? sent;
    if (n !== sent) { sent = n; if (offered && (first === "idle" || first === "missed")) first = "sent"; }
    if (first !== "idle") first = firstReadAfter(first, phase, stillNotStarted(snap.connection));
    settled = answerSpent(settled, sub, phase);
    if (!sub?.answer) stale = false;
    // Where a collect sent now is the first read. A verified answer not yet settled is the bridge (the phase is still
    // checking); a checking without one says nothing new, so the last answer still stands.
    const bridge = !settled && sub?.answer?.verification.status === "verified";
    offered = phase === "verified" ? stillNotStarted(snap.connection) : bridge || (phase === "checking" && offered);
  }
  observe();
  live?.subscribe(observe);
  return {
    view() {
      if (!live) return previewGateView(LIVE_CAPABILITIES);
      const snap = live.snapshot(), sub = submission();
      // The section's own button sets collecting() before any live change: shown as it runs, recorded at the next change.
      const collecting = live.connection?.collecting() ?? false;
      return gateView(livePhase(snap), snap.connection, snap.overview, LIVE_CAPABILITIES, {
        submission: settled || (stale && !!sub?.answer) ? null : sub,
        requested: first === "sent" || first === "answering" || (collecting && offered), missed: first === "missed", collecting,
      });
    },
    firstRead() {
      const handle = live?.connection;
      if (!handle || first === "sent" || first === "answering" || !handle.collect()) return false;
      first = "sent"; sent = handle.collectsSent();
      return true;
    },
    opened() { stale = !!submission()?.answer; },
  };
}

// ---------- the sheet ----------
export interface GateSheetDeps {
  doc: Document;
  /** Live: the source (snapshot, connection handle). Null in the preview. */
  live: LiveSource | null;
  /** The page's one gate memory (context.ts, shared with the stage's gate): the view comes from it. */
  memory: GateMemory;
  /** context.ts connectSlot: borrows the live section into the slot; the returned function gives it back. */
  slot(el: HTMLElement): () => void;
  /** The preview's not-connected notice for the slot (context.ts previewNotice). */
  previewNotice(): HTMLElement;
  go(view: ViewId): void;
  announce(message: string): void;
}
export interface GateSheet {
  open(returnFocus?: HTMLElement | null): void;
  /** `then` (a navigation) runs once the sheet's history entry has been popped. */
  close(then?: () => void): void;
  readonly opened: boolean;
}

const NARROW = "(max-width: 640px)";
/** gate-5: a repaint that makes the panel shorter (the request going out drops the consent lines and the button) leaves
 *  the scrim where the pointer was; a second click that quick (a double-click, two fast clicks) is not a request to close. */
const SCRIM_QUIET_MS = 600;
const FOCUSABLE = "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, a[href], [tabindex]:not([tabindex='-1'])";

/** DP04.39: the one line the gate says when it is opened from a dialog that holds the student's work. */
export const KEPT_WORK_NOTICE = "로그인하면 새 세션이 시작되고 지금 열린 창과 그 안의 내용이 닫혀요. 필요한 내용은 먼저 복사해 두세요.";
/** Typed text in a field, or a draft the surface marked as the student's work ([data-lms-kept]). */
function holdsWork(dialog: HTMLElement): boolean {
  if (dialog.querySelector("[data-lms-kept]")) return true;
  return [...dialog.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("textarea, input:not([type]), input[type=text], input[type=search]")]
    .some(field => field.value.trim() !== "");
}

export function createGateSheet(d: GateSheetDeps): GateSheet {
  const { doc, live, memory } = d;
  const win = doc.defaultView;
  let opened = false, scheduled = false, shown: GateView | null = null, quietUntil = 0;
  let restore: (() => void) | null = null, undescribe: (() => void) | null = null, opener: HTMLElement | null = null, inerted: HTMLElement[] = [], unbind: (() => void)[] = [];
  let root: HTMLElement | null = null, panel: HTMLElement | null = null;
  // DP04.39: where the sheet's host lives while it is mounted inside a modal <dialog> (put back on close).
  let home: { parent: Node; next: Node | null } | null = null;
  // DP04.17: the sheet's history entry while an option takes part (core/back.ts); Back closes the sheet
  let entry = 0, byBack = false;
  // The sheet's parts, made by build() on every open (the sheet is emptied on close).
  const part = {} as Record<"chip" | "word" | "title" | "lines" | "why" | "whyBody" | "steps" | "slot" | "acts", HTMLElement>;

  // The memory follows every snapshot itself (open or not); an open sheet repaints after it.
  live?.subscribe(schedule);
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
    scrim.addEventListener("click", () => { if (performance.now() >= quietUntil) close(); });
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
    const v = memory.view(), prev = shown, height = prev ? panel.offsetHeight : 0;
    shown = v;
    panel.dataset.pose = v.pose;
    part.chip.textContent = v.chip;
    part.word.textContent = v.word;
    part.title.textContent = v.title;
    // the trust block's first lines describe the id field while the sheet holds it
    paintGateWords(doc, part, v, TRUST_LINE_ID.sheet);
    part.lines.querySelector(":scope > :not(.lms-gate__trust)")?.setAttribute("id", "lms-gate-desc");
    const had = part.acts.contains(doc.activeElement) ? (doc.activeElement as HTMLElement).dataset.command ?? null : null;
    part.acts.replaceChildren(...sheetButtons(v).map(b => {
      const el = make("button", b.primary ? "lms-gate__btn lms-gate__btn--primary" : "lms-gate__btn", b.label);
      el.type = "button"; el.dataset.command = b.command;
      return el;
    }));
    if (had) (part.acts.querySelector<HTMLElement>(`[data-command="${had}"]`) ?? part.title).focus({ preventScroll: true });
    if (panel.offsetHeight < height) quietUntil = performance.now() + SCRIM_QUIET_MS;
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
    else close(() => d.go("today"));
  }

  function trap(e: KeyboardEvent): void {
    // A modal <dialog> opened from the sheet keeps its own keys.
    const t = e.target;
    if (t instanceof Element && !root?.contains(t) && t.closest("dialog[open]")) return;
    // No page listener after this one sees the key (no option shortcut, wherever focus is); the browser's own handling
    // of it (typing, Enter in the form, Space on a button) is untouched.
    e.stopImmediatePropagation();
    // U105: this trap runs before option C's composition guard, so it applies the same rule itself. A key pressed while a
    // syllable is composing belongs to the IME: Esc does not close the sheet, and Tab does not move focus (a focus move
    // mid-syllable commits it early and lands it twice), so Tab's default is cancelled too.
    if (composing(e)) { if (e.key === "Tab") e.preventDefault(); return; }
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

  function open(returnFocus?: HTMLElement | null): void {
    if (opened) { part.title.focus({ preventScroll: true }); return; }
    const el = host();
    // The first-run stage (data-mode=stage) has its own gate; this sheet never replaces it.
    if (!el.hidden && el.dataset.mode === "stage") return;
    const handle = live?.connection ?? null;
    if (live && !handle) { console.error("openConnect: the connection section is not mounted"); d.go("settings"); return; }
    const active = doc.activeElement;
    opener = returnFocus ?? (active instanceof HTMLElement && active !== doc.body ? active : null);
    // DP04.39: opened from inside a modal <dialog> (다시 로그인 in 원문 보기 or 강의 노트), the sheet mounts inside that
    // dialog for as long as it is open: everything outside the topmost modal dialog is inert and under it, so the sheet
    // there would be neither visible nor reachable. The dialog itself stays open, with the student's kept input.
    const modal = opener?.closest<HTMLDialogElement>("dialog[open]") ?? null;
    if (modal && el.parentNode) {
      home = { parent: el.parentNode, next: el.nextSibling }; modal.append(el);
      // The dialog can close under the open sheet (a successful sign-in is an account change, which closes it): the sheet
      // then goes back to its own place, still open, visible and reachable.
      modal.addEventListener("close", () => { if (root === el && home) { home.parent.insertBefore(el, home.next); home = null; part.title.focus({ preventScroll: true }); } }, { once: true });
    }
    root = el; panel = build(el); opened = true; shown = null; quietUntil = 0;
    // DP04.39: a sign-in starts a new session, which is an account change (DP04.19 isolation): the dialog and what the
    // student has in it close. Said before they submit, only when the dialog holds their work, so they can copy it first.
    if (modal && holdsWork(modal)) {
      const notice = make("p", "lms-gate__notice", KEPT_WORK_NOTICE); notice.setAttribute("role", "note");
      part.title.after(notice);
    }
    // code-2: an answer given before this opening is not replayed as if it were current (the form comes back).
    memory.opened();
    if (handle) { restore = d.slot(part.slot); undescribe = describeIdField(handle.section, TRUST_LINE_ID.sheet); }
    else part.slot.append(d.previewNotice());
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
    afterOverlayPops(() => { if (opened && !entry) entry = overlayOpened(() => { byBack = true; close(); }); });
  }
  function close(then?: () => void): void {
    if (!opened) { then?.(); return; }
    opened = false; shown = null;
    // Every way out (나중에 연결, Esc, 닫기, the scrim, a route change) does what the form's 취소 does before the section
    // goes back: a password typed here never waits in the page for the next opening (security-1).
    live?.connection?.closeForm();
    undescribe?.(); undescribe = null;
    restore?.(); restore = null;
    for (const off of unbind.splice(0)) off();
    for (const x of inerted.splice(0)) x.inert = false;
    if (root) { root.hidden = true; root.replaceChildren(); delete root.dataset.mode; delete root.dataset.step; }
    if (root && home) { home.parent.insertBefore(root, home.next); }
    home = null;
    root = null; panel = null;
    const back = opener; opener = null;
    back?.focus({ preventScroll: true });
    // The opener can be gone (an option repainted it) or hidden (a closed panel): the needs band's button stands in.
    if (!back || doc.activeElement !== back) doc.querySelector<HTMLElement>('#app [data-lms-region="needs"] button:not([disabled])')?.focus({ preventScroll: true });
    const was = entry; entry = 0;
    if (byBack) { byBack = false; then?.(); }
    else if (was) overlayClosed(was, then); else then?.();
  }

  return { open, close, get opened() { return opened; } };
}
