// Motion tokens and helpers shared by every option (research brief, v3/research/builder_brief.txt):
// ease-out cubic-bezier(0.23,1,0.32,1); press 100–160ms at scale .97; popover 150–250ms; sheet 500ms
// cubic-bezier(0.32,0.72,0,1); exits ease-out at ~70% of the entrance; drag springs bounce ≤ 0.15 over
// 0.3–0.45s; stagger 30–80ms with the total under 500ms. Agent motion the student watches may take up to
// 800ms but never blocks input. Reduced motion means fewer and softer, not zero: transforms drop,
// fades stay (≤150ms), loops stop. The in-app 모션 줄이기 toggle sets html[data-motion="reduced"].
import type { MotionPref } from "./types.js";

export const EASE = {
  out: "cubic-bezier(0.23, 1, 0.32, 1)",
  inOut: "cubic-bezier(0.77, 0, 0.175, 1)",
  sheet: "cubic-bezier(0.32, 0.72, 0, 1)",
  linear: "linear",
} as const;
export const DUR = {
  hover: 100, press: 120, quick: 160, popover: 200, card: 280, panel: 350,
  page: 420, sheet: 500, reveal: 720, agent: 800, hold: 900, reducedFade: 150,
} as const;
export const PRESS_SCALE = 0.97;
export const EXIT_RATIO = 0.7;
export const STAGGER = { step: 40, cap: 460 } as const;

export interface Spring { easing: string; duration: number; bounce: number }
/** A damped spring sampled into CSS linear(). bounce = 1 − damping ratio, capped at 0.15. */
export function spring(bounce: number, duration: number, samples = 40): Spring {
  const b = Math.max(0, Math.min(0.15, bounce)), zeta = 1 - b;
  const omega = b === 0 ? 9.23 / (duration / 1000) : Math.log(1000) / (zeta * duration / 1000);
  const wd = omega * Math.sqrt(Math.max(0, 1 - zeta * zeta));
  const points: string[] = [];
  for (let i = 0; i <= samples; i++) {
    const t = (i / samples) * duration / 1000;
    const x = b === 0 ? 1 - (1 + omega * t) * Math.exp(-omega * t)
      : 1 - Math.exp(-zeta * omega * t) * (Math.cos(wd * t) + (zeta * omega / wd) * Math.sin(wd * t));
    points.push(i === samples ? "1" : String(Math.round(x * 10000) / 10000));
  }
  return { easing: `linear(${points.join(", ")})`, duration, bounce: b };
}
export const SPRING = { settle: spring(0.12, 420), snap: spring(0.15, 380), drag: spring(0.1, 320) } as const;

export const staggerDelay = (i: number, step: number = STAGGER.step) => Math.min(i * step, STAGGER.cap);
export const exitDuration = (enterMs: number) => Math.round(enterMs * EXIT_RATIO);

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}
export function isReduced(): boolean {
  return typeof document !== "undefined" && document.documentElement.dataset.motion === "reduced";
}
/** The in-app toggle wins when set to reduced; "system" follows the OS. */
export function applyMotion(pref: MotionPref): boolean {
  const reduced = pref === "reduced" || prefersReducedMotion();
  if (reduced) document.documentElement.dataset.motion = "reduced";
  else delete document.documentElement.dataset.motion;
  return reduced;
}

