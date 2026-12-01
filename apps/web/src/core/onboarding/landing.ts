// DP03.3 U5: 05, the landing (docs/design/ui/v3/ONBOARDING.md §10 '05 착지', '건너뛰기·나중에·재개·다시 보기').
// When the record is done the stage gives way to the option's real 오늘:
// 1. the examples leave first (each example cell fades up and out, 50 ms apart);
// 2. today is uncovered (html[data-lms-onb] goes, #app is no longer inert) and the stage turns see-through;
// 3. each option region ([data-lms-region]) that has a stage cell of the same name comes from that cell's place —
//    translate only, fading in — while the stage fades out and leaves (the borrowed section goes home);
// 4. the mascot flies, as a copy ([data-lms-mascot-flight]), from the stage to the option's own (the agent region's),
//    which stays unseen until it lands: one mascot on screen throughout;
// 5. landing A: the real course chips (.cchip[data-course]) come in one by one — the first real thing, not progress.
// Then a small dock says where the student stands (A 이제 내 '오늘'이에요 · B 아직 아무것도 읽지 않았어요 · C 여기부터는
// 예시 워크스페이스예요 · 나중에) and offers [설명 접고 시작] [이 화면 둘러보기 · n곳]: the tour outlines one region at a
// time (needs → strip → inbox), its words in the dock, never over the region, moved on only by the student.
// Reduced motion, or a landing drawn after a reload: the end state at once.
// The live today's example slot ([data-lms-slot="example"]) is core's too (guard): after 나중에 or 건너뛰기, while the
// student is signed out, it holds one example proof card at rest under '예시 · 연결하면 이렇게 보여요' with three real
// buttons; once a connection exists on this page it is emptied and never refilled.
import { LIVE_CAPABILITIES, livePhase } from "../live-model.js";
import { animate, EASE, finished, isReduced } from "../motion.js";
import { gateView, type GateStep, type GateView } from "./flow.js";
import { createProofCard } from "./stage-arrive.js";
import { flyArc } from "./stage-beats.js";
import { createStageMotion } from "./stage.js";
import type { ConnectionSubmission, DataSource, LivePhase, LiveSource, OnboardingRecord, RegionName } from "../types.js";

// ---------- DOM-free ----------
/** A: verified. B: this page's submit could not be verified (what every real connect gets today) or a stored unverified
 *  connection. C: the preview. later: 나중에 연결, 건너뛰기, a refused attempt — nothing was read. */
export type LandingKind = "verified" | "unverified" | "preview" | "later";
export function landingKind(i: { mode: DataSource; phase: LivePhase | null; answer: ConnectionSubmission["answer"] }): LandingKind {
  if (i.mode === "preview") return "preview";
  if (i.phase === "verified") return "verified";
  if (i.phase === "unverified") return "unverified";
  const a = i.answer;
  if (a && a.state !== "failed" && a.state !== "needs_user_action" && a.verification.status === "unavailable") return "unverified";
  return "later";
}

export const LANDING = {
  /** The dock's first line while the examples leave, once a connection was tried (A, B): what stays is the student's own.
   *  Not after 나중에 (the live today's example slot holds one example) nor in the preview (everything is example). */
  cleared: "예시는 모두 치웠어요",
  verified: { title: "이제 내 '오늘'이에요" },
  unverified: { title: "아직 아무것도 읽지 않았어요", desc: "학교 로그인을 확인할 수 있게 되면 맨 위 '필요해요'에서 이어서 할 수 있어요." },
  preview: { title: "여기부터는 예시 워크스페이스예요", desc: "과목·공지는 모두 예시예요. 실제 연결은 일반 주소에서 해요." },
  later: { title: "연결은 나중에 해도 돼요", desc: "연결하기 전에는 아무것도 읽지 않아요. 맨 위 '필요해요'나 설정에서 언제든 연결할 수 있어요." },
  fold: "설명 접고 시작",
  tour: "이 화면 둘러보기",
  next: "다음",
  last: "다 봤어요",
  tourKick: "둘러보기",
  dockLabel: "처음 안내 마무리",
  slot: {
    chip: "예시 · 연결하면 이렇게 보여요",
    connect: "학교 계정 연결",
    paste: "공지 하나 붙여 넣어 보기 · 간이 판독",
    replay: "예시 다시 보기",
    note: "간이 판독 · 에이전트 판단 아님 · 붙여 넣은 공지는 이 브라우저에만 저장돼요",
  },
} as const;

