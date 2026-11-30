/* today.js — 오늘: identity · needs-you · status strip (+fleet), inbox triage, rail, dark room (numerals + plan Gantt),
   takeover sheet (M6), morning drop (M1), check-off (M8). Gantt component is shared with 캘린더 (window.Gantt). */
(() => {
  "use strict";
  const { $, $$, anim, done, flip, roundedPath, svgEl, draw, setTicker, reelSwap, splitGlyphs, riseGlyphs, reduced, E, ms, sleep, esc, icon, store, toast, flyTo, bump, burst, tabsIndicator } = A;
  const C = D.course;

  // ---------------- state ----------------
  const Q = {
    login: { key: "login", chip: "지금 필요해요", title: "텍스트 분석 — 로그인이 필요해요",
      meta: "세션 만료 → 자동 로그인 1회 → 응답 없음 · <b>반복 시도 안 함</b>",
      why: "로그인을 이어받아야 <b>15:00 수업 공지</b>를 확인할 수 있어요 · 07:30부터 <b class='t-num' id='wait'>2:11</b> 대기",
      primary: "로그인 이어받기", go: "takeover" },
    loginAll: { key: "login", chip: "지금 필요해요", title: "학교 로그인 — 6과목 모두 멈춤",
      meta: "학교 세션 만료 → 자동 로그인 1회 → 응답 없음 · <b>반복 시도 안 함</b>",
      why: "이어받으면 멈춘 지점부터 다시 모아요 · 아래는 <b>12/02 21:40</b> 수집 기준 · <b class='t-num' id='wait'>2:11</b> 대기",
      primary: "로그인 이어받기", go: "takeover" },
    draft: { key: "draft", chip: "확인 필요", title: "8주차 복습 노트 — 확인을 기다려요",
      meta: "에이전트 초안 · 근거 6 · 07:32 작성",
      why: "꾹 눌러 <b>확인하고 저장</b>하면 확정돼요 · 확인 전에는 초안으로만 보여요",
      primary: "확인하러 가기", go: "notes:study" },
    cand: { key: "cand", chip: "날짜 확인", title: "쪽지시험 날짜 — 후보 2개",
      meta: "현대시 읽기 · 강의 영상에서만 나온 일정",
      why: "‘다음 주 금요일’이 <b>12/4</b>인지 <b>12/11</b>인지 골라 주세요",
      primary: "날짜 고르기", go: "calendar" },
  };
  const PRESET = {
    ready:   { st: { da: "ok", ta: "auth", fm: "fail", ec: "ok", po: "ok", wr: "ok" }, inbox: ["i1", "i2", "i3", "i4", "i5"], queue: ["login", "draft", "cand"], col: "4/6", wait: "2:11" },
    auth:    { st: { da: "auth", ta: "auth", fm: "auth", ec: "auth", po: "auth", wr: "auth" }, inbox: ["i1", "i2", "i5"], queue: ["loginAll", "draft", "cand"], col: "0/6", wait: "2:11", stale: true },
    resumed: { st: { da: "ok", ta: "ok", fm: "fail", ec: "ok", po: "ok", wr: "ok" }, inbox: ["i6", "i1", "i2", "i3", "i4", "i5"], queue: ["draft", "cand"], col: "5/6", wait: "2:13", resolved: true },
    empty:   { st: { da: "ok", ta: "ok", fm: "ok", ec: "ok", po: "ok", wr: "ok" }, inbox: [], queue: [], col: "6/6", wait: "0:00", resolved: true, allDone: true },
  };
  const ITEMS = Object.fromEntries([...D.INBOX, D.RESUMED_ITEM].map((i) => [i.id, i]));
  const S = { name: "ready", st: {}, inbox: [], queue: [], col: "4/6", wait: "2:11", filter: "all", course: null, sel: -1, picked: new Set(), fleet: false, todos: new Set(store.get("todos", [])) };

  function setState(name, o = {}) {
    const p = PRESET[name] || PRESET.ready;
    S.name = name; S.st = { ...p.st }; S.inbox = [...p.inbox]; S.queue = [...p.queue]; S.col = p.col; S.wait = p.wait; S.stale = !!p.stale; S.resolved = !!p.resolved; S.allDone = !!p.allDone;
    S.filter = "all"; S.course = null; S.sel = -1; S.picked.clear();
    const ck = $("#clock"); if (ck) ck.textContent = name === "resumed" || name === "empty" ? "09:43" : "09:41";
    renderAll();
    A.bus.dispatchEvent(new CustomEvent("state", { detail: name }));
  }

  // ---------------- band 1: identity ----------------
  function renderIdent() {
    const n = S.inbox.length, cancel = S.inbox.filter((id) => ITEMS[id].kind === "휴강").length;
    const t = $("#ident-title");
    if (S.stale) t.innerHTML = `새로 온 것 <span class="muted" style="margin-left:8px">모름</span><span class="sep">/</span><span>지난 수집 ${n}건</span>`;
    else if (!n) t.innerHTML = `새로 온 것&nbsp;<span class="tk" id="tk-n"></span>건<span class="sep">/</span><span>오늘 끝</span>`;
    else t.innerHTML = `새로 온&nbsp;<span class="tk" id="tk-n"></span>건<span class="sep">/</span>휴강 ${cancel}<span class="sep">/</span>마감 D-1`;
    const tk = $("#tk-n"); if (tk) setTicker(tk, String(n), false);
    const ok = Object.values(S.st).filter((s) => s === "ok").length;
    const unknown = D.COURSES.filter((c) => S.st[c.id] !== "ok").map((c) => `${c.name}(${D.STATUS[S.st[c.id]].word})`);
    $("#ident-sub").innerHTML = S.stale ? "오늘 07:30 수집 전이라 <b>12/02 21:40</b> 기준이에요 · 새 항목은 0이 아니라 <b>모름</b>"
      : unknown.length ? `6과목 중 <b>${ok}과목</b> 기준 · ${unknown.join(" · ")}은 <b>모름</b>` : "6과목 모두 확인했어요 · 한 과목이라도 못 읽으면 ‘모름’으로 적어요";
    const verdict = ok === 6 ? "완료" : ok === 0 ? "멈춤" : "부분 성공";
    $("#receipt").innerHTML = `<span class="t-cap">07:30 수집 · run 7f3a · 07:30:12–07:31:48</span>
      <span class="verdict">${verdict} <span class="big t-num" id="rc-col">${S.col}</span></span>
      <span class="ci-chip" title="과목별 결과"><span class="ci-dots">${D.COURSES.map((c) => `<b class="${S.st[c.id] === "ok" ? "" : S.st[c.id] === "fail" ? "fail" : S.st[c.id] === "auth" ? "wait" : "run"}" title="${c.name}"></b>`).join("")}</span>
      <span>${[[ok, "수집"], [Object.values(S.st).filter((s) => s === "auth").length, "인증 대기"], [Object.values(S.st).filter((s) => s === "fail").length, "실패"]].filter(([n], i) => i === 0 || n).map(([n, l]) => n + " " + l).join(" · ")}</span></span>`;
  }

  // ---------------- band 2: needs-you ----------------
  function needsHTML(q, more) {
    return `<section class="needs" id="needs" aria-live="polite" data-key="${q.key}">
      <div style="min-width:0">
        <div class="needs-top"><span class="tag need needs-chip"><span class="pulse"></span>${q.chip}</span><span class="t-cap">${q.meta}</span></div>
        <h1 class="t-hero" id="needs-title">${esc(q.title)}</h1>
        <p class="needs-why">${q.why}</p>
      </div>
      <div class="needs-act">
        <div class="row1"><button class="btn" type="button" id="needs-go" data-go="${q.go}">${q.primary} <span class="arr">${icon("arrow")}</span></button><button class="btn btn-ghost" type="button" id="needs-later">접기</button></div>
        ${more ? `<button class="needs-more" type="button" data-apanel>+<span class="n">${more}</span> 확인할 것 · ${S.queue.slice(1).map((k) => Q[k].chip).join(", ")}</button>` : `<span class="needs-more">이게 마지막이에요</span>`}
      </div>
    </section>`;
  }
  function renderNeeds() {
    const slot = $("#needs-slot");
    const n = S.queue.length;
    $("#need-n").textContent = n; $("#need-pill").dataset.n = n;
    $("#acct").dataset.session = S.queue.some((k) => Q[k].key === "login") ? "wait" : "ok";
    $("#acct-sub").textContent = S.queue.some((k) => Q[k].key === "login") ? "연결 · 세션 이어받기 필요" : "연결 · 세션 유효";
    if (!n) { slot.innerHTML = ""; return; }
    const q = Q[S.queue[0]];
    if (S.needsFolded) {
      slot.innerHTML = `<button class="needs-pill" type="button" id="needs-unfold"><span class="tag need">${q.chip}</span>${esc(q.title)}<span class="btn btn-xs">${q.primary}</span></button>`;
      $("#needs-unfold").onclick = () => foldNeeds(false);
      return;
    }
    slot.innerHTML = needsHTML(q, n - 1);
    wireNeeds();
  }
  function wireNeeds() {
    const go = $("#needs-go"); if (!go) return;
    go.onclick = (e) => { const g = go.dataset.go; if (g === "takeover") openTakeover(go); else Shell.go(g); };
    $("#needs-later").onclick = () => foldNeeds(true);
  }
  function foldNeeds(fold) {
    const apply = () => { S.needsFolded = fold; renderNeeds(); };
    vtLocal(apply);
  }
  // element-level morph without moving the whole page (the viewport group is switched off for this transition)
  function vtLocal(apply) {
    if (!document.startViewTransition || reduced()) { apply(); return Promise.resolve(); }
    document.documentElement.classList.add("vt-local");
    const vt = document.startViewTransition(apply);
    return vt.finished.catch(() => {}).finally(() => document.documentElement.classList.remove("vt-local"));
  }
  function tickWait() { const w = $("#wait"); if (w) w.textContent = S.wait; }

  // ---------------- band 3: status strip / fleet ----------------
  const SUBS = [
    { id: "s-ta", parent: "ta", name: "로그인 이어받기", model: "smartID · 서버 브라우저", status: "wait", word: "필요해요", t: "2:11 대기", btn: "이어받기" },
    { id: "s-fm", parent: "fm", name: "본문 다시 읽기", model: "10:00 자동 재시도 예약", status: "", word: "예약됨", t: "본문 단계 실패" },
    { id: "s-ec1", parent: "ec", name: "전사 · 8주차 영상", model: "52:10 · 핵심 구간 6", status: "done", word: "완료", t: "2분 11초 · $0.05" },
    { id: "s-ec2", parent: "ec", name: "복습 노트 초안", model: "근거 6 · 확인 필요", status: "lit", word: "확인 필요", t: "07:32 · $0.03" },
  ];
  function chipHTML(c) {
    const st = D.STATUS[S.st[c.id]];
    const tt = S.st[c.id] === "ok" && c.tResumed ? c.tResumed : c.t;
    const cap = S.st[c.id] === "ok" ? `${tt.slice(0, 5)} · 새 ${c.newN}` : S.st[c.id] === "auth" ? "로그인 필요" : S.st[c.id] === "fail" ? "본문 단계 · 모름" : S.st[c.id] === "run" ? "본문 읽는 중" : "서버 확인 중";
    const pipe = S.st[c.id] === "ok" ? ["d", "d", "d", "d"] : S.st[c.id] === "run" ? ["d", "d", "run", ""] : c.pipe;
    return `<button class="cchip" type="button" role="listitem" data-course="${c.id}" aria-label="${c.name} ${st.word}">
      <span class="sw sw-${c.sw}"></span><span class="nm">${c.name}</span>
      <span class="st"><span class="tag ${st.cls}">${S.st[c.id] === "run" || S.st[c.id] === "check" ? `<svg class="ico spin" style="width:11px;height:11px"><use href="#i-refresh"/></svg>` : icon(st.icon)}${st.word}</span><span class="t-cap">${cap}</span></span>
      <span class="xtra"><span class="pipe4">${pipe.map((p) => p === "run" ? `<span class="belt"></span>` : `<i class="${p}"></i>`).join("")}</span><span>${S.st[c.id] === "ok" ? `새 <b>${c.newN}</b>` : "<b>모름</b>"}</span><span class="sp"></span><span>${tt}</span><span>${c.cost}</span></span>
    </button>`;
  }
  function renderStrip() {
    const strip = $("#strip");
    const ok = Object.values(S.st).filter((s) => s === "ok").length;
    strip.innerHTML = `<article class="agent-card parent-card" id="parent-card">
        <h4>07:30 수집 <span class="status ${S.queue.some((k) => Q[k].key === "login") ? "wait" : ok === 6 ? "done" : ""}">${S.queue.some((k) => Q[k].key === "login") ? "필요해요 1" : ok === 6 ? "완료" : "부분 성공"}</span></h4>
        <p class="model">run 7f3a · 과목 워커 6 · 하위 4</p>
        <p class="task">6과목을 병렬로 읽고, 제목이 아니라 본문으로 새 것을 판정해요. 못 읽은 과목은 ‘모름’으로 남겨요.</p>
        <div class="foot"><span><b>${ok}/6</b> 수집 · 1분 36초</span><span><b>$0.22</b> · 한도 $5.00</span></div>
      </article>
      ${D.COURSES.map(chipHTML).join("")}
      <div class="strip-sum"><span class="t-cap muted">과목에 올리면 줄이 이어져요</span><button class="btn btn-ghost btn-sm" type="button" data-expand-fleet>${icon("fleet")}펼치기 <kbd>F</kbd></button></div>`;
    $("#fleet-meta").innerHTML = `run 7f3a · <b>${ok}/6</b> 수집 · 과목 워커 6 · 하위 4 · $0.22`;
    if (S.fleet) layoutFleet(false);
  }
  function hoverChip(id, on) {
    $$(".cchip").forEach((c) => { c.classList.toggle("hot", on && c.dataset.course === id); c.classList.toggle("dim", on && c.dataset.course !== id && !S.fleet); });
    $$("#inbox .row").forEach((r) => r.classList.toggle("dim", on && r.dataset.course !== id));
    drawWire(on ? id : null);
  }
  // connector from a chip to its inbox rows (critique #4; liked ref: fleet parent→child lines)
  let wireTimer = 0;
  function drawWire(id) {
    const svg = $("#wire-layer"); svg.innerHTML = ""; $$(".more-pill").forEach((p) => p.remove());
    if (!id || S.fleet || !$("#v-today").classList.contains("on")) return;
    const chip = $(`.cchip[data-course="${id}"]`); if (!chip) return;
    const rows = $$(`#inbox .row[data-course="${id}"]`);
    const cr = chip.getBoundingClientRect();
    const sx = cr.left + 18, sy = cr.bottom;
    svgEl("circle", { cx: sx, cy: sy, r: 3.5 }, svg);
    const vh = innerHeight;
    if (!rows.length) {
      const p = svgEl("path", { d: roundedPath([[sx, sy], [sx, sy + 26]]) }, svg); draw(p, { dur: 200 });
      const pill = document.createElement("div"); pill.className = "more-pill"; pill.style.left = sx - 12 + "px"; pill.style.top = sy + 30 + "px";
      pill.textContent = S.st[id] === "ok" ? "새 항목 0건" : "모름 · " + D.STATUS[S.st[id]].word; document.body.append(pill);
      return;
    }
    const visible = rows.filter((r) => r.getBoundingClientRect().top < vh - 40);
    const ib = $("#inbox").getBoundingClientRect();
    const tx = ib.left - 14;
    if (!visible.length) {
      const y2 = vh - 64;
      const p = svgEl("path", { d: roundedPath([[sx, sy], [sx, sy + 18], [tx, sy + 18], [tx, y2]]) }, svg); draw(p, { dur: 240 });
      const pill = document.createElement("button"); pill.className = "more-pill"; pill.type = "button"; pill.style.left = tx - 20 + "px"; pill.style.top = y2 + "px";
      pill.innerHTML = `↓ ${rows.length}건`; pill.onclick = () => { rows[0].scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" }); };
      document.body.append(pill);
      return;
    }
    visible.forEach((r, i) => {
      const rr = r.getBoundingClientRect(), y = rr.top + 26;
      const p = svgEl("path", { d: roundedPath([[sx, sy], [sx, sy + 14 + i * 0], [tx, sy + 14], [tx, y], [ib.left + 2, y]], 10) }, svg);
      draw(p, { dur: 240, delay: i * 40 });
      const c = svgEl("circle", { cx: ib.left + 2, cy: y, r: 3.5 }, svg);
      if (!reduced()) c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, delay: 200 + i * 40, fill: "both" });
    });
  }
  function wireStrip() {
    const strip = $("#strip");
    strip.addEventListener("pointerover", (e) => { const c = e.target.closest(".cchip"); if (c) { clearTimeout(wireTimer); hoverChip(c.dataset.course, true); } });
    strip.addEventListener("pointerout", (e) => { const c = e.target.closest(".cchip"); if (c && !c.contains(e.relatedTarget)) { wireTimer = setTimeout(() => hoverChip(null, false), 60); } });
    strip.addEventListener("focusin", (e) => { const c = e.target.closest(".cchip"); if (c) hoverChip(c.dataset.course, true); });
    strip.addEventListener("focusout", () => hoverChip(null, false));
    strip.addEventListener("click", (e) => {
      const c = e.target.closest(".cchip");
      if (c) { if (S.fleet) { if (S.st[c.dataset.course] === "auth") openTakeover(c); return; } S.course = S.course === c.dataset.course ? null : c.dataset.course; renderInbox(true); $$(".cchip").forEach((x) => x.classList.toggle("filt", x.dataset.course === S.course)); return; }
    });
    addEventListener("scroll", () => { if ($("#wire-layer").childElementCount) { const h = $(".cchip.hot"); drawWire(h ? h.dataset.course : null); } }, { passive: true });
  }
  // FLIP the chips into the fleet tree (and back)
  function layoutFleet(withWires = true) {
    const strip = $("#strip");
    $$(".subw", strip).forEach((s) => s.remove());
    const chips = $$(".cchip", strip);
    chips.forEach((c, i) => { c.style.gridRow = S.fleet ? String(i + 1) : ""; c.style.gridColumn = S.fleet ? "2" : ""; c.classList.toggle("lit", false); });
    if (!S.fleet) return;
    const rowOf = Object.fromEntries(D.COURSES.map((c, i) => [c.id, i + 1]));
    const used = {};
    SUBS.forEach((s) => {
      let r = rowOf[s.parent]; while (used[r]) r++; used[r] = 1;
      const el = document.createElement("article"); el.className = "agent-card subw" + (s.status === "lit" ? " lit-card" : ""); el.dataset.parent = s.parent;
      el.style.gridColumn = "3"; el.style.gridRow = String(r); el.style.padding = "10px 12px";
      if (s.status === "lit") { el.style.background = "var(--lime)"; el.style.color = "var(--lime-ink)"; el.style.boxShadow = "none"; }
      el.innerHTML = `<h4 style="font-size:13px">${s.name}<span class="status ${s.status === "lit" ? "" : s.status}" ${s.status === "lit" ? 'style="background:var(--lime-ink);color:var(--lime)"' : ""}>${s.word}</span></h4>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px;${s.status === "lit" ? "color:rgba(13,14,16,.7)" : "color:var(--room-muted)"}"><span>${s.model}</span><span class="t-num">${s.t}</span>${s.btn ? `<button class="btn btn-xs" type="button" style="background:var(--room-ink);color:var(--room)" data-sub-takeover>${s.btn}</button>` : ""}</div>`;
      strip.append(el);
    });
    $$("[data-sub-takeover]", strip).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); openTakeover(b); }));
    if (withWires) requestAnimationFrame(() => drawFleetWires(true));
  }
  function drawFleetWires(animate) {
    const svg = $("#fleet-wires"); svg.innerHTML = "";
    if (!S.fleet) return;
    const wrap = $("#strip-wrap").getBoundingClientRect();
    const P = $("#parent-card").getBoundingClientRect();
    const px = P.right - wrap.left, py = P.top + P.height / 2 - wrap.top, trunk = px + 26;
    svgEl("circle", { cx: px, cy: py, r: 3.5 }, svg);
    $$("#strip .cchip").forEach((c, i) => {
      const r = c.getBoundingClientRect(), y = r.top + r.height / 2 - wrap.top, x = r.left - wrap.left;
      const p = svgEl("path", { d: roundedPath([[px, py], [trunk, py], [trunk, y], [x, y]], 10), class: S.st[c.dataset.course] === "auth" ? "need" : "" }, svg);
      if (animate) draw(p, { dur: 320, delay: 120 + i * 40 });
    });
    $$("#strip .subw").forEach((s, i) => {
      const parent = $(`#strip .cchip[data-course="${s.dataset.parent}"]`); if (!parent) return;
      const a = parent.getBoundingClientRect(), b = s.getBoundingClientRect();
      const x1 = a.right - wrap.left, y1 = a.top + a.height / 2 - wrap.top, x2 = b.left - wrap.left, y2 = b.top + b.height / 2 - wrap.top, mx = (x1 + x2) / 2;
      const p = svgEl("path", { d: roundedPath([[x1, y1], [mx, y1], [mx, y2], [x2, y2]], 10), class: s.dataset.parent === "ta" ? "need" : "" }, svg);
      svgEl("circle", { cx: x1, cy: y1, r: 3 }, svg);
      if (animate) draw(p, { dur: 320, delay: 380 + i * 50 });
    });
  }
  async function toggleFleet(on = !S.fleet) {
    if (on === S.fleet) return;
    const wrap = $("#strip-wrap"), chips = $$("#strip .cchip");
    hoverChip(null, false);
    if (on && wrap.getBoundingClientRect().top > innerHeight * 0.6) wrap.scrollIntoView({ block: "start", behavior: "auto" });
    const moving = flip(chips, () => { S.fleet = on; wrap.classList.toggle("fleet", on); layoutFleet(false); }, { dur: 420, stagger: 30 });
    if (on && !reduced()) {
      // the lights go down while the chips travel: background, parent and sub-workers enter together with the FLIP
      anim(wrap, [{ backgroundColor: "rgba(13,14,16,0)" }, { backgroundColor: getComputedStyle(wrap).backgroundColor }], { dur: 300, ease: "linear", fill: "none" });
      anim($("#parent-card"), [{ opacity: 0, transform: "translateX(-12px)" }, { opacity: 1, transform: "none" }], { dur: 280, delay: 80 });
      $$("#strip .subw").forEach((s, i) => anim(s, [{ opacity: 0, transform: "translateX(-10px)" }, { opacity: 1, transform: "none" }], { dur: 280, delay: 300 + i * 50 }));
      anim($(".fleet-head"), [{ opacity: 0 }, { opacity: 1 }], { dur: 200 });
    }
    if (!on) $("#fleet-wires").innerHTML = "";
    await moving;
    if (on) drawFleetWires(true);
  }

  // ---------------- inbox ----------------
  const TABS = [["all", "전체"], ["공지", "공지"], ["마감", "마감"], ["영상에서만", "영상"], ["복습", "복습"]];
  function visibleItems() {
    return S.inbox.map((id) => ITEMS[id]).filter((it) => (S.filter === "all" || it.kind === S.filter || (S.filter === "공지" && it.kind === "휴강")) && (!S.course || it.course === S.course));
  }
  function rowHTML(it) {
    const c = C(it.course);
    return `<article class="row" role="listitem" tabindex="-1" data-id="${it.id}" data-course="${it.course}">
      <span class="rule-c sw-${c.sw}"></span>
      <div style="min-width:0">
        <div class="r-top">${it.fresh ? `<span class="tag agent">새로</span>` : ""}<span class="tag ${D.KINDS[it.kind]}">${it.kind}</span><span class="t-cap crs">${c.name}</span><span class="t-cap">· ${it.time}</span></div>
        <h3 class="t-title">${esc(it.title)}</h3>
        <p class="sum"><span class="drv" title="에이전트가 본문에서 요약"><i></i>파생 · 근거 1</span>${esc(it.sum)}</p>
        <p class="src">원문 · <b>${esc(it.src)}</b> · <span class="ok-mark">본문 확인</span><span aria-hidden="true">·</span><button class="t-cap exp-btn" type="button" data-exp>원문 보기</button></p>
        <div class="exp"><div><p class="quote">${it.quote}</p>${it.why ? `<p class="t-cap muted" style="margin:8px 0 0">${esc(it.why)}</p>` : ""}</div></div>
        ${it.act ? `<div class="inline-act"><button class="btn btn-ghost btn-sm" type="button" data-inline="${it.act[1] || ""}">${esc(it.act[0])}</button></div>` : ""}
      </div>
      <div class="r-act">
        ${it.dday ? `<span class="dd t-num">${it.dday}</span>` : "<span></span>"}
        <div class="acts">
          <button class="act-b" type="button" data-act="board" title="보드에 올리기">${icon("board")}보드 <kbd>B</kbd></button>
          <button class="act-b" type="button" data-act="note" title="노트에 담기">${icon("note")}노트 <kbd>N</kbd></button>
          <button class="act-b" type="button" data-act="seen" title="봤어요">${icon("check")}<kbd>⌫</kbd></button>
        </div>
      </div>
    </article>`;
  }
  function renderInbox(animateRows) {
    const tabs = $("#inbox-tabs");
    tabs.innerHTML = TABS.map(([k, l]) => `<button type="button" role="tab" aria-selected="${S.filter === k}" data-f="${k}">${l}<span class="n">${k === "all" ? S.inbox.length : S.inbox.filter((id) => ITEMS[id].kind === k || (k === "공지" && ITEMS[id].kind === "휴강")).length}</span></button>`).join("");
    requestAnimationFrame(() => tabsIndicator(tabs));
    const box = $("#inbox");
    const items = visibleItems();
    let html = items.map(rowHTML).join("");
    if (!S.inbox.length) html = `<div class="done-state"><span class="t-hero">오늘 끝</span><p>새로 온 것을 모두 정리했어요. 다음 수집은 내일 07:30이에요.</p><button class="btn btn-ghost btn-sm" type="button" onclick="Shell.go('board')">보드 열기</button></div>`;
    else if (!items.length) html = `<div class="done-state"><p>${S.course ? C(S.course).name + "에서 " : ""}이 필터에 맞는 새 항목이 없어요.</p><button class="btn btn-ghost btn-sm" type="button" id="clear-filter">필터 지우기</button></div>`;
    const unknown = D.COURSES.filter((c) => S.st[c.id] !== "ok");
    if (S.inbox.length && unknown.length) html += `<div class="unknown">${icon("eye")}<span>이 목록에 없는 과목 · ${unknown.map((c) => `<b>${c.name}</b> ${D.STATUS[S.st[c.id]].word}`).join(" · ")} → 새 항목은 <b>모름</b></span><span class="sp"></span>${unknown.some((c) => S.st[c.id] === "fail") ? `<button class="btn btn-ghost btn-sm" type="button" id="retry-fm">${icon("refresh")}금융시장론만 다시</button>` : ""}</div>`;
    box.innerHTML = html;
    const cf = $("#clear-filter"); if (cf) cf.onclick = () => { S.course = null; S.filter = "all"; $$(".cchip").forEach((x) => x.classList.remove("filt")); renderInbox(true); };
    const rf = $("#retry-fm"); if (rf) rf.onclick = retryFm;
    $("#nav-cnt").textContent = S.inbox.length; $("#tab-cnt").textContent = S.inbox.length;
    $("#nav-cnt").style.display = S.inbox.length ? "" : "none";
    if (S.sel >= items.length) S.sel = items.length - 1;
    markSel(false);
    if (animateRows && !reduced()) $$(".row", box).forEach((r, i) => anim(r, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { dur: 280, delay: i * 30 }));
    wireSwipe();
  }
  function markSel(scroll = true) {
    const rows = $$("#inbox .row");
    rows.forEach((r, i) => r.classList.toggle("sel", i === S.sel));
    if (scroll && rows[S.sel]) { rows[S.sel].focus({ preventScroll: true }); rows[S.sel].scrollIntoView({ block: "nearest", behavior: reduced() ? "auto" : "smooth" }); }
  }
  async function removeRow(row, how) {
    const id = row.dataset.id, idx = S.inbox.indexOf(id);
    if (idx < 0) return;
    const r = row.getBoundingClientRect();
    const dest = how === "board" ? $('.nav-item[data-view="board"]') : how === "note" ? $('.nav-item[data-view="notes"]') : null;
    const m = innerWidth <= 760; const mdest = how === "board" ? $('#tabbar a[data-view="board"]') : how === "note" ? $('#tabbar a[data-view="notes"]') : null;
    row.classList.add("leaving");
    const it = ITEMS[id], c = C(it.course);
    if (dest || mdest) flyTo({ left: r.left + 40, top: r.top + 14 }, `<span class="tag ${D.KINDS[it.kind]}">${it.kind}</span>${esc(it.title.slice(0, 18))}…`, m ? mdest : dest, { bump: true });
    if (!reduced()) await done(anim(row, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: how === "seen" ? "translateX(-24px)" : "translateX(24px)" }], { dur: 200, ease: E.in }));
    const siblings = $$("#inbox .row, #inbox .unknown").filter((x) => x !== row);
    await flip(siblings, () => { row.remove(); S.inbox.splice(idx, 1); }, { dur: 280, stagger: 20 });
    renderInbox(false); renderIdent();
    if (how === "board") { const adds = store.get("boardAdds", []); if (!adds.includes(id)) adds.push(id); store.set("boardAdds", adds); A.bus.dispatchEvent(new CustomEvent("board-add", { detail: id })); }
    if (how === "note") { const adds = store.get("noteAdds", []); if (!adds.includes(id)) adds.push(id); store.set("noteAdds", adds); A.bus.dispatchEvent(new CustomEvent("note-add", { detail: id })); }
    const label = how === "board" ? "보드 ‘기말 지도’에 올렸어요" : how === "note" ? "노트 ‘8주차 · 탄력성’에 담았어요" : "봤어요로 정리했어요";
    toast(`<span class="ok">${icon("check")}</span>${label}`, { undo: () => { S.inbox.splice(Math.min(idx, S.inbox.length), 0, id); renderInbox(true); renderIdent(); } });
    if (!S.inbox.length) { renderInbox(true); }
  }
  function wireInbox() {
    $("#inbox-tabs").addEventListener("click", (e) => { const b = e.target.closest("button[data-f]"); if (!b) return; S.filter = b.dataset.f; renderInbox(true); });
    $("#inbox").addEventListener("click", (e) => {
      const row = e.target.closest(".row"); if (!row) return;
      const rows = $$("#inbox .row"); S.sel = rows.indexOf(row);
      const act = e.target.closest("[data-act]");
      if (act) { e.stopPropagation(); removeRow(row, act.dataset.act); return; }
      if (e.target.closest("[data-exp]")) { row.classList.toggle("open"); return; }
      const inl = e.target.closest("[data-inline]");
      if (inl) { const g = inl.dataset.inline; if (g) Shell.go(g); else toast(`${icon("link")}LMS 과제 페이지는 학교 사이트에서 열려요 · 제출은 거기서 직접`); return; }
      markSel(false);
    });
  }
  // phone: swipe right → 보드, left → 봤어요
  function wireSwipe() {
    if (innerWidth > 760) return;
    $$("#inbox .row").forEach((row) => {
      let x0 = 0, y0 = 0, dx = 0, on = false, locked = false;
      row.onpointerdown = (e) => { if (e.pointerType === "mouse") return; x0 = e.clientX; y0 = e.clientY; dx = 0; on = true; locked = false; };
      row.onpointermove = (e) => { if (!on) return; dx = e.clientX - x0; const dy = e.clientY - y0;
        if (!locked && Math.abs(dy) > Math.abs(dx)) { on = false; return; }
        if (Math.abs(dx) > 8) { locked = true; row.setPointerCapture(e.pointerId); row.style.transform = `translateX(${dx}px)`; row.style.background = dx > 0 ? "var(--lime-soft)" : "var(--field)"; } };
      row.onpointerup = () => { if (!on) return; on = false; row.style.background = "";
        if (dx > 90) removeRow(row, "board"); else if (dx < -90) removeRow(row, "seen");
        else if (locked) row.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], { duration: ms("--spring-snap-dur"), easing: E.snap }).finished.then(() => (row.style.transform = "")); };
      row.onpointercancel = () => { on = false; row.style.transform = ""; row.style.background = ""; };
    });
  }
  function onKey(e) {
    if (!$("#v-today").classList.contains("on")) return;
    if (e.target.closest("input, textarea, [contenteditable='true']") || e.metaKey || e.ctrlKey || e.altKey) return;
    const rows = $$("#inbox .row");
    const k = e.key.toLowerCase();
    if (k === "f") { e.preventDefault(); toggleFleet(); return; }
    if (!rows.length) return;
    if (k === "j" || e.key === "ArrowDown" && S.sel >= 0) { e.preventDefault(); S.sel = Math.min(rows.length - 1, S.sel + 1); markSel(); }
    else if (k === "k" || e.key === "ArrowUp" && S.sel >= 0) { e.preventDefault(); S.sel = Math.max(0, S.sel - 1); markSel(); }
    else if (S.sel < 0) return;
    else if (k === "x") { const r = rows[S.sel]; r.classList.toggle("picked"); r.querySelector(".pick") || r.insertAdjacentHTML("afterbegin", `<span class="pick"></span>`); r.querySelector(".pick").style.display = r.classList.contains("picked") ? "block" : ""; }
    else if (k === "b") removeRow(rows[S.sel], "board");
    else if (k === "n") removeRow(rows[S.sel], "note");
    else if (k === "e") rows[S.sel].classList.toggle("open");
    else if (k === "c") { const it = ITEMS[rows[S.sel].dataset.id]; if (it.act && it.act[1]) Shell.go(it.act[1]); }
    else if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); removeRow(rows[S.sel], "seen"); }
  }

  // ---------------- rail ----------------
  function renderRail() {
    const tl = $("#tl"), H0 = 9, H1 = 17, H = 300 / (H1 - H0);
    let h = "";
    for (let t = H0; t <= H1; t++) h += `<span class="hr" style="top:${(t - H0) * H}px">${String(t).padStart(2, "0")}</span><span class="hl" style="top:${(t - H0) * H}px"></span>`;
    D.TODAY_CLASSES.forEach((ev) => {
      const c = C(ev.course), auth = ev.auth && S.st.ta !== "ok";
      h += `<div class="ev ${ev.cancel ? "cancel" : "sw-" + c.sw}" style="top:${(ev.s - H0) * H + 2}px;height:${(ev.e - ev.s) * H - 4}px"><b>${ev.title}</b><small>${ev.note.replace("오늘 소식 모름", auth ? "오늘 소식 모름" : "정보관 304로 변경")}</small>${ev.cancel ? `<span class="tag k-cancel">휴강</span>` : auth ? `<span class="tag need">${icon("lock")}인증 대기</span>` : ""}</div>`;
    });
    h += `<div class="now" style="top:${(9 + 41 / 60 - H0) * H}px"><span>09:41</span></div>`;
    tl.innerHTML = h;
    $("#dl").innerHTML = D.DEADLINES.map((d) => { const note = d.course === "ta" ? (S.st.ta === "ok" ? "12/03 공지 본문에서 확인 · 변동 없음" : "12/02 수집 기준 · 오늘 갱신 못 함") : d.note;
      return `<div class="dl-row ${d.far ? "far" : ""}"><span class="dn t-num">${d.dn}</span><div><b>${d.title} <span class="t-cap muted" style="font-weight:500">· ${C(d.course).name}</span></b><small>${d.when} · ${note}</small></div></div>`; }).join("");
    renderTodos();
  }
  function renderTodos() {
    const open = D.TODOS.filter((t) => !S.todos.has(t.id)), fin = D.TODOS.filter((t) => S.todos.has(t.id));
    $("#todos").innerHTML = open.map((t) => `<div class="todo" role="checkbox" aria-checked="false" tabindex="0" data-id="${t.id}"><span class="box"><svg viewBox="0 0 16 16"><path class="ck" d="m3.2 8.4 3 3 6.6-6.8"/></svg></span><span class="lbl">${esc(t.text)}</span></div>`).join("") || `<p class="t-cap muted" style="margin:4px 0">다 했어요.</p>`;
    $("#done-list").innerHTML = fin.length ? `끝낸 것 <b class="t-num" id="fin-n">${fin.length}</b> · ${fin.map((t) => esc(t.text)).join(", ")} <button type="button" class="t-cap" id="todo-reset" style="color:var(--ink);font-weight:700;margin-left:6px">되돌리기</button>` : "";
    $("#todo-count").innerHTML = `<span class="t-num">${open.length}</span>개 남음`;
    const rs = $("#todo-reset"); if (rs) rs.onclick = () => { S.todos.clear(); store.set("todos", []); renderTodos(); };
  }
  let checks = [];
  async function checkTodo(row) {
    const id = row.dataset.id; if (S.todos.has(id)) return;
    row.classList.add("checked"); row.setAttribute("aria-checked", "true");
    const box = $(".box", row), r = box.getBoundingClientRect();
    const now = performance.now(); checks = checks.filter((t) => now - t < 10000); checks.push(now);
    if (!reduced()) {
      anim(box, [{ transform: "scale(.82)" }, { transform: "scale(1)" }], { dur: ms("--spring-success-dur"), ease: E.success });
      const ck = $(".ck", box); ck.setAttribute("pathLength", "1"); ck.style.strokeDasharray = "1"; anim(ck, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { dur: 180, delay: 40 });
      if (checks.length < 3) burst(r.left + r.width / 2, r.top + r.height / 2);
      await sleep(560);
      await done(anim(row, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(12px)" }], { dur: 200, ease: E.in }));
    }
    S.todos.add(id); store.set("todos", [...S.todos]);
    const sib = $$("#todos .todo").filter((x) => x !== row);
    await flip(sib, () => { row.remove(); }, { dur: 280, stagger: 20 });
    renderTodos();
    toast(`<span class="ok">${icon("check")}</span>끝낸 것으로 옮겼어요`, { undo: () => { S.todos.delete(id); store.set("todos", [...S.todos]); renderTodos(); } });
  }

  // ---------------- dark room: numerals + plan Gantt ----------------
  function renderRoom() {
    $("#n-wait").textContent = S.wait; $("#n-col").textContent = S.col;
    $("#n-wait-cap").innerHTML = S.resolved ? (S.allDone ? "로그인 대기 · <b>없음</b>" : "로그인 대기 · <b>해결됨 09:43</b>") : S.stale ? "로그인 대기 · <b>학교 로그인 · 6과목</b>" : "로그인 대기 · <b>텍스트 분석</b>";
    const ok = Object.values(S.st).filter((s) => s === "ok").length;
    $("#n-col-cap").innerHTML = `수집 · <b>${ok === 6 ? "완료" : ok === 0 ? "멈춤" : "부분 성공"}</b>`;
  }
  let numsPlayed = false;
  function slamNums() {
    if (numsPlayed || reduced()) return; numsPlayed = true;
    $$("#nums .t-num-xl").forEach((n, i) => anim(n, [{ transform: "translateY(105%)" }, { transform: "none" }], { dur: 620, delay: i * 60, ease: E.settle }));
  }

  // ---------------- takeover sheet (M6) ----------------
  function openTakeover(origin) {
    const host = $("#overlays");
    const all = S.name === "auth";
    host.innerHTML = `<div class="sheet-wrap" id="tko" role="dialog" aria-modal="true" aria-labelledby="tko-t">
      <div class="sheet-scrim" data-close></div>
      <div class="sheet" id="tko-sheet">
        <div class="sh-head"><div><span class="tag need">로그인 이어받기</span><h2 class="t-section" id="tko-t">${all ? "학교 로그인 · 6과목" : "텍스트 분석 · 학교 로그인"}</h2>
          <p class="t-cap muted" style="margin:6px 0 0">에이전트가 연 서버 브라우저를 그대로 넘겨받아요. 로그인만 하면 멈춘 지점부터 이어서 모아요.</p></div>
          <button class="ibtn" type="button" data-close aria-label="닫기 (멈춘 수집은 그대로 기다려요)">${icon("x")}</button></div>
        <div class="browser">
          <div class="br-bar"><span class="dots"><i></i><i></i><i></i></span><span class="url">${icon("lock")}학교 통합 로그인 · 서버 브라우저</span><span>남은 시간 <span class="exp t-num" id="tko-exp">4:59</span></span></div>
          <div class="br-view"><div><div class="br-mock"><div class="ln" style="width:46%"></div><div class="fld">학번</div><div class="fld">비밀번호</div><div class="bt"></div><div class="ln" style="width:70%"></div></div>
            <p class="br-cap">실제로는 학교 로그인 화면이 이 자리에 그대로 떠요 · 화면 전송 중</p></div></div>
        </div>
        <div class="sh-note">${icon("shield")}입력은 학교 사이트로만 가요 · LMS-BOT은 입력값을 기록하지 않아요</div>
        <div class="sh-steps" id="tko-steps"><span class="st on" data-s="0">1 이어받기</span><span class="ar">→</span><span class="st" data-s="1">2 확인 중</span><span class="ar">→</span><span class="st" data-s="2">3 재개됨</span></div>
        <div class="sh-foot"><span class="probe t-cap muted" id="tko-probe">닫아도 멈춘 수집은 그대로 기다려요 · 만료되면 브라우저만 닫혀요</span><span class="sp"></span>
          <button class="btn btn-ghost" type="button" data-close>나중에</button><button class="btn" type="button" id="tko-done">로그인 끝났어요 <span class="arr">${icon("arrow")}</span></button></div>
      </div></div>`;
    const wrap = $("#tko"), sheet = $("#tko-sheet"), scrim = $(".sheet-scrim", wrap);
    if (reduced()) anim(sheet, [{ opacity: 0 }, { opacity: 1 }], { dur: 120 });
    else {
      const o = origin && origin.getBoundingClientRect(), s = sheet.getBoundingClientRect();
      const ox = o ? o.left + o.width / 2 - s.left : s.width / 2, oy = o ? o.top + o.height / 2 - s.top : s.height / 2;
      sheet.style.transformOrigin = `${ox}px ${oy}px`;
      anim(sheet, [{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "none" }], { dur: ms("--m-panel"), ease: E.sheet });
      anim(scrim, [{ opacity: 0 }, { opacity: 1 }], { dur: 200, ease: "linear" });
    }
    let sec = 299; const iv = setInterval(() => { sec--; const e = $("#tko-exp"); if (e) e.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`; if (sec <= 0) clearInterval(iv); }, 1000);
    const close = async () => { clearInterval(iv); document.removeEventListener("keydown", onEsc);
      if (!reduced()) { anim(scrim, [{ opacity: 1 }, { opacity: 0 }], { dur: 180 }); await done(anim(sheet, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.98)" }], { dur: 245, ease: E.in })); }
      host.innerHTML = ""; origin && origin.focus && origin.focus({ preventScroll: true }); };
    const onEsc = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onEsc);
    $$("[data-close]", wrap).forEach((b) => (b.onclick = close));
    $("#tko-done").focus({ preventScroll: true });
    $("#tko-done").onclick = async () => {
      const btn = $("#tko-done"); btn.disabled = true;
      const steps = $$("#tko-steps .st");
      steps[0].className = "st done"; steps[0].innerHTML = `${icon("check")}이어받기`; steps[1].className = "st on";
      $("#tko-probe").innerHTML = `<span class="probe"><span style="color:var(--ok)">${icon("check")}LMS</span><span>${`<svg class="ico spin"><use href="#i-refresh"/></svg>`}Canvas 확인 중…</span></span>`;
      btn.innerHTML = "서버에서 확인 중…";
      // the UI 'done' is not proof: an independent server probe decides
      setChip(all ? null : "ta", "check");
      await sleep(reduced() ? 300 : 1300);
      $("#tko-probe").innerHTML = `<span class="probe"><span style="color:var(--ok)">${icon("check")}LMS</span><span style="color:var(--ok)">${icon("check")}Canvas</span></span>`;
      steps[1].className = "st done"; steps[1].innerHTML = `${icon("check")}확인 중`; steps[2].className = "st on"; steps[2].innerHTML = `${icon("check")}재개됨`;
      await sleep(reduced() ? 200 : 520);
      await close();
      resumeFlow(all);
    };
  }
  function setChip(id, st) {
    const ids = id ? [id] : D.COURSES.map((c) => c.id);
    ids.forEach((cid) => {
      S.st[cid] = st;
      const old = $(`.cchip[data-course="${cid}"]`); if (!old) return;
      const tmp = document.createElement("div"); tmp.innerHTML = chipHTML(C(cid)); const nu = tmp.firstElementChild;
      const oldTag = $(".st", old), nuTag = $(".st", nu);
      if (reduced()) { oldTag.replaceWith(nuTag); $(".xtra", old).replaceWith($(".xtra", nu)); return; }
      anim(oldTag, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-4px)" }], { dur: 90, ease: E.in }).finished.then(() => {
        oldTag.replaceWith(nuTag); anim(nuTag, [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { dur: 180, ease: E.out });
        const x = $(".xtra", old); x && x.replaceWith($(".xtra", nu));
      });
    });
    renderIdentLight();
  }
  function renderIdentLight() {
    const dots = $$(".ci-dots b"); D.COURSES.forEach((c, i) => { if (dots[i]) dots[i].className = S.st[c.id] === "ok" ? "" : S.st[c.id] === "fail" ? "fail" : S.st[c.id] === "auth" ? "wait" : "run"; });
  }
  async function resumeFlow(all) {
    if (Shell.view !== "today") Shell.go("today");
    window.scrollTo({ top: 0, behavior: "auto" });
    // needs card: rule turns ink (확인 중), then the next item morphs in
    const needs = $("#needs");
    if (needs) { needs.classList.add("state-check"); $(".needs-chip", needs).lastChild.textContent = "재개됨"; }
    const ids = all ? D.COURSES.map((c) => c.id) : ["ta"];
    await sleep(reduced() ? 50 : 220);
    ids.forEach((id) => setChip(id, "run"));
    toast(`<span class="ok">${icon("check")}</span>재개됨 · ${all ? "6과목" : "텍스트 분석"} 수집을 멈춘 지점부터 이어가요`);
    await sleep(reduced() ? 100 : 900);
    ids.forEach((id) => setChip(id, id === "fm" && all ? "fail" : "ok"));
    const newCol = all ? "5/6" : "5/6";
    reelSwap($("#n-col"), S.col, newCol, { delay: 0 }); S.col = newCol;
    reelSwap($("#n-wait"), S.wait, "2:13"); S.wait = "2:13"; S.resolved = true;
    const ck = $("#clock"); if (ck) reelSwap(ck, ck.textContent, "09:43");
    const rc = $("#rc-col"); if (rc) reelSwap(rc, rc.textContent, newCol);
    // the queue drops the login item; the next item morphs into the band
    S.queue = S.queue.filter((k) => Q[k].key !== "login");
    await vtLocal(() => renderNeeds());
    // the new item flies into the inbox (top) and the count rolls 05 → 06
    if (!S.inbox.includes("i6")) {
      const before = S.inbox.length;
      if (all) S.inbox = ["i6", "i1", "i2", "i3", "i4", "i5"]; else S.inbox.unshift("i6");
      S.stale = false; S.name = "resumed";
      renderInbox(false);
      const row = $('#inbox .row[data-id="i6"]');
      if (row && !reduced()) {
        const sib = $$("#inbox .row").filter((r) => r !== row);
        sib.forEach((r, i) => anim(r, [{ transform: `translateY(-${row.offsetHeight}px)` }, { transform: "none" }], { dur: 350, ease: E.sheet, delay: i * 18 }));
        anim(row, [{ opacity: 0, transform: "translateY(-30px) rotate(-1.6deg)" }, { opacity: 1, offset: 0.25 }, { opacity: 1, transform: "none" }], { dur: ms("--spring-settle-dur"), ease: E.settle, delay: 120 });
      }
      const tk = $("#tk-n");
      renderIdentKeepTicker(before);
    }
    renderRoom(); renderRail();
    const pc = $("#parent-card .status"); if (pc) { pc.className = "status"; pc.textContent = "부분 성공"; }
  }
  function renderIdentKeepTicker(before) {
    renderIdent();
    const tk = $("#tk-n"); if (!tk) return;
    setTicker(tk, String(before), false);
    requestAnimationFrame(() => requestAnimationFrame(() => setTicker(tk, String(S.inbox.length), true)));
  }
  function retryFm() {
    setChip("fm", "run");
    setTimeout(() => { setChip("fm", "fail"); toast(`${icon("x")}금융시장론 · 본문 단계에서 다시 실패했어요 · 10:00에 자동 재시도`); }, reduced() ? 300 : 1600);
  }

  // ---------------- M1 morning drop ----------------
  let dropping = false;
  async function morningDrop() {
    if (dropping) return; dropping = true;
    const view = $("#v-today");
    const finishAll = () => { document.getAnimations().forEach((a) => { if (!(a instanceof CSSTransition) && a.effect && a.effect.target && (view.contains(a.effect.target) || a.effect.target.id === "drop-curtain" || (a.effect.target.closest && a.effect.target.closest("#drop-curtain")))) try { a.finish(); } catch (e) {} }); };
    const skip = () => { finishAll(); };
    if (reduced()) { await done(anim(view, [{ opacity: 0 }, { opacity: 1 }], { dur: 120 })); dropping = false; return; }
    window.scrollTo(0, 0);
    // curtain: the dark room's poster, then it lifts (clip-path wipe) — liked ref #13 website reveal
    const cur = document.createElement("div"); cur.id = "drop-curtain";
    cur.style.cssText = "position:fixed;inset:0;z-index:100;background:#0d0e10;color:#f6f6f3;display:grid;align-content:end;padding:0 0 0 0;overflow:hidden;cursor:pointer";
    const n = S.inbox.length;
    cur.innerHTML = `<div style="position:absolute;left:48px;top:40px;display:flex;gap:12px;align-items:center;font:600 13px var(--f-ui);color:#8d8f96"><span class="logo-mark"></span>LMS-BOT · 12월 3일 목 · 07:30 수집</div>
      <div style="padding:0 48px 0"><div id="dc-title" style="font-family:var(--f-display);font-size:min(10vw,128px);line-height:1.04;font-variation-settings:'wght' 900">오늘의 드롭</div>
      <div style="display:flex;gap:16px;align-items:center;margin:12px 0 0;font:600 15px var(--f-ui);color:#c6c7cc" id="dc-meta"><span class="tag agent" style="font-size:13px">새로 ${n}건</span><span>휴강 1 · 마감 D-1 · ${S.queue.length ? "필요해요 " + S.queue.length : "필요해요 없음"}</span></div></div>
      <div style="position:relative;height:min(34vw,360px);overflow:hidden;margin-top:12px"><span id="dc-num" style="position:absolute;right:40px;bottom:0;font:1000 min(40vw,440px)/.78 var(--f-ui);letter-spacing:-0.06em;margin-bottom:calc(min(40vw,440px) * -0.17);color:#d4ff3f">${String(n).padStart(2, "0")}</span></div>`;
    document.body.append(cur);
    const gs = splitGlyphs($("#dc-title", cur));
    const onSkip = (e) => { if (e.type === "keydown" && e.key === "Tab") return; skip(); };
    cur.addEventListener("pointerdown", onSkip); addEventListener("keydown", onSkip, { once: true });
    const all = [];
    gs.forEach((g, i) => all.push(anim(g, [{ transform: "translateY(112%) rotate(7deg)" }, { transform: "none" }], { dur: 560, delay: 60 + i * 28, ease: E.settle })));
    all.push(anim($("#dc-meta", cur), [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { dur: 320, delay: 300 }));
    all.push(anim($("#dc-num", cur), [{ transform: "translateY(100%)" }, { transform: "none" }], { dur: 620, delay: 140, ease: E.settle }));
    all.push(anim(cur, [{ clipPath: "inset(0 0 0% 0)" }, { clipPath: "inset(0 0 100% 0)" }], { dur: 480, delay: 700, ease: E.reveal }));
    // page cascade under the curtain
    const t0 = 640;
    const needs = $("#needs");
    all.push(anim($("#drop-title"), [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { dur: 320, delay: t0 }));
    all.push(anim($("#ident-title"), [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { dur: 320, delay: t0 + 40 }));
    all.push(anim($("#receipt"), [{ opacity: 0 }, { opacity: 1 }], { dur: 320, delay: t0 + 100, ease: "linear" }));
    const tk = $("#tk-n"); if (tk) { setTicker(tk, "0", false); setTimeout(() => setTicker(tk, String(n), true), t0 + 80); }
    if (needs) {
      all.push(anim(needs, [{ opacity: 0, transform: "translateY(-10px) scale(.985)" }, { opacity: 1, transform: "none" }], { dur: 350, delay: t0 + 90, ease: E.sheet }));
      needs.animate([{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { duration: 240, delay: t0 + 200, easing: E.out, fill: "both", pseudoElement: "::before" });
      const hg = splitGlyphs($("#needs-title")); riseGlyphs(hg, { delay: t0 + 120 });
      const chip = $(".needs-chip", needs);
      all.push(anim(chip, [{ transform: "skewX(-6deg) scale(.82)" }, { transform: "skewX(-6deg) scale(1)" }], { dur: ms("--spring-snap-dur"), delay: t0 + 260, ease: E.snap }));
      all.push(anim($(".pulse", chip), [{ opacity: 0.6, transform: "scale(1)" }, { opacity: 0, transform: "scale(1.35, 1.7)" }], { dur: 900, delay: t0 + 420, fill: "none" }));
    }
    $$("#strip .cchip").forEach((c, i) => all.push(anim(c, [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { dur: 280, delay: t0 + 160 + i * 40 })));
    all.push(anim($("#strip .strip-sum"), [{ opacity: 0 }, { opacity: 1 }], { dur: 280, delay: t0 + 400 }));
    const rots = [-2.2, 1.8, -1.4, 2, -1.6, 1.2];
    $$("#inbox .row").slice(0, 6).forEach((r, i) => all.push(anim(r, [{ opacity: 0, transform: `translateY(-30px) rotate(${rots[i] * 0.5}deg)`, offset: 0 }, { opacity: 1, offset: 0.22 }, { opacity: 1, transform: "none" }], { dur: ms("--spring-settle-dur"), delay: t0 + 280 + i * 50, ease: E.settle })));
    await Promise.all(all.map(done));
    cur.remove(); removeEventListener("keydown", onSkip);
    dropping = false;
  }

  // ---------------- wiring ----------------
  function renderAll() {
    renderIdent(); renderNeeds(); renderStrip(); renderInbox(false); renderRail(); renderRoom();
    if (window.Gantt && !$("#gantt-today").firstChild) Gantt.mount($("#gantt-today"), { title: "이번 주 플랜", compact: false });
  }
  function init() {
    wireStrip(); wireInbox();
    document.addEventListener("click", (e) => { const b = e.target.closest("[data-expand-fleet]"); if (b) { e.preventDefault(); if (!S.fleet) { $("#strip-wrap").scrollIntoView({ block: "start", behavior: "auto" }); window.scrollBy(0, -72); } toggleFleet(); } });
    $("#fleet-close").onclick = () => toggleFleet(false);
    $("#todos").addEventListener("click", (e) => { const r = e.target.closest(".todo"); if (r) checkTodo(r); });
    $("#todos").addEventListener("keydown", (e) => { if ((e.key === " " || e.key === "Enter") && e.target.closest(".todo")) { e.preventDefault(); checkTodo(e.target.closest(".todo")); } });
    document.addEventListener("keydown", onKey);
    const io = new IntersectionObserver((ents) => ents.forEach((en) => { if (en.isIntersecting) slamNums(); }), { threshold: 0.4 });
    io.observe($("#nums"));
    addEventListener("resize", () => { if (S.fleet) drawFleetWires(false); tabsIndicator($("#inbox-tabs")); });
    setInterval(tickWait, 30000);
  }
  window.Today = { S, setState, morningDrop, openTakeover, toggleFleet, renderAll, init, queue: () => S.queue.map((k) => Q[k]), resumeFlow };
})();

/* ===================== Gantt (library .gantt/.bar/.today restyled; CourseGantt.tsx data shape) ===================== */
(() => {
  "use strict";
  const { $, $$, anim, done, roundedPath, svgEl, reduced, E, ms, esc, icon, store, toast } = A;
  const C = D.course;
  const ROW = 36;
  function load() {
    const saved = store.get("plan", null);
    const plan = D.PLAN.map((p) => ({ ...p }));
    if (saved) plan.forEach((p) => { if (saved[p.id]) Object.assign(p, saved[p.id]); });
    return plan;
  }
  let PLAN = load();
  const hosts = [];
  function save() { const o = {}; PLAN.forEach((p) => { if (p.id && !p.ms && p.start != null) o[p.id] = { start: p.start, who: p.who }; }); store.set("plan", o); }
  const byId = (id) => PLAN.find((p) => p.id === id);
  function chainOf(id) {
    const pre = new Set(), post = new Set();
    const up = (x) => (byId(x).deps || []).forEach((d) => { if (!pre.has(d)) { pre.add(d); up(d); } });
    const down = (x) => PLAN.forEach((p) => { if ((p.deps || []).includes(x) && !post.has(p.id)) { post.add(p.id); down(p.id); } });
    up(id); down(id); return { pre, post };
  }
  function mount(host, opt = {}) {
    const h = { host, opt, dw: 64 }; hosts.push(h); render(h);
    new ResizeObserver(() => layout(h)).observe(host);
  }
  function render(h) {
    const rows = PLAN;
    const aiN = PLAN.filter((p) => p.who === "ai").length;
    h.host.innerHTML = `<div class="gantt">
      <div class="gantt-head"><b>${esc(h.opt.title || "플랜")}</b><span class="t-cap">11/30 – 12/11 · 공부 블록은 LMS 마감(◆)에 묶여 있어요</span><span class="sp"></span>
        <div class="g-legend"><span><i class="lb-me"></i>내 블록</span><span><i class="lb-ai"></i>에이전트 제안</span><span><i class="lb-ms"></i>LMS 마감 · 고정</span></div></div>
      <div class="g-scroll"><div class="gantt-grid">
        <div class="gantt-lanes"><div class="group" style="height:36px;border-bottom:1px solid var(--room-line)">단계</div>${rows.map((p) => p.group ? `<div class="group">${esc(p.group)}</div>` : `<div class="lane" data-id="${p.id}"><span class="sw sw-${C(p.course).sw}"></span>${p.ms ? "◆ " : ""}${esc(p.name)}<span class="who ${p.who === "ai" ? "ai" : ""}">${p.ms ? "LMS" : p.who === "ai" ? "AI 제안" : "나"}</span></div>`).join("")}</div>
        <div class="gantt-chart">
          <div class="gantt-days">${D.PLAN_DAYS.map((d, i) => `<span class="${i % 7 >= 5 ? "wknd" : ""} ${i === 3 ? "on" : ""}">${D.PLAN_DOW[i]} ${d}</span>`).join("")}</div>
          <div class="g-body">
            <div class="g-cols">${D.PLAN_DAYS.map((d, i) => `<i class="${i % 7 >= 5 ? "wknd" : ""}"></i>`).join("")}</div>
            ${rows.map(() => `<div class="g-rowline"></div>`).join("")}
            <svg class="g-wires"></svg>
            ${rows.map((p, r) => p.group ? "" : p.ms != null ? `<span class="ms" data-id="${p.id}" title="${esc(p.name)} · 고정"></span><span class="ms-lab" data-id="${p.id}">${esc(p.name.split(" · ")[0])} <span class="lock">· ${p.lock} 고정</span></span>`
              : `<button class="bar ${p.who === "ai" ? "ai" : ""}" type="button" data-id="${p.id}" aria-label="${esc(p.name)} — 끌어서 날짜 이동"><span class="fillp"></span><span class="lb">${esc(p.name)}</span><span class="pct t-num">${Math.round((p.progress || 0) * 100)}%</span></button>`).join("")}
            <span class="today"><b>오늘 · 목 3 · 09:41</b></span>
          </div>
        </div>
      </div></div>
      <div class="g-foot"><span>막대를 끌면 앞·뒤 단계가 같이 밝아져요 · LMS 마감은 움직이지 않아요</span><span style="display:flex;gap:14px">${aiN ? `<button type="button" data-accept>${icon("check")}에이전트 제안 ${aiN}개 수락</button>` : ""}<button type="button" data-reset>${icon("undo")}처음 배치로</button></span></div>
    </div>`;
    h.days = D.PLAN_DAYS.length;
    $(".gantt-days", h.host).style.gridTemplateColumns = `repeat(${h.days}, 1fr)`;
    $(".g-cols", h.host).style.gridTemplateColumns = `repeat(${h.days}, 1fr)`;
    wire(h); layout(h);
  }
  function layout(h) {
    const chart = $(".gantt-chart", h.host); if (!chart) return;
    const w = chart.clientWidth; if (!w) return;
    h.dw = w / h.days;
    PLAN.forEach((p, r) => {
      if (p.group) return;
      const y = r * ROW + 6;
      if (p.ms != null) {
        const m = $(`.ms[data-id="${p.id}"]`, h.host), l = $(`.ms-lab[data-id="${p.id}"]`, h.host);
        m.style.left = p.ms * h.dw + "px"; m.style.top = y + 5 + "px";
        l.style.left = p.ms * h.dw + 14 + "px"; l.style.top = y + 3 + "px";
      } else {
        const b = $(`.bar[data-id="${p.id}"]`, h.host);
        if (!b.classList.contains("drag")) { b.style.left = p.start * h.dw + 3 + "px"; b.style.transform = ""; }
        b.style.top = y + "px"; b.style.width = p.span * h.dw - 6 + "px";
        $(".fillp", b).style.width = (p.progress || 0) * 100 + "%";
        b.classList.remove("narrow"); if ($(".lb", b).scrollWidth + ($(".pct", b).offsetWidth || 0) + 22 > b.clientWidth) b.classList.add("narrow");
      }
    });
    const today = $(".today", h.host); today.style.left = (3 + (9 + 41 / 60) / 24) * h.dw + "px";
    wires(h);
  }
  function xOf(h, p, live) {
    if (p.ms != null) return { l: p.ms * h.dw, r: p.ms * h.dw };
    const b = $(`.bar[data-id="${p.id}"]`, h.host);
    const left = live && b.classList.contains("drag") ? parseFloat(b.style.left) + (h.dragDx || 0) : p.start * h.dw + 3;
    return { l: left, r: left + p.span * h.dw - 6 };
  }
  function wires(h, hi) {
    const svg = $(".g-wires", h.host); svg.innerHTML = "";
    $$(".late-lab", h.host).forEach((x) => x.remove());
    const rowOf = (id) => PLAN.findIndex((p) => p.id === id);
    PLAN.forEach((p) => (p.deps || []).forEach((d) => {
      const a = byId(d), ra = rowOf(d), rb = rowOf(p.id);
      const xa = xOf(h, a, true), xb = xOf(h, p, true);
      const y1 = ra * ROW + 18, y2 = rb * ROW + 18;
      const x1 = xa.r, x2 = p.ms != null ? xb.l - 8 : xb.l;
      let pts;
      if (x2 - x1 >= 18) pts = [[x1, y1], [x1 + 9, y1], [x1 + 9, y2], [x2, y2]];
      else { const ym = (rb > ra ? rb : ra) * ROW; pts = [[x1, y1], [x1 + 9, y1], [x1 + 9, ym], [x2 - 12, ym], [x2 - 12, y2], [x2, y2]]; }
      const late = p.ms != null && x1 > p.ms * h.dw;
      const isHi = hi && (hi.has(d) && hi.has(p.id));
      const path = svgEl("path", { d: roundedPath(pts, 6), class: (late ? "late " : "") + (isHi ? "hi" : hi ? "dim" : "") }, svg);
      if (!late) svgEl("path", { d: `M${x2 - 6},${y2 - 4} L${x2},${y2} L${x2 - 6},${y2 + 4}`, class: "head" + (isHi ? " hi" : ""), fill: "none", stroke: isHi ? "#fff" : "#4a4c53", "stroke-width": 1.5 }, svg);
      if (late) {
        const lab = document.createElement("span"); lab.className = "late-lab"; lab.innerHTML = `${icon("clock")}마감 뒤로 밀림`;
        lab.style.left = p.ms * h.dw + 14 + "px"; lab.style.top = y2 + 12 + "px"; $(".g-body", h.host).append(lab);
      }
    }));
  }
  function highlight(h, id) {
    const all = new Set();
    if (id) { const { pre, post } = chainOf(id); pre.forEach((x) => all.add(x)); post.forEach((x) => all.add(x)); all.add(id);
      $$(".bar", h.host).forEach((b) => { const k = b.dataset.id; b.classList.toggle("pre", pre.has(k)); b.classList.toggle("post", post.has(k)); b.classList.toggle("dim", !all.has(k)); });
      $$(".lane", h.host).forEach((l) => { const k = l.dataset.id; l.classList.toggle("pre", pre.has(k)); l.classList.toggle("post", post.has(k)); l.classList.toggle("dim", !all.has(k)); });
      $$(".ms, .ms-lab", h.host).forEach((m) => (m.style.opacity = all.has(m.dataset.id) ? 1 : 0.3));
    } else { $$(".bar, .lane", h.host).forEach((b) => b.classList.remove("pre", "post", "dim")); $$(".ms, .ms-lab", h.host).forEach((m) => (m.style.opacity = "")); }
    h.hi = id ? all : null; wires(h, h.hi);
  }
  function wire(h) {
    $$(".bar", h.host).forEach((b) => {
      b.addEventListener("pointerenter", () => { if (!h.dragging) highlight(h, b.dataset.id); });
      b.addEventListener("pointerleave", () => { if (!h.dragging) highlight(h, null); });
      b.addEventListener("focus", () => highlight(h, b.dataset.id));
      b.addEventListener("blur", () => highlight(h, null));
      b.addEventListener("keydown", (e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); const p = byId(b.dataset.id); p.start = Math.max(0, Math.min(h.days - p.span, p.start + (e.key === "ArrowRight" ? 1 : -1))); save(); syncAll(); highlight(h, p.id); } });
      b.addEventListener("pointerdown", (e) => {
        const p = byId(b.dataset.id); const x0 = e.clientX, left0 = p.start * h.dw + 3;
        b.setPointerCapture(e.pointerId); h.dragging = true; h.dragDx = 0; b.classList.add("drag"); b.style.left = left0 + "px";
        highlight(h, p.id);
        const move = (ev) => { h.dragDx = Math.max(-left0, Math.min((h.days - p.span) * h.dw - left0, ev.clientX - x0)); b.style.transform = `translateX(${h.dragDx}px)`; wires(h, h.hi); };
        const up = () => {
          b.removeEventListener("pointermove", move); b.removeEventListener("pointerup", up); b.removeEventListener("pointercancel", up);
          const ns = Math.max(0, Math.min(h.days - p.span, Math.round((left0 + h.dragDx - 3) / h.dw)));
          const target = ns * h.dw + 3, from = left0 + h.dragDx;
          const moved = ns !== p.start; p.start = ns;
          b.style.left = target + "px"; b.style.transform = "";
          if (!reduced()) {
            // snap with --spring-snap; the connectors follow the spring each frame
            const a = b.animate([{ transform: `translateX(${from - target}px)` }, { transform: "none" }], { duration: ms("--spring-snap-dur"), easing: E.snap });
            const t0 = performance.now(); const follow = () => { if (performance.now() - t0 < ms("--spring-snap-dur")) { const m = new DOMMatrixReadOnly(getComputedStyle(b).transform); h.dragDx = m.m41; wires(h, h.hi); requestAnimationFrame(follow); } };
            h.dragDx = from - target; requestAnimationFrame(follow);
            a.finished.then(() => { h.dragDx = 0; b.classList.remove("drag"); h.dragging = false; wires(h, h.hi); }).catch(() => {});
          } else { h.dragDx = 0; b.classList.remove("drag"); h.dragging = false; }
          if (moved) { save(); hosts.filter((x) => x !== h).forEach(layout); }
          setTimeout(() => { if (!b.matches(":hover")) highlight(h, null); wires(h, h.hi); }, ms("--spring-snap-dur") + 20);
        };
        b.addEventListener("pointermove", move); b.addEventListener("pointerup", up); b.addEventListener("pointercancel", up);
      });
    });
    const acc = $("[data-accept]", h.host);
    if (acc) acc.onclick = () => { PLAN.forEach((p) => { if (p.who === "ai") p.who = "me"; }); save(); syncAll(true); toast(`<span class="ok">${icon("check")}</span>에이전트 제안을 내 블록으로 확정했어요`, { undo: () => { byId("p2").who = "ai"; save(); syncAll(true); } }); };
    $("[data-reset]", h.host).onclick = () => { store.del("plan"); PLAN = load(); syncAll(true); };
  }
  function syncAll(full) { hosts.forEach((h) => (full ? render(h) : layout(h))); }
  window.Gantt = { mount, syncAll };
})();
