// Option B 「스튜디오」 — kit. Port of trial B js/motion.js (anim, enter, flip, roundedPath, draw, ticker, caret
// wipe, run-id decode, thinking pill, AgentCursor, toast) on top of core/motion.ts, so reduced motion and the
// shared tokens apply everywhere. Every listener, timer and frame goes through Life so unmount tears it all down.
import { animate, EASE, flip as coreFlip, isReduced, SPRING } from "../../core/motion.js";
import type { Source, Span } from "../../core/types.js";

// ---------- lifecycle ----------
export class Life {
  private fns: (() => void)[] = [];
  alive = true;
  add(fn: () => void) { this.fns.push(fn); }
  on<K extends keyof WindowEventMap>(t: Window, type: K, fn: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions): void;
  on<K extends keyof DocumentEventMap>(t: Document, type: K, fn: (e: DocumentEventMap[K]) => void, o?: AddEventListenerOptions): void;
  on<K extends keyof HTMLElementEventMap>(t: HTMLElement, type: K, fn: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions): void;
  on(t: EventTarget, type: string, fn: (e: never) => void, o?: AddEventListenerOptions) {
    const h = fn as unknown as EventListener;
    t.addEventListener(type, h, o);
    this.add(() => t.removeEventListener(type, h, o));
  }
  timeout(fn: () => void, ms: number) { const id = setTimeout(() => { if (this.alive) fn(); }, ms); this.add(() => clearTimeout(id)); return id; }
  interval(fn: () => void, ms: number) { const id = setInterval(fn, ms); this.add(() => clearInterval(id)); return id; }
  frame(fn: FrameRequestCallback) { const id = requestAnimationFrame(t => { if (this.alive) fn(t); }); this.add(() => cancelAnimationFrame(id)); return id; }
  dispose() { this.alive = false; for (const f of this.fns.splice(0).reverse()) { try { f(); } catch { /* already gone */ } } }
}
let LIFE = new Life();
let ROOT: HTMLElement = document.body;
export function setKit(root: HTMLElement, life: Life) { ROOT = root; LIFE = life; readEases(); }
export const life = () => LIFE;
/** Resolves after t ms while the option is mounted; never resolves after unmount, so async flows simply stop. */
export const sleep = (t: number) => new Promise<void>(r => { LIFE.timeout(r, t); });

// ---------- DOM ----------
export function $<T extends Element = HTMLElement>(sel: string, el: ParentNode = ROOT): T | null { return el.querySelector<T>(sel); }
export function $$<T extends Element = HTMLElement>(sel: string, el: ParentNode = ROOT): T[] { return [...el.querySelectorAll<T>(sel)]; }
export function must<T extends Element = HTMLElement>(sel: string, el: ParentNode = ROOT): T {
  const n = el.querySelector<T>(sel);
  if (!n) throw new Error("option b: missing " + sel);
  return n;
}
export function closest<T extends Element = HTMLElement>(e: Event, sel: string): T | null {
  const t = e.target;
  return t instanceof Element ? t.closest<T>(sel) : null;
}
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c));
export const ICON = (n: string) => `<svg aria-hidden="true"><use href="#i-${n}"/></svg>`;
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const reduced = isReduced;
export const html = (host: Element, markup: string) => { host.innerHTML = markup; };

// ---------- easing (trial tokens, with exits ease-out and core springs) ----------
type EaseName = "reveal" | "out" | "in" | "io" | "sheet" | "sine" | "settle" | "snap" | "success";
export const E: Record<EaseName, string> = { reveal: "cubic-bezier(0.76, 0, 0.24, 1)", out: EASE.out, in: EASE.out, io: "cubic-bezier(0.2, 0, 0, 1)",
  sheet: EASE.sheet, sine: "cubic-bezier(0.37, 0, 0.63, 1)", settle: SPRING.settle.easing, snap: SPRING.snap.easing, success: SPRING.snap.easing };
