/* data.js — synthetic data only (content from ui-library/product screens; the look is new).
   Shapes follow the library's react components: FleetAgent (AgentFleet.tsx), GanttItem (CourseGantt.tsx),
   ScheduleEvent (CourseSchedule.tsx), AccessTool (ToolAccessMap.tsx). */
(() => {
  const COURSES = [
    { id: "da", name: "데이터 분석 입문", sw: "sky", glyph: "데", sched: "화·목 10:30", room: "조만식기념관 412", status: "ok", newN: 2, t: "07:31:02", pipe: ["d", "d", "d", "d"], next: "오늘 10:30 휴강", due: "D-7 기말 조 명단", cost: "$0.04" },
    { id: "ta", name: "텍스트 분석", sw: "lilac", glyph: "텍", sched: "목 15:00 · 금 10:30", room: "B103", status: "auth", newN: 1, t: "07:30:58", tResumed: "09:43:10", pipe: ["w", "", "", ""], next: "오늘 15:00", due: "D-4 실습 2", cost: "$0.00" },
    { id: "fm", name: "금융시장론", sw: "peach", glyph: "금", sched: "월·수 13:30", room: "경상관 203", status: "fail", newN: 0, t: "07:31:40", pipe: ["d", "d", "x", ""], next: "12/7 월 13:30", due: "모름", cost: "$0.01" },
    { id: "ec", name: "경제학 기초", sw: "mint", glyph: "경", sched: "월·수 10:30", room: "경상관 105", status: "ok", newN: 2, t: "07:31:20", pipe: ["d", "d", "d", "d"], next: "12/7 월 10:30", due: "D-1 퀴즈 3", cost: "$0.09", lit: true },
    { id: "po", name: "현대시 읽기", sw: "lemon", glyph: "현", sched: "화·목 13:30", room: "인문관 301", status: "ok", newN: 1, t: "07:31:35", pipe: ["d", "d", "d", "d"], next: "오늘 13:30", due: "후보 쪽지시험", cost: "$0.06" },
    { id: "wr", name: "전공 글쓰기", sw: "rose", glyph: "글", sched: "화 15:00", room: "인문관 204", status: "ok", newN: 0, t: "07:31:48", pipe: ["d", "d", "d", "d"], next: "12/8 화 15:00", due: "12/8 초안", cost: "$0.02" },
  ];
  const STATUS = {
    ok: { word: "수집됨", cls: "ok", icon: "check" },
    auth: { word: "인증 대기", cls: "need", icon: "lock" },
    fail: { word: "실패", cls: "fail", icon: "x" },
    run: { word: "수집 중", cls: "run", icon: "refresh" },
    check: { word: "확인 중", cls: "run", icon: "clock" },
    queue: { word: "대기", cls: "queue", icon: "clock" },
    budget: { word: "한도 대기", cls: "queue", icon: "clock" },
  };
  const KINDS = { "휴강": "k-cancel", "마감": "k-due", "영상에서만": "k-video", "복습": "k-review", "공지": "k-notice" };

  const INBOX = [
    { id: "i1", course: "da", kind: "휴강", time: "12/01 09:10", title: "데이터 분석 입문, 오늘 10:30 수업 휴강",
      sum: "오늘 첫 수업이 없어요. 다음 수업은 13:30 현대시 읽기, 보강 일정은 아직 공지 전이에요.",
      quote: "12월 3일(목) 수업은 <mark>학회 참석으로 휴강합니다</mark>. 보강 일정은 추후 공지하겠습니다.",
      src: "LMS 공지 · 12/01 09:10 · rev 2", why: "제목만 있던 rev 1(11/30 18:02)이 아니라 rev 2 본문에서 판정했어요." },
    { id: "i2", course: "ec", kind: "마감", dday: "D-1", time: "12/01 09:00", title: "퀴즈 3 · 내일 18:00 마감",
      sum: "8주차 범위, 10문항. 제출은 LMS에서 직접 해요. 에이전트는 대신 제출하지 않아요.",
      quote: "퀴즈 3은 <mark>12월 4일(금) 18시까지</mark> 응시하시기 바랍니다. 문항은 10개입니다.",
      src: "LMS 공지 · 12/01 09:00 · rev 1", act: ["LMS에서 제출하기 ↗", null] },
    { id: "i3", course: "po", kind: "영상에서만", time: "7주차 18:42", title: "쪽지시험 예고 — 날짜는 후보예요",
      sum: "공지에는 없고 7주차 강의 영상에서만 나왔어요. ‘다음 주’의 기준일이 모호해서 후보로만 올렸어요.",
      quote: "<mark>다음 주 금요일에 쪽지시험</mark> 볼 거예요. 범위는 엘리엇까지.",
      src: "7주차 강의 영상 · 18:42 · 전사", why: "12/03 07:30 공지 스냅샷에는 같은 내용이 없어요.", act: ["날짜 확정하기", "calendar"] },
    { id: "i4", course: "ec", kind: "복습", time: "07:32", title: "8주차 강의 복습 노트가 준비됐어요",
      sum: "전사 52:10 · 핵심 구간 6 · 시험 언급 1. 확인하고 저장하면 확정돼요.",
      quote: "이거 <mark>기말에 계산 문제로 하나 나갑니다</mark>. 중점 공식은 꼭 외워 오세요.",
      src: "8주차 강의 영상 · 31:05 · 전사", act: ["확인하러 가기", "notes:study"] },
    { id: "i5", course: "da", kind: "공지", time: "12/02 16:40", title: "기말 프로젝트 조 편성 — 12/10까지 명단",
      sum: "3인 1조. 조장이 12/10(목)까지 조원 명단을 제출해요.",
      quote: "기말 프로젝트는 3인 1조로 진행합니다. <mark>조장은 12월 10일(목)까지</mark> 조원 명단을 제출해 주세요.",
      src: "LMS 공지 · 12/02 16:40 · rev 1" },
  ];
  const RESUMED_ITEM = { id: "i6", course: "ta", kind: "공지", time: "12/03 08:55", title: "15:00 수업부터 실습실 변경 — 정보관 304",
    sum: "오늘 15:00 수업부터 장소가 바뀌어요. 실습 2 마감 12/7(월) 23:59은 그대로예요.",
    quote: "오늘(12/3) 수업부터 <mark>실습실을 정보관 304호로</mark> 옮깁니다. 실습 2 마감은 변동 없습니다.",
    src: "LMS 공지 · 12/03 08:55 · rev 1", fresh: true };

  const DEADLINES = [
    { dn: "D-1", title: "퀴즈 3", course: "ec", when: "12/4(금) 18:00", note: "8주차 범위 · 10문항" },
    { dn: "D-4", title: "실습 2", course: "ta", when: "12/7(월) 23:59", note: "12/02 수집 기준 · 오늘 갱신 못 함", far: true },
    { dn: "D-7", title: "기말 조 명단", course: "da", when: "12/10(목)", note: "공지 본문에서 추출", far: true },
  ];
  const TODOS = [
    { id: "t1", text: "퀴즈 3 연습문제 풀기", course: "ec" },
    { id: "t2", text: "탄력성 공식 손으로 두 번 써 보기", course: "ec" },
    { id: "t3", text: "조원에게 명단 물어보기", course: "da" },
  ];
  const TODAY_CLASSES = [
    { course: "da", title: "데이터 분석 입문", s: 10.5, e: 11.75, cancel: true, note: "10:30–11:45 · 학회 참석 휴강" },
    { course: "po", title: "현대시 읽기", s: 13.5, e: 14.75, note: "13:30–14:45 · 인문관 301" },
    { course: "ta", title: "텍스트 분석", s: 15, e: 16.25, note: "15:00–16:15 · 오늘 소식 모름", auth: true },
  ];

  // plan gantt — GanttItem shape {id,name,group,start,span,progress} + deps, owner, milestone
  // day index 0 = 11/30 (월) … 13 = 12/13 (일); today = 3 (12/3 목)
  const PLAN = [
    { group: "경제학 기초 · 퀴즈 3" },
    { id: "p1", name: "8주차 복습 노트 읽기", course: "ec", start: 1, span: 2, progress: 0.43, who: "me" },
    { id: "p2", name: "연습문제 3개", course: "ec", start: 3, span: 1, progress: 0, who: "ai", deps: ["p1"] },
    { id: "m1", name: "퀴즈 3 · LMS 마감", course: "ec", ms: 4.75, deps: ["p2"], lock: "18:00" },
    { group: "텍스트 분석 · 실습 2" },
    { id: "p3", name: "실습 2 데이터 정리", course: "ta", start: 4, span: 2, progress: 0, who: "me" },
    { id: "p4", name: "실습 2 초안", course: "ta", start: 6, span: 1, progress: 0, who: "me", deps: ["p3"] },
    { id: "m2", name: "실습 2 · LMS 마감", course: "ta", ms: 7.98, deps: ["p4"], lock: "23:59" },
    { group: "데이터 분석 입문 · 기말" },
    { id: "p5", name: "조원 모으기", course: "da", start: 5, span: 3, progress: 0, who: "me" },
    { id: "m3", name: "기말 조 명단 · 마감", course: "da", ms: 10.5, deps: ["p5"], lock: "12/10" },
  ];
  const PLAN_DAYS = ["30", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"];
  const PLAN_DOW = ["월", "화", "수", "목", "금", "토", "일", "월", "화", "수", "목", "금"];

  // calendar — ScheduleEvent shape extended {day 0–6, s, e}
  const WEEK = [
    { day: 0, course: "ec", title: "경제학 기초", s: 10.5, e: 11.75 },
    { day: 0, course: "fm", title: "금융시장론", s: 13.5, e: 14.75 },
    { day: 1, course: "da", title: "데이터 분석 입문", s: 10.5, e: 11.75 },
    { day: 1, course: "po", title: "현대시 읽기", s: 13.5, e: 14.75 },
    { day: 1, course: "wr", title: "전공 글쓰기", s: 15, e: 16.25 },
    { day: 2, course: "ec", title: "경제학 기초", s: 10.5, e: 11.75 },
    { day: 2, course: "fm", title: "금융시장론", s: 13.5, e: 14.75 },
    { day: 3, course: "da", title: "데이터 분석 입문", s: 10.5, e: 11.75, cancel: true, src: "i1" },
    { day: 3, course: "po", title: "현대시 읽기", s: 13.5, e: 14.75 },
    { day: 3, course: "ta", title: "텍스트 분석", s: 15, e: 16.25, auth: true },
    { day: 4, course: "ta", title: "텍스트 분석", s: 10.5, e: 11.75 },
    { day: 4, course: "ec", title: "퀴즈 3 연습", s: 16, e: 17, study: true },
  ];
  const ALLDAY = [
    { day: 1, text: "초안 제출 23:59", course: "wr", sup: true, note: "전공 글쓰기 · 12/8로 변경됨" },
    { day: 3, text: "퀴즈 범위 8주차", course: "ec" },
    { day: 4, text: "18:00 퀴즈 3", course: "ec", ms: true },
    { day: 2, text: "영상에서만 · 실습 힌트", course: "ta", video: true, note: "텍스트 분석 · 12주차 영상 41:20 · 공지 대조 보류" },
  ];
  const CANDS = [
    { id: "c1", course: "po", kind: "영상에서만", title: "현대시 읽기 · 쪽지시험", why: "‘다음 주’의 기준일(강의 날짜 또는 시청 날짜)이 모호해요. 12/03 07:30 공지에는 없어요.",
      src: "▶ 7주차 영상 18:42", opts: [["12/4(금)", 4], ["12/11(금)", null]] },
    { id: "c2", course: "ec", kind: "공지", title: "경제학 기초 · 보충 퀴즈", why: "“기말 전 주 중 하루” — 날짜가 본문에 없어요. 확정 공지가 오면 자동으로 바뀌어요.", nodate: true, src: "LMS 공지 · 11/27 rev 1" },
  ];

  const FLEET = { id: "run", name: "07:30 수집", model: "run 7f3a", task: "6과목을 병렬로 읽고 본문으로 판정해요", status: "waiting" };
  const TOOLS = [
    { name: "LMS 읽기", state: "used", sub: "6회" }, { name: "영상 전사", state: "used", sub: "1회" },
    { name: "노트 · 보드 제안", state: "used", sub: "제안만" }, { name: "캘린더 제안", state: "used", sub: "제안만" },
    { name: "과제 제출", state: "denied", sub: "잠김" }, { name: "LMS 쓰기", state: "denied", sub: "잠김" },
  ];

  // board defaults (world coords)
  const BOARD = {
    frames: [
      { id: "f1", x: 120, y: 120, w: 640, h: 420, title: "퀴즈 3 · 8주차", sub: "12/4(금) 18:00" },
      { id: "f2", x: 860, y: 120, w: 600, h: 420, title: "기말 범위", sub: "비어 있는 칸에 끌어다 놓기", slots: [[24, 24, 264, 170], [312, 24, 264, 170], [24, 220, 264, 170], [312, 220, 264, 170]] },
    ],
    items: [
      { id: "b1", type: "card", x: 150, y: 160, kind: "공지", course: "ec", title: "퀴즈 3 범위: 8주차 탄력성까지", body: "12/4(금) 18:00 마감. 10문항, 계산 문제 2개가 나온다고 해요.", src: "원문 · LMS 공지 · 12/01 09:00 · rev 1" },
      { id: "b2", type: "seg", x: 460, y: 300, kind: "강의", course: "ec", title: "“기말에 계산 문제로 하나”", tc: "31:05", body: "중점 공식은 꼭 외워 오라고 강조.", src: "원문 · 8주차 강의 · 31:05–32:40 · 전사" },
      { id: "s1", type: "sticky", x: 470, y: 150, color: "lemon", rot: -2.5, text: "탄력성 공식 다시 보기!!", by: "나" },
      { id: "s2", type: "sticky", x: 180, y: 400, color: "mint", rot: 1.8, text: "계산 2문제 = 공식 그대로", by: "나" },
      { id: "s3", type: "sticky", x: 1560, y: 200, color: "rose", rot: 2.2, text: "엘리엇까지가 쪽지시험 범위?", by: "나" },
      { id: "n1", type: "note", x: 1560, y: 420, title: "8주차 · 탄력성", lines: ["가격탄력성 = 수요량 변화율 ÷ 가격 변화율", "31:05 ‘기말 계산 문제’", "할 일 2개"] },
    ],
    arrows: [ { id: "a1", from: "b1", to: "s1", label: "" } ],
  };

  // notes
  const NOTE_TREE = [
    { course: "ec", open: true, kids: [["study", "8주차 복습 노트", "복습", "3/7"], ["lec8", "8주차 · 탄력성", "강의", ""], ["memo1", "퀴즈 3 메모", "메모", ""]] },
    { course: "da", kids: [["lecd", "11주차 · 회귀", "강의", ""]] },
    { course: "ta", kids: [["lect", "실습 2 정리", "메모", ""]] },
    { course: "fm", kids: [] }, { course: "po", kids: [["lecp", "엘리엇 읽기", "강의", ""]] }, { course: "wr", kids: [] },
  ];

  window.D = { COURSES, STATUS, KINDS, INBOX, RESUMED_ITEM, DEADLINES, TODOS, TODAY_CLASSES, PLAN, PLAN_DAYS, PLAN_DOW, WEEK, ALLDAY, CANDS, FLEET, TOOLS, BOARD, NOTE_TREE,
    course: (id) => COURSES.find((c) => c.id === id) };
})();