/** The tour's stops, in order; its words go in the dock, never over the region. */
export const TOUR: readonly { region: RegionName; name: string; text: string }[] = [
  { region: "needs", name: "필요해요", text: "지금 내가 할 일이 있을 때만 여기 하나 떠요" },
  { region: "strip", name: "과목", text: "시간표에서 찾은 과목이에요. 못 읽은 건 0이 아니라 '모름'이에요" },
  { region: "inbox", name: "새로 온 것", text: "공지·과제를 본문까지 읽으면 여기 쌓여요" },
];
export function tourStops(has: (r: RegionName) => boolean): (typeof TOUR)[number][] { return TOUR.filter(t => has(t.region)).slice(0, 3); }

/** A's receipt: the gate's own steps (a cell is ✓ only on a real answer; ③ says 준비 중 while it cannot read). */
export function receipt(steps: readonly GateStep[]): string {
  return steps.map(s => s.state === "done" ? `${s.label}${s.note && s.note !== "확인됨" ? `(${s.note})` : ""} ✓` : `${s.label} · ${s.note || "모름"}`).join(" · ");
}
export interface LandingWords { kicker: string | null; title: string; desc: string }
export function landingWords(kind: LandingKind, gate: GateView | null): LandingWords {
  const kicker = kind === "verified" || kind === "unverified" ? LANDING.cleared : null;
  if (kind === "verified") return { kicker, title: LANDING.verified.title, desc: gate ? receipt(gate.steps) : "" };
  return { kicker, ...LANDING[kind] };
}

/** Phases that mean a connection exists: the example slot empties for good. (checking and a server that does not answer
 *  are not answers: a submit passes through both on its way back to signed-out.) */
const SPENT: ReadonlySet<LivePhase> = new Set(["verified", "unverified", "rejected", "needs-user", "reauth"]);
function slotSpent(phase: LivePhase | null): boolean { return phase !== null && SPENT.has(phase); }
/** The live today's example slot: after 나중에 / 건너뛰기 (exit later, landed), while signed out, until a connection
 *  existed on this page. */
export function slotShows(i: { mode: DataSource; phase: LivePhase | null; record: OnboardingRecord | null; spent: boolean }): boolean {
  const r = i.record;
  return i.mode === "live" && !i.spent && i.phase === "signed-out" && !!r && r.completed && r.step === "done" && r.exit === "later";
}

/** Every visible string of the landing, the tour and the example slot (the marker check). */
export function landingStrings(): string[] {
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (typeof v === "object" && v !== null) Object.values(v).forEach(walk);
  };
  walk(LANDING); walk(TOUR.map(t => [t.name, t.text]));
  return out;
}

/** The stage's cells and the option region each becomes (00's proof card goes where real notices will be). */
const CELLS: readonly [string, RegionName][] = [
  [".lms-onb-sum", "hero"], [".lms-onb-needs", "needs"], [".lms-onb-inbox", "inbox"], [".lms-onb-arrive .lms-onb-proof", "inbox"],
  [".lms-onb-classes", "classes"], [".lms-onb-deadlines", "deadlines"], [".lms-onb-nav", "nav"],
];
/** ms: the examples leave 50 ms apart (190 each, at most six staggered), today shows at `reveal`; the regions move in 420,
 *  the stage fades 160, the mascot flies 520, the course chips rise 280 each, 40 apart (≤ 460). */
export const LAND = { ghost: 190, ghostStep: 50, ghostCap: 250, reveal: 300, flip: 420, stageOut: 160, mascot: 520, chip: 280, chipStep: 40, chipCap: 460, dock: 280 } as const;

