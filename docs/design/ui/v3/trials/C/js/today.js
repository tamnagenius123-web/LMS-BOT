// 오늘 — identity, needs-you, per-course strip (→ agents room), inbox + rail.
(() => {
  const { $, $$, h, E, anim, wait, reduced, store, receive, reel, flip, toast, I, glyph, statusTag, srcLine, courseById, params } = App;
  const T = App.today = {};
  const st = T.st = {
    courses: JSON.parse(JSON.stringify(DATA.courses)),
    inbox: DATA.inbox.map(x => ({ ...x })),
    loginDone: false, draftDone: false, candDone: false, finRetry: false,
    cur: 0, sel: new Set(), filter: null, waitSec: 2 * 3600 + 11 * 60 + 7,
  };
  const ORDER = { need: 0, fail: 1, run: 2, check: 2, wait: 3, budget: 3, ok: 4 };
  const collected = () => st.courses.filter(c => c.state === 'ok' || c.state === 'run').length;
  const queue = () => DATA.queue.filter(q => !(q.kind === 'login' && st.loginDone) && !(q.kind === 'draft' && st.draftDone) && !(q.kind === 'cand' && st.candDone));
  const fmtWait = (s) => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`;

  // ---------- render ----------
  function render() {
    const root = $('#v-today');
    const n = st.inbox.length;
    root.innerHTML = `
    <div class="view-inner tday" id="today">
      <section class="idband" aria-label="오늘 요약">
        <div class="id-l">
          <div class="kick t-mono ks"><span class="dot"></span><span>07:30 수집 · run 7f3a</span><span>·</span><span id="verdict-k">부분 성공</span></div>
          <h1 class="t-hero" id="hero">오늘 새로 온 ${n}건 · 휴강 1</h1>
          <p class="daysum" id="daysum"><span class="derived"><span class="orb orb-mini"></span>파생 · 근거 5</span> 데이터 분석 입문 10:30 휴강, 경제학 기초 퀴즈 3은 내일 18:00 마감. <b id="missing">텍스트 분석·금융시장론은 이 요약에 없어요 — 모름.</b></p>
        </div>
        <div class="lcd lcd-row" id="lcd" role="group" aria-label="숫자 요약">
          <div class="cell"><span class="k"></span><span class="lcd-num" id="lcd-new">${String(n).padStart(2, '0')}</span><span class="cap">새로 온 것</span></div>
          <div class="cell"><span class="k"></span><span class="lcd-num" id="lcd-col">${collected()}/6</span><span class="cap" id="lcd-col-cap">수집 · 부분 성공</span></div>
          <div class="cell hot"><span class="k"></span><span class="lcd-num">D-1</span><span class="cap">퀴즈 3 · 12/4 18:00</span></div>
        </div>
      </section>
      <div class="needs-wrap" id="needs-wrap"></div>
      <section class="strip-wrap" id="strip-wrap" aria-label="과목별 수집 상태">
        <div class="strip" id="strip" role="list"></div>
        <div class="strip-sum"><span class="v" id="sum-v">부분 성공 · 6과목 고정</span><span class="lcd-num" id="sum-col">${collected()}/6</span><button class="expand" id="expand" type="button" aria-expanded="false">펼치기 <kbd>F</kbd></button></div>
      </section>
      <section class="room" id="room" hidden aria-label="에이전트 룸"></section>
      <div class="today-body">
        <section aria-label="새로 온 것">
          <div class="inbox-h"><h2 class="t-section">새로 온 것</h2><span class="num" id="inbox-n">${n}</span><span id="filter-slot"></span>
            <span class="hint"><kbd>J</kbd><kbd>K</kbd> 이동 <kbd>X</kbd> 선택 <kbd>B</kbd> 보드 <kbd>N</kbd> 노트 <kbd>E</kbd> 원문 <kbd>⌫</kbd> 봤어요</span></div>
          <div class="rows" id="rows" role="list"></div>
        </section>
        <aside class="trail" aria-label="오늘 일정과 마감">${railHTML()}</aside>
      </div>
      <svg class="wires" id="wires" aria-hidden="true"></svg>
    </div>`;
    renderNeeds(); renderStrip(); renderRows(); bindRail();
    $('#expand').onclick = () => toggleRoom();
  }

  function railHTML() {
    const hours = [9, 10, 11, 12, 13, 14, 15, 16, 17];
    const y = (t) => { const [hh, mm] = t.split(':').map(Number); return ((hh - 9) * 60 + mm) * (252 / 480); };
    return `
      <div class="pane"><h3 class="t-ui">오늘 수업 <span class="t-mono">12/3(목)</span></h3>
        <div class="tl">${hours.map(hh => `<span class="hr ${hh === 10 ? "hide" : ""}" style="top:${(hh - 9) * 31.5}px">${String(hh).padStart(2, '0')}</span><span class="hl" style="top:${(hh - 9) * 31.5}px"></span>`).join('')}
          ${DATA.classes.map(c => { const co = courseById(c.course); return `<a href="?view=calendar" data-view-link="calendar" class="cls c-${co.c} ${c.state}" style="top:${y(c.s)}px;height:${y(c.e) - y(c.s)}px" title="${c.name}">
            <b>${c.name}</b><span class="t-mono">${c.s}–${c.e}</span>${c.state === 'cancel' ? `<span class="tag ink">${I.hatch}휴강</span>` : c.state === 'need' ? `<span class="tag line">${I.lock}확인 못 함</span>` : `<span class="tag line">${c.note}</span>`}</a>`; }).join('')}
          <div class="now" style="top:${y('09:41')}px"><b>09:41</b></div>
        </div></div>
      <div class="pane"><h3 class="t-ui">마감 <span class="t-mono">12/03 09:41 기준</span></h3>
        <div class="dl">${DATA.deadlines.map((d, i) => `<a href="?view=calendar" data-view-link="calendar"><span class="dd ${i === 0 ? 'hot' : ''}">${d.d}</span><span><b>${d.title} <span class="t-cap muted" style="font-weight:550">· ${courseById(d.course).name}</span></b><span><span class="t-mono">${d.when}</span> · ${d.note}</span></span></a>`).join('')}</div></div>
      <div class="pane"><h3 class="t-ui">내 할 일 <span class="t-mono" id="todo-n">0/3</span></h3>
        <div class="todos" id="todos">${DATA.todos.map(t => `<div class="todo-row" role="checkbox" aria-checked="false" tabindex="0" data-id="${t.id}"><span class="cbox"><svg viewBox="0 0 12 12"><path d="M2.5 6.2 5 8.5 9.5 3.5"/></svg></span><span class="txt">${t.text}</span></div>`).join('')}</div>
        <div class="donelist" id="donelist">끝낸 것 <span class="num" id="done-n">0</span></div></div>
      <div class="pane"><h3 class="t-ui">이어서</h3>
        <a class="cont c-mint" href="?view=notes" data-view-link="notes"><span class="ic">8</span><span style="flex:1"><b>8주차 · 탄력성</b><span class="t-cap muted">복습 노트 · 초안 · 읽음 확인 2/5</span><span class="progress"><span></span></span></span></a></div>`;
  }

  // ---------- needs-you (≤144px; rule + chip only) ----------
  function renderNeeds(animateIn) {
    const wrap = $('#needs-wrap'); const q = queue();
    wrap.innerHTML = '';
    updateCounts();
    if (!q.length) return;
    const top = q[0], rest = q.length - 1;
    let body = '';
    if (top.kind === 'login') {
      body = `<div class="n-top"><span class="needs-chip">${I.lock}지금 필요해요</span><span class="t-label soft">로그인 이어받기</span><span class="t-mono">1 / ${q.length}</span></div>
        <h2>텍스트 분석 — 학교 로그인을 이어받아 주세요</h2>
        <p class="why">로그인을 이어받아야 15:00 수업 공지를 확인할 수 있어요.<span class="long"> 다른 5과목은 그대로 진행해요.</span></p>
        <div class="trace t-mono ks"><span>07:30:41 세션 만료</span><i>→</i><span>07:30:42 자동 로그인 1회 · 응답 없음</span><i>→</i><span>07:30:58 멈춤 · 반복 시도 안 함</span></div>`;
    } else if (top.kind === 'draft') {
      body = `<div class="n-top"><span class="needs-chip">${I.spark}확인 필요</span><span class="t-label soft">초안 확인</span><span class="t-mono">1 / ${q.length}</span></div>
        <h2>경제학 기초 — 8주차 복습 노트 초안이 확인을 기다려요</h2>
        <p class="why">확인하고 저장하면 ‘확정’이 돼요. 저장 전에는 근거 3개와 함께 초안으로 남아요.</p>
        <div class="trace t-mono ks"><span>초안 #a41c</span><i>·</i><span>전사 52:10</span><i>·</i><span>핵심 구간 6</span><i>·</i><span>09:12 생성</span></div>`;
    } else {
      body = `<div class="n-top"><span class="needs-chip">${I.wait}골라 주세요</span><span class="t-label soft">날짜 후보</span><span class="t-mono">1 / ${q.length}</span></div>
        <h2>현대시 읽기 — 쪽지시험 날짜를 골라 주세요</h2>
        <p class="why">영상 7주차 ▶ 18:42 “다음 주 금요일”. 녹화일 기준 12/4, 오늘 기준 12/11이에요.</p>
        <div class="trace t-mono ks"><span>원문 · 7주차 강의 영상 · ▶ 18:42 · 전사</span></div>`;
    }
    const act = top.kind === 'login'
      ? `<div class="wait-lcd" title="07:30:58부터 기다리는 중"><span class="lcd-num" id="wait-num">${fmtWait(st.waitSec)}</span><span class="cap">대기</span></div>
         <div class="acts"><button class="btn" id="n-go" type="button">로그인 이어받기</button><button class="btn btn-ghost" id="n-later" type="button">나중에</button></div>`
      : top.kind === 'draft'
        ? `<div class="acts"><button class="btn" id="n-go" type="button">열어서 확인</button><button class="btn btn-ghost" id="n-later" type="button">나중에</button></div>`
        : `<div class="acts"><button class="btn" id="n-go" type="button">캘린더에서 고르기</button><button class="btn btn-ghost" id="n-later" type="button">나중에</button></div>`;
    const sec = h('section', { class: 'needs', id: 'needs', 'aria-label': '지금 필요해요', role: 'region', html: `<div>${body}</div><div class="n-r">${act}${rest ? `<button class="more-q" id="more-q" type="button" aria-expanded="false">+<span class="num">${rest}</span> 확인할 것 ${I.down}</button>` : ''}</div>` });
    wrap.append(sec);
    $('#n-go').onclick = () => top.kind === 'login' ? App.takeover.open() : top.kind === 'draft' ? App.go('notes') : App.go('calendar');
    $('#n-later').onclick = () => collapseNeeds();
    const mq = $('#more-q'); if (mq) mq.onclick = (e) => { e.stopPropagation(); toggleQ(mq, q.slice(1)); };
    if (animateIn) needsIn(sec, 0);
  }
  function needsIn(sec, d) {
    anim(sec, [{ opacity: 0, transform: 'translateY(-10px) scale(.985)' }, { opacity: 1, transform: 'none' }], { duration: 350, delay: d, easing: E.sheet, fill: 'backwards' });
    const rule = sec; // rule draws top → bottom (::before can't animate via WAAPI → use a span)
    const r = h('span', { style: 'position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--need);transform-origin:top;z-index:1' }); sec.append(r);
    anim(r, [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], { duration: 240, delay: d + 200, easing: E.out, fill: 'backwards' });
    const chip = $('.needs-chip', sec);
    anim(chip, [{ transform: 'scale(.82)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 240, delay: d + 260, easing: 'steps(6, end)', fill: 'backwards' });
    // pulse once (900ms), 0% overshoot — then still
    anim(chip, [{ boxShadow: '0 0 0 0 rgba(255,90,31,.45)' }, { boxShadow: '0 0 0 8px rgba(255,90,31,0)' }], { duration: 900, delay: d + 820, easing: E.out });
  }
  function toggleQ(btn, items) {
    let l = $('#qlist');
    if (l) { l.remove(); btn.setAttribute('aria-expanded', 'false'); return; }
    l = h('div', { class: 'qlist pane', id: 'qlist', role: 'menu' }, ...items.map(q => h('button', { type: 'button', role: 'menuitem', onclick: () => { l.remove(); q.kind === 'draft' ? App.go('notes') : App.go('calendar'); } }, h('span', { class: 'r' }, String(q.rank)), h('span', { class: 'tag line' }, q.label), h('span', { style: 'flex:1' }, q.title))));
    $('#needs').after(l); btn.setAttribute('aria-expanded', 'true');
    anim(l, [{ opacity: 0, transform: 'translateY(-4px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: E.sheet });
    setTimeout(() => document.addEventListener('click', function off(e) { if (!l.contains(e.target)) { l.remove(); btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', off); } }), 0);
  }
  // 접기: the same object morphs into a pill (view transition 'handoff')
  function collapseNeeds() {
    const sec = $('#needs'); if (!sec) return;
    const q = queue()[0];
    const pill = h('button', { class: 'needs-pill', type: 'button', id: 'needs-pill-inline' }, h('span', { class: 'needs-chip', html: I.lock + (q.kind === 'login' ? '지금 필요해요' : q.label) }), h('span', {}, q.kind === 'login' ? '텍스트 분석 로그인 · ' : q.title.split('—')[0]), q.kind === 'login' ? h('span', { class: 'num', id: 'wait-num' }, fmtWait(st.waitSec)) : null, h('span', { class: 'kbd' }, '펼치기'));
    pill.onclick = () => { const go = () => { pill.remove(); renderNeeds(); }; document.startViewTransition && !reduced() ? document.startViewTransition(go) : go(); };
    const go = () => { sec.replaceWith(pill); };
    document.startViewTransition && !reduced() ? document.startViewTransition(go) : go();
  }

  // ---------- strip ----------
  function renderStrip() {
    const s = $('#strip'); if (!s) return;
    const list = [...st.courses].sort((a, b) => ORDER[a.state] - ORDER[b.state]);
    s.innerHTML = list.map(c => `<button class="cchip c-${c.c} ${c.state === 'need' ? 'need' : ''}" role="listitem" type="button" data-course="${c.id}" aria-pressed="${st.filter === c.id}">
      <span class="cc-top"><span class="sw"></span><b>${c.name}</b></span>
      <span class="cc-bot">${c.state === 'run' ? `<span class="tag run"><span class="busy"></span>${c.id === 'poem' ? '전사 ' + (st.poemChunk || 4) + '/6' : DATA.stateWord.run}</span>` : statusTag(c.state)}<span class="cc-n ${c.newN ? 'has' : ''}">${c.newN == null ? '모름' : c.newN ? '+' + c.newN : '0건'}</span></span><span class="pipe" aria-hidden="true" title="로그인 · 목록 · 본문 · 요약/전사">${c.pipe.map(p => `<i class="${p}"></i>`).join('')}</span></button>`).join('');
    $$('.cchip', s).forEach(b => {
      b.addEventListener('pointerenter', () => wireTo(b));
      b.addEventListener('focus', () => wireTo(b));
      b.addEventListener('pointerleave', clearWires);
      b.addEventListener('blur', clearWires);
      b.addEventListener('click', () => setFilter(st.filter === b.dataset.course ? null : b.dataset.course));
    });
    $('#sum-col') && ($('#sum-col').textContent = collected() + '/6');
  }
  // hover a course chip → an SVG connector to that course's rows; others dim (zero-delay switching)
  function wireTo(chip) {
    const svg = $('#wires'), root = $('#today'); if (!svg || !root) return;
    clearWires(true);
    const id = chip.dataset.course, rb = root.getBoundingClientRect(), cb = chip.getBoundingClientRect();
    const rows = $$(`#rows .row[data-course="${id}"]`);
    $('#strip').classList.add('dim'); chip.classList.add('hot');
    $('#rows').classList.add('dim'); rows.forEach(r => r.classList.add('hot'));
    const x0 = cb.left + cb.width / 2 - rb.left, y0 = cb.bottom - rb.top;
    const vb = $('#v-today').getBoundingClientRect();
    let paths = '';
    const visible = rows.filter(r => { const b = r.getBoundingClientRect(); return b.top < vb.bottom - 40; });
    visible.forEach(r => {
      const b = r.getBoundingClientRect(), x1 = Math.max(b.left + 60, Math.min(b.right - 60, cb.left + cb.width / 2)) - rb.left, y1 = b.top - rb.top;
      const k = Math.max(40, (y1 - y0) * .45);
      paths += `<path d="M${x0} ${y0} C ${x0} ${y0 + k}, ${x1} ${y1 - k}, ${x1} ${y1}"/><circle cx="${x1}" cy="${y1}" r="3.5"/>`;
    });
    const hidden = rows.length - visible.length;
    if (hidden > 0 || !rows.length) {
      const yEnd = Math.min(vb.bottom - rb.top - 56, y0 + 260);
      paths += `<path d="M${x0} ${y0} L ${x0} ${yEnd}"/>`;
      const pill = h('button', { class: 'wire-pill', type: 'button', style: `left:${x0}px;top:${yEnd}px` }, rows.length ? `↓ ${hidden}건` : chip.querySelector('.tag').textContent.trim() === '인증 대기' ? '로그인 후 확인' : '새 항목 모름');
      pill.onclick = () => rows[visible.length]?.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'center' });
      root.append(pill);
    }
    svg.innerHTML = paths;
    $$('path', svg).forEach(p => { const L = p.getTotalLength(); p.style.strokeDasharray = L; anim(p, [{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { duration: 320, easing: E.out, fill: 'both' }); });
    $$('circle', svg).forEach(c => anim(c, [{ opacity: 0 }, { opacity: 1 }], { duration: 120, delay: 260, fill: 'both' }));
  }
  function clearWires(keep) {
    const svg = $('#wires'); if (svg) svg.innerHTML = '';
    $$('.wire-pill').forEach(p => p.remove());
    $('#strip')?.classList.remove('dim'); $$('.cchip.hot').forEach(c => c.classList.remove('hot'));
    $('#rows')?.classList.remove('dim'); $$('#rows .row.hot').forEach(r => r.classList.remove('hot'));
  }
  function setFilter(id) {
    st.filter = id; renderStrip();
    const slot = $('#filter-slot'); slot.innerHTML = '';
    if (id) slot.append(h('button', { class: 'filter-chip', type: 'button', onclick: () => setFilter(null) }, courseById(id).name, ' ×'));
    const rows = $$('#rows .row');
    flip(rows, () => rows.forEach(r => r.hidden = !!id && r.dataset.course !== id && !r.classList.contains('unknown')), { dur: 280 });
  }

  // ---------- inbox ----------
  function rowHTML(x) {
    const c = courseById(x.course);
    const kindTag = x.kind === '휴강' ? `<span class="tag ink">${I.hatch}휴강</span>` : x.kind === '영상에서만' ? `<span class="tag dashed">${I.play}영상에서만</span>` : x.kind === '복습' ? `<span class="tag line">${I.spark}복습 · 초안</span>` : `<span class="tag line">${x.kind}</span>`;
    const verbs = { B: ['보드에', 'B'], N: ['노트에', 'N'], C: [x.kind === '영상에서만' ? '날짜 고르기' : '캘린더', 'C'], E: ['원문', 'E'] };
    return `<article class="row c-${c.c}" role="listitem" tabindex="-1" data-id="${x.id}" data-course="${x.course}">
      <div class="row-main">
        <div class="row-meta"><span class="t-label">${c.name}</span>${kindTag}${x.due ? `<span class="due ${x.due === 'D-1' ? 'hot' : ''}">${x.due}</span>` : ''}${x.video ? `<span class="due">${x.video}</span>` : ''}<span class="t-mono">07:31 수집</span></div>
        <h3 class="t-title">${x.title}</h3>
        <p class="row-sum"><span class="derived"><span class="orb orb-mini"></span>파생 · 근거 ${x.n}</span>${x.sum}</p>
        <div class="evidence" hidden>${x.body}</div>
        <div class="row-foot">${srcLine(x.src)}
        <div class="row-acts">${x.verbs.map((v, i) => `<button class="verb ${i === 0 ? 'primary' : ''}" type="button" data-act="${v}">${verbs[v][0]}<kbd>${verbs[v][1]}</kbd></button>`).join('')}<button class="verb" type="button" data-act="X">봤어요<kbd>⌫</kbd></button></div></div>
      </div>
    </article>`;
  }
  function unknownHTML() {
    const out = [];
    const fin = courseById('fin'), text = courseById('text');
    if (!st.finRetry) out.push(`<div class="row unknown c-peach" data-course="fin"><div><div class="row-meta"><span class="t-label">금융시장론</span>${statusTag('fail')}</div><h3>공지 본문을 가져오지 못했어요 — 새 항목은 0이 아니라 <u>모름</u>이에요</h3></div><button class="btn btn-ghost btn-sm" type="button" id="fin-retry">이 과목만 다시</button></div>`);
    if (!st.loginDone) out.push(`<div class="row unknown c-lilac" data-course="text"><div><div class="row-meta"><span class="t-label">텍스트 분석</span>${statusTag('need')}</div><h3>로그인 전이라 오늘 소식은 모름이에요</h3></div><button class="btn btn-ghost btn-sm" type="button" data-open-takeover>이어받기</button></div>`);
    return out.join('');
  }
  function renderRows() {
    const rows = $('#rows'); if (!rows) return;
    if (!st.inbox.length) {
      rows.innerHTML = `<div class="done-state"><div class="t-hero" id="done-hero">오늘 끝</div><p>새로 온 것을 모두 정리했어요. 다음 수집은 내일 07:30이에요.</p></div>` + unknownHTML();
      receive($('#done-hero'));
    } else rows.innerHTML = st.inbox.map(rowHTML).join('') + unknownHTML();
    $$('.row[data-id]', rows).forEach((r, i) => {
      r.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); setCur(i); if (b) act(b.dataset.act, r); });
    });
    const fr = $('#fin-retry'); if (fr) fr.onclick = retryFin;
    $$('[data-open-takeover]', rows).forEach(b => b.onclick = () => App.takeover.open());
    setCur(Math.min(st.cur, st.inbox.length - 1), true);
    bindSwipe();
  }
  function setCur(i, silent) {
    st.cur = Math.max(0, i);
    $$('#rows .row[data-id]').forEach((r, k) => r.classList.toggle('cur', k === st.cur && !silent));
  }
  function updateCounts() {
    const q = queue().length;
    $('#need-count').textContent = q; $('#tab-need').textContent = q;
    $('#need-pill').classList.toggle('clear', !q);
    $('#nav-count').textContent = st.inbox.length;
    $('#nav-count').hidden = !st.inbox.length;
  }
  function inboxChanged() {
    const n = st.inbox.length;
    reel($('#lcd-new'), String(n).padStart(2, '0'));
    $('#inbox-n') && ($('#inbox-n').textContent = n);
    const hero = $('#hero'); hero.textContent = n ? `오늘 새로 온 ${n}건 · 휴강 1` : '오늘 끝 · 정리 완료';
    updateCounts();
  }

  // one verb per item; processed rows fly to the sidebar destination
  function act(v, row) {
    const id = row.dataset.id, item = st.inbox.find(x => x.id === id); if (!item) return;
    if (v === 'E') { const ev = $('.evidence', row); ev.hidden = !ev.hidden; if (!ev.hidden) anim(ev, [{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: E.out }); return; }
    if (v === 'C') { if (item.kind === '영상에서만') { App.go('calendar'); return; } }
    const dest = { B: 'board', N: 'notes', C: 'calendar', X: null }[v];
    const msg = { B: '보드 ‘기말 지도’에 올렸어요', N: '노트 ‘8주차 · 탄력성’에 붙였어요', C: '캘린더에 올렸어요', X: '봤어요로 넘겼어요' }[v];
    removeRow(row, dest).then(() => {
      if (v === 'B') App.board?.receiveFromToday(item);
      if (v === 'N') App.notes?.receiveFromToday(item);
      const idx = st.inbox.findIndex(x => x.id === id);
      const [gone] = st.inbox.splice(idx, 1);
      inboxChanged();
      if (!st.inbox.length) renderRows();
      toast(msg, { mono: dest ? '원문 rev 유지' : null, undo: () => { st.inbox.splice(idx, 0, gone); if (v === 'B') App.board?.undoFromToday(gone); if (v === 'N') App.notes?.undoFromToday(gone); renderRows(); inboxChanged(); } });
    });
  }
  function removeRow(row, dest) {
    const sibs = $$('#rows > *').filter(r => r !== row);
    const target = dest && (innerWidth > 760 ? $(`.nav a[data-view="${dest}"]`) : $(`.tabbar a[data-view="${dest}"]`));
    const rb = row.getBoundingClientRect();
    if (target && !reduced()) {
      const tb = target.getBoundingClientRect();
      const ghost = row.cloneNode(true); ghost.classList.add('flying'); ghost.classList.remove('cur');
      Object.assign(ghost.style, { left: rb.left + 'px', top: rb.top + 'px', width: rb.width + 'px', height: rb.height + 'px' });
      document.body.append(ghost);
      const dx = tb.left + tb.width / 2 - (rb.left + rb.width / 2), dy = tb.top + tb.height / 2 - (rb.top + rb.height / 2);
      ghost.animate([
        { transform: 'translate(0,0) scale(1) rotate(0)', opacity: 1 },
        { transform: `translate(${dx * .45}px, ${dy * .45 - 40}px) scale(.55) rotate(-3deg)`, opacity: .9, offset: .45 },
        { transform: `translate(${dx}px, ${dy}px) scale(.08) rotate(-6deg)`, opacity: 0 }],
        { duration: 520, easing: E.io, fill: 'forwards' }).finished.then(() => { ghost.remove(); target.classList.remove('landed'); void target.offsetWidth; target.classList.add('landed'); });
    }
    row.style.overflow = 'hidden';
    const out = anim(row, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: dest ? 'scale(.98)' : 'translateX(-24px)' }], { duration: 200, easing: E.in, fill: 'forwards' });
    return (out ? out.finished : Promise.resolve()).then(() => { flip(sibs, () => row.remove(), { dur: 280, stagger: 20 }); });
  }
  function bindSwipe() {
    if (innerWidth > 760) return;
    $$('#rows .row[data-id]').forEach(r => {
      let x0 = null, dx = 0;
      r.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; x0 = e.clientX; dx = 0; });
      r.addEventListener('pointermove', (e) => { if (x0 == null) return; dx = e.clientX - x0; if (Math.abs(dx) > 8) r.style.transform = `translateX(${dx}px) rotate(${dx * .02}deg)`; r.style.background = dx > 60 ? 'color-mix(in srgb, var(--acc) 30%, var(--pane))' : dx < -60 ? 'var(--field-2)' : ''; });
      const end = () => { if (x0 == null) return; const d = dx; x0 = null; if (d > 90) act('B', r); else if (d < -90) act('X', r); else { anim(r, [{ transform: r.style.transform || 'none' }, { transform: 'none' }], { duration: 300, easing: E.settle }); } r.style.transform = ''; r.style.background = ''; };
      r.addEventListener('pointerup', end); r.addEventListener('pointercancel', end);
    });
  }

  // ---------- rail: check-off (M8) ----------
  function bindRail() {
    $$('#todos .todo-row').forEach(r => {
      const go = () => checkOff(r);
      r.addEventListener('click', go);
      r.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); go(); } });
    });
  }
  let checks = [];
  function checkOff(r) {
    if (r.classList.contains('done')) return;
    r.classList.add('done'); r.setAttribute('aria-checked', 'true');
    const box = $('.cbox', r), path = $('path', box), txt = $('.txt', r);
    anim(box, [{ transform: 'scale(.82)' }, { transform: 'scale(1)' }], { duration: 510, easing: E.success });
    anim(path, [{ strokeDashoffset: 16 }, { strokeDashoffset: 0 }], { duration: 180, delay: 40, easing: E.out, fill: 'backwards' });
    txt.animate && !reduced() && txt.animate([{ '--x': 0 }], { duration: 1 });
    const now = performance.now(); checks = checks.filter(t => now - t < 10000); checks.push(now);
    if (checks.length < 3 && !reduced()) burst(box);
    const n = $$('#todos .todo-row.done').length;
    setTimeout(() => {
      const sibs = $$('#todos .todo-row').filter(x => x !== r);
      const out = anim(r, [{ opacity: 1 }, { opacity: 0, transform: 'translateX(8px)' }], { duration: 200, easing: E.in, fill: 'forwards' });
      (out ? out.finished : Promise.resolve()).then(() => {
        flip(sibs, () => { r.remove(); }, { dur: 280, stagger: 20 });
        reel($('#done-n'), String(n)); reel($('#todo-n'), `${n}/3`);
        toast('할 일 하나 끝냈어요', { undo: () => { App.today.rerenderRail(); } });
      });
    }, reduced() ? 0 : 560);
  }
  function burst(at) {
    const cols = ['#d4ff3f', '#0a0c12', '#cfe6ff', '#e0dcff', '#d2f4e4'];
    const host = at.closest('.pane'); const hb = host.getBoundingClientRect(), b = at.getBoundingClientRect();
    host.style.position = 'relative';
    for (let i = 0; i < 8; i++) {
      const p = h('span', { class: 'particle', style: `left:${b.left - hb.left + 6}px;top:${b.top - hb.top + 6}px;background:${cols[i % cols.length]}` });
      host.append(p);
      const a = (i / 8) * Math.PI * 2 + Math.random() * .4, d = 32 + Math.random() * 22;
      p.animate([{ transform: 'translate(0,0) rotate(0) scale(1)', opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) rotate(${180 + Math.random() * 180}deg) scale(.6)`, opacity: 0 }], { duration: 520, easing: E.out, fill: 'forwards' }).finished.then(() => p.remove());
    }
  }
  T.rerenderRail = () => { $('.trail').innerHTML = railHTML(); bindRail(); };

  // ---------- agents room: the strip morphs into the fleet (FLIP) ----------
  function roomHTML() {
    const cs = [...st.courses].sort((a, b) => ORDER[a.state] - ORDER[b.state]);
    const pill = (c) => c.state === 'ok' ? `<span class="status done">${I.ok}완료</span>` : c.state === 'need' ? `<span class="status wait">${I.lock}필요해요</span>` : c.state === 'fail' ? `<span class="status fail">${I.x}실패</span>` : `<span class="status">${I.run}진행 중</span>`;
    const subs = {
      poem: `<div class="sub-col"><div class="agent-card lit" data-sub="poem"><h4>전사 · 7주차 영상 ${'<span class="status">' + I.run + '진행 중</span>'}</h4><p class="model">worker poem/transcribe</p><p class="task">청크 <b id="room-chunk">${st.poemChunk || 4}/6</b> · 52:10 중 34:46까지</p><div class="foot"><span class="belt"></span><span class="grow"></span><span>US$0.41</span><span>12m</span></div></div></div>`,
      econ: `<div class="sub-col"><div class="sub"><b>복습 초안</b><span>8주차 · 초안 #a41c</span><span style="margin-left:auto" class="status ${st.draftDone ? 'done' : 'wait'}">${st.draftDone ? I.ok + '확정' : I.spark + '확인 필요'}</span></div></div>`,
      text: !st.loginDone ? `<div class="sub-col"><button class="btn btn-acc btn-xs" type="button" data-open-takeover>이어받기</button></div>` : '',
      fin: !st.finRetry ? `<div class="sub-col"><button class="btn btn-ghost btn-xs" type="button" data-fin-retry>이 과목만 다시</button></div>` : '',
    };
    return `
      <div class="room-h"><h2 class="t-section">에이전트 룸</h2><span class="t-mono">run 7f3a · 07:30:12–07:31:48 · 오늘 US$0.73</span>
        <div class="r"><button class="btn btn-ghost btn-sm" type="button" id="collapse">접기 <kbd>F</kbd></button></div></div>
      <div class="ftree" id="ftree">
        <svg class="links" id="flinks" aria-hidden="true"></svg>
        <div class="agent-card parent" id="fparent"><h4>07:30 수집 <span class="status ${collected() === 6 ? 'done' : ''}">${collected() === 6 ? I.ok + '완료' : I.run + '부분 성공'}</span></h4><p class="model">run 7f3a · 과목 6 · 병렬</p><p class="task">과목마다 일꾼 하나. 멈춘 곳은 사람을 기다리고, 실패한 곳은 ‘모름’으로 남겨요.</p>
          <div class="foot"><span>수집 <b class="num">${collected()}/6</b></span><span class="grow"></span><span>US$0.73</span><span>1m 36s</span></div></div>
        ${cs.map(c => `<div class="fw" data-course="${c.id}" style="display:contents"><div class="agent-card worker" data-course="${c.id}" style="grid-column:2"><h4><span class="sw c-${c.c}"></span>${c.name}${pill(c)}</h4><p class="task" style="margin-bottom:6px">${c.task}</p><div class="foot"><span>${c.at}</span><span class="grow"></span><span>US$${c.cost}</span><span>${c.t}</span></div></div><div style="grid-column:3;align-self:center" data-subfor="${c.id}">${subs[c.id] || ''}</div></div>`).join('')}
      </div>
      <div class="rgantt"><div class="gh"><b>수집 기록</b><span class="t-mono">로그인 → 목록 → 본문 → 요약 → 전사 · 막대는 기록이라 못 옮겨요, 시점만 되감기</span></div>${ganttHTML()}</div>`;
  }
  function layoutRoom() {
    const tree = $('#ftree'); if (!tree) return;
    // grid rows: parent spans; workers each row
    $$('.agent-card.worker', tree).forEach((w, i) => { w.style.gridRow = i + 1; w.nextElementSibling.style.gridRow = i + 1; });
    $('#fparent').style.gridRow = `1 / span ${st.courses.length}`;
    drawLinks();
  }
  function drawLinks() {
    const tree = $('#ftree'), svg = $('#flinks'); if (!tree || innerWidth <= 760) return;
    const tb = tree.getBoundingClientRect(), pb = $('#fparent').getBoundingClientRect();
    const x0 = pb.right - tb.left, y0 = pb.top + pb.height / 2 - tb.top;
    let d = '';
    $$('.agent-card.worker', tree).forEach(w => {
      const b = w.getBoundingClientRect(), x1 = b.left - tb.left, y1 = b.top + b.height / 2 - tb.top, mx = (x0 + x1) / 2;
      const c = st.courses.find(c => c.id === w.dataset.course);
      d += `<path class="${c.state === 'need' ? 'need' : ''}" d="M${x0} ${y0} C ${mx} ${y0}, ${mx} ${y1}, ${x1} ${y1}"/>`;
      const sub = $(`[data-subfor="${c.id}"] .agent-card, [data-subfor="${c.id}"] .sub`, tree);
      if (sub) { const sb = sub.getBoundingClientRect(); d += `<path class="${c.id === 'poem' ? 'live' : ''}" d="M${b.right - tb.left} ${y1} L ${sb.left - tb.left} ${sb.top + sb.height / 2 - tb.top}"/>`; }
    });
    svg.innerHTML = d;
    return svg;
  }
  // run gantt: broken axis 07:30:00–07:32:00 | 09:30–09:45
  const RUN = [
    { c: 'econ', segs: [['로그인', 12, 14], ['목록', 14, 22], ['본문', 22, 46], ['요약', 46, 80]] },
    { c: 'data', segs: [['로그인', 12, 14], ['목록', 14, 20], ['본문', 20, 38], ['요약', 38, 62]] },
    { c: 'text', segs: [['로그인', 12, 41, 'ok'], ['재로그인 1회', 41, 58, 'fail'], ['인증 대기', 58, 'now', 'need']] },
    { c: 'fin', segs: [['로그인', 12, 15], ['목록', 15, 24], ['본문', 24, 104, 'fail']] },
    { c: 'poem', segs: [['로그인', 12, 14], ['목록', 14, 21], ['본문', 21, 40], ['요약', 40, 95], ['전사', 'b0', 'now', 'run']] },
    { c: 'write', segs: [['로그인', 12, 14], ['목록', 14, 30], ['본문', 30, 48]] },
  ];
  const X = (t) => t === 'now' ? 96 : t === 'b0' ? 66 : t / 120 * 58; // seconds → % (break at 58–64%)
  function ganttHTML() {
    return `<div class="rg" id="rg"><div class="lanes">${RUN.map(r => { const c = courseById(r.c); return `<div><span class="sw c-${c.c}"></span>${c.name}</div>`; }).join('')}</div>
      <div class="chart" id="rg-chart">${RUN.map((r, i) => r.segs.map((s, k) => { const a = X(s[1]), b = X(s[2]); return `<span class="seg ${s[3] || ''}" data-lane="${i}" data-k="${k}" style="left:${a}%;width:${Math.max(b - a, 1.2)}%;top:${i * 28 + 5}px" title="${s[0]}">${s[0]}</span>`; }).join('')).join('')}
        <span style="position:absolute;left:59.5%;top:0;bottom:0;width:4%;background:repeating-linear-gradient(135deg,transparent 0 5px,#1d2235 5px 7px)"></span>
        <div class="scrub" id="scrub" style="left:96%" role="slider" tabindex="0" aria-label="수집 시점 되감기" aria-valuetext="09:41"><b id="scrub-t">09:41</b></div>
      </div></div>
      <div class="rg-scale t-mono" style="display:flex;justify-content:space-between;padding-left:150px;color:var(--lcd-muted);margin-top:6px"><span>07:30:00</span><span>07:30:30</span><span>07:31:00</span><span>07:31:30</span><span>07:32</span><span>⋯</span><span>09:30</span><span>09:41 지금</span></div>`;
  }
  function bindGantt() {
    const rg = $('#rg'), chart = $('#rg-chart'); if (!rg) return;
    $$('.seg', chart).forEach(s => {
      s.addEventListener('pointerenter', () => {
        rg.classList.add('hovering');
        const lane = s.dataset.lane, k = +s.dataset.k;
        $$(`.seg[data-lane="${lane}"]`, chart).forEach(o => { const kk = +o.dataset.k; o.classList.toggle('hl', Math.abs(kk - k) === 1); o.classList.toggle('hl-main', kk === k); });
      });
      s.addEventListener('pointerleave', () => { rg.classList.remove('hovering'); $$('.seg', chart).forEach(o => o.classList.remove('hl', 'hl-main')); });
    });
    const sc = $('#scrub');
    const toTime = (p) => { if (p <= 58) { const sec = p / 58 * 120; return `07:${String(30 + Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`; } if (p < 64) return '⋯'; const m = 30 + (p - 64) / 32 * 11; return `09:${String(Math.floor(m)).padStart(2, '0')}`; };
    const setP = (p) => {
      p = Math.max(0, Math.min(96, p)); sc.style.left = p + '%'; const t = toTime(p); $('#scrub-t').textContent = p >= 95.5 ? '09:41' : t; sc.setAttribute('aria-valuetext', t);
      // replay: each worker card shows the stage at t
      RUN.forEach((r, i) => {
        const w = $(`.agent-card.worker[data-course="${r.c}"] .status`); if (!w) return;
        const seg = r.segs.find(s => X(s[1]) <= p && p <= X(s[2]));
        if (p >= 95.5) { w.dataset.replay = ''; return; }
        const label = seg ? seg[0] : (p < X(r.segs[0][1]) ? '시작 전' : '끝남');
        w.innerHTML = (seg && seg[3] === 'need' ? I.lock : seg && seg[3] === 'fail' ? I.x : I.run) + label;
      });
      if (p >= 95.5) { $('#room').innerHTML = roomHTML(); layoutRoom(); bindRoom(); }
    };
    sc.addEventListener('pointerdown', (e) => {
      sc.setPointerCapture(e.pointerId); const cb = chart.getBoundingClientRect();
      const mv = (ev) => setP((ev.clientX - cb.left) / cb.width * 100);
      sc.addEventListener('pointermove', mv);
      sc.addEventListener('pointerup', () => sc.removeEventListener('pointermove', mv), { once: true });
    });
    sc.addEventListener('keydown', (e) => { const p = parseFloat(sc.style.left); if (e.key === 'ArrowLeft') setP(p - 2); if (e.key === 'ArrowRight') setP(p + 2); });
  }
  function bindRoom() {
    $('#collapse').onclick = () => toggleRoom(false);
    $$('#room [data-open-takeover]').forEach(b => b.onclick = () => App.takeover.open());
    $$('#room [data-fin-retry]').forEach(b => b.onclick = retryFin);
    bindGantt();
  }
  function toggleRoom(force) {
    const room = $('#room'), strip = $('#strip-wrap');
    const open = force ?? room.hidden;
    if (open) {
      const chips = new Map($$('#strip .cchip').map(c => [c.dataset.course, c.getBoundingClientRect()]));
      room.innerHTML = roomHTML(); room.hidden = false; strip.hidden = true; layoutRoom(); bindRoom();
      $('#expand').setAttribute('aria-expanded', 'true');
      anim(room, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: E.out });
      $$('.agent-card.worker', room).forEach((w, i) => {
        const a = chips.get(w.dataset.course), b = w.getBoundingClientRect(); if (!a) return;
        anim(w, [{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})`, transformOrigin: '0 0', opacity: .6 }, { transform: 'none', transformOrigin: '0 0', opacity: 1 }], { duration: 480, delay: i * 30, easing: E.io, fill: 'backwards' });
      });
      const svg = $('#flinks'); $$('path', svg).forEach((p, i) => { const L = p.getTotalLength(); p.style.strokeDasharray = p.classList.contains('live') ? '' : L; if (!p.classList.contains('live')) anim(p, [{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { duration: 420, delay: 300 + i * 30, easing: E.out, fill: 'both' }); });
      anim($('#fparent'), [{ opacity: 0, transform: 'translateX(-12px)' }, { opacity: 1, transform: 'none' }], { duration: 350, delay: 120, easing: E.sheet, fill: 'backwards' });
    } else {
      const cards = new Map($$('#room .agent-card.worker').map(c => [c.dataset.course, c.getBoundingClientRect()]));
      room.hidden = true; strip.hidden = false; $('#expand').setAttribute('aria-expanded', 'false');
      $$('#strip .cchip').forEach((c, i) => { const a = cards.get(c.dataset.course), b = c.getBoundingClientRect(); if (!a) return; anim(c, [{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)`, opacity: .5 }, { transform: 'none', opacity: 1 }], { duration: 336, delay: i * 20, easing: E.io }); });
    }
  }

  // ---------- state changes (real ones → the display face is "received") ----------
  function setCourse(id, patch) { Object.assign(st.courses.find(c => c.id === id), patch); renderStrip(); renderSide(); if (!$('#room').hidden) { $('#room').innerHTML = roomHTML(); layoutRoom(); bindRoom(); } }
  function chipMorph(id) {
    const c = $(`#strip .cchip[data-course="${id}"] .cc-bot .tag`); if (!c) return;
    anim(c, [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: E.out });
  }
  T.loginResolved = async () => {
    st.loginDone = true;
    setCourse('text', { state: 'check', pipe: ['ok', 'idle', 'idle', 'idle'], task: '독립 확인 · LMS ✓ Canvas ✓' }); chipMorph('text');
    renderSide();
    // needs band: the next item takes its place (FLIP the body down/up)
    const below = [$('#strip-wrap'), $('.today-body')].filter(Boolean);
    flip(below, () => renderNeeds(true), { dur: 350, easing: E.sheet });
    await wait(900);
    setCourse('text', { state: 'run', pipe: ['ok', 'ok', 'run', 'idle'], task: '목록 → 본문 읽는 중' }); chipMorph('text');
    await wait(1300);
    setCourse('text', { state: 'ok', newN: 1, at: '09:44:12', pipe: ['ok', 'ok', 'ok', 'ok'], task: '공지 1 · 형식 변경 판정', cost: '0.05', t: '1m 12s' }); chipMorph('text');
    st.inbox.unshift({ ...DATA.lateItem });
    // the new item flies in from its chip
    const rows = $$('#rows > *');
    flip(rows, () => renderRows(), { dur: 350, easing: E.sheet });
    const nr = $('#rows .row[data-id="i6"]'), chip = $('#strip .cchip[data-course="text"]');
    if (nr && chip) { const a = chip.getBoundingClientRect(), b = nr.getBoundingClientRect(); anim(nr, [{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(.4)`, opacity: 0, transformOrigin: '0 0' }, { transform: 'none', opacity: 1, transformOrigin: '0 0' }], { duration: 560, easing: E.settle, fill: 'backwards' }); }
    inboxChanged();
    reel($('#lcd-col'), `${collected()}/6`); reel($('#sum-col'), `${collected()}/6`);
    receive($('#hero'), { only: (g) => /[0-9]/.test(g.textContent) || true });
    $('#missing').textContent = '금융시장론만 이 요약에 없어요 — 모름.';
    $('#think-lbl').textContent = '재개됨 · 텍스트 분석';
    App.panel?.log('재개됨 · 텍스트 분석 수집 이어서 함 (독립 확인 LMS ✓ Canvas ✓)');
  };
  async function retryFin() {
    st.finRetry = true;
    setCourse('fin', { state: 'run', pipe: ['ok', 'ok', 'run', 'idle'], task: '이 과목만 다시 · 본문 읽는 중' }); chipMorph('fin');
    renderRows();
    await wait(1600);
    setCourse('fin', { state: 'ok', newN: 0, at: '09:42:30', pipe: ['ok', 'ok', 'ok', 'ok'], task: '바뀐 것 없음 (0건 확인)', cost: '0.03' }); chipMorph('fin');
    reel($('#lcd-col'), `${collected()}/6`); reel($('#sum-col'), `${collected()}/6`);
    if (collected() === 6) { $('#lcd-col-cap').textContent = '수집 · 완료'; $('#verdict-k').textContent = '완료'; $('#sum-v').textContent = '완료 · 6과목 모두'; $('#missing').textContent = '6과목 모두 이 요약에 들어 있어요.'; receive($('#hero')); }
    else $('#missing').textContent = '텍스트 분석은 이 요약에 없어요 — 모름.';
    toast('금융시장론 다시 읽었어요 · 바뀐 것 없음', { mono: '0건 확인' });
  }
  T.draftConfirmed = () => { st.draftDone = true; if ($('#needs-wrap')) renderNeeds(true); updateCounts(); };
  T.candConfirmed = () => { st.candDone = true; if ($('#needs-wrap')) renderNeeds(true); updateCounts(); };
  T.queue = queue;

  // poem transcription: moving = working; a real completion flips the chip
  function tickPoem() {
    st.poemChunk = st.poemChunk || 4;
    setInterval(() => {
      if (st.poemChunk >= 6) return;
      st.poemChunk++;
      $('#think-t').textContent = `${st.poemChunk}/6`;
      const rc = $('#room-chunk'); if (rc) reel(rc, `${st.poemChunk}/6`);
      if (st.poemChunk === 6) {
        setTimeout(() => { setCourse('poem', { state: 'ok', pipe: ['ok', 'ok', 'ok', 'ok'], task: '공지 · 영상 7주차 전사 6/6', t: '전사 끝' }); chipMorph('poem'); $('#think-lbl').textContent = '쉬는 중'; $('#think-t').textContent = '다음 07:30'; $('.think .orb').classList.remove('working'); App.panel?.log('현대시 읽기 · 7주차 전사 6/6 끝'); }, 900);
      } else renderStrip();
    }, 22000);
  }

  // sidebar course list mirrors the strip
  function renderSide() {
    const list = [...st.courses].sort((a, b) => ORDER[a.state] - ORDER[b.state]);
    $('#side-courses').innerHTML = list.map(c => `<a href="?view=courses" data-view-link="courses" class="c-${c.c}"><span class="sw"></span><span class="grow">${c.name}</span><span class="st-glyph ${c.state === 'check' ? 'run' : c.state}" title="${DATA.stateWord[c.state]}">${glyph[c.state]}</span></a>`).join('');
  }
  T.renderSide = renderSide;

  // ---------- M1 · morning drop ----------
  function drop(force) {
    const v = $('#v-today'), root = $('#today');
    const today = '2026-12-03';
    const first = force || params.get('drop') === '1' || (params.get('drop') !== '0' && store.get('dropDay') !== today);
    store.set('dropDay', today);
    if (reduced() || !first) { anim(root, [{ opacity: 0 }, { opacity: 1 }], { duration: reduced() ? 120 : 280, easing: E.out }); return; }
    const all = [];
    const push = (a) => a && all.push(a);
    // the slit opens on the visible viewport (the view box), over a dark LCD curtain
    const views = $('#views'); views.style.background = 'var(--lcd)'; v.style.background = 'var(--canvas)';
    const clip = v.animate([{ clipPath: 'inset(49% 18% 49% 18% round 28px)' }, { clipPath: 'inset(0% 0% 0% 0% round 0px)' }], { duration: 720, easing: E.reveal, fill: 'backwards' });
    push(clip); clip.finished.then(() => { views.style.background = ''; v.style.background = ''; }).catch(() => {});
    receive($('#hero'), { delay: 300 }).forEach(push);
    $('#lcd-new').dataset.v = '00'; $('#lcd-new').textContent = '00';
    setTimeout(() => reel($('#lcd-new'), String(st.inbox.length).padStart(2, '0'), { dur: 520 }), 380);
    [$('.kick'), $('#daysum')].forEach((el, i) => push(anim(el, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 320, delay: 380 + i * 60, easing: E.out, fill: 'backwards' })));
    $$('#lcd .cell').forEach((c, i) => push(anim(c, [{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: 340 + i * 40, easing: E.out, fill: 'backwards' })));
    $$('#strip .cchip, .strip-sum').forEach((c, i) => push(anim(c, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 420 + i * 40, easing: E.out, fill: 'backwards' })));
    const sec = $('#needs'); if (sec) needsIn(sec, 480);
    $$('#rows > *').slice(0, 5).forEach((r, i) => push(anim(r, [{ opacity: 0, transform: `translateY(-30px) rotate(${i % 2 ? 2 : -2}deg)` }, { opacity: 1, transform: 'none' }], { duration: 530, delay: 540 + i * 50, easing: E.settle, fill: 'backwards' })));
    $$('.trail .pane').forEach((p, i) => push(anim(p, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 600 + i * 60, easing: E.out, fill: 'backwards' })));
    const skip = () => { [...root.getAnimations({ subtree: true }), ...v.getAnimations()].forEach(a => { try { a.finish(); } catch (e) {} }); views.style.background = ''; v.style.background = ''; off(); };
    const off = () => { removeEventListener('pointerdown', skip, true); removeEventListener('keydown', skip, true); };
    addEventListener('pointerdown', skip, true); addEventListener('keydown', skip, true);
    setTimeout(() => { views.style.background = ''; v.style.background = ''; off(); }, 1500);
  }

  // ---------- keyboard ----------
  function keys(e) {
    if (App.view !== 'today' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest('input, textarea, [contenteditable="true"]')) return;
    const rows = $$('#rows .row[data-id]'); const k = e.key.toLowerCase();
    if (k === 'j' || k === 'arrowdown' && e.target === document.body) { e.preventDefault(); setCur(Math.min(st.cur + 1, rows.length - 1)); rows[st.cur]?.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); }
    else if (k === 'k') { e.preventDefault(); setCur(Math.max(st.cur - 1, 0)); rows[st.cur]?.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); }
    else if (k === 'x') { const r = rows[st.cur]; if (r) { r.classList.toggle('sel'); } }
    else if (k === 'f') { toggleRoom(); }
    else if (['b', 'n', 'c', 'e', 'backspace', 'delete'].includes(k)) {
      const sel = $$('#rows .row.sel'); const targets = sel.length ? sel : [rows[st.cur]].filter(Boolean);
      const v = k === 'backspace' || k === 'delete' ? 'X' : k.toUpperCase();
      e.preventDefault(); targets.forEach((r, i) => setTimeout(() => act(v, r), i * 80));
    }
  }

  App.inits.today = () => { render(); renderSide(); drop(); tickPoem();
    setInterval(() => { st.waitSec++; const w = $('#wait-num'); if (w && !st.loginDone && st.waitSec % 60 === 0) reel(w, fmtWait(st.waitSec), { dur: 420 }); }, 1000);
    addEventListener('keydown', keys);
    addEventListener('resize', () => { if (!$('#room')?.hidden) drawLinks(); });
    if (params.get('room') === '1') setTimeout(() => toggleRoom(true), 120);
  };
  App.onShow.today = () => { renderSide(); };
  T.replayDrop = () => { render(); drop(true); };
  T.render = render; T.renderNeeds = renderNeeds; T.toggleRoom = toggleRoom; T.wireTo = wireTo; T.clearWires = clearWires;
})();