function readEases() {
  const cs = getComputedStyle(document.documentElement), io = cs.getPropertyValue("--ease-io").trim();
  if (io) E.io = io;
}
/** A CSS time token in ms. The build minifies `300ms` to `.3s`, so the unit is read, never assumed. */
export function msTok(n: string): number {
  const v = getComputedStyle(document.documentElement).getPropertyValue(n).trim(), x = parseFloat(v);
  if (!Number.isFinite(x)) return 0;
  return /ms$/i.test(v) ? x : /s$/i.test(v) ? x * 1000 : x;
}
/** True when a key event comes from a control that Enter activates by itself (a focused button or link), so a
 *  view-level Enter shortcut must leave it alone: Enter on a focused 거절 rejects, it never accepts. (Fields never
 *  reach a view's keys: the shell drops typing first.) */
export const onControl = (e: KeyboardEvent) => e.target instanceof Element && !!e.target.closest("button, a[href], summary, [role='button']");

export interface AnimOpts { dur?: number; ease?: string; delay?: number; fill?: FillMode; pseudo?: string }
const NOOP = { finished: Promise.resolve() } as unknown as Animation;
/** WAAPI through core animate(): reduced motion keeps the fade and drops travel. Never null, so callers can chain. */
export function anim(el: Element | null | undefined, kf: Keyframe[], o: AnimOpts = {}): Animation {
  const a = animate(el, kf, { duration: o.dur ?? 280, easing: o.ease ?? E.out, delay: o.delay ?? 0, fill: o.fill ?? "both", ...(o.pseudo ? { pseudoElement: o.pseudo } : {}) });
  return a ?? NOOP;
}
export const done = (a: Animation | null | undefined) => a ? a.finished.then(() => undefined, () => undefined) : Promise.resolve();
export function enter(el: Element | null | undefined, o: { y?: number; s?: number; dur?: number; ease?: string; delay?: number } = {}): Animation {
  if (reduced()) return anim(el, [{ opacity: 0 }, { opacity: 1 }], { dur: 120, fill: "backwards" });
  return anim(el, [{ opacity: 0, transform: `translateY(${o.y ?? 10}px)${o.s ? ` scale(${o.s})` : ""}` }, { opacity: 1, transform: "none" }],
    { dur: o.dur ?? 280, ease: o.ease ?? E.out, delay: o.delay ?? 0, fill: "backwards" });
}
export const flip = (els: HTMLElement[], mutate: () => void, o: { dur?: number; stagger?: number; ease?: string } = {}) =>
  coreFlip(els, mutate, { duration: o.dur ?? 280, step: o.stagger ?? 0, easing: o.ease ?? E.io });
/** FLIP across a re-render that replaces nodes: elements are matched by a key attribute before and after. */
export function flipKeyed(host: ParentNode, sel: string, key: string, mutate: () => void, o: { dur?: number; stagger?: number } = {}) {
  const first = new Map($$(sel, host).map(n => [n.getAttribute(key), n.getBoundingClientRect()]));
  mutate();
  if (reduced()) return;
  $$(sel, host).forEach((n, i) => {
    const f = first.get(n.getAttribute(key));
    if (!f) return;
    const l = n.getBoundingClientRect(), dx = f.left - l.left, dy = f.top - l.top;
    if (Math.abs(dx) < .5 && Math.abs(dy) < .5) return;
    n.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: o.dur ?? 280, easing: E.io, delay: Math.min(i * (o.stagger ?? 0), 400) });
  });
}

