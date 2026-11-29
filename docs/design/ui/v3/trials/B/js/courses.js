/* LMS-BOT v3 · trial B — 과목: course index (6 cards, mini pipeline) + hub (lecture player, synced transcript,
   key segments, belt pipeline from the library (.pipeline/.pipe-card/.belt, components.css:375-390), run history Gantt).
   Owner decision 5: attendance is NOT shown in the demo. */
(() => {
  "use strict";
  const { $, $$, anim, enter, toast, reduced, E } = window.M;
  const L = window.LMSB, ICON = L.ICON, COURSE = L.COURSE, cvar = L.cvar, D = window.LMSB_DATA;
  let sel = "econ", playing = null, t = 31 * 60 + 5;
  const TR = [
    [1825, "그래서 탄력성은 변화율끼리 나누는 거예요."],
    [1840, "시작값으로 나누면 오를 때랑 내릴 때 값이 달라지죠."],
    [1858, "그래서 중점 공식을 써요. 평균으로 나누는 거예요."],
    [1865, "기말에 계산 문제 하나는 꼭 낼 거예요.", true],
    [1880, "탄력성 공식, 중점 공식으로요. 퀴즈 3에도 비슷한 게 나와요.", true],
    [1902, "계산기는 가져와도 돼요."],
    [1925, "자, 그럼 예제를 하나 풀어 볼게요. 가격이 4에서 6으로…"],
    [1948, "수요량은 120에서 80으로 줄었다고 해요."],
  ];
  const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  function render() {
    const c = COURSE[sel], st = L.S.states;
    $("#crsRoot").innerHTML = `
      <header class="crs-top"><div><p class="kicker"><span>과목 6</span><span class="mono">2026-2학기 · 수집 07:30</span></p><h1 class="pg-title">과목</h1></div></header>
      <div class="crs-grid">${D.courses.map((k) => {
        const s = st[k.id], info = D.STATE[s], cls = { ok: "done", auth: "auth", fail: "fail" }[s] || "";
        return `<button class="crs-card${k.id === sel ? " on" : ""}${s === "auth" ? " need" : ""}" data-crs="${k.id}">
          <span class="cc-name"><i class="sw" style="--c:${cvar(k.id)}"></i><span>${k.name}</span></span>
          <span class="status ${cls}">${info.glyph === "spin" ? "<i class='spin'></i>" : ICON(info.glyph)}${info.word}</span>
          <span class="crs-meta"><span>새 <b class="num">${s === "ok" ? k.newN : "모름"}</b></span><span>다음 수업 <b>${k.next}</b></span><span>${k.due}</span></span>
          <span class="cc-pipe">${(s === "ok" ? ["ok", "ok", "ok", "ok"] : k.stages).map((x) => `<i class="${x}"></i>`).join("")}</span>
        </button>`; }).join("")}</div>
      <section class="hub">
        <header class="hub-h"><div><p class="kicker"><i class="sw" style="--c:${cvar(sel)}"></i><span>${c.name}</span><span class="mono">월·수 09:00 · 조만식기념관 304</span></p><h2 class="hub-t">8주차 · 탄력성</h2></div><span class="grow"></span><span class="status done">${ICON("check")}수집됨 · 07:31:20</span><button class="btn quiet sm" data-act="retry-econ">${ICON("retry")}이 과목만 다시</button></header>
        <div class="tabs hub-tabs" role="tablist"><button role="tab" aria-selected="false">개요</button><button role="tab" aria-selected="true">강의 영상</button><button role="tab" aria-selected="false">공지 2</button><button role="tab" aria-selected="false">과제 1</button><button role="tab" aria-selected="false">수집 기록</button></div>
        <div class="pipeline belt-row">${["영상 확보", "음성", "전사 6/6", "핵심 구간 3", "공지 대조"].map((p, i, a) => `<div class="pipe-card"><span class="status done">${ICON("check")}</span><b>${p}</b></div>${i < a.length - 1 ? `<span class="belt${i === 3 ? " live" : ""}" aria-hidden="true"></span>` : ""}`).join("")}</div>
        <div class="lec">
          <div class="player" id="player">
            <div class="slide" aria-hidden="true"><span class="sl-k mono">ECON 101 · W8</span><span class="sl-t">가격탄력성과 중점 공식</span><span class="sl-f">ε = (ΔQ / Q̄) ÷ (ΔP / P̄)</span></div>
            <div class="pl-ctrl">
              <button class="pl-play" id="plPlay" aria-label="재생">${ICON("play")}</button>
              <span class="mono pl-t" id="plT">${fmt(t)} / 52:10</span>
              <div class="scrub" id="scrub"><span class="sc-fill" id="scFill" style="width:${(t / 3130) * 100}%"></span>${[[760, "정의"], [1865, "기말 계산 문제"], [2650, "예제"]].map(([s, n]) => `<button class="mk" style="left:${(s / 3130) * 100}%" data-seek="${s}" title="★ ${fmt(s)} ${n}">★</button>`).join("")}</div>
              <span class="mono pl-sp">1.25×</span>
            </div>
          </div>
          <div class="transcript" id="tr">
            <div class="tr-h"><span class="sec-s">전사 · 동기화</span><span class="mono dim">원문 그대로 · 고친 건 옆에</span></div>
            ${TR.map(([s, line, key]) => `<button class="tr-l${key ? " key" : ""}" data-seek="${s}"><span class="mono">${fmt(s)}</span><span>${line}</span></button>`).join("")}
            <div class="tr-fix"><span class="sec-s">교정 제안</span><p><s>탄력썽</s> → 탄력성 <span class="mono dim">29:12</span> · 원문은 바꾸지 않았어요</p></div>
          </div>
        </div>
        <div class="segs">${[[760, "정의 — 변화율끼리 나누기", "교재 p.140과 같은 정의"], [1865, "“기말에 계산 문제 하나는 꼭”", "공지 rev 2 퀴즈 3 범위와 겹쳐요"], [2650, "예제 — P 4→6, Q 120→80", "영상에서만 · 교재엔 없어요"]].map(([s, tt, why], i) => `<article class="seg-card${i === 1 ? " hot" : ""}"><button class="seg-tc mono" data-seek="${s}">${ICON("play")}${fmt(s)}</button><b>${tt}</b><p><span class="derived">${ICON("agent")}파생</span> 고른 이유: ${why}</p><div class="seg-act"><button class="btn quiet sm" data-to="board">${ICON("board")}보드에</button><button class="btn quiet sm" data-to="note">${ICON("notes")}노트에</button></div></article>`).join("")}</div>
        <div id="crsGantt"></div>
      </section>`;
    bind();
    L.renderRunGantt && L.renderRunGantt($("#crsGantt"));
    syncTr();
  }
  function syncTr() {
    $("#plT").textContent = `${fmt(t)} / 52:10`; $("#scFill").style.width = (t / 3130) * 100 + "%";
    let cur = 0; TR.forEach(([s], i) => { if (t >= s) cur = i; });
    $$(".tr-l").forEach((l, i) => l.classList.toggle("now", i === cur));
  }
  function bind() {
    $$("[data-crs]").forEach((b) => b.addEventListener("click", () => { sel = b.dataset.crs; render(); }));
    $$("[data-seek]").forEach((b) => b.addEventListener("click", () => { t = +b.dataset.seek; syncTr(); const sl = $(".slide"); sl && !reduced() && anim(sl, [{ opacity: .5 }, { opacity: 1 }], { dur: 180 }); }));
    $("#plPlay").addEventListener("click", () => {
      if (playing) { clearInterval(playing); playing = null; $("#plPlay").innerHTML = ICON("play"); return; }
      $("#plPlay").innerHTML = ICON("pause-f"); playing = setInterval(() => { t += 1; syncTr(); }, 800);
    });
    $("#scrub").addEventListener("pointerdown", (e) => {
      if (e.target.closest(".mk")) return;
      const r = e.currentTarget.getBoundingClientRect(); const set = (x) => { t = Math.round(Math.max(0, Math.min(1, (x - r.left) / r.width)) * 3130); syncTr(); };
      set(e.clientX); const mv = (ev) => set(ev.clientX); const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); };
      addEventListener("pointermove", mv); addEventListener("pointerup", up);
    });
    $$("[data-to]").forEach((b) => b.addEventListener("click", () => {
      const it = D.inbox[2];
      if (b.dataset.to === "board") { L.board.addFromInbox({ ...it, id: "seg" + Date.now(), kind: "강의 구간", title: b.closest(".seg-card").querySelector("b").textContent, src: "강의 8주차 · ▶ " + b.closest(".seg-card").querySelector(".seg-tc").textContent + " · 전사", video: true }); toast("보드 '기말 지도'에 구간을 올렸어요"); }
      else { L.notes.addClip({ course: "econ", body: b.closest(".seg-card").querySelector("b").textContent, src: "강의 8주차 · 전사" }); toast("노트 '퀴즈 3 대비'에 붙였어요"); }
    }));
  }
  L.courses = { enter(sub) { if (sub && COURSE[sub]) sel = sub; render(); } };
  document.addEventListener("click", (e) => { if (e.target.closest("[data-act='retry-econ']")) toast("경제학 기초는 이미 수집됐어요 · 바뀐 것만 다시 볼게요"); });
})();
