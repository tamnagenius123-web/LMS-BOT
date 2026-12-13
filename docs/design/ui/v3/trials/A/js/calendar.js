/* calendar.js — 캘린더 (planner, liked ref @uiuxjosh): week grid with a now-line, pastel class cards, 휴강 hatched + struck,
   영상에서만 dashed, candidate dates confirmed by drag or one click, event popover (library [popover]), month + plan (Gantt). */
(() => {
  "use strict";
  const { $, $$, anim, done, reduced, E, ms, esc, icon, store, toast, tabsIndicator } = A;
  const C = D.course;
  const DAYS = [["월", 30], ["화", 1], ["수", 2], ["목", 3], ["금", 4], ["토", 5], ["일", 6]];
  const H0 = 9, H1 = 18, PX = 60;
  const K = { view: "week", off: new Set(), conf: store.get("cand", {}) };

  function panel() {
    const cells = [];
    const start = [30, 1, 2, 3, 4, 5, 6]; // first row Nov 30 → Dec 6
    let d = 30, o = true;
    for (let r = 0; r < 5; r++) for (let c = 0; c < 7; c++) {
      const n = d; const out = o; d++; if (o && d > 30) { d = 1; o = false; } else if (!o && d > 31) { d = 1; o = true; }
      const wk = r === 0, td = !out && n === 3, pin = !out && [4, 7, 10].includes(n);
      cells.push(`<span class="d ${out && r ? "o" : ""} ${wk && !td ? "wk" : ""} ${wk && c === 0 ? "s" : ""} ${wk && c === 6 ? "e" : ""} ${td ? "td" : ""}">${n}${pin ? `<i class="pdot"></i>` : ""}</span>`);
    }
    const conf = K.conf.c1;
    $("#cpanel").innerHTML = `
      <div><h4>2026년 12월 <span class="sp"></span><button class="ibtn" type="button" style="width:24px;height:24px" aria-label="이전 달">${icon("back")}</button><button class="ibtn" type="button" style="width:24px;height:24px" aria-label="다음 달">${icon("car")}</button></h4>
        <div class="mmonth">${["월", "화", "수", "목", "금", "토", "일"].map((x) => `<span class="dh">${x}</span>`).join("")}${cells.join("")}</div></div>
      <div><h4>보기</h4><div class="tabs" id="cal-tabs" role="tablist"><button type="button" role="tab" aria-selected="${K.view === "week"}" data-v="week">주</button><button type="button" role="tab" aria-selected="${K.view === "month"}" data-v="month">월</button><button type="button" role="tab" aria-selected="${K.view === "plan"}" data-v="plan">플랜</button></div></div>
      <div><h4>과목</h4><div class="cfilt">${D.COURSES.map((c) => `<button type="button" aria-pressed="${!K.off.has(c.id)}" data-c="${c.id}"><span class="dot sw-${c.sw}"></span>${c.name}<span class="ck"><svg viewBox="0 0 16 16"><path d="m3.2 8.4 3 3 6.6-6.8"/></svg></span></button>`).join("")}</div></div>
      <div><h4>날짜 후보 <span class="t-num" style="color:var(--ink)">${D.CANDS.filter((x) => !K.conf[x.id]).length}</span><span class="sp"></span><span style="font-weight:500">캘린더 밖에 둠</span></h4>
        <div id="cands">${D.CANDS.map((x) => candHTML(x)).join("")}</div>
        <p class="t-cap muted" style="margin:4px 2px 0">요일 칸으로 끌어다 놓거나 날짜를 누르면 내가 확정한 일정이 돼요.</p></div>`;
    requestAnimationFrame(() => tabsIndicator($("#cal-tabs")));
  }
  function candHTML(x) {
    const c = C(x.course), conf = K.conf[x.id];
    if (conf) return `<div class="cand confirmed" data-cand="${x.id}"><div class="c-top"><span class="tag ok">${icon("check")}내가 확정</span><span class="t-cap muted">${conf.label}</span></div><b>${esc(x.title)}</b><p class="why">${esc(x.src)} · 확정은 내가 했어요</p><div class="opts"><button class="btn btn-ghost btn-xs" type="button" data-undo="${x.id}">${icon("undo")}되돌리기</button></div></div>`;
    return `<div class="cand ${x.nodate ? "nodate" : ""}" data-cand="${x.id}" ${x.nodate ? "" : 'tabindex="0" aria-label="끌어서 날짜 확정"'}>
      <div class="c-top"><span class="tag ${D.KINDS[x.kind]}">${x.kind}</span><span class="tag line">후보</span><span class="t-cap muted">${c.name}</span></div>
      <b>${esc(x.title)}</b><p class="why">${esc(x.why)}</p><p class="src" style="margin-bottom:8px">${esc(x.src)}</p>
      ${x.opts ? `<div class="opts">${x.opts.map(([l, d]) => `<button class="btn btn-ghost btn-xs" type="button" data-pick="${x.id}" data-day="${d ?? ""}" data-label="${l}">${l}</button>`).join("")}</div>` : `<span class="t-cap muted">확정 공지가 오면 자동으로 바뀌어요</span>`}</div>`;
  }
  function main() {
    const m = $("#cmain");
    m.innerHTML = `<div class="c-head"><h1 class="t-page">${K.view === "month" ? "2026년 12월" : K.view === "plan" ? "플랜 · 11/30 – 12/11" : "11월 30일 – 12월 6일"}</h1><span class="t-cap">2학기 14주차 · 시간표와 공지에서 만든 일정</span><span class="sp"></span>
        <button class="btn btn-ghost btn-sm" type="button">오늘</button><button class="ibtn" type="button" aria-label="이전">${icon("back")}</button><button class="ibtn" type="button" aria-label="다음">${icon("car")}</button></div>
      ${K.view === "week" ? `<div class="legend"><span><i class="sw-mint"></i>시간표</span><span><i class="lg-c"></i>휴강 (이 회차만, 시간표 유지)</span><span><i class="lg-v"></i>영상에서만 · 확인 덜 됨</span><span><i class="lg-s" style="text-decoration:line-through"></i><s>변경됨</s> = 수정된 공지가 대체</span><span><i style="background:var(--surface);box-shadow:inset 0 0 0 1.5px var(--ink)"></i>내 공부 블록</span></div>
        <div class="wkwrap"><div class="week" id="week"></div></div>` : K.view === "month" ? `<div class="mview" id="mview"></div>` : `<div id="gantt-cal"></div>`}`;
    if (K.view === "week") week(); else if (K.view === "month") month(); else Gantt.mount($("#gantt-cal"), { title: "공부 플랜" });
  }
  function week() {
    const w = $("#week");
    let h = `<div class="hd"></div>${DAYS.map(([d, n], i) => `<div class="hd ${i === 3 ? "td" : ""}"><span class="dn t-num">${n}</span>${d}${i === 3 ? `<span class="t-cap" style="margin-left:auto;color:var(--muted)">오늘</span>` : ""}</div>`).join("")}`;
    h += `<div class="ad lab">종일</div>${DAYS.map((_, i) => `<div class="ad ${i === 3 ? "td" : ""}" data-ad="${i}">${D.ALLDAY.filter((a) => a.day === i).map((a) => `<span class="pinx ${a.sup ? "sup" : ""} ${a.video ? "video" : "sw-" + C(a.course).sw}" title="${esc(a.note || "")}" data-pin="${esc(a.text)}">${a.ms ? `<i class="ms"></i>` : a.video ? icon("play") : ""}${esc(a.text)}${a.sup ? " · 변경됨" : ""}</span>`).join("")}${confirmedPins(i)}</div>`).join("")}`;
    let times = ""; for (let t = H0; t < H1; t++) times += `<span style="top:${(t - H0) * PX}px">${String(t).padStart(2, "0")}:00</span>`;
    h += `<div class="time" style="height:${(H1 - H0) * PX}px">${times}<b class="t-num" style="position:absolute;right:4px;top:${(9 + 41 / 60 - H0) * PX - 11}px;height:22px;padding:0 6px;border-radius:6px;background:var(--ink);color:var(--surface);font-size:12px;font-weight:800;display:grid;place-items:center">09:41</b></div>`;
    h += DAYS.map((_, i) => `<div class="col ${i === 3 ? "td" : ""}" data-day="${i}" style="height:${(H1 - H0) * PX}px">${D.WEEK.filter((e) => e.day === i).map(evHTML).join("")}${i === 3 ? `<div class="now-line" style="top:${(9 + 41 / 60 - H0) * PX}px"><span></span></div>` : `<div class="now-ghost" style="top:${(9 + 41 / 60 - H0) * PX}px"></div>`}</div>`).join("");
    w.innerHTML = h;
  }
  function confirmedPins(i) { const c = K.conf.c1; return c && c.day === i ? `<span class="pinx mine" data-conf="c1">${icon("check")}쪽지시험 · 내가 확정</span>` : ""; }
  function evHTML(e) {
    const c = C(e.course), top = (e.s - H0) * PX + 2, hgt = (e.e - e.s) * PX - 4;
    const hhmm = (x) => `${String(Math.floor(x)).padStart(2, "0")}:${String(Math.round((x % 1) * 60)).padStart(2, "0")}`;
    const auth = e.auth && Today.S.st.ta !== "ok";
    const cls = e.cancel ? "cancel" : e.study ? "" : "sw-" + c.sw;
    const st = e.cancel ? `<span class="tag k-cancel st">휴강</span>` : auth ? `<span class="tag need st">${icon("lock")}인증 대기</span>` : "";
    return `<button type="button" class="event ${cls} ${K.off.has(e.course) ? "dimf" : ""}" data-ev="${e.day}-${e.s}" data-course="${e.course}" style="top:${top}px;height:${hgt}px;${e.study ? "background:var(--surface);box-shadow:inset 0 0 0 1.5px var(--ink)" : ""}" aria-label="${esc(e.title)} ${hhmm(e.s)}${e.cancel ? " 휴강" : ""}">
      <b>${esc(e.title)}</b><small>${hhmm(e.s)}–${hhmm(e.e)}${e.cancel ? " · 학회 휴강" : auth ? " · 소식 모름" : e.study ? " · 내 블록" : ""}</small>${st}</button>`;
  }
  function month() {
    const m = $("#mview"); let h = ["월", "화", "수", "목", "금", "토", "일"].map((x) => `<div class="mh">${x}</div>`).join("");
    let d = 30, o = true;
    for (let r = 0; r < 5; r++) for (let c = 0; c < 7; c++) {
      const n = d, out = o; d++; if (o && d > 30) { d = 1; o = false; } else if (!o && d > 31) { d = 1; o = true; }
      const evs = [];
      if (!out && n === 3) evs.push(["휴강 · 데이터", "cancel"]);
      if (!out && n === 4) evs.push(["◆ 18:00 퀴즈 3", "sw-mint"]);
      if (!out && n === 7) evs.push(["◆ 실습 2 23:59", "sw-lilac"]);
      if (!out && n === 8) evs.push(["초안 제출 (변경)", "sw-rose"]);
      if (!out && n === 10) evs.push(["◆ 기말 조 명단", "sw-sky"]);
      if (!out && K.conf.c1 && ((K.conf.c1.day === 4 && n === 4) || (K.conf.c1.label.startsWith("12/11") && n === 11))) evs.push(["쪽지시험 · 확정", "sw-lemon"]);
      if (!out && n === 11 && !K.conf.c1) evs.push(["후보 · 쪽지시험?", ""]);
      h += `<div class="mc ${out && r ? "o" : ""} ${!out && n === 3 ? "td" : ""}"><span class="n t-num">${n}</span>${evs.map(([t, cl]) => `<span class="mev ${cl}" ${cl === "" ? 'style="outline:1.5px dashed var(--ink);outline-offset:-1.5px"' : cl === "cancel" ? 'style="background:repeating-linear-gradient(-45deg,var(--field) 0 4px,var(--surface) 4px 8px);text-decoration:line-through;color:var(--muted)"' : ""}>${t}</span>`).join("")}</div>`;
    }
    m.innerHTML = h;
  }
  // event popover — library [popover]
  function popover(btn) {
    let pop = $("#evpop");
    if (!pop) { pop = document.createElement("div"); pop.id = "evpop"; pop.className = "evpop"; pop.setAttribute("popover", "auto"); document.body.append(pop); }
    const [day, s] = btn.dataset.ev.split("-"); const e = D.WEEK.find((x) => x.day === +day && x.s === +s); const c = C(e.course);
    const item = e.src ? D.INBOX.find((i) => i.id === e.src) : null;
    pop.innerHTML = `<div style="display:flex;gap:6px;align-items:center">${e.cancel ? `<span class="tag k-cancel">휴강 확정</span>` : `<span class="tag line">시간표</span>`}<span class="t-cap muted">${c.name} · 12/${DAYS[e.day][1]}(${DAYS[e.day][0]})</span></div>
      <h5>${esc(e.title)}${e.cancel ? " · 이 회차만 휴강" : ""}</h5>
      ${item ? `<p class="quote" style="margin-top:6px">${item.quote}</p><p class="src" style="margin-top:8px">원문 · <b>${esc(item.src)}</b> · 본문에서 판정</p><p class="t-cap muted" style="margin:8px 0 0">공지 rev 1(제목만) → rev 2 본문에서 휴강 확인 → 캘린더 반영 12/01 09:12. 매주 시간표는 그대로예요.</p>`
        : `<p class="t-sm soft" style="margin:4px 0 0">${c.room} · 학교 시간표에서 가져온 수업이라 옮길 수 없어요.</p>`}
      <div class="acts">${item ? `<button class="btn btn-sm" type="button" data-pop="src">근거 따라가기</button>` : ""}<button class="btn btn-ghost btn-sm" type="button" data-pop="board">${icon("board")}보드에 올리기</button></div>`;
    try { pop.showPopover(); } catch (er) { pop.style.display = "block"; }
    const r = btn.getBoundingClientRect(), pw = 320;
    let left = r.right + 10; if (left + pw > innerWidth - 12) left = r.left - pw - 10; if (left < 12) left = 12;
    pop.style.left = left + "px"; pop.style.top = Math.min(innerHeight - pop.offsetHeight - 12, Math.max(12, r.top)) + "px";
    if (!reduced()) anim(pop, [{ opacity: 0, transform: "scale(.97)" }, { opacity: 1, transform: "none" }], { dur: 180, ease: E.out });
    pop.onclick = (ev) => { const b = ev.target.closest("[data-pop]"); if (!b) return; try { pop.hidePopover(); } catch (er) {}
      if (b.dataset.pop === "board") { A.bus.dispatchEvent(new CustomEvent("board-add", { detail: item ? item.id : "i2" })); toast(`<span class="ok">${icon("check")}</span>보드 ‘기말 지도’에 올렸어요`); }
      else { Shell.go("today"); } };
  }
  // candidate → day: drag or click (user-confirmed)
  function confirm(id, day, label, fromRect) {
    K.conf[id] = { day, label }; store.set("cand", K.conf);
    panel(); if (K.view === "week") week(); else main();
    const pin = $(`[data-conf="${id}"]`);
    if (pin && fromRect && !reduced()) {
      const r = pin.getBoundingClientRect();
      pin.animate([{ transform: `translate(${fromRect.left - r.left}px, ${fromRect.top - r.top}px) scale(.9)`, opacity: 0.6 }, { transform: "none", opacity: 1 }], { duration: ms("--spring-snap-dur"), easing: E.snap });
    }
    Shell.resolveNeed && Shell.resolveNeed("cand");
    toast(`<span class="ok">${icon("check")}</span>쪽지시험을 ${label}로 확정했어요 · 근거 ▶ 7주차 18:42`, { undo: () => { delete K.conf[id]; store.set("cand", K.conf); panel(); main(); } });
  }
  function candDrag(card, e) {
    if (card.classList.contains("nodate") || card.classList.contains("confirmed") || e.target.closest("button")) return;
    e.preventDefault();
    const r = card.getBoundingClientRect(); const ox = e.clientX - r.left, oy = e.clientY - r.top;
    const g = card.cloneNode(true); g.classList.add("ghost-drag"); g.style.width = r.width + "px"; g.style.left = "0"; g.style.top = "0"; g.style.boxShadow = "var(--sh-lift)"; g.style.background = "var(--surface)";
    document.body.append(g); card.style.opacity = ".35";
    let over = null, tilt = 0, lx = e.clientX;
    const move = (ev) => { tilt = A.lerp(tilt, A.clamp((ev.clientX - lx) * 0.6, -6, 6), 0.3); lx = ev.clientX;
      g.style.transform = `translate(${ev.clientX - ox}px, ${ev.clientY - oy}px) rotate(${reduced() ? 0 : tilt}deg) scale(1.03)`;
      const el = document.elementFromPoint(ev.clientX, ev.clientY); const col = el && el.closest("[data-day], [data-ad]");
      $$(".col.over, .ad.over").forEach((c) => c.classList.remove("over"));
      over = col ? (col.dataset.day ?? col.dataset.ad) : null; if (col) col.classList.add("over"); };
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); $$(".col.over, .ad.over").forEach((c) => c.classList.remove("over"));
      const gr = g.getBoundingClientRect(); g.remove(); card.style.opacity = "";
      if (over != null && over !== "") { const d = +over; confirm(card.dataset.cand, d, `12/${DAYS[d][1]}(${DAYS[d][0]})`, gr); } };
    move(e);
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  }
  function wire() {
    $("#cpanel").addEventListener("click", (e) => {
      const t = e.target.closest("#cal-tabs button"); if (t) { K.view = t.dataset.v; panel(); main(); return; }
      const f = e.target.closest("[data-c]"); if (f) { const id = f.dataset.c; K.off.has(id) ? K.off.delete(id) : K.off.add(id); f.setAttribute("aria-pressed", String(!K.off.has(id))); $$(`.event[data-course="${id}"]`).forEach((ev) => ev.classList.toggle("dimf", K.off.has(id))); return; }
      const p = e.target.closest("[data-pick]"); if (p) { const d = p.dataset.day === "" ? null : +p.dataset.day; confirm(p.dataset.pick, d, p.dataset.label, p.getBoundingClientRect()); return; }
      const u = e.target.closest("[data-undo]"); if (u) { delete K.conf[u.dataset.undo]; store.set("cand", K.conf); panel(); main(); }
    });
    $("#cpanel").addEventListener("pointerdown", (e) => { const c = e.target.closest(".cand"); if (c) candDrag(c, e); });
    $("#cmain").addEventListener("click", (e) => { const ev = e.target.closest(".event"); if (ev) popover(ev); });
  }
  let shown = false;
  function onShow(o = {}) { if (o.view) K.view = o.view; if (!shown || o.view) { panel(); main(); shown = true; } else { panel(); if (K.view === "week") week(); } }
  wire();
  window.Cal = { onShow, K, reset: () => { K.conf = {}; store.del("cand"); shown = false; } };
})();
