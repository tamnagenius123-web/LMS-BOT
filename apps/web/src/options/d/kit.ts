// Option D 「놀이터」 — UI kit ported from trial D js/core.js (icons, anim, reel, beat, roundedPath, draw, toast)
// and its source/status helpers. Motion goes through core/motion.ts, so reduced motion (system or the in-app
// 모션 줄이기 toggle) softens every animation to a short fade; nothing here reads or writes app state.
import { animate, EASE, isReduced, SPRING, type AnimOptions } from "../../core/motion.js";
import type { CourseStatus, CourseView, InboxItemView, ItemKind, RunView, Source, Span, ViewModel } from "../../core/types.js";

let ROOT: HTMLElement = document.body;
export const setRoot = (el: HTMLElement) => { ROOT = el; };
export const root = () => ROOT;

export function $<T extends Element = HTMLElement>(sel: string, el: ParentNode = ROOT): T | null { return el.querySelector<T>(sel); }
export function $$<T extends Element = HTMLElement>(sel: string, el: ParentNode = ROOT): T[] { return [...el.querySelectorAll<T>(sel)]; }
/** For elements this option rendered itself; a miss is a bug in option d. */
export function must<T extends Element = HTMLElement>(sel: string, el: ParentNode = ROOT): T {
  const found = el.querySelector<T>(sel);
  if (!found) throw new Error("option d: missing " + sel);
  return found;
}
export function closest<T extends Element = HTMLElement>(e: Event, sel: string): T | null {
  const t = e.target;
  return t instanceof Element ? t.closest<T>(sel) : null;
}
/** Enter on a focused control already means "press this control" (a 거절 button rejects, a ✕ rejects one step):
 *  a view-wide Enter shortcut such as 모두 수락 must leave it to the control's own click. */
export const enterActivates = (t: EventTarget | null) =>
  t instanceof Element && !!t.closest("button, a[href], summary, select, [role='button'], [role='slider'], [role='option'], [role='checkbox'], [role='tab'], [role='menuitem']");
export function h(html: string): HTMLElement {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  const el = t.content.firstElementChild;
  if (!(el instanceof HTMLElement)) throw new Error("option d: template produced no element");
  return el;
}
export const esc = (s: string | number | null | undefined) => String(s ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] ?? ch));
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const reduced = () => isReduced();

/** Disposer for everything a mount adds outside its own subtree: listeners, timers, frames. */
export class Life {
  private offs: (() => void)[] = [];
  /** Adds a listener that dispose() removes. The handler names the event type it expects (MouseEvent, KeyboardEvent…). */
  on<E extends Event = Event>(t: EventTarget, type: string, fn: (e: E) => void, o?: AddEventListenerOptions | boolean): void {
    const l = fn as unknown as EventListener;
    t.addEventListener(type, l, o);
    this.offs.push(() => t.removeEventListener(type, l, o));
  }
  timeout(fn: () => void, ms: number): number { const id = window.setTimeout(fn, ms); this.offs.push(() => clearTimeout(id)); return id; }
  interval(fn: () => void, ms: number): number { const id = window.setInterval(fn, ms); this.offs.push(() => clearInterval(id)); return id; }
  add(off: () => void) { this.offs.push(off); }
  dispose() { for (const off of this.offs.splice(0).reverse()) { try { off(); } catch { /* already gone */ } } }
}
export const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