// ---------- the DOM ----------
export interface LandingDeps {
  doc: Document;
  mode: DataSource;
  /** Live: the source (the phase, this page's submit answer). Null in the preview. */
  live: LiveSource | null;
  record(): OnboardingRecord | null;
  announce(message: string): void;
  /** The example slot's buttons: the standalone gate (ctx.ui.openConnect), the paste dialog, the replay. */
  openConnect(from: HTMLElement): void;
  openAdd(): void;
  replay(): void;
}
/** What the stage hands over when it lands. */
export interface LandingSource {
  /** #lms-onboarding[data-mode=stage]: its cells, mascot and examples are read from here. */
  readonly root: HTMLElement;
  /** The gate's last view (A's receipt), if the stage reached it. */
  readonly gate: GateView | null;
  /** The stage's dock says one line while the examples leave. */
  say(line: string): void;
  /** Closes the stage for good: gives the section back, empties the root. */
  leave(): void;
}
export interface Landing {
  /** Lands: `src` null when no stage was drawn (a landing after a reload); `reveal` uncovers today (once). */
  play(src: LandingSource | null, how: { still: boolean }, reveal: () => void): void;
  /** actions.onboarding.tour: the tour, now, on today. */
  tour(): void;
  /** The example slot follows the record and the phase (context.ts calls it with the account guard). */
  guard(): void;
  /** Takes the landing's dock (or the tour) away without writing anything: a replay opens the stage over today. */
  close(): void;
  /** The landing's dock (or the tour) is up. */
  readonly up: boolean;
}

