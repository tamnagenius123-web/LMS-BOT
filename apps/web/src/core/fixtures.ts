// The synthetic demo story every option shows (데모 데이터 · 합성). Thursday 12/3 09:41 KST,
// the 07:30 run 7f3a over six courses: one waiting for a login hand-off, one failed, four collected.
// The story opens with a body-text judgement (휴강 found in a notice body), then a date found only
// in a lecture video (▶ 18:42), then the board (owner decisions 2026-11-29 19:59 KST).
import type { Block, BoardDoc, DemoFixtures, NoteDoc, Source, SourceKind, Span } from "./types.js";

function span(body: string, mark: string | null): Span | null {
  if (!mark) return null;
  const start = body.indexOf(mark);
  if (start < 0) throw new Error("fixture mark not in body: " + mark);
  return { start, end: start + mark.length };
}
function source(id: string, kind: SourceKind, courseId: string | null, title: string, label: string, chip: string,
  body: string, mark: string | null, extra: { timecode?: string; note?: string } = {}): Source {
  return { id, kind, courseId, title, label, chip, body, highlight: span(body, mark), timecode: extra.timecode ?? null, note: extra.note ?? null };
}

const EC_LECTURE = [
  "[12:40] 탄력성은 결국 ‘얼마나 민감하냐’예요. 가격이 1% 변할 때 수요량이 몇 % 변하는지 봅니다.",
  "[30:40] 탄력성을 구할 때는 변화율을 두 점의 평균으로 나눠요. 이걸 중점 공식이라고 해요.",
  "[31:05] 이거 기말에 계산 문제로 하나 나갑니다. 중점 공식은 꼭 외워 오세요.",
  "[32:40] 다음 시간에는 총수입과 탄력성을 같이 볼게요.",
].join("\n");

const sources: Source[] = [
  source("n-da-cancel", "notice", "da", "12월 3일(목) 수업 안내", "LMS 공지 · 12/01 09:10 · rev 2", "공지 rev 2",
    "12월 3일(목) 수업 안내\n\n12월 3일(목) 수업은 학회 참석으로 휴강합니다. 보강 일정은 추후 공지하겠습니다.\n기말 프로젝트 조 편성은 예정대로 진행합니다.",
    "학회 참석으로 휴강합니다", { note: "제목은 ‘수업 안내’뿐이에요. 제목만 있던 rev 1(11/30 18:02)이 아니라 rev 2 본문에서 휴강을 판정했어요." }),
  source("v-po-13", "video", "po", "현대시 읽기 · 13주차 강의 영상", "13주차 강의 영상 · ▶ 18:42 · 전사", "▶ 18:42",
    "[18:20] 오늘은 엘리엇의 「황무지」 1부까지 봤어요. 나머지는 다음 시간에 이어서 할게요.\n[18:42] 아, 그리고 다음 주 금요일에 쪽지시험 볼 거예요. 범위는 엘리엇까지. 공지는 따로 올릴게요.\n[19:05] 질문 있으면 남아서 하세요.",
    "다음 주 금요일에 쪽지시험 볼 거예요", { timecode: "18:42", note: "12/03 07:30 공지 스냅샷에는 같은 내용이 없어요. ‘다음 주’의 기준일(강의한 12/1인지 보는 날인지)이 모호해서 날짜는 후보로만 올렸어요." }),
  source("n-ec-quiz", "notice", "ec", "퀴즈 3 안내", "LMS 공지 · 12/01 09:00 · rev 1", "공지 rev 1",
    "퀴즈 3 안내\n\n퀴즈 3은 12월 4일(금) 18시까지 응시하시기 바랍니다. 문항은 10개이며 범위는 13주차 탄력성까지입니다.\n제출은 LMS 퀴즈 메뉴에서 직접 합니다.",
    "12월 4일(금) 18시까지"),
  source("v-ec-13", "video", "ec", "경제학 기초 · 13주차 강의 영상", "13주차 강의 영상 · ▶ 31:05 · 전사", "▶ 31:05",
    EC_LECTURE, "기말에 계산 문제로 하나 나갑니다", { timecode: "31:05", note: "전사 52:10 중 시험을 언급한 곳은 이 구간뿐이에요." }),
  source("n-da-team", "notice", "da", "기말 프로젝트 조 편성", "LMS 공지 · 12/02 16:40 · rev 1", "공지 rev 1",
    "기말 프로젝트 조 편성\n\n기말 프로젝트는 3인 1조로 진행합니다. 조장은 12월 10일(목)까지 조원 명단을 제출해 주세요.",
    "조장은 12월 10일(목)까지"),
  source("n-ta-room", "notice", "ta", "실습실 변경 안내", "LMS 공지 · 12/03 08:55 · rev 1", "공지 rev 1",
    "실습실 변경 안내\n\n오늘(12/3) 수업부터 실습실을 정보관 304호로 옮깁니다. 실습 2 마감 12월 7일(월) 23:59은 변동 없습니다.",
    "실습실을 정보관 304호로", { note: "로그인을 이어받은 뒤 텍스트 분석에서 새로 확인한 공지예요." }),
  source("t-ec-142", "textbook", "ec", "경제학 기초 교재", "교재 p.142 · 자료에만 있음", "교재 p.142",
    "탄력성은 기울기가 아니라 ‘변화율의 비율’이다. 같은 직선 수요곡선 위에서도 점마다 탄력성이 다르다.",
    "‘변화율의 비율’", { note: "강의에서는 말하지 않은 정의예요." }),
  source("n-ec-bonus", "notice", "ec", "보충 퀴즈 안내", "LMS 공지 · 11/27 · rev 1", "공지 rev 1",
    "보충 퀴즈 안내\n\n보충 퀴즈는 기말 전 주 중 하루에 진행합니다. 날짜는 확정되면 다시 알리겠습니다.", "기말 전 주 중 하루"),
  source("v-ta-12", "video", "ta", "텍스트 분석 · 12주차 강의 영상", "12주차 강의 영상 · ▶ 41:20 · 전사", "▶ 41:20",
    "[41:20] 실습 2는 토큰화부터 하세요. 불용어 목록은 제가 올린 파일을 쓰면 됩니다.", "토큰화부터 하세요",
    { timecode: "41:20", note: "공지와 대조를 보류했어요. 공지에는 아직 없는 내용이에요." }),
  source("n-wr-draft", "notice", "wr", "초안 제출일 변경", "LMS 공지 · 11/30 14:20 · rev 2", "공지 rev 2",
    "초안 제출일 변경\n\n전공 글쓰기 초안 제출일을 12월 1일에서 12월 8일(화) 23:59로 변경합니다.", "12월 8일(화) 23:59로 변경"),
];

