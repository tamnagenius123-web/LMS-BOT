/* LMS-BOT v3 · trial B — shell, router, 오늘, needs-you hand-off, Fleet, ⌘K, agent panel, theme.
   Library behaviours ported (ui-library/js/demo.js): theme persistence (:2-17), hold-to-confirm (:83-101),
   gantt drag (:103-122, here as a scrub line because run history is immutable). */
(() => {
  "use strict";
  const { $, $$, anim, enter, flip, roundedPath, svgEl, draw, setTicker, caretWipe, decode, thinkPill, toast, store, sleep, reduced, E, clamp } = window.M;
  const D = window.LMSB_DATA;
  const root = document.documentElement;
  const Q = new URLSearchParams(location.search);
  if (Q.get("reset") === "1") { try { Object.keys(localStorage).filter((k) => k.startsWith("lmsb:")).forEach((k) => localStorage.removeItem(k)); } catch (e) {} }

  const COURSE = Object.fromEntries(D.courses.map((c) => [c.id, c]));
  const cvar = (id) => `var(--c-${COURSE[id].color})`;
  const ICON = (n) => `<svg><use href="#i-${n}"/></svg>`;
  const S = {
    phase: "auth",                       // auth → verify → resumed
    states: Object.fromEntries(D.courses.map((c) => [c.id, c.state])),
    items: D.inbox.map((x) => ({ ...x })),
    done: store.get("lmsb:inbox-done", []),
    needs: D.needs.map((x) => ({ ...x })),
    cur: 0, sel: new Set(), filter: null,
  };
  window.LMSB = window.LMSB || {};
  const L = window.LMSB;
  L.S = S; L.COURSE = COURSE; L.cvar = cvar; L.ICON = ICON;

  // =========================================================================================
  // Router — five destinations; views switch through a View Transition (crisp, not scaled)
  // =========================================================================================
  const VIEWS = { today: "오늘", board: "보드", notes: "노트", calendar: "캘린더", courses: "과목" };
  let current = null, userRail = null;
  function parseRoute() {
    const h = location.hash.replace("#", "");
    const v = (h || Q.get("view") || "today").split("/");
    return { view: VIEWS[v[0]] ? v[0] : "today", sub: v[1] || Q.get("sub") || null };
  }
  function show(route, first) {
    const { view, sub } = route;
    const swap = () => {
      root.dataset.view = view;
      $$(".view").forEach((s) => (s.hidden = s.dataset.view !== view));
      $("#crumb").textContent = VIEWS[view];
      $$("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === view));
      const railWanted = userRail ?? (view === "board");
      $("#app").classList.toggle("rail-mode", railWanted && innerWidth > 760);
      moveNavInd();
      if (view !== "today") clearConn(true);
      const mod = { board: L.board, notes: L.notes, calendar: L.cal, courses: L.courses }[view];
      if (mod && mod.enter) mod.enter(sub);
      if (view === "today") requestAnimationFrame(() => { restLine(); });
      current = view;
    };
    if (first || current === view || !document.startViewTransition || reduced()) { swap(); if (!first && current !== view) enter($(".view:not([hidden])"), { y: 0, dur: 120 }); return; }
    $("#views").style.viewTransitionName = "views";
    const vt = document.startViewTransition(swap);
    vt.finished.finally(() => { $("#views").style.viewTransitionName = ""; });
    scrollTo({ top: 0 });
  }
  function moveNavInd() {
    const a = $(`.nav .nav-item[data-nav="${root.dataset.view}"]`), ind = $(".nav-ind");
    if (!a || !ind) return;
    ind.style.transform = `translateY(${a.offsetTop}px)`;
    ind.style.width = a.offsetWidth + "px";
  }
  addEventListener("hashchange", () => show(parseRoute()));
  L.go = (v, sub) => { const h = "#" + v + (sub ? "/" + sub : ""); if (location.hash === h) show(parseRoute()); else location.hash = h; };
  $$("[data-go]").forEach((b) => b.addEventListener("click", () => L.go(b.dataset.go)));

  // =========================================================================================
  // 오늘 — render
  // =========================================================================================
  const stateOf = (id) => S.states[id];
  function chipHTML(c) {
    const st = stateOf(c.id), info = D.STATE[st];
    const glyph = info.glyph === "spin" ? `<i class="spin"></i>` : info.glyph === "dot" ? "" : ICON(info.glyph);
    const cls = { ok: "done", auth: "auth", fail: "fail", run: "", verify: "", wait: "wait", budget: "wait" }[st];
    let stages = c.stages;
    if (st === "verify") stages = ["run", "", "", ""];
    if (st === "run") stages = ["ok", "run", "", ""];
    if (st === "ok" && c.id === "text") stages = ["ok", "ok", "ok", "ok"];
    const meta = st === "ok" ? (c.newN ? `<b>+${c.newN}</b> 새 항목` : "새 항목 0") : st === "auth" ? "로그인에서 멈춤" : st === "fail" ? "본문에서 멈춤" : st === "verify" ? "서버 확인 중" : "목록 읽는 중";
    return `<button class="cchip${st === "auth" ? " need" : ""}" role="listitem" data-course="${c.id}" aria-label="${c.name} ${info.word}">
      <span class="cc-name"><i class="sw" style="--c:${cvar(c.id)}"></i><span>${c.name}</span></span>
      <span class="status ${cls}">${glyph}${info.word}</span>
      <span class="cc-meta">${meta}</span>
      <span class="cc-pipe" aria-hidden="true">${stages.map((s) => `<i class="${s}"></i>`).join("")}</span>
    </button>`;
  }
  const ORDER = { auth: 0, verify: 0, fail: 1, run: 2, budget: 3, wait: 4, ok: 5 };
  function renderStrip() {
    const list = [...D.courses].sort((a, b) => ORDER[stateOf(a.id)] - ORDER[stateOf(b.id)]);
    $("#strip").innerHTML = list.map(chipHTML).join("");
    bindChips();
  }
  function rowHTML(it, i) {
    const c = COURSE[it.course];
    const kindCls = { 휴강: "off", 영상에서만: "video", 마감: "due" }[it.kind] || "";
    const kindIco = it.kind === "영상에서만" ? ICON("play") : "";
    const open = it.open ?? (i < 2);
    const tc = it.video ? `<button class="tc" data-act="seek" title="강의 9주차 22:10부터 보기">${ICON("play")}22:10</button>` : "";
    return `<article class="row" role="option" data-id="${it.id}" data-course="${it.course}" aria-selected="false" tabindex="-1">
      <span class="swipe-bg" aria-hidden="true"><span>보드에 저장 →</span><span>← 봤어요</span></span>
      <div class="r-l"><span class="r-course"><i class="sw" style="--c:${cvar(it.course)}"></i>${c.name}</span>${it.kind === "휴강" ? `<span class="tape" aria-label="휴강"><b>휴강</b><i class="mono">12.03 10:30</i></span>` : `<span class="kind ${kindCls}">${kindIco}${it.kind}</span>`}</div>
      <div class="r-m">
        <h3 class="r-title">${it.title}</h3>
        <p class="r-sum"><span class="derived" title="에이전트가 쓴 한 줄 · ${it.evid}">${ICON("agent")}파생</span><span>${it.sum}</span></p>
        ${open ? `<div class="r-body">${it.body}<div class="judge"><span class="orig">원문</span><b>${it.why}</b>${tc}</div></div>` : ""}
        <div class="src"><span>원문 · ${it.src}</span><span class="ok">${ICON("check")}본문 확인</span></div>
      </div>
      <div class="r-act">
        <button data-do="board" title="보드에 (B)">${ICON("board")}보드에<kbd>B</kbd></button>
        <button data-do="note" title="노트에 (N)">${ICON("notes")}노트에<kbd>N</kbd></button>
        ${it.kind === "영상에서만" || it.kind === "마감" ? `<button data-do="cal" title="캘린더 (C)">${ICON("cal")}<kbd>C</kbd></button>` : ""}
        <button data-do="seen" title="봤어요 (⌫)">${ICON("check")}<kbd>⌫</kbd></button>
      </div>
    </article>`;
  }
  function visibleItems() { return S.items.filter((x) => !S.done.includes(x.id) && (!S.filter || x.course === S.filter)); }
  function renderRows() {
    const items = visibleItems();
    $("#rows").innerHTML = items.map(rowHTML).join("");
    const left = S.items.filter((x) => !S.done.includes(x.id)).length;
    $("#inboxCount").textContent = S.filter ? `${COURSE[S.filter].name} · ${items.length}건 · 필터 해제는 칩을 다시 눌러요` : `${left}건 · 어제 21:40 이후`;
    $("#navTodayCount").textContent = left || "";
    $("#doneState").hidden = left > 0;
    $("#unknown").hidden = left === 0;
    $("#rows").hidden = left === 0;
    S.cur = clamp(S.cur, 0, Math.max(0, items.length - 1));
    markCur(false);
  }
  function renderDayline() {
    const host = $("#dayline"), H0 = 9, H1 = 17, PX = 288 / (H1 - H0), y = (h, m = 0) => (h - H0 + m / 60) * PX;
    let html = "";
    for (let h = H0; h <= H1; h++) html += `<span class="hr" style="top:${y(h)}px">${String(h).padStart(2, "0")}</span>${h > H0 && h < H1 ? `<span class="tick" style="top:${y(h)}px"></span>` : ""}`;
    const authCls = stateOf("text") === "ok" ? "auth cleared" : "auth";
    html += `<div class="dl-ev off" style="top:${y(10, 30)}px;height:${y(11, 45) - y(10, 30) - 3}px;--ev-c:${cvar("data")}"><span class="t">데이터 분석 입문</span><small>10:30–11:45 · 공지 본문 rev 2</small><span class="kind off">휴강</span></div>`;
    html += `<div class="dl-ev" style="top:${y(13, 30)}px;height:${y(14, 45) - y(13, 30) - 3}px;--ev-c:${cvar("poem")};--ev-bg:var(--lilac)">현대시 읽기<small>13:30–14:45 · 쪽지시험 예고 ▶</small></div>`;
    html += `<div class="dl-ev ${authCls}" style="top:${y(15)}px;height:${y(16, 15) - y(15) - 3}px;--ev-c:${cvar("text")};--ev-bg:var(--rose)">텍스트 분석<small>${stateOf("text") === "ok" ? "15:00–16:15 · 형남 507 (변경)" : "15:00–16:15 · 오늘 소식 확인 전"}</small></div>`;
    html += `<div class="dl-now" style="top:${y(9, 41)}px"><b>09:41</b></div>`;
    host.innerHTML = html;
  }
  function renderDots() {
    $("#ciDots").innerHTML = D.courses.map((c) => `<b class="${{ ok: "", auth: "need", fail: "fail", verify: "need", run: "" }[stateOf(c.id)] || ""}" title="${c.name}"></b>`).join("");
  }
  function renderToday() { renderStrip(); renderRows(); renderDayline(); renderDots(); }

  // =========================================================================================
  // Status strip → work row connector (critique 4; MOTION V1)
  // =========================================================================================
  const view = $("#v-today"), conn = $("#connLayer"), pill = $("#connPill");
  let connFor = null;
  function relRect(el) { const a = el.getBoundingClientRect(), b = view.getBoundingClientRect(); return { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height, r: a.right - b.left, b: a.bottom - b.top, top: a.top, bottom: a.bottom }; }
  function targetsFor(id) {
    if (id === "text" && ["auth", "verify"].includes(stateOf(id)) && !$("#needs").hidden) return { kind: "needs", els: [$("#needs")] };
    const rows = $$(`#rows .row[data-course="${id}"]`);
    if (rows.length) return { kind: "rows", els: rows };
    const unk = $(`.unk-row[data-course="${id}"]`);
    return unk ? { kind: "unk", els: [unk] } : { kind: "none", els: [] };
  }
  function clearConn(instant) {
    connFor = null; pill.hidden = true;
    $("#strip").classList.remove("dim"); $("#rows").classList.remove("dim");
    $$(".cchip.hl, .row.hl, .unk-row.hl").forEach((e) => e.classList.remove("hl"));
    $$("path.hover, circle.hover", conn).forEach((p) => { if (instant || reduced()) p.remove(); else anim(p, [{ opacity: 1 }, { opacity: 0 }], { dur: 80, ease: "linear" }).finished.then(() => p.remove()); });
  }
  function drawConn(id) {
    if (connFor === id) return;
    clearConn(true); connFor = id;
    const chip = $(`.cchip[data-course="${id}"]`); if (!chip) return;
    const t = targetsFor(id); if (!t.els.length) return;
    chip.classList.add("hl"); $("#strip").classList.add("dim");
    if (t.kind !== "needs") { $("#rows").classList.add("dim"); t.els.forEach((e) => e.classList.add("hl")); }
    const c = relRect(chip), cx = c.x + c.w / 2, vh = innerHeight;
    if (t.kind === "needs") {
      const n = relRect(t.els[0]);
      const p = svgEl("path", { d: roundedPath([[cx, c.y - 2], [cx, n.b + 4]], 8), class: "hover" }, conn);
      svgEl("circle", { cx, cy: n.b + 4, r: 3, class: "hover" }, conn);
      draw(p, { dur: 240 });
      return;
    }
    const rowsBox = relRect($("#rows")), railX = rowsBox.x - 18, y1 = c.b + 16;
    let hidden = 0, shown = 0;
    t.els.forEach((el, i) => {
      const r = relRect(el);
      const ty = r.y + 30;
      if (r.top + 30 > vh - 48) { hidden++; return; }
      shown++;
      const p = svgEl("path", { d: roundedPath([[cx, c.b + 2], [cx, y1], [railX, y1], [railX, ty], [r.x + 4, ty]], 10), class: "hover" }, conn);
      svgEl("circle", { cx: r.x + 4, cy: ty, r: 3, class: "hover" }, conn);
      draw(p, { dur: 240, delay: i * 30 });
    });
    if (hidden) {
      const yv = vh - 56;
      const yRel = yv - view.getBoundingClientRect().top;
      const p = svgEl("path", { d: roundedPath([[cx, c.b + 2], [cx, y1], [railX, y1], [railX, yRel]], 10), class: "hover" }, conn);
      draw(p, { dur: 240 });
      const vb = view.getBoundingClientRect();
      pill.textContent = `↓ ${hidden}건 ${shown ? "더" : ""}`.trim(); pill.hidden = false;
      pill.style.left = (vb.left + railX + 26) + "px"; pill.style.top = yv + "px";
      pill.onclick = () => { const el = t.els.find((e) => e.getBoundingClientRect().top + 30 > vh - 48); el && el.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" }); clearConn(); };
      enter(pill, { y: 6, dur: 180 });
    }
  }
  // M6 resting connector: course chip → ticket, rests at 35%
  function restLine(drawIt) {
    $$("path.rest, circle.rest", conn).forEach((p) => p.remove());
    const needs = $("#needs"); const chip = $('.cchip[data-course="text"]');
    if (!needs || needs.hidden || !chip || root.dataset.view !== "today" || !["auth", "verify"].includes(stateOf("text")) || innerWidth <= 760) return;
    const c = relRect(chip), n = relRect(needs), cx = c.x + c.w / 2;
    const p = svgEl("path", { d: roundedPath([[cx, c.y - 2], [cx, n.b + 3]], 8), class: "rest" }, conn);
    p.style.opacity = .35; svgEl("circle", { cx, cy: n.b + 3, r: 2.5, class: "rest" }, conn).style.opacity = .35;
    if (drawIt) draw(p, { dur: 320 });
  }
  function bindChips() {
    $$(".cchip").forEach((ch) => {
      const id = ch.dataset.course;
      ch.addEventListener("pointerenter", (e) => { if (e.pointerType !== "touch") drawConn(id); });
      ch.addEventListener("pointerleave", () => clearConn());
      ch.addEventListener("focus", () => drawConn(id));
      ch.addEventListener("blur", () => clearConn());
      ch.addEventListener("click", () => {
        if (id === "text" && stateOf("text") === "auth") { openTakeover(ch); return; }
        S.filter = S.filter === id ? null : id; clearConn(true);
        flip($$("#rows .row"), () => renderRows());
        $$(".cchip").forEach((x) => x.classList.toggle("pressed", x.dataset.course === S.filter));
      });
    });
  }
  addEventListener("resize", () => { restLine(); moveNavInd(); }, { passive: true });

  // =========================================================================================
  // Inbox: J/K, X, B/N/C/E/⌫, fly to destination, swipe on phones
  // =========================================================================================
  function markCur(scroll = true) {
    const rows = $$("#rows .row");
    rows.forEach((r, i) => { r.classList.toggle("cur", i === S.cur && document.activeElement === $("#rows")); r.classList.toggle("sel", S.sel.has(r.dataset.id)); r.setAttribute("aria-selected", i === S.cur); });
    if (scroll && rows[S.cur]) rows[S.cur].scrollIntoView({ block: "nearest" });
  }
  $("#rows").addEventListener("focus", () => markCur(false));
  $("#rows").addEventListener("blur", () => markCur(false));
  const DEST = { board: { nav: "board", word: "보드 '기말 지도'에 올렸어요" }, note: { nav: "notes", word: "노트 '퀴즈 3 대비'에 붙였어요" }, cal: { nav: "calendar", word: "캘린더 후보 트레이에 넣었어요" }, seen: { nav: null, word: "봤어요로 넘겼어요" } };
  function act(ids, what) {
    const rows = ids.map((id) => $(`#rows .row[data-id="${id}"]`)).filter(Boolean);
    if (!rows.length) return;
    const dest = DEST[what];
    const target = dest.nav ? $(`.nav .nav-item[data-nav="${dest.nav}"]`) || $(`.tabbar a[data-nav="${dest.nav}"]`) : null;
    const tgtVisible = target && target.offsetParent !== null ? target : $(`.tabbar a[data-nav="${dest.nav}"]`);
    rows.forEach((row, i) => {
      const it = S.items.find((x) => x.id === row.dataset.id);
      if (what === "board" && L.board) L.board.addFromInbox(it);
      if (what === "note" && L.notes) L.notes.addClip(it);
      if (what === "cal" && L.cal) L.cal.addCandidate && L.cal.addCandidate(it);
      flyOut(row, tgtVisible, what, i);
    });
    const others = $$("#rows .row").filter((r) => !ids.includes(r.dataset.id));
    setTimeout(() => {
      S.done.push(...ids); S.sel.clear(); store.set("lmsb:inbox-done", S.done);
      flip([...others, ...$$(".unk-row")], () => { rows.forEach((r) => r.remove()); renderRows(); }, { stagger: 20 });
      const t = toast(`${ICON("check")}<span>${ids.length > 1 ? ids.length + "건을 " : ""}${dest.word}</span><button class="btn quiet sm" data-undo>되돌리기 <kbd>⌘Z</kbd></button>`);
      t && t.querySelector("[data-undo]").addEventListener("click", () => { undoAct(ids); t._kill(); });
      lastUndo = () => undoAct(ids);
      if (!visibleItems().length && !S.filter) celebrateDone();
    }, reduced() ? 0 : 200);
  }
  let lastUndo = null;
  function undoAct(ids) { S.done = S.done.filter((x) => !ids.includes(x)); store.set("lmsb:inbox-done", S.done); flip($$("#rows .row"), renderRows); lastUndo = null; }
  function flyOut(row, target, what, i) {
    const r = row.getBoundingClientRect();
    if (reduced() || !target) { anim(row, [{ opacity: 1 }, { opacity: 0 }], { dur: 120 }); return; }
    if (what === "seen") { anim(row, [{ transform: "none", opacity: 1 }, { transform: "translateX(-24px)", opacity: 0 }], { dur: 200, ease: E.in }); return; }
    const t = target.getBoundingClientRect();
    const g = document.createElement("div"); g.className = "flying";
    g.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
    g.innerHTML = `<div style="padding:16px 18px;font:600 15px/1.3 var(--f-ui)">${row.querySelector(".r-title").textContent}</div>`;
    document.body.append(g);
    anim(row, [{ opacity: 1 }, { opacity: 0 }], { dur: 120, ease: "linear" });
    const dx = t.left + t.width / 2 - (r.left + r.width / 2), dy = t.top + t.height / 2 - (r.top + r.height / 2);
    const sx = Math.max(0.08, 40 / r.width);
    g.animate([{ transform: "none", opacity: 1, borderRadius: "10px" },
      { transform: `translate(${dx * 0.55}px, ${dy * 0.45 - 30}px) scale(${0.5}, 0.6)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${dx}px, ${dy}px) scale(${sx}, 0.2)`, opacity: 0.2, borderRadius: "20px" }],
      { duration: 520, easing: E.io, delay: i * 50, fill: "forwards" }).finished.then(() => {
        g.remove();
        const cnt = target.querySelector(".count");
        if (cnt) { cnt.textContent = "+" + ((parseInt(cnt.textContent.replace("+", "")) || 0) + 1); anim(cnt, [{ transform: "scale(.6)", opacity: 0 }, { transform: "none", opacity: 1 }], { dur: 490, ease: E.snap }); }
        anim(target, [{ background: "rgba(212,255,63,.0)" }, { background: "rgba(255,255,255,.06)" }, { background: "rgba(255,255,255,0)" }], { dur: 600, ease: "linear", fill: "none" });
      });
  }
  function celebrateDone() {
    const h = $(".done-h"); if (!h) return;
    caretWipe(h, { dur: 600, delay: 120 });
  }
  $("#rows").addEventListener("click", (e) => {
    const row = e.target.closest(".row"); if (!row) return;
    const b = e.target.closest("[data-do]");
    if (b) { act([row.dataset.id], b.dataset.do); return; }
    if (e.target.closest("[data-act='seek']")) { L.go("courses", "poem"); return; }
    const rows = $$("#rows .row"); S.cur = rows.indexOf(row);
    if (e.shiftKey || e.metaKey || e.ctrlKey) { S.sel.has(row.dataset.id) ? S.sel.delete(row.dataset.id) : S.sel.add(row.dataset.id); }
    markCur(false);
  });
  function toggleOrig(id) {
    const it = S.items.find((x) => x.id === id); if (!it) return;
    const idx = S.items.indexOf(it);
    it.open = !(it.open ?? (idx < 2));
    const rows = $$("#rows .row");
    flip(rows, () => { renderRows(); $("#rows").focus(); }, {});
  }
  // phone swipe: right = save to board, left = 봤어요
  $("#rows").addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch" && innerWidth > 760) return;
    const row = e.target.closest(".row"); if (!row || e.target.closest("button")) return;
    const x0 = e.clientX, y0 = e.clientY; let dx = 0, locked = null;
    const mv = (ev) => {
      const ddx = ev.clientX - x0, ddy = ev.clientY - y0;
      if (locked === null && Math.hypot(ddx, ddy) > 8) locked = Math.abs(ddx) > Math.abs(ddy) ? "x" : "y";
      if (locked !== "x") return;
      dx = ddx; row.style.transform = `translateX(${dx}px)`; row.style.background = "var(--card-2)";
    };
    const up = () => {
      removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
      if (locked === "x" && Math.abs(dx) > 90) { row.style.transform = ""; act([row.dataset.id], dx > 0 ? "board" : "seen"); }
      else { anim(row, [{ transform: `translateX(${dx}px)` }, { transform: "none" }], { dur: 490, ease: E.snap, fill: "none" }); row.style.transform = ""; row.style.background = ""; }
    };
    addEventListener("pointermove", mv); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  });

  // =========================================================================================
  // Needs-you: timer, collapse, queue, takeover sheet (M6)
  // =========================================================================================
  function needsTop() { return S.needs.sort((a, b) => a.rank - b.rank)[0]; }
  function renderNeeds() {
    const n = needsTop(), card = $("#needs");
    $("#needsCount").textContent = S.needs.length;
    $("#needsTop").textContent = n ? n.act : "없어요";
    $(".needs-pill").classList.toggle("clear", !S.needs.length);
    if (!n) { card.hidden = true; return; }
    card.hidden = false;
    card.dataset.kind = n.kind === "로그인" ? (S.phase === "verify" ? "verify" : "login") : n.kind;
    $("#needsChip").textContent = S.phase === "verify" && n.kind === "로그인" ? "확인 중" : "지금 필요해요";
    $("#needsCourse").textContent = COURSE[n.course].name;
    $("#needsCourse").previousElementSibling.style.setProperty("--c", cvar(n.course));
    $("#needsTitle").textContent = n.head || n.title;
    $("#needsWhy").textContent = n.why;
    $("#needsTrail").textContent = n.trail;
    $("#needsBtn").innerHTML = `${n.act} ${ICON("arrow")}`;
    $("#needsBtn").dataset.act = n.kind === "로그인" ? "takeover" : n.kind === "초안" ? "review-draft" : "pick-date";
    $("#needsMore").textContent = S.needs.length > 1 ? `+${S.needs.length - 1} 확인할 것` : "대기열 보기";
    $("#needsWait").hidden = n.kind !== "로그인";
    card.querySelector(".needs-top").dataset.short = n.head || n.title;
  }
  // wait timer — h:mm since 07:30, rolls one digit when the minute changes (B · rolling thin numerals)
  let waitMin = 131;
  const fmtWait = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
  function rollWait(step = 1) { waitMin += step; const t = $("#waitTicker"); t.classList.add("roll"); setTicker(t, fmtWait(waitMin), true); const nm = 9 * 60 + 41 + (waitMin - 131); $("#nowStamp").textContent = `${String(Math.floor(nm / 60)).padStart(2, "0")}:${String(nm % 60).padStart(2, "0")}`; }
  setInterval(() => rollWait(1), 60000);

  function toggleNeeds(force) {
    const card = $("#needs"), btn = card.querySelector(".needs-collapse");
    const collapse = force ?? !card.classList.contains("collapsed");
    const apply = () => { card.classList.toggle("collapsed", collapse); btn.setAttribute("aria-expanded", String(!collapse)); btn.setAttribute("aria-label", collapse ? "펼치기" : "접기"); };
    const below = [$("#stripWrap"), $(".today-body")];
    if (document.startViewTransition && !reduced()) { card.style.viewTransitionName = "handoff"; const vt = document.startViewTransition(apply); vt.finished.then(() => { card.style.viewTransitionName = ""; restLine(); }); }
    else { flip(below, apply); restLine(); }
  }

  // takeover sheet
  let expT = null, expS = 292;
  function openTakeover(from) {
    const sh = $("#takeover"); sh.hidden = false;
    $("#toState").hidden = true; $(".tb-form").hidden = false; $("#toDone").disabled = false; $("#toDone").textContent = "로그인 끝났어요";
    const box = $(".sheet-box", sh);
    if (reduced()) anim(box, [{ opacity: 0 }, { opacity: 1 }], { dur: 120 });
    else if (innerWidth <= 760) anim(box, [{ transform: "translateY(100%)" }, { transform: "none" }], { dur: 530, ease: E.settle });
    else anim(box, [{ opacity: 0, transform: "translateY(16px) scale(.985)" }, { opacity: 1, transform: "none" }], { dur: 350, ease: E.sheet });
    anim($(".sheet-scrim", sh), [{ opacity: 0 }, { opacity: 1 }], { dur: 200, ease: "linear" });
    clearInterval(expT); expS = 292; setTicker($("#expTicker"), "4:52", false);
    expT = setInterval(() => { expS = Math.max(0, expS - 1); const t = $("#expTicker"); t.classList.add("roll"); setTicker(t, `${Math.floor(expS / 60)}:${String(expS % 60).padStart(2, "0")}`, true); if (!expS) { clearInterval(expT); closeTakeover(); toast("시간이 지나 서버 브라우저를 닫았어요 · 실행은 멈춘 채로 남아 있어요"); } }, 1000);
    setTimeout(() => $("#toDone").focus(), 60);
  }
  function closeTakeover() {
    clearInterval(expT);
    const sh = $("#takeover"), box = $(".sheet-box", sh);
    const a = reduced() ? anim(box, [{ opacity: 1 }, { opacity: 0 }], { dur: 120 }) : anim(box, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: innerWidth <= 760 ? "translateY(60%)" : "translateY(10px) scale(.99)" }], { dur: 245, ease: E.in });
    anim($(".sheet-scrim", sh), [{ opacity: 1 }, { opacity: 0 }], { dur: 200, ease: "linear" });
    a.finished.then(() => { sh.hidden = true; });
  }
  async function takeoverDone() {
    const st = $("#toState"), btn = $("#toDone");
    btn.disabled = true; btn.textContent = "확인 중…";
    $(".tb-form").hidden = true; st.hidden = false;
    st.innerHTML = `<div class="probe"><span class="status"><i class="spin"></i>확인 중</span><p>화면의 '완료'만으로는 로그인 증거가 아니라서, 서버가 따로 확인해요.</p><ul><li data-p="lms"><i class="spin"></i>LMS 세션</li><li data-p="canvas"><i class="spin"></i>Canvas 세션</li></ul></div>`;
    enter(st.firstChild, { y: 6, dur: 220 });
    S.phase = "verify"; setCourse("text", "verify"); renderNeeds();
    await sleep(reduced() ? 300 : 900);
    const l = $('[data-p="lms"]', st); l.innerHTML = `${ICON("check")}LMS 세션 유효`; l.classList.add("ok");
    await sleep(reduced() ? 300 : 700);
    const c = $('[data-p="canvas"]', st); c.innerHTML = `${ICON("check")}Canvas 세션 유효`; c.classList.add("ok");
    $(".probe .status", st).outerHTML = `<span class="status done">${ICON("check")}재개됨</span>`;
    await sleep(reduced() ? 200 : 520);
    closeTakeover();
    resumeRun();
  }
  async function resumeRun(instant) {
    S.phase = "resumed";
    if (!instant) { setCourse("text", "run"); await sleep(reduced() ? 100 : 900); }
    S.states.text = "ok"; COURSE.text.newN = 2;
    S.needs = S.needs.filter((n) => n.kind !== "로그인");
    const newOnes = D.resumed.filter((x) => !S.items.some((y) => y.id === x.id));
    S.items = [...newOnes, ...S.items];
    $("#sessLine").textContent = "세션 모두 유효"; $("#sessDot").classList.add("ok");
    $("#verdict").textContent = "부분 성공";
    $("#missLine").innerHTML = "금융시장론은 본문을 못 읽어 <b>모름</b>으로 남겼어요.";
    $('.unk-row[data-course="text"]') && $('.unk-row[data-course="text"]').remove();
    $("#stripVerdict").textContent = "07:30 수집 · 09:44 재개 · 부분 성공 5/6";
    if (instant) { renderToday(); renderNeeds(); setTicker($("#okTicker"), "5", false); setTicker($("#newTicker"), "7", false); restLine(); return; }
    const oldRows = $$("#rows .row, .unk-row");
    renderNeeds();
    flip([...oldRows], () => { renderStrip(); renderRows(); renderDayline(); renderDots(); }, { stagger: 18 });
    $$("#rows .row").slice(0, newOnes.length).forEach((r, i) => {
      if (reduced()) return anim(r, [{ opacity: 0 }, { opacity: 1 }], { dur: 120 });
      anim(r, [{ opacity: 0, transform: `translateY(-30px) rotate(${i % 2 ? 1.5 : -1.5}deg)` }, { opacity: 1, transform: "none" }], { dur: 530, ease: E.settle, delay: 120 + i * 60 });
    });
    const chip = $('.cchip[data-course="text"]'); chip && anim(chip, [{ transform: "scale(.96)" }, { transform: "none" }], { dur: 490, ease: E.snap });
    setTicker($("#okTicker"), "5", true); setTicker($("#newTicker"), "7", true);
    restLine();
    toast(`<span>텍스트 분석 재개됨 · 새 항목 2건</span><button class="btn quiet sm" onclick="this.closest('.toast')._kill()">확인</button>`, { agent: true });
    const n = $("#needs"); if (!reduced()) anim(n, [{ opacity: .4, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], { dur: 350, ease: E.sheet });
  }
  function setCourse(id, st) {
    S.states[id] = st;
    const old = $(`.cchip[data-course="${id}"]`); if (!old) return renderStrip();
    const tmp = document.createElement("div"); tmp.innerHTML = chipHTML(COURSE[id]);
    const nu = tmp.firstElementChild;
    const oldS = $(".status", old), newS = $(".status", nu);
    if (reduced()) { old.replaceWith(nu); bindChips(); return; }
    anim(oldS, [{ opacity: 1 }, { opacity: 0, transform: "translateY(-4px)" }], { dur: 90, ease: E.in }).finished.then(() => {
      old.replaceWith(nu); bindChips(); anim($(".status", nu), [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { dur: 180, ease: E.out });
    });
  }
  L.resumeRun = resumeRun;

  // =========================================================================================
  // Fleet tree (F) — strip chips morph into Agent Fleet cards (FLIP), plus the run Gantt (scrub)
  // =========================================================================================
  const ST_PILL = { running: ["", "<i class='spin'></i>실행 중"], done: ["done", ICON("check") + "완료"], waiting: ["auth", ICON("lock") + "필요해요"], failed: ["fail", ICON("x") + "실패"], queued: ["wait", "대기"] };
  function fleetCard(a, o = {}) {
    let st = a.status;
    if (a.course === "text" && stateOf("text") === "ok") st = "done";
    const [cls, word] = ST_PILL[st];
    const need = st === "waiting";
    return `<article class="agent-card${o.lit ? " lit" : ""}${need ? " need" : ""}" data-fid="${a.id}" ${a.course ? `data-course="${a.course}"` : ""}>
      <h4><span style="display:flex;align-items:center;gap:7px">${a.course ? `<i class="sw" style="--c:${cvar(a.course)}"></i>` : `<svg style="width:14px;height:14px;color:var(--lime)"><use href="#i-agent"/></svg>`}${a.name}</span><span class="status ${cls}">${word}</span></h4>
      ${a.model ? `<p class="model">${a.model}</p>` : ""}
      <p class="task">${a.task}</p>
      <div class="foot"><span><b>${a.cost || "US$0.42"}</b> · ${a.time || "1m 48s"}</span><span>${a.progress ? a.progress : a.children ? a.children.length + " 하위" : ""}</span></div>
      ${need && a.id === "w-text" ? `<button class="btn plate sm answer" data-act="takeover">이어받기 ${ICON("arrow")}</button>` : ""}
      ${need && a.id === "s-draft" ? `<button class="btn quiet sm answer" data-act="review-draft">검토하기 ${ICON("arrow")}</button>` : ""}
    </article>`;
  }
  function renderFleet() {
    const f = D.fleet, econ = f.children.find((c) => c.id === "w-econ");
    const order = [...f.children].sort((a, b) => ORDER[stateOf(a.course)] - ORDER[stateOf(b.course)]);
    const running = 1, needsN = order.filter((a) => a.status === "waiting" && !(a.course === "text" && stateOf("text") === "ok")).length + 1;
    $("#fleetRoom").innerHTML = `
      <div class="fleet-bar"><span style="display:flex;align-items:center;gap:10px"><span class="sec">에이전트 방</span><span>07:30 수집의 워커들</span></span><span class="mono">워커 6 · 하위 2 · 실행 중 ${running} · 필요해요 ${needsN} · <b>US$0.42</b></span></div>
      <div class="fleet-tree" id="fleetTree">
        <svg class="fl-wires" id="flWires"></svg>
        <div class="fleet-col">${fleetCard(f)}<p class="mono dim" style="margin:4px 2px 0">부분 성공을 숨기지 않아요 · 못 읽은 과목은 0이 아니라 모름</p></div>
        <div class="fleet-col" id="flWorkers">${order.map((a) => fleetCard(a)).join("")}</div>
        <div class="fleet-col" id="flSubs">${econ.children.map((s, i) => fleetCard(s, { lit: i === 0 })).join("")}</div>
      </div>
      <div class="fleet-gantt" id="fleetGantt"></div>`;
    renderRunGantt($("#fleetGantt"));
  }
  function fleetWires(animate) {
    const tree = $("#fleetTree"), svg = $("#flWires"); if (!tree) return;
    svg.innerHTML = "";
    const R = (el) => { let x = 0, y = 0, n = el; while (n && n !== tree) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; } return { x, y, w: el.offsetWidth, h: el.offsetHeight }; };
    const par = R($('[data-fid="run"]')), px = par.x + par.w, py = par.y + 28, trunk = px + 14;
    let i = 0;
    $$("#flWorkers .agent-card").forEach((w) => {
      const r = R(w), ty = r.y + 22;
      const p = svgEl("path", { d: roundedPath([[px, py], [trunk, py], [trunk, ty], [r.x, ty]], 9) }, svg);
      svgEl("circle", { cx: r.x, cy: ty, r: 3 }, svg);
      if (animate) draw(p, { dur: 420, delay: 200 + i++ * 40 });
    });
    const ec = R($('#flWorkers [data-fid="w-econ"]')), ex = ec.x + ec.w, ey = ec.y + 22, t2 = ex + 14;
    $$("#flSubs .agent-card").forEach((s) => {
      const r = R(s), ty = r.y + 22;
      const p = svgEl("path", { d: roundedPath([[ex, ey], [t2, ey], [t2, ty], [r.x, ty]], 9) }, svg);
      svgEl("circle", { cx: r.x, cy: ty, r: 3 }, svg);
      if (animate) draw(p, { dur: 420, delay: 480 + i++ * 40 });
    });
    svgEl("circle", { cx: px, cy: py, r: 3 }, svg);
  }
  let fleetOpen = false;
  function toggleFleet(force) {
    const open = force ?? !fleetOpen; if (open === fleetOpen) return; fleetOpen = open;
    const room = $("#fleetRoom"), strip = $("#strip"), btn = $("#fleetBtn");
    btn.setAttribute("aria-expanded", String(open)); btn.innerHTML = `${ICON("expand")}${open ? "접기" : "펼치기"} <kbd>F</kbd>`;
    clearConn(true);
    if (open) {
      const from = new Map($$(".cchip").map((c) => [c.dataset.course, c.getBoundingClientRect()]));
      renderFleet(); room.hidden = false; strip.hidden = true;
      $$("#fleetTree .agent-card").forEach((card, i) => {
        const f = from.get(card.dataset.course), l = card.getBoundingClientRect();
        if (reduced()) return anim(card, [{ opacity: 0 }, { opacity: 1 }], { dur: 120 });
        if (f) anim(card, [{ transformOrigin: "0 0", transform: `translate(${f.left - l.left}px, ${f.top - l.top}px) scale(${f.width / l.width}, ${f.height / l.height})`, opacity: .6 }, { transformOrigin: "0 0", transform: "none", opacity: 1 }], { dur: 350, ease: E.io, delay: i * 20 });
        else enter(card, { y: 10, delay: 120 + i * 40 });
      });
      enter(room, { y: 0, dur: 200 });
      requestAnimationFrame(() => fleetWires(true));
    } else {
      const from = new Map($$("#fleetTree .agent-card[data-course]").map((c) => [c.dataset.course, c.getBoundingClientRect()]));
      room.hidden = true; strip.hidden = false;
      $$(".cchip").forEach((ch, i) => {
        const f = from.get(ch.dataset.course), l = ch.getBoundingClientRect();
        if (!f || reduced()) return;
        anim(ch, [{ transformOrigin: "0 0", transform: `translate(${f.left - l.left}px, ${f.top - l.top}px) scale(${f.width / l.width}, ${f.height / l.height})` }, { transformOrigin: "0 0", transform: "none" }], { dur: 280, ease: E.io, delay: i * 15 });
      });
      restLine();
    }
  }
  L.toggleFleet = toggleFleet;

  // Run history Gantt (Arc style): stages, dependency wires, now line you can scrub (bars immutable)
  function renderRunGantt(host) {
    const T = 120, lanes = [...D.courses].sort((a, b) => ORDER[stateOf(a.id)] - ORDER[stateOf(b.id)]);
    host.innerHTML = `<div class="gantt runGantt">
      <div class="gantt-head" style="display:flex;justify-content:space-between;align-items:center"><span style="display:flex;gap:10px;align-items:center"><span class="sec">수집 기록</span><span class="mono dim">07:30:00 – 07:32:00 · run 7f3a</span></span><span class="dim" style="font-size:12px">기록은 바꿀 수 없어요 · 시간선을 끌면 그 시각의 상태를 다시 봐요</span></div>
      <div class="gantt-grid">
        <div class="gantt-lanes"><div class="g-ticks" style="padding-left:12px">과목</div>${lanes.map((c) => `<div class="lane"><i class="sw" style="--c:${cvar(c.id)}"></i>${c.name}</div>`).join("")}</div>
        <div class="gantt-chart rgChart"><div class="g-ticks rgTicks"></div>${lanes.map(() => `<div class="lane-bg"></div>`).join("")}<svg class="g-wires rgWires"></svg><div class="today rgNow" style="left:0"><b>07:31:48</b></div></div>
      </div></div>`;
    const chart = host.querySelector(".rgChart");
    const place = () => {
      const W = chart.clientWidth - 20, xs = (s) => 10 + (s / T) * W;
      host.querySelector(".rgTicks").innerHTML = [0, 20, 40, 60, 80, 100, 120].map((s) => `<span style="left:${xs(s)}px">${s === 0 ? "07:30" : "+" + s + "s"}</span>`).join("");
      $$(".bar", chart).forEach((b) => b.remove());
      lanes.forEach((c, li) => {
        (D.pipeline[c.id] || []).forEach(([a, b, st], si) => {
          const bar = document.createElement("div");
          const realSt = c.id === "text" && stateOf("text") === "ok" ? "ok" : st;
          bar.className = `bar ${realSt}`; bar.dataset.lane = li; bar.dataset.si = si;
          bar.style.cssText = `left:${xs(a)}px;width:${Math.max(18, xs(b) - xs(a) - 3)}px;top:${26 + li * 35 + 6}px`;
          bar.textContent = D.STAGES[si] + (realSt === "fail" ? " ✕" : realSt === "need" ? " · 멈춤" : "");
          bar.title = `${c.name} · ${D.STAGES[si]} · ${a}s–${b}s`;
          chart.append(bar);
        });
      });
      wires();
      setNow(108);
    };
    const wires = () => {
      const svg = host.querySelector(".rgWires"); svg.innerHTML = "";
      $$(".bar", chart).forEach((b) => {
        const nx = $(`.bar[data-lane="${b.dataset.lane}"][data-si="${+b.dataset.si + 1}"]`, chart); if (!nx) return;
        const x1 = b.offsetLeft + b.offsetWidth, y1 = b.offsetTop + 11, x2 = nx.offsetLeft, mid = x1 + Math.max(2, (x2 - x1) / 2);
        svgEl("path", { d: `M${x1},${y1} L${x2},${y1}`, "data-a": b.dataset.lane + "-" + b.dataset.si, "data-b": nx.dataset.lane + "-" + nx.dataset.si }, svg);
      });
    };
    const setNow = (s) => {
      const W = chart.clientWidth - 20, x = 10 + (s / T) * W, now = host.querySelector(".rgNow");
      now.style.left = x + "px";
      const sec = Math.round(s), lbl = `07:${String(30 + Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
      $("b", now).textContent = lbl;
      // replay worker state at t
      lanes.forEach((c) => {
        const segs = D.pipeline[c.id] || [], end = segs.length ? segs[segs.length - 1][1] : 0, last = segs[segs.length - 1];
        let st = s >= end ? (last && last[2] === "fail" ? "failed" : last && last[2] === "need" && stateOf("text") !== "ok" ? "waiting" : "done") : "running";
        const card = $(`#fleetTree .agent-card[data-course="${c.id}"] .status`);
        if (card) { const [cls, word] = ST_PILL[st]; card.className = `status ${cls}`; card.innerHTML = word; }
      });
    };
    requestAnimationFrame(place);
    // scrub (library demo.js gantt drag :103-122, re-purposed: the line moves, bars never do)
    const now = host.querySelector(".rgNow");
    now.addEventListener("pointerdown", (e) => {
      now.setPointerCapture(e.pointerId);
      const mv = (ev) => { const r = chart.getBoundingClientRect(); const s = clamp((ev.clientX - r.left - 10) / (r.width - 20) * T, 0, T); setNow(s); };
      const up = () => { now.removeEventListener("pointermove", mv); now.removeEventListener("pointerup", up); };
      now.addEventListener("pointermove", mv); now.addEventListener("pointerup", up);
    });
    // hover a stage → predecessors / successors
    chart.addEventListener("pointerover", (e) => {
      const b = e.target.closest(".bar"); const g = host.querySelector(".runGantt");
      $$(".bar", chart).forEach((x) => x.classList.remove("pre", "post", "hot")); $$(".rgWires path", host).forEach((p) => p.classList.remove("pre", "post"));
      if (!b) { g.classList.remove("focus"); return; }
      g.classList.add("focus"); b.classList.add("hot");
      $$(`.bar[data-lane="${b.dataset.lane}"]`, chart).forEach((x) => { if (+x.dataset.si < +b.dataset.si) x.classList.add("pre"); if (+x.dataset.si > +b.dataset.si) x.classList.add("post"); });
      $$(".rgWires path", host).forEach((p) => { const [la, sa] = p.dataset.a.split("-"); if (la !== b.dataset.lane) return; p.classList.add(+sa < +b.dataset.si ? "pre" : "post"); });
    });
    chart.addEventListener("pointerleave", () => { host.querySelector(".runGantt").classList.remove("focus"); $$(".bar", chart).forEach((x) => x.classList.remove("pre", "post", "hot")); });
    addEventListener("resize", () => { if (chart.isConnected) place(); }, { passive: true });
  }
  L.renderRunGantt = renderRunGantt;

  // =========================================================================================
  // M8 · check-off (your own deadline only): fill pop, check draw, strike, particles, ticker
  // =========================================================================================
  let lastChecks = [];
  $$(".todo input").forEach((inp) => inp.addEventListener("change", () => {
    const row = inp.closest(".todo"), box = $(".box", row), tt = $(".tt", row);
    row.classList.toggle("done", inp.checked);
    const left = $$(".todo input").filter((x) => !x.checked).length;
    $("#mineCount").textContent = left;
    if (!inp.checked || reduced()) return;
    anim(box, [{ transform: "scale(.82)" }, { transform: "none" }], { dur: 510, ease: E.success });
    anim($("svg", box), [{ strokeDasharray: 20, strokeDashoffset: 20 }, { strokeDasharray: 20, strokeDashoffset: 0 }], { dur: 180, delay: 40, ease: E.out });
    anim(tt, [{ opacity: .6 }, { opacity: 1 }], { dur: 240 });
    const now = performance.now(); lastChecks = lastChecks.filter((t) => now - t < 10000); lastChecks.push(now);
    if (lastChecks.length >= 3) return; // the third check within 10s skips the particles
    const cols = ["var(--lime)", "var(--c-lilac)", "var(--c-sky)", "var(--ink)", "var(--c-mint)"];
    for (let i = 0; i < 8; i++) {
      const p = document.createElement("i"); p.className = "particle"; p.style.background = cols[i % cols.length];
      p.style.left = (box.offsetLeft + 7) + "px"; p.style.top = (box.offsetTop + 7) + "px"; row.append(p);
      const a = (i / 8) * Math.PI * 2 + Math.random() * .4, d = 32 + Math.random() * 22;
      anim(p, [{ transform: "translate(0,0) rotate(0)", opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) rotate(${180 + Math.random() * 180}deg)`, opacity: 0 }], { dur: 520, ease: E.out }).finished.then(() => p.remove());
    }
    const t = toast(`<span>'${tt.textContent}' 끝</span><button class="btn quiet sm">되돌리기</button>`);
    t && $("button", t).addEventListener("click", () => { inp.checked = false; inp.dispatchEvent(new Event("change")); t._kill(); });
  }));

  // =========================================================================================
  // ⌘K command bar (M7)
  // =========================================================================================
  const CMDS = [
    { g: "최근", t: "기말 지도", s: "보드", ic: "board", k: "", run: () => L.go("board") },
    { g: "최근", t: "퀴즈 3 대비", s: "노트", ic: "notes", k: "", run: () => L.go("notes", "quiz") },
    { g: "이동", t: "오늘", ic: "today", k: "G T", run: () => L.go("today") },
    { g: "이동", t: "보드", ic: "board", k: "G B", run: () => L.go("board") },
    { g: "이동", t: "노트", ic: "notes", k: "G N", run: () => L.go("notes") },
    { g: "이동", t: "캘린더", ic: "cal", k: "G C", run: () => L.go("calendar") },
    { g: "이동", t: "과목", ic: "course", k: "G K", run: () => L.go("courses") },
    { g: "실행", t: "새 노트", ic: "plus", k: "N", run: () => { L.go("notes", "quiz"); } },
    { g: "실행", t: "로그인 이어받기 · 텍스트 분석", ic: "lock", k: "", run: () => openTakeover(), when: () => stateOf("text") === "auth" },
    { g: "실행", t: "다시 수집 · 금융시장론만", ic: "retry", k: "", run: () => retryFin() },
    { g: "실행", t: "테마 바꾸기", ic: "sun", k: "", run: () => toggleTheme($(".theme-btn")) },
    { g: "실행", t: "모션 줄이기", ic: "pause", k: "", run: () => toggleMotion() },
    { g: "에이전트에게 묻기", t: "퀴즈 3 범위로 연습문제 3개 만들어 줘", ic: "agent", k: "↵", agent: "quiz" },
    { g: "에이전트에게 묻기", t: "기말 지도 보드 정리 맡기기", ic: "agent", k: "⌘↵", agent: "tidy" },
    { g: "에이전트에게 묻기", t: "쪽지시험 날짜 후보 찾아 줘", ic: "agent", k: "", agent: "date" },
  ];
  let cmdIdx = 0, cmdRows = [];
  function cmdList(q) {
    const qq = q.trim();
    let list = CMDS.filter((c) => (!c.when || c.when()) && (!qq || (c.t + (c.s || "")).includes(qq) || c.g.includes(qq)));
    if (qq && !list.some((c) => c.agent)) list.push({ g: "에이전트에게 묻기", t: `“${qq}”`, ic: "agent", k: "↵", agent: "free", q: qq });
    return list;
  }
  function renderCmd(q, animate) {
    const host = $("#cmdkList");
    const before = new Map($$(".ck-row", host).map((r) => [r.dataset.key, r.getBoundingClientRect()]));
    const list = cmdList(q); cmdRows = list; cmdIdx = Math.min(cmdIdx, list.length - 1); if (cmdIdx < 0) cmdIdx = 0;
    let html = "", g = null;
    list.forEach((c, i) => {
      if (c.g !== g) { g = c.g; html += `<div class="ck-g">${g}</div>`; }
      html += `<div class="ck-row${c.agent ? " agent" : ""}" role="option" data-i="${i}" data-key="${c.t}" aria-selected="${i === cmdIdx}"><span class="ck-ic">${ICON(c.ic)}</span><span class="ck-t">${c.t}${c.s ? `<small>${c.s}</small>` : ""}</span>${c.k ? `<kbd>${c.k}</kbd>` : ""}</div>`;
    });
    host.innerHTML = `<span class="ck-hl" aria-hidden="true"></span>` + (html || `<p class="ck-empty">찾는 게 없어요</p>`);
    if (animate && !reduced()) $$(".ck-row", host).forEach((r) => { const f = before.get(r.dataset.key); if (!f) return; const l = r.getBoundingClientRect(); const dy = f.top - l.top; if (Math.abs(dy) > .5) anim(r, [{ transform: `translateY(${dy}px)` }, { transform: "none" }], { dur: 280, ease: E.io, fill: "none" }); });
    moveHl(false);
    const prev = $("#cmdkPrev"), cur = list[cmdIdx];
    if (cur && cur.agent && q.trim()) { prev.hidden = false; prev.innerHTML = runPreview(cur); } else prev.hidden = true;
  }
  function runPreview(c) {
    const touch = c.agent === "tidy" ? "보드 '기말 지도'" : c.agent === "date" ? "캘린더 후보" : "보드 '기말 지도' · 카드 3";
    return `<span class="ci-chip"><span class="ci-dots"><b></b><b></b><b></b></span><span>건드리는 것: ${touch}</span><span class="mono">예상 US$0.02</span><span>근거: 경제학 기초 8주차 · 공지 rev 2</span></span><span class="dim" style="font-size:12px">제안으로만 놓여요 · ↵ 수락 / Esc 거절</span>`;
  }
  function moveHl(anim_) {
    const row = $(`.ck-row[data-i="${cmdIdx}"]`), hl = $(".ck-hl");
    $$(".ck-row").forEach((r) => r.setAttribute("aria-selected", r === row));
    if (!row || !hl) { hl && (hl.style.opacity = 0); return; }
    hl.style.opacity = 1; hl.style.transition = anim_ && !reduced() ? "transform 100ms var(--ease-out), height 100ms var(--ease-out)" : "none";
    hl.style.transform = `translateY(${row.offsetTop}px)`; hl.style.height = row.offsetHeight + "px";
    row.scrollIntoView({ block: "nearest" });
  }
  function openCmd(fromEl) {
    const ck = $("#cmdk"); if (!ck.hidden) return;
    ck.hidden = false; $("#cmdkInput").value = ""; cmdIdx = 0; renderCmd("");
    const box = $(".cmdk-box");
    if (fromEl && !reduced()) { // click: origin-aware
      const b = fromEl.getBoundingClientRect(), r = box.getBoundingClientRect();
      box.style.transformOrigin = `${b.left + b.width / 2 - r.left}px ${b.top + b.height / 2 - r.top}px`;
      anim(box, [{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "none" }], { dur: 200, ease: E.sheet });
    } else anim(box, [{ opacity: 0 }, { opacity: 1 }], { dur: 120, ease: "linear" }); // keyboard: opacity only
    anim($(".cmdk-scrim"), [{ opacity: 0 }, { opacity: 1 }], { dur: 120, ease: "linear" });
    $("#cmdkInput").focus();
  }
  function closeCmd() {
    const ck = $("#cmdk"); if (ck.hidden) return;
    anim($(".cmdk-box"), [{ opacity: 1 }, { opacity: 0 }], { dur: 140, ease: E.in });
    anim($(".cmdk-scrim"), [{ opacity: 1 }, { opacity: 0 }], { dur: 140, ease: "linear" }).finished.then(() => (ck.hidden = true));
  }
  async function runCmd(i) {
    const c = cmdRows[i]; if (!c) return;
    if (!c.agent) { closeCmd(); c.run(); return; }
    const row = $(`.ck-row[data-i="${i}"]`);
    const label = { quiz: "퀴즈 3 범위 읽는 중", tidy: "보드 읽는 중", date: "강의 전사 찾는 중", free: "근거 찾는 중" }[c.agent];
    row.classList.add("running"); row.innerHTML = `<span class="ck-think"></span>`;
    const tp = thinkPill($(".ck-think", row), label);
    setAgent(true, label);
    await sleep(reduced() ? 300 : 1100);
    if (c.agent === "date") { tp.done("후보 2개 찾음 · 12/4, 12/11"); await sleep(600); closeCmd(); setAgent(false); L.go("calendar"); return; }
    if (c.agent === "tidy") { tp.done("시작할게요"); await sleep(300); closeCmd(); L.go("board"); setTimeout(() => L.board && L.board.tidy(), 520); return; }
    tp.done(c.agent === "quiz" ? "보드에 카드 3장 제안" : "보드에 카드 3장 제안");
    await sleep(reduced() ? 200 : 520);
    closeCmd(); setAgent(false);
    L.go("board");
    setTimeout(() => L.board && L.board.dropQuizCards(c.q), 560);
  }
  $("#cmdkInput").addEventListener("input", (e) => { cmdIdx = 0; renderCmd(e.target.value, true); });
  $("#cmdkInput").addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); cmdIdx = Math.min(cmdRows.length - 1, cmdIdx + 1); moveHl(true); renderPrevOnly(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); cmdIdx = Math.max(0, cmdIdx - 1); moveHl(true); renderPrevOnly(); }
    else if (e.key === "Enter") { e.preventDefault(); runCmd(cmdIdx); }
    else if (e.key === "Escape") { e.preventDefault(); closeCmd(); }
  });
  function renderPrevOnly() { const prev = $("#cmdkPrev"), cur = cmdRows[cmdIdx]; if (cur && cur.agent) { prev.hidden = false; prev.innerHTML = runPreview(cur); } else prev.hidden = true; }
  $("#cmdkList").addEventListener("pointermove", (e) => { const r = e.target.closest(".ck-row"); if (r && +r.dataset.i !== cmdIdx) { cmdIdx = +r.dataset.i; moveHl(true); renderPrevOnly(); } });
  $("#cmdkList").addEventListener("click", (e) => { const r = e.target.closest(".ck-row"); if (r) runCmd(+r.dataset.i); });
  L.openCmd = openCmd;

  // top-bar agent pill
  let agentTP = null;
  function setAgent(on, label) {
    const slot = $("#agentSlot");
    if (on) { agentTP = thinkPill(slot, label || "생각 중"); return agentTP; }
    if (agentTP) { agentTP.stop(); agentTP = null; }
    slot.innerHTML = `<button class="agent-pill" data-act="panel"><span class="orb" aria-hidden="true"></span><span>에이전트</span><span class="ap-state">대기</span></button>`;
  }
  L.setAgent = setAgent;
  L.agentPill = () => agentTP;

  async function retryFin() {
    setCourse("fin", "run");
    const tp = setAgent(true, "금융시장론만 다시");
    await sleep(reduced() ? 300 : 1600);
    tp.done("본문 열기 실패 · 자료 없음");
    await sleep(900);
    setCourse("fin", "fail"); setAgent(false);
    toast("금융시장론: 교수자가 자료를 아직 올리지 않았어요 · 내일 07:30에 다시 볼게요");
  }

  // =========================================================================================
  // Agent panel (⌘J): 지금 · 필요해요 · 수집 · 활동 · 권한 · 규칙 · 사용량
  // =========================================================================================
  function renderPanel() {
    const q = [...S.needs].sort((a, b) => a.rank - b.rank);
    $("#apBody").innerHTML = `
      <section class="ap-sec"><h4 class="sec-s">지금</h4><div class="ap-now">${agentTP ? "" : `<span class="agent-pill idle"><span class="orb"></span>대기 중 · 다음 수집 <span class="mono">내일 07:30</span></span>`}</div></section>
      <section class="ap-sec"><h4 class="sec-s">필요해요 <span class="mono">${q.length}</span></h4>
        ${q.map((n, i) => `<div class="ap-need${i === 0 ? " top" : ""}"><span class="mono rk">${i + 1}</span><div><b>${n.title}</b><small>${n.why}</small></div><button class="btn ${i === 0 ? "plate" : "quiet"} sm" data-act="${n.kind === "로그인" ? "takeover" : n.kind === "초안" ? "review-draft" : "pick-date"}">${n.act}</button></div>`).join("")}
      </section>
      <section class="ap-sec"><h4 class="sec-s">수집 · run 7f3a</h4>
        ${D.courses.map((c) => { const st = stateOf(c.id), info = D.STATE[st]; const cls = { ok: "done", auth: "auth", fail: "fail" }[st] || ""; return `<div class="ap-w"><i class="sw" style="--c:${cvar(c.id)}"></i><span>${c.name}</span><span class="status ${cls}">${info.glyph === "spin" ? "<i class='spin'></i>" : ICON(info.glyph)}${info.word}</span></div>`; }).join("")}
      </section>
      <section class="ap-sec"><h4 class="sec-s">활동</h4>
        <div class="ap-log"><span class="mono">07:32</span><span>복습 노트 초안 작성 · 경제학 기초 8주차 <span class="derived">${ICON("agent")}근거 3</span></span><button class="btn quiet sm">되돌리기</button></div>
        <div class="ap-log"><span class="mono">07:31</span><span>휴강 판정 · 데이터 분석 입문 (본문 rev 2)</span><button class="btn quiet sm">보기</button></div>
        <div class="ap-log"><span class="mono">어제</span><span>보드 정리 · 카드 3 이동, 화살표 2</span><button class="btn quiet sm">되돌리기</button></div>
      </section>
      <section class="ap-sec"><h4 class="sec-s">권한</h4>
        <div class="tool-map ap-map">
          <div class="tool-col"><div class="tool">읽기<div class="sub">공지 · 과제 · 강의 영상</div></div><div class="tool">쓰기 (제안으로만)<div class="sub">보드 · 노트 · 캘린더</div></div></div>
          <div class="center-agent"><b>에이전트</b><div class="sub">요청은 실행 전에 기록돼요</div></div>
          <div class="tool-col"><div class="tool none">${ICON("lock")} 과제 제출<div class="sub">항상 막힘 · 제출은 학생이 LMS에서</div></div><div class="tool none">${ICON("lock")} LMS에 쓰기<div class="sub">막힘</div></div></div>
        </div>
      </section>
      <section class="ap-sec"><h4 class="sec-s">자동화 규칙</h4>
        <div class="rules"><div class="rule"><span class="andor">언제</span><span class="token">마감 D-1</span><span class="andor">이면</span><span class="token">노트 맨 위 고정</span></div>
        <div class="rule"><span class="andor">언제</span><span class="token">영상에서만</span><span class="andor">이면</span><span class="token">캘린더 후보로</span></div></div>
      </section>
      <section class="ap-sec"><h4 class="sec-s">오늘 사용량</h4>
        <div class="meter"><span style="width:${(1.31 / 5) * 100}%" class="m1"></span><span style="width:${(0.53 / 5) * 100}%" class="m2"></span></div>
        <div class="meter-l mono"><span><i class="m1"></i>전사 US$1.31</span><span><i class="m2"></i>요약 US$0.53</span><span class="grow"></span><span>US$1.84 / 5.00</span></div>
      </section>`;
  }
  function togglePanel(force) {
    const p = $("#agentPanel"), app = $("#app");
    const open = force ?? p.hidden;
    if (open) { renderPanel(); p.hidden = false; app.classList.add("panel-open"); if (!reduced()) anim(p, [{ opacity: 0, transform: "translateX(16px)" }, { opacity: 1, transform: "none" }], { dur: 350, ease: E.sheet }); }
    else { anim(p, [{ opacity: 1 }, { opacity: 0, transform: "translateX(10px)" }], { dur: 245, ease: E.in }).finished.then(() => { p.hidden = true; }); app.classList.remove("panel-open"); }
    setTimeout(() => { restLine(); L.board && L.board.relayout && L.board.relayout(); }, 380);
  }
  $("#apComposer").addEventListener("input", (e) => {
    const v = e.target.value.trim(), prev = $("#runPrev");
    if (!v) { prev.hidden = true; return; }
    prev.hidden = false; prev.innerHTML = `<span class="ci-dots"><b></b><b></b></span><span>건드리는 것: 노트 '퀴즈 3 대비'</span><span class="mono">예상 US$0.01</span>`;
  });
  $("#apComposer").addEventListener("submit", async (e) => {
    e.preventDefault(); const ta = $("textarea", e.target); if (!ta.value.trim()) return;
    const q = ta.value.trim(); ta.value = ""; $("#runPrev").hidden = true;
    const tp = setAgent(true, "근거 찾는 중"); await sleep(1000); tp.done("노트에 제안 1개"); await sleep(700); setAgent(false);
    toast(`<span>“${q.slice(0, 24)}” — 노트 '퀴즈 3 대비'에 제안을 놓았어요</span><a class="btn quiet sm" href="#notes/quiz">보기</a>`, { agent: true });
  });

  // =========================================================================================
  // Theme (M10): circle reveal from the pressed button, remembered per viewer
  // =========================================================================================
  function toggleTheme(btn) {
    const next = root.dataset.theme === "light" ? "dark" : "light";
    store.set("lmsb:theme", next); try { localStorage.setItem("lmsb:theme", next); } catch (e) {}
    const apply = () => { root.dataset.theme = next; };
    if (!document.startViewTransition || reduced() || !btn) { apply(); return; }
    const r = btn.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const rad = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const vt = document.startViewTransition(apply);
    vt.ready.then(() => {
      root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${rad}px at ${x}px ${y}px)`] }, { duration: 520, easing: E.out, pseudoElement: "::view-transition-new(root)" });
      const ic = btn.querySelector(next === "light" ? ".moon" : ".sun"); ic && ic.animate([{ transform: "rotate(-90deg) scale(.4)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 420, easing: E.out });
    });
  }
  function toggleMotion() {
    const r = root.dataset.motion === "reduced" ? "full" : "reduced";
    root.dataset.motion = r; try { localStorage.setItem("lmsb:motion", r); } catch (e) {}
    toast(r === "reduced" ? "모션 줄이기 켬 · 이동·회전 없이 짧은 페이드만" : "모션 줄이기 끔");
  }

  // =========================================================================================
  // Global clicks & keys
  // =========================================================================================
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const a = b.dataset.act;
    if (a === "cmdk") openCmd(b);
    else if (a === "cmdk-close") closeCmd();
    else if (a === "panel") togglePanel();
    else if (a === "theme") toggleTheme(b);
    else if (a === "takeover") openTakeover(b);
    else if (a === "takeover-close") closeTakeover();
    else if (a === "takeover-done") takeoverDone();
    else if (a === "needs-collapse") toggleNeeds();
    else if (a === "needs-queue") togglePanel(true);
    else if (a === "fleet") toggleFleet();
    else if (a === "retry-fin") retryFin();
    else if (a === "rail") { userRail = !$("#app").classList.contains("rail-mode"); $("#app").classList.toggle("rail-mode", userRail); setTimeout(moveNavInd, 300); }
    else if (a === "review-draft") { togglePanel(false); L.go("notes", "study"); }
    else if (a === "pick-date") { L.go("calendar"); }
    else if (a === "restore-inbox") { S.done = []; store.set("lmsb:inbox-done", []); renderRows(); }
    else if (a === "settings") { togglePanel(true); }
  });
  let gChord = 0;
  document.addEventListener("keydown", (e) => {
    const typing = e.target.closest("input, textarea, [contenteditable='true'], [contenteditable='']");
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); $("#cmdk").hidden ? openCmd() : closeCmd(); return; }
    if (mod && e.key.toLowerCase() === "j") { e.preventDefault(); togglePanel(); return; }
    if (e.key === "Escape") { if (!$("#cmdk").hidden) return closeCmd(); if (!$("#takeover").hidden) return closeTakeover(); }
    if (typing || !$("#cmdk").hidden || !$("#takeover").hidden) return;
    if (mod && e.key.toLowerCase() === "z" && root.dataset.view === "today" && lastUndo) { e.preventDefault(); lastUndo(); return; }
    if (e.key === "/" ) { e.preventDefault(); openCmd(); return; }
    if (e.key === "[") { $("[data-act='rail']").click(); return; }
    const k = e.key.toLowerCase();
    if (gChord && Date.now() - gChord < 900) {
      gChord = 0; const m = { t: "today", b: "board", n: "notes", c: "calendar", k: "courses" }[k];
      if (m) { e.preventDefault(); L.go(m); } return;
    }
    if (k === "g" && !mod) { gChord = Date.now(); return; }
    if (root.dataset.view !== "today" || mod) return;
    const rows = $$("#rows .row");
    if (k === "j" || k === "k") { e.preventDefault(); if (document.activeElement !== $("#rows")) $("#rows").focus({ preventScroll: true }); S.cur = clamp(S.cur + (k === "j" ? 1 : -1), 0, rows.length - 1); markCur(); return; }
    if (k === "f") { e.preventDefault(); toggleFleet(); return; }
    if (k === "x" && rows[S.cur]) { const id = rows[S.cur].dataset.id; S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id); markCur(false); return; }
    const verb = { b: "board", n: "note", c: "cal", backspace: "seen", delete: "seen" }[k];
    if (verb && rows[S.cur]) { e.preventDefault(); const ids = S.sel.size ? [...S.sel] : [rows[S.cur].dataset.id]; act(ids, verb); return; }
    if (k === "e" && rows[S.cur]) { e.preventDefault(); toggleOrig(rows[S.cur].dataset.id); }
  });

  // =========================================================================================
  // M1 · morning drop (first open of the day) and M6 · hand-off entrance (?state=auth)
  // =========================================================================================
  async function morningDrop() {
    const panel = $("#panel"), cur = $("#curtain");
    if (reduced()) { anim(panel, [{ opacity: 0 }, { opacity: 1 }], { dur: 120 }); return; }
    cur.style.opacity = 1;
    anim(panel, [{ clipPath: "inset(49% 18% round 28px)" }, { clipPath: "inset(0% 0% round 14px)" }], { dur: 720, ease: E.reveal, fill: "none" });
    anim(cur, [{ opacity: 1 }, { opacity: 0 }], { dur: 520, delay: 200, ease: "linear" }).finished.then(() => (cur.style.opacity = 0));
    caretWipe($("#hero"), { dur: 720, delay: 300 });
    decode($("#runId"), "7f3a", { delay: 380 });
    setTicker($("#newTicker"), "0", false); setTicker($("#offTicker"), "0", false); setTicker($("#okTicker"), "0", false);
    setTimeout(() => { setTicker($("#newTicker"), "5", true); setTicker($("#offTicker"), "1", true); setTicker($("#okTicker"), "4", true); }, 380);
    anim($(".ident-sub"), [{ opacity: 0 }, { opacity: 1 }], { dur: 320, delay: 380 });
    anim($(".frac-cap"), [{ opacity: 0 }, { opacity: 1 }], { dur: 320, delay: 420 });
    $$(".cchip").forEach((c, i) => enter(c, { y: 12, dur: 280, delay: 420 + i * 40 }));
    enter($("#needs"), { y: -10, s: .985, dur: 350, ease: E.sheet, delay: 360 });
    $$("#rows .row").slice(0, 5).forEach((r, i) => anim(r, [{ opacity: 0, transform: `translateY(-30px) rotate(${i % 2 ? 2 : -2}deg)` }, { opacity: 1, transform: "none" }], { dur: 530, ease: E.settle, delay: 540 + i * 50, fill: "backwards" }));
    $$(".t-rail > *").forEach((r, i) => enter(r, { y: 14, delay: 600 + i * 60 }));
    anim($(".needs-rule"), [{ transform: "scaleY(0)" }, { transform: "none" }], { dur: 240, delay: 560, ease: E.out });
    setTimeout(() => { pulseNeeds(); restLine(true); }, 1080);
    const skip = () => { document.getAnimations().forEach((a) => { try { if (!(a instanceof CSSTransition) && !(window.CSSAnimation && a instanceof CSSAnimation)) a.finish(); } catch (e) {} }); cur.style.opacity = 0; removeEventListener("keydown", skip, true); removeEventListener("pointerdown", skip, true); };
    addEventListener("keydown", skip, true); addEventListener("pointerdown", skip, true);
    setTimeout(() => { removeEventListener("keydown", skip, true); removeEventListener("pointerdown", skip, true); }, 1400);
  }
  function pulseNeeds() {
    const chip = $("#needsChip"); if (reduced() || !chip) return;
    anim(chip, [{ transform: "scale(.82)" }, { transform: "none" }], { dur: 490, ease: E.snap });
    anim(chip, [{ boxShadow: "0 0 0 0 rgba(255,106,61,.55)" }, { boxShadow: "0 0 0 10px rgba(255,106,61,0)" }], { dur: 900, ease: E.out, fill: "none" });
  }
  async function handoffEntrance() {
    if (reduced()) { restLine(); return; }
    S.states.text = "run"; renderStrip();
    $("#needs").style.opacity = 0;
    await sleep(500);
    setCourse("text", "auth");
    await sleep(300);
    const before = new Map($$(".cchip").map((c) => [c.dataset.course, c.getBoundingClientRect()]));
    renderStrip();
    $$(".cchip").forEach((c) => { const f = before.get(c.dataset.course), l = c.getBoundingClientRect(); const dx = f ? f.left - l.left : 0; if (Math.abs(dx) > 1) anim(c, [{ transform: `translateX(${dx}px)` }, { transform: "none" }], { dur: 350, ease: E.sheet, fill: "none" }); });
    const rows = [$("#stripWrap"), $(".today-body")];
    $("#needs").style.opacity = "";
    flip(rows, () => {}, { dur: 350, ease: E.sheet });
    anim($("#needs"), [{ opacity: 0, transform: "translateY(-10px) scale(.985)" }, { opacity: 1, transform: "none" }], { dur: 350, ease: E.sheet, delay: 90 });
    anim($(".needs-rule"), [{ transform: "scaleY(0)" }, { transform: "none" }], { dur: 240, delay: 200, ease: E.out });
    setTimeout(pulseNeeds, 260);
    setTimeout(() => restLine(true), 420);
  }
  L.play = {
    drop: () => { scrollTo(0, 0); renderToday(); morningDrop(); },
    handoff: handoffEntrance,
    takeover: () => openTakeover(),
    takeoverDone,
    fleet: () => toggleFleet(),
    cmdk: (q) => { openCmd($(".search-btn")); },
    theme: () => toggleTheme($(".theme-btn")),
    timer: () => rollWait(1),
    needsCollapse: () => toggleNeeds(),
    conn: (id) => drawConn(id), clearConn: () => clearConn(),
  };

  // =========================================================================================
  // boot
  // =========================================================================================
  renderToday(); renderNeeds();
  setTicker($("#waitTicker"), fmtWait(waitMin), false);
  setTicker($("#newTicker"), "5", false); setTicker($("#offTicker"), "1", false); setTicker($("#okTicker"), "4", false);
  const state = Q.get("state");
  if (state === "resumed") resumeRun(true);
  if (state === "done") { S.done = S.items.map((x) => x.id); renderRows(); }
  // modules (board/notes/calendar/courses) load after this file; route once they are all registered
  addEventListener("DOMContentLoaded", boot);
  function boot() {
  show(parseRoute(), true);
  document.fonts && document.fonts.ready.then(() => { moveNavInd(); restLine(); });
  const today = "2026-12-03", seen = store.get("lmsb:drop-date", null), dq = Q.get("drop");
  if (root.dataset.view === "today") {
    if (state === "auth") handoffEntrance();
    else if (dq === "1" || (dq !== "0" && seen !== today)) { store.set("lmsb:drop-date", today); morningDrop(); }
    else if (dq !== "0") anim($("#panel"), [{ opacity: 0 }, { opacity: 1 }], { dur: 280, ease: "linear" }); // same-day revisit
  }
  }
})();
