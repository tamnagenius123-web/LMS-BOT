// DP03.3 U4: the stage's beats 01–03 (docs/design/ui/v3/ONBOARDING.md §10 '01–03 박자'). One example workspace, shaped
// like option c's 오늘 (mini sidebar · top bar · summary · 새로 온 것 ‖ 오늘 수업 · 마감; 390: one column and a tabbar),
// that builds itself one region per beat:
// - 01 제목 말고 본문: 00's proof card moves, as the same element, into 새로 온 것; the agent then draws its effect —
//   오늘 수업 comes in, (1440) a line runs from the highlighted body line to 자료구조 3-4교시, the row is hatched, struck
//   and tagged 휴강, and the top bar names the next class.
// - 02 영상에서만 나온 말: a second card unfolds out of the LMS pill — a line said only in a lecture video, its date two
//   candidates. The student picks one (or not): the chip flies to 마감 (390: to the new 캘린더 tab) and only then does
//   the deadline say 직접 고름. The card repeats the pick, so a phone never has to scroll for the result.
// - 03 너는 고르기만: the summary band slots in on top (the rest moves down, translate only); the cards get row
//   actions; [보드에] sends a small copy of the 휴강 card to the new 보드 nav item.
// - 04 (U5): the '필요해요' cell opens under the summary band (the rest moves down) and holds the connection gate
//   (core/onboarding/gate.ts, made by the stage); the example cells around it stay, inert, until the landing.
// Every region is drawn from (step, record.example) as an end state (paint); motion is layered on top through the
// stage's motion scope, so an activation input (stage.ts cut) settles everything at once and a reload draws it still.
// The choices are example-only: they write the onboarding record through the flow (StageCommand) and nothing else —
// never ctx.actions, never the student's real board or calendar. Every example cell carries [data-lms-example] and a
// visible '예시' chip, and the top bar's '예시 화면' chip stays up from 01 on.
import { animate, EASE, finished, SPRING } from "../motion.js";
import { EXAMPLE } from "./example.js";
import { createProofCard, type StepView } from "./stage-arrive.js";
import type { StageCommand } from "./controller.js";
import type { StageMotion } from "./stage.js";
import type { MascotPose, OnboardingPick, OnboardingRecord } from "../types.js";

export type BeatStep = "body" | "video" | "board";
/** The workspace's steps: the three beats, then 04, where the gate sits in it (its dock words are gate.ts's). */
export type WorkStep = BeatStep | "gate";
type Example = OnboardingRecord["example"];

/** The workspace's own words (the example's are in example.ts). */
export const BEATS = {
  navLabel: "예시 화면 메뉴",
  mark: "LMS-BOT",
  nav: { today: "오늘", calendar: "캘린더", board: "보드" },
  today: "오늘",
  screen: EXAMPLE.screenChip,
  next: "다음 수업",
  inbox: "새로 온 것",
  pill: { from: "LMS", to: "에이전트가 읽음" },
  classes: "오늘 수업",
  deadlines: "마감",
  ask: "언제일까요?",
  askLabel: "쪽지시험 날짜 후보",
  unpicked: "고르기 전엔 후보예요",
  /** '이번 주 금' + this: the card repeats the student's pick. */
  pickedTail: "으로 정했어요",
  repick: "다시 고르기",
  source: "원문",
  acts: { board: "보드에", seen: "봤어요" },
  /** The card's board button once the example is on the board (repair r5 o2: it said a bare 보드에 beside the dock's
   *  올렸어요). Still the same toggle (aria-pressed): a press takes the example off again. */
  boarded: "보드에 올렸어요",
  /** The example menu's badges say they are examples ('예시 1', repair r5 o3); at 390 the word is for assistive tech only. */
  badge: "예시",
  /** Between a menu item's name and its badge, for assistive tech only (repair r7 U3: it read '캘린더예시 1'). */
  navSep: " · ",
} as const;

// ---------- the dock's words for 01–03 (stage.ts paints them) ----------
export interface DockWords { pose: MascotPose; word: string; title: string; desc: string; primary: string; command: StageCommand; quiet: boolean }
const DOCK = {
  word: { working: "작업 중", waiting: "나를 기다림", done: "완료" },
  body: { title: "본문에서 찾은 휴강은 '오늘 수업'에서 바로 지워요", desc: "제목만 봤다면 놓쳤을 공지예요. 근거가 된 원문 줄은 늘 같이 남겨요." },
  video: { title: "날짜가 모호하면 후보까지만 올려요", desc: "둘 중 하나를 골라 보세요. 고른 날짜만 마감에 올라가요.", primary: "고르지 않고 다음" },
  picked: { title: "고른 것만 확정돼요", desc: "고른 날짜만 마감에 올라가요. 예시라서 실제 캘린더에는 쓰지 않았어요." },
  board: { title: "모으는 건 에이전트, 고르고 옮기는 건 직접", desc: "보드·노트·캘린더는 직접 정리하는 곳이에요.", primary: "휴강 카드 보드에 올려 보기" },
  boarded: { desc: "예시라서 실제 보드에는 아무것도 쓰지 않았어요.", primary: "내 수업으로 채우기 →" },
  next: "다음",
} as const;