const at = (id: string) => sources.find(s => s.id === id)!;
const lineSpan = (id: string, text: string): Span | null => span(at(id).body, text);

function block(id: string, type: Block["type"], text: string, extra: Partial<Block> = {}): Block {
  return { id, type, text, by: "student", provenance: "user-authored", ...extra };
}

const lecture: NoteDoc = {
  id: "lec13", title: "13주차 · 탄력성", icon: "탄", courseId: "ec", week: 13, kind: "강의 노트", version: 4, savedAt: "09:41",
  blocks: [
    block("l1", "p", "가격이 1% 오를 때 수요량이 몇 % 줄어드는지가 가격탄력성. 교수님이 기말에 계산 문제로 낸다고 했다."),
    block("l2", "h2", "핵심"),
    block("l3", "todo", "탄력성 공식 손으로 두 번 써 보기", { checked: false }),
    block("l4", "todo", "31:05 구간 다시 듣기", { checked: true }),
    block("l5", "callout", "퀴즈 3 · 12/4(금) 18:00 마감 · 13주차 범위 10문항 · 제출은 LMS에서 직접", { emphasis: "D-1" }),
    block("seg1", "segment", "이거 기말에 계산 문제로 하나 나갑니다. 중점 공식은 꼭 외워 오세요.",
      { sourceIds: ["v-ec-13"], caption: "13주차 강의 영상 · 31:05 – 32:40 · 전사 rev 1", by: "agent", provenance: "original" }),
    block("clip1", "clip", "퀴즈 3은 12월 4일(금) 18시까지 응시하시기 바랍니다. 문항은 10개이며 범위는 13주차 탄력성까지입니다.",
      { sourceIds: ["n-ec-quiz"], by: "agent", provenance: "original" }),
    block("l8", "toggle", "공식 정리", { open: false }),
    block("quote1", "textbook", "탄력성은 기울기가 아니라 ‘변화율의 비율’이다.",
      { sourceIds: ["t-ec-142"], caption: "교재 p.142 · 자료에만 있음 (강의에서 말하지 않음)", by: "agent", provenance: "original" }),
    block("l10", "divider", ""),
    block("h-ai", "h3", "에이전트 요약"),
    block("l12", "embed", "보드 · 기말 지도"),
    block("l13", "p", ""),
  ],
};
const emptyNote = (id: string, title: string, icon: string, courseId: string, week: number, kind: NoteDoc["kind"]): NoteDoc => ({
  id, title, icon, courseId, week, kind, version: 1, savedAt: "어제 21:40",
  blocks: [block(id + "-1", "p", title + " — 아직 비어 있어요."), block(id + "-2", "p", "")],
});

