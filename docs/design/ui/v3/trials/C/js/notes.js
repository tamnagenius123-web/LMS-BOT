// 노트 — block pages (Notion-like): slash menu, drag handle reorder, AI block streaming in place,
// 복습 note type with read checks and hold-to-confirm (M9), assignment draft (LMS link only).
(() => {
  const { $, $$, h, E, anim, wait, reduced, store, toast, I, courseById, params, flip } = App;
  const N = App.notes = {};
  const KEY = 'notes.v2';
  const BASE = {
    w8: { id: 'w8', type: 'study', course: 'econ', icon: '8', title: '8주차 · 탄력성', state: 'draft', hash: 'a41c', week: 8, blocks: [
      { id: 'b1', t: 'callout', icon: '?', label: '먼저 생각해 보기', text: '가격이 1% 오를 때 수요량이 2% 줄면, 탄력성은 얼마일까요?', by: 'agent' },
      { id: 'b2', t: 'h2', text: '1. 가격탄력성이란', by: 'agent' },
      { id: 'b3', t: 'p', text: '가격이 1% 변할 때 수요량이 몇 % 변하는지가 가격탄력성이에요. 부호는 보통 음수라서, 크기만 보고 1보다 크면 ‘탄력적’이라고 불러요.', by: 'agent' },
      { id: 'b4', t: 'math', by: 'agent' },
      { id: 'b5', t: 'seg', time: '31:05–32:40', at: '31:05', text: '“이거 <mark>기말에 계산 문제</mark>로 하나 나갑니다. 중점 공식은 꼭 외워 오세요.”', src: ['8주차 강의 영상', '▶ 31:05', '전사'], by: 'agent' },
      { id: 'b6', t: 'book', page: 'p.142', text: '교재 식 (5-1) — 강의 ▶ 22:10에 같은 식을 판서했어요.', by: 'agent' },
      { id: 'b7', t: 'read', text: '읽음 확인 · 1. 가격탄력성이란', done: true },
      { id: 'b8', t: 'h2', text: '2. 탄력성과 총수입', by: 'agent' },
      { id: 'b9', t: 'toggle', text: '탄력적일 때 가격을 올리면 총수입은?', body: '줄어요. |ε| > 1이면 수요량이 가격보다 더 많이 변해서, 가격을 올린 효과보다 판매량 감소가 커요.', by: 'agent' },
      { id: 'b10', t: 'todo', text: '탄력성 공식 손으로 두 번 써 보기', done: false, by: 'me' },
      { id: 'b11', t: 'clip', text: '퀴즈 3은 12월 4일(금) <mark>18시까지</mark> 응시하시기 바랍니다. 문항은 10개입니다.', src: ['LMS 공지', '12/01 09:00', 'rev 1'], by: 'agent' },
      { id: 'b12', t: 'ai', state: 'ask', prompt: '확인 문제 3개 만들어 줘' },
      { id: 'b13', t: 'read', text: '읽음 확인 · 2. 탄력성과 총수입', done: false },
      { id: 'b14', t: 'embed', text: '기말 지도' },
      { id: 'b15', t: 'p', text: '', by: 'me' },
    ] },
    memo: { id: 'memo', type: 'memo', course: 'econ', icon: 'Q', title: '퀴즈 3 대비 메모', blocks: [
      { id: 'm1', t: 'p', text: '내일 18:00 마감. 10문항, 8주차까지.', by: 'me' },
      { id: 'm2', t: 'todo', text: '연습문제 3개 풀기', done: false, by: 'me' },
      { id: 'm3', t: 'todo', text: '2주차 오답 다시 보기', done: true, by: 'me' },
      { id: 'm4', t: 'p', text: '', by: 'me' },
    ] },
    hw2: { id: 'hw2', type: 'draft', course: 'write', icon: '2', title: '과제 2 초안 · 전공 글쓰기', state: 'draft', hash: 'c07e', blocks: [
      { id: 'h1', t: 'callout', icon: '!', label: '에이전트는 초안까지만', text: '제출은 LMS에서 직접 해요. 이 페이지에는 제출 버튼이 없어요.', by: 'agent' },
      { id: 'h2', t: 'clip', text: '과제 2: 전공 관련 쟁점 하나를 골라 <mark>2,000자 내외</mark>의 논증문을 작성하세요. 12월 8일(월) 23:59까지.', src: ['LMS 과제', '12/01 14:00', 'rev 2'], by: 'agent' },
      { id: 'h3', t: 'ai', state: 'ask', prompt: '초안 부탁 — 개요 먼저' },
      { id: 'h4', t: 'p', text: '', by: 'me' },
    ] },
  };
  let P = null, cur = 'w8';
  const load = () => { const s = params.get('reset') === '1' ? null : store.get(KEY, null); P = s && s.w8 ? s : JSON.parse(JSON.stringify(BASE)); };
  const save = () => { store.set(KEY, P); const s = $('#n-saved'); if (s) { s.textContent = '저장됨 · 09:41'; anim(s, [{ opacity: .3 }, { opacity: 1 }], { duration: 180 }); } };
  const page = () => P[cur];
  const bid = () => 'b' + Math.random().toString(36).slice(2, 7);

  // ---------- render ----------
  function treeHTML() {
    const cs = DATA.courses;
    const pageLink = (p) => `<a href="#" data-page="${p.id}" class="${p.id === cur ? 'on' : ''} c-${courseById(p.course).c}"><span class="pi">${p.icon}</span><span class="grow">${p.title}</span>${p.state === 'draft' ? '<span class="st">초안</span>' : p.state === 'ok' ? '<span class="st" style="color:var(--ok)">확정</span>' : ''}</a>`;
    return `<button class="find" type="button" data-cmdk>${'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14" stroke-linecap="round"/></svg>'}페이지 찾기<kbd style="margin-left:auto">⌘K</kbd></button>
      <div class="grp"><div class="gh">복습 <span class="num">2</span></div>${pageLink(P.w8)}</div>
      <div class="grp"><div class="gh">과목</div>
        ${cs.map(c => `<button class="f" type="button" aria-expanded="${c.id === 'econ' || c.id === 'write'}" data-fold="${c.id}"><svg class="chev" viewBox="0 0 12 12">${I.down.replace(/<\/?svg[^>]*>/g, '')}</svg><span class="sw c-${c.c}"></span><span class="grow">${c.name}</span></button>
          <div class="sub" ${c.id === 'econ' || c.id === 'write' ? '' : 'hidden'}>${c.id === 'econ' ? pageLink(P.w8) + pageLink(P.memo) : c.id === 'write' ? pageLink(P.hw2) : `<a href="#" class="c-${c.c}" style="color:var(--faint)"><span class="pi">·</span><span class="grow">복습 · 강의 노트 · 메모</span></a>`}</div>`).join('')}
      </div>
      <div class="grp"><div class="gh">내 노트</div><a href="#" data-new><span class="pi" style="background:var(--field-2)">+</span><span class="grow">새 페이지</span><kbd>N</kbd></a></div>`;
  }
  function blockHTML(b) {
    const hd = `<div class="hdl"><button class="plus" type="button" aria-label="아래에 블록 추가" data-plus>${'<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M7 2.5v9M2.5 7h9" stroke-linecap="round"/></svg>'}</button><button class="grip" type="button" aria-label="끌어서 순서 바꾸기" data-grip>${'<svg viewBox="0 0 14 14" fill="currentColor"><circle cx="5" cy="3.5" r="1.1"/><circle cx="9" cy="3.5" r="1.1"/><circle cx="5" cy="7" r="1.1"/><circle cx="9" cy="7" r="1.1"/><circle cx="5" cy="10.5" r="1.1"/><circle cx="9" cy="10.5" r="1.1"/></svg>'}</button></div>`;
    const prov = b.by === 'agent' && page().state !== 'ok' ? `<span class="prov" title="파생 · 에이전트 초안"><span class="orb orb-mini"></span></span>` : '';
    const ed = (ph = '‘/’로 블록, 스페이스로 AI') => `<div class="ed" contenteditable="true" data-ph="${ph}" spellcheck="false">${b.text || ''}</div>`;
    const src = (s) => `<div class="src"><b>원문</b>${s.map((x, i) => (i ? '<span class="sep">·</span>' : '') + x).join('')}<span class="sep">·</span><button type="button" data-open-src>본문 확인</button></div>`;
    let inner = '';
    switch (b.t) {
      case 'p': case 'h2': case 'h3': case 'quote': inner = ed(b.t === 'p' ? undefined : '제목'); break;
      case 'div': inner = '<hr>'; break;
      case 'todo': inner = `<span class="cbox" role="checkbox" aria-checked="${!!b.done}" tabindex="0"><svg viewBox="0 0 12 12"><path d="M2.5 6.2 5 8.5 9.5 3.5"/></svg></span>${ed('할 일')}`; break;
      case 'callout': inner = `<span class="ci">${b.icon || '!'}</span><div style="flex:1"><span class="t-tag">${b.label || '메모'}</span>${ed('콜아웃')}</div>`; break;
      case 'toggle': inner = `<div class="tg"><button class="tgb" type="button" aria-expanded="false" aria-label="펼치기">${I.down}</button>${ed('토글')}</div><div class="tbody">${b.body || ''}</div>`; break;
      case 'math': inner = `<div class="mx" role="math" aria-label="엡실론 = 수요량 변화율 나누기 가격 변화율"><i>ε</i><span class="op">=</span><span class="frac"><span>Δ<i>Q</i> / <i>Q</i></span><span>Δ<i>P</i> / <i>P</i></span></span><span class="op">,</span><span class="t-mono" style="font-size:14px">|ε| &gt; 1 → 탄력적</span></div><div class="mx-cap">교재 식 (5-1) · p.142</div>`; break;
      case 'seg': inner = `<div class="sg"><div class="frame"><div class="slide"><b>8주차 · 가격탄력성</b>기말 계산 문제 1문항<br><span class="fx">ε = %ΔQ / %ΔP</span></div><div class="ctl"><button type="button" data-play aria-label="재생">${I.play}</button><span class="scrub"><i></i><b style="left:59%"></b></span><span class="t-mono" style="color:#fff;font-size:12px">31:05</span></div></div>
        <div><div class="meta"><span class="tag line">${I.play}전사 구간</span><span class="t-mono">▶ ${b.time}</span><span class="t-cap muted">교수 발화 · 그대로</span></div><p class="verb-t">${b.text}</p><div class="wave">${Array.from({ length: 48 }, (_, i) => `<i class="${i < 20 ? 'on' : ''}" style="height:${3 + Math.round(Math.abs(Math.sin(i * 1.3)) * 12 + (i % 4))}px"></i>`).join('')}</div>${src(b.src)}</div></div>`; break;
      case 'book': inner = `<div class="bk"><span class="pg">${b.page}</span><div><b style="font-size:14px">교재 위치 · 오프라인 매핑</b><div style="color:var(--ink-soft)">${b.text}</div><div class="mk"><span class="tag line">말 · ▶ 22:10</span><span class="tag line">자료 · p.142</span></div></div></div>`; break;
      case 'clip': inner = `<div class="cl"><div class="meta" style="display:flex;gap:8px;align-items:center"><span class="tag line">LMS 클립</span><span class="t-cap muted">본문 그대로 · 잠김</span></div><p>${b.text}</p>${src(b.src)}</div>`; break;
      case 'read': inner = `<div class="readchk ${b.done ? 'done' : ''}" role="checkbox" aria-checked="${!!b.done}" tabindex="0"><span class="cbox"><svg viewBox="0 0 12 12"><path d="M2.5 6.2 5 8.5 9.5 3.5"/></svg></span>${b.text}<span class="t-cap muted" style="margin-left:auto">진도는 읽음 확인으로만 세요</span></div>`; break;
      case 'embed': inner = `<div class="em" role="link" tabindex="0" data-goboard aria-label="보드 기말 지도 열기"><svg viewBox="0 0 600 150" preserveAspectRatio="none"><path d="M140 44 C 200 44, 200 96, 250 98" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M380 46 C 330 46, 300 40, 262 44" fill="none" stroke="#6f7482" stroke-width="1.5" stroke-dasharray="5 4"/></svg>
          <span class="mc" style="left:24px;top:22px">퀴즈 3 범위: 8주차</span><span class="ms" style="left:252px;top:70px">공식 다시 쓰기</span><span class="mc" style="left:380px;top:24px">▶ 31:05 기말 계산</span><span class="tag ink lbl">보드 · ${b.text} 열기 ↗</span></div>`; break;
      case 'ai': inner = aiHTML(b); break;
    }
    const cls = b.t === 'ai' && b.state === 'ok' ? 'ai ok' : b.t;
    return `<div class="blk ${cls} ${b.t === 'todo' && b.done ? 'done' : ''}" data-b="${b.id}">${hd}${inner}${prov}</div>`;
  }
  function aiHTML(b) {
    const chip = (t) => `<span class="agent-chip"><span class="orb"></span>${t}</span>`;
    if (b.state === 'ask') return `<div class="aib"><div class="ah">${chip('AI 블록')}<span class="t-cap muted grow">선택한 노트와 원문만 근거로 써요</span></div><div class="ask"><input type="text" value="${b.prompt}" aria-label="에이전트에게 부탁"><button class="btn btn-acc btn-sm" type="button" data-ai-go>만들기 <kbd style="background:transparent;border-color:rgba(10,12,18,.25);box-shadow:none">↵</kbd></button></div>
      <div class="srcs"><span class="ci-chip"><span class="ci-dots"><b></b><b></b><b class="off"></b></span>건드리는 것 <span class="num">이 블록만</span> · 예상 <span class="num">US$0.01</span> · 근거 <span class="num">3</span></span></div></div>`;
    if (b.state === 'ok') return `<div class="aib"><div class="ah"><span class="agent-chip ok">${I.ok}파생 · 근거 ${b.n || 3} · 확정</span></div><div class="stream">${b.html}</div></div>`;
    return `<div class="aib"><div class="ah"><span id="ai-pill-${b.id}"></span><span class="grow"></span></div><div class="stream" id="ai-st-${b.id}"></div><div class="srcs" id="ai-src-${b.id}"></div><div class="acts" id="ai-acts-${b.id}" hidden><button class="btn btn-acc btn-sm" type="button" data-ai-yes>수락 <kbd style="background:transparent;border-color:rgba(10,12,18,.25);box-shadow:none">↵</kbd></button><button class="btn btn-ghost btn-sm" type="button" data-ai-no>거절 <kbd>Esc</kbd></button><span class="t-cap">한 번에 되돌릴 수 있어요</span></div></div>`;
  }
  function render() {
    const pg = page(), c = courseById(pg.course);
    const reads = pg.blocks.filter(b => b.t === 'read'), rd = reads.filter(b => b.done).length;
    $('#v-notes').innerHTML = `<div class="nt">
      <nav class="ntree" aria-label="노트 목록">${treeHTML()}</nav>
      <div class="npage-wrap"><div class="cover c-${c.c}"><span class="big">${pg.type === 'study' ? 'W' + pg.week : pg.icon}</span><div class="cb"><button class="btn btn-ghost btn-xs" type="button">커버 바꾸기</button></div></div>
        <article class="npage" id="npage">
          <div class="pico c-${c.c}" style="background:var(--c)">${pg.icon}</div>
          <h1 class="t-page ptitle" contenteditable="true" spellcheck="false" id="n-title">${pg.title}</h1>
          <div class="props"><span class="pk">과목 <b>${c.name}</b></span>${pg.week ? `<span class="pk">주차 <b class="num">${pg.week}</b></span>` : ''}<span class="pk">종류 <b>${pg.type === 'study' ? '복습 노트' : pg.type === 'draft' ? '과제 초안' : '메모'}</b></span>${pg.state ? `<span class="state ${pg.state === 'ok' ? 'ok' : ''}" id="n-state">${pg.state === 'ok' ? I.ok + (pg.type === 'draft' ? '확정 · 제출 전' : '확정') : '초안 #' + pg.hash}</span>` : ''}${pg.type !== 'memo' ? `<button class="pk btn-link" type="button" data-ev>근거 <b class="num">3</b></button>` : ''}<span class="saved t-mono ks" id="n-saved">저장됨 · 09:41 · 버전 12</span></div>
          ${pg.type === 'study' ? `<div class="studybar"><span class="lcd-num" id="n-prog">${rd}/${reads.length}</span><span class="segs">${Array.from({ length: 8 }, (_, i) => `<i class="${i < Math.round(rd / reads.length * 8) ? 'on' : ''}"></i>`).join('')}</span><span class="cap">읽음 확인 · 확인 문제 0/3</span></div>` : ''}
          <div class="blocks" id="blocks">${pg.blocks.map(blockHTML).join('')}</div>
          ${pg.state && pg.state !== 'ok' ? confirmHTML(pg) : pg.state === 'ok' && pg.type === 'draft' ? `<div class="confirm"><div class="tx"><b>확정 · 제출 전</b>제출은 LMS에서 직접 해요.</div><a class="submit-link" href="#" data-lms>LMS에서 제출하기 ${I.ext}</a></div>` : ''}
        </article></div>
      <aside class="nmargin" aria-label="여백">${marginHTML(pg)}</aside></div>`;
    bind();
  }
  function confirmHTML(pg) {
    return `<div class="confirm" id="confirm"><div class="tx"><b>${pg.type === 'draft' ? '초안을 확정할까요?' : '에이전트 초안 · 확인하면 확정'}</b>${pg.type === 'draft' ? '확정해도 제출되지 않아요 · ' : ''}초안 <span class="num">#${pg.hash}</span><span class="long"> 기준 · 근거 3 · 이후 고친 건 내 수정으로 남아요</span></div>
      ${pg.type === 'draft' ? `<a class="submit-link" href="#" data-lms>LMS에서 제출하기 ${I.ext}</a>` : ''}
      <button class="hold-btn" type="button" id="hold" aria-label="꾹 눌러 확인하고 저장"><span class="fill"></span><span class="ring"><svg viewBox="0 0 22 22"><circle class="bg" cx="11" cy="11" r="9"/><circle class="fg" cx="11" cy="11" r="9"/></svg><span class="ck"><svg viewBox="0 0 12 12"><path d="M2.5 6.2 5 8.5 9.5 3.5"/></svg></span></span><span class="hl" id="hold-l">꾹 눌러 ${pg.type === 'draft' ? '초안 확정' : '확인하고 저장'}</span></button></div>`;
  }
  function marginHTML(pg) {
    const heads = pg.blocks.filter(b => b.t === 'h2');
    return `${heads.length ? `<h4>목차</h4><div class="toc">${heads.map(b => `<a href="#" data-jump="${b.id}">${b.text}</a>`).join('')}</div>` : ''}
      <h4>근거 · 올리면 본문에 표시</h4><div class="ev-list">${pg.blocks.filter(b => b.src).map(b => `<button type="button" data-hl="${b.id}"><span class="tag line">원문</span><span>${b.src[0]} · <span class="num">${b.src[1]}</span></span></button>`).join('')}</div>
      ${pg.type === 'study' ? `<h4 style="margin-top:20px">여백 메모</h4><div class="mnote"><span class="t-sticky">교수님 강조</span>31:05 구간은 기말 계산 문제 예고예요. 공식은 p.142.</div><div class="mnote"><span class="tag line" style="margin-bottom:6px">말로만</span><br>“분모가 가격 변화율” — 슬라이드에는 없는 설명이에요.</div>` : ''}`;
  }

  // ---------- behaviour ----------
  function bind() {
    const root = $('#v-notes');
    $$('[data-page]', root).forEach(a => a.onclick = (e) => { e.preventDefault(); openPage(a.dataset.page); });
    $$('[data-fold]', root).forEach(b => b.onclick = () => { const s = b.nextElementSibling; const o = b.getAttribute('aria-expanded') === 'true'; b.setAttribute('aria-expanded', !o); s.hidden = o; if (!o) anim(s, [{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: E.out }); });
    $$('[data-new]', root).forEach(a => a.onclick = (e) => { e.preventDefault(); N.newPage(); });
    $$('[data-cmdk]', root).forEach(b => b.onclick = (e) => App.cmdk.open({ from: e.currentTarget }));
    $('#n-title').addEventListener('input', (e) => { page().title = e.target.textContent; save(); });
    $$('#blocks .blk', root).forEach(bindBlock);
    $$('[data-jump]', root).forEach(a => a.onclick = (e) => { e.preventDefault(); const el = $(`.blk[data-b="${a.dataset.jump}"]`); el.scrollIntoView({ block: 'start', behavior: reduced() ? 'auto' : 'smooth' }); flash(el); });
    $$('[data-hl]', root).forEach(b => { const el = () => $(`.blk[data-b="${b.dataset.hl}"]`); b.onmouseenter = () => el()?.classList.add('hl-src'); b.onmouseleave = () => el()?.classList.remove('hl-src'); b.onclick = () => { el().scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' }); flash(el()); }; });
    $$('[data-ev]', root).forEach(b => b.onclick = () => { const first = $('.blk.seg, .blk.clip'); first?.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' }); flash(first); });
    $$('[data-lms]', root).forEach(a => a.onclick = (e) => { e.preventDefault(); toast('LMS 과제 페이지를 새 탭에서 열어요 · 제출은 거기서 직접', { mono: '데모' }); });
    const hold = $('#hold'); if (hold) bindHold(hold);
  }
  const flash = (el) => el && anim(el, [{ background: 'color-mix(in srgb, var(--acc) 40%, transparent)' }, { background: 'transparent' }], { duration: 900, easing: E.out });
  function bindBlock(el) {
    const b = page().blocks.find(x => x.id === el.dataset.b); if (!b) return;
    const ed = $('.ed', el);
    if (ed) {
      ed.addEventListener('input', () => { b.text = ed.innerHTML; if (b.by === 'agent' && page().state === 'ok') b.rev = 'me'; save(); slashFilter(ed); });
      ed.addEventListener('keydown', (e) => keyInBlock(e, b, el, ed));
    }
    const cb = $('.cbox', el); if (cb && b.t === 'todo') { const go = () => { b.done = !b.done; el.classList.toggle('done', b.done); cb.setAttribute('aria-checked', b.done); if (b.done) anim(cb, [{ transform: 'scale(.82)' }, { transform: 'scale(1)' }], { duration: 510, easing: E.success }); save(); }; cb.onclick = go; cb.onkeydown = (e) => { if (e.key === ' ') { e.preventDefault(); go(); } }; }
    const rc = $('.readchk', el); if (rc) { const go = () => { b.done = !b.done; rc.classList.toggle('done', b.done); rc.setAttribute('aria-checked', b.done); if (b.done) anim($('.cbox', rc), [{ transform: 'scale(.82)' }, { transform: 'scale(1)' }], { duration: 510, easing: E.success }); updateProg(); save(); }; rc.onclick = go; rc.onkeydown = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); go(); } }; }
    const tg = $('.tgb', el); if (tg) tg.onclick = () => { el.classList.toggle('open'); tg.setAttribute('aria-expanded', el.classList.contains('open')); if (el.classList.contains('open')) anim($('.tbody', el), [{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: E.out }); };
    const pl = $('[data-play]', el); if (pl) pl.onclick = () => { const i = $('.scrub i', el); anim(i, [{ width: '59%' }, { width: '66%' }], { duration: 1600, easing: 'linear', fill: 'forwards' }); toast('31:05부터 재생 · 전사와 같이 움직여요'); };
    const em = $('[data-goboard]', el); if (em) { em.onclick = () => App.go('board'); em.onkeydown = (e) => { if (e.key === 'Enter') App.go('board'); }; }
    $$('[data-open-src]', el).forEach(x => x.onclick = () => toast('원문을 열었어요 · 판정한 문장에 표시돼 있어요'));
    const plus = $('[data-plus]', el); if (plus) plus.onclick = () => { const nb = insertAfter(b, { id: bid(), t: 'p', text: '', by: 'me' }); const ned = $(`.blk[data-b="${nb.id}"] .ed`); ned.focus(); openSlash(ned, nb); };
    const grip = $('[data-grip]', el); if (grip) bindGrip(grip, el, b);
    if (b.t === 'ai') bindAI(el, b);
  }
  function updateProg() {
    const reads = page().blocks.filter(b => b.t === 'read'), rd = reads.filter(b => b.done).length;
    const p = $('#n-prog'); if (p) App.reel(p, `${rd}/${reads.length}`);
    $$('.studybar .segs i').forEach((i, k) => i.classList.toggle('on', k < Math.round(rd / reads.length * 8)));
  }
  function insertAfter(b, nb) {
    const arr = page().blocks; arr.splice(arr.indexOf(b) + 1, 0, nb);
    const el = $(`.blk[data-b="${b.id}"]`); el.insertAdjacentHTML('afterend', blockHTML(nb));
    const ne = el.nextElementSibling; bindBlock(ne);
    anim(ne, [{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: E.out });
    save(); return nb;
  }
  function keyInBlock(e, b, el, ed) {
    if (slashState && slashState.ed === ed) {
      if (e.key === 'ArrowDown') { e.preventDefault(); moveSlash(1); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); moveSlash(-1); return; }
      if (e.key === 'Enter') { e.preventDefault(); pickSlash(); return; }
      if (e.key === 'Escape') { e.preventDefault(); closeSlash(); return; }
    }
    if (e.key === '/' && ed.textContent.trim() === '') { setTimeout(() => openSlash(ed, b), 0); return; }
    if (e.key === ' ' && ed.textContent === '' && b.t === 'p') { e.preventDefault(); b.t = 'ai'; b.state = 'ask'; b.prompt = '이 부분 요약해 줘'; const ne = h('div', { html: blockHTML(b) }).firstChild; el.replaceWith(ne); bindBlock(ne); $('input', ne)?.focus(); save(); return; }
    if (e.key === 'Enter' && !e.shiftKey && ['p', 'h2', 'h3', 'todo', 'quote'].includes(b.t)) { e.preventDefault(); const nb = insertAfter(b, { id: bid(), t: b.t === 'todo' ? 'todo' : 'p', text: '', by: 'me' }); $(`.blk[data-b="${nb.id}"] .ed`).focus(); return; }
    if (e.key === 'Backspace' && ed.textContent === '' && page().blocks.length > 1 && ['p', 'todo', 'h2', 'h3', 'quote'].includes(b.t)) {
      e.preventDefault(); const arr = page().blocks, i = arr.indexOf(b); arr.splice(i, 1); const prev = el.previousElementSibling; el.remove(); save();
      const ped = prev && $('.ed', prev); if (ped) { ped.focus(); document.getSelection().selectAllChildren(ped); document.getSelection().collapseToEnd(); }
    }
  }

  // slash menu
  const SL = [['p', '텍스트', 'T'], ['h2', '제목 2', 'H2'], ['h3', '제목 3', 'H3'], ['todo', '할 일', '☐'], ['toggle', '토글', '▸'], ['callout', '콜아웃', '!'], ['quote', '인용', '❝'], ['div', '구분선', '—'], ['math', '수식', 'ε'], ['clip', 'LMS 클립 · 원문 잠김', '원'], ['seg', '전사 구간 · 타임코드', '▶'], ['ai', 'AI 블록 · 에이전트에게', 'AI'], ['embed', '보드 임베드', '▦']];
  let slashState = null;
  function openSlash(ed, b) {
    closeSlash();
    const r = ed.getBoundingClientRect(), host = $('#npage'), hr = host.getBoundingClientRect();
    const m = h('div', { class: 'slash pane', role: 'listbox', 'aria-label': '블록 종류' });
    m.style.left = (r.left - hr.left) + 'px'; m.style.top = (r.bottom - hr.top + 6) + 'px';
    host.append(m); slashState = { ed, b, m, i: 0, list: SL };
    drawSlash();
    anim(m, [{ opacity: 0, transform: 'translateY(-4px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 150, easing: E.sheet });
    setTimeout(() => document.addEventListener('pointerdown', outside), 0);
  }
  const outside = (e) => { if (slashState && !slashState.m.contains(e.target)) closeSlash(); };
  function drawSlash() {
    const s = slashState; if (!s) return;
    s.m.innerHTML = `<div class="sh">블록 · ↑↓ ↵</div>` + s.list.map(([t, l, k], i) => `<button type="button" role="option" class="${i === s.i ? 'on' : ''}" data-t="${t}"><span class="ic">${k}</span>${l}${i < 9 ? `<kbd>${i + 1}</kbd>` : ''}</button>`).join('') + (s.list.length ? '' : '<div class="sh">맞는 블록이 없어요 · Esc</div>');
    $$('button', s.m).forEach((bt, i) => { bt.onpointerdown = (e) => { e.preventDefault(); s.i = i; pickSlash(); }; bt.onpointermove = () => { if (s.i !== i) { s.i = i; drawSlash(); } }; });
  }
  function slashFilter(ed) { const s = slashState; if (!s || s.ed !== ed) return; const q = ed.textContent.replace(/^.*\//, '').trim(); s.list = SL.filter(x => !q || x[1].includes(q) || x[0].includes(q)); s.i = 0; if (!ed.textContent.includes('/')) return closeSlash(); drawSlash(); }
  function moveSlash(d) { const s = slashState; s.i = (s.i + d + s.list.length) % s.list.length; drawSlash(); }
  function closeSlash() { if (!slashState) return; slashState.m.remove(); slashState = null; document.removeEventListener('pointerdown', outside); }
  function pickSlash() {
    const s = slashState; if (!s || !s.list[s.i]) return; const t = s.list[s.i][0], b = s.b; closeSlash();
    const nb = { id: b.id, t, text: '', by: 'me' };
    if (t === 'ai') Object.assign(nb, { state: 'ask', prompt: '이 부분 요약해 줘' });
    if (t === 'clip') Object.assign(nb, { text: DATA.inbox[1].body, src: DATA.inbox[1].src });
    if (t === 'seg') Object.assign(nb, { time: '31:05–32:40', text: DATA.inbox[3].body, src: DATA.inbox[3].src });
    if (t === 'toggle') nb.body = '';
    if (t === 'callout') Object.assign(nb, { icon: '!', label: '메모' });
    if (t === 'embed') nb.text = '기말 지도';
    const arr = page().blocks; arr[arr.indexOf(b)] = nb;
    const el = $(`.blk[data-b="${b.id}"]`); const ne = h('div', { html: blockHTML(nb) }).firstChild; el.replaceWith(ne); bindBlock(ne);
    anim(ne, [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: E.out });
    const ned = $('.ed', ne) || $('input', ne); ned && ned.focus(); save();
  }

  // drag handle reorder (FLIP)
  function bindGrip(grip, el, b) {
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault(); grip.setPointerCapture(e.pointerId); el.classList.add('dragging');
      let target = null;
      const mv = (ev) => {
        $$('#blocks .blk').forEach(x => x.classList.remove('drop-before'));
        const all = $$('#blocks .blk').filter(x => x !== el);
        target = all.find(x => { const r = x.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; }) || null;
        if (target) target.classList.add('drop-before');
      };
      const up = () => {
        grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up);
        el.classList.remove('dragging'); $$('#blocks .blk').forEach(x => x.classList.remove('drop-before'));
        const blocks = $$('#blocks .blk');
        flip(blocks, () => { if (target) target.before(el); else $('#blocks').append(el); }, { dur: 280 });
        const arr = page().blocks; arr.splice(arr.indexOf(b), 1);
        const ti = target ? arr.findIndex(x => x.id === target.dataset.b) : arr.length; arr.splice(ti, 0, b); save();
      };
      grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up);
    });
  }

  // AI block: thinking pill → stream word by word (22ms) → sources → accept ↵ / reject Esc
  const OUT = {
    w8: { steps: ['8주차 전사 읽는 중', '확인 문제 쓰는 중'], html: '<ol><li>P가 1,000원→1,100원, Q가 200개→180개일 때 가격탄력성의 크기는? <span class="t-cap muted">(답: 1)</span></li><li>|ε| = 1.5인 재화의 가격을 올리면 총수입은 늘까, 줄까?</li><li>31:05에서 교수님이 말한 ‘기말 계산 문제’는 어떤 식을 쓰는 문제일까?</li></ol>', srcs: ['▶ 31:05 전사', '교재 p.142', '퀴즈 3 공지 rev 1'], hl: ['b5', 'b6', 'b11'] },
    hw2: { steps: ['과제 공지 본문 읽는 중', '초안 쓰는 중'], html: '<b>개요 초안</b><ol><li>쟁점: 전공 글쓰기에서 생성형 AI 사용을 어디까지 허용할까.</li><li>주장: 출처 표시를 조건으로 개요·교정까지 허용.</li><li>근거: 수업 3주차 ‘표절과 인용’ 기준, 과제 공지의 분량(2,000자) 안에서 반론 1개 다루기.</li></ol>', srcs: ['과제 2 공지 rev 2', '3주차 강의 ▶ 14:20'], hl: ['h2'] },
  };
  function bindAI(el, b) {
    const go = $('[data-ai-go]', el), inp = $('input', el);
    const start = () => runAI(el, b, inp ? inp.value : b.prompt);
    if (go) go.onclick = start;
    if (inp) inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); start(); } if (e.key === 'Escape') { inp.blur(); } };
    if (b.state === 'review') streamDone(el, b);
  }
  async function runAI(el, b, prompt) {
    b.prompt = prompt; b.state = 'run';
    const ne = h('div', { html: blockHTML(b) }).firstChild; el.replaceWith(ne); el = ne;
    const o = OUT[cur] || OUT.w8;
    const pill = $(`#ai-pill-${b.id}`);
    pill.innerHTML = `<span class="think" style="display:inline-flex;align-items:center"><span class="orb working"></span><span class="pl">${o.steps[0]}</span><span class="t-mono pt">0:00</span></span>`;
    anim($('.think', pill), [{ clipPath: 'inset(0 100% 0 0 round 15px)' }, { clipPath: 'inset(0 0 0 0 round 15px)' }], { duration: 320, easing: E.out });
    const t0 = performance.now(); const iv = setInterval(() => { const t = $('.pt', pill); if (t) t.textContent = `0:0${Math.floor((performance.now() - t0) / 1000)}`; }, 250);
    await wait(1000);
    const pl = $('.pl', pill); pl.textContent = o.steps[1]; anim(pl, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: E.out });
    // stream: 22ms per word, each fades in over 160ms
    const st = $(`#ai-st-${b.id}`); st.innerHTML = o.html;
    const words = [];
    const walk = (n) => { [...n.childNodes].forEach(c => { if (c.nodeType === 3) { const parts = c.textContent.split(/(\s+)/); const frag = document.createDocumentFragment(); parts.forEach(p => { if (!p) return; if (/^\s+$/.test(p)) frag.append(p); else { const s = h('span', { class: 'w' }, p); words.push(s); frag.append(s); } }); c.replaceWith(frag); } else walk(c); }); };
    walk(st);
    words.forEach(w => w.style.opacity = 0);
    for (let i = 0; i < words.length; i++) { words[i].style.opacity = ''; anim(words[i], [{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'linear' }); if (!reduced()) await new Promise(r => setTimeout(r, 22)); }
    clearInterval(iv);
    b.html = o.html; b.n = o.srcs.length; b.state = 'review'; save();
    streamDone(el, b, pill);
  }
  function streamDone(el, b, pill) {
    const o = OUT[cur] || OUT.w8;
    pill = pill || $(`#ai-pill-${b.id}`);
    if (pill) pill.innerHTML = `<span class="think" style="display:inline-flex;align-items:center"><span class="orb"></span><span>초안 준비됨 · 확인 필요</span></span>`;
    const st = $(`#ai-st-${b.id}`); if (st && !st.innerHTML) st.innerHTML = b.html;
    const srcs = $(`#ai-src-${b.id}`);
    srcs.innerHTML = o.srcs.map((s, i) => `<span class="tag line" data-src-hl="${o.hl[i] || ''}">원문 · ${s}</span>`).join('') + `<span class="agent-chip"><span class="orb"></span>파생 · 근거 ${o.srcs.length}</span>`;
    $$('.tag', srcs).forEach((t, i) => { anim(t, [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 200, delay: i * 60, easing: E.out, fill: 'backwards' }); const tgt = () => $(`.blk[data-b="${t.dataset.srcHl}"]`); t.onmouseenter = () => tgt()?.classList.add('hl-src'); t.onmouseleave = () => tgt()?.classList.remove('hl-src'); });
    const acts = $(`#ai-acts-${b.id}`); acts.hidden = false;
    anim(acts, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: E.sheet });
    $('[data-ai-yes]', acts).onclick = () => acceptAI(el, b);
    $('[data-ai-no]', acts).onclick = () => rejectAI(el, b);
    const k = (e) => { if (App.view !== 'notes' || e.target.closest('[contenteditable="true"], input')) return; if (e.key === 'Enter') { e.preventDefault(); acceptAI(el, b); } if (e.key === 'Escape') { e.preventDefault(); rejectAI(el, b); } };
    addEventListener('keydown', k); b._k = k;
  }
  function acceptAI(el, b) {
    removeEventListener('keydown', b._k); b.state = 'ok'; save();
    const ne = h('div', { html: blockHTML(b) }).firstChild; $(`.blk[data-b="${b.id}"]`).replaceWith(ne); bindBlock(ne);
    anim($('.agent-chip', ne), [{ transform: 'scale(.8)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 490, easing: E.snap });
    App.panel.log(`노트 ‘${page().title}’ · AI 블록 수락 (근거 ${b.n})`, true);
    toast('수락했어요 · 파생 블록으로 남아요', { undo: () => { b.state = 'review'; const x = h('div', { html: blockHTML(b) }).firstChild; $(`.blk[data-b="${b.id}"]`).replaceWith(x); bindBlock(x); save(); } });
  }
  function rejectAI(el, b) {
    removeEventListener('keydown', b._k); b.state = 'ask'; delete b.html; save();
    const ne = h('div', { html: blockHTML(b) }).firstChild; $(`.blk[data-b="${b.id}"]`).replaceWith(ne); bindBlock(ne);
    toast('거절했어요 · 노트는 그대로예요');
  }

  // hold-to-confirm (M9): ring fills linearly over 900ms; early release rewinds in 220ms
  function bindHold(btn) {
    const fg = $('.fg', btn), ck = $('.ck path', btn), fill = $('.fill', btn);
    let a1 = null, a2 = null, done = false;
    const start = (e) => {
      if (done || (e.button != null && e.button !== 0)) return; e.preventDefault();
      btn.classList.add('holding');
      a1 = fg.animate([{ strokeDashoffset: getComputedStyle(fg).strokeDashoffset }, { strokeDashoffset: 0 }], { duration: 900, easing: 'linear', fill: 'forwards' });
      a2 = fill.animate([{ width: getComputedStyle(fill).width }, { width: '100%' }], { duration: 900, easing: 'linear', fill: 'forwards' });
      a1.finished.then(() => { if (btn.classList.contains('holding')) complete(); }).catch(() => {});
    };
    const cancel = () => {
      if (done || !btn.classList.contains('holding')) return; btn.classList.remove('holding');
      const cur = getComputedStyle(fg).strokeDashoffset, cw = getComputedStyle(fill).width; a1 && a1.cancel(); a2 && a2.cancel();
      fg.animate([{ strokeDashoffset: cur }, { strokeDashoffset: 56.55 }], { duration: 220, easing: E.out });
      fill.animate([{ width: cw }, { width: '0px' }], { duration: 220, easing: E.out });
    };
    const complete = () => {
      done = true; btn.classList.remove('holding'); btn.classList.add('done');
      ck.animate([{ strokeDashoffset: 16 }, { strokeDashoffset: 0 }], { duration: 220, easing: E.out, fill: 'forwards' });
      const pg = page(); pg.state = 'ok'; save();
      $('#hold-l').textContent = pg.type === 'draft' ? '확정됨' : '확정됨 · 저장';
      const s = $('#n-state'); if (s) { s.className = 'state ok'; s.innerHTML = I.ok + (pg.type === 'draft' ? '확정 · 제출 전' : '확정'); anim(s, [{ transform: 'scale(.85)' }, { transform: 'scale(1)' }], { duration: 490, easing: E.snap }); }
      $$('.prov').forEach(p => anim(p, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' }));
      const tx = $('#confirm .tx'); if (tx) tx.innerHTML = pg.type === 'draft' ? '<b>확정 · 제출 전</b>제출은 LMS에서 직접 해요.' : `<b>확정했어요 · 초안 #${pg.hash}</b>이제부터 고치는 건 내 수정으로 남아요.`;
      if (pg.type === 'study') App.today?.draftConfirmed();
      App.panel.log(`노트 ‘${pg.title}’ · 학생이 확정 (초안 #${pg.hash})`);
      toast(pg.type === 'draft' ? '초안을 확정했어요 · 제출은 LMS에서 직접' : '확인하고 저장했어요 · 확정', { mono: '#' + pg.hash });
      setTimeout(() => $$('#npage-tree a[data-page]').length, 0);
      const tr = $('.ntree'); if (tr) { tr.innerHTML = treeHTML(); bind(); }
    };
    btn.addEventListener('pointerdown', start); btn.addEventListener('pointerup', cancel); btn.addEventListener('pointerleave', cancel); btn.addEventListener('pointercancel', cancel);
    btn.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) start(e); });
    btn.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') cancel(); });
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  function openPage(id) {
    if (!P[id]) return; cur = id;
    const go = () => { render(); $('.npage-wrap')?.scrollIntoView?.({ block: 'start' }); };
    if (document.startViewTransition && !reduced()) document.startViewTransition(go); else go();
    const u = new URL(location); u.searchParams.set('page', id); history.replaceState(null, '', u);
  }
  N.newPage = () => { const id = 'n' + Date.now(); P[id] = { id, type: 'memo', course: 'econ', icon: '·', title: '제목 없음', blocks: [{ id: bid(), t: 'p', text: '', by: 'me' }] }; save(); openPage(id); setTimeout(() => { const t = $('#n-title'); t.focus(); document.getSelection().selectAllChildren(t); }, 300); };
  N.receiveFromToday = (x) => { if (!P) load(); const nb = { id: bid(), t: 'clip', text: x.body, src: x.src, by: 'agent', from: x.id }; const arr = P.w8.blocks; arr.splice(arr.length - 1, 0, nb); save(); if (App.view === 'notes' && cur === 'w8') render(); };
  N.undoFromToday = (x) => { P.w8.blocks = P.w8.blocks.filter(b => b.from !== x.id); save(); if (cur === 'w8' && $('#npage')) render(); };
  App.inits.notes = () => { load(); if (params.get('page') && P[params.get('page')]) cur = params.get('page'); render(); };
  App.onShow.notes = () => { if (P && $('#npage')) render(); };
})();
