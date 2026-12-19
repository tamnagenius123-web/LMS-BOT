// Option C 「크롬」 — UI kit ported from trial C js/core.js (h/anim/receive/reel/flip/toast/icons).
// Motion goes through core/motion.ts so the shared tokens apply: ease-out (0.23,1,0.32,1), exits ease-out at
// ~70%, springs bounce ≤ .15, and reduced motion keeps only short fades. Model strings are escaped (esc) because
// materials are pasted by the student.
import { animate, DUR, EASE, flip as coreFlip, isReduced, SPRING } from "../../core/motion.js";
import type { CourseView, Source, StageMark } from "../../core/types.js";
import { overlayDepth } from "../../core/back.js";

// ---------- DOM ----------
// Resolved lazily (document.body until mount), so the pure state helpers stay importable where there is no DOM (tests).
let ROOT: HTMLElement | null = null;
export const setRoot = (el: HTMLElement) => { ROOT = el; };
/** The option root (core's #app); fixed-position ghosts and overlays go here. */
export const root = (): HTMLElement => ROOT ?? document.body;
export function $<T extends Element = HTMLElement>(sel: string, el: ParentNode = root()): T | null { return el.querySelector<T>(sel); }
export function $$<T extends Element = HTMLElement>(sel: string, el: ParentNode = root()): T[] { return [...el.querySelectorAll<T>(sel)]; }
/** For nodes this option rendered itself; a miss is a bug in option c. */
export function must<T extends Element = HTMLElement>(sel: string, el: ParentNode = root()): T {
  const found = el.querySelector<T>(sel);
  if (!found) throw new Error("option c: missing " + sel);
  return found;
}
export function closest<T extends Element = HTMLElement>(e: Event, sel: string): T | null {
  const t = e.target;
  return t instanceof Element ? t.closest<T>(sel) : null;
}
/** Keyboard-reachable controls inside `el`, in tab order (for the focus traps of modal sheets). */
export function focusable(el: ParentNode): HTMLElement[] {
  return [...el.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])')]
    .filter(x => !x.closest("[inert], [hidden]") && x.getClientRects().length > 0);
}
/** Re-renders `el` and puts focus back on the control that had it, so a model change never drops keyboard focus to
 *  <body>. The control is found again by its id, else by all of its data-* / aria-label / href / role attributes,
 *  else by its position among same-tag controls with the same text (DP04.12: matching only the first data-* attribute
 *  lost controls without one and moved focus to a sibling that shared it). */
