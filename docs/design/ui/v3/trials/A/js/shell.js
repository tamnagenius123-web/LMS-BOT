/* shell.js — router (hash or ?view=), view transitions, nav indicator, ⌘K command bar (M7), ⌘J agent panel, theme reveal (M10),
   과목 + 소개 views, demo state bar, URL params (?state= ?play= ?note= ?drop= ?embed= ?motion= ?theme=). */
(() => {
  "use strict";
  const { $, $$, anim, done, flip, reduced, E, ms, sleep, esc, icon, store, toast, thinkPill } = A;
  const C = D.course;
  const P = new URLSearchParams(location.search);
  const VIEWS = ["today", "board", "notes", "calendar", "courses", "intro"];
  const Shell = { view: null, logs: [
    { t: "07:32", txt: "8주차 복습 노트 초안 작성 · 근거 6", undo: false },
    { t: "07:31", txt: "6과목 수집 · 부분 성공 4/6 · 금융시장론 본문 실패", undo: false },
    { t: "07:30", txt: "텍스트 분석 세션 만료 → 자동 로그인 1회 → 멈춤", undo: false },
  ] };
  window.Shell = Shell;

  // ---------------- routing ----------------
  function parse(t) { const [v, sub] = String(t || "").split(":"); return { v: VIEWS.includes(v) ? v : "today", sub }; }
  function show(v, sub, o = {}) {
    const swap = () => {
      $$(".view").forEach((s) => s.classList.toggle("on", s.dataset.view === v));
      Shell.view = v;
      $$(".nav-item").forEach((a) => a.classList.toggle("active", a.dataset.view === v));
      $$("#tabbar a").forEach((a) => a.classList.toggle("active", a.dataset.view === v));
      moveInd();
      if (v === "board") Board.onShow();
      if (v === "notes") Notes.onShow(sub || P.get("note"));
      if (v === "calendar") Cal.onShow(sub ? { view: sub } : {});
      if (v === "courses") courses();
      if (v === "intro") intro();
      if (!o.keepScroll) window.scrollTo(0, 0);
      $("#wire-layer").innerHTML = ""; $$(".more-pill").forEach((p) => p.remove());
      document.title = { today: "오늘", board: "보드 · 기말 지도", notes: "노트", calendar: "캘린더", courses: "과목", intro: "LMS-BOT 드롭" }[v] + " · LMS-BOT";
    };
    if (Shell.view && Shell.view !== v && document.startViewTransition && !reduced() && !o.instant) document.startViewTransition(swap);
    else swap();
  }
  Shell.go = (target, o = {}) => {
    const { v, sub } = parse(target);
    if (location.hash !== "#" + v) history.pushState(null, "", (P.has("embed") ? "?embed=1" : location.search.replace(/([?&])view=[^&]*&?/, "$1").replace(/[?&]$/, "")) + "#" + v);
    show(v, sub, o);
  };
  function moveInd() {
    const a = $(".nav-item.active"), ind = $(".nav-ind");
    if (!a) { ind.style.opacity = 0; return; }
    ind.style.opacity = 1; ind.style.transform = `translateY(${a.offsetTop}px)`;
  }
  addEventListener("popstate", () => show(parse(location.hash.slice(1)).v));
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a[href^='#']"); if (!a) return;
    const v = a.getAttribute("href").slice(1); if (!VIEWS.includes(v)) return;
    e.preventDefault(); Shell.go(a.dataset.note ? "notes:" + a.dataset.note : v);
  });

  // ---------------- theme (M10: circle reveal from the pressed button) ----------------
  function setTheme(t, btn) {
    const apply = () => { if (t === "dark") document.documentElement.dataset.theme = "dark"; else delete document.documentElement.dataset.theme; $("#theme-btn use").setAttribute("href", t === "dark" ? "#i-sun" : "#i-moon"); try { localStorage.setItem("lmsA-theme", t); } catch (e) {} };
    if (!document.startViewTransition || reduced()) { apply(); return; }
    const r = btn.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document.documentElement.classList.add("vt-theme");
    const vt = document.startViewTransition(apply);
    vt.ready.then(() => document.documentElement.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] }, { duration: 520, easing: E.out, pseudoElement: "::view-transition-new(root)" }));
    vt.finished.finally(() => document.documentElement.classList.remove("vt-theme"));
    const ic = $("#theme-btn svg"); ic.animate([{ transform: "rotate(0) scale(1)" }, { transform: "rotate(90deg) scale(.4)" }, { transform: "rotate(0) scale(1)" }], { duration: 420, easing: E.io });
  }
  $("#theme-btn").onclick = (e) => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark", e.currentTarget);
  if (document.documentElement.dataset.theme === "dark") $("#theme-btn use").setAttribute("href", "#i-sun");

  // ---------------- command bar (M7) ----------------
  const CMDS = [
    ["최근", [["note", "8주차 · 탄력성", "노트 · 경제학 기초", () => Shell.go("notes:lec8")], ["board", "기말 지도", "보드 · 9개", () => Shell.go("board")]]],
    ["이동", [["home", "오늘", "", () => Shell.go("today"), ["G", "T"]], ["board", "보드", "", () => Shell.go("board"), ["G", "B"]], ["note", "노트", "", () => Shell.go("notes"), ["G", "N"]], ["cal", "캘린더", "", () => Shell.go("calendar"), ["G", "C"]], ["course", "과목", "", () => Shell.go("courses"), ["G", "K"]]]],
    ["실행", [["plus", "새 노트", "", () => { Shell.go("notes"); toast(`${icon("note")}새 노트를 만들었어요`); }, ["N"]], ["plus", "새 보드", "", () => toast(`${icon("board")}새 보드 · 템플릿: 시험 범위 지도 / 주간 정리`)], ["refresh", "다시 수집", "실패한 과목만", () => { Shell.go("today"); setTimeout(() => $("#retry-fm") && $("#retry-fm").click(), 500); }], ["lock", "로그인 이어받기", "텍스트 분석", () => Today.openTakeover($("#needs-go"))], ["shield", "연결", "세션 · 권한 · 사용량", () => openPanel(true)]]],
    ["에이전트에게 묻기", [["agent", "퀴즈 3 범위로 연습문제 3개 만들어 줘", "보드에 카드 추가", "quiz"], ["agent", "보드 정리해 줘", "기말 지도 · 묶기와 연결", "arrange"], ["agent", "이번 주 공부 날짜 제안해 줘", "플랜에 제안 막대", "plan"]]],
  ];
  let cmd = null;
  function openCmd(prefill = "", origin = null, viaKey = false) {
    if (cmd) return;
    const host = $("#overlays");
    const wrap = document.createElement("div"); wrap.className = "cmdk-wrap"; wrap.setAttribute("role", "dialog"); wrap.setAttribute("aria-modal", "true"); wrap.setAttribute("aria-label", "찾기·실행");
    wrap.innerHTML = `<div class="cmdk-scrim"></div><div class="cmdk"><div class="cmdk-in">${icon("search")}<input id="cmd-in" placeholder="무엇이든 물어보세요, / 로 기능" autocomplete="off" aria-label="검색 또는 명령"><kbd>Esc</kbd></div><div class="cmdk-list" id="cmd-list" role="listbox"><span class="cmdk-hl" id="cmd-hl"></span></div>
      <div class="cmdk-foot"><span><kbd>↑</kbd><kbd>↓</kbd> 고르기</span><span><kbd>↵</kbd> 실행</span><span style="margin-left:auto"><span class="orb" style="width:12px;height:12px"></span>에이전트는 실행 전에 무엇을 건드릴지 먼저 보여줘요</span></div></div>`;
    host.append(wrap);
    const box = $(".cmdk", wrap), scrim = $(".cmdk-scrim", wrap), input = $("#cmd-in");
    cmd = { wrap, i: 0, rows: [] };
    if (reduced() || viaKey) { anim(box, [{ opacity: 0 }, { opacity: 1 }], { dur: 120, ease: "linear" }); anim(scrim, [{ opacity: 0 }, { opacity: 1 }], { dur: 120, ease: "linear" }); }
    else {
      const o = origin && origin.getBoundingClientRect(), b = box.getBoundingClientRect();
      if (o) box.style.transformOrigin = `${o.left + o.width / 2 - b.left}px ${o.top + o.height / 2 - b.top}px`;
      anim(box, [{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "none" }], { dur: 200, ease: E.sheet });
      anim(scrim, [{ opacity: 0 }, { opacity: 1 }], { dur: 160, ease: "linear" });
    }
    input.value = prefill; renderCmd(prefill, false); input.focus();
    input.addEventListener("input", () => renderCmd(input.value, true));
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); cmd.i = Math.min(cmd.rows.length - 1, cmd.i + 1); hl(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); cmd.i = Math.max(0, cmd.i - 1); hl(); }
      else if (e.key === "Enter") { e.preventDefault(); const r = cmd.rows[cmd.i]; r && r.click(); }
      else if (e.key === "Escape") { e.preventDefault(); closeCmd(); }
    });
    scrim.onclick = closeCmd;
  }
  Shell.openCmd = (t) => openCmd(t || "", null, false);
  function renderCmd(q, animate) {
    const list = $("#cmd-list"); const before = new Map($$(".crow", list).map((r) => [r.dataset.k, r.getBoundingClientRect()]));
    const qq = q.trim();
    let html = "";
    const groups = CMDS.map(([g, xs]) => [g, xs.filter((x) => !qq || x[1].includes(qq) || x[2].includes(qq) || g.includes(qq))]).filter(([, xs]) => xs.length);
    groups.forEach(([g, xs]) => { html += `<div class="cmdk-g">${g}</div>` + xs.map((x) => rowHTML(x)).join(""); });
    if (qq && !groups.some(([g]) => g === "에이전트에게 묻기")) html += `<div class="cmdk-g">에이전트에게 묻기</div>` + rowHTML(["agent", qq, "새 요청", "free"]);
    list.innerHTML = `<span class="cmdk-hl" id="cmd-hl"></span>` + html;
    cmd.rows = $$(".crow", list); cmd.i = Math.min(cmd.i, Math.max(0, cmd.rows.length - 1)); if (animate) cmd.i = 0;
    cmd.rows.forEach((r, i) => { r.onclick = () => runRow(r); r.onmousemove = () => { if (cmd.i !== i) { cmd.i = i; hl(); } }; });
    if (animate && !reduced()) cmd.rows.forEach((r) => { const f = before.get(r.dataset.k); if (!f) return; const l = r.getBoundingClientRect(); const dy = f.top - l.top; if (Math.abs(dy) > 0.5) r.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 280, easing: E.io }); });
    hl(true);
  }
  function rowHTML(x) {
    const [ic, label, sub, fn, keys] = x; const agent = ic === "agent";
    return `<button class="crow" type="button" role="option" data-k="${esc(label)}" data-agent="${agent ? (typeof fn === "string" ? fn : "") : ""}"><span class="tile ${agent ? "agent" : ""}">${agent ? `<span class="orb" style="width:14px;height:14px"></span>` : icon(ic)}</span><b>${esc(label)}</b><small>${esc(sub)}</small><span class="keys">${(keys || (agent ? ["↵"] : [])).map((k) => `<kbd>${k}</kbd>`).join("")}</span></button>`;
  }
  function hl(instant) {
    const r = cmd.rows[cmd.i], h = $("#cmd-hl"); if (!r || !h) { if (h) h.style.opacity = 0; return; }
    h.style.opacity = 1; if (instant) h.style.transition = "none";
    h.style.transform = `translateY(${r.offsetTop}px)`;
    if (instant) requestAnimationFrame(() => (h.style.transition = ""));
    $$(".crow", $("#cmd-list")).forEach((x, i) => x.setAttribute("aria-selected", String(i === cmd.i)));
    r.scrollIntoView({ block: "nearest" });
  }
  async function runRow(r) {
    const k = r.dataset.k;
    const item = CMDS.flatMap(([, xs]) => xs).find((x) => x[1] === k);
    if (r.dataset.agent === "free") { preview(r, k); return; }
    if (r.dataset.agent !== undefined && r.dataset.agent !== "") { return agentRun(r, r.dataset.agent, k); }
    if (item && typeof item[3] === "function") { closeCmd(); item[3](); return; }
    // free text → typed task preview (run-preview chip)
    preview(r, k);
  }
  function preview(r, text) {
    const list = $("#cmd-list");
    $$(".run-prev", list).forEach((x) => x.remove());
    const p = document.createElement("div"); p.className = "run-prev";
    p.innerHTML = `<div class="rp-top"><span class="orb" style="width:14px;height:14px"></span>요약 작업으로 바꿨어요 · “${esc(text)}”</div>
      <ul><li><span>건드리는 곳</span><span>노트 ‘8주차 · 탄력성’에 AI 블록 1개 (제안으로만)</span></li><li><span>근거 범위</span><span>경제학 기초 · 공지 2 · 전사 1</span></li><li><span>예상 비용</span><span class="t-num">US$0.01 · 오늘 한도 안</span></li></ul>
      <div class="rp-act"><button class="btn btn-sm" type="button" data-go>실행 <kbd style="background:transparent;box-shadow:inset 0 0 0 1px rgba(255,255,255,.3);color:inherit">↵</kbd></button><button class="btn btn-ghost btn-sm" type="button" data-no>취소</button><span class="t-cap muted">제출·삭제·LMS 쓰기는 하지 않아요</span></div>`;
    r.after(p);
    if (!reduced()) anim(p, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { dur: 200 });
    $("[data-go]", p).onclick = async () => { closeCmd(); Shell.go("notes:lec8"); await sleep(600); toast(`<span class="orb" style="width:12px;height:12px"></span>노트에 AI 블록을 제안했어요 · 수락 ↵ / 거절 Esc`); };
    $("[data-no]", p).onclick = () => p.remove();
  }
  async function agentRun(r, kind, label) {
    // the chosen row turns into a thinking pill in place
    const host = document.createElement("span"); r.replaceChildren(host); r.disabled = true;
    const pill = thinkPill(host, kind === "quiz" ? "퀴즈 3 공지 본문 읽는 중" : kind === "arrange" ? "보드 읽는 중" : "마감과 시간표 읽는 중");
    await sleep(reduced() ? 200 : 900);
    pill.done(kind === "quiz" ? "보드에 카드 3장 추가함" : kind === "arrange" ? "보드로 이동해서 정리할게요" : "플랜에 제안 막대 1개");
    await sleep(reduced() ? 100 : 520);
    await closeCmd();
    if (kind === "quiz") Board.quizDrop();
    else if (kind === "arrange") Board.arrange();
    else { Shell.go("calendar:plan"); }
    Shell.log(label);
  }
  async function closeCmd() {
    if (!cmd) return; const { wrap } = cmd; cmd = null;
    if (!reduced()) await done(anim($(".cmdk", wrap), [{ opacity: 1 }, { opacity: 0, transform: "scale(.98)" }], { dur: 140, ease: E.in }));
    wrap.remove();
  }

  // ---------------- agent panel (⌘J) ----------------
  function panelHTML() {
    const q = Today.queue();
    return `<div class="ap-head"><span class="orb" aria-hidden="true"></span><b style="font-size:15px">에이전트</b><span class="t-cap muted">이름 없는 에이전트 · 제안만 해요</span><span style="flex:1"></span><button class="ibtn" type="button" id="ap-close" aria-label="닫기">${icon("x")}</button></div>
      <div class="ap-body">
        <section class="ap-sec"><h4>지금</h4><div id="ap-now"><span class="think"><span class="orb" aria-hidden="true"></span><span class="lbl">대기 · 다음 수집 내일 07:30</span></span></div></section>
        <section class="ap-sec"><h4>필요해요 <span class="t-num" style="color:var(--ink)">${q.length}</span></h4>${q.length ? q.map((x, i) => `<div class="ap-q"><span class="rank ${i === 0 ? "top" : ""}">${i + 1}</span><div><b>${esc(x.title)}</b><small>${esc(x.chip)}${i === 0 ? " · 맨 위에 떠 있어요" : ""}</small></div><button class="btn btn-ghost btn-xs" type="button" data-q="${x.go}">${esc(x.primary)}</button></div>`).join("") : `<p class="t-cap muted" style="margin:0">기다리는 게 없어요</p>`}</section>
        <section class="ap-sec"><h4>수집 · run 7f3a</h4><div class="fl-mini">${D.COURSES.map((c) => { const s = D.STATUS[Today.S.st[c.id]]; return `<div><span class="sw sw-${c.sw}"></span>${c.name}<span class="tag ${s.cls}">${icon(s.icon)}${s.word}</span></div>`; }).join("")}</div></section>
        <section class="ap-sec"><h4>활동 · 실행 단위로 되돌릴 수 있어요</h4><div class="act-log" id="act-log">${Shell.logs.map((l, i) => `<div class="act"><span class="orb"></span><span>${esc(l.txt)}<br><span class="t">${l.t}</span></span>${l.undo ? `<button class="btn btn-ghost btn-xs" type="button" data-undo-log="${i}">${icon("undo")}</button>` : "<span></span>"}</div>`).join("")}</div></section>
        <section class="ap-sec"><h4>권한</h4><div class="tool-map">${D.TOOLS.map((t) => `<span class="tool ${t.state === "denied" ? "none" : ""}">${icon(t.state === "denied" ? "lock" : "check")}${esc(t.name)}<span class="sub">${esc(t.sub)}</span></span>`).join("")}</div>
          <p class="t-cap muted" style="margin:8px 0 0">과제 제출은 잠겨 있어요 · 초안까지만 에이전트, 제출은 학생</p></section>
        <section class="ap-sec"><h4>자동 규칙</h4><div class="rule"><span class="andor">만약</span><span class="token">공지 본문</span>에<span class="token">휴강</span><span class="andor">이면</span><span class="token">캘린더 휴강 표시</span><span class="token">오늘에 알림</span></div></section>
        <section class="ap-sec"><h4>사용량 · 이번 달</h4><div class="meter"><i class="a" style="width:42%"></i><i class="b" style="width:22%"></i></div><div class="meter-row"><span class="t-num">US$3.20 / 5.00</span><span>전사 2.10 · 요약 1.10</span></div></section>
      </div>
      <div class="ap-foot"><span class="ci-chip" style="margin-bottom:8px"><span class="ci-dots"><b></b><b></b><b class="run"></b></span>근거 범위 · 경제학 기초 3건</span>
        <form class="composer" id="ap-comp"><textarea rows="2" placeholder="후속 질문 · 예) 퀴즈 3에서 계산 문제만 뽑아 줘" aria-label="에이전트에게 후속 질문"></textarea><div class="bar"><span class="t-cap muted">↵ 보내기 · 실행 전 미리보기</span><span class="grow"></span><button class="send" type="submit" aria-label="보내기">${icon("send")}</button></div></form></div>`;
  }
  function openPanel(on) {
    const p = $("#apanel"); const open = on ?? !p.classList.contains("open");
    if (open) { p.innerHTML = panelHTML(); wirePanel(); }
    p.classList.toggle("open", open); p.setAttribute("aria-hidden", String(!open));
    if (open) setTimeout(() => $("#ap-close") && $("#ap-close").focus({ preventScroll: true }), 50);
  }
  Shell.openPanel = openPanel;
  function wirePanel() {
    $("#ap-close").onclick = () => openPanel(false);
    $$("[data-q]", $("#apanel")).forEach((b) => (b.onclick = () => { openPanel(false); const g = b.dataset.q; if (g === "takeover") Today.openTakeover(b); else Shell.go(g); }));
    $("#ap-comp").onsubmit = (e) => { e.preventDefault(); const t = $("textarea", e.target).value.trim(); if (!t) return; openPanel(false); openCmd(t); };
    $$("[data-undo-log]", $("#apanel")).forEach((b) => (b.onclick = () => { const l = Shell.logs[+b.dataset.undoLog]; l.undo = false; toast(`${icon("undo")}되돌렸어요 · ${esc(l.txt)}`); openPanel(true); }));
  }
  Shell.log = (txt) => { Shell.logs.unshift({ t: "09:4" + Math.min(9, 2 + Shell.logs.length - 3), txt, undo: true }); if ($("#apanel").classList.contains("open")) openPanel(true); };
  Shell.resolveNeed = (key) => { Today.S.queue = Today.S.queue.filter((k) => !k.startsWith(key)); Today.renderAll(); };
  Shell.syncStudy = (p) => { const b = $("#cont-prog"); if (b) b.style.width = p.pct + "%"; const r = $(".cont .row2 span"); if (r) r.textContent = `읽음 ${Notes.N.study.read.length}/4 · 확인 문제 ${Notes.N.study.q.length}/2`; };
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-apanel]"); if (b) { e.preventDefault(); openPanel(); } const c = e.target.closest("[data-cmdk]"); if (c) { e.preventDefault(); openCmd("", c); } });
  $("#need-pill").onclick = () => { Shell.go("today"); setTimeout(() => { const n = $("#needs"); if (n && !reduced()) n.animate([{ transform: "translateX(0)" }, { transform: "translateX(-4px)" }, { transform: "translateX(0)" }], { duration: 220 }); }, 300); };
  $("#acct").onclick = () => openPanel(true);

  // ---------------- keyboard ----------------
  let gPending = 0;
  addEventListener("keydown", (e) => {
    const typing = e.target.closest && e.target.closest("input, textarea, [contenteditable='true']");
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); cmd ? closeCmd() : openCmd("", null, true); return; }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") { e.preventDefault(); openPanel(); return; }
    if (e.key === "Escape" && $("#apanel").classList.contains("open")) { openPanel(false); return; }
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "/" && !cmd) { e.preventDefault(); openCmd("", null, true); return; }
    const k = e.key.toLowerCase();
    if (k === "g") { gPending = Date.now(); return; }
    if (Date.now() - gPending < 900) { const m = { t: "today", b: "board", n: "notes", c: "calendar", k: "courses" }[k]; if (m) { e.preventDefault(); e.stopImmediatePropagation(); gPending = 0; Shell.go(m); } }
  }, true);

  // ---------------- 과목 ----------------
  function courses() {
    const w = $("#courses-wrap");
    w.innerHTML = `<div class="sec-h" style="margin-top:28px"><span class="t-section">과목</span><span class="cnt t-num">6</span><span class="t-cap muted">2026-2학기 · 07:30 수집 기준</span></div>
      <div class="kgrid">${D.COURSES.map((c) => { const st = Today.S.st[c.id], s = D.STATUS[st]; const pipe = st === "ok" ? ["d", "d", "d", "d"] : c.pipe;
        return `<a class="course-card card" href="#courses" data-k="${c.id}"><div class="k-top"><span class="k-sw sw-${c.sw}">${c.glyph}</span><span class="sp"></span><span class="tag ${s.cls}">${icon(s.icon)}${s.word}</span></div>
          <h3>${c.name}</h3><div class="meta"><span>수업</span><span>${c.sched} · ${c.room}</span><span>다음</span><span>${c.next}</span><span>마감</span><span>${c.due}</span></div>
          <span class="newn t-num">${st === "ok" ? String(c.newN).padStart(2, "0") : "??"}</span>
          <div class="k-foot"><span class="pipe4l">${pipe.map((p) => `<i class="${p}"></i>`).join("")}</span><span>로그인 · 목록 · 본문 · 요약</span><span class="sp"></span><span>${st === "ok" ? "새 " + c.newN : "모름"}</span></div></a>`; }).join("")}</div>
      <div class="sec-h" style="margin-top:44px"><span class="t-section">경제학 기초 · 8주차 영상</span><span class="t-cap muted">전사 52:10 · 핵심 구간 6 · 영상 확보 → 음성 → 전사 6/6 → 핵심 구간 → 공지 대조</span></div>
      <div class="seg-row">${[["31:05", "‘기말에 계산 문제로 하나’", "시험 언급 · 공지 퀴즈 3 범위와 겹침"], ["12:40", "탄력성의 정의", "교재 p.138과 같은 설명"], ["44:18", "총수입과 탄력성", "영상에서만 · 교재에 예시 없음"]].map(([t, h, why]) => `<div class="kseg"><span class="tc t-num">▶ ${t}</span><b>${h}</b><span class="why"><span class="drv"><i></i>파생</span> ${why}</span><div class="acts"><button class="btn btn-ghost btn-xs" type="button" onclick="Shell.go('board')">${icon("board")}보드에</button><button class="btn btn-ghost btn-xs" type="button" onclick="Shell.go('notes:lec8')">${icon("note")}노트에</button></div></div>`).join("")}</div>
      <p class="attend">LMS 출석 표시 ‘출석’ · 11/26 확인 — 진도율이 아니라 출석 표시로만 봐요</p>
      <div class="sec-h" style="margin-top:28px"><span class="t-cap muted">과제는 ‘초안 만들기’와 ‘LMS에서 제출하기 ↗’만 있어요 · 제출은 학생이 직접</span></div>`;
    if (!reduced()) $$(".course-card", w).forEach((c, i) => anim(c, [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { dur: 280, delay: i * 40 }));
  }

  // ---------------- 소개 (index) ----------------
  function intro() {
    const w = $("#intro"); if (w.dataset.done) { replayIntro(); return; } w.dataset.done = 1;
    const steps = [["로그인 이어받기", "필요해요 → 서버 브라우저 넘겨받기", "?state=ready&play=takeover#today"], ["재개 · 수집", "칩이 수집됨으로, 새 공지가 받은 것에", "?state=resumed#today"], ["보드에 올리기", "수집함에서 끌어 칸에 붙이기", "#board"], ["에이전트 연결", "커서가 카드를 옮기고 화살표를 그어요", "?play=arrange#board"], ["복습 노트 확인", "꾹 눌러 확인하고 저장", "?note=study#notes"], ["후보 날짜 확정", "요일 칸으로 끌어다 놓기", "#calendar"]];
    const cards = [["오늘", "필요해요 · 과목 상태 · 받은 것", "#today"], ["보드", "카드 · 스티키 · 연결 · 에이전트 커서", "#board"], ["노트", "블록 · / 메뉴 · AI 블록", "#notes"], ["캘린더", "주간 · 휴강 · 후보 날짜", "#calendar"], ["과목", "6과목 · 영상 핵심 구간", "#courses"]];
    w.innerHTML = `<section class="intro-hero" id="intro-hero"><div class="kick"><span class="logo-mark"></span>LMS-BOT · 숭실대 LMS 대리 에이전트 · 합성 데이터 데모</div>
      <h1 id="intro-h">LMS는 에이전트가, 정리는 내가.</h1>
      <p>공지·강의 영상·과제를 매일 아침 대신 모으고, 제목이 아니라 본문으로 판정해요. 로그인이 필요하면 멈추고 넘겨줘요. 모은 건 보드와 노트에서 내 방식대로.</p>
      <div class="cta"><a class="btn" href="#today">오늘 열기 <span class="arr">${icon("arrow")}</span></a><button class="btn btn-ghost" type="button" id="intro-replay">${icon("refresh")}리빌 다시</button></div>
      <span class="intro-num t-num">06</span>
      <div class="intro-shot" id="intro-shot"><iframe title="오늘 화면 미리보기" src="?embed=1#today" loading="lazy" tabindex="-1"></iframe></div></section>
      <div class="vcards scroll-in">${cards.map(([t, s, h]) => `<a class="vcard" href="${h}"><span class="th"><iframe title="${t} 미리보기" src="?embed=1${h}" loading="lazy" tabindex="-1"></iframe></span><b>${t}</b><small>${s}</small></a>`).join("")}</div>
      <div class="sec-h scroll-in" style="margin-top:48px"><span class="t-section">데모 경로</span><span class="t-cap muted">6단계 · 각 카드가 그 상태로 바로 열려요</span></div>
      <div class="path scroll-in" style="margin-top:0">${steps.map(([t, s, h], i) => `<a class="pstep" href="${h}" data-full><span class="n t-num">${String(i + 1).padStart(2, "0")}</span><b>${t}</b><small>${s}</small></a>`).join("")}</div>`;
    $$("[data-full]", w).forEach((a) => (a.onclick = (e) => { e.preventDefault(); location.href = location.pathname + a.getAttribute("href"); }));
    $$(".vcard", w).forEach((a) => (a.onclick = (e) => { e.preventDefault(); Shell.go(a.getAttribute("href").slice(1)); }));
    $("#intro-replay").onclick = replayIntro;
    replayIntro();
  }
  function replayIntro() {
    if (reduced()) return;
    const hero = $("#intro-hero"), h = $("#intro-h");
    // clip-path website reveal (library components.css clip-reveal, blur dropped)
    anim(hero, [{ clipPath: "inset(49% 18% 49% 18% round 28px)" }, { clipPath: "inset(0 0 0 0 round 24px)" }], { dur: ms("--m-reveal"), ease: E.reveal });
    if (!h.dataset.split) { A.splitGlyphs(h); h.dataset.split = 1; }
    A.riseGlyphs($$(".g", h), { delay: 300 });
    anim($("#intro-shot"), [{ transform: "translateY(60px)", opacity: 0 }, { transform: "none", opacity: 1 }], { dur: 620, delay: 520, ease: E.settle });
    anim($(".intro-num"), [{ transform: "translateY(60%)" }, { transform: "none" }], { dur: 620, delay: 380, ease: E.settle });
  }

  // ---------------- demo bar ----------------
  function wireDemo() {
    const bar = $("#demobar");
    const fold = (c) => { bar.classList.toggle("collapsed", c); $("#demo-fold").innerHTML = c ? `${icon("motion")}데모` : icon("car"); try { localStorage.setItem("lmsA-demofold", c ? "1" : "0"); } catch (e) {} };
    let f = null; try { f = localStorage.getItem("lmsA-demofold"); } catch (e) {}
    fold(P.get("demo") === "1" ? false : f ? f === "1" : true);
    $("#demo-fold").onclick = () => fold(!bar.classList.contains("collapsed"));
    bar.addEventListener("click", (e) => {
      const s = e.target.closest("[data-state]");
      if (s) { Board.reset(); Notes.reset(); Cal.reset(); store.del("todos"); Today.S.todos.clear(); Gantt.syncAll(true); Today.setState(s.dataset.state); markState(s.dataset.state); Shell.go("today"); return; }
      if (e.target.closest("[data-replay]")) { Shell.go("today"); setTimeout(() => Today.morningDrop(), 350); return; }
      if (e.target.closest("[data-motion-toggle]")) { const r = document.documentElement.dataset.motion === "reduced"; if (r) delete document.documentElement.dataset.motion; else document.documentElement.dataset.motion = "reduced"; try { localStorage.setItem("lmsA-motion", r ? "" : "reduced"); } catch (er) {} markState(Today.S.name); }
    });
  }
  function markState(n) { $$("#demobar [data-state]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.state === n))); const m = $("#demobar [data-motion-toggle]"); m.setAttribute("aria-pressed", String(document.documentElement.dataset.motion === "reduced")); }

  // ---------------- boot ----------------
  addEventListener("scroll", () => $("#topbar").classList.toggle("scrolled", scrollY > 4), { passive: true });
  addEventListener("resize", moveInd);
  async function boot() {
    if (P.get("motion")) document.documentElement.dataset.motion = P.get("motion");
    if (P.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
    if (P.has("embed")) { $("#demobar").hidden = true; document.documentElement.classList.add("embed"); }
    Today.init();
    const st = ["ready", "auth", "resumed", "empty"].includes(P.get("state")) ? P.get("state") : "ready";
    Today.setState(st); markState(st);
    wireDemo();
    const first = P.get("view") || location.hash.slice(1) || "today";
    show(parse(first).v, P.get("note") || parse(first).sub, { instant: true });
    moveInd();
    // fonts first, then the once-a-day drop
    try { await Promise.race([Promise.all(["48px PartialSans", "15px WantedSansVariable", "700 12px LevelUpTag"].map((f) => document.fonts.load(f, "오늘의 드롭 가나다 0123"))), sleep(1500)]); } catch (e) {}
    $$(".tabs").forEach((t) => A.tabsIndicator(t));
    window.__ready = true;
    let last = null; try { last = localStorage.getItem("lmsA-dropday"); } catch (e) {}
    const wantDrop = P.get("drop") === "1" || (P.get("drop") !== "0" && !P.has("embed") && !P.has("play") && last !== "2026-12-03");
    if (Shell.view === "today" && wantDrop) { try { localStorage.setItem("lmsA-dropday", "2026-12-03"); } catch (e) {} Today.morningDrop(); }
    const play = P.get("play");
    if (play === "arrange") setTimeout(() => Board.arrange(), 700);
    if (play === "quiz") setTimeout(() => Board.quizDrop(), 700);
    if (play === "takeover") setTimeout(() => Today.openTakeover($("#needs-go")), 500);
    if (play === "fleet") setTimeout(() => Today.toggleFleet(true), 300);
  }
  boot();
})();
