// LMS-BOT shell v2 「조간」 — the parts of the newspaper every page shares, rendered from ONE course/status table:
//   masthead (nameplate + ears + dateline, or a section head / thin strip), the wire ticker (one cell per course),
//   the 윤전실 press room parts ([data-press="board|lanes|cards"]), the colophon, the phone tab bar, and the ink
//   filter the stamps use. Pages declare what they want with attributes on <body>; see SYSTEM.md.
// Synthetic demo data only (Thursday 2026-12-03 09:41 KST, round 07:30). No credential value is ever rendered.
(function () {
  const COURSES = [
    { id: "da", name: "데이터 분석 입문" },
    { id: "econ", name: "경제학 기초" },
    { id: "fin", name: "금융시장론" },
    { id: "text", name: "텍스트 분석" },
    { id: "poem", name: "현대시 읽기" },
    { id: "write", name: "전공 글쓰기" },
  ];
  const STAGES = ["로그인", "목록", "본문", "요약"]; // one course reporter's steps, labeled, never hue-only
  const NOW = { hm: "09:41", h: 9 + 41 / 60, date: "2026-12-03", label: "2026년 12월 3일 목요일", short: "12/3 목" };
  // Today's timetable (u-Saint). Hours as decimals; the cancellation came from the 12/01 notice body.
  const TODAY = [
    { course: "da", s: 10.5, e: 11.75, cancelled: true },
    { course: "poem", s: 13.5, e: 14.75 },
    { course: "text", s: 15, e: 16.25 },
  ];
  // Per-course collection contract (DESIGN §3.1: collected / auth / failed) and run states (§5: running / queued),
  // one round per page state. c = state · n = new items · at = stage index reached or stopped at · code = fault code · t = time ·
  // since = when a needs-you wait began (the stall belt and "2:11 대기" are drawn from it to NOW).
  // `first` has no courses yet (창간 준비호); `resumed` is the round after a verified takeover (an event, not a state: C1).
  const ROUNDS = {
    ready: { at: "07:30", run: "7f3a", kind: "partial", span: "07:30:12–07:31:48", verdict: "부분 성공 — 전체 완료 아님", ear: ["부분 성공", "전체 완료 아님 · 6과목 중 4"], s: {
      da: { c: "collected", n: 2, t: "07:31:02" }, econ: { c: "collected", n: 2, t: "07:31:20" },
      fin: { c: "failed", at: 2, code: "source_unavailable", t: "07:31:10" }, text: { c: "auth", at: 0, code: "reauth_required", t: "07:30:41", since: "07:30" },
      poem: { c: "collected", n: 1, t: "07:31:35" }, write: { c: "collected", n: 0, t: "07:31:48" } } },
    running: { at: "09:41", run: "8c02", kind: "running", span: "09:41:05–", verdict: "수집 중 — 09:41 시작", ear: ["인쇄 중", "2 완료 · 2 진행 · 1 대기 · 1 인증 대기"], s: {
      da: { c: "collected", n: 2, t: "09:41:30" }, econ: { c: "running", at: 2 }, fin: { c: "queued" },
      text: { c: "auth", at: 0, code: "reauth_required", t: "07:30:41", since: "07:30" }, poem: { c: "collected", n: 1, t: "09:41:44" }, write: { c: "running", at: 1 } } },
    empty: { at: "07:30", run: "7f3a", kind: "succeeded", span: "07:30:12–07:31:40", verdict: "완료 — 새 항목 0", ear: ["완료", "6과목 모두 확인 · 새 항목 0"], s: {
      da: { c: "collected", n: 0, t: "07:31:02" }, econ: { c: "collected", n: 0, t: "07:31:11" }, fin: { c: "collected", n: 0, t: "07:31:18" },
      text: { c: "collected", n: 0, t: "07:31:24" }, poem: { c: "collected", n: 0, t: "07:31:33" }, write: { c: "collected", n: 0, t: "07:31:40" } } },
    error: { at: "07:30", run: "7f3a", kind: "failed", span: "07:30:12–07:30:44", verdict: "실패 — 지난 판을 그대로 실었어요", ear: ["실패", "LMS 응답 없음 · 12/02 21:40 판 유지"], s: Object.fromEntries(
      COURSES.map((co) => [co.id, { c: "failed", at: 0, code: "source_unavailable", t: "07:30:44" }])) },
    auth: { at: "07:30", run: "7f3a", kind: "waiting_user", span: "07:30:02–", verdict: "대기 — 로그인 전이라 시작하지 못했어요", ear: ["로그인 대기", "6과목 시작 전 · 12/02 21:40 판 유지"], s: Object.fromEntries(
      COURSES.map((co) => [co.id, { c: "auth", at: 0, code: "reauth_required", t: "07:30:02", since: "07:30" }])) },
    resumed: { at: "09:52", run: "7f3a", kind: "running", span: "07:30:12–", verdict: "재개됨 — 텍스트 분석을 다시 모으는 중", ear: ["재개됨", "텍스트 분석 수집 재개 · 09:52"], s: {
      da: { c: "collected", n: 2, t: "07:31:02" }, econ: { c: "collected", n: 2, t: "07:31:20" }, fin: { c: "failed", at: 2, code: "source_unavailable", t: "07:31:10" },
      text: { c: "running", at: 1 }, poem: { c: "collected", n: 1, t: "07:31:35" }, write: { c: "collected", n: 0, t: "07:31:48" } } },
    first: { at: null, run: null, kind: "none", span: "", verdict: "아직 수집 전", ear: ["창간 준비호", "학교 계정 연결 전"], s: null },
  };
  // One vocabulary for state words (UI_DESIGN §4); tests/screens.test.mjs checks every [data-course-s] says it.
  const WORD = { collected: "수집됨", auth: "인증 대기", failed: "실패", running: "수집 중", queued: "대기", budget: "한도 대기" };
  const GLYPH = { collected: "ok", auth: "auth", failed: "fail", running: "run", queued: "queue", budget: "budget" };
  const ATTENTION = { auth: 0, budget: 1, failed: 2, running: 3, queued: 4, collected: 5 }; // needs-you first
  const NAV = [
    ["home", "home.html", "오늘", "home"], ["calendar", "calendar.html", "캘린더", "cal"], ["course", "course.html", "과목", "course"],
    ["study", "study.html", "복습", "book"], ["settings", "settings.html", "연결", "plug"],
  ];
  const SECTION = { home: "1면", calendar: "편성표", course: "과목 면", study: "별책부록", settings: "판권" };
  const BUILT = "econ"; // the one course page this mock renders (screens/course.html)
  const TAKEOVER = "settings.html?state=takeover";

  const body = document.body;
  const page = body.dataset.page || "";
  const g = (k) => `<i class="g g-${k}" aria-hidden="true"></i>`;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const nameOf = (id) => (COURSES.find((c) => c.id === id) || {}).name || id;
  const hm = (h) => `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
  const mins = (a, b) => { const [h1, m1] = a.split(":").map(Number), [h2, m2] = b.split(":").map(Number); return h2 * 60 + m2 - (h1 * 60 + m1); };
  const dur = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

  // body[data-round] pins the round ("ready") or maps page states to rounds ("error:ready draft:ready"),
  // for pages whose states are not collection states (e.g. 별책부록 error = verification failed, not LMS down).
  function roundName(state) {
    const spec = body.dataset.round || "";
    if (spec && !spec.includes(":")) return spec;
    const map = Object.fromEntries(spec.split(/\s+/).filter(Boolean).map((p) => p.split(":")));
    const name = map[state] || state;
    return name === "loading" ? "loading" : ROUNDS[name] ? name : "ready";
  }
  function tally(r) {
    const t = { collected: 0, auth: 0, failed: 0, running: 0, queued: 0, budget: 0, n: 0 };
    if (r && r.s) Object.values(r.s).forEach((x) => { t[x.c]++; t.n += x.n || 0; });
    return t;
  }
  const byAttention = (r) => COURSES.map((co) => ({ ...co, ...r.s[co.id] })).sort((a, b) => ATTENTION[a.c] - ATTENTION[b.c]);
  const edition = (r) => (r.at && r.at >= "15:00" ? "석간" : "조간"); // the nameplate follows the round, not the wall clock
  const retryTarget = () => [...document.querySelectorAll("[data-retry][id]")].find((el) => !el.closest("[hidden]"));

  // ── masthead ────────────────────────────────────────────────────────────────────────────────────────
  function mastHTML(state, r, name) {
    const mode = body.dataset.masthead || (page === "home" ? "full" : "section");
    const section = body.dataset.section || (page === "course" && body.dataset.course ? `${nameOf(body.dataset.course)} 면` : SECTION[page] || "");
    const folio = body.dataset.folio || SECTION[page] || "";
    const loading = name === "loading";
    const dark = document.documentElement.dataset.theme === "dark";
    const bar = `<div class="mast-bar">
        <a class="brand" href="home.html"><span class="brand-mark" aria-hidden="true">L</span>LMS-BOT</a>
        ${mode === "compact" ? `<p class="mast-title"><b>${edition(r)}</b> <span>·</span> ${esc(section)}</p>` : ""}
        <nav class="mast-nav" aria-label="지면">${NAV.map(([id, href, word, icon]) =>
          `<a href="${href}"${id === page ? ' aria-current="page"' : ""}>${g(icon)}${word}</a>`).join("")}</nav>
        <div class="mast-tools">
          <p class="clock"><time datetime="${NOW.date}T${NOW.hm}+09:00">${NOW.hm}</time> <span class="kst">KST</span></p>
          <button class="ed-toggle" type="button" aria-pressed="${dark}" aria-label="야간판">${g("moon")}<span class="ed-word">야간판</span></button>
        </div></div>`;
    if (mode === "compact") return `<div class="page">${bar}</div>`;
    const cls = TODAY.filter((c) => !c.cancelled), off = TODAY.filter((c) => c.cancelled);
    const next = cls.find((c) => c.s > NOW.h);
    const earL = name === "first"
      ? `<p class="ear-k">오늘의 수업</p><p class="ear-v">—</p><p class="ear-s">시간표 연결 전</p>`
      : loading ? `<p class="ear-k">오늘의 수업</p><span class="sk h w60"></span><span class="sk w80"></span>`
      : `<p class="ear-k">오늘의 수업</p><p class="ear-v"><span class="ear-n">${cls.length}</span><span class="ear-u">개</span></p>
         <p class="ear-s">휴강 ${off.length}${next ? ` · 다음 <time>${hm(next.s)}</time>` : ""}</p>`;
    const earR = loading ? `<p class="ear-k">이번 판</p><span class="sk h w60" style="justify-self:end"></span><span class="sk w80" style="justify-self:end"></span>`
      : `<p class="ear-k">${r.at ? `<time>${r.at}</time> 수집판` : "이번 판"}</p><p class="ear-v">${r.ear[0]}</p><p class="ear-s">${r.ear[1]}</p>`;
    const plate = mode === "section"
      ? `<div class="nameplate" data-mode="section">
          <div class="ear ear-l"><a class="np-small" href="home.html">${edition(r)}<small>1면으로</small></a></div>
          <h1 class="hero-title np">${esc(section)}</h1>
          <div class="ear ear-r">${earR}</div></div>`
      : `<div class="nameplate">
          <div class="ear ear-l">${earL}</div>
          <h1 class="hero-title np">${edition(r)}<span class="sr"> — LMS-BOT ${esc(folio)}</span></h1>
          <div class="ear ear-r">${earR}</div></div>`;
    const run = r.run ? `run ${r.run}` : "창간 준비호";
    return `<div class="page">${bar}${plate}
      <div class="dateline"><span><b class="folio">${esc(folio)}</b>${NOW.label}</span>
        <span class="dl-mid">숭실대 LMS 대리 에이전트 · 한 사람을 위한 ${edition(r) === "석간" ? "저녁판" : "아침판"}</span>
        <span class="dl-run mono"><span class="dl-no">No. ${NOW.date} · </span>${run}</span></div></div>`;
  }

  // ── wire ticker ─────────────────────────────────────────────────────────────────────────────────────
  function wireHTML(state, r, name) {
    if (name === "loading") {
      return `<div class="page wire-in"><div class="wire-head"><span class="sk w60"></span><span class="sk h w80"></span></div>
        <ol class="wire-list">${COURSES.map(() => `<li class="wire-cell"><span class="sk w80"></span><span class="sk w40"></span></li>`).join("")}</ol></div>`;
    }
    if (!r.s) return `<div class="page"><p class="wire-note">학교 계정을 연결하면 시간표에서 과목을 가져와 과목마다 기자를 한 명씩 붙여요.</p></div>`;
    const t = tally(r), retry = retryTarget();
    const all = t.auth === COURSES.length ? "auth" : t.failed === COURSES.length ? "failed" : ""; // one cause for every course
    const cells = byAttention(r).map((co, i) => {
      const cur = co.id === body.dataset.course ? ' aria-current="true"' : "";
      const nm = co.id === BUILT ? `<a class="wc-name" href="course.html">${co.name}</a>` : `<span class="wc-name">${co.name}</span>`;
      let val, act = "";
      if (co.c === "collected") val = `${g("ok")}<b>${co.n ? `+${co.n}` : "0"}</b><span class="sr">${WORD.collected}</span>`;
      else if (co.c === "running") val = `<i class="orb" aria-hidden="true"></i>${WORD.running}`;
      else val = `${g(GLYPH[co.c])}${WORD[co.c]}`;
      if (co.c === "auth" && !all) act = `<a class="wc-act" href="${TAKEOVER}">이어받기</a>`;
      if (co.c === "failed" && retry && !all) act = `<a class="wc-act" href="#${retry.id}">다시 시도</a>`;
      return `<li class="wire-cell" data-course-s="${co.c}"${co.c === "collected" && !co.n ? " data-zero" : ""}${cur} style="--i:${i}">${nm}<span class="wc-val">${val}</span>${act}</li>`;
    }).join("");
    const dots = COURSES.map((co) => `<b data-course-s="${r.s[co.id].c}"><span class="sr">${WORD[r.s[co.id].c]}</span></b>`).join("");
    const parts = [t.collected && `수집 ${t.collected}`, t.running && `진행 ${t.running}`, t.queued && `대기 ${t.queued}`, t.auth && `인증 대기 ${t.auth}`, t.failed && `실패 ${t.failed}`].filter(Boolean).join(" · ");
    return `<div class="page wire-in"${all ? ` data-all="${all}"` : ""}>
      <div class="wire-head"><h2 class="wire-k">수집 시세 <time>${r.at}</time></h2><p class="wire-verdict">${r.verdict}</p>
        <p class="ci-chip"><span class="ci-dots" aria-hidden="true">${dots}</span>${parts}</p></div>
      <ol class="wire-list" aria-label="과목별 수집 상태">${cells}</ol></div>`;
  }

  // ── 윤전실 parts ────────────────────────────────────────────────────────────────────────────────────
  function boardHTML(r, name) {
    if (name === "loading") return [0, 1, 2, 3].map(() => `<div class="kpi"><span class="sk w40"></span><span class="sk xl w60"></span></div>`).join("");
    const t = tally(r), auth = Object.values(r.s).find((x) => x.c === "auth");
    const wait = auth ? dur(mins(auth.since, NOW.hm)) : null;
    const bars = COURSES.map((co) => { const x = r.s[co.id]; return x.c === "collected" ? `<i style="--v:${x.n}"></i>` : `<i data-unknown></i>`; }).join("");
    const done = t.collected;
    return `
      <div class="kpi"><p class="kpi-k">송고한 기사</p><p class="kpi-n">${t.n}<small>건</small></p>
        <div class="bars" aria-hidden="true">${bars}</div><p class="kpi-s">${done < 6 ? `${6 - done}과목은 아직 모름 (빗금)` : "6과목 모두 확인"}</p></div>
      <div class="kpi"><p class="kpi-k">윤전기</p><p class="kpi-n">6<small>대 · 병렬</small></p><p class="kpi-s">과목마다 기자 한 명${t.running ? ` · 지금 ${t.running}대 인쇄 중` : ""}</p></div>
      <div class="kpi"><p class="kpi-k">다 찍은 윤전기</p><p class="kpi-n">${done}<small>/ 6</small></p><p class="kpi-s">${r.verdict}</p></div>
      ${wait ? `<div class="kpi" data-needs><p class="kpi-k">사람을 기다린 시간</p><p class="kpi-n"><time>${wait}</time></p><p class="kpi-s">${t.auth > 1 ? `${t.auth}대` : nameOf(Object.keys(r.s).find((k) => r.s[k].c === "auth"))} · ${auth.since}부터 멈춤</p></div>`
        : `<div class="kpi"><p class="kpi-k">사람을 기다린 시간</p><p class="kpi-n">—</p><p class="kpi-s">기다리는 윤전기 없음</p></div>`}`;
  }
  function segsHTML(x) {
    return STAGES.map((st, i) => {
      let k = "done";
      if (x.c === "auth") k = i === x.at ? "stall" : i < x.at ? "done" : "skip";
      else if (x.c === "failed") k = i < x.at ? "done" : i === x.at ? "broke" : "skip";
      else if (x.c === "running") k = i < x.at ? "done" : i === x.at ? "run" : "pending";
      else if (x.c === "queued") k = "pending";
      const glyph = { done: g("check"), stall: g("auth"), broke: g("x"), run: "", skip: "", pending: "" }[k];
      const word = { done: "완료", stall: "멈춤", broke: "실패", run: "진행 중", skip: "실행 안 됨", pending: "대기" }[k];
      return `<span class="seg" data-st="${k}">${glyph}${st}<span class="sr"> ${word}</span></span>`;
    }).join("");
  }
  function lanesHTML(r, name) {
    const axis = `<li class="gantt-axis" aria-hidden="true"><span>윤전기 · 과목</span>
      <span class="ax-stages">${STAGES.map((s) => `<span>${s}</span>`).join("")}</span>
      <span class="ax-tail"><span>${r && r.at ? `<time>${r.at}</time> 수집 시작` : ""}</span></span></li>`;
    if (name === "loading") return axis + COURSES.map((co, i) => `<li class="lane" style="--i:${i}"><div class="lane-head"><span></span><span class="sk w60"></span></div><div class="stages">${STAGES.map(() => `<span class="sk h"></span>`).join("")}</div><div class="lane-tail"><span class="sk w60"></span></div></li>`).join("");
    const lanes = byAttention(r).map((x, i) => {
      const stage = x.at != null ? STAGES[x.at] : "";
      let head, tail;
      if (x.c === "collected") { head = `${WORD.collected} · ${x.n ? `+${x.n} 송고` : "새 항목 없음"}`; tail = `<span class="bar"></span><span class="out">${x.n ? `<b>+${x.n}</b> 송고` : "0 · 바뀐 것 없음"} · <time>${x.t}</time></span>`; }
      else if (x.c === "auth") { const w = dur(mins(x.since, NOW.hm)); head = `${WORD.auth} · ${stage}에서 멈춤`; tail = `<div class="stall"><div class="stall-track"><span class="stall-cap"><time>${w}</time> 대기</span></div></div>`; }
      else if (x.c === "failed") { head = `${WORD.failed} · ${stage}에서 멈춤`; tail = `<span class="bar" data-st="broke"></span><span class="out">새 항목 <b>모름</b> · <span class="mono">${x.code}</span></span>`; }
      else if (x.c === "running") { head = `${WORD.running} · ${stage}`; tail = `<span class="run"><span class="belt"></span><i class="orb" aria-hidden="true"></i></span><span class="out">인쇄 중</span>`; }
      else { head = `${WORD.queued} · 순서 기다림`; tail = `<span class="bar" data-st="pending"></span><span class="out">곧 시작</span>`; }
      const glyph = x.c === "running" ? `<i class="orb" aria-hidden="true"></i>` : g(GLYPH[x.c]);
      return `<li class="lane" data-course-s="${x.c}" style="--i:${i}">
        <div class="lane-head">${glyph}<b>${x.name}</b><span>${head}</span></div>
        <div class="stages">${segsHTML(x)}</div>
        <div class="lane-tail">${tail}</div></li>`;
    }).join("");
    return axis + lanes + `<li class="today" aria-hidden="true"><b>지금 <time>${NOW.hm}</time></b></li>`;
  }
  function cardsHTML(r, name) {
    if (name === "loading" || !r.s) return "";
    const groups = {};
    byAttention(r).filter((x) => x.c === "auth" || x.c === "failed").forEach((x) => {
      const k = `${x.c}|${x.at}|${x.code}`; (groups[k] = groups[k] || []).push(x);
    });
    return Object.values(groups).map((xs) => {
      const x = xs[0], who = xs.length > 1 ? `윤전기 ${xs.length}대 모두` : `${x.name} 윤전기`;
      const names = xs.length > 1 ? `<p>${xs.map((y) => y.name).join(" · ")}</p>` : "";
      if (x.c === "auth") {
        const w = dur(mins(x.since, NOW.hm));
        return `<article class="agent-card" data-course-s="auth">
          <header><h3>${who}</h3><span class="status">${g("auth")}사람 필요</span></header>
          <p class="model">${WORD.auth} · ${STAGES[x.at]} 단계 · ${x.code}</p>${names}
          <ol class="sub-col"><li><time>${x.t}</time>세션 만료 확인</li><li>${xs.length > 1 ? "학교 로그인 1회 시도 — 응답 없음" : "자동 로그인 1회 시도 — 응답 없음"}</li>
            <li>멈춤 · 반복 시도 안 함</li><li class="now">지금 · 사람을 기다린 지 <time>${w}</time></li></ol>
          <p>로그인은 학교 smartID 화면에서 직접 해요. LMS-BOT은 비밀번호를 받지도, 보여주지도 않아요.</p>
          <a class="btn btn-live" href="${TAKEOVER}">직접 로그인 이어받기</a></article>`;
      }
      const pipe = STAGES.map((st, i) => {
        const k = i < x.at ? "done" : i === x.at ? "broke" : "skip";
        const word = { done: "완료", broke: "가져오지 못함", skip: "실행 안 됨" }[k];
        return `${i ? `<span class="belt" ${k === "done" ? "data-idle" : "data-cut"} aria-hidden="true"></span>` : ""}<div class="pipe-card" data-st="${k}"><b>${k === "done" ? g("check") : k === "broke" ? g("x") : ""}${st}</b>${word}</div>`;
      }).join("");
      const why = x.at === 0 ? "LMS가 응답하지 않아 로그인부터 멈췄어요. 지난 판(12/02 21:40)을 그대로 두었고, 10:00에 자동으로 다시 시도해요."
        : "공지 목록은 받았지만 본문을 열지 못했어요. 제목만으로는 판정하지 않아서, 이 과목의 새 항목은 0이 아니라 모름이에요.";
      return `<article class="agent-card" data-course-s="failed">
        <header><h3>${who}</h3><span class="status">${g("fail")}${WORD.failed}</span></header>
        <p class="model">${STAGES[x.at]} 단계 · ${x.code}</p>${names}
        <div class="pipeline">${pipe}</div><p>${why}</p></article>`;
    }).join("");
  }

  // ── colophon ────────────────────────────────────────────────────────────────────────────────────────
  function colophonHTML(r, name) {
    const t = tally(r);
    const contents = name === "loading" ? "이번 판을 불러오는 중이에요." : !r.s ? "아직 찍은 판이 없어요. 학교 계정을 연결하면 첫 판을 찍어요."
      : `기사 ${t.n}건 · 수집 ${t.collected}${t.auth ? ` · 인증 대기 ${t.auth}` : ""}${t.failed ? ` · 실패 ${t.failed}` : ""}${t.running + t.queued ? ` · 진행 ${t.running + t.queued}` : ""}`;
    return `<div class="page">
      <div class="top"><h2>오늘 판은 여기까지.<br>원문은 언제나 LMS에 있어요.</h2><a class="btn" href="home.html">1면으로</a></div>
      <p class="logo-row" aria-label="이 판의 취재원"><b>취재원</b><span>LMS 공지</span><span>과제함</span><span>강의 영상</span><span>전사</span><span>u-Saint 시간표</span></p>
      <div class="footer-cols">
        <div><h3>이 판에 실린 것</h3><p>${contents}</p>${r.run ? `<p class="v-mono">run ${r.run} · ${r.kind} · ${r.span}</p>` : ""}</div>
        <div><h3>읽는 법</h3><p><span class="v-serif">명조</span>는 원문, <span class="v-head">굵은 고딕</span>은 에이전트가 쓴 제목, 고딕은 에이전트의 말, <span class="v-mono">고정폭</span>은 시각과 수치예요. <span class="v-display">송명체</span>는 지면의 가구예요.</p></div>
        <div><h3>약속</h3><p>제출은 늘 직접 해요. 에이전트는 초안까지만 써요.</p><p>로그인 정보는 이 신문에 싣지 않아요.</p><p>출석은 LMS의 ‘출석’ 표시로만 확인해요.</p></div>
        <div><h3>지면</h3>${NAV.map(([, href, word]) => `<a href="${href}">${word}</a>`).join("")}</div>
      </div>
      <div class="footer-meta"><span>LMS-BOT ${edition(r)} · ${NOW.date} (목) · 합성 데이터로 찍은 시안</span><span>숭실대 LMS 대리 에이전트</span></div></div>`;
  }

  // ── mount points: use the page's element if it has one, otherwise create it ─────────────────────────
  function mount(sel, make, where) {
    let el = document.querySelector(sel);
    if (!el) { el = make(); where(el); }
    return el;
  }
  const make = (tag, cls, attrs = {}) => () => { const el = document.createElement(tag); el.className = cls; Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v)); return el; };
  const skip = document.querySelector(".skip");
  const mast = mount("[data-mast], header.mast", make("header", "mast"), (el) => (skip ? skip.after(el) : body.prepend(el)));
  const wire = mount("[data-wire], section.wire", make("section", "wire", { "aria-label": "수집 시세" }), (el) => mast.after(el));
  const colophon = body.dataset.colophon === "off" ? null
    : mount("[data-colophon], footer.colophon", make("footer", "colophon footer-editorial"), (el) => body.append(el));
  const tabbar = mount(".tabbar", make("nav", "tabbar", { "aria-label": "지면" }), (el) => body.append(el));
  tabbar.className = "tabbar"; tabbar.setAttribute("aria-label", "지면");
  if (!document.getElementById("ink-rough")) {
    body.insertAdjacentHTML("afterbegin", `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">
      <filter id="ink-rough" x="-12%" y="-12%" width="124%" height="124%"><feTurbulence type="fractalNoise" baseFrequency=".045" numOctaves="2" seed="9" result="warp"/>
      <feDisplacementMap in="SourceGraphic" in2="warp" scale="2.6" xChannelSelector="R" yChannelSelector="G"/></filter></svg>`);
  }

  function render(state) {
    const name = roundName(state);
    const r = ROUNDS[name] || ROUNDS.ready;
    mast.innerHTML = mastHTML(state, r, name);
    wire.innerHTML = wireHTML(state, r, name);
    if (colophon) colophon.innerHTML = colophonHTML(r, name);
    tabbar.innerHTML = NAV.map(([id, href, word, icon]) => `<a href="${href}"${id === page ? ' aria-current="page"' : ""}>${g(icon)}${word}</a>`).join("");
    document.querySelectorAll('[data-press="board"]').forEach((el) => { el.innerHTML = r.s || name === "loading" ? boardHTML(r, name) : ""; });
    document.querySelectorAll('[data-press="lanes"]').forEach((el) => { el.innerHTML = r.s || name === "loading" ? lanesHTML(r, name) : ""; });
    document.querySelectorAll('[data-press="cards"]').forEach((el) => { el.innerHTML = cardsHTML(r, name); });
    mast.querySelector(".ed-toggle").addEventListener("click", (e) => {
      const on = document.documentElement.dataset.theme !== "dark";
      if (on) document.documentElement.dataset.theme = "dark"; else delete document.documentElement.dataset.theme;
      e.currentTarget.setAttribute("aria-pressed", String(on));
      const url = new URL(location.href);
      if (on) url.searchParams.set("theme", "dark"); else url.searchParams.delete("theme");
      history.replaceState(null, "", url);
    });
    document.dispatchEvent(new CustomEvent("lms:render", { detail: { state, round: name } }));
  }

  // Phones: once a 속보 band scrolls away, keep its slim bar on top (ART_DIRECTION §4).
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => entries.forEach((e) => {
      e.target.toggleAttribute("data-stuck", !e.isIntersecting && e.boundingClientRect.top < 0);
    }));
    document.querySelectorAll(".breaking").forEach((b) => io.observe(b));
  }

  window.LMS = { COURSES, STAGES, TODAY, NOW, ROUNDS, WORD, GLYPH, roundName, round: (state) => ROUNDS[roundName(state)] || ROUNDS.ready, byAttention, tally };
  // Re-render whenever states.js switches the variant.
  new MutationObserver(() => render(body.dataset.state)).observe(body, { attributes: true, attributeFilter: ["data-state"] });
  render(body.dataset.state || "ready");
})();