const board: BoardDoc = {
  id: "main", title: "기말 지도", subtitle: "보드 · 경제학 기초",
  frames: [
    { id: "f1", x: 40, y: 96, w: 552, h: 436, title: "퀴즈 3 · 13주차", sub: "12/4(금) 18:00", slots: [], by: "student" },
    { id: "f2", x: 632, y: 96, w: 552, h: 436, title: "기말 범위", sub: "빈 칸에 끌어다 놓기", slots: [[24, 24], [288, 24], [24, 232], [288, 232]], by: "student" },
  ],
  items: [
    { id: "b1", type: "card", x: 64, y: 124, kind: "공지", courseId: "ec", title: "퀴즈 3 범위: 13주차 탄력성까지", body: "12/4(금) 18:00 마감. 10문항, 계산 문제 2개가 나온다고 해요.", sourceId: "n-ec-quiz", sourceLabel: "원문 · LMS 공지 · 12/01 09:00 · rev 1", timecode: null, from: null, by: "student" },
    { id: "s1", type: "sticky", x: 384, y: 268, color: "lemon", rot: -2.5, text: "탄력성 공식 다시 보기!!", by: "student" },
    { id: "s2", type: "sticky", x: 88, y: 330, color: "mint", rot: 1.8, text: "계산 2문제 = 공식 그대로", by: "student" },
    { id: "b2", type: "card", x: 64, y: 600, kind: "강의", courseId: "ec", title: "“기말에 계산 문제로 하나”", body: "중점 공식은 꼭 외워 오라고 강조.", sourceId: "v-ec-13", sourceLabel: "원문 · 13주차 강의 · 31:05–32:40 · 전사", timecode: "31:05", from: null, by: "student" },
    { id: "n1", type: "note", x: 336, y: 610, noteId: "lec13", title: "13주차 · 탄력성", lines: ["가격탄력성 = 수요량 변화율 ÷ 가격 변화율", "31:05 ‘기말 계산 문제’", "할 일 2개"], by: "student" },
    { id: "s3", type: "sticky", x: 700, y: 596, color: "rose", rot: 2.2, text: "엘리엇까지가 쪽지시험 범위?", by: "student" },
  ],
  arrows: [{ id: "a1", from: "b1", to: "s1", label: "", sourceId: null, by: "student" }],
};

