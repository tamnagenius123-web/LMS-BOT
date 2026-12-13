// DP03.3 U3: 00 arrive — the first five seconds (docs/design/ui/v3/ONBOARDING.md §10 '00 도착'). What it is, why, and
// what to press, in words and in a working example at once:
// - the slogan (학교 LMS는 에이전트가 읽고, / 너는 고르기만), the mascot (idle-wave, the one on screen), two buttons;
// - what works today, from LIVE_CAPABILITIES (arriveToday): the pitch says what the agent is built to do, this line says
//   what a connection reads now (repair R1: truthfulness, owner decision 3, wins over the spec's wording);
// - every word and both buttons are painted in the first frame; only the proof card moves (repair R6);
// - the proof card (P3's zero-click graft): an example notice whose title says nothing turns, with no input, into the
//   verdict read from its body — 휴강, with the highlighted source span, the struck original title and the source line.
//   It plays once per page lifetime and ends within PROOF's budget; a resume, a replay of the stage or an activation
//   input (stage.ts cut) draws its end state. '↻ 다시 보기' plays it again.
// Every example cell carries [data-lms-example] and a visible '예시' chip; nothing here enters the ViewModel.
import { LIVE_CAPABILITIES } from "../live-model.js";
import { mascotEl } from "../mascot.js";
import { animate, EASE, exit, SPRING } from "../motion.js";
import { EXAMPLE } from "./example.js";
import type { StageCommand } from "./controller.js";
import type { StageMotion } from "./stage.js";
import type { LiveCapabilities, MascotArt } from "../types.js";

export const ARRIVE = {
  mark: "LMS-BOT",
  markDesc: "숭실대 LMS를 대신 읽는 에이전트",
  /** Names what it skips (repair r3 C3): a bare 건너뛰기 at the top corner did not say it leaves the 안내 (not the site). */
  skip: "안내 건너뛰기",
  eyebrow: { chip: "숭실대 LMS", text: "대신 읽어 주는 에이전트" },
  /** Two fixed lines at 1440 (the break sits after the second word group); three at 390. */
  h1: ["학교 LMS는", "에이전트가 읽고,", "너는", "고르기만"],
  sub: { before: "공지·과제·강의 영상을 ", strong: "제목 말고 본문까지", after: " 읽고, 꼭 볼 것만 '오늘' 한 화면에 모아요." },
  /** Three example scenes, then 연결: the dock's bar (1/3 · 2/3 · 3/3 · 연결) counts the same. */
  primary: "예시 3장면 보기 · 그다음 연결",
  secondary: "바로 학교 계정 연결",
  foot: "과제 제출과 날짜 확정은 언제나 직접 해요.",
  replay: "다시 보기",
} as const;

/** What a connection reads today, from LIVE_CAPABILITIES; lecture video has no capability at all (준비 중). */
export function arriveToday(caps: LiveCapabilities): string {
  const now = [caps.timetable ? "내 시간표" : null, caps.notices ? "공지 본문" : null, caps.deadlines ? "마감 날짜 후보" : null].filter((x): x is string => x !== null);
  const later = [caps.timetable ? null : "시간표", caps.notices ? null : "공지 본문", caps.deadlines ? null : "마감", "강의 영상"].filter((x): x is string => x !== null);
  return `${now.length ? `지금 읽을 수 있는 것은 ${now.join("·")}예요` : "지금은 아직 읽을 수 있는 것이 없어요"} · ${later.join("·")}은 준비 중이에요`;
}

/** Every visible string of 00 (the marker check, tests/web-onboarding-controller.test.ts). */
export function arriveStrings(): string[] {
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (typeof v === "object" && v !== null) Object.values(v).forEach(walk);
  };
  walk(ARRIVE);
  out.push(arriveToday(LIVE_CAPABILITIES));
  return out;
}

/** The proof card's timeline, ms from the stage's first frame. Each agent move ≤ 560 ms; the title turns at
 *  `titleTurn`; ↻ appears at `end`. Under reduced motion every delay is ×0.35 (stage.ts) and moves become fades. */
