/* LMS-BOT v3 · trial B — 노트 (block pages) + 복습 노트 (locked study template).
   Slash menu, block drag handle, Space → AI block, inline ghost text (↵ / Esc), 근거 hover highlights sources,
   hold-to-confirm bound to the draft hash (library .hold-btn/.fill, components.css:17-25; demo.js:83-101). */
(() => {
  "use strict";
  const { $, $$, anim, enter, flip, thinkPill, toast, store, sleep, reduced, E, clamp } = window.M;
  const L = window.LMSB, ICON = L.ICON, cvar = L.cvar;
  const KEY = "lmsb:notes-v3";
  let uid = 0; const nid = () => "b" + Date.now().toString(36) + (uid++);

  const DEF = () => ({
    quiz: [
      { id: "q1", t: "h2", text: "범위" },
      { id: "q2", t: "clip", course: "econ", body: "퀴즈 3은 <mark>8주차 탄력성까지</mark> 다룹니다. 계산 문제 2문항이 포함됩니다.", src: "LMS 과제 · 11/28 14:02 · rev 1" },
      { id: "q3", t: "p", text: "가격탄력성 = 수요량 변화율 ÷ 가격 변화율. 교수님은 중점 공식을 쓰라고 했다 — 평균값으로 나누기." },
      { id: "q4", t: "math", text: "ε = (ΔQ / Q̄) ÷ (ΔP / P̄)" },
      { id: "q5", t: "seg", tc: "31:05", end: "32:40", text: "“기말에 계산 문제 하나는 꼭 낼 거예요. 탄력성 공식, 중점 공식으로요. 퀴즈 3에도 비슷한 게 나와요.”", src: "강의 8주차 · ▶ 31:05–32:40 · 전사" },
      { id: "q6", t: "callout", text: "계산기 지참 가능 — 강의에서만 말했고 공지엔 없어요.", tag: "영상에서만 ▶ 44:10" },
      { id: "q7", t: "h2", text: "할 일" },
      { id: "q8", t: "todo", text: "8주차 강의 31:05부터 다시 보기", done: true },
      { id: "q9", t: "todo", text: "탄력성 공식 손으로 두 번 써 보기", done: false },
      { id: "q10", t: "todo", text: "연습문제 3개 풀기", done: false },
      { id: "q11", t: "ai", state: "idle", prompt: "이 노트로 퀴즈 3 연습문제 3개 만들어 줘" },
      { id: "q12", t: "board" },
      { id: "q13", t: "p", text: "" },
    ],
    studyDone: false, reads: { u1: true },
  });
  let N = store.get(KEY, null) || DEF();
  let version = 12;
  const save = (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => { store.set(KEY, N); version++; const s = $("#noteSaved"); if (s) { s.textContent = `저장됨 · 방금 · 버전 ${version}`; anim(s, [{ opacity: .3 }, { opacity: 1 }], { dur: 280 }); } }, 350); }; })();
  let current = "quiz";

  // ---------- memo page ----------
  function blockHTML(b) {
    const ce = 'contenteditable="true" spellcheck="false"';
    let inner = "";
    switch (b.t) {
      case "h2": inner = `<h2 class="b-h2" ${ce} data-ph="제목">${b.text}</h2>`; break;
      case "h3": inner = `<h3 class="b-h3" ${ce} data-ph="소제목">${b.text}</h3>`; break;
      case "p": inner = `<p class="b-p" ${ce} data-ph="'/'로 블록 추가 · 빈 줄에서 Space로 에이전트">${b.text}</p>`; break;
      case "quote": inner = `<blockquote class="b-q" ${ce}>${b.text}</blockquote>`; break;
      case "divider": inner = `<hr class="b-hr">`; break;
      case "math": inner = `<div class="b-math" ${ce}>${b.text}</div>`; break;
      case "todo": inner = `<label class="b-todo${b.done ? " done" : ""}"><input type="checkbox" ${b.done ? "checked" : ""}><span class="box">${ICON("check")}</span><span class="tt" ${ce}>${b.text}</span></label>`; break;
      case "callout": inner = `<div class="b-callout"><span class="co-ic">${ICON("flag")}</span><div><span class="kind video">${ICON("play")}${b.tag || "메모"}</span><p ${ce}>${b.text}</p></div></div>`; break;
      case "clip": inner = `<div class="b-clip" data-src="clip"><div class="clip-h"><span class="orig">원문</span><span class="ci-course"><i class="sw" style="--c:${cvar(b.course || "econ")}"></i>${L.COURSE[b.course || "econ"].name}</span><span class="dim mono">${b.kind || "LMS"}</span></div><p>${b.body}</p><div class="src"><span>원문 · ${b.src}</span><span class="ok">${ICON("check")}본문 확인</span></div></div>`; break;
      case "seg": inner = `<div class="b-seg" data-src="seg"><button class="seg-play" aria-label="31:05부터 재생">${ICON("play")}</button><div class="seg-m"><div class="seg-h"><span class="mono tc">▶ ${b.tc}–${b.end}</span><span class="dim">강의 8주차 · 교수 발언</span></div><p>${b.text}</p><div class="seg-bar"><span></span></div><div class="src"><span>원문 · ${b.src}</span></div></div><div class="seg-frame" aria-hidden="true"><span>8주차</span><b>ε</b></div></div>`; break;
      case "board": inner = `<a class="b-board" href="#board"><div class="mini-board big" aria-hidden="true"><i></i><i></i><i></i><b></b><span></span></div><div><span class="sec-s">보드 임베드</span><b>기말 지도</b><small>카드 9 · 화살표 3 · 열기 ↗</small></div></a>`; break;
      case "ai": inner = aiHTML(b); break;
    }
    return `<div class="blk" data-id="${b.id}" data-t="${b.t}"><span class="blk-g"><button class="b-plus" aria-label="블록 추가" tabindex="-1">${ICON("plus")}</button><button class="b-grip" aria-label="끌어서 순서 바꾸기" tabindex="-1">${ICON("grip")}</button></span><div class="bc">${inner}</div></div>`;
  }
  function aiHTML(b) {
    if (b.state === "idle") return `<div class="b-ai idle"><div class="ai-h"><span class="ai-orb">${ICON("agent")}</span><span class="sec-s">AI 블록</span><span class="ci-chip"><span class="ci-dots"><b></b><b></b></span><span>읽는 것: 이 노트 · 공지 rev 2 · ▶31:05</span><span class="mono">예상 US$0.01</span></span></div><div class="ai-in"><input value="${b.prompt}" aria-label="에이전트에게"><button class="btn lime sm" data-ai="run">실행 <kbd>↵</kbd></button></div></div>`;
    const accepted = b.state === "accepted";
    return `<div class="b-ai ${b.state}"><div class="ai-h"><span class="ai-orb">${ICON("agent")}</span><span class="derived${accepted ? "" : " ghost"}" data-evid>${ICON("agent")}파생 · 근거 3</span>${accepted ? `<span class="okc">${ICON("check")}확정</span>` : ""}<span class="grow"></span><span class="ai-slot"></span></div>
      <div class="ai-out">${b.out || ""}</div>
      ${b.state === "proposed" ? `<div class="ai-src"><button class="srcchip" data-hl="seg">${ICON("play")}31:05</button><button class="srcchip" data-hl="clip">공지 rev 1</button><button class="srcchip" data-hl="math">교재 p.142</button></div><div class="ai-f"><span class="dim">에이전트 제안 · 내 블록은 바꾸지 않았어요</span><span class="grow"></span><button class="btn quiet sm" data-ai="reject">거절 <kbd>Esc</kbd></button><button class="btn lime sm" data-ai="accept">수락 <kbd>↵</kbd></button></div>` : ""}
      ${accepted ? `<div class="ai-src"><button class="srcchip" data-hl="seg">${ICON("play")}31:05</button><button class="srcchip" data-hl="clip">공지 rev 1</button><button class="srcchip" data-hl="math">교재 p.142</button></div>` : ""}</div>`;
  }
  const AI_TEXT = "1) 가격이 10% 오를 때 수요량이 15% 줄면 가격탄력성은? → 1.5, 탄력적. 2) P 4→6, Q 120→80을 중점 공식으로 → (40/100) ÷ (2/5) = 1.0, 단위탄력적. 3) 탄력성이 1.2인 재화의 값을 올리면 총수입은? → 줄어든다, 탄력적이라서.";
  function memoHTML() {
    return `<article class="page memo" id="page">
      <div class="cover" aria-hidden="true"><span class="cover-n">03</span><span class="cover-k mono">QUIZ · ECON · W8</span></div>
      <div class="page-in">
        <div class="pg-ico" aria-hidden="true">${ICON("notes")}</div>
        <h1 class="pg-title" contenteditable="true" spellcheck="false">퀴즈 3 대비</h1>
        <div class="props">
          <span class="prop"><span class="pk">과목</span><span class="pv"><i class="sw" style="--c:${cvar("econ")}"></i>경제학 기초</span></span>
          <span class="prop"><span class="pk">주차</span><span class="pv mono">8</span></span>
          <span class="prop"><span class="pk">유형</span><span class="pv">메모 · 내가 씀</span></span>
          <span class="prop"><span class="pk">마감</span><span class="pv mono">12/4(금) 18:00 KST</span></span>
          <span class="prop"><span class="pk">근거</span><span class="pv">2</span></span>
          <span class="grow"></span><span class="mono dim" id="noteSaved">저장됨 · 09:41 · 버전 ${version}</span>
        </div>
        <div class="blocks" id="blocks">${N.quiz.map(blockHTML).join("")}</div>
      </div>
    </article>
    <aside class="margin">
      <div class="mg-card agent"><div class="mg-h"><span class="ai-orb sm">${ICON("agent")}</span><b>에이전트</b><span class="mono dim">07:32</span></div><p>강의 ▶31:05 구간과 퀴즈 3 공지가 같은 범위예요. 보드 '기말 지도'에 연결을 제안해 뒀어요.</p><button class="srcchip" data-hl="seg">${ICON("play")}31:05</button> <button class="srcchip" data-hl="clip">공지 rev 1</button></div>
      <div class="mg-card"><div class="mg-h"><span class="av sm">하</span><b>여백 메모</b><span class="mono dim">어제</span></div><p>중점 공식 = 변화량을 <b>평균</b>으로 나눔. 시작값 아님!</p></div>
      <div class="mg-card ver"><div class="mg-h"><b>버전 기록</b></div><ul><li><span class="mono">09:41</span> 내가 할 일 체크</li><li><span class="mono">어제 23:12</span> 공식 블록 추가</li><li><span class="mono">어제 22:50</span> 처음 만듦</li></ul></div>
    </aside>`;
  }

  // ---------- 복습 노트 (study template, locked) ----------
  const UNITS = [
    { id: "u1", t: "가격탄력성이란", q: "가격이 1% 오르면 수요량은 몇 % 줄어들까?", body: "가격탄력성은 가격이 변할 때 수요량이 얼마나 민감하게 반응하는지를 나타낸다. 수요량 변화율을 가격 변화율로 나눈 값의 절댓값으로 본다.", quote: "“변화율끼리 나누는 거예요. 단위가 사라지니까 비교가 되죠.”", tc: "12:40", sum: "탄력성 = |수요량 변화율 ÷ 가격 변화율|", src: "강의 8주차 · ▶ 12:40 · 교재 p.140" },
    { id: "u2", t: "중점 공식", q: "가격이 4→6일 때와 6→4일 때 변화율이 왜 다를까?", body: "시작값으로 나누면 방향에 따라 값이 달라진다. 중점 공식은 변화량을 두 값의 평균으로 나눠 이 문제를 없앤다.", quote: "“기말에 계산 문제 하나는 꼭 낼 거예요. 탄력성 공식, 중점 공식으로요.”", tc: "31:05", sum: "변화량 ÷ 평균값 — 방향과 상관없이 같은 값", src: "강의 8주차 · ▶ 31:05 · 교재 p.142" },
    { id: "u3", t: "탄력적 · 비탄력적", q: "탄력성이 1보다 크면 값을 올릴 때 총수입은?", body: "탄력성이 1보다 크면 탄력적, 1보다 작으면 비탄력적이다. 탄력적인 재화는 가격을 올리면 총수입이 줄어든다.", quote: "“1을 기준으로 외우세요. 1보다 크면 소비자가 도망가요.”", tc: "38:20", sum: "1 기준: 크면 탄력적, 작으면 비탄력적", src: "강의 8주차 · ▶ 38:20" },
    { id: "u4", t: "퀴즈 3과 연결", q: "퀴즈 3의 계산 문제 2개는 어느 공식으로 풀까?", body: "공지 rev 2는 퀴즈 3 범위를 8주차 탄력성까지로 적었다. 강의 31:05 발언과 범위가 같아, 중점 공식 계산이 나올 가능성이 높다.", quote: "", tc: "", sum: "퀴즈 3 = 8주차 탄력성 · 중점 공식 계산 2문항", src: "공지 rev 2 · 강의 ▶ 31:05" },
  ];
  function studyHTML() {
    const reads = UNITS.filter((u) => N.reads[u.id]).length, done = N.studyDone;
    return `<article class="page study${done ? " confirmed" : ""}" id="page">
      <div class="study-head">
        <div class="sh-l">
          <p class="kicker"><a class="back-link" href="#notes/quiz">${ICON("chev")}노트</a><span class="kind">${ICON("flag")}복습 노트</span><span class="ci-course"><i class="sw" style="--c:${cvar("econ")}"></i>경제학 기초 · 8주차</span></p>
          <h1 class="pg-title">8주차 · 탄력성</h1>
          <div class="props">
            <span class="prop"><span class="pk">상태</span><span class="pv" id="studyState">${done ? `<span class="status done">${ICON("check")}확정 · 초안 a3f9</span>` : `<span class="needs-chip">확인 필요</span><span class="mono dim">초안 a3f9</span>`}</span></span>
            <span class="prop"><span class="pk">작성</span><span class="pv"><span class="derived">${ICON("agent")}파생 · 근거 3</span></span></span>
            <span class="prop"><span class="pk">진도</span><span class="pv"><span class="mono" id="readN">읽음 ${reads}/4</span></span></span>
          </div>
          <div class="progress" aria-label="읽음 진도"><span style="width:${reads * 25}%"></span></div>
        </div>
      </div>
      <div class="study-grid">
        <nav class="toc" aria-label="목차">${UNITS.map((u, i) => `<a href="#unit-${u.id}" class="${N.reads[u.id] ? "read" : ""}"><span class="mono">${i + 1}</span>${u.t}<i>${ICON("check")}</i></a>`).join("")}
          <details class="integ"><summary>무결성 세부</summary><p class="mono">청크 12 · 자기 점검 3 · 체크포인트 4 · 초안 a3f9</p></details></nav>
        <div class="units">${UNITS.map((u, i) => `<section class="unit" id="unit-${u.id}">
            <h2><span class="mono">${i + 1}</span>${u.t}</h2>
            <p class="preq"><b>읽기 전 질문</b>${u.q}</p>
            <p class="ub">${u.body}</p>
            ${u.quote ? `<blockquote class="pq">${u.quote}<cite class="mono">▶ ${u.tc} · 교수 발언 · 전사</cite></blockquote>` : ""}
            <p class="usum"><b>요약</b>${u.sum}</p>
            <div class="ufoot"><span class="src"><span>원문 · ${u.src}</span></span><label class="todo rc"><input type="checkbox" data-read="${u.id}" ${N.reads[u.id] ? "checked" : ""}><span class="box">${ICON("check")}</span><span class="tt">읽었어요</span></label></div>
          </section>`).join("")}
          <footer class="confirm-bar" id="confirmBar">
            ${done ? `<span class="status done">${ICON("check")}확정됨</span><span class="dim">확정 · 초안 a3f9 · 이후 고친 건 내 수정으로 남아요</span><span class="grow"></span><a class="btn quiet sm" href="#board">보드로 보내기</a>`
            : `<div><b>이 초안을 확인했나요?</b><span class="dim">지금 보고 있는 초안 a3f9에만 유효해요 · 꾹 눌러 확정</span></div><span class="grow"></span><button class="btn plate hold-btn" id="holdBtn"><span class="fill"></span><span class="hl">확인하고 저장</span></button>`}
          </footer>
        </div>
        <aside class="smargin">
          <div class="mg-card agent"><div class="mg-h"><span class="ai-orb sm">${ICON("agent")}</span><b>시험 포인트</b></div><p>2단원 중점 공식 계산이 퀴즈 3 계산 문제와 범위가 같아요.</p><button class="srcchip">${ICON("play")}31:05</button> <button class="srcchip">공지 rev 2</button></div>
          <div class="mg-card"><div class="mg-h"><b>교수 설명</b><span class="mono dim">▶ 38:20</span></div><p>“1을 기준으로 외우세요.” — 3단원 옆에 붙여 둠.</p></div>
          <div class="mg-card"><div class="mg-h"><b>공유</b></div><p class="dim">공유 사본에는 내 진도가 같이 가지 않아요.</p></div>
        </aside>
      </div>
    </article>`;
  }

  // ---------- render / bind ----------
  function render(which) {
    current = which || current;
    const host = $("#noteScroll");
    host.innerHTML = current === "study" ? studyHTML() : memoHTML();
    host.dataset.note = current;
    host.closest(".notes").classList.toggle("study-mode", current === "study");
    $$(".notes-tree button[data-note]").forEach((b) => b.classList.toggle("active", b.dataset.note === current));
    if (current === "study") bindStudy(); else bindMemo();
  }
  function bindMemo() {
    const blocks = $("#blocks");
    blocks.addEventListener("input", (e) => {
      const blk = e.target.closest(".blk"); if (!blk) return;
      const b = N.quiz.find((x) => x.id === blk.dataset.id); if (!b) return;
      if (e.target.closest("[contenteditable]")) b.text = e.target.closest("[contenteditable]").innerText.replace(/\n$/, "");
      slashCheck(e.target, blk, b); save();
    });
    blocks.addEventListener("change", (e) => {
      const blk = e.target.closest(".blk"); const b = N.quiz.find((x) => x.id === blk.dataset.id);
      if (e.target.type === "checkbox") { b.done = e.target.checked; blk.querySelector(".b-todo").classList.toggle("done", b.done); if (b.done && !reduced()) anim(blk.querySelector(".box"), [{ transform: "scale(.82)" }, { transform: "none" }], { dur: 510, ease: E.success }); save(); }
    });
    blocks.addEventListener("keydown", onKey);
    blocks.addEventListener("click", (e) => {
      const ai = e.target.closest("[data-ai]"); if (ai) { const blk = ai.closest(".blk"); aiAction(blk.dataset.id, ai.dataset.ai); return; }
      if (e.target.closest(".b-plus")) { const blk = e.target.closest(".blk"); const nb = { id: nid(), t: "p", text: "" }; insertAfter(blk.dataset.id, nb); focusBlock(nb.id); openSlash($(`.blk[data-id="${nb.id}"] [contenteditable]`), nb, true); }
      if (e.target.closest(".seg-play")) playSeg(e.target.closest(".b-seg"));
    });
    blocks.addEventListener("pointerdown", (e) => { const g = e.target.closest(".b-grip"); if (g) dragBlock(e, g.closest(".blk")); });
    // 근거 hover → highlight sources (margin chips + AI chips)
    $("#noteScroll").addEventListener("pointerover", (e) => { const c = e.target.closest("[data-hl]"); $$(".blk.src-hl").forEach((x) => x.classList.remove("src-hl")); if (!c) return; const blk = $(`.blk[data-t="${c.dataset.hl}"]`); blk && blk.classList.add("src-hl"); });
    $("#blocks .b-ai.idle input") && $("#blocks .b-ai.idle input").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); aiAction(e.target.closest(".blk").dataset.id, "run"); } });
  }
  function onKey(e) {
    const ed = e.target.closest("[contenteditable]"); const blk = e.target.closest(".blk"); if (!blk) return;
    const b = N.quiz.find((x) => x.id === blk.dataset.id);
    if (slash.open) {
      if (e.key === "ArrowDown") { e.preventDefault(); slash.i = Math.min(slash.list.length - 1, slash.i + 1); paintSlash(); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); slash.i = Math.max(0, slash.i - 1); paintSlash(); return; }
      if (e.key === "Enter") { e.preventDefault(); applySlash(slash.list[slash.i]); return; }
      if (e.key === "Escape") { e.preventDefault(); closeSlash(); return; }
    }
    if (!ed) return;
    if (e.key === " " && !ed.innerText.trim() && b.t === "p") { e.preventDefault(); b.t = "ai"; b.state = "idle"; b.prompt = "이 노트 요약해 줘"; rerenderBlock(b); const inp = $(`.blk[data-id="${b.id}"] input`); inp && (inp.focus(), inp.select()); bindAIInput(b.id); save(); return; }
    if (e.key === "Enter" && !e.shiftKey && ["p", "h2", "h3", "todo", "quote"].includes(b.t)) {
      e.preventDefault(); const nb = { id: nid(), t: b.t === "todo" ? "todo" : "p", text: "", done: false }; insertAfter(b.id, nb); focusBlock(nb.id); return;
    }
    if (e.key === "Backspace" && !ed.innerText.trim() && N.quiz.length > 1) {
      e.preventDefault(); const i = N.quiz.indexOf(b); const prev = N.quiz[i - 1];
      const rest = $$("#blocks .blk").filter((x) => x !== blk);
      flip(rest, () => { N.quiz.splice(i, 1); blk.remove(); }); save(); if (prev) focusBlock(prev.id, true); return;
    }
  }
  function bindAIInput(id) { const inp = $(`.blk[data-id="${id}"] .b-ai.idle input`); inp && inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); aiAction(id, "run"); } if (e.key === "Escape") { const b = N.quiz.find((x) => x.id === id); b.t = "p"; b.text = ""; rerenderBlock(b); focusBlock(id); } }); }
  function insertAfter(id, nb) {
    const i = N.quiz.findIndex((x) => x.id === id);
    N.quiz.splice(i + 1, 0, nb);
    const blk = $(`.blk[data-id="${id}"]`); const tmp = document.createElement("div"); tmp.innerHTML = blockHTML(nb);
    const rest = $$("#blocks .blk").slice(i + 1);
    flip(rest, () => blk.after(tmp.firstElementChild), { dur: 180 });
    enter($(`.blk[data-id="${nb.id}"]`), { y: 4, dur: 180 });
    save();
  }
  function rerenderBlock(b) { const blk = $(`.blk[data-id="${b.id}"]`); const tmp = document.createElement("div"); tmp.innerHTML = blockHTML(b); blk.replaceWith(tmp.firstElementChild); }
  function focusBlock(id, end) { const ed = $(`.blk[data-id="${id}"] [contenteditable]`); if (!ed) return; ed.focus(); const r = document.createRange(); r.selectNodeContents(ed); r.collapse(!!end ? false : false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }

  // slash menu
  const SLASH = [
    { t: "p", n: "텍스트", k: "본문", ic: "text" }, { t: "h2", n: "제목 2", k: "##", ic: "text" }, { t: "h3", n: "제목 3", k: "###", ic: "text" },
    { t: "todo", n: "할 일", k: "[]", ic: "check" }, { t: "callout", n: "콜아웃", k: "", ic: "flag" }, { t: "quote", n: "인용", k: "\"", ic: "text" },
    { t: "divider", n: "구분선", k: "---", ic: "minus" }, { t: "math", n: "수식", k: "$$", ic: "plus" },
    { t: "seg", n: "전사 구간", k: "▶", ic: "play" }, { t: "clip", n: "LMS 클립", k: "원문", ic: "link" }, { t: "board", n: "보드 임베드", k: "", ic: "board" },
    { t: "ai", n: "AI 블록", k: "Space", ic: "agent", agent: true },
  ];
  const slash = { open: false, i: 0, list: SLASH, b: null, ed: null };
  function slashCheck(ed, blk, b) {
    const txt = (ed.innerText || "");
    const m = txt.match(/(^|\s)\/([^\s/]*)$/);
    if (m && ["p", "h2", "h3"].includes(b.t)) { if (!slash.open) openSlash(ed, b); slash.q = m[2]; slash.list = SLASH.filter((s) => !slash.q || s.n.includes(slash.q) || s.t.includes(slash.q)); slash.i = 0; paintSlash(); }
    else if (slash.open) closeSlash();
  }
  function openSlash(ed, b, fromPlus) {
    slash.open = true; slash.b = b; slash.ed = ed; slash.list = SLASH; slash.i = 0; slash.q = "";
    let m = $("#slashMenu"); if (!m) { m = document.createElement("div"); m.id = "slashMenu"; m.className = "slash"; m.setAttribute("role", "listbox"); document.body.append(m); }
    const r = (fromPlus ? ed : (getSelection().rangeCount ? getSelection().getRangeAt(0) : ed)).getBoundingClientRect();
    const top = Math.min(innerHeight - 380, (r.bottom || ed.getBoundingClientRect().bottom) + 8);
    m.style.left = Math.max(12, (r.left || ed.getBoundingClientRect().left) - 6) + "px"; m.style.top = top + "px"; m.hidden = false;
    paintSlash();
    anim(m, [{ opacity: 0, transform: "translateY(-4px) scale(.98)" }, { opacity: 1, transform: "none" }], { dur: 160, ease: E.out });
  }
  function paintSlash() {
    const m = $("#slashMenu"); if (!m) return;
    m.innerHTML = `<div class="sl-h sec-s">블록 넣기${slash.q ? ` · “${slash.q}”` : ""}</div>` + (slash.list.map((s, i) => `<div class="sl-row${i === slash.i ? " on" : ""}${s.agent ? " agent" : ""}" data-i="${i}" role="option" aria-selected="${i === slash.i}"><span class="ck-ic">${ICON(s.ic)}</span><span>${s.n}</span>${s.k ? `<kbd>${s.k}</kbd>` : ""}</div>`).join("") || `<p class="ck-empty">없어요</p>`);
    m.onmousedown = (e) => { e.preventDefault(); const r = e.target.closest(".sl-row"); if (r) applySlash(slash.list[+r.dataset.i]); };
  }
  function closeSlash() { slash.open = false; const m = $("#slashMenu"); if (m) m.hidden = true; }
  function applySlash(s) {
    if (!s) return closeSlash();
    const b = slash.b; closeSlash();
    const txt = (b.text || "").replace(/(^|\s)\/[^\s/]*$/, "$1").trim();
    Object.assign(b, { t: s.t, text: txt });
    if (s.t === "todo") b.done = false;
    if (s.t === "callout") { b.tag = "메모"; b.text = txt || "중요한 것"; }
    if (s.t === "seg") Object.assign(b, { tc: "38:20", end: "39:05", text: "“1을 기준으로 외우세요. 1보다 크면 소비자가 도망가요.”", src: "강의 8주차 · ▶ 38:20–39:05 · 전사" });
    if (s.t === "clip") Object.assign(b, { course: "econ", body: "12/4(금) 18:00 마감. 계산 문제 2문항 포함.", src: "LMS 공지 · 12/01 09:00 · rev 2" });
    if (s.t === "math") b.text = txt || "TR = P × Q";
    if (s.t === "ai") Object.assign(b, { state: "idle", prompt: txt || "이 노트 요약해 줘" });
    rerenderBlock(b); save();
    const nb = $(`.blk[data-id="${b.id}"]`); enter(nb, { y: 4, dur: 180 });
    if (s.t === "ai") { bindAIInput(b.id); const inp = $("input", nb); inp && inp.focus(); }
    else focusBlock(b.id, true);
  }
  document.addEventListener("pointerdown", (e) => { if (slash.open && !e.target.closest("#slashMenu")) closeSlash(); });

  // AI block (M9 adapted): thinking pill → streamed words → 근거 chips → ↵ accept / Esc reject
  async function aiAction(id, what) {
    const b = N.quiz.find((x) => x.id === id); if (!b) return;
    if (what === "run") {
      const inp = $(`.blk[data-id="${id}"] input`); if (inp) b.prompt = inp.value;
      b.state = "running"; b.out = ""; rerenderBlock(b);
      const slot = $(`.blk[data-id="${id}"] .ai-slot`), out = $(`.blk[data-id="${id}"] .ai-out`);
      const tp = thinkPill(slot, "노트·공지 읽는 중"); L.setAgent(true, "노트 읽는 중");
      await sleep(reduced() ? 200 : 1000); tp.set("문제 쓰는 중");
      const words = AI_TEXT.split(" ");
      if (reduced()) out.textContent = AI_TEXT;
      else for (let i = 0; i < words.length; i++) { const s = document.createElement("span"); s.textContent = words[i] + " "; out.append(s); s.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, fill: "both" }); if (i < 60) await sleep(22); }
      tp.done("제안 준비됨 · 확인 필요"); L.setAgent(false);
      await sleep(300);
      b.state = "proposed"; b.out = AI_TEXT; rerenderBlock(b);
      const f = $(`.blk[data-id="${id}"] .ai-f`); f && anim(f, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { dur: 280, ease: E.out });
      pendingAI = id; save(); return;
    }
    if (what === "accept") { b.state = "accepted"; rerenderBlock(b); pendingAI = null; save(); const ok = $(`.blk[data-id="${id}"] .okc`); ok && anim(ok, [{ transform: "scale(.8)", opacity: 0 }, { transform: "none", opacity: 1 }], { dur: 490, ease: E.snap }); toast(`<span>AI 블록을 수락했어요 · 파생 · 근거 3</span><button class="btn quiet sm" onclick="LMSB.notes.undoAI('${id}');this.closest('.toast')._kill()">되돌리기</button>`, { agent: true }); }
    if (what === "reject") { b.state = "idle"; b.out = ""; rerenderBlock(b); bindAIInput(id); pendingAI = null; save(); toast("제안을 버렸어요 · 내 블록은 그대로예요"); }
  }
  let pendingAI = null;
  addEventListener("keydown", (e) => {
    if (document.documentElement.dataset.view !== "notes" || !pendingAI || e.target.closest("input, [contenteditable='true']")) return;
    if (e.key === "Enter") { e.preventDefault(); aiAction(pendingAI, "accept"); }
    if (e.key === "Escape") { e.preventDefault(); aiAction(pendingAI, "reject"); }
  });
  function playSeg(seg) {
    const btn = $(".seg-play", seg), bar = $(".seg-bar span", seg), tc = $(".tc", seg);
    if (seg._a) { seg._a.cancel(); seg._a = null; btn.innerHTML = ICON("play"); return; }
    btn.innerHTML = ICON("pause-f");
    seg._a = bar.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: 9500, easing: "linear", fill: "forwards" });
    let s = 31 * 60 + 5; const iv = setInterval(() => { s++; if (tc) tc.textContent = `▶ ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}–32:40`; }, 1000);
    seg._a.finished.then(() => { clearInterval(iv); btn.innerHTML = ICON("play"); seg._a = null; }).catch(() => clearInterval(iv));
  }
  // block drag reorder (⋮⋮)
  function dragBlock(e, blk) {
    e.preventDefault();
    const all = $$("#blocks .blk"), y0 = e.clientY, r0 = blk.getBoundingClientRect();
    blk.classList.add("dragging"); let idx = all.indexOf(blk), target = idx;
    const line = document.createElement("div"); line.className = "drop-line"; $("#blocks").append(line);
    const mv = (ev) => {
      const dy = ev.clientY - y0; blk.style.transform = `translateY(${dy}px)`;
      const mid = r0.top + r0.height / 2 + dy; target = all.length;
      for (let i = 0; i < all.length; i++) { const r = all[i].getBoundingClientRect(); if (mid < r.top + r.height / 2) { target = i; break; } }
      const ref = all[Math.min(target, all.length - 1)], rr = ref.getBoundingClientRect(), hb = $("#blocks").getBoundingClientRect();
      line.style.top = ((target >= all.length ? rr.bottom : rr.top) - hb.top - 1) + "px";
    };
    const up = () => {
      removeEventListener("pointermove", mv); removeEventListener("pointerup", up); line.remove();
      blk.classList.remove("dragging"); blk.style.transform = "";
      const b = N.quiz.splice(idx, 1)[0]; const t = target > idx ? target - 1 : target; N.quiz.splice(t, 0, b);
      flip($$("#blocks .blk"), () => { const ref = $$("#blocks .blk").filter((x) => x !== blk)[t]; ref ? ref.before(blk) : $("#blocks").append(blk); }, { dur: 280 });
      save();
    };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  }

  // study bindings: read checks, hold-to-confirm
  function bindStudy() {
    $$("[data-read]").forEach((inp) => inp.addEventListener("change", () => {
      N.reads[inp.dataset.read] = inp.checked; save();
      const reads = UNITS.filter((u) => N.reads[u.id]).length;
      $("#readN").textContent = `읽음 ${reads}/4`; $(".study .progress span").style.width = reads * 25 + "%";
      $$(".toc a").forEach((a, i) => a.classList.toggle("read", !!N.reads[UNITS[i].id]));
      if (inp.checked && !reduced()) anim(inp.nextElementSibling, [{ transform: "scale(.82)" }, { transform: "none" }], { dur: 510, ease: E.success });
    }));
    const hb = $("#holdBtn"); if (!hb) return;
    let t = null;
    const start = (e) => { e.preventDefault(); hb.classList.add("holding"); t = setTimeout(confirmStudy, 900); };
    const cancel = () => { if (!t) return; clearTimeout(t); t = null; hb.classList.remove("holding"); };
    hb.addEventListener("pointerdown", start); hb.addEventListener("pointerup", cancel); hb.addEventListener("pointerleave", cancel);
    hb.addEventListener("keydown", (e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) start(e); });
    hb.addEventListener("keyup", (e) => { if (e.key === " " || e.key === "Enter") cancel(); });
  }
  function confirmStudy() {
    N.studyDone = true; save();
    L.S.needs = L.S.needs.filter((n) => n.kind !== "초안");
    $("#needsCount").textContent = L.S.needs.length;
    const hb = $("#holdBtn"); hb.classList.remove("holding"); hb.classList.add("done");
    $(".hl", hb).innerHTML = `${ICON("check")}확정됨`;
    const ck = $("svg", hb); ck && anim(ck, [{ strokeDasharray: 20, strokeDashoffset: 20 }, { strokeDasharray: 20, strokeDashoffset: 0 }], { dur: 220 });
    $("#studyState").innerHTML = `<span class="status done">${ICON("check")}확정 · 초안 a3f9</span>`;
    enter($("#studyState .status"), { y: 0, s: .9, dur: 490, ease: E.snap });
    setTimeout(() => { render("study"); toast(`<span>복습 노트를 확정했어요 · 필요해요 ${L.S.needs.length}건 남음</span>`); }, 900);
  }

  // ---------- API ----------
  L.notes = {
    enter(sub) { render(sub === "study" ? "study" : sub === "quiz" ? "quiz" : current); $("#noteScroll").scrollTop = 0; },
    addClip(it) { N.quiz.splice(N.quiz.length - 1, 0, { id: nid(), t: "clip", course: it.course, body: it.body, src: it.src, kind: it.kind }); save(); },
    addFromBoard(items) { items.forEach((it) => N.quiz.splice(N.quiz.length - 1, 0, it.type === "sticky" ? { id: nid(), t: "p", text: it.text } : { id: nid(), t: "clip", course: it.course || "econ", body: `<b>${it.title}</b> — ${it.body}`, src: it.src || "보드" })); save(); },
    undoAI(id) { const b = N.quiz.find((x) => x.id === id); if (b) { b.state = "idle"; b.out = ""; save(); render("quiz"); } },
    runAI() { const b = N.quiz.find((x) => x.t === "ai"); if (b) { b.state = "idle"; aiAction(b.id, "run"); } },
    reset() { store.del(KEY); N = DEF(); render(); },
  };
  $$(".notes-tree button[data-note]").forEach((b) => b.addEventListener("click", () => L.go("notes", b.dataset.note)));
  $$(".notes-tree .fold").forEach((b) => b.addEventListener("click", () => { const sub = b.nextElementSibling; if (sub && sub.classList.contains("sub")) sub.hidden = !sub.hidden; }));
})();