/** The dock for `step` given the example choices so far. `working`: 01's agent actions are still playing. */
export function dockWords(step: BeatStep, ex: Example, working: boolean): DockWords {
  if (step === "body") return working
    ? { pose: "reading", word: DOCK.word.working, ...DOCK.body, primary: DOCK.next, command: "advance", quiet: false }
    : { pose: "done", word: DOCK.word.done, ...DOCK.body, primary: DOCK.next, command: "advance", quiet: false };
  if (step === "video") return ex.pick
    ? { pose: "done", word: DOCK.word.done, ...DOCK.picked, primary: DOCK.next, command: "advance", quiet: false }
    // The card's candidate chips are the main action; the dock's way past them stays quiet.
    : { pose: "waiting-you", word: DOCK.word.waiting, title: DOCK.video.title, desc: DOCK.video.desc, primary: DOCK.video.primary, command: "advance", quiet: true };
  return ex.boarded
    ? { pose: "done", word: DOCK.word.done, title: DOCK.board.title, desc: DOCK.boarded.desc, primary: DOCK.boarded.primary, command: "advance", quiet: false }
    : { pose: "done", word: DOCK.word.done, title: DOCK.board.title, desc: DOCK.board.desc, primary: DOCK.board.primary, command: "board", quiet: false };
}

/** Every visible string the beats add (the marker check, tests/web-onboarding-beats.test.ts). */
export function beatStrings(): string[] {
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (typeof v === "object" && v !== null) Object.values(v).forEach(walk);
  };
  walk(BEATS); walk(DOCK);
  for (const p of ["this-week", "next-week"] as const) out.push(pickedLine(p), deadlineRow(p).text);
  for (const c of EXAMPLE.video.candidates) out.push(candidateText(c));
  return out;
}

// ---------- the example rows that follow the pick ----------
type Candidate = (typeof EXAMPLE.video.candidates)[number];
const candidateOf = (p: OnboardingPick): Candidate => EXAMPLE.video.candidates.find(c => c.pick === p) ?? EXAMPLE.video.candidates[0]!;
/** A candidate chip: the day and the reading it follows ('다음 주 금 · 오늘 기준', '이번 주 금(내일) · 강의한 주 기준'). */
export function candidateText(c: Candidate): string { return c.label; }
/** 마감's one row: a candidate until the student picks. */
export function deadlineRow(pick: OnboardingPick | null): { badge: string; text: string; picked: boolean } {
  if (!pick) return { badge: EXAMPLE.summary.quizUnpicked, text: EXAMPLE.video.deadline.candidate, picked: false };
  const c = candidateOf(pick);
  return { badge: c.dday, text: `${EXAMPLE.summary.quizLabel} · ${c.day} · ${EXAMPLE.video.deadline.picked}`, picked: true };
}
/** The card's repeat of the pick ('이번 주 금으로 정했어요'). */
export function pickedLine(pick: OnboardingPick): string { return `${candidateOf(pick).day}${BEATS.pickedTail}`; }
/** A number tile's words split for drawing (repair r3 C6): a D-n's 'D-' in the UI face, its digits in the number face, so
 *  the wide display face never draws D-8 as 0-8. */
export function tileParts(value: string): { lead: string; rest: string } {
  const m = /^(D-)(\d+)$/.exec(value);
  return m ? { lead: m[1]!, rest: m[2]! } : { lead: "", rest: value };
}
/** Draws a tile's value into `el` (tileParts). */
function fillTile(el: HTMLElement, value: string): void {
  const { lead, rest } = tileParts(value);
  if (!lead) { el.textContent = rest; return; }
  const d = el.ownerDocument.createElement("span");
  d.className = "lms-onb-lcd__d"; d.textContent = lead;
  el.replaceChildren(d, rest);
}
/** 03's LCD: 새로 온 것 · 휴강 · 쪽지시험 (D-n once picked, 후보 until then). */
export function lcdCells(pick: OnboardingPick | null): { value: string; label: string }[] {
  const [fresh, cancelled] = EXAMPLE.summary.lcd;
  return [{ ...fresh }, { ...cancelled }, { value: pick ? candidateOf(pick).dday : EXAMPLE.summary.quizUnpicked, label: EXAMPLE.summary.quizLabel }];
}