const TRAVEL = new Set(["transform", "translate", "rotate", "scale", "clipPath", "offset", "filter"]);
/** Reduced motion keeps meaning (opacity) and drops travel; durations shrink to a short fade. */
export function soften(keyframes: Keyframe[]): Keyframe[] | null {
  const out = keyframes.map(k => Object.fromEntries(Object.entries(k).filter(([prop]) => !TRAVEL.has(prop))) as Keyframe);
  return out.some(k => "opacity" in k) ? out : null;
}
export interface AnimOptions { duration?: number; easing?: string; delay?: number; fill?: FillMode; pseudoElement?: string }
/** WAAPI with the shared defaults. Returns null when nothing should play (missing element, or reduced with no fade). */
export function animate(el: Element | null | undefined, keyframes: Keyframe[], o: AnimOptions = {}): Animation | null {
  if (!el || typeof el.animate !== "function") return null;
  const base: KeyframeAnimationOptions = { duration: o.duration ?? DUR.card, easing: o.easing ?? EASE.out, delay: o.delay ?? 0, fill: o.fill ?? "both" };
  if (o.pseudoElement) base.pseudoElement = o.pseudoElement;
  if (!isReduced()) return el.animate(keyframes, base);
  const soft = soften(keyframes);
  return soft ? el.animate(soft, { ...base, duration: Math.min(Number(base.duration), DUR.reducedFade), delay: 0, easing: EASE.linear }) : null;
}
/** Exits run ease-out at 70% of the entrance (owner decision: exits ease-out). */
export function exit(el: Element | null | undefined, keyframes: Keyframe[], enterMs: number = DUR.card): Animation | null {
  return animate(el, keyframes, { duration: exitDuration(enterMs), easing: EASE.out });
}
export const finished = (a: Animation | null | undefined): Promise<void> => a ? a.finished.then(() => undefined, () => undefined) : Promise.resolve();

/** FLIP: measure, mutate, play the inverse. Reduced motion turns travel into a short fade. */
export function flip(els: HTMLElement[], mutate: () => void, o: { duration?: number; easing?: string; step?: number; scale?: boolean } = {}): Promise<void> {
  const first = new Map(els.map(e => [e, e.getBoundingClientRect()]));
  mutate();
  return Promise.all(els.filter(e => e.isConnected).map((e, i) => {
    const f = first.get(e)!, l = e.getBoundingClientRect();
    const dx = f.left - l.left, dy = f.top - l.top;
    const sx = o.scale ? f.width / (l.width || 1) : 1, sy = o.scale ? f.height / (l.height || 1) : 1;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01) return Promise.resolve();
    if (isReduced()) return finished(e.animate([{ opacity: 0.5 }, { opacity: 1 }], { duration: 120 }));
    return finished(e.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, transformOrigin: "0 0" }, { transform: "none", transformOrigin: "0 0" }],
      { duration: o.duration ?? DUR.card, easing: o.easing ?? EASE.out, delay: staggerDelay(i, o.step ?? 0) }));
  })).then(() => undefined);
}

/** Custom properties injected once by core, so option CSS can use var(--lms-…). */
export function cssTokens(): string {
  return `:root{--lms-ease-out:${EASE.out};--lms-ease-in-out:${EASE.inOut};--lms-ease-sheet:${EASE.sheet};`
    + `--lms-dur-hover:${DUR.hover}ms;--lms-dur-press:${DUR.press}ms;--lms-dur-quick:${DUR.quick}ms;--lms-dur-popover:${DUR.popover}ms;`
    + `--lms-dur-card:${DUR.card}ms;--lms-dur-panel:${DUR.panel}ms;--lms-dur-page:${DUR.page}ms;--lms-dur-sheet:${DUR.sheet}ms;`
    + `--lms-dur-reveal:${DUR.reveal}ms;--lms-dur-agent:${DUR.agent}ms;--lms-dur-hold:${DUR.hold}ms;--lms-dur-reduced-fade:${DUR.reducedFade}ms;--lms-press-scale:${PRESS_SCALE};`
    + `--lms-spring-settle:${SPRING.settle.easing};--lms-spring-settle-dur:${SPRING.settle.duration}ms;`
    + `--lms-spring-snap:${SPRING.snap.easing};--lms-spring-snap-dur:${SPRING.snap.duration}ms;`
    + `--lms-stagger:${STAGGER.step}ms;--lms-stagger-cap:${STAGGER.cap}ms}`;
}