export function createLanding(d: LandingDeps): Landing {
  const { doc } = d;
  const motion = createStageMotion();
  const win = doc.defaultView;
  let layer: HTMLElement | null = null, unbind: (() => void)[] = [], spent = false;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text = ""): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag); e.className = css; if (text) e.textContent = text; return e;
  };
  const shown = (el: Element): boolean => {
    if (el.closest("[hidden]")) return false;
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none";
  };
  /** A cell laid out as display: contents (the 390 workspace) measures by its children. */
  const rectOf = (el: HTMLElement): DOMRect | null => {
    const r = el.getBoundingClientRect();
    if (r.width && r.height) return r;
    const kids = [...el.children].map(c => c.getBoundingClientRect()).filter(k => k.width && k.height);
    if (!kids.length) return null;
    const left = Math.min(...kids.map(k => k.left)), top = Math.min(...kids.map(k => k.top));
    return new DOMRect(left, top, Math.max(...kids.map(k => k.right)) - left, Math.max(...kids.map(k => k.bottom)) - top);
  };
  const region = (name: RegionName): HTMLElement | null => [...doc.querySelectorAll<HTMLElement>(`#app [data-lms-region="${name}"]`)].find(shown) ?? null;
  const phase = (): LivePhase | null => d.live ? livePhase(d.live.snapshot()) : null;
  const kindNow = (): LandingKind => landingKind({ mode: d.mode, phase: phase(), answer: d.live?.connection?.submission()?.answer ?? null });
  function gateNow(): GateView | null {
    if (!d.live) return null;
    const snap = d.live.snapshot();
    return gateView(livePhase(snap), snap.connection, snap.overview, LIVE_CAPABILITIES, { submission: d.live.connection?.submission() ?? null, requested: false });
  }

  // ----- the layer (after #lms-onboarding: the standalone gate sheet may open over it) -----
  function ensureLayer(): HTMLElement {
    if (layer?.isConnected) return layer;
    layer = make("div", "lms-onb-land");
    layer.id = "lms-onb-land";
    const stage = doc.querySelector("#lms-onboarding");
    if (stage) stage.after(layer); else doc.body.append(layer);
    const on = <T extends EventTarget>(t: T | null | undefined, type: string, fn: (e: Event) => void, capture = false) => {
      if (!t) return; t.addEventListener(type, fn, capture); unbind.push(() => t.removeEventListener(type, fn, capture));
    };
    on(layer, "keydown", e => { if ((e as KeyboardEvent).key === "Escape") { e.stopPropagation(); fold(); } });
    on(win, "resize", () => room());
    // The landing belongs to today: another view folds it (the tour's regions are not there).
    on(win, "hashchange", () => { if (!/^#?(today)?$/.test(location.hash)) fold(); });
    return layer;
  }
  function removeLayer(): void {
    unroom();
    follow?.(); follow = null; outline = null;
    motion.clear();
    for (const off of unbind.splice(0)) off();
    layer?.remove(); layer = null;
  }
  /** 설명 접고 시작, the tour's end, Esc, or leaving today: the layer goes (the flow spent the offer when it landed). */
  function fold(): void {
    if (!layer) return;
    const had = layer.contains(doc.activeElement);
    removeLayer();
    if (had) focusToday();
  }
  function focusToday(): void {
    const h = [...doc.querySelectorAll<HTMLElement>("#app h1")].find(x => shown(x));
    if (!h) return;
    if (!h.hasAttribute("tabindex")) h.tabIndex = -1;
    h.focus({ preventScroll: true });
  }

  // ----- the landing's dock -----
  interface Dock { el: HTMLElement; kick: HTMLElement; title: HTMLElement; desc: HTMLElement; acts: HTMLElement }
  let dock: Dock | null = null;

  // The dock floats over today, so today's scrollers keep its height free at their end while it is up: the last of
  // today (an option's 수집 기록, 자료 추가, 내 보드) scrolls clear of it, as the stage's scene does of its own dock.
  // The scrollers are #app's vertical scroll containers at least 40% of the window tall (an option's page pane), and
  // the document when it scrolls or #app has none. Their own padding comes back when the layer goes.
  const roomed = new Map<HTMLElement, string>();
  let roomObs: ResizeObserver | null = null;
  function scrollers(): HTMLElement[] {
    const tall = (win?.innerHeight ?? 0) * 0.4;
    const inApp = [...doc.querySelectorAll<HTMLElement>("#app *")].filter(e => e.clientHeight >= tall && /auto|scroll/.test(getComputedStyle(e).overflowY) && shown(e));
    const top = doc.scrollingElement instanceof HTMLElement ? doc.scrollingElement : null;
    return top && (!inApp.length || top.scrollHeight > top.clientHeight + 1) ? [top, ...inApp] : inApp;
  }
  function room(): void {
    if (!dock?.el.isConnected) return;
    for (const [el, was] of roomed) el.style.paddingBottom = was; // measure from the option's own padding
    // From the window's bottom to the dock's top, by layout (its rise is a transform), and a 16px gap.
    const need = Math.ceil((parseFloat(getComputedStyle(dock.el).bottom) || 0) + dock.el.offsetHeight) + 16;
    const next = scrollers();
    for (const el of [...roomed.keys()]) if (!next.includes(el)) roomed.delete(el);
    for (const el of next) {
      if (!roomed.has(el)) roomed.set(el, el.style.paddingBottom);
      el.style.paddingBottom = `${Math.round((parseFloat(getComputedStyle(el).paddingBottom) || 0) + need)}px`;
    }
  }
  function unroom(): void {
    roomObs?.disconnect(); roomObs = null;
    for (const [el, was] of roomed) el.style.paddingBottom = was;
    roomed.clear();
  }
  function buildDock(): Dock {
    const el = make("div", "lms-onb-landdock");
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", LANDING.dockLabel);
    const kick = make("p", "lms-onb-landdock__kick"), title = make("h2", "lms-onb-landdock__title"), desc = make("p", "lms-onb-landdock__desc");
    title.id = "lms-onb-land-title"; title.tabIndex = -1;
    const text = make("div", "lms-onb-landdock__text");
    text.append(kick, title, desc);
    const acts = make("div", "lms-onb-landdock__acts");
    el.append(text, acts);
    ensureLayer().append(el);
    // its first measure, and every change of its height (the tour's words, a narrower window)
    if (typeof ResizeObserver === "function") { roomObs = new ResizeObserver(() => room()); roomObs.observe(el); }
    watchCover();
    return { el, kick, title, desc, acts };
  }

  // ----- the dock steps aside for what the page opens over it (repair r7 U2) -----
  // The layer sits over the whole page (above #app), so an option's palette, sheet or agent panel opened after the
  // landing came up under the dock, and the dock's buttons stayed clickable behind a modal. While a modal is open
  // outside this layer, or an open agent panel of #app lies over the dock's place, the dock (and the tour's outline)
  // is unseen and inert; it comes back as they go. Focus is never moved: where it goes is the opener's to say.
  let coverFrame = 0;
  const waited = new WeakSet<Animation>();
  const coverSoon = (): void => { if (!coverFrame) coverFrame = requestAnimationFrame(() => { coverFrame = 0; cover(); }); };
  // A panel laid out in the page's flow (option b's agent panel is a third grid column at 1440, repair r9) is told from
  // the page's standing parts by being closed and opened: the complementary landmarks this dock saw closed by their own
  // hidden, aria-hidden or inert since it went up. A sidebar or today's rail is never closed so and never counts: at
  // some widths they meet the dock, and counting them would keep it unseen for as long as today is up.
  const landmarks = (): HTMLElement[] => [...doc.querySelectorAll<HTMLElement>('#app aside, #app [role="complementary"]')];
  let closedSeen = new WeakSet<HTMLElement>();
  function noteClosed(): void {
    for (const e of landmarks()) if (e.hidden || e.inert || e.getAttribute("aria-hidden") === "true") closedSeen.add(e);
  }
  /** Generic signals, no option's own selectors: a visible [aria-modal="true"] or open <dialog> anywhere outside this
   *  layer (a palette, a sheet, core's own dialogs), or a visible <aside> / [role=complementary] of #app, neither
   *  aria-hidden nor inert (an open agent panel), laid out position: fixed or opened while this dock was up, whose box
   *  meets the dock's. A panel still moving in is looked at again when its animations end. */
  function cover(): void {
    const l = layer;
    if (!l || !dock?.el.isConnected) return;
    noteClosed();
    const box = dock.el.getBoundingClientRect();
    const meets = (q: DOMRect) => Math.min(q.right, box.right) - Math.max(q.left, box.left) > 1 && Math.min(q.bottom, box.bottom) - Math.max(q.top, box.top) > 1;
    const modal = [...doc.querySelectorAll<HTMLElement>('[aria-modal="true"], dialog[open]')].some(e => !l.contains(e) && shown(e));
    const panels = landmarks().filter(e => shown(e) && !e.closest('[aria-hidden="true"], [inert]')
      && (getComputedStyle(e).position === "fixed" || closedSeen.has(e)));
    for (const p of panels) for (const a of p.getAnimations()) if (!waited.has(a)) { waited.add(a); void a.finished.then(coverSoon, coverSoon); }
    const on = modal || panels.some(p => meets(p.getBoundingClientRect()));
    if (on === (l.dataset.under !== undefined)) return;
    if (on) l.dataset.under = ""; else delete l.dataset.under;
    l.inert = on;
  }
  /** cover()'s triggers while the dock is up: the page's nodes and the open/hidden/modal state of its parts, the window's
   *  size, a scroll of the document or of any scroller (a panel in the page's flow moves with it while no node changes:
   *  b's sticky agent panel, repair r9b; scroll does not bubble, so it is caught on the way down), and a transition's
   *  end (a panel sliding in). Each goes through coverSoon: one pass a frame however many fire. removeLayer() drops
   *  them with the layer. */
  function watchCover(): void {
    closedSeen = new WeakSet(); // this dock's own: a panel left open before it went up (a tour asked for later) does not count
    noteClosed();
    const obs = new MutationObserver(coverSoon);
    obs.observe(doc.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "open", "class", "inert", "aria-hidden", "aria-modal"] });
    win?.addEventListener("resize", coverSoon);
    doc.addEventListener("scroll", coverSoon, { capture: true, passive: true });
    doc.addEventListener("transitionend", coverSoon, true);
    unbind.push(() => {
      obs.disconnect(); win?.removeEventListener("resize", coverSoon);
      doc.removeEventListener("scroll", coverSoon, true); doc.removeEventListener("transitionend", coverSoon, true);
      if (coverFrame) cancelAnimationFrame(coverFrame);
      coverFrame = 0;
    });
    coverSoon();
  }
  const btn = (label: string, primary: boolean, run: () => void) => {
    const b = make("button", primary ? "lms-onb-btn lms-onb-btn--primary" : "lms-onb-btn lms-onb-btn--quiet", label);
    b.type = "button"; b.addEventListener("click", run);
    return b;
  };
  function paintLanded(w: LandingWords): void {
    dock ??= buildDock();
    dock.el.dataset.mode = "landed";
    dock.kick.textContent = w.kicker ?? ""; dock.kick.hidden = !w.kicker;
    dock.title.textContent = w.title;
    dock.desc.textContent = w.desc; dock.desc.hidden = !w.desc;
    const n = tourStops(r => !!region(r)).length;
    dock.acts.replaceChildren(btn(LANDING.fold, true, fold), ...n ? [btn(`${LANDING.tour} · ${n}곳`, false, startTour)] : []);
  }

  // ----- the tour: one region at a time, the words in the dock -----
  let outline: HTMLElement | null = null, follow: (() => void) | null = null;
  function dropOutline(): void {
    follow?.(); follow = null;
    const o = outline; outline = null;
    if (!o) return;
    const a = animate(o, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: EASE.linear, fill: "forwards" });
    void finished(a).then(() => o.remove());
  }
  function outlineOn(target: HTMLElement): void {
    dropOutline();
    const o = make("div", "lms-onb-outline");
    o.setAttribute("aria-hidden", "true");
    ensureLayer().prepend(o);
    let frame = 0;
    const place = () => {
      frame = 0;
      const r = target.getBoundingClientRect();
      Object.assign(o.style, { left: `${Math.round(r.left - 4)}px`, top: `${Math.round(r.top - 4)}px`, width: `${Math.round(r.width + 8)}px`, height: `${Math.round(r.height + 8)}px` });
    };
    const soon = () => { if (!frame) frame = requestAnimationFrame(place); };
    place();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(soon) : null;
    ro?.observe(target);
    doc.addEventListener("scroll", soon, true); win?.addEventListener("resize", soon);
    follow = () => { ro?.disconnect(); doc.removeEventListener("scroll", soon, true); win?.removeEventListener("resize", soon); if (frame) cancelAnimationFrame(frame); };
    outline = o;
    animate(o, [{ opacity: 0, transform: "scale(.985)" }, { opacity: 1, transform: "none" }], { duration: 200, fill: "backwards" });
  }
  function startTour(): void {
    const stops = tourStops(r => !!region(r));
    if (!stops.length) { fold(); return; }
    dock ??= buildDock();
    dock.el.dataset.mode = "tour";
    let i = 0;
    const show = () => {
      const s = stops[i]!, target = region(s.region);
      if (!target) { if (++i < stops.length) show(); else fold(); return; } // the option repainted it away
      const r = target.getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight - (dock?.el.getBoundingClientRect().height ?? 0) - 24) target.scrollIntoView({ block: "center", behavior: isReduced() ? "auto" : "smooth" });
      outlineOn(target);
      const last = i === stops.length - 1;
      dock!.kick.textContent = `${LANDING.tourKick} ${i + 1}/${stops.length}`; dock!.kick.hidden = false;
      dock!.title.textContent = s.name;
      dock!.desc.textContent = s.text; dock!.desc.hidden = false;
      const had = dock!.acts.contains(doc.activeElement);
      const next = btn(last ? LANDING.last : LANDING.next, true, () => { if (last) fold(); else { i++; show(); } });
      dock!.acts.replaceChildren(next, btn(LANDING.fold, false, fold));
      if (had || i === 0) next.focus({ preventScroll: true });
      d.announce(`${s.name}. ${s.text}`);
    };
    show();
  }

  // ----- the landing itself -----
  function exampleCells(root: HTMLElement): HTMLElement[] {
    const all = [...root.querySelectorAll<HTMLElement>("[data-lms-example], .lms-onb-screen")].filter(shown);
    return all.filter(e => !all.some(o => o !== e && o.contains(e)));
  }
  function play(src: LandingSource | null, how: { still: boolean }, reveal: () => void): void {
    removeLayer(); dock = null;
    const kind = kindNow();
    const words = landingWords(kind, kind === "verified" ? src?.gate ?? gateNow() : null);
    if (!src || how.still || isReduced()) {
      src?.leave();
      reveal();
      paintLanded(words);
      if (dock) animate((dock as Dock).el, [{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: EASE.linear, fill: "backwards" });
      queueMicrotask(focusToday);
      d.announce(words.title);
      return;
    }
    const root = src.root;
    if (words.kicker) src.say(words.kicker);
    // 1. the examples leave first
    exampleCells(root).forEach((e, i) => animate(e, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-6px)" }],
      { duration: LAND.ghost, delay: Math.min(i * LAND.ghostStep, LAND.ghostCap), easing: EASE.out, fill: "forwards" }));
    motion.later(LAND.reveal, () => {
      // 2. measure where the stage's cells and mascot stand, then uncover today under a see-through stage
      const from: [RegionName, DOMRect][] = [];
      for (const [sel, name] of CELLS) {
        const el = root.querySelector<HTMLElement>(sel);
        const r = el && !el.closest("[hidden]") ? rectOf(el) : null;
        if (r && !from.some(([n]) => n === name)) from.push([name, r]);
      }
      const mascot = [...root.querySelectorAll<HTMLElement>("[data-lms-mascot]")].find(shown) ?? null;
      const mFrom = mascot?.getBoundingClientRect() ?? null;
      if (mascot) mascot.style.visibility = "hidden";
      reveal();
      root.dataset.landing = "";
      // 3. the option's regions come from the stage's cells (translate only) and fade in; the stage fades and leaves
      for (const [name, r0] of from) {
        const t = region(name);
        if (!t) continue;
        const r1 = t.getBoundingClientRect();
        motion.play(animate(t, [{ opacity: 0, transform: `translate(${Math.round(r0.left - r1.left)}px, ${Math.round(r0.top - r1.top)}px)` }, { opacity: 1, transform: "none" }],
          { duration: LAND.flip, easing: EASE.out, fill: "backwards" }));
      }
      const out = animate(root, [{ opacity: 1 }, { opacity: 0 }], { duration: LAND.stageOut, easing: EASE.linear, fill: "forwards" });
      void finished(out).then(() => src.leave());
      ensureLayer();
      // 4. the mascot flies to the option's own, which waits unseen until it lands
      const agent = region("agent"), target = (agent && [...agent.querySelectorAll<HTMLElement>("[data-lms-mascot]")].find(shown))
        ?? [...doc.querySelectorAll<HTMLElement>("#app [data-lms-mascot]")].find(shown) ?? null;
      if (mascot instanceof HTMLImageElement && mFrom?.width && target && layer) {
        const to = target.getBoundingClientRect(), copy = mascot.cloneNode() as HTMLImageElement;
        for (const a of ["data-lms-mascot", "data-enter", "class", "style"]) copy.removeAttribute(a);
        copy.dataset.lmsMascotFlight = "";
        motion.play(animate(target, [{ opacity: 0 }, { opacity: 0, offset: 0.96 }, { opacity: 1 }], { duration: LAND.mascot, easing: EASE.linear }));
        flyArc(layer, motion, copy, mFrom, to, { duration: LAND.mascot, lift: 64, scaleTo: to.width / mFrom.width });
      }
      // 5. A: the real course chips, one by one (their arrival, not progress)
      if (kind === "verified") {
        const strip = region("strip");
        const chips = [...(strip ?? doc).querySelectorAll<HTMLElement>(strip ? ".cchip[data-course]" : "#app .cchip[data-course]")].filter(shown);
        chips.forEach((c, i) => motion.play(animate(c, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }],
          { duration: LAND.chip, delay: 80 + Math.min(i * LAND.chipStep, LAND.chipCap), fill: "backwards" })));
      }
      paintLanded(words);
      if (dock) motion.play(animate((dock as Dock).el, [{ opacity: 0, transform: "translateY(16px)" }, { opacity: 1, transform: "none" }], { duration: LAND.dock, delay: 120, easing: EASE.sheet, fill: "backwards" }));
      queueMicrotask(focusToday);
      d.announce(words.title);
    });
  }

  // ----- the live today's example slot -----
  function buildSlot(): HTMLElement {
    const box = make("div", "lms-onb-exslot");
    const head = make("p", "lms-onb-exslot__h");
    head.append(make("span", "lms-onb-ex", LANDING.slot.chip));
    const card = createProofCard(doc, createStageMotion(), { replay: false, play: false }).el;
    const acts = make("div", "lms-onb-exslot__acts");
    const connect = btn(LANDING.slot.connect, true, () => d.openConnect(connect));
    acts.append(connect, btn(LANDING.slot.paste, false, () => d.openAdd()), btn(LANDING.slot.replay, false, () => d.replay()));
    box.append(head, card, acts, make("p", "lms-onb-exslot__note", LANDING.slot.note));
    return box;
  }
  function guard(): void {
    // the option may have redrawn today under the dock (a live answer, an option switch): its scrollers again
    if (layer && dock) room();
    const p = phase();
    if (slotSpent(p)) spent = true;
    const show = slotShows({ mode: d.mode, phase: p, record: d.record(), spent });
    for (const host of doc.querySelectorAll<HTMLElement>('#app [data-lms-slot="example"]')) {
      if (show && !host.querySelector(":scope > .lms-onb-exslot")) host.replaceChildren(buildSlot());
      else if (!show && host.firstChild) host.replaceChildren();
    }
  }

  return {
    play,
    tour() {
      removeLayer(); dock = null;
      // The option is still drawing today (the request came from another view): wait for its regions, up to ~1.2 s.
      let tries = 12;
      const go = () => { if (tourStops(r => !!region(r)).length || --tries <= 0) startTour(); else motion.later(100, go); };
      requestAnimationFrame(go);
    },
    guard,
    close() { removeLayer(); dock = null; },
    get up() { return !!layer; },
  };
}
