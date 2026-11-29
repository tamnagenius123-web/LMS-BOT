// App shell: sidebar (nav + per-course collection status + run receipt), mobile top bar,
// course strip and tab bar, rendered from one table so every screen shows the same status.
// Synthetic demo data only — course names come from the muse-requests/dots-seed samples.
(function () {
  const COURSES = [
    { id: "da", name: "데이터 분석 입문", c: 1 },
    { id: "econ", name: "경제학 기초", c: 2 },
    { id: "fin", name: "금융시장론", c: 3 },
    { id: "text", name: "텍스트 분석", c: 4 },
    { id: "poem", name: "현대시 읽기", c: 5 },
    { id: "write", name: "전공 글쓰기", c: 6 },
  ];
  // Per-course collection contract (DESIGN §3.1): collected / awaiting-auth / failed,
  // plus run states while a round is in flight (queued, running).
  const ROUNDS = {
    ready:   { at: "07:30", s: { da: ["collected", 2], econ: ["collected", 2], fin: ["failed"], text: ["auth"], poem: ["collected", 1], write: ["collected", 0] } },
    running: { at: "09:41", s: { da: ["collected", 2], econ: ["running"], fin: ["queued"], text: ["auth"], poem: ["collected", 1], write: ["running"] } },
    empty:   { at: "07:30", s: { da: ["collected", 0], econ: ["collected", 0], fin: ["collected", 0], text: ["collected", 0], poem: ["collected", 0], write: ["collected", 0] } },
    error:   { at: "07:30", s: { da: ["failed"], econ: ["failed"], fin: ["failed"], text: ["failed"], poem: ["failed"], write: ["failed"] } },
    auth:    { at: "07:30", s: { da: ["auth"], econ: ["auth"], fin: ["auth"], text: ["auth"], poem: ["auth"], write: ["auth"] } },
    // After a verified takeover the paused course run resumes (queued → running); it is an event, not a state.
    resumed: { at: "09:52", s: { da: ["collected", 2], econ: ["collected", 2], fin: ["failed"], text: ["running"], poem: ["collected", 1], write: ["collected", 0] } },
  };
  const BUILT = "econ"; // the course screens/course.html actually renders
  const GLYPH = { collected: "ok", auth: "auth", failed: "fail", running: "run", queued: "queue" };
  const WORD = { collected: "수집됨", auth: "인증 대기", failed: "실패", running: "수집 중", queued: "대기" };
  const NAV = [
    ["home", "home.html", "오늘", "home"],
    ["calendar", "calendar.html", "캘린더", "cal"],
    ["study", "study.html", "복습", "book"],
    ["settings", "settings.html", "연결", "plug"],
  ];
  const body = document.body;
  const page = body.dataset.page;
  const current = body.dataset.course;
  const g = (k) => `<i class="g g-${k}" aria-hidden="true"></i>`;

  function courseLink(co, [s, n], extra = "") {
    const count = s === "collected" ? (n ? `<span class="n">+${n}</span>` : "") : `<span class="n">${WORD[s]}</span>`;
    const here = co.id === current ? ' aria-current="page"' : "";
    // Only one course page exists in this mock; the other courses show status but are not links.
    const [tag, link] = co.id === BUILT ? ["a", ` href="course.html"`] : ["span", ""];
    return `<${tag} class="crs"${link} data-s="${s}" style="--c:var(--course-${co.c})"${here}${extra}>
      <span class="sw"></span>${g(GLYPH[s])}<span class="name">${co.name}</span>${count}<span class="sr">${WORD[s]}</span></${tag}>`;
  }
  function tally(round) {
    const t = { collected: 0, auth: 0, failed: 0, running: 0, queued: 0 };
    Object.values(round.s).forEach(([s]) => t[s]++);
    return t;
  }
  function render(state) {
    const round = ROUNDS[state] || ROUNDS.ready;
    const t = tally(round);
    const loading = state === "loading";
    const first = state === "first"; // nothing connected yet: no timetable, so no courses to watch
    const list = first
      ? '<p class="meta" style="padding:0 8px">학교 계정을 연결하면 시간표에서 과목을 가져와요.</p>'
      : loading
      ? COURSES.map(() => '<span class="crs"><span class="sk w80"></span></span>').join("")
      : COURSES.map((co) => courseLink(co, round.s[co.id])).join("");
    const parts = [
      t.collected && `${g("ok")} ${t.collected}`, t.auth && `${g("auth")} ${t.auth}`, t.failed && `${g("fail")} ${t.failed}`,
      (t.running + t.queued) && `${g("run")} ${t.running + t.queued}`,
    ].filter(Boolean).map((x) => `<span>${x}</span>`).join("");
    const label = first ? "아직 수집 전" : t.running + t.queued ? `수집 중 · ${round.at} 시작` : `마지막 수집 ${round.at}`;

    document.querySelector(".side").innerHTML = `
      <div class="brand"><span class="brand-mark">L</span>LMS-BOT<small>2026-2</small></div>
      <nav class="nav" aria-label="주요 화면">${NAV.map(([id, href, word, icon]) =>
        `<a href="${href}"${id === page ? ' aria-current="page"' : ""}>${g(icon)}${word}</a>`).join("")}</nav>
      <div><div class="side-h"><span>과목 ${COURSES.length}</span><span>${loading ? "" : "수집 상태"}</span></div>
        <div class="crs-list">${list}</div></div>
      <div class="side-foot">${first ? `<p class="meta">${label}</p>` : loading ? '<span class="sk w60"></span>' : `
        <p class="meta">${label}</p><p class="tally" style="margin-top:6px">${parts}</p>`}</div>`;

    document.querySelector(".topbar").innerHTML = `
      <div class="brand"><span class="brand-mark">L</span>LMS-BOT</div>
      <span class="meta">${loading ? "불러오는 중" : label}</span>`;
    document.querySelector(".crs-strip").innerHTML = loading || first ? "" : COURSES.map((co) => courseLink(co, round.s[co.id])).join("");
    document.querySelector(".tabbar").innerHTML = NAV.map(([id, href, word, icon]) =>
      `<a href="${href}"${id === page ? ' aria-current="page"' : ""}>${g(icon)}${word}</a>`).join("");

    document.querySelectorAll("[data-cells]").forEach((el) => {
      el.style.setProperty("--n", COURSES.length);
      el.innerHTML = COURSES.map((co) => {
        const [s] = round.s[co.id];
        return `<span class="cell" data-s="${s}" title="${co.name} · ${WORD[s]}">${g(GLYPH[s])}<span class="sr">${co.name} ${WORD[s]}</span></span>`;
      }).join("");
    });
  }
  // Re-render whenever states.js switches the variant.
  new MutationObserver(() => render(body.dataset.state)).observe(body, { attributes: true, attributeFilter: ["data-state"] });
  render(body.dataset.state || "ready");
})();
