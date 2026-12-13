/* LMS-BOT v3 · trial B — 캘린더 (planner week, liked @uiuxjosh planner) + 플랜 Gantt (liked Arc Gantt).
   Library structures re-used: .week/.event/.now-line (components.css:177-199, react/CourseSchedule.tsx),
   .chip[aria-pressed] filters (:183-187), .tabs (:341-343), [popover] (:409-412), .gantt/.bar/.today (:296-312). */
(() => {
  "use strict";
  const { $, $$, anim, enter, svgEl, roundedPath, toast, store, sleep, reduced, E, clamp, lerp } = window.M;
  const L = window.LMSB, ICON = L.ICON, COURSE = L.COURSE, cvar = L.cvar;
  const DAYS = [["월", 30, 11], ["화", 1, 12], ["수", 2, 12], ["목", 3, 12], ["금", 4, 12], ["토", 5, 12], ["일", 6, 12]];
  const H0 = 9, H1 = 20, PH = 44;
  const y = (h, m = 0) => (h - H0 + m / 60) * PH;
  const EV = [
    { d: 0, s: [9, 0], e: [10, 15], c: "econ", t: "경제학 기초", r: "조만식기념관 304" },
    { d: 0, s: [13, 30], e: [14, 45], c: "fin", t: "금융시장론", r: "진리관 412" },
    { d: 1, s: [10, 30], e: [11, 45], c: "data", t: "데이터 분석 입문", r: "정보과학관 201" },
    { d: 1, s: [13, 30], e: [14, 45], c: "poem", t: "현대시 읽기", r: "벤처관 309" },
    { d: 1, s: [15, 0], e: [16, 15], c: "text", t: "텍스트 분석", r: "형남공학관 114" },
    { d: 2, s: [9, 0], e: [10, 15], c: "econ", t: "경제학 기초", r: "조만식기념관 304" },
    { d: 2, s: [13, 30], e: [14, 45], c: "fin", t: "금융시장론", r: "진리관 412" },
    { d: 2, s: [19, 0], e: [20, 0], mine: true, t: "복습 · 7주차", r: "내 일정" },
    { d: 3, s: [10, 30], e: [11, 45], c: "data", t: "데이터 분석 입문", r: "정보과학관 201", off: true },
    { d: 3, s: [13, 30], e: [14, 45], c: "poem", t: "현대시 읽기", r: "벤처관 309", note: "쪽지시험 예고 ▶" },
    { d: 3, s: [15, 0], e: [16, 15], c: "text", t: "텍스트 분석", r: "형남공학관 114", auth: true },
    { d: 3, s: [19, 0], e: [20, 0], mine: true, t: "복습 노트 8주차 읽기", r: "내 일정 · 플랜에서" },
    { d: 4, s: [10, 30], e: [12, 20], c: "write", t: "전공 글쓰기", r: "진리관 105" },
  ];
  let cand = store.get("lmsb:cand", { placed: null });
  let viewMode = "week";

  function render() {
    const host = $("#cal");
    host.innerHTML = `
      <aside class="cal-side">
        <div class="mm">
          <div class="mm-h"><b>2026년 12월</b><span class="mono dim">14주차</span></div>
          <div class="mm-g">${["월", "화", "수", "목", "금", "토", "일"].map((d) => `<span class="dow">${d}</span>`).join("")}${miniMonth()}</div>
        </div>
        <div class="cal-sec"><span class="sec-s">과목</span><div class="chips">${D_COURSES().map((c) => `<button class="chip" aria-pressed="true" data-cf="${c.id}"><i class="sw" style="--c:${cvar(c.id)}"></i>${c.name}</button>`).join("")}</div></div>
        <div class="cal-sec"><span class="sec-s">날짜 후보 <span class="mono">${cand.placed ? 0 : 1}</span></span>
          <div class="tray-c" id="candTray">${cand.placed ? `<p class="dim empty-c">후보를 다 정했어요.</p>` : candHTML()}</div>
        </div>
        <div class="cal-legend">
          <span><i class="lg off"></i>휴강 · 공지 본문</span><span><i class="lg ghost"></i>후보 · 확인 전</span><span><i class="lg vid">${ICON("play")}</i>영상에서만</span><span><i class="lg mine"></i>내 일정</span><span><i class="lg dl">◆</i>LMS 마감 (잠김)</span>
        </div>
      </aside>
      <section class="cal-main">
        <header class="cal-h">
          <div><h2 class="cal-title">11월 30일 – 12월 6일</h2><span class="mono dim">2026-2학기 14주차 · 시간표와 공지에서 만든 일정</span></div>
          <span class="grow"></span>
          <div class="tabs" role="tablist"><button role="tab" aria-selected="${viewMode === "week"}" data-cv="week">주</button><button role="tab" aria-selected="false" data-cv="month" disabled title="데모에서는 주·플랜만">월</button><button role="tab" aria-selected="${viewMode === "plan"}" data-cv="plan">플랜</button></div>
        </header>
        <div class="cal-body" id="calBody">${viewMode === "plan" ? planHTML() : weekHTML()}</div>
      </section>
      <div popover id="evPop" class="ev-pop"></div>`;
    bind();
    if (viewMode === "plan") requestAnimationFrame(planLayout);
  }
  const D_COURSES = () => window.LMSB_DATA.courses;
  function miniMonth() {
    let out = "<span></span>"; // Dec 1 2026 is a Tuesday
    for (let d = 1; d <= 31; d++) {
      const cls = d === 3 ? "is-today" : d >= 1 && d <= 6 ? "wk" : "";
      const dot = [4, 7, 10].includes(d) ? "<i></i>" : "";
      out += `<span class="md ${cls}">${d}${dot}</span>`;
    }
    return out;
  }
  function candHTML() {
    return `<div class="cand" id="cand" tabindex="0" aria-label="날짜 후보: 현대시 읽기 쪽지시험 — 끌어서 날짜에 놓기">
      <div class="cand-h"><span class="kind video">${ICON("play")}영상에서만</span><span class="ci-course"><i class="sw" style="--c:${cvar("poem")}"></i>현대시 읽기</span></div>
      <b>쪽지시험</b>
      <p class="why">강의 9주차 ▶ 22:10 “다음 주 금요일쯤” — 강의일(11/26) 기준이면 12/4, 오늘 기준이면 12/11. 공지는 아직 없어요.</p>
      <div class="cand-f"><span class="dim">끌어서 날짜에 놓기</span><span class="grow"></span><button class="btn quiet sm" data-cand="4">12/4로 확정</button></div>
    </div>`;
  }
  function weekHTML() {
    const isOk = L.S && L.S.states.text === "ok";
    const cols = DAYS.map(([w, d, m], i) => {
      const today = i === 3;
      const evs = EV.filter((e) => e.d === i).map((e) => evHTML(e, isOk)).join("");
      const placed = cand.placed === i ? `<div class="event cand-ev confirmed" style="top:${y(13, 30) + 2}px;height:${y(14, 20) - y(13, 30) - 4}px" data-ev="cand">${ICON("play")}<b>쪽지시험</b><small>현대시 읽기 · 내가 확정 · ▶ 영상에서만</small></div>` : "";
      const ghost = !cand.placed && i === 4 ? `<div class="event cand-ghost" style="top:${y(13, 30) + 2}px;height:${y(14, 20) - y(13, 30) - 4}px">후보 · 쪽지시험?<small>▶ 영상에서만 · 확인 전</small></div>` : "";
      const dl = i === 4 ? `<div class="dl-pin" style="top:${y(18) - 11}px" data-ev="quiz"><span>◆</span>18:00 퀴즈 3 마감<i>${ICON("lock")}</i></div>` : "";
      const now = today ? `<div class="now-line" style="top:${y(9, 41)}px"><span></span><b class="mono">09:41</b></div>` : "";
      return `<div class="col day${today ? " is-today" : ""}${i > 4 ? " wkend" : ""}" data-day="${i}">${evs}${ghost}${placed}${dl}${now}</div>`;
    }).join("");
    const allday = DAYS.map((_, i) => {
      let inner = "";
      if (i === 2) inner = `<div class="ad changed" data-ev="changed"><s>전공 글쓰기 초안 23:59</s><span>변경됨 → 12/8</span></div>`;
      if (i === 4 && !cand.placed) inner = `<div class="ad ghost">후보 · 쪽지시험</div>`;
      if (i === 3) inner = `<div class="ad off-ad">휴강 1</div>`;
      return `<div class="ad-cell${i === 3 ? " is-today" : ""}${i > 4 ? " wkend" : ""}" data-drop="${i}">${inner}</div>`;
    }).join("");
    return `<div class="week planner" id="week">
      <div class="wk-head"><span></span>${DAYS.map(([w, d, m], i) => `<span class="wk-d${i === 3 ? " is-today" : ""}${i > 4 ? " wkend" : ""}"><small>${w}</small><b>${d}</b></span>`).join("")}</div>
      <div class="wk-ad"><span class="mono dim">종일</span>${allday}</div>
      <div class="wk-grid"><div class="times">${Array.from({ length: H1 - H0 + 1 }, (_, i) => `<span style="top:${i * PH}px">${String(H0 + i).padStart(2, "0")}:00</span>`).join("")}</div>${cols}<div class="now-all" style="top:${y(9, 41)}px"></div></div>
    </div>`;
  }
  function evHTML(e, isOk) {
    const top = y(...e.s) + 2, h = y(...e.e) - y(...e.s) - 4;
    if (e.mine) return `<div class="event mine" style="top:${top}px;height:${h}px" data-ev="mine"><b>${e.t}</b><small>${e.r}</small></div>`;
    const cls = e.off ? " off" : e.auth && !isOk ? " auth" : "";
    const tag = e.off ? `<span class="kind off">휴강</span>` : e.auth && !isOk ? `<span class="status auth">${ICON("lock")}확인 전</span>` : "";
    const sub = e.off ? "공지 본문 rev 2 · 보강 미정" : e.auth && isOk ? "형남공학관 507 (오늘만 변경)" : e.note ? `${e.r} · ${e.note}` : e.r;
    return `<div class="event ev-c${cls}" style="top:${top}px;height:${h}px;--ev-c:${cvar(e.c)}" data-ev="${e.off ? "off" : e.c}" tabindex="0">
      <b class="t">${e.t}</b><small>${String(e.s[0]).padStart(2, "0")}:${String(e.s[1]).padStart(2, "0")}–${String(e.e[0]).padStart(2, "0")}:${String(e.e[1]).padStart(2, "0")} · ${sub}</small>${tag}</div>`;
  }

  // ---------- plan Gantt (draggable, dependency highlight, Today line) ----------
  const COLW = 48, START = { m: 11, d: 30 }, NDAYS = 15;
  const dayLabel = (i) => { const d = 30 + i; return d <= 30 ? `11/${d}` : `12/${d - 30}`; };
  let PLAN = store.get("lmsb:plan-v2", null) || {
    lanes: [
      { id: "L1", t: "퀴즈 3", c: "econ" }, { id: "L2", t: "기말 프로젝트", c: "data" }, { id: "L3", t: "실습 2", c: "text" },
    ],
    bars: [
      { id: "p1", lane: 0, s: 2, n: 1, t: "복습 노트 읽기", pct: 100 },
      { id: "p2", lane: 0, s: 3, n: 1.5, t: "확인 질문", pct: 0, row: 1 },
      { id: "m1", lane: 0, s: 4, at: 0.75, ms: true, t: "퀴즈 3 · 12/4 18:00", lock: true, row: 1 },
      { id: "p3", lane: 1, s: 3, n: 5, t: "조원 정하기", pct: 40 },
      { id: "m2", lane: 1, s: 10, at: 0.95, ms: true, t: "조 명단 · 12/10", lock: true },
      { id: "p4", lane: 1, s: 11, n: 2, t: "데이터 수집", pct: 0, row: 1 },
      { id: "p5", lane: 1, s: 13, n: 2, t: "분석", pct: 0, row: 1 },
      { id: "p6", lane: 2, s: 5, n: 2, t: "실습 2 초안", pct: 0 },
      { id: "m3", lane: 2, s: 7, at: 0.95, ms: true, t: "실습 2 · 12/7 23:59", lock: true },
    ],
    deps: [["p1", "p2"], ["p2", "m1"], ["p3", "m2"], ["m2", "p4"], ["p4", "p5"], ["p6", "m3"]],
    ghost: { id: "gx", lane: 0, s: 3.5, n: 0.5, t: "제안 · 연습문제 3개 (오늘 저녁)", row: 2 },
  };
  const ROWH = 44, LANEPAD = 14;
  function laneRows(li) { return Math.max(...PLAN.bars.filter((b) => b.lane === li).map((b) => (b.row || 0) + 1), PLAN.ghost && PLAN.ghost.lane === li ? (PLAN.ghost.row || 0) + 1 : 1); }
  function laneTop(li) { let t = 0; for (let i = 0; i < li; i++) t += laneRows(i) * ROWH + LANEPAD * 2; return t; }
  function planHTML() {
    const total = PLAN.lanes.reduce((a, _, i) => a + laneRows(i) * ROWH + LANEPAD * 2, 0);
    return `<div class="gantt plan-g" id="planG">
      <div class="gantt-head pg-head"><span class="sec">플랜</span><span class="dim">막대를 끌면 앞뒤 단계가 같이 보여요 · ◆ LMS 마감은 원문에서 와서 잠겨 있어요</span><span class="grow"></span><span class="mono dim" id="planMsg"></span></div>
      <div class="pg-wrap">
        <div class="pg-lanes">${PLAN.lanes.map((l, i) => `<div class="pg-lane" style="height:${laneRows(i) * ROWH + LANEPAD * 2}px"><i class="sw" style="--c:${cvar(l.c)}"></i><b>${l.t}</b><small>${COURSE[l.c].name}</small></div>`).join("")}</div>
        <div class="pg-chart" id="pgChart" style="width:${NDAYS * COLW}px">
          <div class="pg-days">${Array.from({ length: NDAYS }, (_, i) => `<span class="${i === 3 ? "is-today" : ""}${[5, 6, 12, 13].includes(i) ? " wkend" : ""}" style="left:${i * COLW}px;width:${COLW}px">${dayLabel(i)}</span>`).join("")}</div>
          <div class="pg-body" style="height:${total}px">
            ${Array.from({ length: NDAYS }, (_, i) => `<i class="pg-col${[5, 6, 12, 13].includes(i) ? " wkend" : ""}" style="left:${i * COLW}px;width:${COLW}px"></i>`).join("")}
            ${PLAN.lanes.map((_, i) => `<i class="pg-sep" style="top:${laneTop(i)}px"></i>`).join("")}
            <svg class="g-wires" id="pgWires"></svg>
            <div class="today" style="left:${3 * COLW + COLW * 0.4}px"><b>오늘 09:41</b></div>
          </div>
        </div>
      </div>
      <div class="pg-foot"><span class="dim">막대를 끌어 보세요 · 마감 뒤로 밀리면 연결선이 끊겨요</span><span class="grow"></span><button class="btn quiet sm" data-plan="reset">${ICON("undo")}처음대로</button></div>
    </div>`;
  }
  function barXY(b) { const top = laneTop(b.lane) + LANEPAD + (b.row || 0) * ROWH + 8; return { x: b.s * COLW + 3, w: b.ms ? 0 : b.n * COLW - 6, top }; }
  function planLayout() {
    const body = $("#planG .pg-body"); if (!body) return;
    $$(".bar, .ms, .ghost-lab", body).forEach((n) => n.remove());
    PLAN.bars.forEach((b) => {
      const { x, w, top } = barXY(b); const n = document.createElement("div");
      if (b.ms) { n.className = "ms"; n.dataset.id = b.id; n.style.cssText = `left:${x - 3 + COLW * b.at}px;top:${top}px`; n.innerHTML = `<i>◆</i><span>${b.t}</span>${ICON("lock")}`; }
      else { n.className = "bar plan-bar" + (w < 56 ? " short" : "") + (w < 120 ? " nopct" : ""); n.dataset.id = b.id; n.style.cssText = `left:${x}px;top:${top}px;width:${w}px;--c:${cvar(PLAN.lanes[b.lane].c)}`; n.innerHTML = `<span class="bt">${b.t}</span><span class="pct mono">${b.pct}%</span><span class="pfill" style="width:${b.pct}%"></span>`; n.tabIndex = 0; n.setAttribute("aria-label", `${b.t} · ←→로 하루씩 옮기기`); }
      body.append(n);
    });
    if (PLAN.ghost) {
      const g = PLAN.ghost, { x, w, top } = barXY({ ...g });
      const n = document.createElement("div"); n.className = "bar ghost-bar"; n.style.cssText = `left:${x}px;top:${top}px;width:${w}px`; body.append(n);
      const lab = document.createElement("div"); lab.className = "ghost-lab"; lab.style.cssText = `left:${x + w + 8}px;top:${top}px`;
      lab.innerHTML = `${ICON("agent")}<span>${g.t}</span><span style="opacity:.7;font-weight:500">파생 · 근거 공지 rev 2</span><button data-gh="ok">수락</button><button data-gh="no" aria-label="거절">${ICON("x")}</button>`;
      body.append(lab);
    }
    planWires();
  }
  function planWires(focus) {
    const svg = $("#pgWires"); if (!svg) return; svg.innerHTML = "";
    let late = [];
    PLAN.deps.forEach(([a, b]) => {
      const A = PLAN.bars.find((x) => x.id === a), Bb = PLAN.bars.find((x) => x.id === b);
      const pa = barXY(A), pb = barXY(Bb);
      const x1 = A.ms ? pa.x - 3 + COLW * A.at + 7 : pa.x + pa.w, y1 = pa.top + 12, x2 = Bb.ms ? pb.x - 3 + COLW * Bb.at - 7 : pb.x, y2 = pb.top + 12;
      const endA = A.ms ? A.s + A.at : A.s + A.n, startB = Bb.ms ? Bb.s + Bb.at : Bb.s;
      const broken = endA > startB + 0.01;
      const mx = Math.max(x1 + 10, Math.min(x2 - 10, x1 + 14));
      const d = broken ? `M${x1},${y1} L${x1 + 12},${y1} L${x1 + 12},${(y1 + y2) / 2} L${x2 - 12},${(y1 + y2) / 2} L${x2 - 12},${y2} L${x2},${y2}` : roundedPath([[x1, y1], [mx, y1], [mx, y2], [x2, y2]], 8);
      let cls = broken ? "broken" : "";
      if (focus) { if (focus.pre.has(a) && (focus.pre.has(b) || b === focus.id)) cls += " pre"; if ((a === focus.id || focus.post.has(a)) && focus.post.has(b)) cls += " post"; }
      svgEl("path", { d, class: cls }, svg);
      if (!A.ms && broken) late.push(A.t);
    });
    const msg = $("#planMsg"); if (msg) msg.textContent = late.length ? `마감 뒤로 밀림 · ${late.join(", ")}` : "";
    $("#planG") && $("#planG").classList.toggle("late", late.length > 0);
  }
  function chain(id) {
    const pre = new Set(), post = new Set();
    const up = (x) => PLAN.deps.filter(([a, b]) => b === x).forEach(([a]) => { if (!pre.has(a)) { pre.add(a); up(a); } });
    const dn = (x) => PLAN.deps.filter(([a]) => a === x).forEach(([, b]) => { if (!post.has(b)) { post.add(b); dn(b); } });
    up(id); dn(id); return { id, pre, post };
  }
  function bindPlan() {
    const body = $("#planG .pg-body");
    body.addEventListener("pointerdown", (e) => {
      const gh = e.target.closest("[data-gh]"); if (gh) { e.stopPropagation(); if (gh.dataset.gh === "ok") { PLAN.bars.push({ id: "p7", lane: 0, s: 4, n: 1, t: "연습문제 풀기", pct: 0, row: 2 }); PLAN.deps.push(["p7", "m1"]); toast("제안 블록을 플랜에 넣었어요 · 확정"); } PLAN.ghost = null; savePlan(); render(); return; }
      const n = e.target.closest(".plan-bar"); if (!n) return;
      const b = PLAN.bars.find((x) => x.id === n.dataset.id); const s0 = b.s, x0 = e.clientX;
      const f = chain(b.id); $("#planG").classList.add("focus");
      $$(".plan-bar, .ms", body).forEach((x) => { x.classList.toggle("pre", f.pre.has(x.dataset.id)); x.classList.toggle("post", f.post.has(x.dataset.id)); x.classList.toggle("hot", x === n); });
      n.setPointerCapture(e.pointerId); n.classList.add("lifted");
      let lastS = b.s, raw = b.s;
      const mv = (ev) => {
        raw = clamp(s0 + (ev.clientX - x0) / COLW, 0, NDAYS - b.n);
        n.style.left = raw * COLW + 3 + "px";
        b.s = raw; planWires(f);
      };
      const up = () => {
        n.removeEventListener("pointermove", mv); n.removeEventListener("pointerup", up); n.classList.remove("lifted");
        b.s = Math.round(raw * 2) / 2; const to = b.s * COLW + 3, from = raw * COLW + 3;
        n.style.left = to + "px";
        if (!reduced()) n.animate([{ transform: `translateX(${from - to}px)` }, { transform: "none" }], { duration: 490, easing: E.snap });
        planWires(f); savePlan();
        setTimeout(() => { $("#planG").classList.remove("focus"); $$(".plan-bar, .ms", body).forEach((x) => x.classList.remove("pre", "post", "hot")); planWires(); }, 900);
      };
      n.addEventListener("pointermove", mv); n.addEventListener("pointerup", up);
    });
    body.addEventListener("keydown", (e) => {
      const n = e.target.closest(".plan-bar"); if (!n || !["ArrowLeft", "ArrowRight"].includes(e.key)) return;
      e.preventDefault(); const b = PLAN.bars.find((x) => x.id === n.dataset.id); b.s = clamp(b.s + (e.key === "ArrowRight" ? 1 : -1), 0, NDAYS - b.n); savePlan(); planLayout(); $(`.plan-bar[data-id="${b.id}"]`).focus();
    });
    $("[data-plan='reset']").addEventListener("click", () => { store.del("lmsb:plan-v2"); location.hash = "#calendar/plan"; location.reload(); });
  }
  const savePlan = () => store.set("lmsb:plan-v2", PLAN);

  // ---------- candidate drag → day (spring snap) ----------
  function bind() {
    $$("[data-cv]").forEach((b) => b.addEventListener("click", () => { if (b.disabled) return; viewMode = b.dataset.cv; render(); }));
    $$("[data-cf]").forEach((b) => b.addEventListener("click", () => {
      const on = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", on);
      $$(`.event[style*="--c-${COURSE[b.dataset.cf].color}"]`).forEach((ev) => { ev.style.display = on ? "" : "none"; });
    }));
    $$("[data-cand]").forEach((b) => b.addEventListener("click", () => placeCand(4)));
    const c = $("#cand"); if (c) c.addEventListener("pointerdown", candDrag);
    $$(".event, .dl-pin, .ad.changed").forEach((ev) => ev.addEventListener("click", (e) => openPop(ev, e)));
    if (viewMode === "plan") bindPlan();
  }
  function candDrag(e) {
    if (e.target.closest("button")) return;
    const c = e.currentTarget, r0 = c.getBoundingClientRect(), ox = e.clientX - r0.left, oy = e.clientY - r0.top;
    const g = c.cloneNode(true); g.classList.add("cand-ghost-drag"); g.style.cssText = `left:0;top:0;width:${r0.width}px;transform:translate(${r0.left}px,${r0.top}px)`; document.body.append(g);
    c.style.opacity = .35;
    let px = e.clientX, py = e.clientY, vx = 0, tilt = 0, lift = 1, raf = 0, over = null;
    const cells = $$(".ad-cell, .col.day");
    const frame = () => {
      tilt = lerp(tilt, clamp(vx * 0.05, -6, 6), 0.2); lift = lerp(lift, 1.04, 0.35); vx *= .85;
      g.style.transform = `translate(${px - ox}px, ${py - oy}px) rotate(${tilt}deg) scale(${lift})`;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const mv = (ev) => {
      vx = ev.clientX - px; px = ev.clientX; py = ev.clientY;
      const hit = document.elementsFromPoint(px, py).find((n) => n.matches && n.matches(".ad-cell, .col.day"));
      over = hit ? +(hit.dataset.drop ?? hit.dataset.day) : null;
      cells.forEach((n) => n.classList.toggle("drop-hot", over !== null && +(n.dataset.drop ?? n.dataset.day) === over));
    };
    const up = async () => {
      removeEventListener("pointermove", mv); removeEventListener("pointerup", up); cancelAnimationFrame(raf);
      cells.forEach((n) => n.classList.remove("drop-hot"));
      if (over === null) { await anim(g, [{ transform: g.style.transform }, { transform: `translate(${r0.left}px, ${r0.top}px)` }], { dur: 280, ease: E.io }).finished; g.remove(); c.style.opacity = ""; return; }
      const col = $(`.col.day[data-day="${over}"]`), cr = col.getBoundingClientRect();
      await anim(g, [{ transform: g.style.transform }, { transform: `translate(${cr.left + 4}px, ${cr.top + y(13, 30)}px) scale(${(cr.width - 8) / r0.width}, .5)`, opacity: .6 }], { dur: 490, ease: E.snap }).finished;
      g.remove(); placeCand(over);
    };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  }
  function placeCand(day) {
    cand.placed = day; store.set("lmsb:cand", cand);
    if (L.S) { L.S.needs = L.S.needs.filter((n) => n.kind !== "후보"); $("#needsCount").textContent = L.S.needs.length; }
    render();
    const ev = $(".cand-ev"); if (ev && !reduced()) anim(ev, [{ transform: "scale(.92)", opacity: .4 }, { transform: "none", opacity: 1 }], { dur: 490, ease: E.snap });
    const dd = DAYS[day]; toast(`<span>쪽지시험을 ${dd[2]}/${dd[1]}(${dd[0]})로 정했어요 · 내가 확정 · 모호했던 이유는 카드에 남겨 뒀어요</span><button class="btn quiet sm" onclick="LMSB.cal.unplace();this.closest('.toast')._kill()">되돌리기</button>`);
  }
  function openPop(ev, e) {
    const pop = $("#evPop"), k = ev.dataset.ev;
    let html = "";
    if (k === "off") html = `<div class="pp-h"><span class="kind off">휴강</span><b>데이터 분석 입문 · 12/3(목) 10:30</b></div><div class="r-body">12월 3일(목) 수업은 <mark>학회 참석으로 휴강합니다</mark>. 보강 일정은 추후 공지하겠습니다.<div class="judge"><span class="orig">원문</span><b>제목엔 '안내'뿐 — 본문에서 판정</b></div></div><div class="src"><span>원문 · LMS 공지 · 12/01 09:10 · rev 2</span><span class="ok">${ICON("check")}본문 확인</span></div>`;
    else if (k === "quiz") html = `<div class="pp-h"><span class="kind due">◆ 마감</span><b>퀴즈 3 · 12/4(금) 18:00 KST</b></div><p class="pp-p">LMS에서 온 마감이라 잠겨 있어요. 제출은 LMS에서 직접 해요.</p><div class="src"><span>원문 · LMS 과제 · 11/28 14:02 · rev 1</span></div>`;
    else if (k === "changed") html = `<div class="pp-h"><span class="kind">변경됨</span><b>전공 글쓰기 초안 → 12/8(화)</b></div><p class="pp-p">12/2 23:59에서 12/8로 바뀌었어요. 옛 일정은 지우지 않고 줄을 그어 남겨요.</p><div class="src"><span>원문 · LMS 공지 · 12/01 17:40 · rev 2</span></div>`;
    else if (k === "cand") html = `<div class="pp-h"><span class="kind video">${ICON("play")}영상에서만</span><b>쪽지시험 · 내가 확정</b></div><p class="pp-p">강의 9주차 ▶ 22:10 “다음 주 금요일쯤”. 공지가 나오면 다시 대조할게요.</p><div class="src"><span>원문 · 강의 9주차 · ▶ 22:10–22:48 · 전사</span></div>`;
    else if (k === "mine") html = `<div class="pp-h"><span class="mine-tag">내 일정</span><b>${ev.querySelector("b").textContent}</b></div><p class="pp-p">내가 만든 일정이에요. 에이전트는 확정된 일정을 바꾸지 않아요.</p>`;
    else { const c = COURSE[k]; html = `<div class="pp-h"><i class="sw" style="--c:${cvar(k)}"></i><b>${c.name}</b></div><p class="pp-p">${ev.querySelector("small").textContent}</p><div class="src"><span>원문 · 학교 시간표 · 2학기</span></div>`; }
    pop.innerHTML = html + `<div class="pp-f"><button class="btn quiet sm" data-pp="trace">근거 따라가기</button><button class="btn quiet sm" data-pp="board">${ICON("board")}보드에 올리기</button></div>`;
    try { pop.showPopover(); } catch (err) { pop.hidden = false; }
    const r = ev.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
    let left = r.right + 10; if (left + pw > innerWidth - 12) left = r.left - pw - 10; if (left < 12) left = 12;
    pop.style.left = left + "px"; pop.style.top = clamp(r.top, 12, innerHeight - ph - 12) + "px";
    anim(pop, [{ opacity: 0, transform: "translateY(4px) scale(.98)" }, { opacity: 1, transform: "none" }], { dur: 180, ease: E.out });
    $$("[data-pp]", pop).forEach((b) => b.addEventListener("click", () => { try { pop.hidePopover(); } catch (e) {} if (b.dataset.pp === "trace") L.go("today"); else { L.board && L.board.addFromInbox(window.LMSB_DATA.inbox[k === "off" ? 0 : k === "quiz" ? 2 : 1]); toast("보드 '기말 지도'에 올렸어요"); } }));
  }

  L.cal = {
    enter(sub) { if (sub === "plan") viewMode = "plan"; render(); },
    addCandidate() {},
    unplace() { cand.placed = null; store.set("lmsb:cand", cand); render(); },
    plan() { viewMode = "plan"; render(); },
  };
})();