// ---------- motion (trial L.E / L.anim on top of the shared tokens) ----------
export const E = {
  out: EASE.out, in: EASE.out, io: "cubic-bezier(0.2, 0, 0, 1)", sheet: EASE.sheet,
  reveal: "cubic-bezier(0.76, 0, 0.24, 1)", settle: SPRING.settle.easing, snap: SPRING.snap.easing, success: SPRING.snap.easing,
} as const;
export interface AnimO { duration?: number; delay?: number; easing?: string; fill?: FillMode }
export function anim(el: Element | null | undefined, kf: Keyframe[], o: AnimO = {}): Animation | null {
  const opts: AnimOptions = { duration: o.duration ?? 280, easing: o.easing ?? E.out, delay: o.delay ?? 0, fill: o.fill ?? "both" };
  return animate(el, kf, opts);
}
export const done = (a: Animation | null | undefined): Promise<void> => a ? a.finished.then(() => undefined, () => undefined) : Promise.resolve();
export const stagger = (i: number, step = 40, cap = 400) => Math.min(i * step, cap);
/** FLIP: measure, mutate, invert, play. Reduced motion: no travel. */
export function flip(els: Element[], mutate: () => void, o: { dur?: number; step?: number; easing?: string } = {}) {
  const first = new Map(els.map(e => [e, e.getBoundingClientRect()]));
  mutate();
  if (reduced()) return;
  els.forEach((e, i) => {
    if (!e.isConnected) return;
    const a = first.get(e), b = e.getBoundingClientRect();
    if (!a) return;
    const dx = a.left - b.left, dy = a.top - b.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    e.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: o.dur ?? 280, easing: o.easing ?? E.io, delay: (o.step ?? 0) * i });
  });
}
/** Orthogonal connector with rounded corners (motion demo.js:60). */
export function roundedPath(pts: [number, number][], r = 10): string {
  const p0 = pts[0];
  if (!p0) return "";
  let d = `M${p0[0]},${p0[1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    if (!a || !b || !c) continue;
    const [x0, y0] = a, [x1, y1] = b, [x2, y2] = c;
    const d1 = Math.hypot(x1 - x0, y1 - y0) || 1, d2 = Math.hypot(x2 - x1, y2 - y1) || 1, rr = Math.min(r, d1 / 2, d2 / 2);
    const ax = x1 + ((x0 - x1) / d1) * rr, ay = y1 + ((y0 - y1) / d1) * rr, bx = x1 + ((x2 - x1) / d2) * rr, by = y1 + ((y2 - y1) / d2) * rr;
    d += ` L${ax},${ay} Q${x1},${y1} ${bx},${by}`;
  }
  const e = pts[pts.length - 1];
  return e ? d + ` L${e[0]},${e[1]}` : d;
}
/** Stroke draw by dash offset. */
export function draw(path: SVGPathElement | null, dur = 420, delay = 0): Animation | null {
  if (!path) return null;
  const len = path.getTotalLength();
  if (reduced()) { path.style.strokeDasharray = ""; return null; }
  path.style.strokeDasharray = String(len);
  const a = path.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: dur, delay, easing: E.out, fill: "both" });
  a.onfinish = () => { path.style.strokeDasharray = ""; a.cancel(); };
  return a;
}
export function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/** Odometer: per-digit reel with an optional DANC squash as a digit lands (type system D, motion hint 3). */
export function reel(el: HTMLElement | null, to: string | number, o: { dur?: number; delay?: number; squash?: boolean } = {}) {
  if (!el) return;
  const from = (el.dataset.v ?? el.textContent ?? "").trim(), target = String(to);
  el.dataset.v = target;
  if (reduced() || from === target) { el.textContent = target; return; }
  el.textContent = "";
  const n = Math.max(from.length, target.length), F = from.padStart(n), T = target.padStart(n);
  for (let i = 0; i < n; i++) {
    const f = F[i] ?? " ", t = T[i] ?? " ";
    if (f === t) { el.append(t); continue; }
    const box = document.createElement("span");
    box.style.cssText = "display:inline-block;position:relative;clip-path:inset(-0.24em -0.1em -0.26em -0.1em);";
    const nw = document.createElement("span"); nw.textContent = t; nw.style.display = "inline-block";
    const old = document.createElement("span"); old.textContent = f; old.style.cssText = "position:absolute;left:0;top:0;";
    box.append(nw, old); el.append(box);
    const k = n - 1 - i, oo: KeyframeAnimationOptions = { duration: o.dur ?? 520, delay: (o.delay ?? 0) + k * 28, easing: E.out, fill: "both" };
    old.animate([{ transform: "translateY(0)" }, { transform: "translateY(-130%)" }], oo);
    const a = nw.animate([{ transform: "translateY(130%)" }, { transform: "translateY(0)" }], oo);
    if (o.squash) nw.animate([{ fontVariationSettings: '"DANC" 100' }, { fontVariationSettings: '"DANC" 84', offset: 0.5 }, { fontVariationSettings: '"DANC" 100' }],
      { duration: 300, delay: Number(oo.delay) + Number(oo.duration) * 0.55, easing: "ease-in-out" });
    a.onfinish = () => { if (el.dataset.v === target) el.textContent = target; };
  }
}
/** Beat drop: DANC wave 72 → 100 → 45 → 72 per glyph inside frozen glyph boxes (type system D motion 1). */
export function splitGlyphs(el: HTMLElement): HTMLElement[] {
  if (el.dataset.split) return $$<HTMLElement>(".g", el);
  el.setAttribute("aria-label", el.textContent ?? ""); el.dataset.split = "1"; el.classList.add("beat");
  const out: HTMLElement[] = [];
  const walk = (node: Node) => {
    [...node.childNodes].forEach(n => {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        for (const ch of n.textContent ?? "") { const g = document.createElement("span"); g.className = "g"; g.setAttribute("aria-hidden", "true"); g.textContent = ch; frag.appendChild(g); out.push(g); }
        node.replaceChild(frag, n);
      } else if (n.nodeType === 1) walk(n);
    });
  };
  walk(el);
  out.forEach(g => { g.style.width = g.getBoundingClientRect().width + "px"; });
  return out;
}
const beating = new WeakSet<HTMLElement>();
export function beat(el: HTMLElement | null, o: { rest?: number; delay?: number } = {}): number {
  if (!el || reduced() || beating.has(el)) return 0;
  const rest = o.rest ?? 72, gs = splitGlyphs(el);
  beating.add(el);
  gs.forEach((g, i) => {
    if ((g.textContent ?? "").trim() === "") return;
    g.animate([
      { fontVariationSettings: `"DANC" ${rest}`, transform: "translateY(0)" },
      { fontVariationSettings: '"DANC" 100', transform: "translateY(-6%)", offset: 0.35 },
      { fontVariationSettings: '"DANC" 45', transform: "translateY(2%)", offset: 0.7 },
      { fontVariationSettings: `"DANC" ${rest}`, transform: "translateY(0)" }],
    { duration: 520, delay: (o.delay ?? 0) + i * 45, easing: "ease-in-out" });
  });
  const total = (o.delay ?? 0) + gs.length * 45 + 520;
  setTimeout(() => beating.delete(el), total);
  return total;
}
/** Agent travel time grows with distance, capped at the 800 ms agent budget. */
export function distanceScale(px: number): number {
  const t: [number, number][] = [[50, 0.8], [100, 1], [200, 1.3], [300, 1.5], [400, 1.6]];
  if (px <= 50) return 0.8;
  for (let i = 1; i < t.length; i++) {
    const a = t[i - 1], b = t[i];
    if (a && b && px <= b[0]) return a[1] + ((px - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
  }
  return 1.6;
}

// ---------- icons (one set, 1.5px stroke, 14/16/20px) ----------
const P: Record<string, string> = {
  plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', check: '<path d="m5 12.5 4.2 4.2L19 7"/>',
  lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  alert: '<path d="M12 4 21 19.5H3z"/><path d="M12 10v4M12 17h.01"/>', retry: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4.2h-4.2"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z"/>', pause: '<path d="M8.5 5.5v13M15.5 5.5v13"/>', star: '<path d="m12 4 2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z"/>',
  board: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><rect x="6.5" y="7.5" width="5" height="4" rx="1"/><path d="M14 9h3.5M14 12.5h3.5M6.5 15.5h11"/>',
  note: '<path d="M6.5 3.5h8l4 4v12a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z"/><path d="M14.5 3.5v4h4M8.5 12h7M8.5 15.5h5"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>', eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  done: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.2 2.4 2.4 4.6-4.8"/>', ext: '<path d="M14 4.5h5.5V10M19.5 4.5 11 13M17 14v4.5a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1H10"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', spin: '<path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5"/>', queue: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12h7"/>',
  film: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="m10 9.5 4.5 2.5-4.5 2.5z"/>', link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>',
  sticky: '<path d="M5 4.5h14v9.5l-5.5 5.5H5z"/><path d="M13.5 19.5V14H19"/>', text: '<path d="M5 6.5V5h14v1.5M12 5v14M9.5 19h5"/>', arrow: '<path d="M5 19 19 5M10 5h9v9"/>',
  frame: '<path d="M7 3.5v17M17 3.5v17M3.5 7h17M3.5 17h17"/>', hand: '<path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V12M11 11V5a1.5 1.5 0 0 1 3 0v6M14 11V6.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-.5a6 6 0 0 1-4.9-2.6L3.9 15a1.5 1.5 0 0 1 2.4-1.8L8 15"/>',
  pointer: '<path d="M5.5 4 18 10.5l-5.2 1.7-2.3 5.3z"/>', grip: '<circle cx="9" cy="7" r=".9"/><circle cx="15" cy="7" r=".9"/><circle cx="9" cy="12" r=".9"/><circle cx="15" cy="12" r=".9"/><circle cx="9" cy="17" r=".9"/><circle cx="15" cy="17" r=".9"/>',
  undo: '<path d="M9 14 4.5 9.5 9 5"/><path d="M4.5 9.5H14a5.5 5.5 0 0 1 0 11h-2"/>', chev: '<path d="m9 6 6 6-6 6"/>', chevd: '<path d="m6 9 6 6 6-6"/>',
  zin: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2M8.5 11h5M11 8.5v5"/>', zout: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2M8.5 11h5"/>',
  share: '<path d="M12 15V4M8 8l4-4 4 4M5 13v5.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V13"/>', sum: '<path d="M5 6.5h14M5 12h9M5 17.5h11"/>',
  group: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><path d="M14 17h6M17 14v6"/>',
  quiz: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.5a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2-2.4 3.6M12 17h.01"/>',
  book: '<path d="M4.5 5.5a2 2 0 0 1 2-2H19v14H6.5a2 2 0 0 0-2 2z"/><path d="M4.5 19.5a2 2 0 0 0 2 2H19v-4"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>', trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
  shield: '<path d="M12 3.5 19 6v5.5c0 4.4-3 7.7-7 9-4-1.3-7-4.6-7-9V6z"/>', home: '<path d="M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19z"/>',
  send: '<path d="M5 12h13M13 6l6 6-6 6"/>', search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>', h: '<path d="M6 5v14M18 5v14M6 12h12"/>',
  todo: '<rect x="4.5" y="4.5" width="15" height="15" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/>', quote: '<path d="M7 7h4v4c0 3-1.5 5-4 6M14 7h4v4c0 3-1.5 5-4 6"/>',
  toggle: '<path d="m9 6 6 6-6 6"/>', math: '<path d="M4.5 12h4l2.5 6.5L16 5h4"/>', callout: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M8 10h8M8 14h5"/>',
  div: '<path d="M4 12h16"/>', moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>', motion: '<path d="M3.5 12c2.5-6 5-6 7.5 0s5 6 7.5 0"/>',
  grad: '<path d="M3 9.5 12 5l9 4.5-9 4.5z"/><path d="M7 11.5v4.2c1.4 1.3 3 1.9 5 1.9s3.6-.6 5-1.9v-4.2"/>', file: '<path d="M6.5 3.5h8l4 4v12a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z"/><path d="M14.5 3.5v4h4"/>',
  rail: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M9.5 4.5v15"/>',
};
export const icon = (n: string, cls = "") => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[n] ?? ""}</svg>`;
export const SUN = `<svg class="i sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path class="rays" d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>`;
export const orb = (cls = "") => `<span class="orb-s ${cls}" aria-hidden="true"></span>`;

// ---------- status ----------
const ST: Record<CourseStatus, { cls: string; glyph: string; spin: boolean }> = {
  collected: { cls: "st-ok", glyph: "done", spin: false }, "awaiting-auth": { cls: "st-auth", glyph: "lock", spin: false },
  failed: { cls: "st-fail", glyph: "x", spin: false }, collecting: { cls: "st-run", glyph: "spin", spin: true },
  verifying: { cls: "st-run", glyph: "spin", spin: true }, queued: { cls: "st-wait", glyph: "queue", spin: false },
  "awaiting-budget": { cls: "st-wait", glyph: "clock", spin: false },
};
export function stChip(c: Pick<CourseView, "status" | "statusWord">, word?: string): string {
  const s = ST[c.status];
  return `<span class="chip ${s.cls} ${s.spin ? "spinning" : ""}" data-st="${c.status}">${icon(s.glyph)}<span>${esc(word ?? c.statusWord)}</span></span>`;
}
/** Live: a run ratio worth printing beside the verdict — the measured 'n/t' of a stored round (core's RunView.round).
 *  Without a round it is '모름' (or '—' with no courses), which the verdict already says, so it prints nothing rather
 *  than a second 모름. */
export const measuredRatio = (run: RunView) => run.round ? run.ratio : "";
/** Live: the timetable's course count as core allows it (LIVE.md §3 과목 수): 'N과목' only while
 *  availability.courses is ok; a stored timetable with no course is '과목 없음', still reading '시간표 확인 중', and no
 *  timetable yet (disconnected, awaiting_collection, not readable) '과목 모름' — never a counted 0. */
export function liveCourseCount(m: Pick<ViewModel, "availability" | "courses">): string {
  const st = m.availability.courses.state;
  return st === "ok" ? `${m.courses.length}과목` : st === "empty" ? "과목 없음" : st === "loading" ? "시간표 확인 중" : "과목 모름";
}
export const STATUS_ORDER: Record<CourseStatus, number> = { "awaiting-auth": 0, "awaiting-budget": 1, failed: 2, verifying: 3, collecting: 3, queued: 4, collected: 5 };
/** Trial D's kind tokens: 휴강 cancel · 영상에서만 video · 마감 due · 복습 draft · 공지 notice. */
export const KIND: Record<ItemKind, { k: string; ic: string; word: string }> = {
  휴강: { k: "cancel", ic: "x", word: "휴강" }, 영상에서만: { k: "video", ic: "film", word: "영상에서만" },
  마감: { k: "due", ic: "clock", word: "마감" }, 복습: { k: "draft", ic: "note", word: "복습 초안" }, 공지: { k: "notice", ic: "note", word: "공지" },
};
export const kindWord = (it: Pick<InboxItemView, "kind" | "dday">) => it.kind === "마감" && it.dday ? `마감 ${it.dday}` : KIND[it.kind].word;

// ---------- sources: the 원문 line the judgement rests on ----------
/** The line of `body` that holds `span`, split around it (falls back to the first line). */
export function lineAround(body: string, span: Span | null): { before: string; mark: string; after: string } {
  if (!span) { const first = body.split("\n").find(l => l.trim()) ?? body; return { before: first, mark: "", after: "" }; }
  const ls = body.lastIndexOf("\n", span.start - 1) + 1, leRaw = body.indexOf("\n", span.end), le = leRaw < 0 ? body.length : leRaw;
  return { before: body.slice(ls, span.start), mark: body.slice(span.start, span.end), after: body.slice(span.end, le) };
}
const stripTc = (s: string) => s.replace(/^\[\d+:\d+\]\s*/, "");
/** Quote HTML for a source: the highlighted line, the mark kept in place. */
export function quoteHtml(source: Source, span: Span | null = source.highlight): string {
  const p = lineAround(source.body, span);
  return `${esc(stripTc(p.before))}${p.mark ? `<mark>${esc(p.mark)}</mark>` : ""}${esc(p.after)}`;
}
export function materialQuote(body: string, start: number, end: number): string {
  const p = lineAround(body, { start, end });
  return `${esc(p.before)}<mark>${esc(p.mark)}</mark>${esc(p.after)}`;
}
/** "LMS 공지 · 12/01 09:10 · rev 2" → the trial's locked 원문 line with a 본문 확인 button. */
export function srcLine(label: string, ref: string | null, o: { noK?: boolean; open?: string } = {}): string {
  const parts = label.replace(/^원문 · /, "").split(" · ").filter(Boolean);
  return `<div class="src">${o.noK ? "" : '<span class="src-k">원문</span>'}${parts.map((x, i) => `${i ? '<span class="sep">·</span>' : ""}<span class="nowrap">${esc(x)}</span>`).join("")}${ref ? `<span class="sep">·</span><button type="button" ${ref}>${esc(o.open ?? "본문 확인")}</button>` : ""}</div>`;
}
export const srcRef = (sourceId: string) => `data-src="${esc(sourceId)}"`;
export const cc = (c: Pick<CourseView, "swatch"> | undefined) => `c-${c?.swatch ?? "lemon"}`;
export const hm = (h: number) => `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
export const toHours = (t: string) => { const [a, b] = t.split(":"); return Number(a ?? 0) + Number(b ?? 0) / 60; };

// ---------- toast ----------
export interface ToastO { action?: string; key?: string; onAction?: () => void; ms?: number; orb?: boolean }
export function toast(msg: string, o: ToastO = {}): () => void {
  const host = $("#d-toasts");
  if (!host) return () => undefined;
  const t = h(`<div class="toast">${o.orb ? orb() : ""}<span class="tx">${msg}</span>${o.action ? `<button type="button" class="btn sm">${esc(o.action)}${o.key ? ` <kbd>${esc(o.key)}</kbd>` : ""}</button>` : ""}</div>`);
  host.appendChild(t);
  anim(t, [{ opacity: 0, transform: "translateY(14px) scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 350, easing: E.sheet });
  let gone = false;
  const close = () => {
    if (gone) return; gone = true;
    const a = anim(t, [{ opacity: 1 }, { opacity: 0, transform: "translateY(8px)" }], { duration: 200 });
    void done(a).then(() => t.remove());
  };
  const btn = t.querySelector("button");
  if (btn && o.onAction) { const run = o.onAction; btn.addEventListener("click", () => { run(); close(); }); }
  setTimeout(close, o.ms ?? 4200);
  return close;
}