// ---------- timelines (ms from the beat's start; stage motion scales delays ×0.35 under reduced motion) ----------
export const BEAT = {
  /** 01 after the move from 00: 오늘 수업 comes in, the line (drawn, held ~600 ms, faded), hatch → strike → 휴강 tag →
   *  next class; the dock says 완료. */
  body: { panel: 200, wire: 560, hatch: 1100, strike: 1260, tag: 1440, wireOut: 1580, next: 1720, done: 2100 },
  /** 02: the card unfolds out of the LMS pill, 마감 comes in, the quote is highlighted, the chips spring in. */
  video: { card: 0, deadlines: 200, mark: 320, chips: 520, done: 1020 },
  /** 03: everything moves down for the summary; its words, the LCD numbers, then the row actions. */
  board: { flip: 0, kick: 80, words: 160, lcd: 280, sub: 360, acts: 520, done: 1000 },
  moves: {
    card: 420, top: 280, nav: 320, head: 280, panel: 300, wire: 420, wireOut: 200, hatch: 300, strike: 300, tag: 380, next: 200,
    unfold: 380, mark: 420, chip: 380, flip: 380, word: 280, digit: 420, acts: 280, pick: 440, board: 480, grow: 280, badge: 380, mascot: 520, toast: 280,
  },
} as const;

// ---------- the flight arc (onboarding's own: no second caller, so it stays out of core/motion.ts) ----------
export interface Box { left: number; top: number; width: number; height: number }
/** A copy `from`-sized flies on an arc over both ends and lands centred on `to` at `scaleTo` (transform-origin 0 0). */
export function arcFrames(from: Box, to: Box, o: { lift?: number; scaleTo?: number } = {}): Keyframe[] {
  const lift = o.lift ?? 48, k = o.scaleTo ?? 1, r = (n: number) => Math.round(n * 10) / 10;
  const x0 = from.left, y0 = from.top;
  const x1 = to.left + to.width / 2 - (from.width * k) / 2, y1 = to.top + to.height / 2 - (from.height * k) / 2;
  const mx = (x0 + x1) / 2, my = Math.min(y0, y1) - lift;
  return [
    { transform: `translate(${r(x0)}px, ${r(y0)}px) scale(1)`, opacity: 1 },
    { transform: `translate(${r(mx)}px, ${r(my)}px) scale(${r((1 + k) / 2 * 100) / 100})`, opacity: 1, offset: 0.5 },
    { transform: `translate(${r(x1)}px, ${r(y1)}px) scale(${k})`, opacity: 0.25 },
  ];
}
/** Flies `node` (a copy: never [data-lms-mascot]) in the stage's fixed layer; removed when it lands or the motion is cut.
 *  Reduced motion: no flight (the result simply appears). */
export function flyArc(layer: HTMLElement, motion: StageMotion, node: HTMLElement, from: Box, to: Box, o: { duration: number; lift?: number; scaleTo?: number }): Animation | null {
  if (motion.reduced || !from.width || !to.width) return null;
  node.classList.add("lms-onb-fly");
  node.setAttribute("aria-hidden", "true");
  Object.assign(node.style, { width: `${from.width}px`, height: `${from.height}px` });
  layer.append(node);
  const a = motion.play(animate(node, arcFrames(from, to, o), { duration: o.duration, easing: "cubic-bezier(.45, 0, .2, 1)", fill: "both" }));
  void finished(a).then(() => node.remove());
  return a;
}

// ---------- the workspace ----------
export interface BeatsDeps {
  doc: Document;
  motion: StageMotion;
  /** The stage's command runner: a choice redraws this view (chose) and the dock. */
  command(c: StageCommand): void;
  record(): OnboardingRecord | null;
  /** The stage root: the fixed layer flights fly in, and the scroll container. */
  layer: HTMLElement;
  /** 04: the gate's cell (gate.ts), made by the stage when the workspace first reaches the gate. */
  gate?(): HTMLElement;
}
/** 00's proof card, handed over as the same element with where it stood. */
export interface Handoff { card: HTMLElement; from: Box }
export interface BeatsView extends StepView {
  /** Moves on to `step` with its build-up (01 → 02 → 03 → 04), or draws it still (a resume, a cut). */
  to(step: WorkStep, how: { still: boolean }): void;
  /** The record's example choice changed: redraw with the choice's motion (a flight, a nav item, a badge). */
  chose(c: StageCommand): void;
  /** Brings `el` into view once, clear of the top bar, the dock and the 390 tabbar, and `also` with it while `el` stays
   *  clear (03's board: 02's picked chip). 04 places its gate itself (stage.ts placeGate, repair r5). */
  reveal(el: HTMLElement, still?: boolean, also?: HTMLElement): void;
}

const NARROW = "(max-width: 640px)";
const ICON = { today: "today", calendar: "calendar", board: "board" } as const;