export function keepFocus(el: HTMLElement, render: () => void): void {
  const a = document.activeElement;
  if (!(a instanceof HTMLElement) || a === document.body || !el.contains(a)) { render(); return; }
  const attrs = [...a.attributes].filter(x => x.name.startsWith("data-") || ["aria-label", "href", "role"].includes(x.name)).map(x => [x.name, x.value] as const);
  const text = (a.textContent ?? "").trim(), tag = a.tagName, id = a.id;
  const sameText = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>(tag)].filter(x => (x.textContent ?? "").trim() === text);
  const nth = sameText(el).indexOf(a);
  render();
  const now = document.activeElement;
  if (a.isConnected || (now instanceof HTMLElement && now !== document.body && el.contains(now))) return;
  const byId = id ? document.getElementById(id) : null;
  const byAttrs = attrs.length ? [...el.querySelectorAll<HTMLElement>(tag)].filter(x => attrs.every(([k, v]) => x.getAttribute(k) === v)) : [];
  const same = sameText(el);
  const target = byId && el.contains(byId) ? byId : byAttrs.length === 1 ? byAttrs[0] : same[nth] ?? byAttrs[0] ?? same[0];
  if (target) { target.focus({ preventScroll: true }); return; }
  // the control is gone: the view's own heading takes focus, so the reader stays in the view instead of on <body>
  const heading = el.querySelector<HTMLElement>("h1, h2, h3, [role=heading]");
  if (heading) { if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
}
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c));
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export function h(tag: string, attrs: Record<string, string | boolean | null | undefined> = {}, ...kids: (Node | string | null | undefined)[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = String(v);
    else if (k === "html") el.innerHTML = String(v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const k of kids) if (k != null) el.append(k);
  return el;
}
/** Parses one HTML string into its first element. */
export function frag(html: string): HTMLElement {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  const el = t.content.firstElementChild;
  if (!(el instanceof HTMLElement)) throw new Error("option c: empty fragment");
  return el;
}

// ---------- motion (trial roles on core tokens) ----------
export const reduced = isReduced;
export const E = {
  out: EASE.out, in: EASE.out, io: "cubic-bezier(0.2, 0, 0, 1)", sheet: EASE.sheet, reveal: "cubic-bezier(0.76, 0, 0.24, 1)",
  settle: SPRING.settle.easing, snap: SPRING.snap.easing, success: SPRING.snap.easing, linear: "linear",
} as const;
export const M = { press: DUR.press, quick: DUR.quick, pop: DUR.popover, card: DUR.card, panel: DUR.panel, reveal: DUR.reveal, hold: DUR.hold, settle: SPRING.settle.duration, snap: SPRING.snap.duration } as const;
export interface AnimOpts { dur?: number; ease?: string; delay?: number; fill?: FillMode }
/** WAAPI through core (reduced: opacity only, ≤150ms). Fill defaults to none like the trial, so later inline transforms win. */
export function anim(el: Element | null | undefined, kf: Keyframe[], o: AnimOpts = {}): Animation | null {
  return animate(el, kf, { duration: o.dur ?? M.card, easing: o.ease ?? E.out, delay: o.delay ?? 0, fill: o.fill ?? "none" });
}
/** Exit: ease-out at 70% of the entrance (owner decision). */
export function exitAnim(el: Element | null | undefined, kf: Keyframe[], enterMs: number = M.card, fill: FillMode = "forwards"): Animation | null {
  return anim(el, kf, { dur: Math.round(enterMs * 0.7), ease: E.out, fill });
}
export const done = (a: Animation | null | undefined): Promise<void> => a ? a.finished.then(() => undefined, () => undefined) : Promise.resolve();
/** Runs fn inside a View Transition when the browser has one and motion is allowed. A transition that a newer one
 *  interrupts rejects `ready` (AbortError); that is expected, so it is swallowed here instead of surfacing as an error. */
export function viewTransition(fn: () => void): { ready: Promise<void> } | null {
  const d = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> } };
  if (!d.startViewTransition || reduced()) { fn(); return null; }
  const t = d.startViewTransition.call(document, fn);
  t.ready.catch(() => undefined); t.finished.catch(() => undefined);
  return t;
}
export const wait = (ms: number) => new Promise<void>(r => setTimeout(r, reduced() ? Math.min(ms, 60) : ms));
export const flip = (els: HTMLElement[], mutate: () => void, o: { dur?: number; ease?: string; stagger?: number } = {}) =>
  coreFlip(els, mutate, { duration: o.dur ?? M.card, easing: o.ease ?? E.io, step: o.stagger ?? 0 });

/** Splits text into glyph spans for the YEAR "receive". Glyphs are grouped into unbreakable word spans and the
 *  spaces stay plain text, so a long line wraps between words ("오늘은 모름" never breaks inside a word); a lone
 *  "·" is glued to the word before it so a line never starts with it. */
function split(el: HTMLElement): HTMLElement[] {
  const text = el.textContent ?? "";
  el.textContent = ""; el.setAttribute("aria-label", text);
  const out: HTMLElement[] = [];
  for (const part of text.replace(/ ·(?= |$)/g, "\u00a0·").split(/( +)/)) {
    if (!part) continue;
    if (part.trim() === "") { el.append(part); continue; }
    const w = h("span", { class: "w", "aria-hidden": "true" });
    for (const ch of part) { const g = h("span", { class: "g" }, ch); w.append(g); out.push(g); }
    el.append(w);
  }
  return out;
}
/** The display face is "received": YEAR 2050 (hairline) → 2030 (fragments) → 1979 (solid). Real state changes only. */
export function receive(el: HTMLElement | null, o: { delay?: number; stagger?: number } = {}): void {
  if (!el) return;
  const gs = el.querySelector(".g") ? $$(".g", el) : split(el);
  gs.forEach((g, i) => anim(g, [
    { fontVariationSettings: '"YEAR" 2050', opacity: 0.15 },
    { fontVariationSettings: '"YEAR" 2030', opacity: 0.6, offset: 0.35 },
    { fontVariationSettings: '"YEAR" 1979', opacity: 1 }],
  { dur: 640, delay: (o.delay ?? 0) + Math.min(i * (o.stagger ?? 28), 460), ease: E.out, fill: "both" }));
}
/** Odometer: per-digit reel, unchanged digits stay; tabular so the width never changes. */
export function reel(el: HTMLElement | null, to: string, o: { dur?: number; step?: number; delay?: number } = {}): void {
  if (!el) return;
  const from = el.dataset.v ?? el.textContent ?? "";
  el.dataset.v = to;
  if (from === to) { el.textContent = to; return; }
  if (reduced()) { el.textContent = to; anim(el, [{ opacity: 0.3 }, { opacity: 1 }], { dur: 120 }); return; }
  el.textContent = "";
  el.setAttribute("aria-label", to);
  const n = Math.max(from.length, to.length), F = from.padStart(n), T = to.padStart(n);
  const runs: Animation[] = [];
  for (let i = 0; i < n; i++) {
    const f = F[i] ?? " ", t = T[i] ?? " ";
    if (f === t) { el.append(t); continue; }
    const box = h("span", { class: "reel-box", "aria-hidden": "true" }), nw = h("span", { class: "reel-new" }, t), old = h("span", { class: "reel-old" }, f);
    box.append(nw, old); el.append(box);
    const k = n - 1 - i, opts: KeyframeAnimationOptions = { duration: o.dur ?? 520, delay: (o.delay ?? 0) + k * (o.step ?? 28), easing: E.out, fill: "both" };
    runs.push(old.animate([{ transform: "translateY(0)" }, { transform: "translateY(-120%)" }], opts));
    runs.push(nw.animate([{ transform: "translateY(120%)" }, { transform: "translateY(0)" }], opts));
  }
  // once the reel stops, collapse to plain text (screen readers and copy see only the new value)
  void Promise.all(runs.map(done)).then(() => { if (el.dataset.v === to) { el.textContent = to; el.removeAttribute("aria-label"); } });
}