// ---------- svg ----------
export function roundedPath(pts: [number, number][], r = 10): string {
  let d = `M${pts[0]![0]},${pts[0]![1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i - 1]!, [x1, y1] = pts[i]!, [x2, y2] = pts[i + 1]!;
    const l1 = Math.hypot(x1 - x0, y1 - y0), l2 = Math.hypot(x2 - x1, y2 - y1);
    if (!l1 || !l2) continue;
    const rr = Math.min(r, l1 / 2, l2 / 2);
    d += ` L${x1 + (x0 - x1) / l1 * rr},${y1 + (y0 - y1) / l1 * rr} Q${x1},${y1} ${x1 + (x2 - x1) / l2 * rr},${y1 + (y2 - y1) / l2 * rr}`;
  }
  const last = pts[pts.length - 1]!;
  return d + ` L${last[0]},${last[1]}`;
}
const NS = "http://www.w3.org/2000/svg";
export function svgEl(tag: string, attrs: Record<string, string | number>, parent?: Element): SVGElement {
  const el = document.createElementNS(NS, tag);
  for (const k in attrs) el.setAttribute(k, String(attrs[k]));
  if (parent) parent.append(el);
  return el;
}
export function draw(path: SVGElement, o: { dur?: number; delay?: number; ease?: string } = {}): Animation {
  path.setAttribute("pathLength", "1");
  (path as SVGElement & ElementCSSInlineStyle).style.strokeDasharray = "1";
  if (reduced()) { path.style.strokeDashoffset = "0"; return anim(path, [{ opacity: 0 }, { opacity: 1 }], { dur: 120 }); }
  return anim(path, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { dur: o.dur ?? 420, ease: o.ease ?? E.out, delay: o.delay ?? 0 });
}

// ---------- numbers ----------
/** Odometer ticker: one reel per digit, CSS rolls to --d. */
export function setTicker(el: HTMLElement | null, value: string, animated = true) {
  if (!el) return;
  const shape = value.replace(/\d/g, "9");
  if (el.dataset.shape !== shape) {
    el.innerHTML = "";
    [...value].forEach((ch, i) => {
      if (!/\d/.test(ch)) { const s = document.createElement("span"); s.className = "sep"; s.textContent = ch; el.append(s); return; }
      const col = document.createElement("span"); col.className = "col";
      const reel = document.createElement("span"); reel.className = "reel"; reel.setAttribute("aria-hidden", "true");
      for (let d = 0; d < 10; d++) { const s = document.createElement("span"); s.textContent = String(d); reel.append(s); }
      col.append(reel); col.style.setProperty("--i", String(value.length - 1 - i)); el.append(col);
    });
    el.dataset.shape = shape;
  }
  el.classList.toggle("animate", animated && !reduced());
  const reels = $$(".reel", el); let k = 0;
  [...value].forEach(ch => { if (/\d/.test(ch)) reels[k++]?.style.setProperty("--d", ch); });
  el.setAttribute("aria-label", value); el.dataset.value = value;
}
/** B · caret wipe: the clip opens left→right while a 2px lime caret travels; the caret fades at 92%. */
export function caretWipe(el: HTMLElement | null, o: { dur?: number; delay?: number } = {}) {
  if (!el) return;
  const dur = o.dur ?? 720;
  if (reduced()) { anim(el, [{ opacity: 0 }, { opacity: 1 }], { dur: 120 }); return; }
  el.style.position = el.style.position || "relative";
  let caret = el.querySelector<HTMLElement>(":scope > .caret");
  if (!caret) { caret = document.createElement("i"); caret.className = "caret"; caret.setAttribute("aria-hidden", "true"); el.append(caret); }
  const w = el.getBoundingClientRect().width;
  anim(el, [{ clipPath: "inset(-10% 100% -10% 0)" }, { clipPath: "inset(-10% 0% -10% 0)" }], { dur, ease: E.reveal, delay: o.delay ?? 0, fill: "backwards" });
  anim(caret, [{ transform: "translateX(0)", opacity: 1, offset: 0 }, { transform: `translateX(${w}px)`, opacity: 1, offset: 0.92 }, { transform: `translateX(${w}px)`, opacity: 0, offset: 1 }],
    { dur, ease: E.reveal, delay: o.delay ?? 0 });
}
/** B · run-id decode: scramble through hex and lock left→right, 70ms per character. */
export function decode(el: HTMLElement | null, final: string, o: { delay?: number; step?: number } = {}) {
  if (!el) return;
  if (reduced()) { el.textContent = final; return; }
  const hex = "0123456789abcdef", start = performance.now() + (o.delay ?? 380), step = o.step ?? 70;
  const tick = (t: number) => {
    const n = Math.floor((t - start) / step);
    let s = "";
    for (let i = 0; i < final.length; i++) s += i < n ? final[i] : (/[0-9a-f]/.test(final[i]!) ? hex[(Math.random() * 16) | 0] : final[i]);
    el.textContent = s;
    if (n < final.length) LIFE.frame(tick); else el.textContent = final;
  };
  LIFE.frame(tick);
}

// ---------- agent ----------
export interface ThinkPill { pill: HTMLElement; set(text: string): void; done(text: string): void; stop(): void }
/** The library .think/.orb pill: clip-in, label swaps up, elapsed seconds. */
export function thinkPill(host: HTMLElement, label: string): ThinkPill {
  host.innerHTML = `<span class="think working"><span class="orb" aria-hidden="true"></span><span class="lblbox"><span class="lbl shimmer">${esc(label)}</span></span><span class="el num">0:00</span></span>`;
  const pill = must(".think", host), box = must(".lblbox", host), el = must(".el", host), t0 = performance.now();
  const timer = LIFE.interval(() => { el.textContent = `0:${String(Math.floor((performance.now() - t0) / 1000)).padStart(2, "0")}`; }, 250);
  if (reduced()) anim(pill, [{ opacity: 0 }, { opacity: 1 }], { dur: 120 });
  else anim(pill, [{ clipPath: "inset(0 100% 0 0 round 999px)", opacity: 0.6 }, { clipPath: "inset(0 0% 0 0 round 999px)", opacity: 1 }], { dur: 260 });
  const api: ThinkPill = {
    pill,
    set(text) {
      const old = box.querySelector<HTMLElement>(".lbl:last-child"), nu = document.createElement("span");
      nu.className = "lbl shimmer"; nu.textContent = text; box.append(nu);
      if (reduced() || !old) { $$(".lbl", box).forEach(l => l !== nu && l.remove()); return; }
      anim(old, [{ transform: "none", opacity: 1 }, { transform: "translateY(-9px)", opacity: 0 }], { dur: 120 }).finished.then(() => old.remove(), () => old.remove());
      anim(nu, [{ transform: "translateY(9px)", opacity: 0 }, { transform: "none", opacity: 1 }], { dur: 180, delay: 60 });
    },
    done(text) { api.set(text); clearInterval(timer); pill.classList.remove("working"); LIFE.timeout(() => $$(".lbl", box).forEach(l => l.classList.remove("shimmer")), 260); },
    stop() { clearInterval(timer); },
  };
  return api;
}

// references/timing-easing-tables.md distance → duration multiplier
const DS: [number, number][] = [[0, 0.7], [50, 0.8], [100, 1], [200, 1.3], [300, 1.5], [400, 1.6], [900, 1.9]];
function distanceScale(d: number) {
  for (let i = 1; i < DS.length; i++) if (d <= DS[i]![0]) { const [d0, s0] = DS[i - 1]!, [d1, s1] = DS[i]!; return lerp(s0, s1, (d - d0) / (d1 - d0)); }
  return DS[DS.length - 1]![1];
}
export interface Carry { el: HTMLElement; ox: number; oy: number; r0: number; r1: number }
/** Named agent cursor (MOTION M3): a bent path, ≤ 800ms per move, hurries (never blocks) when the student acts. */
export class AgentCursor {
  x: number; y: number; el: HTMLElement; private speed = 1; private anims: Animation[] = [];
  /** Longest one move may take (MOTION M3 and the judges: ≤ 800ms); a choreography lowers it to fit its total budget. */
  maxDur = 800;
  constructor(stage: HTMLElement, name = "에이전트") {
    this.x = stage.clientWidth + 30; this.y = -30;
    this.el = document.createElement("div"); this.el.className = "agent-cursor"; this.el.setAttribute("aria-hidden", "true");
    this.el.innerHTML = `<span class="ring"></span><svg width="22" height="26" viewBox="0 0 22 26"><path d="M2 2 L2 20 L7 15.4 L10.6 23.4 L13.8 22 L10.3 14.2 L17 14.2 Z" fill="var(--lime)" stroke="#0a0b0d" stroke-width="1.6" stroke-linejoin="round"/></svg><span class="tag"><i class="orb-dot"></i>${esc(name)}</span>`;
    stage.append(this.el); this.place();
  }
  place() { this.el.style.transform = `translate(${this.x}px, ${this.y}px)`; }
  show() { this.el.style.opacity = "1"; anim(this.el, [{ opacity: 0 }, { opacity: 1 }], { dur: 160, fill: "none" }); }
  async hide() {
    await done(anim(this.el, [{ opacity: 1, transform: `translate(${this.x}px,${this.y}px)` }, { opacity: 0, transform: `translate(${this.x + 14}px,${this.y - 10}px)` }], { dur: 200 }));
    this.el.remove();
  }
  async moveTo(x: number, y: number, carry: Carry | null = null, k = 1) {
    const x0 = this.x, y0 = this.y, d = Math.hypot(x - x0, y - y0);
    const dur = Math.min(this.maxDur, 800, (msTok("--agent-move") || 300) * Math.min(1.6, distanceScale(d)) * k) * this.speed;
    const settleCarry = () => { if (carry) carry.el.style.transform = `translate(${x + carry.ox}px, ${y + carry.oy}px) rotate(${carry.r1}deg)`; };
    if (reduced()) { this.x = x; this.y = y; this.place(); settleCarry(); return; }
    const nx = -(y - y0) / (d || 1), ny = (x - x0) / (d || 1), bend = Math.min(56, d * 0.16);
    const cx = (x0 + x) / 2 + nx * bend, cy = (y0 + y) / 2 + ny * bend, N = 18, kf: Keyframe[] = [], ckf: Keyframe[] = [];
    const tilt = carry ? clamp((x - x0) / 60, -4, 4) : 0;
    for (let i = 0; i <= N; i++) {
      const t = i / N, px = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x, py = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y;
      kf.push({ transform: `translate(${px}px, ${py}px)` });
      if (carry) ckf.push({ transform: `translate(${px + carry.ox}px, ${py + carry.oy}px) rotate(${lerp(carry.r0, carry.r1, t) + Math.sin(Math.PI * t) * tilt}deg) scale(1.03)` });
    }
    const a = this.el.animate(kf, { duration: dur, easing: E.io, fill: "forwards" });
    const b = carry ? carry.el.animate(ckf, { duration: dur, easing: E.io, fill: "forwards" }) : null;
    this.anims = b ? [a, b] : [a];
    if (this.speed < 1) this.anims.forEach(x => { x.playbackRate = 4; });
    await a.finished.catch(() => undefined);
    this.x = x; this.y = y; this.place(); a.cancel();
    if (b) { settleCarry(); b.cancel(); }
  }
  hurry() { this.speed = 0.25; this.anims.forEach(a => { try { a.playbackRate = 4; } catch { /* finished */ } }); }
  click() {
    if (reduced()) return;
    $(".ring", this.el)?.animate([{ transform: "scale(.5)", opacity: 0.9 }, { transform: "scale(1.7)", opacity: 0 }], { duration: 300, easing: E.out });
    $("svg", this.el)?.animate([{ transform: "scale(1)" }, { transform: "scale(.86)" }, { transform: "scale(1)" }], { duration: 180, easing: E.io });
  }
}

// ---------- toast ----------
export interface Toast extends HTMLElement { kill(): void }
export function toast(markup: string, o: { agent?: boolean; ms?: number } = {}): Toast | null {
  const host = $("#b-toasts");
  if (!host) return null;
  const t = document.createElement("div") as unknown as Toast;
  t.className = "toast" + (o.agent ? " agent" : ""); t.setAttribute("role", "status"); t.innerHTML = markup; host.append(t);
  enter(t, { y: 14, dur: 350, ease: E.sheet });
  let gone = false;
  t.kill = () => { if (gone) return; gone = true; anim(t, [{ opacity: 1 }, { opacity: 0, transform: "translateY(6px)" }], { dur: 200 }).finished.then(() => t.remove(), () => t.remove()); };
  LIFE.timeout(t.kill, o.ms ?? 4200);
  return t;
}
/** A toast with one undo button. */
export function undoToast(text: string, undo: () => void, o: { agent?: boolean; key?: string } = {}) {
  const t = toast(`<span>${text}</span><button class="btn quiet sm" type="button">되돌리기${o.key ? ` <kbd>${o.key}</kbd>` : ""}</button>`, o);
  t?.querySelector("button")?.addEventListener("click", () => { undo(); t.kill(); });
  return t;
}

// ---------- evidence ----------
/** The source line holding the evidence span, with the span marked (offsets from core, never re-guessed). */
export function evidenceHTML(s: Source, span: Span | null = s.highlight): string {
  if (!span) return esc(firstLine(s.body));
  const start = s.body.lastIndexOf("\n", span.start - 1) + 1, nl = s.body.indexOf("\n", span.end), end = nl < 0 ? s.body.length : nl;
  const strip = (t: string) => t.replace(/^\[\d+:\d+\]\s*/, "");
  return esc(strip(s.body.slice(start, span.start))) + `<mark>${esc(s.body.slice(span.start, span.end))}</mark>` + esc(s.body.slice(span.end, end));
}
export const firstLine = (t: string) => (t.split("\n").find(l => l.trim()) ?? "").trim();