export function renderBeats(host: HTMLElement, d: BeatsDeps, step: WorkStep, how: { still: boolean; handoff: Handoff | null }): BeatsView {
  const { doc, motion } = d;
  const narrow = () => typeof matchMedia === "function" && matchMedia(NARROW).matches;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text = ""): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag); e.className = css; if (text) e.textContent = text; return e;
  };
  const button = (css: string, label: string, run: () => void) => {
    const b = make("button", css, label); b.type = "button"; b.addEventListener("click", run); return b;
  };
  const exChip = () => make("span", "lms-onb-ex", EXAMPLE.chip);
  const ex = (): Example => d.record()?.example ?? { pick: null, boarded: false };
  /** An entrance cue at `at` ms from now (×0.35 under reduced motion), held at its first frame until then. */
  const cue = (el: Element | null, kf: Keyframe[], at: number, duration: number, easing: string = EASE.out) => {
    const a = animate(el, kf, { duration, easing, fill: "backwards" });
    if (!a) return null;
    a.effect?.updateTiming({ delay: Math.round(motion.reduced ? at * 0.35 : at) });
    return motion.play(a);
  };
  const rise = (el: Element | null, at: number, y = 8, duration: number = BEAT.moves.word) => cue(el, [{ opacity: 0, transform: `translateY(${y}px)` }, { opacity: 1, transform: "none" }], at, duration);
  const fromRight = (el: Element | null, at: number) => cue(el, [{ opacity: 0, transform: "translateX(12px)" }, { opacity: 1, transform: "none" }], at, BEAT.moves.panel);
  const pop = (el: Element | null, at: number) => cue(el, [{ opacity: 0, transform: "scale(.6)" }, { opacity: 1, transform: "none" }], at, BEAT.moves.badge, SPRING.snap.easing);

  // ----- skeleton -----
  const ws = make("section", "lms-onb-ws");
  ws.setAttribute("aria-labelledby", "lms-onb-step-title");

  const nav = make("nav", "lms-onb-nav");
  nav.setAttribute("aria-label", BEATS.navLabel);
  const list = make("ul", "lms-onb-nav__list");
  const navItem = (key: keyof typeof ICON) => {
    const li = make("li", "lms-onb-nav__item");
    li.dataset.nav = key;
    const ico = make("i", "lms-onb-ico"); ico.dataset.ico = ICON[key];
    li.append(ico, make("span", "lms-onb-nav__label", BEATS.nav[key]));
    if (key !== "today") {
      const b = make("b", "lms-onb-nav__badge"); b.append(make("span", "lms-onb-nav__ex", BEATS.badge), " 1");
      li.append(make("span", "lms-sr", BEATS.navSep), b); // read '캘린더 · 예시 1', drawn '캘린더 [예시 1]'
    }
    list.append(li);
    return li;
  };
  const navToday = navItem("today"), navCal = navItem("calendar"), navBoard = navItem("board");
  navToday.setAttribute("aria-current", "page");
  nav.append(make("p", "lms-onb-nav__mark", BEATS.mark), list);

  const main = make("div", "lms-onb-ws__main");
  const top = make("header", "lms-onb-top");
  const nextChip = make("p", "lms-onb-next");
  nextChip.dataset.lmsExample = "";
  nextChip.append(make("span", "lms-onb-next__k", BEATS.next), make("b", "lms-onb-next__v", EXAMPLE.next), exChip());
  top.append(make("b", "lms-onb-top__today", BEATS.today), make("span", "lms-onb-screen", BEATS.screen), nextChip);

  const body = make("div", "lms-onb-ws__body");
  // 03: the summary band
  const sum = make("section", "lms-onb-sum");
  sum.dataset.lmsExample = "";
  const kick = make("p", "lms-onb-sum__kick");
  kick.append(exChip(), make("span", "", EXAMPLE.summary.kick.split(" · ").slice(1).join(" · ")));
  const headline = make("p", "lms-onb-sum__h");
  const words = EXAMPLE.summary.title.split(" ").map(w => make("span", "lms-onb-sum__w", w));
  words.forEach((w, i) => { if (i) headline.append(" "); headline.append(w); });
  const sub = make("p", "lms-onb-sum__sub", EXAMPLE.summary.sub);
  const sumText = make("div", "lms-onb-sum__text");
  sumText.append(kick, headline, sub);
  const lcd = make("dl", "lms-onb-lcd");
  const lcdVals = lcdCells(null).map(() => {
    const cell = make("div", "lms-onb-lcd__cell"), dt = make("dt", "lms-onb-lcd__k"), dd = make("dd", "lms-onb-lcd__v");
    cell.append(dt, dd); lcd.append(cell);
    return { cell, dt, dd };
  });
  sum.append(sumText, lcd);

  // 새로 온 것
  const inbox = make("section", "lms-onb-inbox");
  inbox.setAttribute("aria-labelledby", "lms-onb-inbox-h");
  const head = make("header", "lms-onb-inbox__h");
  const h = make("h3", "lms-onb-inbox__title", BEATS.inbox);
  h.id = "lms-onb-inbox-h";
  const count = make("span", "lms-onb-inbox__n");
  h.append(" ", count);
  const pill = make("p", "lms-onb-pill"), arrow = make("span", "lms-onb-pill__arrow", "→");
  arrow.setAttribute("aria-hidden", "true");
  pill.append(make("b", "lms-onb-pill__from", BEATS.pill.from), arrow, make("span", "", BEATS.pill.to));
  head.append(h, pill);

  // card 1: 00's proof card (the same element when it moves on from 00), at rest
  const slot1 = make("div", "lms-onb-slot");
  const card1 = how.handoff?.card ?? createProofCard(doc, motion, { replay: false, play: false }).el;
  card1.classList.add("lms-onb-card1");
  /** [봤어요]: a pressed state on this page only (example): nothing is written anywhere. */
  const seen = () => {
    const b = button("lms-onb-act", BEATS.acts.seen, () => b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true")));
    b.setAttribute("aria-pressed", "false");
    return b;
  };
  const acts1 = make("div", "lms-onb-acts");
  const boardBtn = button("lms-onb-act lms-onb-act--board", BEATS.acts.board, () => d.command(ex().boarded ? "unboard" : "board"));
  acts1.append(boardBtn, seen());
  card1.append(acts1);
  slot1.append(card1);

  // card 2: said only in a lecture video
  const v = EXAMPLE.video;
  const card2 = make("article", "lms-onb-card lms-onb-card2");
  card2.dataset.lmsExample = "";
  const meta2 = make("div", "lms-onb-card__meta");
  meta2.append(make("span", "lms-onb-card__course", v.course), make("span", "lms-onb-tag", v.kind), exChip());
  const title2 = make("h3", "lms-onb-card__title", v.title);
  const line = v.transcript.find(t => t.text.includes(v.span)) ?? v.transcript[0]!;
  const quote = make("blockquote", "lms-onb-quote");
  const at = make("span", "lms-onb-quote__at", `▶ ${line.at}`);
  const said = make("p", "lms-onb-quote__text");
  const [pre, post] = line.text.split(v.span) as [string, string];
  const mark2 = make("mark", "lms-onb-quote__mark", v.span);
  said.append(pre, mark2, post);
  quote.append(at, said);
  const why2 = make("p", "lms-onb-card__why", v.why);
  const pick = make("div", "lms-onb-pick");
  pick.setAttribute("role", "group");
  pick.setAttribute("aria-label", BEATS.askLabel);
  pick.append(make("span", "lms-onb-pick__ask", BEATS.ask));
  const chips = v.candidates.map(c => {
    const b = button("lms-onb-cand", candidateText(c), () => d.command(c.pick === "this-week" ? "pick-this-week" : "pick-next-week"));
    b.dataset.pick = c.pick;
    pick.append(b);
    return b;
  });
  const note = make("p", "lms-onb-pick__note");
  const noteText = make("span", "lms-onb-pick__said");
  const repick = button("lms-onb-pick__again", BEATS.repick, () => d.command("unpick"));
  note.append(noteText, repick);
  const src2 = make("p", "lms-onb-card__src", `${BEATS.source} · ${v.origin}`);
  const acts2 = make("div", "lms-onb-acts");
  acts2.append(seen());
  card2.append(meta2, title2, quote, why2, pick, note, src2, acts2);
  inbox.append(head, slot1, card2);

  // the rail: 오늘 수업, 마감
  const panel = (css: string, title: string) => {
    const p = make("section", `lms-onb-panel ${css}`);
    p.dataset.lmsExample = "";
    const ph = make("header", "lms-onb-panel__h");
    ph.append(make("h3", "lms-onb-panel__title", title), exChip());
    p.append(ph);
    return p;
  };
  const classes = panel("lms-onb-classes", BEATS.classes);
  const rows = make("ol", "lms-onb-classes__list");
  const classRows = EXAMPLE.classes.map(c => {
    const li = make("li", "lms-onb-class");
    const hatch = make("i", "lms-onb-class__hatch"), strike = make("i", "lms-onb-class__strike");
    hatch.setAttribute("aria-hidden", "true"); strike.setAttribute("aria-hidden", "true");
    li.append(hatch, make("span", "lms-onb-class__p", c.period), make("span", "lms-onb-class__c", c.course), strike);
    if (c.cancelled) { li.dataset.cancelled = ""; li.append(make("b", "lms-onb-class__tag", EXAMPLE.cancelledTag)); }
    rows.append(li);
    return { li, hatch, strike, tag: li.querySelector<HTMLElement>(".lms-onb-class__tag"), cancelled: c.cancelled };
  });
  classes.append(rows);
  const deadlines = panel("lms-onb-deadlines", BEATS.deadlines);
  const due = make("div", "lms-onb-due");
  const dueBadge = make("b", "lms-onb-due__dd"), dueText = make("span", "lms-onb-due__t");
  const dueMain = make("span", "lms-onb-due__main");
  dueMain.append(dueText, make("span", "lms-onb-due__c", v.course));
  due.append(dueBadge, dueMain);
  deadlines.append(due);
  const rail = make("aside", "lms-onb-rail");
  rail.append(classes, deadlines);

  body.append(sum, inbox, rail);
  main.append(top, body);
  ws.append(nav, main);
  /** 04: the gate's cell, right under the summary band (390: the same place in the column's order). */
  let needs: HTMLElement | null = null;
  const needsCell = (): HTMLElement | null => {
    if (!needs && d.gate) { needs = d.gate(); needs.hidden = true; sum.after(needs); }
    return needs;
  };

  // ----- the end state of (step, example): every paint is idempotent -----
  let cur: WorkStep = step;
  function paint(s: WorkStep, e: Example): void {
    cur = s;
    ws.dataset.beat = s;
    count.textContent = s === "body" ? "1" : "2";
    card2.hidden = s === "body";
    deadlines.hidden = s === "body";
    sum.hidden = s !== "board" && s !== "gate";
    acts1.hidden = acts2.hidden = s !== "board";
    if (needs) needs.hidden = s !== "gate";
    // At the gate the example cells stay in view but take no input (their choices belong to 02 and 03).
    inbox.inert = rail.inert = s === "gate";
    for (const b of chips) {
      const on = b.dataset.pick === e.pick;
      b.setAttribute("aria-pressed", String(on));
      b.dataset.state = !e.pick ? "open" : on ? "picked" : "other";
    }
    noteText.textContent = e.pick ? pickedLine(e.pick) : BEATS.unpicked;
    repick.hidden = !e.pick;
    note.dataset.picked = String(!!e.pick);
    const row = deadlineRow(e.pick);
    fillTile(dueBadge, row.badge); dueText.textContent = row.text;
    due.dataset.picked = String(row.picked);
    due.dataset.hot = String(e.pick === "this-week");
    lcdCells(e.pick).forEach((c, i) => { const x = lcdVals[i]!; fillTile(x.dd, c.value); x.dt.textContent = c.label; x.cell.dataset.hot = String(i === 2 && e.pick === "this-week"); });
    navCal.hidden = !e.pick;
    navBoard.hidden = !e.boarded;
    boardBtn.setAttribute("aria-pressed", String(e.boarded));
    boardBtn.textContent = e.boarded ? BEATS.boarded : BEATS.acts.board;
  }

  // ----- FLIP (translate only) over the regions that stay -----
  const regions = () => [head, slot1, card2, classes, deadlines, navToday, navCal, navBoard].filter(x => x.getClientRects().length > 0);
  function snap(): Map<HTMLElement, DOMRect> { return new Map(regions().map(x => [x, x.getBoundingClientRect()])); }
  function flip(before: Map<HTMLElement, DOMRect>, at = 0): void {
    for (const [x, b] of before) {
      if (!x.getClientRects().length) continue;
      const a = x.getBoundingClientRect(), dx = b.left - a.left, dy = b.top - a.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      cue(x, [{ transform: `translate(${Math.round(dx)}px, ${Math.round(dy)}px)` }, { transform: "none" }], at, BEAT.moves.flip);
    }
  }
  /** At a beat's start only: the new region comes into view once, clear of the top bar, the dock (and its toast) and the
   *  390 tabbar. `still` (a resume): at once, so the step's choice is in view in its first frame. `also`: another element
   *  kept clear only while `el` stays clear too (03's board: 02's picked chip, repair r3 C5). */
  function reveal(el: HTMLElement, still = false, also?: HTMLElement): void {
    const r = el.getBoundingClientRect(), dockTop = doc.querySelector(".lms-onb__dockwrap")?.getBoundingClientRect().top ?? innerHeight;
    // The tabbar steps away while a gate field has focus (onboarding.css): a hidden bar bounds nothing.
    const navTop = narrow() && nav.getClientRects().length ? nav.getBoundingClientRect().top : innerHeight;
    const lo = top.getBoundingClientRect().bottom + 12, hi = Math.min(dockTop, navTop) - 16;
    let dy = r.bottom > hi ? Math.min(r.bottom - hi, r.top - lo) : r.top < lo ? r.top - lo : 0;
    const a = also?.getClientRects().length ? also.getBoundingClientRect() : null;
    if (a && a.bottom - dy > hi && r.top - (a.bottom - hi) >= lo) dy = a.bottom - hi;
    if (Math.abs(dy) > 1) d.layer.scrollBy({ top: Math.round(dy), behavior: still || motion.reduced ? "auto" : "smooth" });
  }

  // ----- 01: the card arrives, then the agent's effect on 오늘 수업 -----
  function playBody(): void {
    const M = BEAT.moves, T = BEAT.body;
    const h0 = how.handoff;
    if (h0) {
      // The same element moves from where it stood on 00 (translate only); its new width is revealed by clip-path.
      const last = card1.getBoundingClientRect(), dx = h0.from.left - last.left, dy = h0.from.top - last.top;
      const cw = Math.max(0, last.width - h0.from.width), ch = Math.max(0, last.height - h0.from.height);
      cue(card1, [{ transform: `translate(${Math.round(dx)}px, ${Math.round(dy)}px)`, clipPath: `inset(0 ${Math.round(cw)}px ${Math.round(ch)}px 0 round 14px)` },
        { transform: "none", clipPath: "inset(0 0 0 0 round 14px)" }], 0, M.card);
    } else rise(slot1, 0, 12, M.card);
    cue(top, [{ opacity: 0, transform: "translateY(-100%)" }, { opacity: 1, transform: "none" }], 60, M.top);
    cue(nav, narrow() ? [{ transform: "translateY(100%)" }, { transform: "none" }] : [{ opacity: 0, transform: "translateX(-100%)" }, { opacity: 1, transform: "none" }], 80, M.nav, EASE.sheet);
    rise(head, 140, 8, M.head);
    fromRight(classes, T.panel);
    const cancelled = classRows.find(r => r.cancelled);
    if (cancelled) {
      cue(cancelled.hatch, [{ opacity: 0 }, { opacity: 1 }], T.hatch, M.hatch, EASE.linear);
      cue(cancelled.strike, [{ opacity: 0, transform: "scaleX(0)" }, { opacity: 1, transform: "none" }], T.strike, M.strike);
      pop(cancelled.tag, T.tag);
    }
    cue(nextChip, [{ opacity: 0 }, { opacity: 1 }], T.next, M.next, EASE.linear);
    if (!narrow() && !motion.reduced) motion.later(T.wire, wire);
  }
  /** Cause → effect (1440 only, like option c): a line from the highlighted body line to the class it cancelled. */
  function wire(): void {
    const from = card1.querySelector(".lms-onb-proof__mark"), row = classRows.find(r => r.cancelled)?.li;
    if (!from || !row || cur !== "body") return;
    const base = body.getBoundingClientRect(), m = from.getBoundingClientRect(), c = row.getBoundingClientRect();
    if (!m.width || !c.width) return;
    const NS = "http://www.w3.org/2000/svg";
    const svg = doc.createElementNS(NS, "svg");
    svg.setAttribute("class", "lms-onb-wire"); svg.setAttribute("aria-hidden", "true");
    const x1 = m.right - base.left + 4, y1 = m.top + m.height / 2 - base.top, x2 = c.left - base.left - 4, y2 = c.top + c.height / 2 - base.top;
    const k = Math.max(40, (x2 - x1) * 0.45);
    const path = doc.createElementNS(NS, "path");
    path.setAttribute("d", `M${x1},${y1} C${x1 + k},${y1} ${x2 - k},${y2} ${x2},${y2}`);
    const dots = [[x1, y1], [x2, y2]].map(([x, y]) => { const n = doc.createElementNS(NS, "circle"); n.setAttribute("cx", String(x)); n.setAttribute("cy", String(y)); n.setAttribute("r", "4"); return n; });
    svg.append(path, ...dots);
    body.append(svg);
    const len = Math.ceil(path.getTotalLength?.() ?? 600);
    path.style.strokeDasharray = String(len);
    const off = motion.settle(() => svg.remove());
    motion.play(animate(path, [{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: BEAT.moves.wire, fill: "both" }));
    const out = motion.play(animate(svg, [{ opacity: 1 }, { opacity: 0 }], { duration: BEAT.moves.wireOut, delay: BEAT.body.wireOut - BEAT.body.wire, easing: EASE.linear, fill: "forwards" }));
    void finished(out).then(() => { off(); svg.remove(); });
  }

  // ----- 02: the second card unfolds out of the LMS pill -----
  function playVideo(): void {
    const M = BEAT.moves, T = BEAT.video;
    if (narrow()) {
      cue(card2, [{ opacity: 0, transform: "translateY(12px)", clipPath: "inset(0 0 60% 0 round 14px)" }, { opacity: 1, transform: "none", clipPath: "inset(0 0 0 0 round 14px)" }], T.card, M.unfold);
    } else {
      const p = pill.getBoundingClientRect(), last = card2.getBoundingClientRect();
      cue(card2, [{ opacity: 0, transform: `translate(${Math.round(p.left - last.left)}px, ${Math.round(p.top - last.top)}px)`,
        clipPath: `inset(0 ${Math.round(Math.max(0, last.width - p.width))}px ${Math.round(Math.max(0, last.height - p.height))}px 0 round 14px)` },
      { opacity: 1, transform: "none", clipPath: "inset(0 0 0 0 round 14px)" }], T.card, M.unfold);
    }
    fromRight(deadlines, T.deadlines);
    cue(mark2, [{ backgroundSize: "0% 100%" }, { backgroundSize: "100% 100%" }], T.mark, M.mark);
    chips.forEach((b, i) => pop(b, T.chips + i * 60));
    reveal(card2);
  }

  // ----- 03: the summary slots in on top -----
  function playBoard(before: Map<HTMLElement, DOMRect>): void {
    const M = BEAT.moves, T = BEAT.board;
    flip(before, T.flip);
    rise(kick, T.kick, 6);
    words.forEach((w, i) => cue(w, [{ opacity: 0, transform: "translateY(45%)" }, { opacity: 1, transform: "none" }], T.words + i * 40, M.word));
    cue(lcd, [{ opacity: 0 }, { opacity: 1 }], T.lcd - 80, M.word, EASE.linear);
    lcdVals.forEach((x, i) => cue(x.dd, [{ opacity: 0, transform: "translateY(40%)" }, { opacity: 1, transform: "none" }], T.lcd + i * 60, M.digit));
    rise(sub, T.sub, 6);
    [acts1, acts2].forEach((a, i) => rise(a, T.acts + i * 60, 4, M.acts));
    reveal(sum);
  }

  // ----- 04: the needs cell opens under the summary and the rest moves down -----
  function playGate(before: Map<HTMLElement, DOMRect> | null): void {
    const M = BEAT.moves;
    if (before) flip(before, 0);
    else {
      // 바로 연결 from 00: the workspace builds at once around the card (it moved in as the same element) and the gate.
      const h0 = how.handoff;
      if (h0) {
        const last = card1.getBoundingClientRect(), dx = h0.from.left - last.left, dy = h0.from.top - last.top;
        cue(card1, [{ transform: `translate(${Math.round(dx)}px, ${Math.round(dy)}px)`, clipPath: `inset(0 ${Math.round(Math.max(0, last.width - h0.from.width))}px ${Math.round(Math.max(0, last.height - h0.from.height))}px 0 round 14px)` },
          { transform: "none", clipPath: "inset(0 0 0 0 round 14px)" }], 0, M.card);
      }
      cue(top, [{ opacity: 0, transform: "translateY(-100%)" }, { opacity: 1, transform: "none" }], 60, M.top);
      cue(nav, narrow() ? [{ transform: "translateY(100%)" }, { transform: "none" }] : [{ opacity: 0, transform: "translateX(-100%)" }, { opacity: 1, transform: "none" }], 80, M.nav, EASE.sheet);
      [sum, head, card2, classes, deadlines].forEach((x, i) => rise(x, 120 + i * 50, 8, M.head));
    }
    if (needs) rise(needs, 0, 12, M.flip);
  }

  // ----- the choices -----
  function landOn(item: HTMLElement, at: number): void {
    cue(item, [{ opacity: 0, transform: narrow() ? "translateY(8px)" : "translateX(-8px)" }, { opacity: 1, transform: "none" }], at, BEAT.moves.grow);
    pop(item.querySelector(".lms-onb-nav__badge"), at + 120);
  }
  function chosePick(e: Example, was: OnboardingPick | null): void {
    if (!e.pick) {
      // 다시 고르기: back to two candidates; focus goes to the first one (the button that had it is gone)
      if (!doc.activeElement || doc.activeElement === doc.body || doc.activeElement === repick) chips[0]?.focus({ preventScroll: true });
      return;
    }
    const chip = chips.find(b => b.dataset.pick === e.pick);
    if (!chip || was === e.pick) return;
    const T = BEAT.moves.pick, land = Math.round(T * 0.9);
    const toEl = narrow() ? navCal : dueBadge;
    const copy = make("span", "lms-onb-cand lms-onb-fly__chip", chip.textContent ?? "");
    flyArc(d.layer, motion, copy, chip.getBoundingClientRect(), toEl.getBoundingClientRect(), { duration: T, lift: 36, scaleTo: 0.9 });
    pop(dueBadge, land);
    rise(dueText, land + 60, 4, BEAT.moves.word);
    if (was === null) landOn(navCal, land);
    // 390: the tab bounces, so the result shows without scrolling to 마감
    if (narrow()) cue(navCal, [{ transform: "translateY(-6px)" }, { transform: "none" }], land + 120, BEAT.moves.badge, SPRING.snap.easing);
    cue(noteText, [{ opacity: 0 }, { opacity: 1 }], 0, 180, EASE.linear);
  }
  function choseBoard(e: Example): void {
    if (!e.boarded) return;
    const T = BEAT.moves.board, r = card1.getBoundingClientRect();
    const copy = make("div", "lms-onb-fly__card");
    copy.dataset.lmsExample = "";
    copy.append(make("span", "", EXAMPLE.board.card), exChip());
    flyArc(d.layer, motion, copy, { left: r.left + 16, top: r.top + 12, width: Math.min(260, r.width - 32), height: 40 }, navBoard.getBoundingClientRect(), { duration: T, lift: 80, scaleTo: 0.5 });
    landOn(navBoard, Math.round(T * 0.9));
  }

  let lastPick = ex().pick;
  if (step === "gate") needsCell();
  paint(step, ex());
  host.append(ws);
  if (!how.still && step === "body") playBody();
  if (!how.still && step === "gate") playGate(null);
  // A resume at 02 puts its choice in view (390: card 2 sits below the fold); the dock's height is known a frame later.
  if (how.still && step === "video") requestAnimationFrame(() => reveal(note, true));

  return {
    el: ws, heading: ws, title: "",
    to(next, o) {
      if (next === cur && !o.still) return;
      if (next === "gate") needsCell();
      const before = snap();
      paint(next, ex());
      lastPick = ex().pick;
      if (o.still) { if (next === "video") reveal(note, true); return; }
      if (next === "video") playVideo();
      else if (next === "board") playBoard(before);
      else if (next === "gate") playGate(before);
    },
    reveal,
    chose(c) {
      const e = ex(), before = snap(), was = lastPick;
      paint(cur, e);
      lastPick = e.pick;
      flip(before);
      if (c === "board" || c === "unboard") choseBoard(e);
      else chosePick(e, was);
    },
    leave() {
      ws.inert = true;
      const a = animate(ws, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: EASE.linear });
      return finished(a);
    },
  };
}
