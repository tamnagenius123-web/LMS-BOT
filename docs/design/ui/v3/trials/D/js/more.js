/* overlays: ⌘K command bar (M7), ⌘J agent panel, takeover sheet (M6 resolve), 원문 popover, demo state bar */
(function () {
  'use strict';
  const L = window.LMS, { $, $$, h, icon } = L;

  /* ---------------- ⌘K ---------------- */
  const ROWS = [
    { g: '최근', ic: 'board', label: '기말 지도', sub: '보드 · 경제학 기초', keys: ['G', 'B'], run: () => L.go('board') },
    { g: '최근', ic: 'note', label: '8주차 · 탄력성', sub: '노트', run: () => L.go('notes', { params: { note: 'elastic' } }) },
    { g: '이동', ic: 'home', label: '오늘', keys: ['G', 'T'], run: () => L.go('today') },
    { g: '이동', ic: 'cal', label: '캘린더', keys: ['G', 'C'], run: () => L.go('calendar') },
    { g: '이동', ic: 'grad', label: '과목', keys: ['G', 'K'], run: () => L.go('courses') },
    { g: '이동', ic: 'shield', label: '연결 · 계정과 권한', run: () => L.go('settings') },
    { g: '실행', ic: 'lock', label: '로그인 이어받기 · 텍스트 분석', sub: '필요해요', run: () => L.takeover.open('text') },
    { g: '실행', ic: 'plus', label: '새 노트', keys: ['N'], run: () => L.go('notes', { params: { note: 'new' } }) },
    { g: '실행', ic: 'board', label: '새 보드', run: () => L.go('board', { params: { board: 'empty' } }) },
    { g: '실행', ic: 'retry', label: '다시 수집 · 금융시장론만', run: () => { L.go('today'); setTimeout(() => { const b = $('#v-today [data-act="retry"]'); b && b.click(); }, 300); } },
    { g: '실행', ic: 'motion', label: '모션 줄이기 켜기/끄기', run: () => { L.setMotion(document.documentElement.dataset.motion === 'reduced' ? 'full' : 'reduced'); L.toast(document.documentElement.dataset.motion === 'reduced' ? '모션 줄이기 켬 · 이동 없이 페이드만' : '모션 줄이기 끔'); } },
    { g: '실행', ic: 'moon', label: '테마 전환', run: () => L.toggleTheme() },
    { g: '에이전트에게 묻기', ic: 'orb', label: '퀴즈 3 범위로 연습문제 3개 만들어 줘', sub: '보드에 카드로', agent: 'quiz', run: () => agentRun('quiz') },
    { g: '에이전트에게 묻기', ic: 'orb', label: '기말 지도 보드 정리해 줘', sub: '연결 찾기 · 주제별 묶기', agent: 'tidy', run: () => agentRun('tidy') },
    { g: '에이전트에게 묻기', ic: 'orb', label: '8주차 전사 요약해서 노트에 넣어 줘', sub: 'AI 블록', agent: 'sum', run: () => agentRun('sum') },
  ];
  const PREVIEW = {
    quiz: { touch: '보드 「기말 지도」에 카드 3장 (제안)', cost: '약 US$0.02', scope: '경제학 기초 8주차 전사 + 퀴즈 3 공지 rev 1', type: '퀴즈' },
    tidy: { touch: '보드 「기말 지도」 카드 위치 · 화살표 (제안)', cost: '약 US$0.01', scope: '보드 위 카드 9장의 원문', type: '연결 찾기' },
    sum: { touch: '노트 「8주차 · 탄력성」에 AI 블록 1개', cost: '약 US$0.01', scope: '8주차 강의 영상 전사 52:10', type: '요약' },
    free: { touch: '읽기만 · 바꾸는 것 없음', cost: '약 US$0.01', scope: '6과목 수집본', type: '질문' },
  };
  let sel = 0, rows = [];
  function agentRun(kind) {
    if (kind === 'quiz' || kind === 'tidy') { L.go('board'); setTimeout(() => L.board && L.board.agent(kind), 520); }
    else if (kind === 'sum') { L.go('notes', { params: { note: 'elastic' } }); setTimeout(() => L.notes && L.notes.aiBlock(), 520); }
    else L.toast('에이전트가 답을 패널에 적었어요', { orb: true, action: '패널 열기', onAction: () => L.panel.toggle(true) });
  }
  function renderList(qs) {
    const list = $('#cmdList'), qv = qs.trim();
    const match = ROWS.filter((r) => !qv || (r.label + (r.sub || '') + r.g).includes(qv));
    const natural = qv.length > 6 && !match.some((r) => r.label === qv);
    const items = match.slice();
    if (natural && !items.some((r) => r.agent)) items.push({ g: '에이전트에게 묻기', ic: 'orb', label: `“${qv}”`, sub: '에이전트에게 묻기', agent: 'free', run: () => agentRun('free') });
    const prev = new Map($$('.cmd-row', list).map((r) => [r.dataset.k, r.getBoundingClientRect()]));
    let g = null, html = '<span class="cmd-hl" id="cmdHl"></span>';
    items.forEach((r, i) => {
      if (r.g !== g) { g = r.g; html += `<div class="cmd-g">${g}</div>`; }
      const tile = r.ic === 'orb' ? '<span class="tile volt"><span class="orb-s"></span></span>' : `<span class="tile">${icon(r.ic)}</span>`;
      html += `<button class="cmd-row" role="option" data-i="${i}" data-k="${r.label}">${tile}<span>${r.label}</span>${r.sub ? `<span class="sub">${r.sub}</span>` : ''}<span class="keys">${(r.keys || (r.agent ? ['⌘', '↵'] : ['↵'])).map((k) => `<kbd>${k}</kbd>`).join('')}</span></button>`;
    });
    if (!items.length) html += '<div class="cmd-g">맞는 게 없어요 · 문장으로 적으면 에이전트에게 물어봐요</div>';
    list.innerHTML = html;
    rows = items;
    sel = Math.min(sel, Math.max(0, items.length - 1));
    if (!L.reduced()) $$('.cmd-row', list).forEach((r) => { const a = prev.get(r.dataset.k); if (!a) return; const b = r.getBoundingClientRect(); if (Math.abs(a.top - b.top) > 1) r.animate([{ transform: `translateY(${a.top - b.top}px)` }, { transform: 'none' }], { duration: 280, easing: L.E.io }); });
    hl();
  }
  function hl() {
    const r = $(`.cmd-row[data-i="${sel}"]`), bar = $('#cmdHl');
    if (!r || !bar) { if (bar) bar.style.opacity = 0; return; }
    bar.style.opacity = 1; bar.style.transform = `translateY(${r.offsetTop}px)`;
    r.scrollIntoView({ block: 'nearest' });
    const it = rows[sel], pv = $('#cmdPreview');
    if (it && it.agent) {
      const p = PREVIEW[it.agent];
      pv.hidden = false;
      pv.innerHTML = `<div class="ci-chip"><span class="orb-s"></span><b>${p.type}</b><span><span class="k">건드리는 것</span> ${p.touch}</span><span><span class="k">예상 비용</span> <span class="num">${p.cost}</span></span><span><span class="k">근거 범위</span> ${p.scope}</span></div>`;
    } else pv.hidden = true;
  }
  L.cmd = {
    open(from, key) {
      const s = $('#cmd'); if (!s.hidden) return;
      s.hidden = false; sel = 0;
      const inp = $('#cmdInput'); inp.value = '';
      renderList('');
      const box = $('.cmd', s);
      if (key || !from || L.reduced()) { box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 }); }
      else {
        const r = from.getBoundingClientRect(), b = box.getBoundingClientRect();
        box.style.setProperty('--ox', `${r.left + r.width / 2 - b.left}px`); box.style.setProperty('--oy', `${r.top - b.top}px`);
        box.animate([{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: L.E.sheet });
      }
      s.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
      setTimeout(() => inp.focus(), 10);
    },
    close() {
      const s = $('#cmd'); if (s.hidden) return;
      const a = s.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: L.E.in });
      a.onfinish = () => { s.hidden = true; };
    },
  };
  $('#cmdInput').addEventListener('input', (e) => { sel = 0; renderList(e.target.value); });
  $('#cmdInput').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(rows.length - 1, sel + 1); hl(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); hl(); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(sel); }
  });
  $('#cmdList').addEventListener('pointermove', (e) => { const r = e.target.closest('.cmd-row'); if (r && +r.dataset.i !== sel) { sel = +r.dataset.i; hl(); } });
  $('#cmdList').addEventListener('click', (e) => { const r = e.target.closest('.cmd-row'); if (r) choose(+r.dataset.i); });
  $('#cmd').addEventListener('pointerdown', (e) => { if (e.target.id === 'cmd') L.cmd.close(); });
  function choose(i) {
    const r = rows[i]; if (!r) return;
    if (r.agent) {
      const row = $(`.cmd-row[data-i="${i}"]`);
      row.innerHTML = `<span class="think working" style="height:30px"><span class="orb-s"></span><span class="lbl">${PREVIEW[r.agent].type} 준비 중</span></span>`;
      setTimeout(() => { L.cmd.close(); r.run(); }, L.reduced() ? 120 : 520);
    } else { L.cmd.close(); r.run(); }
  }

  /* ---------------- ⌘J agent panel ---------------- */
  L.panel = {
    toggle(force, focus) {
      const p = $('#panel'), open = force != null ? force : p.hidden;
      if (open) {
        p.innerHTML = panelTpl(); p.hidden = false;
        L.anim(p, [{ opacity: 0, transform: 'translateX(24px)' }, { opacity: 1, transform: 'none' }], { duration: 350, easing: L.E.sheet, fill: 'none' });
        p.querySelector('#pnClose').onclick = () => L.panel.toggle(false);
        p.addEventListener('click', panelClick);
        if (focus === 'needs') { const s = p.querySelector('#pnNeeds'); s && L.anim(s, [{ backgroundColor: 'var(--field)' }, { backgroundColor: 'transparent' }], { duration: 900, fill: 'none' }); }
      } else if (!p.hidden) {
        const a = L.anim(p, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(16px)' }], { duration: 245, easing: L.E.in });
        (a ? a.finished : Promise.resolve()).then(() => { p.hidden = true; });
      }
    },
  };
  const ACT = L.activity = [
    { t: '07:32', what: '복습 노트 초안 · 경제학 기초 8주차', sub: '핵심 구간 6 · 근거 3', undo: false },
    { t: '07:31', what: '캘린더 반영 · 기말 조 명단 12/10', sub: '공지 본문에서 날짜 추출', undo: true },
    { t: '07:31', what: '캘린더 후보 · 쪽지시험 (날짜 모호)', sub: '영상 18:42', undo: true },
  ];
  function panelTpl() {
    const S = L.todayState;
    const needs = (S ? S.needs : L.NEEDS).map((n) => `<div class="pn-row pn-need"><span class="need-rule"></span><div class="grow"><b>${n.title}</b><small>${n.cons}</small></div><button class="btn sm ${n.rank === 1 ? '' : 'ghost'}" data-need="${n.kind}">${n.kind === 'login' ? '이어받기' : n.kind === 'draft' ? '검토' : '고르기'}</button></div>`).join('');
    const fleet = L.COURSES.map((c) => { const st = (S ? S.run : L.RUN).s[c.id]; return `<div class="pn-row"><span class="sw c-${c.color}"></span><div class="grow"><b>${c.name}</b></div>${L.stChip(st.c)}</div>`; }).join('');
    const act = ACT.map((a, i) => `<div class="pn-row"><span class="num muted">${a.t}</span><div class="grow"><b>${a.what}</b><small>${a.sub}</small></div>${a.undo ? `<button class="btn sm quiet" data-undo="${i}">${icon('undo', 's')}되돌리기</button>` : ''}</div>`).join('');
    const working = $('#think').classList.contains('working');
    return `<div class="pn-h"><span class="orb-s ${working ? 'working' : ''}" style="width:22px;height:22px"></span><h3 class="t-section">에이전트</h3><button class="btn sm quiet icon" id="pnClose" aria-label="닫기">${icon('x')}</button></div>
      <div class="pn-body">
        <section class="pn-s"><h5>지금</h5><div class="pn-row"><span class="think ${working ? 'working' : ''}"><span class="orb-s"></span><span class="lbl">${working ? $('#thinkLbl').textContent : '쉬는 중 · 다음 수집 내일 07:30'}</span></span></div></section>
        <section class="pn-s" id="pnNeeds"><h5>필요해요 <span class="need-badge">${(S ? S.needs : L.NEEDS).length}</span></h5>${needs || '<p class="t-cap muted">기다리는 것이 없어요</p>'}</section>
        <section class="pn-s"><h5>수집 · run 7f3a</h5>${fleet}</section>
        <section class="pn-s"><h5>활동 · 실행 단위로 되돌리기</h5>${act}</section>
        <section class="pn-s"><h5>사용량 · 오늘</h5><div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:6px"><b class="num">US$3.20 / 5.00</b><span class="muted">전사 2.40 · 요약 0.80</span></div><div class="meter"><i class="a" style="width:48%"></i><i class="b" style="width:16%"></i></div></section>
      </div>
      <div class="composer"><textarea rows="1" placeholder="무엇이든 물어보세요, / 로 기능" aria-label="에이전트에게"></textarea><div class="bar"><span class="t-cap muted">에이전트는 제출하지 않아요</span><span class="grow" style="flex:1"></span><button class="send" aria-label="보내기">${icon('send')}</button></div></div>`;
  }
  function panelClick(e) {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.need === 'login') { L.panel.toggle(false); L.takeover.open('text'); }
    if (b.dataset.need === 'draft') { L.panel.toggle(false); L.go('notes', { params: { note: 'study' } }); }
    if (b.dataset.need === 'cand') { L.panel.toggle(false); L.go('calendar'); }
    if (b.dataset.undo != null) { const row = b.closest('.pn-row'); L.anim(row, [{ opacity: 1 }, { opacity: 0, transform: 'translateX(12px)' }], { duration: 200 }); setTimeout(() => row.remove(), 200); L.toast('실행 하나를 되돌렸어요'); }
    if (b.classList.contains('send')) { const ta = b.closest('.composer').querySelector('textarea'); if (ta.value.trim()) { L.panel.toggle(false); L.cmd.open(null, true); $('#cmdInput').value = ta.value; $('#cmdInput').dispatchEvent(new Event('input')); } }
  }

  /* ---------------- takeover sheet ---------------- */
  let expT = null;
  L.takeover = {
    open(course = 'text', instant) {
      const s = $('#sheet');
      s.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="로그인 이어받기">
        <div class="handle"></div>
        <div class="sh-h"><span class="sw c-lilac" style="width:14px;height:14px"></span><h2 class="t-title" style="font-size:18px">텍스트 분석 · 학교 로그인 이어받기</h2><button class="btn sm quiet icon" id="shX" aria-label="닫기">${icon('x')}</button></div>
        <div class="steps" id="shSteps"><span class="on">${icon('lock', 's')}1 이어받기</span><span>${icon('spin', 's')}2 확인 중</span><span>${icon('done', 's')}3 재개됨</span></div>
        <div id="shBody">
          <div class="browser"><div class="br-bar"><span class="dots"><i></i><i></i><i></i></span><span class="br-url">${icon('lock', 's')}학교 통합 로그인 · 서버 브라우저 화면</span><span class="br-live">실시간</span><span class="num">이 창은 <b id="shExp">4:52</b> 뒤 닫혀요</span></div>
            <div class="br-page"><div class="login-mock" aria-label="학교 사이트 로그인 화면 (예시)"><h4>통합 로그인</h4><div class="f">학번</div><div class="f">비밀번호</div><div class="b">로그인</div></div></div></div>
          <p class="sh-note">${icon('shield', 's')}<span><b>입력은 학교 사이트로만 가요 · LMS-BOT은 입력값을 기록하지 않아요.</b> 세션이 만료돼 자동 로그인을 한 번 시도했고 응답이 없어 멈췄어요. 반복 시도는 하지 않아요.</span></p>
        </div>
        <div class="sh-foot" id="shFoot"><button class="btn ghost" id="shLater">나중에 · 멈춘 채로 두기</button><span class="sp"></span><span class="t-cap muted">로그인을 마친 뒤 누르면 서버가 따로 확인해요</span><button class="btn" id="shDone">로그인 끝났어요 <span class="arr">→</span></button></div>
      </div>`;
      s.hidden = false;
      const sheet = $('.sheet', s);
      if (!instant) { L.anim(s, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: 'none' }); L.anim(sheet, [{ transform: 'translateY(40px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 530, easing: L.E.settle, fill: 'none' }); }
      $('#shX').onclick = $('#shLater').onclick = () => { L.takeover.close(); L.toast('멈춘 채로 두었어요 · 필요해요에 남아 있어요'); };
      $('#shDone').onclick = verify;
      s.onpointerdown = (e) => { if (e.target === s) L.takeover.close(); };
      let left = 4 * 60 + 52; clearInterval(expT);
      expT = setInterval(() => { left--; const el = $('#shExp'); if (!el) return clearInterval(expT); if (left <= 0) { clearInterval(expT); L.takeover.close(); L.toast('시간이 지나 서버 브라우저를 닫았어요 · 수집은 멈춘 채예요'); return; } L.reel(el, `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`, { dur: 300 }); }, 1000);
      if (L.q.get('step') === 'verify') setTimeout(verify, 50);
    },
    close() {
      const s = $('#sheet'); if (s.hidden) return; clearInterval(expT);
      const a = L.anim($('.sheet', s), [{ transform: 'none', opacity: 1 }, { transform: 'translateY(30px)', opacity: 0 }], { duration: 245, easing: L.E.in });
      (a ? a.finished : Promise.resolve()).then(() => { s.hidden = true; s.innerHTML = ''; });
    },
  };
  async function verify() {
    clearInterval(expT);
    const st = $('#shSteps'), b = $('#shBody'), f = $('#shFoot');
    st.children[0].className = 'ok'; st.children[1].className = 'on';
    b.innerHTML = `<div class="verify"><p class="t-label soft" style="margin:4px 0 6px">UI의 ‘완료’만으로는 인증 증거가 아니라서, 서버가 학교 세션을 따로 확인해요.</p>
      <div class="vr">${icon('board')}LMS${L.stChip('verify')}</div><div class="vr">${icon('board')}Canvas${L.stChip('queued')}</div><div class="vr">${icon('board')}유세인트${L.stChip('queued')}</div></div>`;
    f.innerHTML = '<span class="t-cap muted">확인이 끝나면 멈춘 지점(로그인)부터 다시 모아요</span>';
    L.anim(b, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 280 });
    const set = (i, c) => { const row = $$('.vr', b)[i]; if (!row) return; const old = row.querySelector('.chip'); old.outerHTML = L.stChip(c); L.anim(row.querySelector('.chip'), [{ opacity: 0, transform: 'scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 490, easing: L.E.snap }); };
    await L.wait(900); set(0, 'collected'); set(1, 'verify');
    await L.wait(800); set(1, 'collected'); set(2, 'verify');
    await L.wait(600); set(2, 'collected');
    $$('.vr .chip', b).forEach((c) => { c.lastElementChild.textContent = '확인됨'; });
    st.children[1].className = 'ok'; st.children[2].className = 'on';
    await L.wait(500);
    L.takeover.close();
    if (L.todayResume) L.todayResume();
  }

  /* ---------------- 원문 popover ---------------- */
  L.openSource = (it, anchor) => {
    $$('.src-pop').forEach((p) => p.remove());
    if (!it) return;
    const p = h(`<div class="src-pop" role="dialog" aria-label="원문"><h4><span class="src-k" style="background:var(--ink);color:var(--canvas);border-radius:4px;padding:0 6px;font-size:12px">원문</span>${it.src[0]} · ${it.src[1]}</h4>
      <div class="quote">${it.quote}</div>
      <div class="rev"><span class="num">${it.src[2]}</span><span>${it.src[3]}</span><span>판정은 제목이 아니라 이 본문으로 했어요</span></div>
      <div style="display:flex;gap:6px;margin-top:12px"><button class="btn sm ghost" data-x="board">${icon('board', 's')}보드에 올리기</button><button class="btn sm ghost" data-x="course">근거 따라가기</button><button class="btn sm quiet" data-x="close" style="margin-left:auto">닫기</button></div></div>`);
    document.body.appendChild(p);
    const r = (anchor || document.body).getBoundingClientRect();
    const top = Math.min(innerHeight - p.offsetHeight - 12, r.bottom + 8), left = Math.max(12, Math.min(innerWidth - p.offsetWidth - 12, r.left - 20));
    p.style.top = top + 'px'; p.style.left = left + 'px';
    L.anim(p, [{ opacity: 0, transform: 'translateY(-4px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: L.E.sheet, fill: 'none' });
    const close = () => { p.remove(); document.removeEventListener('pointerdown', out, true); };
    const out = (e) => { if (!p.contains(e.target)) close(); };
    setTimeout(() => document.addEventListener('pointerdown', out, true), 0);
    p.addEventListener('click', (e) => { const b = e.target.closest('[data-x]'); if (!b) return; close(); if (b.dataset.x === 'board') L.go('board'); if (b.dataset.x === 'course') L.go('courses', { params: { course: it.course } }); });
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act="source"]'); if (!b || b.closest('#v-today')) return;
    const id = b.closest('[data-item]') && b.closest('[data-item]').dataset.item;
    const it = L.ITEMS.concat(L.RESUMED_ITEMS).find((x) => x.id === id) || L.ITEMS[2];
    L.openSource(it, b);
  });

  /* ---------------- demo state bar (collapsible; collapsed on phones) ---------------- */
  L.demoBar = () => {
    if (document.documentElement.classList.contains('embed') || L.q.get('bar') === '0') return;
    const st = L.q.get('state') || 'ready';
    const bar = h(`<div class="demo-bar ${innerWidth < 720 || L.q.get('bar') !== '1' ? 'collapsed' : ''}" id="demoBar" role="toolbar" aria-label="시연 상태">
      <button class="db-tog" aria-label="시연 상태 바 펼치기/접기">${icon('filter', 's')}<span>시연</span></button>
      <span class="db-lbl">상태</span>
      <button data-s="ready" aria-pressed="${st === 'ready'}">기본</button><button data-s="handoff" aria-pressed="${st === 'handoff'}">필요해요 등장</button><button data-s="auth" aria-pressed="${st === 'auth'}">이어받기</button><button data-s="resumed" aria-pressed="${st === 'resumed'}">재개됨</button><button data-s="done" aria-pressed="${st === 'done'}">오늘 끝</button>
      <button data-s="drop">모닝 드롭</button><button data-m="1" aria-pressed="${document.documentElement.dataset.motion === 'reduced'}">모션 줄이기</button></div>`);
    document.body.appendChild(bar);
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.classList.contains('db-tog')) { bar.classList.toggle('collapsed'); return; }
      if (b.dataset.m) { L.setMotion(document.documentElement.dataset.motion === 'reduced' ? 'full' : 'reduced'); b.setAttribute('aria-pressed', document.documentElement.dataset.motion === 'reduced'); return; }
      const s = b.dataset.s, u = new URL(location.href);
      u.searchParams.set('view', 'today'); u.searchParams.delete('drop');
      if (s === 'ready') u.searchParams.delete('state'); else if (s === 'drop') { u.searchParams.delete('state'); u.searchParams.set('drop', '1'); } else u.searchParams.set('state', s);
      location.href = u.toString();
    });
  };
})();
