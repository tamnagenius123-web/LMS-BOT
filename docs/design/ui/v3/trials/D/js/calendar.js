/* 캘린더 — planner week (pastel class cards, now line, 휴강 hatched, 영상에서만 marked, candidate confirmed by drag or one click)
   and 플랜: an Arc-style Gantt (dark) whose study-block bars drag with dependency highlight and a Today line. */
(function () {
  'use strict';
  const L = window.LMS, { $, $$, h, icon } = L;
  const DAYS = [['월', '11/30'], ['화', '12/1'], ['수', '12/2'], ['목', '12/3'], ['금', '12/4'], ['토', '12/5'], ['일', '12/6']];
  const H0 = 9, H1 = 19, PX = 54;
  const EV = [
    { id: 'e1', d: 0, s: 10.5, e: 11.75, c: 'econ', t: '경제학 기초', sub: '10:30–11:45' },
    { id: 'e2', d: 1, s: 12, e: 13.25, c: 'fin', t: '금융시장론', sub: '12:00–13:15' },
    { id: 'e3', d: 1, s: 13.5, e: 14.75, c: 'write', t: '전공 글쓰기', sub: '13:30–14:45' },
    { id: 'e4', d: 2, s: 10.5, e: 11.75, c: 'econ', t: '경제학 기초', sub: '10:30–11:45' },
    { id: 'e5', d: 2, s: 14, e: 14.75, c: 'write', t: '글쓰기 면담', sub: '14:00 → 목 16:30', moved: true, src: ['LMS 공지', '전공 글쓰기', '12/01 18:20', 'rev 2'] },
    { id: 'e6', d: 3, s: 10.5, e: 11.75, c: 'da', t: '데이터 분석 입문', sub: '10:30–11:45', cancel: true, src: ['LMS 공지', '데이터 분석 입문', '12/01 09:10', 'rev 2'] },
    { id: 'e7', d: 3, s: 13.5, e: 14.75, c: 'poem', t: '현대시 읽기', sub: '13:30–14:45', note: '쪽지시험 언급 ▶' },
    { id: 'e8', d: 3, s: 15, e: 16.25, c: 'text', t: '텍스트 분석', sub: '15:00–16:15', lock: true },
    { id: 'e9', d: 3, s: 16.5, e: 17.25, c: 'write', t: '글쓰기 면담', sub: '16:30–17:15', src: ['LMS 공지', '전공 글쓰기', '12/01 18:20', 'rev 2'] },
    { id: 'e10', d: 3, s: 17.75, e: 18.75, c: 'econ', t: '복습 노트 8주차 읽기', sub: '에이전트 제안 · 30분', ghost: true },
    { id: 'e11', d: 4, s: 10.5, e: 11.75, c: 'da', t: '데이터 분석 실습', sub: '10:30–11:45' },
    { id: 'e12', d: 4, s: 17.25, e: 18, c: 'econ', t: '퀴즈 3 마감', sub: '18:00 · LMS에서 직접', due: true, src: ['LMS 공지', '경제학 기초', '12/01 09:00', 'rev 1'] },
  ];
  let root, mode = 'week', candDone = L.store.get('cal:cand', null);

  const view = {
    mount(el) {
      root = el;
      mode = L.q.get('cal') === 'plan' ? 'plan' : L.q.get('cal') === 'month' ? 'month' : 'week';
      root.innerHTML = `<div class="cal">
        <aside class="cal-side">
          ${miniMonth()}
          <section class="cs-sec"><h4>과목</h4>${L.COURSES.map((c) => `<label class="cs-f"><input type="checkbox" checked data-f="${c.id}" class="sr"><span class="cb c-${c.color}">${icon('check', 's')}</span>${c.name}</label>`).join('')}</section>
          <section class="cs-sec" id="candSec"><h4>날짜 후보 <span class="t-cap muted">끌어서 확정</span></h4><div id="candBox"></div></section>
          <p class="cs-legend t-cap"><span><i class="lg lg-dash"></i>점선 = 확인 전</span><span><i class="lg lg-hatch"></i>빗금 = 휴강</span><span><i class="lg lg-vid">${icon('play', 's')}</i>영상에서만</span></p>
        </aside>
        <div class="cal-main">
          <header class="cal-h"><h1 class="t-page" id="calTitle">11월 30일 – 12월 6일</h1><span class="chip">${icon('clock', 's')}2학기 14주차</span><span class="sp"></span>
            <div class="seg" role="tablist" id="calSeg"><span class="seg-ind"></span><button role="tab" data-m="week">주</button><button role="tab" data-m="month">월</button><button role="tab" data-m="plan">플랜</button></div>
            <button class="btn sm ghost" id="calToday">오늘</button><button class="btn sm quiet icon" aria-label="이전 주">${icon('chev', 's flip')}</button><button class="btn sm quiet icon" aria-label="다음 주">${icon('chev', 's')}</button></header>
          <div id="calBody"></div>
        </div></div>`;
      renderCand();
      paint();
      root.addEventListener('click', onClick);
      root.addEventListener('keydown', (e) => { const ev = e.target.closest('[data-ev]'); if (ev && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); evPop(ev); } });
      root.addEventListener('change', onFilter);
    },
    enter() { requestAnimationFrame(segInd); const c = L.q.get('cand'); if (c && !candDone) setTimeout(() => confirmCand(+c), 400); },
  };
  L.views.calendar = view;

  function miniMonth() {
    const cells = []; // Dec 2026 starts on Tuesday; Monday-first grid
    cells.push('<span class="mm-d out">30</span>');
    for (let d = 1; d <= 31; d++) cells.push(`<span class="mm-d ${d === 3 ? 'is-today' : ''} ${[4, 9, 10].includes(d) ? 'dot' : ''} ${d >= 1 && d <= 6 ? 'wk' : ''}">${d}</span>`);
    return `<section class="mm"><div class="mm-h"><b>2026년 12월</b></div><div class="mm-g">${['월', '화', '수', '목', '금', '토', '일'].map((x) => `<span class="mm-w">${x}</span>`).join('')}${cells.join('')}</div></section>`;
  }
  function renderCand() {
    const box = $('#candBox', root);
    if (candDone) { box.innerHTML = `<div class="cand done"><span class="chip st-ok">${icon('check', 's')}직접 확정</span><b>쪽지시험 · 12/${candDone}(금)</b><small>원문 “다음 주 금요일”이 모호해서 직접 골랐어요</small><button class="lnk" id="candUndo">${icon('undo', 's')}되돌리기</button></div>`; return; }
    box.innerHTML = `<div class="cand" id="cand" tabindex="0" aria-label="날짜 후보: 현대시 읽기 쪽지시험. 끌어서 날짜에 놓기">
      <span class="wc-k"><span class="vid-k">${icon('play', 's')}영상에서만</span><span class="sw c-lemon"></span>현대시 읽기</span>
      <b>쪽지시험 · 범위 엘리엇까지</b>
      <p class="cand-why">“다음 주 금요일” — 강의(11/27 금) 기준이면 <b>12/4</b>, 오늘 기준이면 <b>12/11</b></p>
      <span class="src"><span class="src-k">원문</span>7주차 강의 영상 · ▶ 18:42 · 전사</span>
      <div class="cand-btns"><button class="btn sm ghost" data-cand="4">12/4(금)로</button><button class="btn sm ghost" data-cand="11">12/11(금)로</button></div>
      <span class="grip">${icon('grip')}</span></div>`;
    bindCandDrag();
  }
  function paint() {
    $$('#calSeg button', root).forEach((b) => b.setAttribute('aria-selected', b.dataset.m === mode));
    segInd();
    const body = $('#calBody', root);
    root.querySelector('.cal').classList.toggle('plan-mode', mode === 'plan');
    body.innerHTML = mode === 'plan' ? planTpl() : mode === 'month' ? monthTpl() : weekTpl();
    $('#calTitle', root).textContent = mode === 'month' ? '2026년 12월' : mode === 'plan' ? '플랜 · 12월 1일 – 12일' : '11월 30일 – 12월 6일';
    if (mode === 'plan') bindPlan();
    // narrow screens scroll the week sideways: start with today's column (Thu, 휴강) in view, gutter stays pinned
    const wk = $('#wk', body), tcol = wk && $('.col.is-today', wk);
    if (wk && tcol && wk.scrollWidth > wk.clientWidth + 4) wk.scrollLeft = Math.max(0, tcol.getBoundingClientRect().left - wk.getBoundingClientRect().left - 44 - 24);
  }
  function segInd() { const on = $('#calSeg [aria-selected="true"]', root), ind = $('#calSeg .seg-ind', root); if (on && ind) { ind.style.width = on.offsetWidth + 'px'; ind.style.transform = `translateX(${on.offsetLeft - 3}px)`; } }

  /* ---------------- week (library .week / .event / .now-line restyled) ---------------- */
  function weekTpl() {
    const y = (hh) => (hh - H0) * PX;
    const resumed = L.todayState && L.todayState.resumed;
    const cols = DAYS.map((d, i) => {
      const evs = EV.filter((e) => e.d === i).map((e) => {
        const c = L.course(e.c);
        const cls = ['event', 'ev', `c-${c.color}`, e.cancel && 'cancel', e.moved && 'moved', e.ghost && 'ghost', e.due && 'due', (e.e - e.s) < 1 && 'short'].filter(Boolean).join(' ');
        const badge = e.cancel ? '<span class="tape">휴강</span>' : e.moved ? '<span class="ev-st">변경됨</span>' : e.ghost ? '<span class="ev-st drvb"><span class="orb-s"></span>제안</span>' : e.lock && !resumed ? `<span class="ev-st">${icon('lock', 's')}공지 확인 전</span>` : e.note ? `<span class="ev-st">${e.note}</span>` : '';
        return `<div role="button" tabindex="0" class="${cls}" data-ev="${e.id}" style="top:${y(e.s)}px;height:${Math.max(26, (e.e - e.s) * PX - 4)}px" title="${e.ghost ? '에이전트 제안 · 클릭해서 수락' : '학교 시간표라 옮길 수 없어요 · 클릭해서 원문'}"><b>${e.t}</b><small class="num">${e.sub}</small>${badge}</div>`;
      }).join('');
      return `<div class="col ${i === 3 ? 'is-today' : ''} ${i > 4 ? 'wkend' : ''}" data-d="${i}">${evs}${i === 3 ? `<div class="now-line" style="top:${y(L.NOW.h)}px"><span></span></div>` : ''}</div>`;
    }).join('');
    const allday = DAYS.map((d, i) => `<div class="ad ${i === 3 ? 'is-today' : ''}" data-d="${i}">${i === 3 ? '<span class="pin hatch">휴강 1</span>' : ''}${i === 4 ? `<span class="pin due">◆ 퀴즈 3 <b class="num">18:00</b> · D-1</span>` : ''}${i === 4 && candDone === 4 ? '<span class="pin conf">✓ 쪽지시험 · 직접 확정</span>' : ''}${i === 4 && !candDone ? '<span class="pin cand-ghost">쪽지시험?</span>' : ''}</div>`).join('');
    return `<div class="wk" id="wk">
      <div class="wk-head"><span></span>${DAYS.map((d, i) => `<span class="${i === 3 ? 'is-today' : ''} ${i > 4 ? 'wkend' : ''}"><small>${d[0]}</small><b class="num">${d[1].split('/')[1]}</b></span>`).join('')}</div>
      <div class="wk-all"><span class="t-cap muted">종일</span>${allday}</div>
      <div class="week wk-grid" style="height:${(H1 - H0) * PX}px"><div class="wk-gut">${Array.from({ length: H1 - H0 }, (_, i) => `<span class="time num" style="top:${i * PX}px">${String(H0 + i).padStart(2, '0')}:00</span>`).join('')}<span class="now-chip num" style="top:${y(L.NOW.h)}px">09:41</span></div>${cols}</div>
      <div class="next-zone" id="nextZone" hidden><b>12/11(금)</b><small>다음 주</small></div>
    </div>`;
  }
  function monthTpl() {
    let cells = '<div class="mo-c out"><span>30</span></div>';
    for (let d = 1; d <= 31; d++) {
      const pins = { 3: '<i class="mp hatch">휴강 · 데이터 분석</i>', 4: '<i class="mp c-mint">◆ 퀴즈 3</i>', 9: '<i class="mp c-lilac">◆ 실습 2 (변경됨)</i>', 10: '<i class="mp c-sky">◆ 기말 조 명단</i>', 11: candDone === 11 ? '<i class="mp conf">✓ 쪽지시험</i>' : '<i class="mp cand-ghost">쪽지시험?</i>' };
      cells += `<div class="mo-c ${d === 3 ? 'is-today' : ''}"><span class="num">${d}</span>${pins[d] || ''}</div>`;
    }
    return `<div class="mo"><div class="mo-h">${['월', '화', '수', '목', '금', '토', '일'].map((x) => `<span>${x}</span>`).join('')}</div><div class="mo-g">${cells}</div></div>`;
  }

  /* ---------------- interactions ---------------- */
  function onClick(e) {
    const ev = e.target.closest('[data-ev]'); if (ev) return evPop(ev);
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.m) { mode = b.dataset.m; const u = new URL(location.href); u.searchParams.set('cal', mode); history.replaceState(null, '', u); swapBody(); return; }
    if (b.dataset.cand) return confirmCand(+b.dataset.cand);
    if (b.id === 'candUndo') { candDone = null; L.store.del('cal:cand'); renderCand(); paint(); return; }
    if (b.id === 'calToday') { const t = $('.col.is-today', root); t && L.anim(t, [{ backgroundColor: 'var(--volt-soft)' }, { backgroundColor: 'transparent' }], { duration: 700, fill: 'none' }); return; }
    if (b.dataset.ev) return evPop(b);
    if (b.dataset.acc) { acceptBar(b.dataset.acc); }
  }
  function swapBody() {
    const body = $('#calBody', root);
    if (L.reduced() || !body.animate) return paint();
    body.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-4px)' }], { duration: 120, easing: L.E.in }).onfinish = () => { paint(); body.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: L.E.out }); };
  }
  function onFilter(e) {
    const f = e.target.dataset.f; if (!f) return;
    const on = e.target.checked; e.target.nextElementSibling.classList.toggle('off', !on);
    $$(`.ev.c-${L.course(f).color}`, root).forEach((x) => { x.classList.toggle('hidden-c', !on); });
  }
  function evPop(b) {
    $$('.ev-pop').forEach((p) => p.remove());
    const e = EV.find((x) => x.id === b.dataset.ev), c = L.course(e.c);
    if (e.ghost) {
      b.classList.remove('ghost'); b.querySelector('.ev-st').innerHTML = `${icon('check', 's')}수락함`;
      L.anim(b, [{ transform: 'scale(.96)' }, { transform: 'none' }], { duration: 490, easing: L.E.snap, fill: 'none' });
      L.toast('복습 블록을 캘린더에 넣었어요 · 서비스 캘린더에만', { action: '되돌리기', onAction: () => { b.classList.add('ghost'); } });
      return;
    }
    const p = h(`<div class="ev-pop src-pop"><h4><span class="sw c-${c.color}"></span>${e.t} <span class="t-cap muted num">${e.sub}</span></h4>
      ${e.cancel ? '<div class="quote">12월 3일(목) 수업은 <mark>학회 참석으로 휴강합니다</mark>. 보강 일정은 추후 공지하겠습니다.</div>' : e.moved ? '<div class="quote">면담 시간을 <mark>12/3(목) 16:30으로 변경</mark>합니다.</div>' : e.due ? '<div class="quote">퀴즈 3은 <mark>12월 4일(금) 18시까지</mark> 응시하시기 바랍니다.</div>' : `<p class="t-label soft" style="margin:0">유세인트 시간표 · 학교 데이터라 옮길 수 없어요.${e.lock ? ' 로그인 이어받기 전이라 오늘 공지는 아직 확인 못 했어요.' : ''}</p>`}
      ${e.src ? `<div class="rev"><span class="src-k" style="background:var(--ink);color:var(--canvas);border-radius:4px;padding:0 6px;font-weight:700">원문</span>${e.src.join(' · ')}</div>` : ''}
      <div style="display:flex;gap:6px;margin-top:12px"><button class="btn sm ghost" data-x="board">${icon('board', 's')}보드에 올리기</button><button class="btn sm ghost" data-x="src">근거 따라가기</button>${e.due ? '<a class="btn sm ghost" href="#" onclick="return false">LMS에서 제출하기 ↗</a>' : ''}</div></div>`);
    document.body.appendChild(p);
    const r = b.getBoundingClientRect();
    p.style.left = Math.min(innerWidth - p.offsetWidth - 12, r.right + 8) + 'px'; p.style.top = Math.max(12, Math.min(innerHeight - p.offsetHeight - 12, r.top)) + 'px';
    L.anim(p, [{ opacity: 0, transform: 'translateX(-4px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: L.E.sheet, fill: 'none' });
    const out = (ev) => { if (!p.contains(ev.target)) { p.remove(); document.removeEventListener('pointerdown', out, true); } };
    setTimeout(() => document.addEventListener('pointerdown', out, true), 0);
    p.addEventListener('click', (ev) => { const x = ev.target.closest('[data-x]'); if (!x) return; p.remove(); if (x.dataset.x === 'board') L.go('board'); else L.go('courses', { params: { course: e.c } }); });
  }

  /* candidate: drag onto a day (or the next-week zone) → user-confirmed */
  function bindCandDrag() {
    const card = $('#cand', root); if (!card) return;
    card.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button') || mode === 'plan') return;
      e.preventDefault();
      const r0 = card.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
      const ghost = card.cloneNode(true); ghost.classList.add('cand-fly'); Object.assign(ghost.style, { left: r0.left + 'px', top: r0.top + 'px', width: r0.width + 'px' });
      document.body.appendChild(ghost); card.classList.add('picked');
      const zone = $('#nextZone', root); if (zone) { zone.hidden = false; L.anim(zone, [{ opacity: 0, transform: 'translateX(12px)' }, { opacity: 1, transform: 'none' }], { duration: 200, fill: 'none' }); }
      $$('.ad[data-d="4"], .col[data-d="4"]', root).forEach((x) => x.classList.add('can'));
      let vx = 0, lx = x0, tilt = 0, cur = [x0, y0], raf, target = null;
      const loop = () => {
        vx = vx * 0.8 + (cur[0] - lx) * 0.2; lx = cur[0]; tilt += ((L.reduced() ? 0 : Math.max(-6, Math.min(6, vx * 0.5))) - tilt) * 0.2;
        ghost.style.transform = `translate(${cur[0] - x0}px, ${cur[1] - y0}px) rotate(${tilt}deg) scale(1.03)`;
        const under = document.elementsFromPoint(cur[0], cur[1]);
        target = under.find((n) => n.id === 'nextZone') ? 11 : under.find((n) => n.matches && n.matches('.ad[data-d="4"], .col[data-d="4"]')) ? 4 : null;
        $$('.can', root).forEach((x) => x.classList.toggle('over', target === 4));
        zone && zone.classList.toggle('over', target === 11);
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
      const mv = (ev) => { cur = [ev.clientX, ev.clientY]; };
      const up = () => {
        cancelAnimationFrame(raf); removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
        $$('.can', root).forEach((x) => x.classList.remove('can', 'over'));
        if (zone) zone.hidden = true;
        if (target) { ghost.remove(); confirmCand(target); }
        else { ghost.animate([{ transform: ghost.style.transform }, { transform: 'none' }], { duration: 280, easing: L.E.io }).onfinish = () => { ghost.remove(); card.classList.remove('picked'); }; }
      };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
  }
  function confirmCand(day) {
    candDone = day; L.store.set('cal:cand', day);
    renderCand(); paint();
    const pin = $('.pin.conf', root);
    if (pin) L.anim(pin, [{ transform: 'translateY(-14px) scale(1.06)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 490, easing: L.E.snap });
    const S = L.todayState; if (S) { S.needs = S.needs.filter((n) => n.kind !== 'cand'); $('#needsCount').textContent = S.needs.length; }
    L.toast(`쪽지시험을 12/${day}(금)로 직접 확정했어요 · 모호한 이유는 카드에 남겨요`, { action: '되돌리기', onAction: () => { candDone = null; L.store.del('cal:cand'); renderCand(); paint(); } });
  }

  /* ---------------- 플랜 (Gantt, library .gantt / .bar / .today) ---------------- */
  const DW = 80, D0 = 1; // 12/1 at x=0
  const PLAN = {
    lanes: [
      { id: 'econ', name: '경제학 기초', sub: '퀴즈 3', ms: { d: 4.75, t: '퀴즈 3 마감 · 12/4 18:00' } },
      { id: 'text', name: '텍스트 분석', sub: '실습 2', ms: { d: 9.99, t: '실습 2 마감 · 12/9 23:59', old: 7.99 } },
      { id: 'da', name: '데이터 분석 입문', sub: '기말 조', ms: { d: 10.5, t: '조 명단 · 12/10' } },
      { id: 'poem', name: '현대시 읽기', sub: '쪽지시험', ms: { d: 11.5, t: '쪽지시험? · 후보', cand: true } },
    ],
    bars: [
      { id: 'p1', lane: 'econ', a: 1.5, b: 2.9, t: '복습 노트 읽기', pct: 50, row: 0 },
      { id: 'p2', lane: 'econ', a: 2.9, b: 3.8, t: '확인 질문', pct: 0, row: 1, dep: 'p1' },
      { id: 'p3', lane: 'econ', a: 3.8, b: 4.7, t: '보드 정리', pct: 0, row: 2, dep: 'p2' },
      { id: 't1', lane: 'text', a: 5, b: 8, t: '실습 2 초안', pct: 0, row: 0 },
      { id: 't2', lane: 'text', a: 8, b: 9, t: 'LMS 제출 · 직접', pct: 0, row: 1, dep: 't1', me: true },
      { id: 'd1', lane: 'da', a: 3, b: 8, t: '조원 모으기', pct: 30, row: 0 },
      { id: 'r1', lane: 'poem', a: 5, b: 9, t: '황무지 1부 읽기', pct: 0, row: 0, ghost: true },
    ],
  };
  const LANE_H = 112;
  function planTpl() {
    const x = (d) => (d - D0) * DW;
    const days = Array.from({ length: 12 }, (_, i) => i + 1);
    const lanes = PLAN.lanes.map((ln, li) => {
      const c = L.course(ln.id);
      const bars = PLAN.bars.filter((b) => b.lane === ln.id).map((b) => `<div class="bar pbar ${b.ghost ? 'ghost' : ''} ${b.me ? 'me' : ''}" data-bar="${b.id}" style="left:${x(b.a)}px;width:${(b.b - b.a) * DW - 4}px;top:${li * LANE_H + 14 + b.row * 30}px" tabindex="0" role="slider" aria-label="${b.t}"><span class="pb-t">${b.ghost ? '<span class="orb-s"></span>' : ''}${b.t}</span>${b.ghost ? `<button class="pb-acc" data-acc="${b.id}">수락</button>` : (b.b - b.a) * DW > 120 ? `<span class="pct num">${b.pct}%</span>` : ''}</div>`).join('');
      const ms = `<span class="ms ${ln.ms.cand ? 'ms-cand' : ''}" data-ms="${ln.id}" style="left:${x(ln.ms.d)}px;top:${li * LANE_H + 44}px" title="${ln.ms.t}"><i></i><small>${ln.ms.t}</small></span>${ln.ms.old ? `<span class="ms old" style="left:${x(ln.ms.old)}px;top:${li * LANE_H + 78}px"><i></i><small>변경됨 12/7</small></span>` : ''}`;
      return { lab: `<div class="pl-lane" style="height:${LANE_H}px"><span class="sw c-${c.color}"></span><div><b>${ln.name}</b><small>${ln.sub}</small></div></div>`, body: bars + ms };
    });
    return `<div class="plan gantt" id="plan">
      <div class="gantt-head"><b>플랜</b><span class="muted">막대를 끌면 앞뒤 단계가 이어져 보여요 · ◆ 마감은 원문에서 와서 잠겨 있어요</span><span class="sp"></span><span class="pl-legend"><i class="lg-pre"></i>선행<i class="lg-post"></i>후행</span></div>
      <div class="pl-grid"><div class="pl-lanes"><div class="pl-dh"></div>${lanes.map((l) => l.lab).join('')}</div>
        <div class="pl-scroll"><div class="pl-chart" style="width:${12 * DW}px">
          <div class="pl-days">${days.map((d) => `<span class="${d === 3 ? 'is-today' : ''} ${d === 5 || d === 6 ? 'wkend' : ''}"><small>${['화', '수', '목', '금', '토', '일', '월'][(d - 1) % 7]}</small>12/${d}</span>`).join('')}</div>
          <div class="pl-body" style="height:${PLAN.lanes.length * LANE_H}px">${lanes.map((l) => l.body).join('')}
            <div class="today" style="left:${x(3 + 9.68 / 24)}px"><b>오늘 09:41</b></div>
            <svg class="pl-wires" id="plWires"></svg>
            <span class="late" id="late" hidden>${icon('alert', 's')}마감 뒤로 밀림</span>
          </div></div></div></div>
      <div class="gantt-foot"><span class="muted">에이전트가 낸 막대는 점선 · 수락 전에는 캘린더에 들어가지 않아요</span><span class="sp"></span><button class="btn sm ghost-d" id="planUndo">${icon('undo', 's')}되돌리기</button></div>
    </div>`;
  }
  function wires(active) {
    const svg = $('#plWires', root); if (!svg) return;
    const body = svg.parentElement, br = body.getBoundingClientRect();
    svg.setAttribute('width', body.scrollWidth); svg.setAttribute('height', body.offsetHeight);
    let html = ''; let late = null;
    const R = (el) => { const r = el.getBoundingClientRect(); return { l: r.left - br.left, r: r.right - br.left, t: r.top - br.top, b: r.bottom - br.top, m: r.top - br.top + r.height / 2 }; };
    PLAN.bars.forEach((b) => {
      const el = $(`[data-bar="${b.id}"]`, root); if (!el) return;
      const B = R(el);
      if (b.dep) {
        const A = R($(`[data-bar="${b.dep}"]`, root));
        const cls = active && (active.chain.has(b.id) && active.chain.has(b.dep)) ? 'hi' : '';
        const x1 = A.r, y1 = A.m, x2 = B.l, y2 = B.m;
        const d = x2 >= x1 + 12 ? L.roundedPath([[x1, y1], [x1 + 8, y1], [x1 + 8, y2], [x2, y2]], 6) : L.roundedPath([[x1, y1], [x1 + 8, y1], [x1 + 8, (y1 + y2) / 2], [x2 - 8, (y1 + y2) / 2], [x2 - 8, y2], [x2, y2]], 6);
        html += `<path class="${cls} ${x2 < x1 ? 'bad' : ''}" d="${d}"/>`;
      }
      // last bar of a lane → milestone
      const lastInLane = !PLAN.bars.some((o) => o.dep === b.id) && !b.ghost;
      if (lastInLane) {
        const m = $(`[data-ms="${b.lane}"] i`, root); if (!m) return;
        const M = R(m); const broken = B.r > M.l + 2;
        html += `<path class="ms-w ${broken ? 'broken' : ''} ${active && active.chain.has(b.id) ? 'hi' : ''}" d="${L.roundedPath([[B.r, B.m], [B.r + 10, B.m], [B.r + 10, M.t + M.b - M.t > 0 ? (M.t + M.b) / 2 : M.t], [M.l, (M.t + M.b) / 2]], 6)}"/>`;
        if (broken && active && active.chain.has(b.id)) late = { x: B.r + 14, y: B.t - 26 };
      }
    });
    svg.innerHTML = html;
    const lt = $('#late', root);
    if (late) { lt.hidden = false; lt.style.left = late.x + 'px'; lt.style.top = late.y + 'px'; } else lt.hidden = true;
  }
  function chainOf(id) {
    const pre = new Set(), post = new Set(); let cur = PLAN.bars.find((b) => b.id === id);
    while (cur && cur.dep) { pre.add(cur.dep); cur = PLAN.bars.find((b) => b.id === cur.dep); }
    let q = [id]; while (q.length) { const n = q.shift(); PLAN.bars.filter((b) => b.dep === n).forEach((b) => { post.add(b.id); q.push(b.id); }); }
    return { pre, post, chain: new Set([id, ...pre, ...post]) };
  }
  let planUndo = [];
  function bindPlan() {
    requestAnimationFrame(() => wires(null));
    const plan = $('#plan', root);
    $('#planUndo', root).onclick = () => { const s = planUndo.pop(); if (!s) return; PLAN.bars.forEach((b) => { const o = s[b.id]; if (o) { b.a = o.a; b.b = o.b; } }); paint(); };
    plan.addEventListener('pointerdown', (e) => {
      const el = e.target.closest('.pbar'); if (!el || e.target.closest('button')) return;
      e.preventDefault();
      const b = PLAN.bars.find((x) => x.id === el.dataset.bar), x0 = e.clientX, a0 = b.a, len = b.b - b.a;
      planUndo.push(Object.fromEntries(PLAN.bars.map((x) => [x.id, { a: x.a, b: x.b }])));
      const ch = chainOf(b.id);
      plan.classList.add('dragging');
      $$('.pbar', plan).forEach((n) => { const id = n.dataset.bar; n.classList.toggle('pre', ch.pre.has(id)); n.classList.toggle('post', ch.post.has(id)); n.classList.toggle('dimmed', !ch.chain.has(id)); });
      el.classList.add('active');
      el.setPointerCapture(e.pointerId);
      let dx = 0;
      const mv = (ev) => {
        dx = ev.clientX - x0;
        b.a = a0 + dx / DW; b.b = b.a + len;
        el.style.left = (b.a - D0) * DW + 'px';
        el.style.transform = `translateY(-2px) rotate(${Math.max(-1.5, Math.min(1.5, (ev.movementX || 0) * 0.2))}deg)`;
        wires(ch);
      };
      const up = () => {
        el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up);
        const snapped = Math.round(b.a * 4) / 4; const from = (b.a - snapped) * DW; b.a = snapped; b.b = snapped + len;
        el.style.left = (b.a - D0) * DW + 'px'; el.style.transform = '';
        const an = L.anim(el, [{ transform: `translateX(${from}px)` }, { transform: 'none' }], { duration: 490, easing: L.E.snap, fill: 'none' });
        const follow = () => wires(ch); const tick = () => { follow(); if (an && an.playState === 'running') requestAnimationFrame(tick); }; requestAnimationFrame(tick);
        setTimeout(() => { plan.classList.remove('dragging'); $$('.pbar', plan).forEach((n) => n.classList.remove('pre', 'post', 'dimmed', 'active')); wires(null); const broken = $$('.ms-w.broken', plan).length; if (broken) L.toast('막대가 마감 뒤로 밀렸어요 · 마감은 원문이라 그대로예요', { ms: 3200 }); }, 900);
      };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
    });
    plan.addEventListener('keydown', (e) => {
      const el = e.target.closest('.pbar'); if (!el || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      const b = PLAN.bars.find((x) => x.id === el.dataset.bar), d = e.key === 'ArrowLeft' ? -0.25 : 0.25; b.a += d; b.b += d;
      el.style.left = (b.a - D0) * DW + 'px'; wires(chainOf(b.id));
    });
  }
  function acceptBar(id) {
    const b = PLAN.bars.find((x) => x.id === id); b.ghost = false;
    const el = $(`[data-bar="${id}"]`, root); el.classList.remove('ghost'); el.querySelector('.pb-acc').outerHTML = '<span class="pct num">0%</span>'; el.querySelector('.orb-s') && el.querySelector('.orb-s').remove();
    L.anim(el, [{ transform: 'scale(1.04)' }, { transform: 'none' }], { duration: 490, easing: L.E.snap, fill: 'none' });
    wires(null);
    L.toast('읽기 블록을 플랜에 넣었어요', { action: '되돌리기', onAction: () => { b.ghost = true; paint(); } });
  }
})();