// ---------- lifecycle: everything global is registered here and torn down on unmount ----------
export class Life {
  private offs: (() => void)[] = [];
  on<K extends keyof WindowEventMap>(t: Window, type: K, fn: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions | boolean): void;
  on<K extends keyof DocumentEventMap>(t: Document, type: K, fn: (e: DocumentEventMap[K]) => void, o?: AddEventListenerOptions | boolean): void;
  on<K extends keyof HTMLElementEventMap>(t: HTMLElement, type: K, fn: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions | boolean): void;
  on(t: EventTarget, type: string, fn: (e: never) => void, o?: AddEventListenerOptions | boolean): void {
    const handler = fn as unknown as EventListener;
    t.addEventListener(type, handler, o);
    this.offs.push(() => t.removeEventListener(type, handler, o));
  }
  timeout(fn: () => void, ms: number): number { const id = window.setTimeout(fn, ms); this.offs.push(() => clearTimeout(id)); return id; }
  interval(fn: () => void, ms: number): number { const id = window.setInterval(fn, ms); this.offs.push(() => clearInterval(id)); return id; }
  add(off: () => void) { this.offs.push(off); }
  dispose() { for (const off of this.offs.splice(0).reverse()) { try { off(); } catch { /* already gone */ } } }
}

// ---------- icons ----------
export const I = {
  ok: '<svg viewBox="0 0 12 12"><path d="M2.5 6.2 5 8.5 9.5 3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  lock: '<svg viewBox="0 0 12 12"><rect x="2.5" y="5.5" width="7" height="5" rx="1" fill="currentColor"/><path d="M4 5.5V4a2 2 0 0 1 4 0v1.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  x: '<svg viewBox="0 0 12 12"><path d="M3 3l6 6M9 3 3 9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  run: '<svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="14 6"/></svg>',
  wait: '<svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="1.6" fill="currentColor"/></svg>',
  play: '<svg viewBox="0 0 12 12"><path d="M3.5 2.5v7l6-3.5z" fill="currentColor"/></svg>',
  arrow: '<svg viewBox="0 0 12 12"><path d="M2 6h7M6.5 3 9.5 6l-3 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  ext: '<svg viewBox="0 0 12 12"><path d="M4.5 2.5h5v5M9.5 2.5 3 9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  down: '<svg viewBox="0 0 12 12"><path d="M3 4.5 6 7.5l3-3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  hatch: '<svg viewBox="0 0 12 12"><path d="M1 11 11 1M-2 8 8-2M4 14 14 4" stroke="currentColor" stroke-width="1.4"/></svg>',
  spark: '<svg viewBox="0 0 12 12"><path d="M6 1v3M6 8v3M1 6h3M8 6h3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  search: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14" stroke-linecap="round"/></svg>',
  file: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 2.5h5.5L12 5v8.5H4z"/><path d="M6 7.5h4M6 10h4"/></svg>',
  plus: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 3v10M3 8h10" stroke-linecap="round"/></svg>',
  thumb: '<svg viewBox="0 0 16 16"><path d="M2 7.5h2.5V14H2zM4.5 7.5 7.1 2.7c.9-.3 1.9.4 1.7 1.4l-.5 2.6h4.1c.9 0 1.6.9 1.4 1.8l-1 4.4c-.2.7-.8 1.1-1.5 1.1H4.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
} as const;

