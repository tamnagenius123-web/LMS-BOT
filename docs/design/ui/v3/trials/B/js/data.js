/* LMS-BOT v3 · trial B — synthetic data only (Thu 12/3 09:41, 07:30 run 7f3a, 6 courses).
   Shapes follow the library's React types: FleetAgent (react/AgentFleet.tsx:1-8) and GanttItem (react/CourseGantt.tsx:3-10). */
window.LMSB_DATA = (() => {
  const courses = [
    { id: "text", name: "텍스트 분석", color: "rose", state: "auth", stages: ["need", "", "", ""], newN: null, note: "로그인에서 멈춤", next: "오늘 15:00", due: "D-4 실습 2" },
    { id: "fin", name: "금융시장론", color: "peach", state: "fail", stages: ["ok", "ok", "fail", ""], newN: null, note: "본문 못 읽음 · 모름", next: "월 13:30", due: "—" },
    { id: "data", name: "데이터 분석 입문", color: "sky", state: "ok", stages: ["ok", "ok", "ok", "ok"], newN: 2, note: "07:31:02", next: "화 10:30", due: "D-7 조 명단" },
    { id: "econ", name: "경제학 기초", color: "mint", state: "ok", stages: ["ok", "ok", "ok", "ok"], newN: 2, note: "07:31:20", next: "월 09:00", due: "D-1 퀴즈 3" },
    { id: "poem", name: "현대시 읽기", color: "lilac", state: "ok", stages: ["ok", "ok", "ok", "ok"], newN: 1, note: "07:31:35", next: "오늘 13:30", due: "후보 1" },
    { id: "write", name: "전공 글쓰기", color: "lemon", state: "ok", stages: ["ok", "ok", "ok", "ok"], newN: 0, note: "07:31:48 · 바뀐 것 없음", next: "금 10:30", due: "—" },
  ];
  const STATE = {
    ok: { word: "수집됨", glyph: "check" },
    auth: { word: "인증 대기", glyph: "lock" },
    fail: { word: "실패", glyph: "x" },
    run: { word: "수집 중", glyph: "spin" },
    verify: { word: "확인 중", glyph: "spin" },
    wait: { word: "대기", glyph: "dot" },
    budget: { word: "한도 대기", glyph: "pause" },
  };
  // Inbox: owner decision 7 — open with the body-text judgement (휴강), then the video-only notice.
  const inbox = [
    { id: "i1", course: "data", kind: "휴강", title: "오늘 10:30 수업 휴강",
      sum: "학회 참석으로 휴강이에요. 보강 일정은 아직 공지 전이라 캘린더엔 빗금으로만 표시했어요.",
      body: "12월 3일(목) 수업은 <mark>학회 참석으로 휴강합니다</mark>. 보강 일정은 추후 공지하겠습니다.",
      src: "LMS 공지 · 12/01 09:10 · rev 2", why: "제목엔 '안내'뿐 — 본문에서 판정", evid: "공지 rev 2" },
    { id: "i2", course: "poem", kind: "영상에서만", title: "쪽지시험 예고 — 날짜는 후보",
      sum: "강의에서 '다음 주 금요일쯤 쪽지시험'이라고 했어요. 공지엔 아직 없어서 날짜를 확정하지 않았어요.",
      body: "“…그래서 <mark>다음 주 금요일쯤 쪽지시험</mark> 한 번 볼게요. 범위는 9주차까지.”",
      src: "강의 9주차 · ▶ 22:10–22:48 · 전사", why: "공지엔 없음 · 영상에서만", evid: "▶ 22:10", video: true },
    { id: "i3", course: "econ", kind: "마감", title: "퀴즈 3, 내일 18:00 마감",
      sum: "범위는 8주차 탄력성까지, 계산 문제 2개. 강의 31:05의 '기말 계산 문제'와 같은 범위예요.",
      body: "퀴즈 3은 <mark>8주차 탄력성까지</mark> 다룹니다. 계산 문제 2문항이 포함됩니다.",
      src: "LMS 과제 · 11/28 14:02 · rev 1", why: "마감 12/4(금) 18:00 KST", evid: "과제 rev 1", due: "D-1" },
    { id: "i4", course: "econ", kind: "복습", title: "8주차 복습 노트 초안이 준비됐어요",
      sum: "강의 전사와 공지를 묶어 4단원으로 정리했어요. 확인하고 저장해야 확정돼요.",
      body: "단원 4 · 확인 질문 3 · 체크포인트 4 · 근거 강의 8주차 31:05–32:40, 공지 rev 2",
      src: "강의 8주차 · ▶ 31:05 + 공지 rev 2", why: "초안 · 확인 필요", evid: "근거 3" },
    { id: "i5", course: "data", kind: "공지", title: "기말 조 명단, 12/10까지",
      sum: "3인 1조, 조장이 12/10(목)까지 명단을 LMS에 올려요. 조 편성은 자유예요.",
      body: "기말 프로젝트는 <mark>3인 1조</mark>이며, 조장이 12/10까지 명단을 제출합니다.",
      src: "LMS 공지 · 12/02 18:20 · rev 1", why: "본문에서 마감 추출", evid: "공지 rev 1" },
  ];
  // Items that arrive after the login hand-off resumes 텍스트 분석.
  const resumed = [
    { id: "i6", course: "text", kind: "공지", title: "15:00 수업, 강의실 변경 (형남 507)",
      sum: "오늘 수업만 형남공학관 507호로 바뀌어요. 시간은 그대로예요.",
      body: "12/3(목) 수업은 <mark>형남공학관 507호</mark>에서 진행합니다.",
      src: "LMS 공지 · 12/03 08:55 · rev 1", why: "로그인 후 새로 확인", evid: "공지 rev 1" },
    { id: "i7", course: "text", kind: "마감", title: "실습 2 마감 12/9로 연장",
      sum: "12/7(월)에서 12/9(수) 23:59로 연장됐어요. 캘린더도 바꿔 뒀어요 (변경됨).",
      body: "실습 2 제출 기한을 <mark>12/9(수) 23:59</mark>까지 연장합니다.",
      src: "LMS 공지 · 12/02 22:14 · rev 2", why: "본문 rev 2에서 기한 변경", evid: "공지 rev 2" },
  ];
  const needs = [
    { id: "n-login", rank: 1, kind: "로그인", course: "text", title: "텍스트 분석 — 학교 로그인을 이어받아 주세요", head: "학교 로그인을 이어받아 주세요",
      why: "이어받아야 15:00 수업 공지를 확인할 수 있어요", trail: "07:30:41 세션 만료 → 자동 로그인 1회 → 응답 없음 · 반복 안 함", act: "로그인 이어받기" },
    { id: "n-draft", rank: 3, kind: "초안", course: "econ", title: "8주차 복습 노트 초안 — 확인하고 저장", head: "8주차 복습 노트 초안을 확인해 주세요",
      why: "확인해야 복습 노트가 확정돼요. 지금 본 초안 a3f9에만 유효해요", trail: "에이전트 작성 07:32 · 근거 3", act: "검토하기" },
    { id: "n-cand", rank: 4, kind: "후보", course: "poem", title: "현대시 읽기 쪽지시험 — 날짜를 골라 주세요", head: "쪽지시험 날짜를 골라 주세요",
      why: "'다음 주 금요일쯤' — 12/4인지 12/11인지 모호해요", trail: "강의 9주차 ▶ 22:10", act: "캘린더에서 고르기" },
  ];
  const fleet = {
    id: "run", name: "07:30 수집", model: "run 7f3a", task: "6과목 병렬 수집 · 본문으로 판정", status: "running",
    children: [
      { id: "w-text", course: "text", name: "텍스트 분석", task: "로그인 → 멈춤", status: "waiting", time: "0:19", cost: "$0.00" },
      { id: "w-fin", course: "fin", name: "금융시장론", task: "본문 열기 실패 (자료 없음)", status: "failed", time: "0:34", cost: "$0.02" },
      { id: "w-data", course: "data", name: "데이터 분석 입문", task: "공지 2 · 본문 판정", status: "done", time: "1:02", cost: "$0.06" },
      { id: "w-econ", course: "econ", name: "경제학 기초", task: "과제 1 · 강의 1", status: "done", time: "1:20", cost: "$0.09",
        children: [
          { id: "s-stt", name: "영상 전사", task: "8주차 전사 · 핵심 구간", status: "running", time: "3:48", cost: "$0.21", progress: "4/6" },
          { id: "s-draft", name: "복습 노트 초안", task: "4단원 · 확인 질문 3", status: "waiting", time: "0:52", cost: "$0.04" },
        ] },
      { id: "w-poem", course: "poem", name: "현대시 읽기", task: "강의 9주차 · 영상에서만 1", status: "done", time: "1:35", cost: "$0.11" },
      { id: "w-write", course: "write", name: "전공 글쓰기", task: "바뀐 것 없음", status: "done", time: "1:48", cost: "$0.01" },
    ],
  };
  // Pipeline (run history, immutable) — seconds from 07:30:00
  const STAGES = ["로그인", "목록", "본문", "요약"];
  const pipeline = {
    text: [[0, 19, "need"]],
    fin: [[0, 6, "ok"], [6, 14, "ok"], [14, 34, "fail"]],
    data: [[0, 5, "ok"], [5, 15, "ok"], [15, 44, "ok"], [44, 62, "ok"]],
    econ: [[0, 6, "ok"], [6, 18, "ok"], [18, 52, "ok"], [52, 80, "ok"]],
    poem: [[0, 5, "ok"], [5, 17, "ok"], [17, 61, "ok"], [61, 95, "ok"]],
    write: [[0, 4, "ok"], [4, 13, "ok"], [13, 40, "ok"], [40, 108, "ok"]],
  };
  return { courses, STATE, inbox, resumed, needs, fleet, STAGES, pipeline };
})();
