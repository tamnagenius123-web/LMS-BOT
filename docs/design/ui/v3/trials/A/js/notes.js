/* notes.js — 노트: block pages (heading, text, to-do, toggle, callout, quote, divider, math, LMS clip with 원문, transcript segment,
   AI block written in place, board embed), slash menu, ⋮⋮ reorder, autosave; 복습 노트 as a note type with progress + hold-to-confirm (M9). */
(() => {
  "use strict";
  const { $, $$, anim, done, flip, reduced, E, ms, sleep, esc, icon, store, toast, holdButton, thinkPill } = A;
  const C = D.course;
  const uid = () => "k" + Math.random().toString(36).slice(2, 8);

  const LEC8 = () => [
    { id: uid(), t: "p", text: "가격이 1% 오를 때 수요량이 몇 % 줄어드는지가 가격탄력성. 교수님이 기말에 계산 문제로 낸다고 했다." },
    { id: uid(), t: "h2", text: "핵심" },
    { id: uid(), t: "todo", text: "탄력성 공식 손으로 두 번 써 보기" },
    { id: uid(), t: "todo", text: "31:05 구간 다시 듣기", done: true },
    { id: uid(), t: "callout", em: "D-1", text: "퀴즈 3 · 12/4(금) 18:00 마감 · 8주차 범위 10문항 · 제출은 LMS에서 직접" },
    { id: "seg1", t: "seg", tc: "31:05 – 32:40", line: "이거 <mark>기말에 계산 문제로 하나</mark> 나갑니다. 중점 공식은 꼭 외워 오세요.", src: "8주차 강의 영상 · 31:05 · 전사 rev 1" },
    { id: "clip1", t: "clip", course: "ec", kind: "공지", body: "퀴즈 3은 12월 4일(금) 18시까지 응시하시기 바랍니다. 문항은 10개입니다.", src: "LMS 공지 · 12/01 09:00 · rev 1" },
    { id: uid(), t: "toggle", text: "공식 정리", inner: "math" },
    { id: "quote1", t: "quote", text: "탄력성은 기울기가 아니라 ‘변화율의 비율’이다.", cap: "교재 p.142 · 자료에만 있음 (강의에서 말하지 않음)" },
    { id: uid(), t: "div" },
    { id: uid(), t: "h3", text: "에이전트 요약" },
    { id: "ai1", t: "ai", state: "proposed", text: "31:05에서 교수님이 ‘기말에 계산 문제로 하나’라고 말했고, 퀴즈 3 범위(8주차)와 겹쳐요. 중점 공식으로 탄력성을 구하는 연습 2문제를 해 두면 둘 다 대비돼요. 교재 p.142의 정의는 강의에서는 말하지 않은 부분이에요.", srcs: [["clip1", "원문 · 공지 12/01"], ["seg1", "전사 31:05"], ["quote1", "교재 p.142"]] },
    { id: uid(), t: "embed" },
    { id: uid(), t: "p", text: "" },
  ];
  const NOTES = {
    lec8: { title: "8주차 · 탄력성", course: "ec", week: 8, kind: "강의 노트", icon: "탄", state: "초안" },
    study: { title: "8주차 복습 노트", course: "ec", week: 8, kind: "복습", icon: "복", state: "초안", study: true },
    memo1: { title: "퀴즈 3 메모", course: "ec", week: 8, kind: "메모", icon: "퀴" },
    lecd: { title: "11주차 · 회귀", course: "da", week: 11, kind: "강의 노트", icon: "회" },
    lect: { title: "실습 2 정리", course: "ta", week: 13, kind: "메모", icon: "실" },
    lecp: { title: "엘리엇 읽기", course: "po", week: 7, kind: "강의 노트", icon: "엘" },
  };
  const N = { cur: store.get("note-cur", "lec8"), blocks: [], ver: 4, saveT: 0, study: store.get("study", { read: [0, 1], q: [], confirmed: false }) };
  function loadBlocks(id) {
    const s = store.get("note-" + id, null);
    if (s) return s;
    if (id === "lec8") return LEC8();
    return [{ id: uid(), t: "p", text: NOTES[id] ? `${NOTES[id].title} — 아직 비어 있어요.` : "" }, { id: uid(), t: "p", text: "" }];
  }
  function save() {
    clearTimeout(N.saveT);
    const sv = $("#n-saved"); if (sv) sv.textContent = "저장 중…";
    N.saveT = setTimeout(() => { store.set("note-" + N.cur, N.blocks); N.ver++; const s = $("#n-saved"); if (s) s.innerHTML = `저장됨 · <span class="t-num">09:42</span> · 버전 ${N.ver}`; }, 400);
  }

  // ---------- tree ----------
  function renderTree() {
    const t = $("#ntree");
    t.innerHTML = `<div class="nh">노트<span class="sp"></span><button class="ibtn" type="button" style="width:24px;height:24px" aria-label="새 노트" id="n-new">${icon("plus")}</button></div>
      <button class="nleaf" type="button" data-filter="study">${icon("check")}복습 노트만 <span class="pr t-num">1</span></button>
      <div class="nh" style="margin-top:14px">과목</div>
      ${D.NOTE_TREE.map((g) => { const c = C(g.course);
        return `<div class="nfold ${g.open ? "open" : ""}"><button type="button"><svg class="ico car"><use href="#i-car"/></svg><span class="sw sw-${c.sw}"></span>${c.name}</button>
        <div class="kids">${g.kids.length ? g.kids.map(([id, title, kind, pr]) => `<button class="nleaf ${id === N.cur ? "on" : ""}" type="button" data-note="${id}"><span class="ic sw-${c.sw}">${kind === "복습" ? "복" : kind === "강의" ? "강" : "메"}</span>${esc(title)}${pr ? `<span class="pr t-num" id="tree-pr">${studyProgress().label}</span>` : ""}</button>`).join("") : `<span class="nleaf" style="color:var(--faint)">비어 있음</span>`}</div></div>`; }).join("")}
      <div class="nh" style="margin-top:14px">내 노트</div>
      <button class="nleaf" type="button">${icon("note")}받은 것 모음</button>`;
    $$(".nfold > button", t).forEach((b) => (b.onclick = () => b.parentElement.classList.toggle("open")));
    $$("[data-note]", t).forEach((b) => (b.onclick = () => open(b.dataset.note)));
    $("#n-new").onclick = () => toast(`${icon("note")}새 노트 · ⌘K에서 ‘새 노트’로도 만들 수 있어요`);
  }

  // ---------- page ----------
  function open(id, o = {}) {
    if (!NOTES[id]) id = "lec8";
    N.cur = id; store.set("note-cur", id);
    N.blocks = loadBlocks(id);
    renderTree(); renderPage();
    if (o.animate !== false && !reduced()) $$(".npage-in > *").slice(0, 8).forEach((el, i) => anim(el, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { dur: 280, delay: 40 + i * 35 }));
    const ai = N.blocks.find((b) => b.t === "ai" && b.state === "proposed" && !b.written);
    if (ai && !NOTES[id].study) setTimeout(() => streamAI(ai.id), reduced() ? 0 : 520);
  }
  function renderPage() {
    const meta = NOTES[N.cur], c = C(meta.course);
    const wrap = $("#npage-wrap");
    const st = meta.study ? (N.study.confirmed ? "확정" : "초안") : meta.state || "";
    wrap.innerHTML = `<article class="npage"><div class="cover sw-${c.sw}"><span class="cmeta">${esc(c.name)} · ${esc(meta.kind)}</span><span class="cnum t-num">${String(meta.week).padStart(2, "0")}</span></div>
      <div class="npage-in">
        <div class="n-icon" aria-hidden="true">${esc(meta.icon)}</div>
        <h1 class="n-title" contenteditable="true" spellcheck="false" id="n-title">${esc(meta.title)}</h1>
        <div class="props"><span>과목 <b>${esc(c.name)}</b></span><span>주차 <b class="t-num">${meta.week}</b></span>${st ? `<span class="state ${st === "확정" ? "ok" : ""}" id="n-state">${st}</span>` : ""}<span>근거 <b class="t-num">${meta.study ? 6 : 3}</b></span><span class="saved" id="n-saved">저장됨 · <span class="t-num">09:41</span> · 버전 ${N.ver}</span></div>
        ${meta.study ? studyHTML() : `<div class="blocks" id="blocks">${N.blocks.map(blockHTML).join("")}</div>`}
      </div></article>
      <aside class="margin" aria-label="여백 메모">
        <div class="mnote"><div class="who"><span class="av">하</span>나 <span class="t-cap">09:12</span></div>교수님이 31:05에서 두 번 강조함. 시험에 나온다는 말은 이 구간뿐.</div>
        <div class="mnote"><div class="who"><span class="orb" style="width:16px;height:16px"></span>에이전트 <span class="t-cap">07:32 · 파생</span></div>퀴즈 3 범위(공지 rev 1)와 이 노트의 31:05 구간이 겹쳐요. 보드 ‘기말 지도’에도 같은 연결을 제안해 뒀어요.</div>
        <div class="versions">버전 기록 · 09:41 나 · 07:32 에이전트 초안 · 어제 21:40 나</div>
      </aside>`;
    if (meta.study) wireStudy(); else wireBlocks();
    $("#n-title").oninput = () => save();
  }
  function blockHTML(b) {
    const hdl = `<div class="hdl"><button type="button" class="add" aria-label="아래에 블록 추가">${icon("plus")}</button><button type="button" class="drag" aria-label="끌어서 옮기기">${icon("grip")}</button></div>`;
    const ed = (ph = "") => `<div class="ed" contenteditable="true" spellcheck="false" data-ph="${ph}">${b.text ? (b.html ? b.text : esc(b.text)) : ""}</div>`;
    let inner = "";
    switch (b.t) {
      case "h1": case "h2": case "h3": inner = ed("제목"); break;
      case "p": inner = ed(""); break;
      case "todo": inner = `<button class="cb" type="button" role="checkbox" aria-checked="${!!b.done}"><svg viewBox="0 0 16 16"><path d="m3.2 8.4 3 3 6.6-6.8"/></svg></button>${ed("할 일")}`; break;
      case "callout": inner = `<span class="em">${esc(b.em || "!")}</span>${ed("")}`; break;
      case "quote": inner = `${ed("")}${b.cap ? `<p class="src" style="margin:6px 0 0 17px;border:0;padding:0">${esc(b.cap)}</p>` : ""}`; break;
      case "div": inner = "<hr>"; break;
      case "toggle": inner = `<details ${b.open ? "open" : ""}><summary><svg class="ico car"><use href="#i-car"/></svg>${esc(b.text)}</summary><div class="tin"><span class="math">E<sub>d</sub> = <span class="fr"><span>ΔQ / Q</span><span>ΔP / P</span></span> · 중점: <span class="fr"><span>Q₂ − Q₁</span><span>(Q₁+Q₂)/2</span></span></span><p class="t-sm soft" style="margin:8px 0 0">중점 공식은 변화율을 두 점의 평균으로 나눠서, 오를 때와 내릴 때 값이 같아요.</p></div></details>`; break;
      case "math": inner = `<span class="math">E<sub>d</sub> = <span class="fr"><span>ΔQ / Q</span><span>ΔP / P</span></span></span>`; break;
      case "clip": { const c = C(b.course); inner = `<div class="c-top"><span class="tag ${D.KINDS[b.kind] || "k-notice"}">${esc(b.kind)}</span><span class="t-cap">${esc(c.name)}</span><span class="lock">${icon("lock")}원문 · 잠김</span></div><div class="cbody">${esc(b.body)}</div><p class="src">원문 · <b>${esc(b.src)}</b> · <span class="ok-mark">본문 확인</span></p>`; break; }
      case "seg": inner = `<div class="player"><button class="play" type="button" aria-label="구간 재생">${icon("play")}</button><span class="tc t-num">${esc(b.tc)}</span><span class="wave">${Array.from({ length: 42 }, (_, i) => `<i style="height:${5 + ((i * 53) % 19)}px"></i>`).join("")}</span><span class="t-cap" style="color:var(--room-muted)">핵심 구간</span></div><div class="line">${b.line}</div><p class="src" style="margin-top:8px">원문 · <b>${esc(b.src)}</b></p>`; break;
      case "ai": inner = aiInner(b); break;
      case "embed": inner = `<span class="mini"><i style="left:8px;top:8px;width:34px;height:22px;background:var(--surface);box-shadow:0 0 0 1px var(--line-strong)"></i><i style="left:48px;top:12px;width:22px;height:22px;background:var(--p-lemon)"></i><i style="left:76px;top:30px;width:34px;height:22px;background:var(--surface);box-shadow:0 0 0 1px var(--line-strong)"></i><i style="left:20px;top:40px;width:22px;height:22px;background:var(--p-mint)"></i></span><div><b>보드 · 기말 지도</b><small>카드 4 · 스티키 3 · 연결 1 — 열면 보드로 이동</small></div><button class="btn btn-ghost btn-sm" type="button" style="margin-left:auto" onclick="Shell.go('board')">열기 ${icon("arrow")}</button>`; break;
    }
    return `<div class="blk b-${b.t}${b.t === "todo" && b.done ? " done" : ""}${b.t === "ai" && b.state === "proposed" ? " proposed" : ""}" data-id="${b.id}" data-t="${b.t}">${hdl}${inner}</div>`;
  }
  function aiInner(b) {
    const accepted = b.state === "accepted";
    return `<div class="a-top"><span class="drv"><i></i>파생 · 근거 ${b.srcs ? b.srcs.length : 0}</span><span class="t-cap">${accepted ? "확정 · 수락함" : "에이전트 제안 · 아직 노트에 반영 안 됨"}</span><span id="ai-pill-${b.id}"></span></div>
      <div class="a-body" id="ai-body-${b.id}">${b.written || accepted ? esc(b.text) : ""}</div>
      <div class="a-src" ${b.written || accepted ? "" : 'style="opacity:0"'}>${(b.srcs || []).map(([id, l]) => `<button type="button" data-src="${id}">${esc(l)}</button>`).join("")}</div>
      ${accepted ? "" : `<div class="a-act" ${b.written ? "" : 'style="opacity:0"'}><button class="btn btn-sm" type="button" data-ai="ok">수락 <kbd style="background:transparent;box-shadow:inset 0 0 0 1px rgba(255,255,255,.3);color:inherit">↵</kbd></button><button class="btn btn-ghost btn-sm" type="button" data-ai="no">거절 <kbd>Esc</kbd></button><span class="t-cap">학생 블록은 덮어쓰지 않아요</span></div>`}`;
  }
  // M9-style: thinking pill → words stream (22ms/word, 160ms fade) → sources → actions
  async function streamAI(id) {
    const b = N.blocks.find((x) => x.id === id); if (!b) return;
    const body = $(`#ai-body-${id}`), blk = $(`.blk[data-id="${id}"]`); if (!body) return;
    const pill = thinkPill($(`#ai-pill-${id}`), "노트·전사·공지 읽는 중");
    await sleep(reduced() ? 0 : 900);
    pill.set("쓰는 중");
    body.innerHTML = "";
    const words = b.text.split(" ");
    words.forEach((w, i) => { const s = document.createElement("span"); s.className = "w"; s.textContent = (i ? " " : "") + w; body.append(s);
      if (!reduced()) s.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: i * 22, fill: "both" }); });
    await sleep(reduced() ? 0 : words.length * 22 + 200);
    b.written = true;
    const src = $(".a-src", blk), act = $(".a-act", blk);
    [src, act].forEach((el, i) => { if (!el) return; el.style.opacity = ""; if (!reduced()) anim(el, [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { dur: 280, delay: i * 80 }); });
    pill.done("초안 준비됨 · 확인 필요");
    setTimeout(() => pill.close(), 1800);
  }
  function wireBlocks() {
    const host = $("#blocks");
    host.addEventListener("input", (e) => {
      const blk = e.target.closest(".blk"); const b = N.blocks.find((x) => x.id === blk.dataset.id); if (!b) return;
      b.text = e.target.innerText.replace(/\n$/, ""); b.html = false;
      if (b.text.startsWith("/")) slash(blk, b.text.slice(1)); else closeSlash();
      save();
    });
    host.addEventListener("keydown", (e) => {
      const ed = e.target.closest(".ed"); if (!ed) return;
      const blk = ed.closest(".blk"), b = N.blocks.find((x) => x.id === blk.dataset.id), i = N.blocks.indexOf(b);
      if (slashState && ["ArrowDown", "ArrowUp", "Enter", "Escape"].includes(e.key)) { e.preventDefault(); slashKey(e.key); return; }
      if (e.key === " " && !ed.innerText.trim()) { e.preventDefault(); askAgent(blk); return; }
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); insertAfter(i, { id: uid(), t: b.t === "todo" ? "todo" : "p", text: "" }); return; }
      if (e.key === "Backspace" && !ed.innerText.trim() && N.blocks.length > 1) { e.preventDefault(); const prev = $$(".blk .ed", host)[Math.max(0, $$(".blk .ed", host).indexOf(ed) - 1)]; N.blocks.splice(i, 1); blk.remove(); save(); prev && focusEnd(prev); }
    });
    host.addEventListener("focusin", (e) => { const blk = e.target.closest(".blk"); $$(".blk.focus", host).forEach((x) => x.classList.remove("focus")); blk && blk.classList.add("focus"); });
    host.addEventListener("click", (e) => {
      const cb = e.target.closest(".cb");
      if (cb) { const blk = cb.closest(".blk"), b = N.blocks.find((x) => x.id === blk.dataset.id); b.done = !b.done; blk.classList.toggle("done", b.done); cb.setAttribute("aria-checked", b.done);
        if (b.done && !reduced()) cb.animate([{ transform: "scale(.82)" }, { transform: "scale(1)" }], { duration: ms("--spring-success-dur"), easing: E.success }); save(); return; }
      const add = e.target.closest(".hdl .add"); if (add) { const i = N.blocks.findIndex((x) => x.id === add.closest(".blk").dataset.id); insertAfter(i, { id: uid(), t: "p", text: "" }); return; }
      const ai = e.target.closest("[data-ai]"); if (ai) { aiDecide(ai.closest(".blk").dataset.id, ai.dataset.ai === "ok"); return; }
      const play = e.target.closest(".play"); if (play) { playSeg(play.closest(".blk")); return; }
    });
    host.addEventListener("toggle", (e) => { const blk = e.target.closest(".blk"); const b = N.blocks.find((x) => x.id === blk.dataset.id); if (b) b.open = e.target.open; }, true);
    host.addEventListener("pointerover", (e) => { const s = e.target.closest("[data-src]"); if (s) { const t = $(`.blk[data-id="${s.dataset.src}"]`); t && t.classList.add("src-hi"); } });
    host.addEventListener("pointerout", (e) => { const s = e.target.closest("[data-src]"); if (s) $$(".src-hi").forEach((x) => x.classList.remove("src-hi")); });
    host.addEventListener("click", (e) => { const s = e.target.closest("[data-src]"); if (s) { const t = $(`.blk[data-id="${s.dataset.src}"]`); t && t.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" }); } });
    host.addEventListener("pointerdown", (e) => { const d = e.target.closest(".hdl .drag"); if (d) dragBlock(d.closest(".blk"), e); });
  }
  function focusEnd(ed) { ed.focus(); const s = getSelection(); s.selectAllChildren(ed); s.collapseToEnd(); }
  function insertAfter(i, nb) {
    N.blocks.splice(i + 1, 0, nb);
    const host = $("#blocks"), tmp = document.createElement("div"); tmp.innerHTML = blockHTML(nb); const el = tmp.firstElementChild;
    const ref = $$(".blk", host)[i]; ref ? ref.after(el) : host.append(el);
    if (!reduced()) anim(el, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { dur: 180 });
    const ed = $(".ed", el); ed && ed.focus(); save(); return el;
  }
  function aiDecide(id, ok) {
    const b = N.blocks.find((x) => x.id === id), blk = $(`.blk[data-id="${id}"]`); if (!b) return;
    if (ok) { b.state = "accepted"; b.written = true; blk.classList.remove("proposed"); blk.innerHTML = blk.querySelector(".hdl").outerHTML + aiInner(b);
      if (!reduced()) anim(blk, [{ boxShadow: "0 0 0 3px var(--lime)" }, { boxShadow: "0 0 0 0 transparent" }], { dur: 500 });
      toast(`<span class="ok">${icon("check")}</span>에이전트 요약을 노트에 넣었어요`, { undo: () => { b.state = "proposed"; renderPage(); save(); } }); Shell.log("노트 요약 수락 · 근거 3"); }
    else { const i = N.blocks.indexOf(b); N.blocks.splice(i, 1);
      done(anim(blk, [{ opacity: 1 }, { opacity: 0, transform: "translateX(-8px)" }], { dur: 200, ease: E.in })).then(() => { const sib = $$("#blocks .blk").filter((x) => x !== blk); flip(sib, () => blk.remove(), { dur: 280 }); });
      toast(`${icon("x")}제안을 버렸어요 · 노트는 그대로`, { undo: () => { N.blocks.splice(i, 0, b); renderPage(); save(); } }); }
    save();
  }
  function playSeg(blk) {
    const bars = $$(".wave i", blk); let k = 0;
    const btn = $(".play", blk); btn.innerHTML = `<svg class="ico" style="width:12px;height:12px"><use href="#i-x"/></svg>`;
    const iv = setInterval(() => { if (k >= bars.length) { clearInterval(iv); bars.forEach((b) => b.classList.remove("p")); btn.innerHTML = icon("play"); return; } bars[k++].classList.add("p"); }, 60);
  }
  // Space on an empty line: a small agent ask row; choosing writes an AI block in place
  function askAgent(blk) {
    $$(".ask-row").forEach((x) => x.remove());
    const row = document.createElement("div"); row.className = "ask-row";
    row.style.cssText = "display:flex;gap:6px;align-items:center;flex-wrap:wrap;padding:8px 10px;border-radius:10px;background:var(--ai-bg);box-shadow:inset 0 0 0 1px var(--ai-line);margin:4px 0";
    row.innerHTML = `<span class="orb" style="width:14px;height:14px"></span><span class="t-label" style="font-weight:700">에이전트에게</span>${["이 노트 요약", "퀴즈로", "보드로 보내기", "이어 쓰기"].map((l) => `<button class="chip" type="button">${l}</button>`).join("")}<span class="t-cap muted" style="margin-left:auto">Esc 닫기</span>`;
    blk.after(row);
    if (!reduced()) anim(row, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { dur: 180 });
    const close = () => row.remove();
    row.addEventListener("click", (e) => { const c = e.target.closest(".chip"); if (!c) return; close();
      if (c.textContent === "보드로 보내기") { toast(`${icon("board")}노트 카드로 보드에 보냈어요`); return; }
      const i = N.blocks.findIndex((x) => x.id === blk.dataset.id);
      const text = c.textContent === "퀴즈로" ? "Q1. 가격이 10% 오를 때 수요량이 15% 줄면 가격탄력성은? (1.5, 탄력적) · Q2. 중점 공식을 쓰는 이유는? (오를 때와 내릴 때 같은 값)" : "이 노트의 핵심은 세 가지예요. 탄력성은 변화율의 비율이고, 기말에 중점 공식 계산이 나오며, 퀴즈 3(12/4 18:00)도 같은 범위예요.";
      const nb = { id: uid(), t: "ai", state: "proposed", text, srcs: [["clip1", "원문 · 공지 12/01"], ["seg1", "전사 31:05"]] };
      N.blocks[i] = nb;
      const tmp = document.createElement("div"); tmp.innerHTML = blockHTML(nb); const el = tmp.firstElementChild; blk.replaceWith(el);
      if (i === N.blocks.length - 1) insertAfter(i, { id: uid(), t: "p", text: "" });
      save();
      streamAI(nb.id); });
    const onEsc = (e) => { if (e.key === "Escape") { close(); removeEventListener("keydown", onEsc); } }; addEventListener("keydown", onEsc);
  }
  // ---------- slash menu ----------
  const SLASH = [
    ["기본", [["p", "텍스트", "T", "그냥 쓰기"], ["h1", "제목 1", "H1", "큰 제목"], ["h2", "제목 2", "H2", "중간 제목"], ["h3", "제목 3", "H3", "작은 제목"], ["todo", "할 일", "☐", "체크박스"], ["toggle", "토글", "▸", "접고 펴기"], ["callout", "콜아웃", "!", "강조 상자"], ["quote", "인용", "“", "인용문"], ["div", "구분선", "—", "줄"], ["math", "수식", "∑", "공식"]]],
    ["LMS", [["clip", "LMS 클립", "공", "원문 줄과 함께"], ["seg", "전사 구간", "▶", "타임코드 + 재생"], ["embed", "보드 임베드", "보", "보드 미리보기"]]],
    ["에이전트", [["ai", "AI 블록", "", "에이전트가 이 자리에 씀"]]],
  ];
  let slashState = null;
  function slash(blk, q) {
    closeSlash(false);
    const items = SLASH.map(([g, xs]) => [g, xs.filter(([t, l, , h]) => !q || l.includes(q) || t.includes(q) || h.includes(q))]).filter(([, xs]) => xs.length);
    if (!items.length) return;
    const m = document.createElement("div"); m.className = "slash"; m.setAttribute("role", "listbox");
    m.innerHTML = items.map(([g, xs]) => `<div class="sg">${g}</div>${xs.map(([t, l, tile, h]) => `<button type="button" data-t="${t}"><span class="tile ${t === "ai" ? "agent" : ""}">${t === "ai" ? '<span class="orb" style="width:14px;height:14px"></span>' : tile}</span><span><b>${l}</b><small>${h}</small></span></button>`).join("")}`).join("");
    const r = blk.getBoundingClientRect(), pr = $(".npage-in").getBoundingClientRect();
    m.style.left = r.left - pr.left + "px"; m.style.top = r.bottom - pr.top + 6 + "px";
    $(".npage-in").style.position = "relative"; $(".npage-in").append(m);
    if (!reduced()) anim(m, [{ opacity: 0, transform: "translateY(-4px) scale(.98)" }, { opacity: 1, transform: "none" }], { dur: 160 });
    slashState = { m, blk, i: 0 };
    hl();
    m.onclick = (e) => { const b = e.target.closest("button[data-t]"); if (b) applySlash(b.dataset.t); };
  }
  function hl() { const bs = $$("button[data-t]", slashState.m); bs.forEach((b, i) => b.classList.toggle("on", i === slashState.i)); bs[slashState.i] && bs[slashState.i].scrollIntoView({ block: "nearest" }); }
  function slashKey(k) {
    const bs = $$("button[data-t]", slashState.m);
    if (k === "ArrowDown") { slashState.i = (slashState.i + 1) % bs.length; hl(); }
    else if (k === "ArrowUp") { slashState.i = (slashState.i - 1 + bs.length) % bs.length; hl(); }
    else if (k === "Enter") applySlash(bs[slashState.i].dataset.t);
    else closeSlash();
  }
  function closeSlash() { if (slashState) { slashState.m.remove(); slashState = null; } }
  function applySlash(t) {
    const blk = slashState.blk; closeSlash();
    const i = N.blocks.findIndex((x) => x.id === blk.dataset.id), b = N.blocks[i];
    let nb = { id: b.id, t, text: "" };
    if (t === "callout") nb.em = "!";
    if (t === "toggle") nb.text = "토글";
    if (t === "clip") Object.assign(nb, { course: "ec", kind: "공지", body: "퀴즈 3은 12월 4일(금) 18시까지 응시하시기 바랍니다. 문항은 10개입니다.", src: "LMS 공지 · 12/01 09:00 · rev 1" });
    if (t === "seg") Object.assign(nb, { tc: "31:05 – 32:40", line: "이거 <mark>기말에 계산 문제로 하나</mark> 나갑니다.", src: "8주차 강의 영상 · 31:05 · 전사" });
    if (t === "ai") Object.assign(nb, { state: "proposed", text: "8주차 핵심: 탄력성 = 변화율의 비율. 기말에 중점 공식 계산 1문제, 퀴즈 3도 같은 범위예요.", srcs: [["clip1", "원문 · 공지 12/01"], ["seg1", "전사 31:05"]] });
    N.blocks[i] = nb;
    const tmp = document.createElement("div"); tmp.innerHTML = blockHTML(nb); const el = tmp.firstElementChild; blk.replaceWith(el);
    if (!reduced()) anim(el, [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { dur: 180 });
    const ed = $(".ed", el); ed && ed.focus();
    if (t === "ai") streamAI(nb.id);
    if (!["div", "embed", "math", "clip", "seg"].includes(t) || true) { if (i === N.blocks.length - 1) insertAfter(i, { id: uid(), t: "p", text: "" }); }
    save();
  }
  // ---------- ⋮⋮ drag reorder ----------
  function dragBlock(blk, e) {
    e.preventDefault();
    const host = $("#blocks"), blocks = $$(".blk", host);
    blk.classList.add("dragging");
    const line = document.createElement("div"); line.className = "drop-line"; host.append(line);
    let target = null;
    const move = (ev) => {
      const y = ev.clientY; let best = null;
      blocks.forEach((b) => { if (b === blk) return; const r = b.getBoundingClientRect(); const mid = r.top + r.height / 2; const d = Math.abs(y - mid); if (!best || d < best.d) best = { b, d, after: y > mid, r }; });
      if (!best) return; target = best;
      const hr = host.getBoundingClientRect(); line.style.top = (best.after ? best.r.bottom : best.r.top) - hr.top - 1 + "px";
    };
    const up = async () => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", up); line.remove(); blk.classList.remove("dragging");
      if (!target) return;
      await flip($$(".blk", host), () => { target.after ? target.b.after(blk) : target.b.before(blk); }, { dur: 280, stagger: 10 });
      const order = $$(".blk", host).map((x) => x.dataset.id); N.blocks.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)); save();
    };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  }

  // ---------- 복습 노트 (study page type) ----------
  const UNITS = [
    { h: "가격탄력성이란", pre: "가격이 오르면 수요량은 얼마나 줄까?", body: "가격탄력성은 가격이 1% 변할 때 수요량이 몇 % 변하는지예요. 값이 1보다 크면 탄력적, 작으면 비탄력적이라고 해요.", quote: ["12:40", "탄력성은 결국 ‘얼마나 민감하냐’예요."], loc: "교재 p.138 · 강의와 자료 모두" },
    { h: "탄력적 vs 비탄력적", pre: "쌀과 영화표 중 어느 쪽이 더 탄력적일까?", body: "대체재가 많고 지출 비중이 크면 탄력적이에요. 필수재는 가격이 올라도 수요량이 잘 줄지 않아요.", loc: "교재 p.140" },
    { h: "중점 공식", pre: "왜 두 점의 평균으로 나눌까?", body: "오를 때와 내릴 때 같은 값을 얻으려고 변화율의 분모에 평균을 써요. 기말 계산 문제는 이 공식으로 나와요.", quote: ["31:05", "이거 기말에 계산 문제로 하나 나갑니다. 중점 공식은 꼭 외워 오세요."], loc: "교재 p.142 · 자료에만 있는 정의 포함" },
    { h: "총수입과 탄력성", pre: "가격을 올리면 매출은 늘까?", body: "비탄력적이면 가격을 올릴 때 총수입이 늘고, 탄력적이면 줄어요. 퀴즈 3의 응용 문항이 여기서 나와요.", loc: "교재 p.145" },
  ];
  const QS = [["가격이 10% 오를 때 수요량이 15% 줄면 탄력성은?", "1.5 · 탄력적"], ["탄력성 0.4인 재화의 가격을 올리면 총수입은?", "늘어요 · 비탄력적"]];
  function studyProgress() { const s = N.study; const n = s.read.length + s.q.length, tot = UNITS.length + QS.length; return { pct: Math.round(n / tot * 100), label: `${s.read.length}/${UNITS.length}` }; }
  function studyHTML() {
    const p = studyProgress(), s = N.study;
    return `<div class="study-head"><div class="row1"><span class="tag k-review">복습 노트</span><span class="t-cap">읽음 ${s.read.length}/${UNITS.length} · 확인 문제 ${s.q.length}/${QS.length} · 진도는 체크로만 세요</span><span class="sp"></span><span class="pct t-num" id="st-pct">${p.pct}%</span></div><div class="progress"><span id="st-bar" style="width:${p.pct}%"></span></div>
      <details class="t-cap muted"><summary style="cursor:pointer">무결성 · 청크 12 · 자가 테스트 2 · 체크포인트 4</summary><p style="margin:6px 0 0">전사 52:10 · 핵심 구간 6 · 초안 해시 7c1e…a04 · 공유본에는 진도가 따라가지 않아요.</p></details></div>
      <div class="draft-bar ${s.confirmed ? "ok" : ""}" id="draft-bar">${s.confirmed ? `<span class="tag ok">${icon("check")}확정</span><span class="t-sm">확인하고 저장했어요 · 이후 수정은 내 수정으로 남아요</span>` :
        `<span class="drv"><i></i>파생 · 근거 6</span><span class="t-sm">에이전트 초안 · 07:32 · 확인 전에는 초안으로만 보여요</span><span class="sp"></span>
         <button class="btn hold-btn" type="button" id="st-hold" aria-label="꾹 눌러 확인하고 저장"><span class="fill"></span><svg class="hold-ring" viewBox="0 0 20 20"><circle class="bg" cx="10" cy="10" r="8"/><circle class="fg" cx="10" cy="10" r="8" pathLength="1"/></svg><span>꾹 눌러 확인하고 저장</span></button>`}</div>
      <div style="display:grid;grid-template-columns:170px minmax(0,1fr);gap:28px">
        <nav class="toc" aria-label="목차">${UNITS.map((u, i) => `<a href="#u${i}" class="${s.read.includes(i) ? "done" : ""}" data-u="${i}"><span class="d"></span>${i + 1}. ${esc(u.h)}</a>`).join("")}<a href="#uq"><span class="d"></span>확인 문제</a></nav>
        <div>${UNITS.map((u, i) => `<section class="unit" id="u${i}"><div class="u-h"><span class="t-num" style="font-weight:1000;font-size:22px;letter-spacing:-.04em">${String(i + 1).padStart(2, "0")}</span><b style="font-size:18px">${esc(u.h)}</b></div>
            <div class="pre">먼저 생각해 보기 · ${esc(u.pre)}</div><p class="t-body" style="margin:0">${esc(u.body)}</p>
            ${u.quote ? `<div class="b-seg" style="margin-top:10px;padding:10px 12px"><div class="line"><b class="t-num" style="margin-right:8px">▶ ${u.quote[0]}</b>“${esc(u.quote[1])}”</div><p class="src" style="margin-top:6px">원문 · 8주차 강의 영상 · ${u.quote[0]} · 교수님 말</p></div>` : ""}
            <p class="src" style="margin-top:10px">위치 · ${esc(u.loc)}</p>
            <button class="readchk ${s.read.includes(i) ? "on" : ""}" type="button" data-read="${i}"><span class="bx"><svg viewBox="0 0 16 16"><path d="m3.2 8.4 3 3 6.6-6.8"/></svg></span>읽었어요</button></section>`).join("")}
          <section class="unit" id="uq"><div class="u-h"><b style="font-size:18px">확인 문제</b><span class="t-cap">${QS.length}개</span></div>
            ${QS.map(([q, a], i) => `<details style="padding:10px 12px;border-radius:10px;box-shadow:inset 0 0 0 1px var(--line);margin-bottom:8px" ${s.q.includes(i) ? "open" : ""}><summary style="cursor:pointer;font-weight:700">Q${i + 1}. ${esc(q)}</summary><p style="margin:8px 0">${esc(a)}</p><button class="readchk ${s.q.includes(i) ? "on" : ""}" type="button" data-q="${i}" style="margin-top:0"><span class="bx"><svg viewBox="0 0 16 16"><path d="m3.2 8.4 3 3 6.6-6.8"/></svg></span>맞혔어요</button></details>`).join("")}</section>
        </div></div>`;
  }
  function wireStudy() {
    const page = $(".npage-in");
    page.addEventListener("click", (e) => {
      const r = e.target.closest("[data-read], [data-q]"); if (!r) return;
      const key = r.dataset.read != null ? "read" : "q", i = +(r.dataset.read ?? r.dataset.q);
      const arr = N.study[key]; const on = arr.includes(i);
      N.study[key] = on ? arr.filter((x) => x !== i) : [...arr, i]; store.set("study", N.study);
      r.classList.toggle("on", !on);
      if (!on && !reduced()) $(".bx", r).animate([{ transform: "scale(.82)" }, { transform: "scale(1)" }], { duration: ms("--spring-success-dur"), easing: E.success });
      const p = studyProgress(); $("#st-pct").textContent = p.pct + "%"; $("#st-bar").style.width = p.pct + "%";
      $$(".toc a[data-u]").forEach((a) => a.classList.toggle("done", N.study.read.includes(+a.dataset.u)));
      const tp = $("#tree-pr"); if (tp) tp.textContent = p.label;
      Shell.syncStudy && Shell.syncStudy(p);
    });
    const hb = $("#st-hold");
    if (hb) holdButton(hb, () => {
      $("span:last-child", hb).textContent = "확정됨";
      N.study.confirmed = true; store.set("study", N.study);
      const st = $("#n-state"); if (st) { st.textContent = "확정"; st.classList.add("ok"); }
      setTimeout(() => {
        const bar = $("#draft-bar"); bar.classList.add("ok");
        bar.innerHTML = `<span class="tag ok">${icon("check")}확정</span><span class="t-sm">확인하고 저장했어요 · 해시 7c1e…a04에 묶임 · 이후 수정은 내 수정으로 남아요</span>`;
        if (!reduced()) anim(bar, [{ opacity: 0.4 }, { opacity: 1 }], { dur: 220 });
        Shell.resolveNeed && Shell.resolveNeed("draft");
        toast(`<span class="ok">${icon("check")}</span>복습 노트를 확정했어요`);
      }, 380);
    });
  }

  A.bus.addEventListener("note-add", (e) => {
    const src = D.INBOX.concat(D.RESUMED_ITEM).find((x) => x.id === e.detail); if (!src) return;
    const bl = loadBlocks("lec8");
    bl.splice(bl.length - 1, 0, { id: uid(), t: "clip", course: src.course, kind: src.kind, body: src.quote.replace(/<[^>]+>/g, ""), src: src.src });
    store.set("note-lec8", bl);
    if (N.cur === "lec8" && Shell.view === "notes") { N.blocks = bl; renderPage(); }
  });
  let shown = false;
  function onShow(id) { if (id) { open(id); shown = true; return; } if (!shown) { open(N.cur, { animate: true }); shown = true; } }
  function reset() { ["lec8", "study"].forEach((k) => store.del("note-" + k)); store.del("study"); N.study = { read: [0, 1], q: [], confirmed: false }; shown = false; }
  window.Notes = { onShow, open, streamAI, reset, studyProgress, N };
})();