export const PROOF = {
  start: 550, read: 820, verdict: 1240, titleTurn: 1380, end: 1760,
  moves: { sweep: 520, unfold: 280, highlight: 420, stamp: 380, titleOut: 140, titleIn: 260, strike: 240, why: 280, replay: 200 },
} as const;
/** When the last move of the card ends. */
export function proofEnd(): number { return PROOF.end + PROOF.moves.replay; }

// ---------- the proof card ----------
type ProofPhase = "title" | "read" | "verdict" | "end";
export interface ProofCard {
  readonly el: HTMLElement;
  /** Plays the card from its plain title; PROOF.start falls `delay` ms from now (the replay button: at once). */
  play(delay?: number): void;
  /** Draws the end state, now. */
  end(): void;
}
/** One played card per page lifetime: a later 00 (a replay of the stage, a resume) draws the end state. */
let proofPlayed = false;

/** `replay`: the card carries '↻ 다시 보기' (00); `play`: it is about to play, so it starts at its plain title. */
export function createProofCard(doc: Document, motion: StageMotion, opts: { replay: boolean; play: boolean }): ProofCard {
  const n = EXAMPLE.notice;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text = ""): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag); e.className = css; if (text) e.textContent = text; return e;
  };
  const card = make("article", "lms-onb-proof");
  card.dataset.lmsExample = "";
  const sweep = make("span", "lms-onb-proof__sweep");
  sweep.setAttribute("aria-hidden", "true");
  const meta = make("div", "lms-onb-proof__meta");
  const stamp = make("span", "lms-onb-proof__stamp", EXAMPLE.cancelledTag);
  meta.append(make("span", "lms-onb-proof__course", n.course), make("span", "lms-onb-proof__day", n.day), make("span", "lms-onb-tag", n.kind), make("span", "lms-onb-ex", EXAMPLE.chip), stamp);
  let replay: HTMLButtonElement | null = null;
  if (opts.replay) {
    // '↻' is drawn by CSS; the word sits in its own span so 390 can draw the icon alone (repair r3 C4: the card's top
    // row holds it without wrapping) while the button keeps its name.
    replay = make("button", "lms-onb-proof__replay");
    replay.append(make("span", "lms-onb-proof__replayword", ARRIVE.replay));
    replay.setAttribute("aria-label", ARRIVE.replay);
    replay.type = "button";
    replay.addEventListener("click", () => play(0));
    meta.append(replay);
  }
  const title = make("h2", "lms-onb-proof__title", n.title);
  const swap = make("div", "lms-onb-proof__swap");
  const caption = make("p", "lms-onb-proof__caption", n.caption);
  // '원래 제목 · 목요일 수업 안내': the label stays, the old title gets the line (drawn left to right).
  const struck = make("p", "lms-onb-proof__struck");
  struck.append(make("span", "lms-onb-proof__was", n.struck.slice(0, n.struck.length - n.title.length)));
  const old = make("s", "lms-onb-proof__old", n.title);
  const line = make("span", "lms-onb-proof__line");
  line.setAttribute("aria-hidden", "true");
  old.append(line);
  struck.append(old);
  swap.append(caption, struck);
  // The body: one line read from the notice, its verdict span highlighted. Before it is read, a placeholder of the
  // same size stands in (no layout shift: nothing under the card moves while it plays).
  const body = make("blockquote", "lms-onb-proof__body");
  const text = make("p", "lms-onb-proof__text");
  const [pre, post] = n.body[1].split(n.span) as [string, string];
  const mark = make("mark", "lms-onb-proof__mark", n.span);
  text.append(pre, mark, post);
  const skel = make("span", "lms-onb-proof__skel");
  skel.setAttribute("aria-hidden", "true");
  skel.append(make("i", ""), make("i", ""));
  body.append(text, skel);
  const why = make("p", "lms-onb-proof__why", n.judgement);
  const src = make("p", "lms-onb-proof__src", n.source);
  card.append(sweep, meta, title, swap, body, why, src);

  let run = 0, offSettle: (() => void) | null = null;
  const phase = (p: ProofPhase) => { card.dataset.phase = p; };
  const turn = (verdict: boolean) => { title.textContent = verdict ? n.verdictTitle : n.title; };
  const cancelAll = () => { for (const a of card.getAnimations({ subtree: true })) a.cancel(); };
  function end(): void {
    run++;
    offSettle?.(); offSettle = null;
    proofPlayed = true;
    cancelAll();
    phase("end"); turn(true);
  }
  function play(delay = 0): void {
    const my = ++run, M = PROOF.moves;
    proofPlayed = true;
    cancelAll();
    offSettle?.();
    offSettle = motion.settle(end);
    phase("title"); turn(false);
    // PROOF times count from the stage's first frame; `delay` is where PROOF.start falls from now.
    const at = (t: number, fn: () => void) => motion.later(delay + t - PROOF.start, () => { if (my === run) fn(); });
    at(PROOF.start, () => {
      if (motion.reduced) return; // the sweep is travel only: reduced motion drops it, the result still fades in
      motion.play(animate(sweep, [{ opacity: 0, transform: "translateX(-100%)" }, { opacity: 1, offset: 0.25 }, { opacity: 1, offset: 0.75 }, { opacity: 0, transform: "translateX(420%)" }],
        { duration: M.sweep, easing: "cubic-bezier(.45,0,.55,1)", fill: "none" }));
    });
    at(PROOF.read, () => {
      phase("read");
      motion.play(animate(text, [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: M.unfold }));
      motion.play(animate(mark, [{ backgroundSize: "0% 100%" }, { backgroundSize: "100% 100%" }], { duration: M.highlight, delay: 80 }));
    });
    at(PROOF.verdict, () => {
      phase("verdict");
      motion.play(animate(stamp, [{ opacity: 0, transform: "scale(1.25) rotate(-6deg)" }, { opacity: 1, transform: "none" }], { duration: M.stamp, easing: SPRING.snap.easing }));
      motion.play(exit(title, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-4px)" }], M.titleOut / 0.7));
      motion.play(animate(struck, [{ opacity: 0 }, { opacity: 1 }], { duration: M.titleIn }));
    });
    at(PROOF.titleTurn, () => {
      for (const a of title.getAnimations()) a.cancel();
      turn(true);
      motion.play(animate(title, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: M.titleIn }));
      motion.play(animate(line, [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: M.strike, delay: 20 }));
      motion.play(animate(why, [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: M.why, delay: 60 }));
      motion.play(animate(src, [{ opacity: 0 }, { opacity: 1 }], { duration: M.why, delay: 100 }));
    });
    at(PROOF.end, () => {
      offSettle?.(); offSettle = null;
      phase("end");
      motion.play(animate(replay, [{ opacity: 0 }, { opacity: 1 }], { duration: M.replay, easing: EASE.linear }));
    });
  }
  if (opts.play) { phase("title"); turn(false); } else { phase("end"); turn(true); }
  return { el: card, play, end };
}