// ---------- course state in the trial's vocabulary (glyph + word, never colour alone) ----------
export type CState = "ok" | "need" | "fail" | "run" | "wait";
export const cState = (c: CourseView): CState => c.tone === "queue" ? "wait" : c.tone;
const GLYPH: Record<CState, string> = { ok: I.ok, need: I.lock, fail: I.x, run: I.run, wait: I.wait };
export const glyph = (s: CState) => GLYPH[s];
export const statusTag = (s: CState, word: string) => `<span class="tag ${s === "wait" ? "" : s}">${GLYPH[s]}${esc(word)}</span>`;
export const PIPE: Record<StageMark, string> = { done: "ok", wait: "need", fail: "fail", run: "run", none: "idle" };
export const ORDER: Record<CState, number> = { need: 0, fail: 1, run: 2, wait: 3, ok: 4 };

/** The 원문 line: label parts in mono, then 본문 확인 opening the shared 원문 보기 dialog at the evidence span. */
/** A 원문 label ("LMS 공지 · 12/01 09:10 · rev 2") as spans: Hangul parts in the UI face, dates, times and ids in
 *  the mono face. Pixel and mono faces stay off Hangul reading text. */
export function srcParts(label: string): string {
  return label.split(" · ").map(p => `<span${/[가-힣]/.test(p) ? "" : ' class="num"'}>${esc(p)}</span>`).join('<span class="sep">·</span>');
}
export function srcLine(s: Source, extra = ""): string {
  return `<div class="src"><b>원문</b>${srcParts(s.label)}<span class="sep">·</span><button type="button" data-src="${esc(s.id)}">본문 확인</button>${extra}</div>`;
}
/** The highlighted line of a source as HTML (the timecode prefix of a transcript line dropped). */
export function quoteHTML(s: Source): string {
  if (!s.highlight) return esc(s.body.split("\n").find(Boolean) ?? "");
  const start = s.body.lastIndexOf("\n", s.highlight.start - 1) + 1, nl = s.body.indexOf("\n", s.highlight.end);
  const end = nl < 0 ? s.body.length : nl;
  return esc(s.body.slice(start, s.highlight.start).replace(/^\[\d+:\d+\]\s*/, "")) + "<mark>" + esc(s.body.slice(s.highlight.start, s.highlight.end)) + "</mark>" + esc(s.body.slice(s.highlight.end, end));
}

// ---------- toasts (rise 350ms sheet ease; exit ease-out at 70%) ----------
export interface ToastOpts { undo?: () => void; ms?: number; mono?: string | null }
export function createToaster(host: HTMLElement, life: Life) {
  let lastUndo: (() => void) | null = null;
  function toast(msg: string, o: ToastOpts = {}): () => void {
    const t = h("div", { class: "toast", role: "status" },
      h("span", { class: "ok-dot", html: I.ok }), h("span", {}, msg), o.mono ? h("span", { class: "t-mono" }, o.mono) : null);
    let gone = false;
    const close = () => {
      if (gone) return; gone = true;
      if (lastUndo === undoRun) lastUndo = null;
      void done(exitAnim(t, [{ opacity: 1 }, { opacity: 0, transform: "translateY(8px)" }], 350)).then(() => t.remove());
    };
    const undoRun = () => { o.undo?.(); close(); };
    if (o.undo) {
      const b = h("button", { class: "undo", type: "button" }, "되돌리기", h("kbd", {}, "⌘Z"));
      b.addEventListener("click", undoRun);
      t.append(b); lastUndo = undoRun;
    }
    host.append(t);
    while (host.children.length > 3) host.firstElementChild?.remove();
    anim(t, [{ opacity: 0, transform: "translateY(14px) scale(.98)" }, { opacity: 1, transform: "none" }], { dur: 350, ease: E.sheet });
    life.timeout(close, o.ms ?? 4200);
    return close;
  }
  return { toast, undoLast(): boolean { const u = lastUndo; lastUndo = null; if (u) { u(); return true; } return false; } };
}
export type Toaster = ReturnType<typeof createToaster>;

/** U117: replaces a stale address with `hash` (location.replace: no new history entry, so Back goes to where the student
 *  was before, and the hashchange keeps core's route in step). Under an open overlay it waits until every overlay has
 *  closed, since changing the URL there would close the overlay and rewrite its entry. `ready` runs just before the
 *  replacement and can call it off (false) when the student has moved on meanwhile. */
export function replaceAddress(hash: string, ready: () => boolean): void {
  const run = () => { if (location.hash !== hash && ready()) location.replace(hash); };
  if (!overlayDepth()) { run(); return; }
  const wait = () => setTimeout(() => { if (overlayDepth()) return; removeEventListener("popstate", wait); run(); }, 0);
  addEventListener("popstate", wait);
}