export const demoFixtures: DemoFixtures = {
  today: { iso: "2026-12-03T09:41:00+09:00", dateLabel: "12월 3일 목", weekLabel: "2학기 14주차", time: "09:41", resumedTime: "09:43", dayIndex: 3, stale: "12/02 21:40" },
  run: { id: "7f3a", label: "07:30 수집", window: "07:30:12–07:31:48", duration: "1분 36초", cost: "$0.22", budget: "$5.00",
    task: "6과목을 병렬로 읽고, 제목이 아니라 본문으로 새 것을 판정해요. 못 읽은 과목은 ‘모름’으로 남겨요.",
    handoffSince: "07:30", waited: "2:11", waitedAfter: "2:13", expires: "4:59" },
  courses: [
    { id: "da", name: "데이터 분석 입문", swatch: "sky", glyph: "데", schedule: "화·목 10:30", room: "조만식기념관 412", status: "collected", stages: ["done", "done", "done", "done"], newCount: 2, collectedAt: "07:31:02", resumedAt: null, next: "오늘 10:30 휴강", due: "D-7 기말 조 명단", cost: "$0.04" },
    { id: "ta", name: "텍스트 분석", swatch: "lilac", glyph: "텍", schedule: "목 15:00 · 금 10:30", room: "B103", status: "awaiting-auth", stages: ["wait", "none", "none", "none"], newCount: 1, collectedAt: "07:30:58", resumedAt: "09:43:10", next: "오늘 15:00", due: "D-4 실습 2", cost: "$0.00" },
    { id: "fm", name: "금융시장론", swatch: "peach", glyph: "금", schedule: "월·수 13:30", room: "경상관 203", status: "failed", stages: ["done", "done", "fail", "none"], newCount: 0, collectedAt: "07:31:40", resumedAt: null, next: "12/7(월) 13:30", due: "모름", cost: "$0.01" },
    { id: "ec", name: "경제학 기초", swatch: "mint", glyph: "경", schedule: "월·수 10:30", room: "경상관 105", status: "collected", stages: ["done", "done", "done", "done"], newCount: 2, collectedAt: "07:31:20", resumedAt: null, next: "12/7(월) 10:30", due: "D-1 퀴즈 3", cost: "$0.09" },
    { id: "po", name: "현대시 읽기", swatch: "lemon", glyph: "현", schedule: "화·목 13:30", room: "인문관 301", status: "collected", stages: ["done", "done", "done", "done"], newCount: 1, collectedAt: "07:31:35", resumedAt: null, next: "오늘 13:30", due: "후보 쪽지시험", cost: "$0.06" },
    { id: "wr", name: "전공 글쓰기", swatch: "rose", glyph: "글", schedule: "화 15:00", room: "인문관 204", status: "collected", stages: ["done", "done", "done", "done"], newCount: 0, collectedAt: "07:31:48", resumedAt: null, next: "12/8(화) 15:00", due: "12/8 초안", cost: "$0.02" },
  ],
  sources,
  inbox: [
    { id: "i1", courseId: "da", kind: "휴강", time: "12/01 09:10", title: "데이터 분석 입문, 오늘 10:30 수업 휴강",
      summary: "오늘 첫 수업이 없어요. 다음 수업은 13:30 현대시 읽기, 보강 일정은 아직 공지 전이에요.", sourceId: "n-da-cancel",
      why: "제목만 있던 rev 1(11/30 18:02)이 아니라 rev 2 본문에서 판정했어요.", dday: null, action: null, afterResume: false },
    { id: "i3", courseId: "po", kind: "영상에서만", time: "13주차 ▶ 18:42", title: "쪽지시험 예고 — 날짜는 후보예요",
      summary: "공지에는 없고 13주차 강의 영상에서만 나왔어요. ‘다음 주’의 기준일이 모호해서 후보로만 올렸어요.", sourceId: "v-po-13",
      why: "12/03 07:30 공지 스냅샷에는 같은 내용이 없어요.", dday: null, action: { label: "날짜 확정하기", target: { kind: "view", view: "calendar" } }, afterResume: false },
    { id: "i2", courseId: "ec", kind: "마감", time: "12/01 09:00", title: "퀴즈 3 · 내일 18:00 마감",
      summary: "13주차 범위, 10문항. 제출은 LMS에서 직접 해요. 에이전트는 대신 제출하지 않아요.", sourceId: "n-ec-quiz",
      why: null, dday: "D-1", action: { label: "LMS에서 제출하기 ↗", target: { kind: "lms", label: "LMS 과제 페이지는 학교 사이트에서 열려요 · 제출은 거기서 직접" } }, afterResume: false },
    { id: "i4", courseId: "ec", kind: "복습", time: "07:32", title: "13주차 강의 복습 노트가 준비됐어요",
      summary: "전사 52:10 · 핵심 구간 6 · 시험 언급 1. 확인하고 저장하면 확정돼요.", sourceId: "v-ec-13",
      why: null, dday: null, action: { label: "확인하러 가기", target: { kind: "view", view: "notes", sub: "study" } }, afterResume: false },
    { id: "i5", courseId: "da", kind: "공지", time: "12/02 16:40", title: "기말 프로젝트 조 편성 — 12/10까지 명단",
      summary: "3인 1조. 조장이 12/10(목)까지 조원 명단을 제출해요.", sourceId: "n-da-team", why: null, dday: null, action: null, afterResume: false },
    { id: "i6", courseId: "ta", kind: "공지", time: "12/03 08:55", title: "15:00 수업부터 실습실 변경 — 정보관 304",
      summary: "오늘 15:00 수업부터 장소가 바뀌어요. 실습 2 마감 12/7(월) 23:59은 그대로예요.", sourceId: "n-ta-room", why: null, dday: null, action: null, afterResume: true },
  ],
  needs: [
    { id: "need-login", key: "login", chip: "지금 필요해요", title: "텍스트 분석 — 로그인이 필요해요", meta: "세션 만료 → 자동 로그인 1회 → 응답 없음 · 반복 시도 안 함",
      why: "로그인을 이어받아야 15:00 수업 공지를 확인할 수 있어요", consequence: "이어받기 전까지 텍스트 분석의 새 공지는 ‘모름’으로 남아요",
      primary: "로그인 이어받기", target: { kind: "handoff" }, courseIds: ["ta"] },
    { id: "need-login-all", key: "login", chip: "지금 필요해요", title: "학교 로그인 — 6과목 모두 멈춤", meta: "학교 세션 만료 → 자동 로그인 1회 → 응답 없음 · 반복 시도 안 함",
      why: "이어받으면 멈춘 지점부터 다시 모아요", consequence: "아래 목록은 12/02 21:40 수집 기준이에요 · 오늘 새로 온 것은 모름",
      primary: "로그인 이어받기", target: { kind: "handoff" }, courseIds: ["da", "ta", "fm", "ec", "po", "wr"] },
    { id: "need-draft", key: "draft", chip: "확인 필요", title: "13주차 복습 노트 — 확인을 기다려요", meta: "에이전트 초안 · 근거 6 · 07:32 작성",
      why: "꾹 눌러 확인하고 저장하면 확정돼요", consequence: "확인 전에는 초안으로만 보여요",
      primary: "확인하러 가기", target: { kind: "view", view: "notes", sub: "study" }, courseIds: ["ec"] },
    { id: "need-candidate", key: "candidate", chip: "날짜 확인", title: "쪽지시험 날짜 — 후보 2개", meta: "현대시 읽기 · 강의 영상에서만 나온 일정",
      why: "‘다음 주 금요일’이 12/4인지 12/11인지 골라 주세요", consequence: "고르기 전에는 캘린더에 후보로만 있어요",
      primary: "날짜 고르기", target: { kind: "view", view: "calendar" }, courseIds: ["po"] },
    { id: "need-retry", key: "retry", chip: "수집 멈춤", title: "07:30 수집 — 6과목 모두 못 읽었어요", meta: "학교 서버 응답 없음 · 10:00에 자동으로 다시 시도",
      why: "과목마다 다시 시도할 수 있어요", consequence: "아래 목록은 12/02 21:40 수집 기준이에요 · 오늘 새로 온 것은 모름",
      primary: "과목별로 다시 시도", target: { kind: "view", view: "courses" }, courseIds: ["da", "ta", "fm", "ec", "po", "wr"] },
  ],
  classes: [
    { courseId: "da", title: "데이터 분석 입문", start: 10.5, end: 11.75, note: "10:30–11:45 · 학회 참석 휴강", resumedNote: null, cancelled: true, sourceId: "n-da-cancel" },
    { courseId: "po", title: "현대시 읽기", start: 13.5, end: 14.75, note: "13:30–14:45 · 인문관 301", resumedNote: null, cancelled: false, sourceId: null },
    { courseId: "ta", title: "텍스트 분석", start: 15, end: 16.25, note: "15:00–16:15 · B103", resumedNote: "15:00–16:15 · 정보관 304로 변경", cancelled: false, sourceId: "n-ta-room" },
  ],
  deadlines: [
    { id: "d1", dday: "D-1", title: "퀴즈 3", courseId: "ec", when: "12/4(금) 18:00", note: "13주차 범위 · 10문항", staleNote: null, far: false },
    { id: "d2", dday: "D-4", title: "실습 2", courseId: "ta", when: "12/7(월) 23:59", note: "12/03 공지 본문에서 확인 · 변동 없음", staleNote: "12/02 수집 기준 · 오늘 갱신 못 함", far: true },
    { id: "d3", dday: "D-7", title: "기말 조 명단", courseId: "da", when: "12/10(목)", note: "공지 본문에서 추출", staleNote: "12/02 수집 기준", far: true },
  ],
  todos: [
    { id: "t1", text: "퀴즈 3 연습문제 풀기", courseId: "ec" },
    { id: "t2", text: "탄력성 공식 손으로 두 번 써 보기", courseId: "ec" },
    { id: "t3", text: "조원에게 명단 물어보기", courseId: "da" },
  ],
  plan: {
    days: ["30", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"],
    dows: ["월", "화", "수", "목", "금", "토", "일", "월", "화", "수", "목", "금"], todayIndex: 3, range: "11/30 – 12/11",
    rows: [
      { kind: "group", label: "경제학 기초 · 퀴즈 3" },
      { kind: "task", id: "p1", name: "13주차 복습 노트 읽기", courseId: "ec", start: 1, span: 2, progress: 0.43, who: "me", deps: [], study: true },
      { kind: "task", id: "p2", name: "연습문제 3개", courseId: "ec", start: 3, span: 1, progress: 0, who: "agent", deps: ["p1"] },
      { kind: "milestone", id: "m1", name: "퀴즈 3 · LMS 마감", courseId: "ec", at: 4.75, deps: ["p2"], lock: "18:00" },
      { kind: "group", label: "텍스트 분석 · 실습 2" },
      { kind: "task", id: "p3", name: "실습 2 데이터 정리", courseId: "ta", start: 4, span: 2, progress: 0, who: "me", deps: [] },
      { kind: "task", id: "p4", name: "실습 2 초안", courseId: "ta", start: 6, span: 1, progress: 0, who: "me", deps: ["p3"] },
      { kind: "milestone", id: "m2", name: "실습 2 · LMS 마감", courseId: "ta", at: 7.98, deps: ["p4"], lock: "23:59" },
      { kind: "group", label: "데이터 분석 입문 · 기말" },
      { kind: "task", id: "p5", name: "조원 모으기", courseId: "da", start: 5, span: 3, progress: 0, who: "me", deps: [] },
      { kind: "milestone", id: "m3", name: "기말 조 명단 · 마감", courseId: "da", at: 10.5, deps: ["p5"], lock: "12/10" },
    ],
  },
  week: {
    label: "11월 30일 – 12월 6일",
    days: [{ dow: "월", date: 30 }, { dow: "화", date: 1 }, { dow: "수", date: 2 }, { dow: "목", date: 3 }, { dow: "금", date: 4 }, { dow: "토", date: 5 }, { dow: "일", date: 6 }],
    events: [
      { id: "w1", day: 0, courseId: "ec", title: "경제학 기초", start: 10.5, end: 11.75, kind: "class", cancelled: false, sourceId: null },
      { id: "w2", day: 0, courseId: "fm", title: "금융시장론", start: 13.5, end: 14.75, kind: "class", cancelled: false, sourceId: null },
      { id: "w3", day: 1, courseId: "da", title: "데이터 분석 입문", start: 10.5, end: 11.75, kind: "class", cancelled: false, sourceId: null },
      { id: "w4", day: 1, courseId: "po", title: "현대시 읽기", start: 13.5, end: 14.75, kind: "class", cancelled: false, sourceId: null },
      { id: "w5", day: 1, courseId: "wr", title: "전공 글쓰기", start: 15, end: 16.25, kind: "class", cancelled: false, sourceId: null },
      { id: "w6", day: 2, courseId: "ec", title: "경제학 기초", start: 10.5, end: 11.75, kind: "class", cancelled: false, sourceId: null },
      { id: "w7", day: 2, courseId: "fm", title: "금융시장론", start: 13.5, end: 14.75, kind: "class", cancelled: false, sourceId: null },
      { id: "w8", day: 3, courseId: "da", title: "데이터 분석 입문", start: 10.5, end: 11.75, kind: "class", cancelled: true, sourceId: "n-da-cancel" },
      { id: "w9", day: 3, courseId: "po", title: "현대시 읽기", start: 13.5, end: 14.75, kind: "class", cancelled: false, sourceId: null },
      { id: "w10", day: 3, courseId: "ta", title: "텍스트 분석", start: 15, end: 16.25, kind: "class", cancelled: false, sourceId: "n-ta-room" },
      { id: "w11", day: 4, courseId: "ta", title: "텍스트 분석", start: 10.5, end: 11.75, kind: "class", cancelled: false, sourceId: null },
      { id: "w12", day: 4, courseId: "ec", title: "퀴즈 3 연습", start: 16, end: 17, kind: "study", cancelled: false, sourceId: null },
    ],
    allDay: [
      { id: "ad1", day: 1, text: "초안 제출 23:59", courseId: "wr", kind: "superseded", note: "전공 글쓰기 · 12/8로 변경됨", sourceId: "n-wr-draft" },
      { id: "ad2", day: 3, text: "퀴즈 범위 13주차", courseId: "ec", kind: "note", note: null, sourceId: "n-ec-quiz" },
      { id: "ad3", day: 4, text: "18:00 퀴즈 3", courseId: "ec", kind: "milestone", note: "경제학 기초 · LMS 마감", sourceId: "n-ec-quiz" },
      { id: "ad4", day: 2, text: "영상에서만 · 실습 힌트", courseId: "ta", kind: "video", note: "텍스트 분석 · 12주차 영상 41:20 · 공지 대조 보류", sourceId: "v-ta-12" },
    ],
  },
  candidates: [
    { id: "c1", courseId: "po", kind: "영상에서만", title: "현대시 읽기 · 쪽지시험", why: "‘다음 주’의 기준일(강의 날짜 또는 시청 날짜)이 모호해요. 12/03 07:30 공지에는 없어요.",
      sourceId: "v-po-13", options: [{ label: "12/4(금)", day: 4 }, { label: "12/11(금)", day: null }] },
    { id: "c2", courseId: "ec", kind: "공지", title: "경제학 기초 · 보충 퀴즈", why: "“기말 전 주 중 하루” — 날짜가 본문에 없어요. 확정 공지가 오면 자동으로 바뀌어요.",
      sourceId: "n-ec-bonus", options: [] },
  ],
  subWorkers: [
    { id: "s-ta", parent: "ta", name: "로그인 이어받기", detail: "smartID · 서버 브라우저", status: "wait", word: "필요해요", time: "2:11 대기", action: "이어받기" },
    { id: "s-fm", parent: "fm", name: "본문 다시 읽기", detail: "10:00 자동 재시도 예약", status: "scheduled", word: "예약됨", time: "본문 단계 실패", action: null },
    { id: "s-ec1", parent: "ec", name: "전사 · 13주차 영상", detail: "52:10 · 핵심 구간 6", status: "done", word: "완료", time: "2분 11초 · $0.05", action: null },
    { id: "s-ec2", parent: "ec", name: "복습 노트 초안", detail: "근거 6 · 확인 필요", status: "review", word: "확인 필요", time: "07:32 · $0.03", action: null, study: true },
  ],
  tools: [
    { name: "LMS 읽기", allowed: true, detail: "6회" }, { name: "영상 전사", allowed: true, detail: "1회" },
    { name: "노트 · 보드 제안", allowed: true, detail: "제안만" }, { name: "캘린더 제안", allowed: true, detail: "제안만" },
    { name: "과제 제출", allowed: false, detail: "잠김" }, { name: "LMS 쓰기", allowed: false, detail: "잠김" },
  ],
  activity: [
    { time: "07:32", text: "13주차 복습 노트 초안 작성 · 근거 6" },
    { time: "07:31", text: "6과목 수집 · 부분 성공 4/6 · 금융시장론 본문 실패" },
    { time: "07:30", text: "텍스트 분석 세션 만료 → 자동 로그인 1회 → 멈춤" },
  ],
  usage: { spent: "US$3.20", limit: "US$5.00", fraction: 0.64, parts: [{ label: "전사", amount: "2.10", fraction: 0.42 }, { label: "요약", amount: "1.10", fraction: 0.22 }] },
  board,
  notes: [
    lecture,
    { id: "study", title: "13주차 복습 노트", icon: "복", courseId: "ec", week: 13, kind: "복습", version: 1, savedAt: "07:32", blocks: [] },
    emptyNote("memo1", "퀴즈 3 메모", "퀴", "ec", 13, "메모"),
    emptyNote("lecd", "13주차 · 회귀", "회", "da", 13, "강의 노트"),
    emptyNote("lect", "실습 2 정리", "실", "ta", 13, "메모"),
    emptyNote("lecp", "엘리엇 읽기", "엘", "po", 13, "강의 노트"),
  ],
  noteTree: [
    { courseId: "ec", open: true, noteIds: ["study", "lec13", "memo1"] },
    { courseId: "da", open: false, noteIds: ["lecd"] },
    { courseId: "ta", open: false, noteIds: ["lect"] },
    { courseId: "fm", open: false, noteIds: [] },
    { courseId: "po", open: false, noteIds: ["lecp"] },
    { courseId: "wr", open: false, noteIds: [] },
  ],
  study: {
    noteId: "study", draftHash: "7c1e…a04", drafted: "07:32",
    integrity: "청크 12 · 자가 테스트 2 · 체크포인트 4 · 전사 52:10 · 핵심 구간 6",
    initialRead: [0, 1],
    units: [
      { title: "가격탄력성이란", question: "가격이 오르면 수요량은 얼마나 줄까?", body: "가격탄력성은 가격이 1% 변할 때 수요량이 몇 % 변하는지예요. 값이 1보다 크면 탄력적, 작으면 비탄력적이라고 해요.",
        quote: { timecode: "12:40", text: "탄력성은 결국 ‘얼마나 민감하냐’예요.", sourceId: "v-ec-13", span: lineSpan("v-ec-13", "탄력성은 결국 ‘얼마나 민감하냐’예요.") }, locator: "교재 p.138 · 강의와 자료 모두" },
      { title: "탄력적 vs 비탄력적", question: "쌀과 영화표 중 어느 쪽이 더 탄력적일까?", body: "대체재가 많고 지출 비중이 크면 탄력적이에요. 필수재는 가격이 올라도 수요량이 잘 줄지 않아요.", quote: null, locator: "교재 p.140" },
      { title: "중점 공식", question: "왜 두 점의 평균으로 나눌까?", body: "오를 때와 내릴 때 같은 값을 얻으려고 변화율의 분모에 평균을 써요. 기말 계산 문제는 이 공식으로 나와요.",
        quote: { timecode: "31:05", text: "이거 기말에 계산 문제로 하나 나갑니다. 중점 공식은 꼭 외워 오세요.", sourceId: "v-ec-13", span: lineSpan("v-ec-13", "이거 기말에 계산 문제로 하나 나갑니다. 중점 공식은 꼭 외워 오세요.") }, locator: "교재 p.142 · 자료에만 있는 정의 포함" },
      { title: "총수입과 탄력성", question: "가격을 올리면 매출은 늘까?", body: "비탄력적이면 가격을 올릴 때 총수입이 늘고, 탄력적이면 줄어요. 퀴즈 3의 응용 문항이 여기서 나와요.", quote: null, locator: "교재 p.145" },
    ],
    questions: [
      { q: "가격이 10% 오를 때 수요량이 15% 줄면 탄력성은?", a: "1.5 · 탄력적" },
      { q: "탄력성 0.4인 재화의 가격을 올리면 총수입은?", a: "늘어요 · 비탄력적" },
    ],
  },
  segments: [
    { timecode: "31:05", title: "‘기말에 계산 문제로 하나’", why: "시험 언급 · 공지 퀴즈 3 범위와 겹침", sourceId: "v-ec-13" },
    { timecode: "12:40", title: "탄력성의 정의", why: "교재 p.138과 같은 설명", sourceId: "v-ec-13" },
    { timecode: "30:40", title: "중점 공식", why: "영상에서만 · 교재에는 예시 없음", sourceId: "v-ec-13" },
  ],
  initialProposals: [{ kind: "note-summary", noteId: "lec13", afterBlockId: "h-ai" }],
  agent: {
    arrange: {
      moves: [
        { id: "b2", x: 656, y: 120, label: "‘31:05 기말 계산’ 카드를 기말 범위 칸으로", reason: "퀴즈 3 범위(13주차)와 겹치는 강의 구간이에요", sourceId: "v-ec-13" },
        { id: "n1", x: 920, y: 120, label: "‘13주차 · 탄력성’ 노트를 옆 칸으로", reason: "31:05 구간을 정리한 내 노트예요", sourceId: null },
        { id: "s3", x: 978, y: 630, label: "쪽지시험 스티키를 다른 과목 묶음으로", reason: "현대시 읽기 일정이라 경제학 범위와 떼어 뒀어요", sourceId: "v-po-13" },
      ],
      frame: { id: "fa", x: 940, y: 600, w: 260, h: 240, title: "현대시 · 쪽지시험", sub: "다른 과목", slots: [], by: "agent" },
      arrows: [
        { id: "ag1", from: "b1", to: "b2", label: "퀴즈 3 범위 ↔ 31:05 ‘기말 계산’", sourceId: "n-ec-quiz", by: "agent" },
        { id: "ag2", from: "b2", to: "n1", label: "근거 · 전사 31:05", sourceId: "v-ec-13", by: "agent" },
      ],
      sticky: { id: "g-st", type: "sticky", x: 684, y: 384, color: "lemon", rot: -1.5, text: "탄력성 계산 연습 2문제 만들까요?", by: "agent" },
    },
    quiz: {
      cards: [
        { title: "Q1 · 가격탄력성 계산", body: "가격이 10% 오를 때 수요량이 15% 줄면 탄력성은?" },
        { title: "Q2 · 탄력적/비탄력적", body: "탄력성 0.4인 재화의 가격을 올리면 총수입은?" },
        { title: "Q3 · 31:05 공식", body: "중점 공식으로 탄력성을 구하는 이유는?" },
      ],
      sourceId: "n-ec-quiz", sourceLabel: "근거 · 퀴즈 3 공지 rev 1 · 전사 31:05", origin: { x: 64, y: 880 }, gap: 264,
    },
    notes: {
      "note-summary": { title: "노트 요약", sourceIds: ["n-ec-quiz", "v-ec-13", "t-ec-142"],
        text: "31:05에서 교수님이 ‘기말에 계산 문제로 하나’라고 말했고, 퀴즈 3 범위(13주차)와 겹쳐요. 중점 공식으로 탄력성을 구하는 연습 2문제를 해 두면 둘 다 대비돼요. 교재 p.142의 정의는 강의에서는 말하지 않은 부분이에요." },
      "note-quiz": { title: "퀴즈로", sourceIds: ["n-ec-quiz", "v-ec-13"],
        text: "Q1. 가격이 10% 오를 때 수요량이 15% 줄면 가격탄력성은? (1.5, 탄력적) · Q2. 중점 공식을 쓰는 이유는? (오를 때와 내릴 때 같은 값)" },
      "note-continue": { title: "이어 쓰기", sourceIds: ["n-ec-quiz", "v-ec-13"],
        text: "이 노트의 핵심은 세 가지예요. 탄력성은 변화율의 비율이고, 기말에 중점 공식 계산이 나오며, 퀴즈 3(12/4 18:00)도 같은 범위예요." },
    },
  },
};
