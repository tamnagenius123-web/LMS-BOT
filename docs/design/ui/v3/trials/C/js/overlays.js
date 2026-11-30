// ⌘K command bar (M7), ⌘J agent panel, login takeover sheet (M6).
(() => {
  const { $, $$, h, E, anim, wait, reduced, toast, I, flip, courseById } = App;
  const ic = {
    go: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    plus: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 3v10M3 8h10" stroke-linecap="round"/></svg>',
    redo: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12.5 6.5A5 5 0 1 0 13 10" stroke-linecap="round"/><path d="M13 3v3.5H9.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    key: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>',
    doc: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 2.5h5.5L12 5v8.5H4z"/></svg>',
    board: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="2.5" width="12" height="11" rx="2"/></svg>',
    link: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M6.5 9.5 9.5 6.5M7 4.5l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1M9 11.5l-1 1A2.5 2.5 0 0 1 4.5 9l1-1" stroke-linecap="round"/></svg>',
    orb: '<span class="orb" style="width:14px;height:14px;border-radius:50%;display:block"></span>',
  };

  // ---------------- ⌘K ----------------
  const ROWS = [
    { g: '최근', ic: ic.doc, lb: '8주차 · 탄력성', sub: '복습 노트', k: '↵', run: () => App.go('notes') },
    { g: '최근', ic: ic.board, lb: '기말 지도', sub: '보드 · 경제학 기초', k: '↵', run: () => App.go('board') },
    { g: '이동', ic: ic.go, lb: '오늘', k: 'G T', run: () => App.go('today') },
    { g: '이동', ic: ic.go, lb: '보드', k: 'G B', run: () => App.go('board') },
    { g: '이동', ic: ic.go, lb: '노트', k: 'G N', run: () => App.go('notes') },
    { g: '이동', ic: ic.go, lb: '캘린더', k: 'G C', run: () => App.go('calendar') },
    { g: '실행', ic: ic.plus, lb: '새 노트', k: 'N', run: () => { App.go('notes'); setTimeout(() => App.notes?.newPage(), 300); } },
    { g: '실행', ic: ic.plus, lb: '새 스티키', sub: '보드', k: 'S', run: () => { App.go('board'); setTimeout(() => App.board?.addSticky(), 400); } },
    { g: '실행', ic: ic.redo, lb: '다시 수집', sub: '금융시장론만', k: 'R', run: () => { App.go('today'); setTimeout(() => $('#fin-retry')?.click(), 300); } },
    { g: '실행', ic: ic.key, lb: '로그인 이어받기', sub: '텍스트 분석', k: 'L', run: () => App.takeover.open() },
    { g: '실행', ic: ic.link, lb: '연결', sub: '세션 · 권한 · 사용량', k: '', run: () => App.panel.toggle(true, 'conn') },
    { g: '에이전트에게 묻기', ic: ic.orb, agent: true, lb: '퀴즈 3 범위로 연습문제 3개 만들어 줘', sub: '보드에 카드로', k: '⌘↵', run: (row) => agentRun(row, '퀴즈 3 범위로 연습문제 3개 만들어 줘') },
    { g: '에이전트에게 묻기', ic: ic.orb, agent: true, lb: '이 보드 주제별로 묶어 줘', sub: '보드 정리', k: '⌘↵', run: (row) => { close(); App.go('board'); setTimeout(() => App.board?.agentTidy(), 500); } },
  ];
  let cmd = null, sel = 0, filtered = [];
  function open({ keyboard = false, from, q = '' } = {}) {
    if (cmd) return;
    const scrim = $('#cmdk'); scrim.hidden = false;
    scrim.innerHTML = `<div class="cmdk" role="dialog" aria-modal="true" aria-label="찾기 · 실행 · 묻기">
      <div class="cmdk-in"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14" stroke-linecap="round"/></svg><input id="cmdk-q" placeholder="무엇이든 물어보세요, / 로 기능" autocomplete="off" aria-controls="cmdk-list" value="${q}"><kbd>esc</kbd></div>
      <div class="cmdk-list" id="cmdk-list" role="listbox"><div class="cmdk-hl" id="cmdk-hl"></div></div>
      <div class="cmdk-foot"><span><kbd>↑</kbd><kbd>↓</kbd> 고르기</span><span><kbd>↵</kbd> 실행</span><span><kbd>⌘↵</kbd> 에이전트에게</span><span style="margin-left:auto">에이전트는 제출하지 않아요</span></div></div>`;
    cmd = $('.cmdk', scrim);
    // keyboard: opacity only, 120ms. click: origin-aware from the trigger, scale .96 → 1, 200ms
    if (keyboard || !from) anim(scrim, [{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: 'linear' });
    else { const r = from.getBoundingClientRect(), c = cmd.getBoundingClientRect(); cmd.style.transformOrigin = `${r.left + r.width / 2 - c.left}px ${r.top + r.height / 2 - c.top}px`; anim(cmd, [{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: E.sheet }); anim(scrim, [{ background: 'rgba(10,12,18,0)' }, {}], { duration: 200 }); }
    const inp = $('#cmdk-q'); inp.focus();
    inp.addEventListener('input', () => renderRows(true));
    inp.addEventListener('keydown', keys);
    scrim.addEventListener('pointerdown', (e) => { if (e.target === scrim) close(); });
    renderRows(false);
  }
  function renderRows(animate) {
    const list = $('#cmdk-list'), q = $('#cmdk-q').value.trim();
    const before = new Map($$('.cmdk-row', list).map(r => [r.dataset.i, r.getBoundingClientRect()]));
    filtered = ROWS.map((r, i) => ({ ...r, i })).filter(r => !q || r.agent || (r.lb + (r.sub || '')).includes(q));
    if (q && !filtered.some(r => !r.agent && (r.lb + (r.sub || '')).includes(q))) filtered = filtered.filter(r => r.agent);
    if (q) filtered = filtered.map(r => r.agent && r.i === ROWS.length - 2 ? { ...r, lb: q.length > 1 ? q : r.lb, free: true } : r).filter(r => !(r.agent && r.i === ROWS.length - 1 && q));
    let g = null, out = '';
    filtered.forEach((r, k) => {
      if (r.g !== g) { g = r.g; out += `<div class="cmdk-g">${g}</div>`; }
      out += `<button class="cmdk-row" role="option" data-i="${r.i}" data-k="${k}" type="button"><span class="ic ${r.agent ? 'agent' : ''}">${r.ic}</span><span class="lb">${r.lb}${r.sub ? `<small>${r.sub}</small>` : ''}</span>${r.k ? `<kbd>${r.k}</kbd>` : ''}</button>`;
      if (r.agent && (k === filtered.findIndex(x => x.agent))) out += `<div class="cmdk-preview"><span class="ci-chip"><span class="ci-dots"><b></b><b></b><b class="off"></b></span>건드리는 것 <span class="num">보드 1</span> · 예상 <span class="num">US$0.02</span> · 근거 <span class="num">퀴즈 3 공지 + 8주차 전사</span></span></div>`;
    });
    list.innerHTML = `<div class="cmdk-hl" id="cmdk-hl"></div>` + out;
    $$('.cmdk-row', list).forEach(b => { b.onpointermove = () => setSel(+b.dataset.k); b.onclick = () => choose(+b.dataset.k); });
    // non-matching rows leave at once; survivors FLIP up
    if (animate && !reduced()) $$('.cmdk-row', list).forEach(r => { const a = before.get(r.dataset.i); if (!a) return; const b = r.getBoundingClientRect(); const dy = a.top - b.top; if (Math.abs(dy) > 1) r.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 280, easing: E.io }); });
    setSel(q ? filtered.findIndex(r => !r.agent) >= 0 ? filtered.findIndex(r => !r.agent) : 0 : 0, true);
  }
  function setSel(k, instant) {
    sel = Math.max(0, Math.min(k, filtered.length - 1));
    const rows = $$('.cmdk-row'); rows.forEach((r, i) => r.setAttribute('aria-selected', i === sel));
    const r = rows[sel], hl = $('#cmdk-hl'); if (!r || !hl) return;
    if (instant) hl.style.transition = 'none';
    hl.style.transform = `translateY(${r.offsetTop}px)`;
    if (instant) { void hl.offsetWidth; hl.style.transition = ''; }
    r.scrollIntoView({ block: 'nearest' });
  }
  function keys(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setSel(sel + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(sel - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); if (e.metaKey || e.ctrlKey) { const k = filtered.findIndex(r => r.agent); choose(k >= 0 ? k : sel); } else choose(sel); }
  }
  function choose(k) { const r = filtered[k]; if (!r) return; const row = $$('.cmdk-row')[k]; if (r.agent && !r.free && r.i === ROWS.length - 1) { r.run(row); return; } if (r.agent) { agentRun(row, r.lb); return; } close(); r.run(row); }
  function close() {
    const scrim = $('#cmdk'); if (!cmd) return; cmd = null;
    const a = anim(scrim, [{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: E.in, fill: 'forwards' });
    (a ? a.finished : Promise.resolve()).then(() => { scrim.hidden = true; scrim.innerHTML = ''; });
  }
  // the agent row becomes a thinking pill in place → result → close → cards drop onto the board
  async function agentRun(row, text) {
    $('#cmdk-q').disabled = true;
    row.classList.add('thinking');
    const lb = $('.lb', row); const t0 = performance.now();
    lb.innerHTML = `<span class="think-in"><span class="orb working"></span><span id="ar-l">퀴즈 3 공지 본문 읽는 중</span><span class="t-mono" style="color:var(--lcd-muted)" id="ar-t">0:00</span></span>`;
    anim($('.think-in', row), [{ clipPath: 'inset(0 100% 0 0 round 14px)' }, { clipPath: 'inset(0 0 0 0 round 14px)' }], { duration: 320, easing: E.out });
    const tick = setInterval(() => { const s = Math.floor((performance.now() - t0) / 1000); const e = $('#ar-t'); if (e) e.textContent = `0:0${s}`; }, 250);
    await wait(900); const l = $('#ar-l'); if (l) l.textContent = '8주차 전사에서 계산 문제 찾는 중';
    await wait(900); if ($('#ar-l')) $('#ar-l').textContent = '보드에 카드 3장 추가함';
    clearInterval(tick);
    App.panel.log(`⌘K · “${text}” → 보드 ‘기말 지도’에 파생 카드 3장 (근거 2)`, true);
    await wait(500); close();
    if (App.view !== 'board') App.go('board');
    setTimeout(() => App.board?.dropQuizCards(), App.view === 'board' ? 150 : 520);
  }
  App.cmdk = { open, close };
  $('#side-search').onclick = (e) => open({ from: e.currentTarget });
  $('#top-search').onclick = (e) => open({ from: e.currentTarget });

  // ---------------- ⌘J agent panel ----------------
  const LOG = [
    { t: '09:41', m: '현대시 읽기 · 7주차 영상 전사 시작 (청크 6개)', undo: false },
    { t: '09:12', m: '경제학 기초 · 8주차 복습 노트 초안 #a41c 작성 (근거 3) — 확인 대기', undo: false },
    { t: '07:31', m: '데이터 분석 입문 · 공지 본문에서 휴강 판정, 캘린더 10:30 수업을 휴강으로 표시', undo: true },
    { t: '07:30', m: '수집 시작 · run 7f3a · 6과목 병렬', undo: false },
  ];
  let mode = 'agent';
  function panelHTML() {
    const q = App.today.queue();
    const cs = App.today.st.courses;
    if (mode === 'conn') return `
      <div class="ap-h"><span class="avatar-px">하</span><b>연결</b><span class="t-cap muted">세션 · 권한 · 사용량</span><div class="r"><button class="icon-btn" data-pmode="agent" aria-label="에이전트 보기" title="에이전트">${ic.orb}</button><button class="icon-btn" data-close aria-label="닫기">${I.x}</button></div></div>
      <div class="ap-body">
        <div class="ap-sec"><h3>학교 계정</h3><div class="cred">${I.lock}<span><b style="color:var(--ink)">암호화 저장됨</b> · 값은 표시하지 않음</span><button class="btn btn-ghost btn-xs" style="margin-left:auto" type="button">다시 입력</button></div></div>
        <div class="ap-sec"><h3>세션</h3>
          <div class="sess-row"><span class="grow">LMS</span>${App.statusTag('ok', '유효')}</div>
          <div class="sess-row"><span class="grow">Canvas</span>${App.today.st.loginDone ? App.statusTag('ok', '유효') : App.statusTag('need', '만료')}</div>
          <div class="sess-row"><span class="grow">유세인트</span>${App.statusTag('ok', '유효')}</div></div>
        <div class="ap-sec"><h3>에이전트가 할 수 있는 것</h3>
          <div class="tool-map"><div class="tool-col">
            <div class="tool">읽기 · LMS 공지 · 과제 · 영상<span class="sub tag ok">${I.ok}허용</span></div>
            <div class="tool">쓰기 · 노트 · 보드 (제안으로만)<span class="sub tag line">제안</span></div>
            <div class="tool">쓰기 · 서비스 캘린더 (후보로만)<span class="sub tag line">제안</span></div>
            <div class="tool none">${I.lock} 과제 제출 · LMS에 쓰기<span class="tag ink">${I.x}금지 · 잠김</span></div></div></div></div>
        <div class="ap-sec"><h3>자동 규칙</h3><div class="rules">
          <div class="rule"><span class="andor">언제</span><span class="token">공지 본문</span>에 <span class="token">휴강</span> → <span class="andor">그러면</span> 캘린더 수업을 휴강으로</div>
          <div class="rule"><span class="andor">언제</span><span class="token">영상에서만</span> 나온 날짜 → <span class="andor">그러면</span> 후보로만 올리기</div></div></div>
      </div>`;
    return `
      <div class="ap-h"><span class="orb working"></span><b>에이전트</b><span class="t-cap muted">이름 없는 일꾼 · ⌘J</span><div class="r"><button class="icon-btn" data-pmode="conn" aria-label="연결 보기" title="연결">${ic.link}</button><button class="icon-btn" data-close aria-label="닫기">${I.x}</button></div></div>
      <div class="ap-body">
        <div class="ap-sec"><h3>지금</h3><span class="think" style="display:inline-flex;align-items:center"><span class="orb working"></span><span>${$('#think-lbl').textContent}</span><span class="t-mono">${$('#think-t').textContent}</span></span>
          <div class="steps"><div class="step"><span class="st-glyph">${I.ok}</span>영상 확보 · 음성 분리</div><div class="step on"><span class="st-glyph">${I.run}</span>전사 청크 ${App.today.st.poemChunk || 4}/6</div><div class="step"><span class="st-glyph" style="color:var(--faint)">${I.wait}</span>핵심 구간 → 공지 대조</div></div></div>
        <div class="ap-sec"><h3>필요해요 <span class="t-mono">${q.length}</span></h3>${q.length ? q.map((x, i) => `<div class="qrow ${i === 0 ? 'top' : ''}"><span class="rk">${i + 1}</span><span class="tx">${x.title}<small>${x.label} · 순위 로그인 > 한도 > 초안 > 후보</small></span><button class="btn ${i === 0 ? '' : 'btn-ghost'} btn-xs" type="button" data-q="${x.kind}">${x.kind === 'login' ? '이어받기' : x.kind === 'draft' ? '열기' : '고르기'}</button></div>`).join('') : '<p class="t-cap muted" style="margin:0">기다리는 게 없어요.</p>'}</div>
        <div class="ap-sec"><h3>수집 <span class="t-mono">run 7f3a</span></h3><div class="mini-fleet">${cs.map(c => `<div class="mf c-${c.c}"><span class="sw"></span><span>${c.name}</span>${App.statusTag(c.state === 'check' ? 'run' : c.state, c.state === 'check' ? '확인 중' : null)}<span class="t-mono">${c.at.slice(0, 5)}</span></div>`).join('')}</div></div>
        <div class="ap-sec"><h3>활동 <span class="t-mono">실행마다 되돌리기</span></h3><div class="log" id="ap-log">${LOG.map((l, i) => `<div class="log-row"><span class="t-mono">${l.t}</span><span>${l.m}</span>${l.undo ? `<button class="btn-link" type="button" data-undo="${i}">되돌리기</button>` : '<span></span>'}</div>`).join('')}</div></div>
        <div class="ap-sec"><h3>사용량 <span class="t-mono">하루 한도</span></h3><div class="big-cost">US$3.20 <small>/ 5.00</small></div><div class="meter"><span class="a" style="width:46%"></span><span class="b" style="width:18%"></span></div><div class="meter-l"><span>전사 <span class="num">US$2.30</span></span><span>요약 <span class="num">US$0.90</span></span><span>남음 <span class="num">US$1.80</span></span></div></div>
      </div>
      <div class="ap-compose"><div class="composer"><textarea rows="2" placeholder="에이전트에게 이어서 묻기 — 예: 금융시장론 왜 실패했어?" aria-label="에이전트에게 묻기"></textarea><div class="bar"><span class="ci-chip"><span class="ci-dots"><b></b><b class="off"></b><b class="off"></b></span>읽기만 · 예상 <span class="num">US$0.01</span></span><span class="grow"></span><button class="send" type="button" aria-label="보내기">${I.arrow}</button></div></div></div>`;
  }
  function renderPanel() {
    const p = $('#apanel'); p.innerHTML = panelHTML();
    $$('[data-close]', p).forEach(b => b.onclick = () => toggle(false));
    $$('[data-pmode]', p).forEach(b => b.onclick = () => { mode = b.dataset.pmode; renderPanel(); });
    $$('[data-q]', p).forEach(b => b.onclick = () => { const k = b.dataset.q; k === 'login' ? App.takeover.open() : k === 'draft' ? App.go('notes') : App.go('calendar'); });
    $$('[data-undo]', p).forEach(b => b.onclick = () => { b.replaceWith(h('span', { class: 't-cap muted' }, '되돌림')); toast('그 실행을 되돌렸어요', { mono: 'run 단위' }); });
    const send = $('.send', p), ta = $('textarea', p);
    if (send) send.onclick = () => { if (!ta.value.trim()) return; LOG.unshift({ t: '09:41', m: `질문 · “${ta.value.trim()}” → 금융시장론 공지 페이지가 503을 돌려줘서 본문을 못 읽었어요. 07:30 이후 재시도하지 않았어요.` }); ta.value = ''; renderPanel(); };
  }
  function toggle(force, m) {
    const app = $('#app'); const open = force ?? !app.classList.contains('panel-open');
    if (m) mode = m; else if (open && force == null) mode = 'agent';
    if (open) { renderPanel(); $('#apanel').inert = false; } else $('#apanel').inert = true;
    app.classList.toggle('panel-open', open);
    if (open) $$('.ap-sec', $('#apanel')).forEach((s, i) => anim(s, [{ opacity: 0, transform: 'translateX(12px)' }, { opacity: 1, transform: 'none' }], { duration: 280, delay: 60 + i * 40, easing: E.out, fill: 'backwards' }));
    setTimeout(() => window.dispatchEvent(new Event('resize')), 360);
  }
  App.panel = { toggle, log(m, undo) { LOG.unshift({ t: '09:4' + Math.min(9, LOG.length), m, undo }); if ($('#app').classList.contains('panel-open')) renderPanel(); } };
  $('#think').onclick = () => toggle();

  // ---------------- takeover (login hand-off) ----------------
  let tk = null, expT = null;
  function openTk() {
    if (tk || App.today.st.loginDone) return;
    const scrim = $('#takeover'); scrim.hidden = false;
    scrim.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="tk-h">
      <div class="sheet-h"><span class="needs-chip">${I.lock}지금 필요해요</span><h2 id="tk-h">로그인 이어받기 · 텍스트 분석</h2><div class="r"><button class="icon-btn" data-tk-close aria-label="닫기 (멈춘 채로 두기)">${I.x}</button></div></div>
      <div class="sheet-b" id="tk-b">
        <div class="steps3" id="tk-steps"><span class="on">1 이어받기</span><span>→</span><span>2 확인 중</span><span>→</span><span>3 재개됨</span></div>
        <div class="expiry lcd"><span class="lcd-num" id="tk-exp">4:52</span><span class="cap">남은 시간</span><span class="grow">서버 브라우저가 열려 있는 동안만 로그인할 수 있어요. 시간이 지나면 브라우저를 닫고 수집은 멈춘 채로 둬요.</span></div>
        <div class="browser"><div class="bbar"><i></i><i></i><i></i><span class="url">${I.lock}학교 통합 로그인 · 서버 브라우저 · 격리됨</span></div>
          <div class="page"><div class="form"><span class="gl"></span><span class="t-cap muted">학교 사이트 화면</span><span class="fld">아이디<span class="caret"></span></span><span class="fld">비밀번호</span><span class="sbtn"></span></div><span class="live tag ink"><span class="orb working" style="width:8px;height:8px;border-radius:50%"></span>실시간 화면</span></div></div>
        <div class="privacy"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 1.5 13 3.5v4c0 3-2.2 5.4-5 6.5-2.8-1.1-5-3.5-5-6.5v-4z"/><path d="M5.8 8 7.3 9.5 10.3 6.5" stroke-linecap="round" stroke-linejoin="round"/></svg><span><b>입력은 학교 사이트로만 가요 · LMS-BOT은 입력값을 기록하지 않아요.</b><br>로그인이 끝나면 서버가 따로 세션을 확인해요. 이 화면의 ‘끝났어요’만으로는 재개하지 않아요.</span></div>
        <div class="probe" id="tk-probe" hidden></div>
      </div>
      <div class="sheet-f"><span class="grow">닫아도 멈춘 지점은 그대로 둬요</span><button class="btn btn-ghost" data-tk-close type="button">닫기</button><button class="btn" id="tk-done" type="button">로그인 끝났어요</button></div></div>`;
    tk = $('.sheet', scrim);
    const mobile = innerWidth <= 760;
    anim(scrim, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'linear' });
    anim(tk, [{ transform: mobile ? 'translateY(100%)' : 'translateX(calc(100% + 24px))' }, { transform: 'none' }], { duration: mobile ? 530 : 350, easing: mobile ? E.settle : E.sheet });
    $$('[data-tk-close]', scrim).forEach(b => b.onclick = () => closeTk(true));
    scrim.onpointerdown = (e) => { if (e.target === scrim) closeTk(true); };
    $('#tk-done').onclick = verify;
    let s = 292; expT = setInterval(() => { s--; const e = $('#tk-exp'); if (e) e.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; if (s <= 0) closeTk(true, true); }, 1000);
    $('#tk-done').focus();
    App.panel.log('이어받기 시트 열림 · 텍스트 분석 (서버 브라우저 4:52)');
  }
  async function verify() {
    const steps = $('#tk-steps').children; steps[0].className = 'done'; steps[2].className = 'on';
    const pr = $('#tk-probe'); pr.hidden = false;
    $('#tk-done').disabled = true; $('#tk-done').textContent = '확인 중…';
    pr.innerHTML = `<div class="p"><span class="grow">LMS 세션</span><span class="spin"></span></div><div class="p"><span class="grow">Canvas 세션</span><span class="spin"></span></div>`;
    $$('.p', pr).forEach((p, i) => anim(p, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 280, delay: i * 60, easing: E.out, fill: 'backwards' }));
    await wait(900);
    $$('.p', pr)[0].innerHTML = `<span class="grow">LMS 세션</span>${App.statusTag('ok', '확인됨')}`;
    $$('.p', pr)[1].innerHTML = `<span class="grow">Canvas 세션</span><span class="t-cap muted">확인 중…</span><span class="spin"></span>`;
    await wait(1000);
    $$('.p', pr)[1].innerHTML = `<span class="grow">Canvas 세션</span>${App.statusTag('ok', '확인됨')}`;
    steps[2].className = 'done'; steps[4].className = 'on';
    $('#tk-done').textContent = '재개됨';
    await wait(500);
    closeTk(false);
    toast('재개됨 · 텍스트 분석 수집을 멈춘 지점에서 이어서 해요', { mono: '독립 확인 2/2' });
    if (App.view !== 'today') App.go('today');
    setTimeout(() => App.today.loginResolved(), 200);
  }
  function closeTk(paused, expired) {
    clearInterval(expT);
    const scrim = $('#takeover'); if (!tk) return;
    const mobile = innerWidth <= 760;
    const a = anim(tk, [{ transform: 'none' }, { transform: mobile ? 'translateY(100%)' : 'translateX(calc(100% + 24px))' }], { duration: 245, easing: E.in, fill: 'forwards' });
    anim(scrim, [{ opacity: 1 }, { opacity: 0 }], { duration: 245, fill: 'forwards' });
    tk = null;
    (a ? a.finished : Promise.resolve()).then(() => { scrim.hidden = true; scrim.innerHTML = ''; });
    if (paused) toast(expired ? '시간이 지나 브라우저를 닫았어요 · 수집은 멈춘 채로 둬요' : '멈춘 채로 뒀어요 · 언제든 이어받을 수 있어요');
  }
  App.takeover = { open: openTk, close: closeTk };

  addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (tk) closeTk(true); else if ($('#app').classList.contains('panel-open') && !cmd) toggle(false); } });
})();
