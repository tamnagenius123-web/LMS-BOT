// 캘린더 — planner week (lib .week/.col/.event/.now-line), candidate tray (drag onto a day),
// plan gantt (lib .gantt + demo.js drag idea, restyled): drag bars, highlight deps, '마감 뒤로 밀림'.
(() => {
  const { $, $$, h, E, anim, wait, reduced, store, toast, I, courseById, params, flip } = App;
  const C = App.cal = {};
  const H0 = 9, H1 = 19, PX = 56;
  const DAYS = [['월', 30, '11'], ['화', 1, '12'], ['수', 2, '12'], ['목', 3, '12'], ['금', 4, '12']];
  const EV = [
    { d: 0, s: '09:00', e: '10:15', c: 'econ' }, { d: 0, s: '13:30', e: '14:45', c: 'poem' }, { d: 0, s: '15:00', e: '16:15', c: 'write' },
    { d: 1, s: '10:30', e: '11:45', c: 'data' }, { d: 1, s: '13:30', e: '14:45', c: 'fin' }, { d: 1, s: '15:00', e: '16:15', c: 'text' },
    { d: 2, s: '09:00', e: '10:15', c: 'econ' }, { d: 2, s: '15:00', e: '16:15', c: 'write', kind: 'moved', note: '변경됨' }, { d: 2, s: '16:30', e: '17:45', c: 'write', note: '공지 rev 2 · 시간 변경' },
    { d: 3, s: '10:30', e: '11:45', c: 'data', kind: 'cancel' }, { d: 3, s: '13:30', e: '14:45', c: 'poem' }, { d: 3, s: '15:00', e: '16:15', c: 'text', kind: 'need' }, { d: 3, s: '17:00', e: '18:20', c: 'econ', kind: 'mine', title: '탄력성 복습 · 내 블록' },
    { d: 4, s: '09:30', e: '11:30', c: 'econ', kind: 'ghost', title: '퀴즈 3 확인 문제 풀기' }, { d: 4, s: '13:30', e: '14:45', c: 'fin' },
  ];
  let mode = 'week', candDone = null, filters = new Set(DATA.courses.map(c => c.id)), ghostState = 'prop';
  const y = (t) => { const [hh, mm] = t.split(':').map(Number); return ((hh - H0) * 60 + mm) / 60 * PX; };

  function render() {
    const mobile = innerWidth <= 760;
    const days = mobile ? [3, 4] : [0, 1, 2, 3, 4];
    $('#v-calendar').innerHTML = `<div class="cal">
      <aside class="cal-side">
        <div class="mini"><div class="mh"><span>2026년 12월</span><span class="t-mono muted">14주차</span></div><div class="mg">${['월', '화', '수', '목', '금', '토', '일'].map(d => `<span class="dw">${d}</span>`).join('')}${[30, ...Array.from({ length: 34 }, (_, i) => i + 1)].map((d, i) => { const out = i === 0 || d > 31; const n = d > 31 ? d - 31 : d; return `<span class="${out ? 'out' : ''} ${i < 7 && !out || i === 0 ? 'wk' : ''} ${n === 3 && !out ? 'td' : ''} ${[4, 7, 10].includes(n) && !out ? 'dl' : ''}">${n}</span>`; }).join('')}</div></div>
        <div class="fl"><h4>과목</h4><div class="chips" role="group" aria-label="과목 필터">${DATA.courses.map(c => `<button class="chip c-${c.c}" type="button" aria-pressed="${filters.has(c.id)}" data-f="${c.id}"><span class="sw"></span>${c.name}</button>`).join('')}</div></div>
        <div><h4>날짜 후보 <span class="t-mono">${candDone ? 0 : 1}</span></h4><div class="cands">${candDone ? `<p class="t-cap muted" style="margin:0">고를 후보가 없어요. ${candDone} 확정.</p>` : `
          <div class="cand c-lemon" id="cand" tabindex="0" aria-label="쪽지시험 후보 — 날짜 칸으로 끌어서 확정"><span class="tag dashed">${I.play}영상에서만</span> <span class="t-cap muted">현대시 읽기</span><b>쪽지시험 · 범위 엘리엇까지</b>
            <div class="why">“다음 주 금요일” — 기준일이 모호해요. 녹화일(11/27) 기준이면 <b style="display:inline;font-size:12px">12/4(금)</b>, 오늘 기준이면 <b style="display:inline;font-size:12px">12/11(금)</b>.</div>
            <div class="src" style="margin-bottom:10px"><b>원문</b>7주차 강의 영상<span class="sep">·</span>▶ 18:42<span class="sep">·</span>전사</div>
            <div class="opts"><button class="btn btn-ghost btn-xs" type="button" data-pick="12/4(금)">12/4로 확정</button><button class="btn btn-ghost btn-xs" type="button" data-pick="12/11(금)">12/11로 확정</button></div></div>`}</div></div>
        <div class="t-cap muted" style="line-height:1.5">학교 시간표 수업은 옮길 수 없어요. 후보와 내 블록만 움직여요.</div>
      </aside>
      <section class="cal-main">
        <div class="cal-h"><h2>11월 30일 – 12월 4일</h2><span class="t-mono ks">2학기 14주차</span>
          <div class="r"><button class="btn btn-ghost btn-sm" type="button" data-wk>오늘</button><div class="segm" role="tablist" id="cal-seg"><span class="ind"></span>${[['week', '주'], ['month', '월'], ['plan', '플랜']].map(([k, l]) => `<button role="tab" type="button" aria-selected="${mode === k}" data-mode="${k}">${l}</button>`).join('')}</div></div></div>
        <div id="cal-body"></div>
      </section></div>`;
    $('#cal-body').innerHTML = mode === 'plan' ? planHTML() : weekHTML(days);
    bind(days);
    requestAnimationFrame(() => moveSeg(true));
  }
  function evHTML(e) {
    const c = courseById(e.c);
    const k = e.kind || '';
    let st = '';
    if (k === 'cancel') st = `<span class="st"><span class="tag ink">${I.hatch}휴강</span></span>`;
    else if (k === 'need') st = `<span class="st"><span class="tag line">${I.lock}확인 못 함</span></span>`;
    else if (k === 'moved') st = `<span class="st"><span class="tag line">변경됨</span></span>`;
    else if (k === 'mine') st = `<span class="st"><span class="tag line">내 블록</span></span>`;
    else if (k === 'ghost') st = ghostState === 'ok' ? `<span class="st"><span class="agent-chip ok">${I.ok}확정</span></span>` : '';
    else if (k === 'conf') st = `<span class="st"><span class="tag ink">${I.ok}확정 · 내가</span></span>`;
    const top = y(e.s), hgt = y(e.e) - y(e.s);
    const ghostActs = k === 'ghost' && ghostState === 'prop' ? `<span class="agent-chip" style="margin-top:4px"><span class="orb"></span>파생 · 근거 2</span><div class="acts"><button class="btn btn-acc btn-xs" type="button" data-g="y">수락</button><button class="btn btn-ghost btn-xs" type="button" data-g="n">거절</button></div>` : '';
    return `<div class="event c-${c.c} ${k === 'ghost' && ghostState === 'ok' ? 'mine' : k === 'conf' ? 'unconf' : k}" style="top:${top}px;height:${Math.max(hgt, 30)}px" data-c="${e.c}" tabindex="0" role="button" aria-label="${e.title || c.name} ${e.s}–${e.e}">
      ${e.vid ? `<span class="vid">▶ 18:42</span>` : ''}<b>${e.title || c.name}</b><br><small>${e.s}–${e.e}</small>${e.note && k !== 'moved' ? `<br><small style="font-family:var(--f-ui)">${e.note}</small>` : ''}${ghostActs}${st}</div>`;
  }
  function weekHTML(days) {
    const hours = Array.from({ length: H1 - H0 }, (_, i) => H0 + i);
    const evs = EV;
    return `<div class="legend"><span><i style="background:var(--p-mint)"></i>수업 (과목 색)</span><span><i style="background:repeating-linear-gradient(135deg,var(--p-sky) 0 4px,var(--pane) 4px 7px);box-shadow:inset 0 0 0 1px var(--line-strong)"></i>휴강 · 공지 본문 판정</span><span><i style="border:1px dashed var(--ink-soft)"></i>확정 전 (후보·제안)</span><span><i style="border:1.5px solid var(--ink)"></i>내 블록</span><span><span class="vid t-mono" style="background:var(--ink);color:var(--pane);padding:0 4px;border-radius:3px">▶</span>영상에서만</span></div>
      <div class="wk" style="--days:${days.length}">
        <div class="wk-h"><div></div>${days.map(i => `<div class="${i === 3 ? 'today-h' : ''}">${DAYS[i][0]} <span class="dn">${DAYS[i][1]}</span>${i === 3 ? '<span class="tag acc" style="margin-left:auto">오늘</span>' : ''}</div>`).join('')}<div class="we we-h">토·일</div></div>
        <div class="wk-ad"><div>종일</div>${days.map(i => `<div>${i === 4 ? `<span class="pin"><span class="num">D-1</span>◆ 퀴즈 3 · 18:00</span>${candDone === '12/4(금)' ? `<span class="pin soft" id="cand-pin"><span class="num">▶</span>쪽지시험 · 현대시 · 확정</span>` : ''}` : i === 3 ? `<span class="pin soft"><span class="num">휴강</span>데이터 분석 입문</span>` : ''}</div>`).join('')}<div class="we-a"></div></div>
        <div class="week" style="height:${(H1 - H0) * PX}px">
          <div class="time">${hours.map(hh => `<span style="top:${(hh - H0) * PX}px">${String(hh).padStart(2, '0')}</span>`).join('')}</div>
          ${days.map(i => `<div class="col ${i === 3 ? 'td' : ''}" data-day="${i}">${evs.filter(e => e.d === i && filters.has(e.c)).map(evHTML).join('')}
            ${i === 4 ? `<div class="dlmark" style="top:${y('18:00')}px"><b>◆ 퀴즈 3 마감 18:00</b></div>` : ''}
            ${i === 3 ? `<div class="now-line" style="top:${y('09:41')}px"><span></span><b>09:41</b></div>` : ''}</div>`).join('')}
          <div class="col we"><span>일정 없음</span></div>
        </div></div>`;
  }
  // ---- plan gantt ----
  const D0 = 1; // 12/1 is column 0
  const LANES = [
    { g: '퀴즈 3 · 경제학 기초', c: 'econ', bars: [{ id: 'q1', t: '복습 노트 읽기', s: 2, n: 1.5, p: .6 }, { id: 'q2', t: '확인 문제 30분', s: 3.5, n: 1, p: 0, dep: 'q1', ghost: true }], ms: { t: '퀴즈 3', d: 4.75, label: '12/4 18:00', after: 'q2' } },
    { g: '실습 2 · 텍스트 분석', c: 'text', bars: [{ id: 't1', t: '데이터 정리', s: 4, n: 2, p: 0 }, { id: 't2', t: '분석 코드', s: 6, n: 1.5, p: 0, dep: 't1' }], ms: { t: '실습 2', d: 7.99, label: '12/7 23:59', after: 't2' } },
    { g: '기말 프로젝트 · 데이터 분석', c: 'data', bars: [{ id: 'p1', t: '조원 모으기', s: 2, n: 7, p: .3 }, { id: 'p2', t: '주제 정하기', s: 11, n: 4, p: 0, dep: 'p1' }], ms: { t: '명단 제출', d: 10.99, label: '12/10', after: 'p1' } },
    { g: '쪽지시험 · 현대시 읽기', c: 'poem', bars: [{ id: 'e1', t: '엘리엇 읽기', s: 8, n: 3, p: 0 }], ms: { t: '쪽지시험 (후보)', d: 11.5, label: '12/11?', after: 'e1', cand: true } },
  ];
  const CW = 64;
  function planHTML() {
    const rows = []; LANES.forEach(l => { rows.push({ group: l.g, c: l.c }); l.bars.forEach(b => rows.push({ bar: b, lane: l })); });
    let yy = 0; const pos = {};
    rows.forEach(r => { const hgt = r.group ? 32 : 40; if (r.bar) pos[r.bar.id] = yy + 7; r.y = yy; yy += hgt; });
    LANES.forEach(l => { const after = pos[l.ms.after]; l.ms.y = after; });
    C._pos = pos; C._h = yy;
    return `<div class="gantt" id="gantt">
      <div class="gantt-head"><b>플랜</b> <span class="t-mono" style="margin-left:8px">LMS 마감 ◆은 잠김 · 막대는 끌어서 옮기기 · 올리면 앞뒤 단계가 켜져요</span></div>
      <div class="gantt-grid" style="display:grid">
        <div class="gantt-lanes"><div class="group" style="height:37px"></div>${rows.map(r => r.group ? `<div class="group"><span class="sw c-${courseById(r.c).c}"></span>${r.group}</div>` : `<div class="lane">${r.bar.t}</div>`).join('')}</div>
        <div class="gantt-chart" id="g-chart">
          <div class="gantt-days" style="display:grid">${Array.from({ length: 16 }, (_, i) => { const d = i + 1, dow = (i + 1) % 7; return `<span class="${dow === 5 || dow === 6 ? 'we' : ''}">${d === 3 ? '<b style="color:var(--acc)">12/3</b>' : '12/' + d}</span>`; }).join('')}</div>
          <div style="position:relative;height:${yy}px" id="g-rows">
            <svg class="deps" id="g-deps"></svg>
            ${rows.filter(r => r.bar).map(r => `<div class="bar ${r.bar.ghost && !C.qOk ? 'ghost' : ''}" data-bar="${r.bar.id}" style="left:${(r.bar.s - D0) * CW + 3}px;width:${r.bar.n * CW - 6}px;top:${r.y + 7}px" tabindex="0" role="slider" aria-label="${r.bar.t}"><span class="pg" style="width:${r.bar.p * 100}%"></span>${r.bar.t}<span class="pct">${Math.round(r.bar.p * 100)}%</span></div>`).join('')}
            ${LANES.map(l => `<span class="ms ${l.ms.cand ? 'cand' : ''}" style="left:${(l.ms.d - D0) * CW}px;top:${l.ms.y + 5}px" title="${l.ms.t} — 잠김"></span><span class="msl" style="left:${(l.ms.d - D0) * CW}px;top:${l.ms.y + 4}px">◆ ${l.ms.t} <span class="num">${l.ms.label}</span></span>`).join('')}
          </div>
          <div class="today" style="left:${(3 - D0) * CW + CW * .4}px"><b>12/3 09:41</b></div>
        </div></div>
      <div class="gantt-foot">${C.qOk ? `<span class="agent-chip ok">${I.ok}확정 · 내 블록</span><span>확인 문제 30분 — 퀴즈 3 마감 전</span>` : `<span class="agent-chip"><span class="orb"></span>에이전트 제안 1</span><span>퀴즈 3 마감 전날 확인 문제 30분 — 점선 막대 · LMS 마감 기준</span><button class="btn btn-acc btn-xs" type="button" id="q-ok">수락</button>`}<span style="margin-left:auto">끌어서 옮기기 · ←→ 키로 반나절씩</span></div></div>`;
  }
  function drawDeps(active) {
    const svg = $('#g-deps'); if (!svg) return; const rows = $('#g-rows');
    const r0 = rows.getBoundingClientRect();
    const box = (id) => { const e = $(`[data-bar="${id}"]`, rows); const r = e.getBoundingClientRect(); return { l: r.left - r0.left, r: r.right - r0.left, y: r.top - r0.top + r.height / 2 }; };
    let d = ''; $$('.late', rows).forEach(x => x.remove());
    LANES.forEach(l => {
      l.bars.forEach(b => { if (!b.dep) return; const a = box(b.dep), z = box(b.id); const hl = active && (active === b.id || active === b.dep); d += `<path class="${hl ? 'hlx' : ''}" d="M${a.r} ${a.y} H ${a.r + 10} V ${z.y} H ${z.l}"/>`; });
      const last = box(l.ms.after), mx = (l.ms.d - D0) * CW, my = l.ms.y + 13;
      const late = last.r > mx + 2;
      const hl = active && active === l.ms.after;
      d += `<path class="${late ? 'broken' : ''} ${hl ? 'hlx' : ''}" d="M${last.r} ${last.y} C ${last.r + 16} ${last.y}, ${mx - 16} ${my}, ${mx - 8} ${my}"/>`;
      if (late) { const t = h('span', { class: 'late', style: `left:${last.r}px;top:${last.y}px` }, '마감 뒤로 밀림'); rows.append(t); }
    });
    svg.innerHTML = d;
  }
  function bindPlan() {
    drawDeps();
    $$('#g-rows .bar:not(.ghost)').forEach(bar => {
      const id = bar.dataset.bar; const lane = LANES.find(l => l.bars.some(b => b.id === id)); const b = lane.bars.find(x => x.id === id);
      const rel = () => { const pre = lane.bars.filter(x => x.id === b.dep).map(x => x.id), post = lane.bars.filter(x => x.dep === id).map(x => x.id); return { pre, post }; };
      const hl = (on) => { const g = $('#gantt'); g.classList.toggle('hl', on); $$('#g-rows .bar').forEach(x => x.classList.remove('hlx', 'pre', 'post')); if (on) { bar.classList.add('hlx'); const r = rel(); r.pre.forEach(p => $(`[data-bar="${p}"]`).classList.add('hlx', 'pre')); r.post.forEach(p => $(`[data-bar="${p}"]`).classList.add('hlx', 'post')); } drawDeps(on ? id : null); };
      bar.addEventListener('pointerenter', () => !C._drag && hl(true));
      bar.addEventListener('pointerleave', () => !C._drag && hl(false));
      bar.addEventListener('focus', () => hl(true)); bar.addEventListener('blur', () => hl(false));
      bar.addEventListener('pointerdown', (e) => {
        e.preventDefault(); bar.setPointerCapture(e.pointerId); C._drag = true; hl(true); bar.classList.add('dragging');
        const sx = e.clientX, sl = parseFloat(bar.style.left);
        const mv = (ev) => { const left = Math.max(3, Math.round((sl + ev.clientX - sx - 3) / (CW / 2)) * (CW / 2) + 3); if (left !== parseFloat(bar.style.left)) { bar.style.left = left + 'px'; drawDeps(id); } }; // lib demo.js:118 snap idea, half-day grid
        const up = () => { bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up); C._drag = false; bar.classList.remove('dragging'); b.s = (parseFloat(bar.style.left) - 3) / CW + D0; hl(false); drawDeps(); if ($('.late')) toast('마감 뒤로 밀렸어요 · LMS 마감은 그대로예요', { mono: lane.ms.label }); };
        bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up);
      });
      bar.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); bar.style.left = Math.max(3, parseFloat(bar.style.left) + (e.key === 'ArrowLeft' ? -CW / 2 : CW / 2)) + 'px'; drawDeps(id); } });
    });
    const qk = $('#q-ok'); if (qk) qk.onclick = () => { C.qOk = true; const g = $('[data-bar="q2"]'); g.classList.remove('ghost'); anim(g, [{ transform: 'scale(.94)' }, { transform: 'none' }], { duration: 490, easing: E.snap }); qk.parentElement.innerHTML = `<span class="agent-chip ok">${I.ok}확정 · 내 블록</span><span>확인 문제 30분 — 퀴즈 3 마감 전</span>`; toast('플랜에 넣었어요 · 내 블록', { undo: () => { C.qOk = false; render(); } }); };
  }

  // ---- interactions ----
  function moveSeg(instant) { const seg = $('#cal-seg'); if (!seg) return; const on = $('[aria-selected="true"]', seg), ind = $('.ind', seg); if (instant) ind.style.transition = 'none'; ind.style.width = on.offsetWidth + 'px'; ind.style.transform = `translateX(${on.offsetLeft - 3}px)`; if (instant) { void ind.offsetWidth; ind.style.transition = ''; } }
  function bind(days) {
    $$('[data-mode]').forEach(b => b.onclick = () => {
      if (b.dataset.mode === 'month') { toast('월 보기는 데모에서 주·플랜만 열려요'); return; }
      mode = b.dataset.mode; $$('[data-mode]').forEach(x => x.setAttribute('aria-selected', x === b)); moveSeg();
      const body = $('#cal-body'); const go = () => { body.innerHTML = mode === 'plan' ? planHTML() : weekHTML(days); bindBody(days); };
      const a = anim(body, [{ opacity: 1 }, { opacity: 0, transform: 'translateY(-4px)' }], { duration: 120, easing: E.in, fill: 'forwards' });
      (a ? a.finished : Promise.resolve()).then(() => { go(); a && a.cancel(); anim(body, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: E.out }); });
    });
    $$('[data-f]').forEach(b => b.onclick = () => { const id = b.dataset.f; filters.has(id) ? filters.delete(id) : filters.add(id); b.setAttribute('aria-pressed', filters.has(id)); if (mode === 'week') { const evs = $$('.event'); $('#cal-body').innerHTML = weekHTML(days); bindBody(days); } });
    $$('[data-pick]').forEach(b => b.onclick = () => confirmCand(b.dataset.pick));
    $('[data-wk]').onclick = () => { $('.now-line')?.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' }); };
    const cand = $('#cand'); if (cand) bindCand(cand);
    bindBody(days);
  }
  function bindBody(days) {
    if (mode === 'plan') return bindPlan();
    $$('.event').forEach(ev => ev.addEventListener('click', (e) => { if (e.target.closest('[data-g]')) return; pop(ev); }));
    $$('[data-g]').forEach(b => b.onclick = (e) => { e.stopPropagation(); ghostState = b.dataset.g === 'y' ? 'ok' : 'gone'; if (ghostState === 'gone') { const i = EV.findIndex(x => x.kind === 'ghost'); EV.splice(i, 1); } $('#cal-body').innerHTML = weekHTML(days); bindBody(days); toast(ghostState === 'ok' ? '내 블록으로 넣었어요' : '제안을 거절했어요', { undo: () => { ghostState = 'prop'; render(); } }); });
  }
  function pop(ev) {
    $$('.ev-pop').forEach(p => p.remove());
    const c = ev.dataset.c, item = DATA.inbox.find(x => x.course === c && (ev.classList.contains('cancel') ? x.kind === '휴강' : true));
    const host = $('.cal-main'), hr = host.getBoundingClientRect(), r = ev.getBoundingClientRect();
    const cancel = ev.classList.contains('cancel'), need = ev.classList.contains('need');
    const p = h('div', { class: 'ev-pop pane', role: 'dialog' });
    p.innerHTML = `<h5>${$('b', ev).textContent}</h5><span class="t-mono ks muted">${$('small', ev).textContent}</span>
      ${cancel ? `<p>${DATA.inbox[0].body}</p>${App.srcLine(DATA.inbox[0].src)}` : need ? `<p>로그인 전이라 오늘 공지를 확인하지 못했어요. 수업은 시간표대로 표시해요.</p>` : `<p>학교 시간표에서 가져온 수업이에요. 옮길 수 없어요.</p><div class="src"><b>원문</b>유세인트 시간표<span class="sep">·</span>11/30 동기화</div>`}
      <div class="acts">${need ? `<button class="btn btn-sm" type="button" data-tk>로그인 이어받기</button>` : `<button class="btn btn-ghost btn-sm" type="button" data-trace>근거 따라가기</button>`}<button class="btn btn-ghost btn-sm" type="button" data-toboard>보드에 올리기</button></div>`;
    p.style.left = Math.min(r.right - hr.left + 8, hr.width - 340) + 'px'; p.style.top = (r.top - hr.top) + 'px';
    host.style.position = 'relative'; host.append(p);
    anim(p, [{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: E.sheet });
    $('[data-tk]', p) && ($('[data-tk]', p).onclick = () => App.takeover.open());
    $('[data-trace]', p) && ($('[data-trace]', p).onclick = () => { App.go('today'); });
    $('[data-toboard]', p).onclick = () => { if (item) App.board?.receiveFromToday(item); p.remove(); toast('보드 ‘기말 지도’에 올렸어요 · 원문 유지'); };
    setTimeout(() => document.addEventListener('pointerdown', function off(e) { if (!p.contains(e.target)) { p.remove(); document.removeEventListener('pointerdown', off); } }), 0);
  }
  function bindCand(cand) {
    cand.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return; e.preventDefault();
      const r = cand.getBoundingClientRect(); const g = cand.cloneNode(true); g.removeAttribute('id');
      Object.assign(g.style, { position: 'fixed', left: 0, top: 0, width: r.width + 'px', zIndex: 90, pointerEvents: 'none', margin: 0, boxShadow: 'var(--shadow-lift)', background: 'var(--pane)' });
      document.body.append(g); cand.style.visibility = 'hidden';
      const off = { x: e.clientX - r.left, y: e.clientY - r.top }; let vx = 0, tilt = 0, last = e.clientX, over = null;
      const place = (x, yy) => { g.style.transform = `translate(${x - off.x}px, ${yy - off.y}px) rotate(${tilt}deg) scale(1.03)`; };
      place(e.clientX, e.clientY);
      const mv = (ev) => { vx += ((ev.clientX - last) - vx) * .3; last = ev.clientX; tilt += (Math.max(-6, Math.min(6, vx * .5)) - tilt) * .2; place(ev.clientX, ev.clientY);
        over = $$('.week .col[data-day]').find(c => { const b = c.getBoundingClientRect(); return ev.clientX > b.left && ev.clientX < b.right && ev.clientY > b.top - 60 && ev.clientY < b.bottom; }) || null;
        $$('.week .col').forEach(c => c.classList.toggle('drop', c === over && c.dataset.day === '4')); };
      const up = () => {
        removeEventListener('pointermove', mv); removeEventListener('pointerup', up); $$('.week .col').forEach(c => c.classList.remove('drop'));
        if (over && over.dataset.day === '4') { const tb = over.getBoundingClientRect(); g.animate([{ transform: g.style.transform }, { transform: `translate(${tb.left + 5}px, ${tb.top}px) scale(.6)`, opacity: .2 }], { duration: 490, easing: E.snap, fill: 'forwards' }).finished.then(() => { g.remove(); confirmCand('12/4(금)'); }); }
        else { if (over) toast('이 후보는 금요일만 맞아요 · 12/4 또는 12/11'); g.animate([{ transform: g.style.transform }, { transform: `translate(${r.left}px, ${r.top}px)` }], { duration: 280, easing: E.io, fill: 'forwards' }).finished.then(() => { g.remove(); cand.style.visibility = ''; }); }
      };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
  }
  function confirmCand(d) {
    candDone = d; App.today?.candConfirmed();
    render();
    const ev = $('#cand-pin'); if (ev) anim(ev, [{ transform: 'scale(.9)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 490, easing: E.snap });
    App.panel.log(`캘린더 · 쪽지시험 날짜를 학생이 확정 (${d}) — 영상 7주차 ▶ 18:42 근거`);
    toast(`쪽지시험 ${d}로 확정했어요 · 학생 확정`, { undo: () => { candDone = null; App.today && (App.today.st.candDone = false, App.today.renderNeeds()); render(); } });
  }
  App.inits.calendar = () => { if (params.get('mode') === 'plan') mode = 'plan'; render(); addEventListener('resize', () => { if (App.view === 'calendar') render(); }); };
})();
