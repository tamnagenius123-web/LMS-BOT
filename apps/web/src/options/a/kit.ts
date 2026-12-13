// Option A 「드롭」 — UI kit ported from trial A js/core.js (anim/flip/roundedPath/draw/ticker/thinkPill/
// AgentCursor/hold/toast…). Motion goes through core/motion.ts so the tokens are the shared ones:
// ease-out (0.23,1,0.32,1), exits ease-out at ~70%, springs bounce ≤ 0.15, reduced = fewer and softer.
import { animate, DUR, EASE, flip as coreFlip, isReduced, SPRING, STAGGER } from "../../core/motion.js";
import type { CourseView, ItemKind, RunView, Source } from "../../core/types.js";

let ROOT: HTMLElement = document.body;
export const setRoot = (el: HTMLElement) => { ROOT = el; };
export const root = () => ROOT;

export function $<T extends Element = HTMLElement>(sel: string, el: ParentNode = ROOT): T | null { return el.querySelector<T>(sel); }
export function $$<T extends Element = HTMLElement>(sel: string, el: ParentNode = ROOT): T[] { return [...el.querySelectorAll<T>(sel)]; }
/** For elements the option itself rendered; a miss is a bug in this option. */
export function must<T extends Element = HTMLElement>(sel: string, el: ParentNode = ROOT): T {
  const found = el.querySelector<T>(sel);
  if (!found) throw new Error("option a: missing " + sel);
  return found;
}
export function closest<T extends Element = HTMLElement>(e: Event, sel: string): T | null {
  const t = e.target;
  return t instanceof Element ? t.closest<T>(sel) : null;
}
export const sleep = (t: number) => new Promise<void>(r => setTimeout(r, t));
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const reduced = isReduced;
export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c));
export const icon = (id: string, cls = "ico") => `<svg class="${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;

/** Easing roles. A's own on-screen move and reveal curves stay; enters and exits use the core ease-out. */
export const E = {
  out: EASE.out, in: EASE.out, io: "cubic-bezier(0.2, 0, 0, 1)", sheet: EASE.sheet, reveal: "cubic-bezier(0.76, 0, 0.24, 1)",
  settle: SPRING.settle.easing, snap: SPRING.snap.easing, success: SPRING.snap.easing,
} as const;
export const M = {
  card: DUR.card, panel: DUR.panel, reveal: DUR.reveal, hold: DUR.hold, agentMove: 300, agentBeat: 90,
  settle: SPRING.settle.duration, snap: SPRING.snap.duration, staggerCap: STAGGER.cap,
} as const;
export const KIND_CLASS: Record<ItemKind | "퀴즈" | "강의", string> = { "휴강": "k-cancel", "마감": "k-due", "영상에서만": "k-video", "복습": "k-review", "공지": "k-notice", "퀴즈": "k-review", "강의": "k-video" };
export const kindClass = (k: string) => KIND_CLASS[k as ItemKind] ?? "k-notice";
export const STATUS_ICON: Record<CourseView["status"], string> = {
  collected: "check", "awaiting-auth": "lock", failed: "x", collecting: "refresh", verifying: "clock", queued: "clock", "awaiting-budget": "clock",
};
export const spinning = (c: CourseView) => c.status === "collecting" || c.status === "verifying";
/** A measured round backs run.ratio (core's RunView.round: preview always; live only a stored round over the timetable). */
export const hasRound = (r: RunView) => r.round !== null;
/** Live: what the caption says besides the status word, for places where the status tag already says that word. */
export const captionDetail = (c: CourseView) => [c.detail, "새 항목 모름"].filter(Boolean).join(" · ");
/** A short count line for a stored round ('1 완료 · 1 실패 · …'): only statuses the round measured, never a 0. */
export function roundParts(r: RunView): string[] {
  return ([[r.counts.collected, "완료"], [r.counts["awaiting-auth"], "로그인 확인"], [r.counts.failed, "실패"], [r.counts.queued, "결과 모름"]] as [number, string][])
    .filter(([n]) => n > 0).map(([n, l]) => `${n} ${l}`);
}
export const stagger = (i: number, step: number) => Math.min(i * step, M.staggerCap);

export interface AnimOpts { dur?: number; ease?: string; delay?: number; fill?: FillMode }
export function anim(el: Element | null | undefined, kf: Keyframe[], o: AnimOpts = {}): Animation | null {
  return animate(el, kf, { duration: o.dur ?? M.card, easing: o.ease ?? E.out, delay: o.delay ?? 0, fill: o.fill ?? "both" });
}
export const done = (a: Animation | null | undefined): Promise<void> => a ? a.finished.then(() => undefined, () => undefined) : Promise.resolve();
export const flip = (els: HTMLElement[], mutate: () => void, o: { dur?: number; stagger?: number; ease?: string } = {}) =>
  coreFlip(els, mutate, { duration: o.dur ?? M.card, step: o.stagger ?? 0, easing: o.ease ?? E.io });

/** Source excerpt as HTML with the evidence span marked (offsets from core). */
export function quoteHTML(s: Source): string {
  if (!s.highlight) return esc(s.body);
  const line = (txt: string) => esc(txt.replace(/^\[\d+:\d+\]\s*/, ""));
  const start = s.body.lastIndexOf("\n", s.highlight.start - 1) + 1, endNl = s.body.indexOf("\n", s.highlight.end);
  const end = endNl < 0 ? s.body.length : endNl;
  return line(s.body.slice(start, s.highlight.start)) + "<mark>" + esc(s.body.slice(s.highlight.start, s.highlight.end)) + "</mark>" + esc(s.body.slice(s.highlight.end, end));
}

// ---------- lifecycle: everything global is registered here and torn down on unmount ----------
export class Life {
  private offs: (() => void)[] = [];
  on<K extends keyof WindowEventMap>(t: Window, type: K, fn: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions | boolean): void;
  on<K extends keyof DocumentEventMap>(t: Document, type: K, fn: (e: DocumentEventMap[K]) => void, o?: AddEventListenerOptions | boolean): void;
  on(t: EventTarget, type: string, fn: (e: Event) => void, o?: AddEventListenerOptions | boolean): void;
  on(t: EventTarget, type: string, fn: (e: never) => void, o?: AddEventListenerOptions | boolean): void {
    const h = fn as unknown as EventListener;
    t.addEventListener(type, h, o);
    this.offs.push(() => t.removeEventListener(type, h, o));
  }
  timeout(fn: () => void, ms: number) { const id = setTimeout(fn, ms); this.offs.push(() => clearTimeout(id)); return id; }
  interval(fn: () => void, ms: number) { const id = setInterval(fn, ms); this.offs.push(() => clearInterval(id)); return id; }
  add(off: () => void) { this.offs.push(off); }
  dispose() { for (const off of this.offs.splice(0).reverse()) { try { off(); } catch { /* already gone */ } } }
}

// ---------- geometry ----------
export function roundedPath(pts: [number, number][], r = 10): string {
  const p0 = pts[0]!;
  let d = `M${p0[0]},${p0[1]}`;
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
  const el = document.createElementNS(NS, tag) as SVGElement;
  for (const k in attrs) el.setAttribute(k, String(attrs[k]));
  parent?.append(el);
  return el;
}
export function draw(path: SVGElement, o: { dur?: number; delay?: number; ease?: string } = {}): Animation | null {
  path.setAttribute("pathLength", "1");
  path.style.strokeDasharray = "1";
  if (reduced()) { path.style.strokeDashoffset = "0"; return anim(path, [{ opacity: 0 }, { opacity: 1 }], { dur: 120 }); }
  return path.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: o.dur ?? 420, easing: o.ease ?? E.out, delay: o.delay ?? 0, fill: "both" });
}

// ---------- odometer ticker (per-digit reel) ----------
const widths = new WeakMap<HTMLElement, number[] | null>();
export function setTicker(el: HTMLElement, value: string, animateIt = true): void {
  const shape = value.replace(/\d/g, "9");
  if (el.dataset.shape !== shape) {
    el.innerHTML = ""; el.classList.add("ticker");
    [...value].forEach((ch, i) => {
      if (!/\d/.test(ch)) { const s = document.createElement("span"); s.textContent = ch; el.append(s); return; }
      const col = document.createElement("span"); col.className = "col";
      const reel = document.createElement("span"); reel.className = "reel"; reel.setAttribute("aria-hidden", "true");
      for (let d = 0; d < 10; d++) { const s = document.createElement("span"); s.textContent = String(d); reel.append(s); }
      col.append(reel); col.style.setProperty("--i", String(value.length - 1 - i));
      el.append(col);
    });
    el.dataset.shape = shape; widths.set(el, null); animateIt = false;
  }
  if (!widths.get(el)) {
    const m = document.createElement("span"); m.style.cssText = "position:absolute;visibility:hidden;white-space:pre"; el.append(m);
    const w = [...Array(10).keys()].map(d => { m.textContent = String(d); return m.getBoundingClientRect().width; });
    m.remove(); widths.set(el, w[0] ? w : null);
  }
  el.classList.toggle("animate", animateIt && !reduced());
  const reels = $$(".reel", el), w = widths.get(el);
  let k = 0;
  for (const ch of value) if (/\d/.test(ch)) {
    const r = reels[k++]; if (!r) continue;
    r.style.setProperty("--d", ch);
    if (w && r.parentElement) r.parentElement.style.width = w[+ch] + "px";
  }
  el.setAttribute("aria-label", value); el.dataset.value = value;
}
/** Only changed digits roll; clip keeps the baseline (type motion a-nums). */
export function reelSwap(el: HTMLElement, from: string, to: string, o: { dur?: number; delay?: number } = {}): Promise<void> {
  el.textContent = "";
  const n = Math.max(from.length, to.length), F = from.padStart(n), T = to.padStart(n);
  const anims: (Animation | null)[] = [];
  for (let i = 0; i < n; i++) {
    if (F[i] === T[i]) { el.append(T[i]!); continue; }
    const box = document.createElement("span"); box.className = "reelx";
    const nw = document.createElement("span"); nw.textContent = T[i]!; nw.style.display = "inline-block";
    const old = document.createElement("span"); old.textContent = F[i]!; old.style.cssText = "position:absolute;left:0;top:0;";
    box.append(nw, old); el.append(box);
    if (reduced()) { old.remove(); continue; }
    const k = n - 1 - i, opt = { dur: o.dur ?? 520, delay: (o.delay ?? 0) + k * 28 };
    anims.push(anim(old, [{ transform: "translateY(0)" }, { transform: "translateY(-140%)" }], opt));
    anims.push(anim(nw, [{ transform: "translateY(140%)" }, { transform: "translateY(0)" }], opt));
  }
  el.setAttribute("aria-label", to);
  return Promise.all(anims.map(done)).then(() => { el.textContent = to; });
}
export function splitGlyphs(el: HTMLElement): HTMLElement[] {
  const text = el.textContent ?? ""; el.textContent = ""; el.setAttribute("aria-label", text);
  const out: HTMLElement[] = [];
  for (const ch of text) {
    const m = document.createElement("span"); m.className = "m"; m.setAttribute("aria-hidden", "true");
    const g = document.createElement("span"); g.className = "g"; g.textContent = ch; g.style.whiteSpace = "pre";
    m.append(g); el.append(m); out.push(g);
  }
  return out;
}
export function riseGlyphs(gs: HTMLElement[], o: { delay?: number; step?: number } = {}): Promise<void> {
  if (reduced()) return Promise.resolve();
  return Promise.all(gs.map((g, i) => done(anim(g, [{ transform: "translateY(112%) rotate(7deg)" }, { transform: "none" }],
    { dur: 560, delay: (o.delay ?? 0) + i * (o.step ?? 28), ease: E.settle })))).then(() => undefined);
}

// ---------- thinking pill ----------
export interface ThinkPill { pill: HTMLElement; set(text: string): void; done(text: string): void; stop(): void; close(): Promise<void> }
export function thinkPill(host: HTMLElement, label: string): ThinkPill {
  host.innerHTML = `<span class="think working" role="status"><span class="orb" aria-hidden="true"></span><span class="lblbox"><span class="lbl shimmer">${esc(label)}</span></span><span class="el t-num">0:00</span></span>`;
  const pill = must(".think", host), box = must(".lblbox", host), el = must(".el", host);
  const t0 = performance.now();
  const timer = setInterval(() => { const s = Math.floor((performance.now() - t0) / 1000); el.textContent = `0:${String(s).padStart(2, "0")}`; }, 250);
  if (reduced()) anim(pill, [{ opacity: 0 }, { opacity: 1 }], { dur: 120 });
  else anim(pill, [{ clipPath: "inset(0 100% 0 0 round 999px)", opacity: 0.6 }, { clipPath: "inset(0 0% 0 0 round 999px)", opacity: 1 }], { dur: 260 });
  const api: ThinkPill = {
    pill,
    set(text) {
      const old = $(".lbl:last-child", box), nu = document.createElement("span");
      nu.className = "lbl shimmer"; nu.textContent = text; box.append(nu);
      if (reduced() || !old) { old?.remove(); return; }
      done(anim(old, [{ transform: "none", opacity: 1 }, { transform: "translateY(-9px)", opacity: 0 }], { dur: 120 })).then(() => old.remove());
      anim(nu, [{ transform: "translateY(9px)", opacity: 0 }, { transform: "none", opacity: 1 }], { dur: 180, delay: 60 });
    },
    done(text) { api.set(text); clearInterval(timer); pill.classList.remove("working"); setTimeout(() => $$(".lbl", box).forEach(l => l.classList.remove("shimmer")), 260); },
    stop() { clearInterval(timer); },
    async close() { clearInterval(timer); await done(anim(pill, [{ opacity: 1 }, { opacity: 0, transform: "translateY(-4px)" }], { dur: 180 })); host.innerHTML = ""; },
  };
  return api;
}

// ---------- agent cursor (board) ----------
const DS: [number, number][] = [[0, 0.7], [50, 0.8], [100, 1], [200, 1.3], [300, 1.5], [400, 1.6], [900, 1.9]];
export function distanceScale(d: number): number {
  for (let i = 1; i < DS.length; i++) { const [d1, s1] = DS[i]!; if (d <= d1) { const [d0, s0] = DS[i - 1]!; return lerp(s0, s1, (d - d0) / (d1 - d0)); } }
  return DS[DS.length - 1]![1];
}
export interface Carry { el: HTMLElement; ox: number; oy: number; r0: number; r1: number }
export class AgentCursor {
  x: number; y: number; speed = 1; el: HTMLElement;
  /** Set by stop(): the student pressed, so every move resolves at once and the cursor stays where it was caught. */
  stopped = false;
  private flying: Animation[] = [];
  constructor(stage: HTMLElement, x: number, y: number) {
    this.x = x; this.y = y;
    this.el = document.createElement("div"); this.el.className = "agent-cursor"; this.el.setAttribute("aria-hidden", "true");
    this.el.innerHTML = `<span class="ring"></span><svg width="22" height="26" viewBox="0 0 22 26"><path d="M2 2 L2 20 L7 15.4 L10.6 23.4 L13.8 22 L10.3 14.2 L17 14.2 Z" fill="#0d0e10" stroke="#d4ff3f" stroke-width="1.8" stroke-linejoin="round"/></svg><span class="tag">에이전트</span>`;
    stage.append(this.el); this.place();
  }
  place() { this.el.style.transform = `translate(${this.x}px, ${this.y}px)`; }
  show() { return anim(this.el, [{ opacity: 0 }, { opacity: 1 }], { dur: 160, fill: "none" }); }
  async hide() {
    await done(anim(this.el, [{ opacity: 1, transform: `translate(${this.x}px,${this.y}px)` }, { opacity: 0, transform: `translate(${this.x + 14}px,${this.y - 10}px)` }], { dur: 200 }));
    this.el.remove();
  }
  /** The student takes over: freeze the cursor where it is now (no jump to the target) and end any carry. */
  stop() {
    if (this.stopped) return;
    this.stopped = true;
    for (const a of this.flying.splice(0)) { try { if (a.effect && (a.effect as KeyframeEffect).target === this.el) a.commitStyles(); } catch { /* not rendered */ } a.cancel(); }
  }
  /** Opacity-only exit (no travel), used after stop() so nothing on the board keeps moving. */
  async vanish() {
    await done(anim(this.el, [{ opacity: 1 }, { opacity: 0 }], { dur: reduced() ? 1 : 120, ease: "linear" }));
    this.el.remove();
  }
  async moveTo(x: number, y: number, carry: Carry | null, k = 1): Promise<void> {
    if (this.stopped) return;
    const x0 = this.x, y0 = this.y, d = Math.hypot(x - x0, y - y0);
    // Agent tempo: slower than the student's own moves, at most 800ms, never blocking input; stop() ends it at once.
    let dur = Math.min(DUR.agent, M.agentMove * Math.min(1.6, distanceScale(d)) * this.speed * k);
    if (reduced()) dur = 1;
    const nx = -(y - y0) / (d || 1), ny = (x - x0) / (d || 1), bend = Math.min(56, d * 0.16);
    const cx = (x0 + x) / 2 + nx * bend, cy = (y0 + y) / 2 + ny * bend;
    const N = 18, kf: Keyframe[] = [], ckf: Keyframe[] = [];
    const tilt = carry ? clamp((x - x0) / 60, -4, 4) : 0;
    for (let i = 0; i <= N; i++) {
      const t = i / N, px = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x, py = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y;
      kf.push({ transform: `translate(${px}px, ${py}px)` });
      if (carry) ckf.push({ transform: `translate(${px + carry.ox}px, ${py + carry.oy}px) rotate(${lerp(carry.r0, carry.r1, t) + Math.sin(Math.PI * t) * tilt}deg) scale(1.03)` });
    }
    const a = this.el.animate(kf, { duration: dur, easing: E.io, fill: "forwards" });
    const b = carry ? carry.el.animate(ckf, { duration: dur, easing: E.io, fill: "forwards" }) : null;
    this.flying = b ? [a, b] : [a];
    await done(a);
    this.flying = [];
    if (this.stopped) return; // stop() already froze the cursor in place
    this.x = x; this.y = y; this.place(); a.cancel(); b?.cancel();
  }
  click() {
    if (reduced() || this.stopped) return;
    $(".ring", this.el)?.animate([{ transform: "scale(.5)", opacity: 0.9 }, { transform: "scale(1.7)", opacity: 0 }], { duration: 300, easing: E.out });
    $("svg", this.el)?.animate([{ transform: "scale(1)" }, { transform: "scale(.86)" }, { transform: "scale(1)" }], { duration: 180, easing: E.io });
  }
}

// ---------- toasts (with one undo) ----------
let lastUndo: (() => void) | null = null;
export const takeUndo = () => { const u = lastUndo; lastUndo = null; return u; };
export function toast(html: string, o: { undo?: () => void; ms?: number } = {}): () => void {
  const host = $("#toasts");
  if (!host) return () => {};
  const t = document.createElement("div"); t.className = "toast"; t.innerHTML = html;
  let gone = false;
  const close = () => {
    if (gone) return; gone = true;
    if (o.undo && lastUndo === o.undo) lastUndo = null;
    done(anim(t, [{ opacity: 1 }, { opacity: 0, transform: "translateY(6px)" }], { dur: 200 })).then(() => t.remove());
  };
  if (o.undo) {
    const undo = o.undo, b = document.createElement("button"); b.type = "button"; b.innerHTML = `${icon("undo")}되돌리기 <kbd>⌘Z</kbd>`;
    b.onclick = () => { undo(); close(); }; t.append(b); lastUndo = undo;
  }
  host.append(t);
  if (reduced()) anim(t, [{ opacity: 0 }, { opacity: 1 }], { dur: 120 });
  else anim(t, [{ opacity: 0, transform: "translateY(14px) scale(.98)" }, { opacity: 1, transform: "none" }], { dur: 350, ease: E.sheet });
  setTimeout(close, o.ms ?? 4200);
  return close;
}

// ---------- fly an object to a nav destination ----------
export function flyTo(from: { left: number; top: number }, label: string, dest: HTMLElement | null, o: { bump?: boolean } = {}): Promise<void> {
  if (!dest) return Promise.resolve();
  const d = dest.getBoundingClientRect();
  if (!d.width || reduced()) return Promise.resolve();
  const f = document.createElement("div"); f.className = "flyer"; f.innerHTML = label;
  ROOT.append(f);
  f.style.left = from.left + "px"; f.style.top = from.top + "px";
  const tx = d.left + d.width / 2 - from.left - f.offsetWidth / 2, ty = d.top + d.height / 2 - from.top - f.offsetHeight / 2;
  const N = 14, kf: Keyframe[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, e = t * t * (3 - 2 * t);
    kf.push({ transform: `translate(${tx * e}px, ${ty * e - Math.sin(Math.PI * t) * 60}px) scale(${1 - 0.55 * e})`, opacity: t > 0.85 ? (1 - t) / 0.15 : 1 });
  }
  return done(f.animate(kf, { duration: 620, easing: E.io, fill: "both" })).then(() => { f.remove(); if (o.bump) bump(dest); });
}
export function bump(el: HTMLElement | null) { if (el && !reduced()) el.animate([{ transform: "scale(1)" }, { transform: "scale(1.06)" }, { transform: "scale(1)" }], { duration: 360, easing: E.snap }); }

/** Check-off particles: the student's own success only, never the alert colour, never for agent actions. */
export function burst(x: number, y: number) {
  if (reduced()) return;
  const cols = ["#d4ff3f", "#0d0e10", "#cfe3ff", "#e3dbff", "#cdf0dc", "#0d0e10", "#d4ff3f", "#ffdcc8"];
  cols.forEach((c, i) => {
    const p = document.createElement("i"); p.className = "pt"; p.style.background = c; p.style.left = x - 3 + "px"; p.style.top = y - 3 + "px";
    ROOT.append(p);
    const ang = (i / cols.length) * Math.PI * 2 + 0.3, dist = 32 + (i * 7) % 22;
    done(p.animate([{ transform: "translate(0,0) rotate(0) scale(1)", opacity: 1 }, { transform: `translate(${Math.cos(ang) * dist}px, ${Math.sin(ang) * dist}px) rotate(${120 + i * 30}deg) scale(.6)`, opacity: 0 }],
      { duration: 520, easing: E.out })).then(() => p.remove());
  });
}

/** Hold-to-confirm (900ms clip fill that carries its own label; rewinds on early release). */
export function holdButton(btn: HTMLElement, onDone: () => void) {
  const fill = must(".fill", btn), ring = $<SVGElement>(".hold-ring .fg", btn);
  let a: Animation | null = null, r: Animation | null = null, t0 = 0, ok = false;
  if (!fill.childElementCount) fill.innerHTML = [...btn.children].filter(c => c !== fill).map(c => c.outerHTML).join("");
  const ring2 = $<SVGElement>(".hold-ring .fg", fill);
  const H = M.hold;
  const start = (e: Event) => {
    if (ok || (btn as HTMLButtonElement).disabled) return;
    e.preventDefault(); btn.classList.add("holding"); t0 = performance.now();
    a = fill.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)" }], { duration: H, easing: "linear", fill: "forwards" });
    ring2?.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: H, easing: "linear", fill: "forwards" });
    r = ring ? ring.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: H, easing: "linear", fill: "forwards" }) : null;
    a.finished.then(() => { if (!btn.classList.contains("holding")) return; ok = true; btn.classList.remove("holding"); btn.classList.add("done"); onDone(); }, () => {});
  };
  const cancel = () => {
    if (ok || !a) return;
    btn.classList.remove("holding");
    const p = Math.min(1, (performance.now() - t0) / H);
    a.cancel(); r?.cancel();
    fill.animate([{ clipPath: `inset(0 ${100 - p * 100}% 0 0)` }, { clipPath: "inset(0 100% 0 0)" }], { duration: 220, easing: E.out });
    ring?.animate([{ strokeDashoffset: 1 - p }, { strokeDashoffset: 1 }], { duration: 220, easing: E.out });
    a = null;
  };
  btn.addEventListener("pointerdown", start);
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) btn.addEventListener(ev, cancel);
  btn.addEventListener("keydown", e => { if ((e.key === " " || e.key === "Enter") && !e.repeat) start(e); });
  btn.addEventListener("keyup", e => { if (e.key === " " || e.key === "Enter") cancel(); });
  btn.addEventListener("click", e => e.preventDefault());
}
export function tabsIndicator(tabs: HTMLElement | null) {
  if (!tabs) return;
  let ind = $(".tab-ind", tabs);
  if (!ind) { ind = document.createElement("span"); ind.className = "tab-ind"; tabs.prepend(ind); }
  const on = $<HTMLElement>('button[aria-selected="true"]', tabs);
  if (!on) return;
  ind.style.width = on.offsetWidth + "px";
  ind.style.transform = `translateX(${on.offsetLeft}px)`;
}
/** Element-level morph inside one panel (View Transition with the root group switched off). */
export function vtLocal(apply: () => void): Promise<void> {
  const d = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
  if (!d.startViewTransition || reduced()) { apply(); return Promise.resolve(); }
  document.documentElement.classList.add("vt-local");
  return d.startViewTransition(apply).finished.catch(() => {}).finally(() => document.documentElement.classList.remove("vt-local"));
}
export const hhmm = (x: number) => `${String(Math.floor(x)).padStart(2, "0")}:${String(Math.round((x % 1) * 60)).padStart(2, "0")}`;
