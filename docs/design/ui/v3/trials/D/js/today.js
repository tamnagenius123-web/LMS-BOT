/* 오늘 — identity, needs-you, status strip (+ agents room: Fleet tree × pipeline Gantt), inbox, rail. */
(function () {
  'use strict';
  const L = window.LMS, { $, $$, h, icon } = L;
  const S = { // live state of this view
    run: JSON.parse(JSON.stringify(L.RUN)),
    items: L.ITEMS.slice(),
    needs: L.NEEDS.slice(),
    done: new Set(L.store.get('today:done', [])),
    filter: null, sel: 0, multi: new Set(), roomOpen: false, resumed: false,
  };
  L.todayState = S;

  const newCount = () => S.items.filter((i) => !S.done.has(i.id)).length;
  const heroText = () => {
    const n = S.items.length, cancel = S.items.filter((i) => i.k === 'cancel').length;
    return `오늘 새로 온 <span class="stk">${n}건</span> · 휴강 ${cancel}`;
  };
  const collectedN = () => Object.values(S.run.s).filter((x) => x.c === 'collected').length;
  const verdict = () => (collectedN() === 6 ? '완료 6/6' : `부분 성공 ${collectedN()}/6`);
  const missing = () => {
    const m = L.COURSES.filter((c) => S.run.s[c.id].c !== 'collected');
    return m.map((c) => `${c.name}(${L.WORD[S.run.s[c.id].c]})`).join('과 ');
  };

  /* ---------------- templates ---------------- */
  const chipTpl = (c) => {
    const st = S.run.s[c.id];
    const tail = st.c === 'collected' ? (st.n ? `<b class="cn-n num">+${st.n}</b>` : '<span class="cn-z">새 항목 없음</span>')
      : st.c === 'failed' ? '<span class="cn-z">모름</span>' : st.c === 'auth' ? '<span class="cn-z">모름</span>' : '<span class="cn-z">…</span>';
    return `<button class="cchip c-${c.color}" data-course="${c.id}" data-st="${st.c}" aria-pressed="${S.filter === c.id}" aria-label="${c.name} ${L.WORD[st.c]}">
      <span class="cc-top"><span class="sw"></span><span class="cc-name">${c.name}</span>${st.c === 'auth' ? '<span class="need-badge dot" aria-hidden="true"></span>' : ''}</span>
      <span class="cc-bot">${L.stChip(st.c)}${tail}</span></button>`;
  };
  const sortedCourses = () => L.COURSES.slice().sort((a, b) => L.ORDER[S.run.s[a.id].c] - L.ORDER[S.run.s[b.id].c]);

  const needTpl = (n) => {
    const rest = S.needs.length - 1;
    const c = L.course(n.course);
    const trace = n.trace ? `<ol class="nd-trace" aria-label="멈춘 기록">${n.trace.map((t, i) => `<li><span class="tk">${icon(i === 2 ? 'pause' : i === 1 ? 'retry' : 'clock', 's')}</span><span class="num">${t.slice(0, 8)}</span> ${t.slice(9)}</li>`).join('')}</ol>` : `<div class="nd-trace nd-trace-c"><span class="sw c-${c.color}"></span>${c.name}<span class="sep">·</span>${n.kind === 'draft' ? '초안 해시 #a41c' : '후보 2개'}</div>`;
    const wait = n.wait ? ` · <span class="num">${n.since}</span>부터 <b class="num" id="ndWait">${n.wait[0]}:${String(n.wait[1]).padStart(2, '0')}</b> 대기` : '';
    return `<section class="needs" id="needs" data-need="${n.id}" aria-label="지금 필요해요">
      <span class="need-rule"></span>
      <div class="nd-main">
        <div class="nd-top"><span class="need-chip">${icon(n.kind === 'login' ? 'lock' : n.kind === 'draft' ? 'note' : 'cal', 's')}지금 필요해요</span><span class="t-cap muted">${n.kind === 'login' ? '로그인' : n.kind === 'draft' ? '초안 확인' : '날짜 후보'} · 대기열 1/${S.needs.length}</span></div>
        <h2 class="t-title nd-title">${n.title}</h2>
        <p class="t-label soft nd-cons">${n.cons}${wait}</p>
      </div>
      ${trace}
      <div class="nd-act">
        <button class="btn" id="ndGo">${n.action} <span class="arr">→</span></button>
        ${rest > 0 ? `<button class="btn quiet sm" id="ndMore" aria-expanded="false">+${rest} 확인할 것 ${icon('chevd', 's')}</button>` : ''}
      </div>
      <div class="nd-pop" id="ndPop" hidden>${S.needs.slice(1).map((x) => `<button class="nd-pop-row" data-need="${x.id}"><span class="sw c-${L.course(x.course).color}"></span><span><b>${x.title}</b><small>${x.cons}</small></span><span class="lnk">${x.action} ${icon('chev', 's')}</span></button>`).join('')}</div>
    </section>`;
  };
  const kindIcon = { cancel: 'x', video: 'film', due: 'clock', draft: 'note', notice: 'note', change: 'retry' };
  const itemTpl = (it, i) => {
    const c = L.course(it.course);
    return `<article class="item c-${c.color}" data-id="${it.id}" data-course="${it.course}" tabindex="0" aria-label="${c.name} ${it.kind} ${it.title}">
      <div class="it-kind"><span class="kind k-${it.k}">${icon(kindIcon[it.k] || 'note', 's')}${it.kind}</span></div>
      <div class="it-body">
        <div class="it-h"><span class="it-course"><span class="sw"></span>${c.name}</span><span class="sep">·</span><span class="num muted">${it.t}</span>${it.k === 'video' ? '<span class="only-v">공지에 없음</span>' : ''}</div>
        <h3 class="t-title it-title">${it.title}</h3>
        <p class="it-sum"><span class="drv"><span class="orb-s"></span>파생</span>${it.sum}</p>
        <blockquote class="quote">${it.tc ? `<button class="tc" data-act="play">${icon('play', 's')}<span class="num">${it.tc}</span></button>` : ''}${it.quote}</blockquote>
        ${L.srcLine(it.src)}
        <p class="it-why">${icon('eye', 's')}${it.why}</p>
        ${it.cand ? `<div class="it-cand"><span class="t-cap muted">후보</span><button class="cand-b" data-act="cand" data-day="4">12/4(금) <small>강의일 기준</small></button><button class="cand-b" data-act="cand" data-day="11">12/11(금) <small>오늘 기준</small></button></div>` : ''}
      </div>
      <div class="it-act">
        <button class="act" data-act="board" title="보드에 올리기 (B)">${icon('board')}<span>보드에</span><kbd>B</kbd></button>
        <button class="act" data-act="note" title="노트에 담기 (N)">${icon('note')}<span>노트에</span><kbd>N</kbd></button>
        ${it.k === 'draft' ? `<button class="act" data-act="review" title="초안 검토">${icon('eye')}<span>검토</span></button>` : it.k === 'video' ? `<button class="act" data-act="calendar" title="캘린더에서 확정 (C)">${icon('cal')}<span>확정</span><kbd>C</kbd></button>` : ''}
        <button class="act quiet" data-act="seen" title="봤어요 (⌫)">${icon('check')}<span>봤어요</span></button>
      </div>
    </article>`;
  };

  /* ---------------- rail ---------------- */
  const railTpl = () => {
    const H0 = 9, H1 = 17, PX = 54; // 54px per hour
    const y = (hh) => (hh - H0) * PX;
    const hours = Array.from({ length: H1 - H0 + 1 }, (_, i) => H0 + i);
    const classes = L.CLASSES_TODAY.map((k) => {
      const c = L.course(k.course), st = S.run.s[k.course];
      return `<div class="tl-ev c-${c.color} ${k.cancel ? 'cancel' : ''}" style="top:${y(k.s)}px;height:${(k.e - k.s) * PX - 4}px" data-course="${k.course}">
        <span class="ev-r1"><b>${c.name}</b><span class="num">${k.label}</span></span>${k.cancel ? '<span class="tape">휴강</span><span class="ev-note">공지 본문 rev 2 · 원문 보기</span>' : `<span class="ev-note">${k.course === 'text' && st.c !== 'collected' ? icon('lock', 's') + '공지 확인 전 · 인증 대기' : k.course === 'text' ? '실습 · 노트북 지참' : k.note}</span>`}</div>`;
    }).join('');
    const dl = L.DEADLINES.map((d) => {
      const c = L.course(d.course);
      const stale = d.stale && S.run.s.text.c !== 'collected';
      const when = d.id === 'd2' && S.resumed ? '12/9(수) 23:59' : d.when, dd = d.id === 'd2' && S.resumed ? 'D-6' : d.d;
      return `<div class="dl c-${c.color}"><span class="dl-n t-num-m" data-v="${dd}">${dd}</span><div><b class="t-title">${d.title}</b><span class="t-label soft">${c.name} · <span class="num">${when}</span></span><small class="t-cap muted">${stale ? icon('lock', 's') + d.note : d.id === 'd2' && S.resumed ? '본문 rev 3 · 마감 연장됨' : d.note}</small></div></div>`;
    }).join('');
    const todos = L.TODOS.map((t) => `<label class="todo" data-id="${t.id}"><input type="checkbox" class="sr"><span class="box">${icon('check', 's')}</span><span class="tx">${t.text}</span><span class="sw c-${L.course(t.course).color}"></span></label>`).join('');
    return `
      <section class="rcard">
        <header class="sec-h"><h3 class="t-section">오늘 수업</h3><span class="sp"></span><span class="t-cap muted">유세인트 시간표</span></header>
        <div class="tl" style="height:${(H1 - H0) * PX}px">
          ${hours.map((hh) => `<span class="tl-h num" style="top:${y(hh)}px">${String(hh).padStart(2, '0')}</span>`).join('')}
          ${classes}
          <div class="tl-now" style="top:${y(L.NOW.h)}px"><b class="num">09:41</b></div>
        </div>
      </section>
      <section class="rcard">
        <header class="sec-h"><h3 class="t-section">다가오는 마감</h3><span class="sp"></span><a class="lnk" href="?view=calendar" data-go="calendar">캘린더 ${icon('chev', 's')}</a></header>
        <div class="dls">${dl}</div>
      </section>
      <section class="rcard">
        <header class="sec-h"><h3 class="t-section">내 할 일</h3><span class="sp"></span><span class="t-cap muted" id="todoCnt"><span class="num">0</span>/3</span></header>
        <div class="todos" id="todos">${todos}</div>
        <div class="todos-done" id="todosDone" hidden><span class="t-cap muted">끝낸 것</span></div>
      </section>
      <section class="rcard cont">
        <header class="sec-h"><h3 class="t-section">이어서 하기</h3></header>
        <a class="cont-card" href="?view=board" data-go="board">
          <span class="mini-board" aria-hidden="true"><i class="mb-f"></i><i class="mb-c a"></i><i class="mb-c b"></i><i class="mb-s"></i><i class="mb-s s2"></i><svg viewBox="0 0 200 110"><path d="M70 40 C100 40 104 70 132 70" /></svg></span>
          <span><b class="t-title">기말 지도</b><small class="t-cap muted">보드 · 경제학 기초 · 어제 23:12</small></span>${icon('chev')}
        </a>
      </section>`;
  };

  /* ---------------- agents room: Fleet tree × pipeline Gantt (README #12 + #8) ---------------- */
  const LANES = [
    { id: 'text', name: '텍스트 분석' }, { id: 'fin', name: '금융시장론' }, { id: 'da', name: '데이터 분석 입문' },
    { id: 'econ', name: '경제학 기초' }, { id: 'econ-tr', sub: 'econ', name: '8주차 영상 전사', note: '6/6 청크' }, { id: 'econ-st', sub: 'econ', name: '복습 노트 초안', note: '확인 필요' },
    { id: 'poem', name: '현대시 읽기' }, { id: 'poem-tr', sub: 'poem', name: '7주차 영상 전사', note: '4/4 청크' }, { id: 'write', name: '전공 글쓰기' },
  ];
  // seconds after 07:30:00
  const STAGES = {
    text: [['로그인', 12, 41, 'fail']],
    fin: [['로그인', 12, 18], ['목록', 18, 34], ['본문', 34, 70, 'fail']],
    da: [['로그인', 12, 17], ['목록', 17, 29], ['본문', 29, 48], ['요약', 48, 62]],
    econ: [['로그인', 12, 18], ['목록', 18, 31], ['본문', 31, 52], ['요약', 52, 80]],
    'econ-tr': [['전사', 52, 100]], 'econ-st': [['복습 초안', 100, 132, 'draft']],
    poem: [['로그인', 12, 16], ['목록', 16, 27], ['본문', 27, 51], ['요약', 51, 95]],
    'poem-tr': [['전사', 38, 92]],
    write: [['로그인', 12, 19], ['목록', 19, 33], ['본문', 33, 70], ['요약', 70, 108]],
  };
  const T1 = 150; // axis end (07:32:30)
  const roomTpl = () => {
    const cards = LANES.map((ln) => {
      const sub = !!ln.sub, st = sub ? null : S.run.s[ln.id], c = L.course(ln.sub || ln.id);
      const pill = sub ? (ln.id === 'econ-st' ? '<span class="status st-draft">확인 필요</span>' : '<span class="status st-ok">완료</span>')
        : st.c === 'auth' ? '<span class="status s-need">필요해요</span>' : st.c === 'failed' ? '<span class="status fail">실패</span>' : st.c === 'collected' ? '<span class="status done">수집됨</span>' : `<span class="status">${L.WORD[st.c]}</span>`;
      const line = sub ? `${ln.note}` : st.c === 'auth' ? '세션 만료 · 자동 로그인 1회 · 멈춤' : st.c === 'failed' ? '본문 단계에서 멈춤 · 새 항목 모름' : st.c === 'collected' ? `새 항목 ${st.n}건 · <span class="num">${st.t}</span>` : '…';
      const act = !sub && st.c === 'auth' ? '<button class="btn sm volt" data-act="takeover">이어받기</button>' : !sub && st.c === 'failed' ? '<button class="btn sm ghost" data-act="retry" title="이 과목만 다시">다시</button>' : '';
      return `<article class="agent-card fl-card ${sub ? 'sub' : ''} c-${c.color}" data-lane="${ln.id}" data-course="${ln.sub || ln.id}">
        <h4><span class="fl-n">${sub ? '' : '<span class="sw"></span>'}${ln.name}</span>${pill}</h4>
        <p class="model">${line}</p>${act}</article>`;
    }).join('');
    const x = (s) => (s / T1) * 100;
    const lanes = LANES.map((ln) => `<div class="g-lane" data-lane="${ln.id}">${(STAGES[ln.id] || []).map(([n, a, b, f], i) => `<span class="bar g-bar ${f || ''}" data-lane="${ln.id}" data-i="${i}" data-a="${a}" data-b="${b}" style="left:${x(a)}%;width:calc(${x(b - a)}% - 3px)"><span>${f === 'fail' ? icon('x', 's') : f === 'draft' ? '' : icon('check', 's')}${n}</span></span>`).join('')}
        ${ln.id === 'text' && S.run.s.text.c === 'auth' ? `<span class="g-wait" style="left:${x(58)}%"><span>${icon('lock', 's')}<b class="num">2:11</b> 대기 · 사람을 기다려요</span></span>` : ''}
        ${ln.id === 'fin' ? `<span class="g-unknown" style="left:${x(72)}%">새 항목 모름</span>` : ''}</div>`).join('');
    const ticks = [0, 30, 60, 90, 120].map((s) => `<span class="num" style="left:${x(s)}%">07:${String(30 + Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}</span>`).join('');
    return `<section class="room" id="room" aria-label="에이전트 룸">
      <header class="room-h">
        <div><h3 class="t-section">에이전트 룸</h3><p class="t-label">과목마다 수집 워커 하나가 동시에 돌아요. 멈춘 곳은 사람을 기다리고, 못 읽은 곳은 0이 아니라 ‘모름’이에요.</p></div>
        <span class="sp"></span>
        <div class="room-meta"><span><b class="num">6</b> 워커 · <b class="num">3</b> 하위</span><span><b class="num">${collectedN()}</b> 수집됨</span><span><b class="num">1</b> 필요해요</span><span class="num">${S.run.cost}</span></div>
        <button class="btn sm ghost-d" id="roomClose">접기 <kbd>F</kbd></button>
      </header>
      <div class="room-grid">
        <div class="fl-col">
          <article class="agent-card fl-parent" id="flParent">
            <h4><span class="fl-n"><span class="orb-s"></span>07:30 수집</span><span class="status">${verdict()}</span></h4>
            <p class="model">run ${S.run.id} · <span class="num">${S.run.span}</span></p>
            <p class="fl-cost"><span class="num">1분 36초</span><span class="num">${S.run.cost}</span></p>
          </article>
          <div class="fl-kids" id="flKids">${cards}</div>
        </div>
        <div class="gantt g-room" id="gRoom">
          <div class="g-axis"><div class="g-ticks">${ticks}</div><span class="g-break">⋯</span><span class="g-nowlbl num">09:41 지금</span></div>
          <div class="g-chart" id="gChart">${lanes}<span class="g-now"></span><div class="today g-scrub" id="gScrub" style="left:${x(T1)}%" role="slider" tabindex="0" aria-label="수집 시점 되감기" aria-valuemin="0" aria-valuemax="${T1}" aria-valuenow="${T1}"><b class="num" id="gScrubT">07:32:30</b></div></div>
          <p class="g-hint t-cap">스크러버를 끌면 그 시각의 상태를 다시 보여줘요 · 막대에 올리면 앞뒤 단계가 이어져 보여요 · 기록은 고칠 수 없어요</p>
        </div>
        <svg class="fl-wires" id="flWires" aria-hidden="true"></svg>
      </div>
    </section>`;
  };

  /* ---------------- mount ---------------- */
  let root;
  const view = {
    mount(el) {
      root = el;
      const st = L.q.get('state');
      if (st === 'resumed') applyResumed(true);
      if (st === 'done') S.items.forEach((i) => S.done.add(i.id));
      render();
      bind();
      if (L.q.get('fleet')) toggleRoom(true, true);
      if (st === 'auth') setTimeout(() => L.takeover && L.takeover.open('text', true), 60);
      if (st === 'handoff') setTimeout(() => replayHandoff(), 400);
    },
    enter() {
      requestAnimationFrame(() => { L.moveInd(); });
    },
  };
  L.views.today = view;

  function render() {
    const n0 = S.needs[0];
    root.innerHTML = `
      <div class="td-wrap" id="today">
        <header class="idrow">
          <div class="id-l">
            <h1 class="t-hero" id="hero" tabindex="-1">${heroText()}</h1>
            <p class="id-sub t-label"><span class="drv"><span class="orb-s"></span>파생 · 근거 ${S.items.length}</span><span>07:30 수집 · <b>${verdict()}</b></span>${missing() ? `<span class="sep">·</span><span class="soft">요약에서 빠진 과목: ${missing()}</span>` : ''}</p>
          </div>
          <div class="id-r"><button class="lnk" id="replayDrop" title="모닝 드롭 다시 보기">${icon('retry', 's')}모닝 드롭</button></div>
        </header>
        <div id="needsWrap">${n0 ? needTpl(n0) : ''}</div>
        <section class="strip" id="strip" aria-label="과목별 수집 상태">
          <div class="strip-scroll" id="stripScroll">${sortedCourses().map(chipTpl).join('')}</div>
          <div class="strip-sum">
            <span class="t-cap muted"><span class="num">07:30</span> 수집 · run ${S.run.id}</span>
            <b class="t-ui" id="verdict">${verdict()}</b>
            <button class="btn sm ghost" id="roomBtn" aria-expanded="false">펼치기 <kbd>F</kbd></button>
          </div>
          <span class="strip-count t-cap">6과목</span>
        </section>
        <div id="roomWrap"></div>
        <div class="body-grid">
          <section class="inbox" id="inbox" aria-label="새로 온 것">
            <header class="sec-h"><h2 class="t-section">새로 온 것</h2><span class="t-cap muted">어제 21:40 이후 · <span id="inboxBasis">6과목 중 ${collectedN()}과목 기준</span></span><span class="sp"></span>
              <span class="kb-hint t-cap"><kbd>J</kbd><kbd>K</kbd> 이동 <kbd>X</kbd> 선택 <kbd>B</kbd> 보드 <kbd>N</kbd> 노트 <kbd>E</kbd> 원문</span></header>
            <div class="filter-bar" id="filterBar" hidden></div>
            <div class="rows" id="rows"></div>
            <div class="inbox-done" id="inboxDone" hidden></div>
            <p class="missing" id="missing"></p>
          </section>
          <aside class="rail-col" id="rail">${railTpl()}</aside>
        </div>
      </div>
      <svg class="wires" id="wires" aria-hidden="true"></svg>
      <button class="jump-pill" id="jumpPill" hidden></button>`;
    renderRows();
    renderMissing();
    updateCounts();
  }
  function renderRows() {
    const rows = $('#rows', root);
    const list = S.items.filter((i) => !S.done.has(i.id) && (!S.filter || i.course === S.filter));
    rows.innerHTML = list.map(itemTpl).join('');
    const empty = S.items.every((i) => S.done.has(i.id));
    $('#inboxDone', root).hidden = !empty;
    if (empty) renderDone();
    const fb = $('#filterBar', root);
    fb.hidden = !S.filter;
    if (S.filter) fb.innerHTML = `<span class="t-label">필터 · <span class="sw c-${L.course(S.filter).color}"></span> ${L.course(S.filter).name}</span><span class="t-cap muted">${list.length}건</span><button class="btn sm quiet" id="clearFilter">${icon('x', 's')} 해제</button>`;
    markSel();
  }
  function renderMissing() {
    const m = L.COURSES.filter((c) => S.run.s[c.id].c !== 'collected');
    const el = $('#missing', root);
    if (!m.length) { el.innerHTML = `${icon('done', 's')}6과목 모두 이번 수집에 들어갔어요. 한 과목이라도 못 읽으면 이 자리에 적어요.`; return; }
    el.innerHTML = `${icon('eye', 's')}<span>${m.map((c) => `<b>${c.name}</b>(${L.WORD[S.run.s[c.id].c]})`).join(', ')}의 새 항목은 0이 아니라 <b>모름</b>이에요.</span>${S.run.s.fin.c === 'failed' ? '<button class="btn sm ghost" data-act="retry">금융시장론만 다시</button>' : ''}`;
  }
  function renderDone() {
    const d = $('#inboxDone', root), board = (L.store.get('board:sent', []) || []).length;
    d.innerHTML = `<div class="done-hero"><h3 class="t-hero" id="doneHero">오늘 끝</h3><p class="t-body soft">오늘 새로 온 건 다 봤어요. 다음 수업은 <b class="num">13:30</b> 현대시 읽기예요.</p>
      <div class="done-nums"><div class="nb c-mint"><span class="t-num-m">${S.items.length}</span><small>처리함</small></div><div class="nb c-sky"><span class="t-num-m">${board}</span><small>보드로</small></div><div class="nb c-lemon"><span class="t-num-m">${L.store.get('notes:sentCount', 0)}</span><small>노트로</small></div></div>
      <div class="done-act"><a class="btn" href="?view=board" data-go="board">기말 지도 보드 이어서 <span class="arr">→</span></a><button class="btn ghost" id="undoAll">${icon('undo', 's')} 다시 펼치기</button></div></div>`;
    setTimeout(() => L.beat($('#doneHero', root)), 200);
  }
  function updateCounts() {
    const n = newCount();
    const nc = $('#navCount'); if (nc) { nc.textContent = n; nc.hidden = n === 0; }
    $('#needsCount').textContent = S.needs.length;
    $('#needsPill').hidden = S.needs.length === 0;
    const sd = $('#sessDot'); if (sd) { sd.className = S.run.s.text.c === 'auth' ? 'sdot need-badge' : 'sdot'; }
    const acct = $('.acct small'); if (acct) acct.textContent = S.run.s.text.c === 'auth' ? '연결 · LMS 세션 만료' : '연결 · 세션 3개 유효';
  }

  /* ---------------- interactions ---------------- */
  function bind() {
    root.addEventListener('click', onClick);
    root.addEventListener('pointerover', onOver);
    root.addEventListener('pointerout', onOut);
    root.addEventListener('focusin', (e) => { const c = e.target.closest('.cchip'); if (c) wire(c); });
    root.addEventListener('focusout', (e) => { if (e.target.closest('.cchip')) unwire(); });
    root.addEventListener('change', onTodo);
    $('#hero', root).addEventListener('pointerenter', () => L.beat($('#hero', root)));
    document.addEventListener('keydown', onKey);
    swipeRows();
    tickWait();
  }
  function onClick(e) {
    const b = e.target.closest('button, a[data-go]');
    if (!b) return;
    if (b.matches('[data-go]')) return; // global handler
    const row = b.closest('.item');
    const act = b.dataset.act;
    if (b.id === 'ndGo') return needAction(S.needs[0]);
    if (b.id === 'ndMore') return toggleNeedPop(b);
    if (b.classList.contains('nd-pop-row')) { const n = S.needs.find((x) => x.id === b.dataset.need); toggleNeedPop($('#ndMore', root), false); return needAction(n); }
    if (b.id === 'roomBtn' || b.id === 'roomClose') return toggleRoom();
    if (b.id === 'replayDrop') return L.drop && L.drop(true);
    if (b.id === 'clearFilter') { S.filter = null; renderRows(); refreshChips(); return; }
    if (b.id === 'undoAll') { S.done.clear(); L.store.set('today:done', []); renderRows(); updateCounts(); return; }
    if (b.classList.contains('cchip')) { S.filter = S.filter === b.dataset.course ? null : b.dataset.course; unwire(); renderRows(); refreshChips(); if (S.filter) L.anim($('#rows', root), [{ opacity: 0.4 }, { opacity: 1 }], { duration: 180 }); return; }
    if (act === 'takeover') return L.takeover.open('text');
    if (act === 'retry') return retryFin(b);
    if (!row) return;
    const id = row.dataset.id, it = S.items.find((x) => x.id === id);
    if (act === 'board') return sendTo(row, it, 'board');
    if (act === 'note') return sendTo(row, it, 'notes');
    if (act === 'seen') return seen(row, it);
    if (act === 'review') return L.go('notes', { params: { note: 'study' } });
    if (act === 'calendar' || act === 'cand') return L.go('calendar', { params: act === 'cand' ? { cand: b.dataset.day } : {} });
    if (act === 'source') return L.openSource && L.openSource(it, b);
    if (act === 'play') return L.toast(`${L.course(it.course).name} 강의 영상 ▶ ${it.tc}부터 재생`, { action: '과목에서 보기', onAction: () => L.go('courses', { params: { course: it.course } }) });
  }
  function needAction(n) {
    if (!n) return;
    if (n.kind === 'login') return L.takeover.open('text');
    if (n.kind === 'draft') return L.go('notes', { params: { note: 'study' } });
    if (n.kind === 'cand') return L.go('calendar');
  }
  function toggleNeedPop(btn, force) {
    const pop = $('#ndPop', root); if (!pop || !btn) return;
    const open = force != null ? force : pop.hidden;
    pop.hidden = !open; btn.setAttribute('aria-expanded', open);
    if (open) L.anim(pop, [{ opacity: 0, transform: 'translateY(-6px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: L.E.sheet });
  }

  /* hover a course chip → connector to its rows (critique 4, MOTION V1) */
  let wiredFor = null;
  function onOver(e) {
    const c = e.target.closest('.cchip');
    if (c && c.dataset.course !== wiredFor) wire(c);
    const bar = e.target.closest('.g-bar');
    if (bar) chainHi(bar, true);
  }
  function onOut(e) {
    const c = e.target.closest('.cchip');
    if (c && !c.contains(e.relatedTarget)) unwire();
    const bar = e.target.closest('.g-bar');
    if (bar && !bar.contains(e.relatedTarget)) chainHi(bar, false);
  }
  function wire(chip) {
    if (S.roomOpen) return;
    wiredFor = chip.dataset.course;
    const svg = $('#wires', root), host = root.getBoundingClientRect();
    svg.innerHTML = '';
    const rows = $$(`.item[data-course="${wiredFor}"]`, root);
    $$('.item', root).forEach((r) => r.classList.toggle('dim', !rows.includes(r)));
    $$('.cchip', root).forEach((x) => x.classList.toggle('dim', x !== chip));
    const cr = chip.getBoundingClientRect();
    const sx = cr.left + cr.width / 2 - host.left, sy = cr.bottom - host.top;
    const pill = $('#jumpPill', root);
    pill.hidden = true;
    if (!rows.length) {
      const st = S.run.s[wiredFor].c;
      pill.hidden = false; pill.classList.add('tip');
      pill.style.left = sx + 'px'; pill.style.top = sy + 10 + 'px';
      pill.innerHTML = st === 'collected' ? '새 항목 없음 · 0건 확인' : st === 'auth' ? `${icon('lock', 's')}인증 대기 · 아직 모름` : `${icon('x', 's')}본문을 못 읽어 모름`;
      return;
    }
    pill.classList.remove('tip');
    const vb = innerHeight - 8;
    let off = 0;
    rows.forEach((r, i) => {
      const rr = r.getBoundingClientRect();
      if (rr.top > vb - 40) { off++; return; }
      const tx = rr.left - host.left, ty = rr.top - host.top + 26;
      const midY = sy + 18 + i * 6;
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', L.roundedPath([[sx, sy], [sx, midY], [tx - 18, midY], [tx - 18, ty], [tx, ty]], 12));
      svg.appendChild(p);
      L.draw(p, 240, i * 40);
      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('cx', tx); dot.setAttribute('cy', ty); dot.setAttribute('r', 3.5); svg.appendChild(dot);
      L.anim(dot, [{ opacity: 0, transform: 'scale(.4)' }, { opacity: 1, transform: 'none' }], { duration: 160, delay: 200 + i * 40 });
    });
    if (off) {
      const ty = vb - host.top - 30;
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      const tx = $('#rows', root).getBoundingClientRect().left - host.left + 24;
      p.setAttribute('d', L.roundedPath([[sx, sy], [sx, sy + 22], [tx, sy + 22], [tx, ty]], 12));
      svg.appendChild(p); L.draw(p, 240);
      pill.hidden = false; pill.style.left = tx + 'px'; pill.style.top = ty + 'px';
      pill.innerHTML = `${icon('chevd', 's')}<b class="num">${off}</b>건 더`;
      pill.onclick = () => { rows.find((r) => r.getBoundingClientRect().top > vb - 40).scrollIntoView({ behavior: L.reduced() ? 'auto' : 'smooth', block: 'center' }); unwire(); };
    }
  }
  function unwire() {
    wiredFor = null;
    const svg = $('#wires', root); if (svg) svg.innerHTML = '';
    $$('.item.dim, .cchip.dim', root).forEach((x) => x.classList.remove('dim'));
    const pill = $('#jumpPill', root); if (pill && !pill.matches(':hover')) pill.hidden = true;
  }
  function refreshChips() {
    const sc = $('#stripScroll', root);
    sc.innerHTML = sortedCourses().map(chipTpl).join('');
  }

  /* row → destination (FLIP to the sidebar, "one gesture") */
  function flyTo(row, dest) {
    const target = $(`#nav a[data-go="${dest}"]`) && getComputedStyle($('#side')).display !== 'none' ? $(`#nav a[data-go="${dest}"]`) : $(`#tabbar a[data-go="${dest}"]`);
    if (!target || L.reduced()) return Promise.resolve();
    const a = row.getBoundingClientRect(), b = target.getBoundingClientRect();
    const ghost = row.cloneNode(true); ghost.classList.add('fly-ghost');
    Object.assign(ghost.style, { left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px' });
    document.body.appendChild(ghost);
    const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
    const an = ghost.animate([
      { transform: 'none', opacity: 1, borderRadius: '16px' },
      { transform: `translate(${dx * 0.55}px, ${dy * 0.5 - 40}px) scale(.42) rotate(-3deg)`, opacity: 0.9, offset: 0.55 },
      { transform: `translate(${dx}px, ${dy}px) scale(.06)`, opacity: 0, borderRadius: '40px' }], { duration: 620, easing: L.E.io, fill: 'both' });
    return an.finished.then(() => { ghost.remove(); target.classList.remove('landing'); void target.offsetWidth; target.classList.add('landing'); });
  }
  function removeRow(row, dir) {
    const sibs = $$('.item', root).filter((r) => r !== row);
    const h0 = row.offsetHeight;
    const go = () => {
      row.remove();
      const list = $$('.item', root);
      if (!list.length) { renderRows(); }
    };
    if (L.reduced()) { go(); return; }
    row.style.overflow = 'hidden';
    const a = row.animate([{ height: h0 + 'px', opacity: dir ? 1 : 0, transform: 'none', marginBottom: '0px' }, { height: '0px', opacity: 0, transform: dir ? `translateX(${dir * 60}px)` : 'none', paddingTop: '0px', paddingBottom: '0px', borderWidth: '0px', marginBottom: '-12px' }], { duration: 280, easing: L.E.io, fill: 'both' });
    a.onfinish = go;
    void sibs;
  }
  function markDone(it) { S.done.add(it.id); L.store.set('today:done', [...S.done]); updateCounts(); }
  function sendTo(row, it, dest) {
    if (dest === 'board') {
      const sent = L.store.get('board:sent', []); if (!sent.includes(it.id)) sent.push(it.id); L.store.set('board:sent', sent);
    } else {
      const sent = L.store.get('notes:sent', []); if (!sent.includes(it.id)) sent.push(it.id); L.store.set('notes:sent', sent);
      L.store.set('notes:sentCount', sent.length);
    }
    row.style.visibility = 'hidden';
    flyTo(row, dest);
    removeRow(row, 0);
    markDone(it);
    L.toast(dest === 'board' ? `기말 지도 보드에 올렸어요 · 원문 줄도 함께` : `「8주차 · 탄력성」 노트에 클립으로 담았어요`, {
      action: '되돌리기', key: '⌘Z', onAction: () => { S.done.delete(it.id); L.store.set('today:done', [...S.done]); const k = dest === 'board' ? 'board:sent' : 'notes:sent'; L.store.set(k, L.store.get(k, []).filter((x) => x !== it.id)); renderRows(); updateCounts(); },
    });
  }
  function seen(row, it) { removeRow(row, -1); markDone(it); }

  /* keyboard triage: J/K, X, B/N/C/E/⌫, F */
  function onKey(e) {
    if (L.view !== 'today' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest('input, textarea, [contenteditable="true"]') || !$('#cmd').hidden || !$('#sheet').hidden) return;
    const rows = $$('.item', root);
    const k = e.key.toLowerCase();
    if (k === 'f') { e.preventDefault(); toggleRoom(); return; }
    if (!rows.length) return;
    S.kbd = true;
    if (k === 'j' || k === 'arrowdown' && e.target.closest('.item')) { e.preventDefault(); S.sel = Math.min(rows.length - 1, S.sel + 1); markSel(true); }
    else if (k === 'k' || k === 'arrowup' && e.target.closest('.item')) { e.preventDefault(); S.sel = Math.max(0, S.sel - 1); markSel(true); }
    else if (k === 'x') { const r = rows[S.sel]; if (!r) return; S.multi.has(r.dataset.id) ? S.multi.delete(r.dataset.id) : S.multi.add(r.dataset.id); markSel(); }
    else if (k === 'b' || k === 'n' || k === 'backspace' || k === 'e' || k === 'c') {
      e.preventDefault();
      const targets = S.multi.size ? rows.filter((r) => S.multi.has(r.dataset.id)) : [rows[S.sel]].filter(Boolean);
      S.multi.clear();
      targets.forEach((r, i) => setTimeout(() => {
        const it = S.items.find((x) => x.id === r.dataset.id);
        if (k === 'b') sendTo(r, it, 'board'); else if (k === 'n') sendTo(r, it, 'notes'); else if (k === 'backspace') seen(r, it);
        else if (k === 'e') L.openSource && L.openSource(it, r.querySelector('[data-act="source"]'));
        else if (k === 'c') L.go('calendar');
      }, i * 90));
    }
  }
  function markSel(focus) {
    const rows = $$('.item', root);
    S.sel = Math.min(S.sel, Math.max(0, rows.length - 1));
    rows.forEach((r, i) => { r.classList.toggle('sel', i === S.sel && !!S.kbd); r.classList.toggle('multi', S.multi.has(r.dataset.id)); });
    if (focus && rows[S.sel]) rows[S.sel].focus({ preventScroll: false });
  }

  /* phone: swipe right = 보드에, swipe left = 봤어요 */
  function swipeRows() {
    let st = null;
    root.addEventListener('pointerdown', (e) => {
      const row = e.target.closest('.item'); if (!row || e.pointerType === 'mouse' || e.target.closest('button')) return;
      st = { row, x: e.clientX, y: e.clientY, dx: 0, lock: null };
    });
    root.addEventListener('pointermove', (e) => {
      if (!st) return; const dx = e.clientX - st.x, dy = e.clientY - st.y;
      if (st.lock == null && Math.hypot(dx, dy) > 8) st.lock = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (st.lock !== 'x') return;
      st.dx = dx; st.row.style.transform = `translateX(${dx}px) rotate(${dx * 0.02}deg)`;
      st.row.dataset.swipe = dx > 40 ? 'board' : dx < -40 ? 'seen' : '';
    });
    const end = () => {
      if (!st) return; const { row, dx } = st; st = null;
      const it = S.items.find((x) => x.id === row.dataset.id);
      if (dx > 90) { row.style.transform = ''; sendTo(row, it, 'board'); }
      else if (dx < -90) { seen(row, it); }
      else { row.animate([{ transform: row.style.transform }, { transform: 'none' }], { duration: 300, easing: L.E.settle }); row.style.transform = ''; row.dataset.swipe = ''; }
    };
    root.addEventListener('pointerup', end); root.addEventListener('pointercancel', end);
  }

  /* own to-dos: check-off with a small burst (M8) — never for agent actions, never the alert colour */
  let lastChecks = [];
  function onTodo(e) {
    const lab = e.target.closest('.todo'); if (!lab) return;
    const box = lab.querySelector('.box');
    lab.classList.add('checked');
    L.anim(box, [{ transform: 'scale(.82)' }, { transform: 'scale(1)' }], { duration: 510, easing: L.E.success });
    const now = performance.now(); lastChecks = lastChecks.filter((t) => now - t < 10000); lastChecks.push(now);
    if (lastChecks.length < 3) burst(box);
    setTimeout(() => {
      const done = $('#todosDone', root), list = $('#todos', root);
      const sibs = $$('.todo', list).filter((x) => x !== lab);
      const a = L.anim(lab, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(12px)' }], { duration: 200, easing: L.E.in, fill: 'forwards' });
      const fin = () => { L.flip(sibs, () => { done.hidden = false; done.appendChild(lab); lab.getAnimations().forEach((x) => x.cancel()); }, { step: 20 }); L.anim(lab, [{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 280 });
        const c = $$('.todo.checked', root).length; L.reel($('#todoCnt .num', root), c); };
      a ? (a.onfinish = fin) : fin();
    }, 560);
    L.toast('할 일 하나 끝 · 잘했어요', { action: '되돌리기', ms: 2600, onAction: () => { lab.classList.remove('checked'); lab.querySelector('input').checked = false; $('#todos', root).appendChild(lab); } });
  }
  function burst(at) {
    if (L.reduced()) return;
    const r = at.getBoundingClientRect(), cols = ['#d4ff3f', '#2f6bff', '#17171a', '#e6defe', '#cff2df', '#ffdcca', '#d4e7ff', '#17171a'];
    for (let i = 0; i < 8; i++) {
      const p = document.createElement('i'); p.className = 'particle'; p.style.background = cols[i];
      p.style.left = r.left + r.width / 2 + 'px'; p.style.top = r.top + r.height / 2 + 'px';
      document.body.appendChild(p);
      const ang = (i / 8) * Math.PI * 2 + 0.3, d = 32 + (i % 3) * 11;
      p.animate([{ transform: 'translate(-50%,-50%) scale(1) rotate(0)', opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(ang) * d}px), calc(-50% + ${Math.sin(ang) * d}px)) scale(.6) rotate(${120 + i * 30}deg)`, opacity: 0 }], { duration: 520, easing: L.E.out }).onfinish = () => p.remove();
    }
  }

  /* wait timer rolls one digit at a time, never blinks */
  function tickWait() {
    setInterval(() => {
      const el = $('#ndWait', root), n = S.needs[0];
      if (!el || !n || !n.wait) return;
      n.wait[1]++; if (n.wait[1] >= 60) { n.wait[1] = 0; n.wait[0]++; }
      L.reel(el, `${n.wait[0]}:${String(n.wait[1]).padStart(2, '0')}`, { dur: 420 });
    }, 60000);
  }

  /* ---------------- agents room ---------------- */
  function toggleRoom(force, instant) {
    const open = force != null ? force : !S.roomOpen;
    if (open === S.roomOpen) return;
    unwire();
    const wrap = $('#roomWrap', root), btn = $('#roomBtn', root);
    btn.setAttribute('aria-expanded', open);
    btn.innerHTML = open ? '접기 <kbd>F</kbd>' : '펼치기 <kbd>F</kbd>';
    if (open) {
      const chipRects = new Map($$('.cchip', root).map((c) => [c.dataset.course, c.getBoundingClientRect()]));
      wrap.innerHTML = roomTpl();
      S.roomOpen = true;
      bindRoom();
      requestAnimationFrame(() => {
        drawWires(!instant);
        if (instant || L.reduced()) { if (!instant) L.anim(wrap, [{ opacity: 0 }, { opacity: 1 }], { duration: 120 }); return; }
        const room = $('#room', root);
        room.animate([{ clipPath: 'inset(0 0 100% 0 round 20px)' }, { clipPath: 'inset(0 0 0 0 round 20px)' }], { duration: 520, easing: L.E.out });
        // chips morph into worker cards (FLIP from the chip's rect)
        $$('.fl-card:not(.sub)', root).forEach((card, i) => {
          const a = chipRects.get(card.dataset.course), b = card.getBoundingClientRect(); if (!a) return;
          card.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})`, transformOrigin: 'top left', opacity: 0.4 },
            { transform: 'none', transformOrigin: 'top left', opacity: 1 }], { duration: 520, delay: i * 40, easing: L.E.io, fill: 'backwards' });
        });
        $$('.fl-card.sub, .fl-parent', root).forEach((c, i) => L.anim(c, [{ opacity: 0, transform: 'translateX(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 280, delay: 360 + i * 50 }));
        $$('.g-bar', root).forEach((b, i) => L.anim(b, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 360, delay: 380 + L.stagger(i, 18, 400), easing: L.E.out }));
      });
      root.querySelector('#strip').classList.add('expanded');
    } else {
      const room = $('#room', root);
      const done = () => { wrap.innerHTML = ''; S.roomOpen = false; root.querySelector('#strip').classList.remove('expanded'); };
      if (L.reduced() || !room) return done();
      room.animate([{ clipPath: 'inset(0 0 0 0 round 20px)', opacity: 1 }, { clipPath: 'inset(0 0 100% 0 round 20px)', opacity: 0.6 }], { duration: 336, easing: L.E.in }).onfinish = done;
    }
  }
  function alignLanes() {
    const k = $('.fl-card', root), ch = $('#gChart', root), lane = $('.g-lane', root); if (!k || !ch || !lane) return;
    const cur = parseFloat(getComputedStyle(ch).paddingTop) || 0;
    ch.style.paddingTop = Math.max(0, cur + (k.getBoundingClientRect().top - lane.getBoundingClientRect().top)) + 'px';
  }
  function drawWires(animate) {
    alignLanes();
    const svg = $('#flWires', root); if (!svg) return;
    const grid = svg.parentElement.getBoundingClientRect();
    svg.setAttribute('viewBox', `0 0 ${grid.width} ${grid.height}`);
    svg.innerHTML = '';
    const P = $('#flParent', root).getBoundingClientRect();
    const px = P.left - grid.left + 22, py = P.bottom - grid.top;
    let i = 0;
    $$('.fl-card', root).forEach((card) => {
      const r = card.getBoundingClientRect();
      const ty = r.top - grid.top + 22;
      let d;
      if (card.classList.contains('sub')) {
        const parent = $(`.fl-card[data-lane="${card.dataset.course}"]:not(.sub)`, root).getBoundingClientRect();
        const sx = parent.left - grid.left + 18;
        d = L.roundedPath([[sx, parent.bottom - grid.top], [sx, ty], [r.left - grid.left, ty]], 8);
      } else d = L.roundedPath([[px, py], [px, ty], [r.left - grid.left, ty]], 10);
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', d); p.setAttribute('class', `w-${card.dataset.course} ${card.classList.contains('sub') ? 'sub' : ''}`);
      svg.appendChild(p);
      if (animate) L.draw(p, 320, 300 + i * 40);
      i++;
    });
    // dependency connectors inside the gantt: econ 본문 → 전사 → 복습 초안, poem 본문 → 전사
    const deps = [['econ', 2, 'econ-tr', 0], ['econ-tr', 0, 'econ-st', 0], ['poem', 1, 'poem-tr', 0]];
    deps.forEach(([la, ia, lb, ib], k) => {
      const A = $(`.g-bar[data-lane="${la}"][data-i="${ia}"]`, root), B = $(`.g-bar[data-lane="${lb}"][data-i="${ib}"]`, root);
      if (!A || !B) return;
      const a = A.getBoundingClientRect(), b = B.getBoundingClientRect();
      const x1 = a.right - grid.left, y1 = a.top + a.height / 2 - grid.top, x2 = b.left - grid.left, y2 = b.top + b.height / 2 - grid.top;
      const mx = Math.max(x1 + 8, Math.min(x2 - 8, x1 + 10));
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', x2 > x1 + 14 ? L.roundedPath([[x1, y1], [x1 + 8, y1], [x1 + 8, y2], [x2, y2]], 6) : L.roundedPath([[x1, y1], [x1 + 8, y1], [x1 + 8, (y1 + y2) / 2], [x2 - 8, (y1 + y2) / 2], [x2 - 8, y2], [x2, y2]], 6));
      p.setAttribute('class', 'dep'); p.dataset.from = `${la}:${ia}`; p.dataset.to = `${lb}:${ib}`;
      svg.appendChild(p);
      if (animate) L.draw(p, 300, 700 + k * 60);
      void mx;
    });
  }
  function chainHi(bar, on) {
    const room = $('#room', root); if (!room) return;
    const lane = bar.dataset.lane, i = +bar.dataset.i;
    const key = `${lane}:${i}`;
    room.classList.toggle('chain', on);
    $$('.g-bar', room).forEach((b) => b.classList.remove('hi', 'pre', 'post'));
    $$('.dep', room).forEach((d) => d.classList.remove('hi'));
    if (!on) return;
    bar.classList.add('hi');
    $$(`.g-bar[data-lane="${lane}"]`, room).forEach((b) => { if (+b.dataset.i < i) b.classList.add('pre'); if (+b.dataset.i > i) b.classList.add('post'); });
    $$('.dep', room).forEach((d) => {
      if (d.dataset.to === key) { d.classList.add('hi'); const [l, j] = d.dataset.from.split(':'); $$(`.g-bar[data-lane="${l}"]`, room).forEach((b) => { if (+b.dataset.i <= +j) b.classList.add('pre'); }); }
      if (d.dataset.from === key || d.dataset.from.startsWith(lane + ':')) { d.classList.add('hi'); const [l] = d.dataset.to.split(':'); $$(`.g-bar[data-lane="${l}"]`, room).forEach((b) => b.classList.add('post')); }
    });
  }
  function bindRoom() {
    const scrub = $('#gScrub', root), chart = $('#gChart', root);
    let drag = false;
    const setT = (t) => {
      t = Math.max(0, Math.min(T1, t));
      scrub.style.left = (t / T1) * 100 + '%';
      scrub.setAttribute('aria-valuenow', Math.round(t));
      $('#gScrubT', root).textContent = `07:${String(30 + Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
      $$('.g-bar', root).forEach((b) => { const a = +b.dataset.a, e = +b.dataset.b; b.classList.toggle('future', t < a); b.classList.toggle('live', t >= a && t < e); });
      // worker cards follow the scrubbed time: one lit card per running worker
      $$('.fl-card', root).forEach((card) => {
        const bars = $$(`.g-bar[data-lane="${card.dataset.lane}"]`, root);
        const live = bars.some((b) => b.classList.contains('live')), started = bars.some((b) => !b.classList.contains('future'));
        card.classList.toggle('lit', live);
        card.classList.toggle('idle', !started);
      });
    };
    const fromX = (x) => { const r = chart.getBoundingClientRect(); return ((x - r.left) / r.width) * T1; };
    scrub.addEventListener('pointerdown', (e) => { drag = true; scrub.setPointerCapture(e.pointerId); scrub.classList.add('drag'); });
    scrub.addEventListener('pointermove', (e) => { if (drag) setT(fromX(e.clientX)); });
    scrub.addEventListener('pointerup', () => { drag = false; scrub.classList.remove('drag'); });
    chart.addEventListener('dblclick', () => setT(T1));
    scrub.addEventListener('keydown', (e) => { const v = +scrub.getAttribute('aria-valuenow'); if (e.key === 'ArrowLeft') setT(v - 5); if (e.key === 'ArrowRight') setT(v + 5); });
    L.scrubRoom = setT;
    addEventListener('resize', () => S.roomOpen && drawWires(false));
  }

  /* ---------------- 금융시장론만 다시 ---------------- */
  function retryFin(btn) {
    S.run.s.fin = { c: 'running', stage: 2 };
    refreshChips(); renderMissing();
    if (S.roomOpen) { toggleRoom(false); }
    L.think('금융시장론 다시 읽는 중');
    setTimeout(() => {
      S.run.s.fin = { c: 'failed', t: '09:42:10', stage: 2, why: '공지 본문을 가져오지 못했어요' };
      refreshChips(); renderMissing(); L.think('에이전트 · 대기', false);
      L.toast('금융시장론은 이번에도 본문을 못 읽었어요 · 10:00에 한 번 더 해 볼게요', { ms: 5000 });
    }, 2400);
    void btn;
  }

  /* ---------------- resumed (after a verified takeover) ---------------- */
  function applyResumed(silent) {
    S.resumed = true;
    S.run.s.text = { c: 'collected', n: 2, t: '09:52:20', stage: 4 };
    S.items = L.RESUMED_ITEMS.concat(L.ITEMS);
    S.needs = L.NEEDS.filter((n) => n.kind !== 'login');
    if (!silent) return;
  }
  // called by the takeover sheet once the server probe passed
  L.todayResume = async () => {
    const chip = () => $('.cchip[data-course="text"]', root);
    const setChip = (c) => {
      const ch = chip(); if (!ch) return;
      const pill = ch.querySelector('.chip');
      const swap = () => { ch.dataset.st = c; pill.outerHTML = L.stChip(c); };
      if (L.reduced()) return swap();
      pill.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-4px)' }], { duration: 90, easing: L.E.in }).onfinish = () => { swap(); const np = ch.querySelector('.chip'); np.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: L.E.out }); };
    };
    if (L.view !== 'today') L.go('today');
    await L.wait(200);
    S.run.s.text = { c: 'verify' }; setChip('verify');
    const bd = chip() && chip().querySelector('.need-badge'); if (bd) L.anim(bd, [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(0)' }], { duration: 200, fill: 'forwards' });
    L.think('텍스트 분석 다시 모으는 중');
    await L.wait(900);
    S.run.s.text = { c: 'running' }; setChip('running');
    await L.wait(1300);
    applyResumed();
    // the needs card leaves, the next one (draft) enters (M6)
    const old = $('#needs', root);
    const swapNeeds = () => { $('#needsWrap', root).innerHTML = S.needs[0] ? needTpl(S.needs[0]) : ''; enterNeeds(); };
    if (old && !L.reduced()) old.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-8px) scale(.985)' }], { duration: 200, easing: L.E.in, fill: 'forwards' }).onfinish = swapNeeds; else swapNeeds();
    refreshChips();
    const ch = chip(); if (ch) L.anim(ch, [{ transform: 'scale(1.04)' }, { transform: 'none' }], { duration: 490, easing: L.E.snap });
    // new items fly from the chip into the inbox
    const rows = $('#rows', root), fromR = chip().getBoundingClientRect();
    const sibs = $$('.item', rows);
    L.flip(sibs, () => { L.RESUMED_ITEMS.slice().reverse().forEach((it) => rows.insertAdjacentHTML('afterbegin', itemTpl(it))); }, { dur: 350 });
    $$('.item', rows).slice(0, 2).forEach((r, i) => {
      const b = r.getBoundingClientRect();
      L.anim(r, [{ transform: `translate(${fromR.left - b.left}px, ${fromR.top - b.top}px) scale(.3)`, opacity: 0, transformOrigin: 'top left' }, { transform: 'none', opacity: 1, transformOrigin: 'top left' }], { duration: 620, delay: i * 90, easing: L.E.io });
      r.classList.add('fresh');
    });
    const hero = $('#hero', root); hero.removeAttribute('data-split'); hero.innerHTML = heroText();
    setTimeout(() => L.beat(hero), 400);
    $('#verdict', root).textContent = verdict();
    $('#inboxBasis', root).textContent = `6과목 중 ${collectedN()}과목 기준`;
    $('.id-sub', root).innerHTML = `<span class="drv"><span class="orb-s"></span>파생 · 근거 ${S.items.length}</span><span>07:30 수집 + <span class="num">09:52</span> 재개 · <b>${verdict()}</b></span><span class="sep">·</span><span class="soft">요약에서 빠진 과목: ${missing()}</span>`;
    $('#rail', root).innerHTML = railTpl();
    renderMissing(); updateCounts();
    L.think('에이전트 · 대기', false);
    L.toast('재개됨 · 텍스트 분석에서 새 항목 2건', { orb: true });
  };
  function enterNeeds() {
    const n = $('#needs', root); if (!n) return;
    if (L.reduced()) { L.anim(n, [{ opacity: 0 }, { opacity: 1 }], { duration: 120 }); return; }
    n.animate([{ opacity: 0, transform: 'translateY(-10px) scale(.985)' }, { opacity: 1, transform: 'none' }], { duration: 350, easing: L.E.sheet, fill: 'backwards' });
    n.querySelector('.need-rule').animate([{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], { duration: 240, delay: 200, easing: L.E.out, fill: 'backwards' });
    const chip = n.querySelector('.need-chip');
    chip.animate([{ transform: 'scale(.82)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 490, delay: 260, easing: L.E.snap, fill: 'backwards' });
    chip.animate([{ boxShadow: '0 0 0 0 rgba(245,80,30,.45)' }, { boxShadow: '0 0 0 8px rgba(245,80,30,0)' }], { duration: 900, delay: 480, easing: L.E.out });
  }
  // replay the hand-off ticket entrance: chip swaps to padlock, ticket enters, connector tethers it (M6)
  function replayHandoff() {
    const wrap = $('#needsWrap', root); if (!S.needs[0]) return;
    const ch = $('.cchip[data-course="text"]', root);
    wrap.innerHTML = '';
    if (ch) { const pill = ch.querySelector('.chip'); pill.outerHTML = L.stChip('running'); }
    setTimeout(() => {
      if (ch) { const pill = ch.querySelector('.chip'); pill.outerHTML = L.stChip('auth'); L.anim(ch.querySelector('.chip'), [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 180 }); }
      const strip = $('#strip', root), body = $$('.body-grid', root);
      L.flip([strip, ...body], () => { wrap.innerHTML = needTpl(S.needs[0]); }, { dur: 350 });
      setTimeout(enterNeeds, 90);
      setTimeout(() => tether(), 300);
      setTimeout(() => L.beat($('#hero', root)), 260);
    }, 500);
  }
  L.replayHandoff = replayHandoff;
  function tether() {
    const ch = $('.cchip[data-course="text"]', root), n = $('#needs', root); if (!ch || !n) return;
    const svg = $('#wires', root), host = root.getBoundingClientRect(), a = ch.getBoundingClientRect(), b = n.getBoundingClientRect();
    svg.innerHTML = '';
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const sx = a.left + 26 - host.left;
    p.setAttribute('d', L.roundedPath([[sx, a.top - host.top], [sx, b.bottom - host.top + 0.5]], 8));
    p.setAttribute('class', 'tether'); svg.appendChild(p);
    const an = L.draw(p, 320);
    const rest = () => p.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400, delay: 1400, fill: 'forwards' });
    an ? an.finished.then(rest) : rest();
  }

  /* ---------------- morning drop (M1, D version: jersey numerals + dancing title, then the slit opens) ---------------- */
  L.drop = (force) => {
    const today = '2026-12-03';
    if (!force && L.store.get('drop-day') === today && !L.q.get('drop')) return revisit();
    L.store.set('drop-day', today);
    if (L.view !== 'today') return;
    const cur = $('#curtain');
    cur.innerHTML = `<div class="dc-in"><p class="dc-date t-label"><span class="num">12/3</span> 목 · <span class="num">07:30</span> 수집</p>
      <h2 class="t-hero dc-title" id="dcTitle">오늘의 드롭</h2>
      <div class="dc-num"><span class="t-num-xl" id="dcNum" data-v="00">00</span><span class="dc-unit">건</span></div>
      <p class="dc-cap t-label">본문 읽고 판정 · ${verdict()} · 탭하면 건너뛰기</p></div>`;
    cur.hidden = false;
    const app = $('#app'), tab = $('#tabbar');
    if (L.reduced()) {
      cur.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, delay: 200, fill: 'forwards' }).onfinish = () => { cur.hidden = true; cur.getAnimations().forEach((a) => a.cancel()); };
      return;
    }
    const anims = [];
    const T = $('#dcTitle'); const gs = L.splitGlyphs(T);
    gs.forEach((g, i) => anims.push(g.animate([{ transform: 'translateY(110%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 560, delay: 120 + i * 28, easing: L.E.settle, fill: 'both' })));
    setTimeout(() => L.beat(T), 640);
    setTimeout(() => L.reel($('#dcNum'), String(S.items.length).padStart(2, '0'), { squash: true }), 380);
    anims.push($('.dc-cap', cur).animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: 380, fill: 'both' }));
    anims.push($('.dc-date', cur).animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 320, delay: 200, fill: 'both' }));
    const OPEN = 1150;
    document.documentElement.classList.add('dropping');
    // the slit is measured against the viewport, not the (tall) page
    const VH = innerHeight, AH = app.offsetHeight, top0 = scrollY + VH * 0.49, bot0 = Math.max(0, AH - scrollY - VH * 0.51), bot1 = Math.max(0, AH - scrollY - VH);
    const mid = scrollY + VH * 0.5, botM = Math.max(0, AH - mid);
    anims.push(app.animate([{ clipPath: `inset(${mid}px 18% ${botM}px 18% round 28px)`, offset: 0 }, { clipPath: `inset(${top0}px 18% ${bot0}px 18% round 28px)`, offset: 0.1 }, { clipPath: `inset(${scrollY}px 0% ${bot1}px 0% round 0px)` }], { duration: 800, delay: OPEN, easing: L.E.reveal, fill: 'backwards' }));
    if (getComputedStyle(tab).display !== 'none') anims.push(tab.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: OPEN + 500, fill: 'backwards' }));
    app.style.position = 'relative'; app.style.zIndex = 2;
    // chips rise, cards drop with tilt
    $$('.cchip', root).forEach((c, i) => anims.push(c.animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 280, delay: OPEN + 420 + i * 40, easing: L.E.out, fill: 'backwards' })));
    $$('.item', root).forEach((c, i) => anims.push(c.animate([{ opacity: 0, transform: `translateY(-30px) rotate(${i % 2 ? 2 : -2}deg)` }, { opacity: 1, transform: 'none' }], { duration: 530, delay: OPEN + 540 + i * 50, easing: L.E.settle, fill: 'backwards' })));
    const nd = $('#needs', root);
    if (nd) anims.push(nd.animate([{ opacity: 0, transform: 'translateY(-10px) scale(.985)' }, { opacity: 1, transform: 'none' }], { duration: 350, delay: OPEN + 300, easing: L.E.sheet, fill: 'backwards' }));
    const chip = nd && nd.querySelector('.need-chip');
    if (chip) anims.push(chip.animate([{ boxShadow: '0 0 0 0 rgba(245,80,30,.45)' }, { boxShadow: '0 0 0 8px rgba(245,80,30,0)' }], { duration: 900, delay: OPEN + 900, easing: L.E.out }));
    setTimeout(() => L.beat($('#hero', root)), OPEN + 560);
    const end = setTimeout(finish, OPEN + 760);
    function finish() {
      clearTimeout(end); cur.hidden = true; app.style.zIndex = ''; document.documentElement.classList.remove('dropping'); removeEventListener('keydown', skip, true); removeEventListener('pointerdown', skip, true);
    }
    function skip() { anims.forEach((a) => { try { a.finish(); } catch (e) {} }); $$('#app *').forEach((el) => el.getAnimations().forEach((a) => { try { a.finish(); } catch (e) {} })); finish(); }
    addEventListener('keydown', skip, true); addEventListener('pointerdown', skip, true);
  };
  function revisit() { // same-day revisit: a 280 ms fade, nothing more
    L.anim($('#today', root), [{ opacity: 0 }, { opacity: 1 }], { duration: 280, easing: L.E.out, fill: 'none' });
  }
})();
