// DP03.3 onboarding: the example world the first-run stage draws (docs/design/ui/v3/ONBOARDING.md §예시). Only the
// stage (#lms-onboarding) and the live example slot ([data-lms-slot="example"]) render it, always inside a
// [data-lms-example] cell with a visible '예시' chip. It never enters the ViewModel, so no option can draw it as real.
//
// Kept apart from the preview story (core/fixtures.ts) on purpose: the live leak rule (apps/web/scripts/check.mjs) treats
// every fixture string as a leak on the normal URL, and tests/web-onboarding-flow.test.ts asserts this corpus shares
// none of those markers (apps/web/scripts/fixture-markers.mjs).
//
// 'One Thursday morning' with no date and no clock time: classes are periods only (교시), the shape the live timetable
// uses, so the example never promises more than a first day shows. The only m:ss values are positions in a lecture video.
// Domain invariants hold inside the example too: the verdict comes from the body (the title alone says nothing) and keeps
// its source line; the quiz date stays two candidates until the student picks; nothing is submitted.
import type { OnboardingPick } from "../types.js";

export const EXAMPLE = {
  courses: ["자료구조", "현대소설의 이해", "통계학 입문"],
  classes: [
    { course: "자료구조", period: "3-4교시", cancelled: true },
    { course: "현대소설의 이해", period: "5-6교시", cancelled: false },
    { course: "통계학 입문", period: "7-8교시", cancelled: false },
  ],
  cancelledTag: "휴강",
  next: "5-6교시 현대소설의 이해",
  /** 00's proof card and 01's first card: a plain-looking title, the body line that says 휴강. */
  notice: {
    course: "자료구조",
    kind: "공지",
    /** What makes '오늘' in the verdict follow from '이번 주 목요일' in the body (no date, no clock time). */
    day: "오늘 · 목요일",
    title: "목요일 수업 안내",
    caption: "제목만 보면 평범한 공지예요",
    body: [
      "목요일 수업 안내",
      "이번 주 목요일 수업은 학회 참석으로 휴강합니다. 보강 일정은 추후 공지하겠습니다.",
      "과제 3은 예정대로 다음 주 월요일까지 제출하세요.",
    ],
    /** The part of the body the verdict rests on (highlighted). */
    span: "학회 참석으로 휴강합니다",
    verdictTitle: "자료구조, 오늘 3-4교시 휴강",
    struck: "원래 제목 · 목요일 수업 안내",
    judgement: "에이전트 판단 · 제목엔 없고 본문에 있었어요",
    /** The source line: plain text, not a link (it is an example). */
    source: "원문 · 학교 LMS 공지 · 예시",
  },
  /** 02's card: said only in a lecture video; the date is ambiguous, so two candidates. */
  video: {
    course: "현대소설의 이해",
    kind: "▶ 영상에서만",
    origin: "지난주 강의 영상 · ▶ 24:16",
    transcript: [
      { at: "23:50", text: "오늘은 1장까지 읽었어요. 나머지는 다음 시간에 이어서 할게요." },
      { at: "24:16", text: "아, 그리고 다음 주 금요일에 쪽지시험 있어요. 범위는 1장까지. 공지는 따로 올릴게요." },
      { at: "24:40", text: "질문 있으면 남아서 하세요." },
    ],
    span: "다음 주 금요일에 쪽지시험 있어요",
    title: "쪽지시험 예고 — 날짜는 직접 골라요",
    why: "공지엔 없고 강의 영상에서만 나온 말이에요. '다음 주'가 오늘 기준인지 강의한 주 기준인지 모호해서 날짜는 후보로만 올렸어요.",
    /** The quoted words' own reading ('다음 주 금' from today) comes first; both say which reading they follow, and
     *  neither is drawn as the default. */
    candidates: [
      { pick: "next-week", label: "다음 주 금 · 오늘 기준", dday: "D-8", day: "다음 주 금" },
      { pick: "this-week", label: "이번 주 금(내일) · 강의한 주 기준", dday: "D-1", day: "이번 주 금" },
    ] satisfies readonly { pick: OnboardingPick; label: string; dday: string; day: string }[],
    deadline: {
      candidate: "쪽지시험 · 후보 2개 · 예시",
      picked: "직접 고름",
    },
  },
  /** 03's summary band. */
  summary: {
    kick: "예시 · 아침에 읽은 것",
    title: "오늘 새로 온 2건 · 휴강 1",
    sub: "에이전트가 공지 본문과 강의 영상을 읽고 골랐어요. 확정과 제출은 직접 해요.",
    lcd: [
      { value: "02", label: "새로 온 것" },
      { value: "1", label: "휴강" },
    ],
    quizLabel: "쪽지시험",
    quizUnpicked: "후보",
  },
  board: { card: "자료구조 · 오늘 휴강", toast: "보드에 올렸어요 · 예시", undo: "되돌리기" },
  chip: "예시",
  screenChip: "예시 화면",
} as const;

/** Every string of the corpus, for the marker check (tests/web-onboarding-flow.test.ts, check.mjs O4). */
export function exampleStrings(): string[] {
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (typeof v === "object" && v !== null) Object.values(v).forEach(walk);
  };
  walk(EXAMPLE);
  return out;
}