// ---------- 00 ----------
export interface ArriveDeps {
  doc: Document;
  art: MascotArt;
  motion: StageMotion;
  command(c: StageCommand): void;
}
export interface StepView {
  readonly el: HTMLElement;
  /** Where focus goes when the stage moves to this step (never on the first open: 00 takes nothing). */
  readonly heading: HTMLElement;
  /** Words for #lms-announce when the stage moves here. */
  readonly title: string;
  /** Plays the step out; resolves when it is gone from view. */
  leave(): Promise<void>;
  /** 00 only: the proof card, which moves on into 01 as the same element (stage-beats.ts), and the mascot that flies
   *  to the dock. */
  readonly card?: HTMLElement;
  readonly mascot?: HTMLElement;
}

export function renderArrive(host: HTMLElement, d: ArriveDeps, how: { resume: boolean }): StepView {
  const { doc, motion } = d;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text = ""): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag); e.className = css; if (text) e.textContent = text; return e;
  };
  const button = (css: string, label: string, command: StageCommand) => {
    const b = make("button", css, label); b.type = "button"; b.dataset.command = command;
    b.addEventListener("click", () => d.command(command));
    return b;
  };
  const el = make("section", "lms-onb-arrive");
  el.setAttribute("aria-labelledby", "lms-onb-h1");
  const top = make("header", "lms-onb-arrive__top");
  const mark = make("p", "lms-onb-mark");
  mark.append(make("b", "lms-onb-mark__word", ARRIVE.mark), make("span", "lms-onb-mark__desc", ARRIVE.markDesc));
  top.append(mark, button("lms-onb-skip", ARRIVE.skip, "skip"));

  const col = make("div", "lms-onb-arrive__col");
  const lead = make("div", "lms-onb-arrive__lead");
  const mascot = mascotEl({ pose: "idle-wave", src: d.art["idle-wave"], word: "" }, 104, { className: "lms-onb-arrive__mascot" });
  mascot.removeAttribute("data-enter"); // drawn at rest: only the proof card moves on 00
  const eyebrow = make("p", "lms-onb-eyebrow");
  eyebrow.append(make("span", "lms-onb-eyebrow__chip", ARRIVE.eyebrow.chip), make("span", "lms-onb-eyebrow__text", ARRIVE.eyebrow.text));
  lead.append(mascot, eyebrow);
  const h1 = make("h1", "lms-onb-h1");
  h1.id = "lms-onb-h1"; h1.tabIndex = -1;
  // Two lines at 1440 (학교 LMS는 에이전트가 읽고, / 너는 고르기만), three at 390 (학교 LMS는 / 에이전트가 읽고, / 너는
  // 고르기만): the breaks are <br>s, and '너는 고르기만' never splits.
  const [w0, w1, w2, w3] = ARRIVE.h1;
  const pair = make("span", "lms-onb-h1__pair");
  pair.append(`${w2} `, make("mark", "lms-onb-h1__pick", w3));
  h1.append(`${w0} `, make("br", "lms-onb-h1__br390"), w1, make("br", "lms-onb-h1__br"), pair);
  const sub = make("p", "lms-onb-sub");
  sub.append(ARRIVE.sub.before, make("b", "", ARRIVE.sub.strong), ARRIVE.sub.after);
  const today = make("p", "lms-onb-today", arriveToday(LIVE_CAPABILITIES));
  const playIt = !how.resume && !proofPlayed;
  const proof = createProofCard(doc, motion, { replay: true, play: playIt });
  const band = make("div", "lms-onb-arrive__band");
  const acts = make("div", "lms-onb-arrive__acts");
  acts.append(button("lms-onb-btn lms-onb-btn--primary", ARRIVE.primary, "advance"), button("lms-onb-btn lms-onb-btn--quiet", ARRIVE.secondary, "connect-now"));
  band.append(acts, make("p", "lms-onb-foot", ARRIVE.foot));
  col.append(lead, h1, sub, today, proof.el, band);
  el.append(top, col);
  host.append(el);

  // The words, the mascot and both buttons are there in the first frame (a late face swaps in place); the proof card is
  // the one thing that moves: it rises, then plays (PROOF counts from this frame). An activation input ends it (its own
  // settle).
  if (!how.resume) {
    motion.play(animate(proof.el, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { delay: 120, fill: "backwards" }));
    if (playIt) proof.play(PROOF.start);
  }

  return {
    el, heading: h1, title: ARRIVE.h1.join(" "), card: proof.el, mascot,
    leave() {
      // The mascot leaves at once (one on screen: the dock's appears); the words fade up and out.
      mascot.style.visibility = "hidden";
      el.inert = true;
      const a = exit(col, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-6px)" }], 180 / 0.7);
      exit(top, [{ opacity: 1 }, { opacity: 0 }], 180 / 0.7);
      return a ? a.finished.then(() => undefined, () => undefined) : Promise.resolve();
    },
  };
}
