/* 노트 — block pages (Notion-like): slash menu, to-dos, callout, transcript segment, math, LMS clip, AI block written in place,
   ghost suggestions (↵ / Esc), drag handles, autosave. 복습 노트 = a note TYPE with a locked study template + hold-to-confirm (M9). */
(function () {
  'use strict';
  const L = window.LMS, { $, $$, h, icon } = L;
  const KEY = 'notes:v2';
  const SEED_BLOCKS = [
    { id: 'b1', t: 'h2', text: '오늘 핵심' },
    { id: 'b2', t: 'p', text: '가격이 1% 오를 때 수요량이 몇 % 줄어드는지가 가격탄력성이다. 기말에는 계산 문제로 나온다고 했다.' },
    { id: 'b3', t: 'seg', tc: '31:05', end: '32:40', lines: ['이거 기말에 계산 문제로 하나 나갑니다.', '중점 공식은 꼭 외워 오세요. 분모 분자 헷갈리면 안 돼요.'], src: ['8주차 강의 영상', '31:05–32:40', '전사'] },
    { id: 'b4', t: 'math' },
    { id: 'b5', t: 'todo', text: '탄력성 공식 손으로 두 번 써 보기', done: false },
    { id: 'b6', t: 'todo', text: '31:05 구간 다시 듣기', done: true },
    { id: 'b7', t: 'callout', text: '퀴즈 3 · 12/4(금) 18:00까지 · 10문항 중 계산 2개. 제출은 LMS에서 직접.' },
    { id: 'b8', t: 'clip', title: '퀴즈 3 범위: 8주차 탄력성까지', quote: '퀴즈 3은 <mark>12월 4일(금) 18시까지</mark> 응시하시기 바랍니다. 범위는 8주차 탄력성까지입니다.', src: ['LMS 공지', '경제학 기초', '12/01 09:00', 'rev 1'] },
    { id: 'b9', t: 'toggle', text: '탄력적 vs 비탄력적', body: '|εd| > 1 이면 탄력적: 가격을 올리면 총수입이 줄어요. |εd| < 1 이면 비탄력적: 가격을 올리면 총수입이 늘어요.', open: false },
    { id: 'b10', t: 'book', text: '교재 p.142 · 가격탄력성 공식', speech: '교수 발언 31:05 “분모 분자 헷갈리면 안 돼요”', mat: '교재 본문 “수요의 가격탄력성은 …”' },
    { id: 'b11', t: 'ai', text: '31:05 구간에서 교수님이 “기말에 계산 문제”라고 직접 말했어요. 퀴즈 3 범위(8주차)와 겹치니 공식 계산을 먼저 연습해 두면 좋아요.', ev: ['b3', 'b8', 'b10'], ghost: false },
    { id: 'b12', t: 'page', title: '8주차 복습 노트', sub: '복습 노트 · 초안 · 해시 #a41c · 근거 3' },
    { id: 'b13', t: 'embed' },
    { id: 'b14', t: 'p', text: '' },
  ];
  let N = L.store.get(KEY, null);
  if (!N || L.q.get('note') === 'reset') N = { blocks: SEED_BLOCKS, saved: '09:12', ver: 3, studyDone: false, reads: {} };
  const save = () => { L.store.set(KEY, N); const s = $('#saveSt', root); if (s) { s.textContent = '저장됨 · 방금'; L.anim(s, [{ opacity: 0.3 }, { opacity: 1 }], { duration: 300, fill: 'none' }); } };
  let root, page = 'elastic';

  const SLASH = [
    ['p', 'text', '텍스트', '그냥 쓰기'], ['h1', 'h', '제목 1', '#'], ['h2', 'h', '제목 2', '##'], ['h3', 'h', '제목 3', '###'], ['todo', 'todo', '할 일', '[]'],
    ['toggle', 'toggle', '토글', '>'], ['callout', 'callout', '콜아웃', ''], ['quote', 'quote', '인용', '"'], ['hr', 'div', '구분선', '---'], ['math', 'math', '수식', '$$'],
    ['clip', 'note', 'LMS 클립', '원문 줄 포함'], ['seg', 'film', '전사 구간', '타임코드'], ['book', 'book', '교재 위치', '오프라인 맵핑'], ['ai', 'orb', 'AI 블록', 'Space'], ['embed', 'board', '보드 임베드', ''],
  ];

  /* ---------------- block templates ---------------- */
  function blockTpl(b) {
    const handle = `<button class="bh" draggable="false" aria-label="블록 옮기기" title="끌어서 옮기기 · 클릭해서 메뉴">${icon('grip')}</button>`;
    const ce = (cls, txt, ph) => `<div class="${cls}" contenteditable="true" data-ph="${ph || ''}">${txt || ''}</div>`;
    let inner = '';
    switch (b.t) {
      case 'h1': inner = ce('bt h1', b.text, '제목 1'); break;
      case 'h2': inner = ce('bt h2', b.text, '제목 2'); break;
      case 'h3': inner = ce('bt h3', b.text, '제목 3'); break;
      case 'p': inner = ce('bt p', b.text, '‘/’ 로 블록 · 빈 줄에서 Space로 에이전트'); break;
      case 'quote': inner = `<div class="bq">${ce('bt p', b.text, '인용')}</div>`; break;
      case 'hr': inner = '<hr class="bhr">'; break;
      case 'todo': inner = `<label class="btodo ${b.done ? 'done' : ''}"><input type="checkbox" ${b.done ? 'checked' : ''} class="sr"><span class="box">${icon('check', 's')}</span></label>${ce('bt p', b.text, '할 일')}`; break;
      case 'toggle': inner = `<div class="btg ${b.open ? 'open' : ''}"><button class="tg-b" aria-expanded="${!!b.open}">${icon('toggle', 's')}</button>${ce('bt p tg-t', b.text, '토글')}<div class="tg-body">${ce('bt p', b.body, '안쪽 내용')}</div></div>`; break;
      case 'callout': inner = `<div class="bcall"><span class="bc-i">${icon('clock')}</span>${ce('bt p', b.text, '콜아웃')}<span class="src"><span class="src-k">원문</span>LMS 공지 · 12/01 09:00 · rev 1</span></div>`; break;
      case 'math': inner = `<div class="bmath" aria-label="가격탄력성 공식"><span class="mv">ε<sub>d</sub></span> <span class="eq">=</span> <span class="frac"><span>ΔQ / Q</span><span>ΔP / P</span></span> <span class="eq">=</span> <span class="frac"><span>수요량 변화율</span><span>가격 변화율</span></span></div>`; break;
      case 'clip': inner = `<div class="bclip" data-ev="b8"><span class="wc-k">${icon('note', 's')}LMS 클립 · 공지<span class="sw c-mint"></span>경제학 기초</span><b class="t-title">${b.title}</b><div class="quote">${b.quote}</div>${L.srcLine(b.src)}</div>`; break;
      case 'seg': inner = `<div class="bseg" data-ev="b3"><div class="sg-frame"><svg viewBox="0 0 120 64"><path d="M14 10 V54 H110"/><path d="M22 16 C40 30 64 44 104 50"/></svg><button class="sg-play" aria-label="31:05부터 재생">${icon('play')}</button><span class="sg-bar"><i></i></span></div>
        <div class="sg-tx"><span class="wc-k">${icon('film', 's')}전사 구간 · <span class="num">${b.tc}–${b.end}</span></span>${b.lines.map((l, i) => `<p class="sg-l ${i === 0 ? 'cur' : ''}"><button class="tc num">${i === 0 ? b.tc : '31:22'}</button>${l}</p>`).join('')}${L.srcLine(b.src)}</div></div>`; break;
      case 'book': inner = `<div class="bbook" data-ev="b10"><span class="wc-k">${icon('book', 's')}교재 위치 · 오프라인 맵핑</span><b class="t-title">${b.text}</b><div class="bk-row"><span class="bk-tag sp">교수 발언</span>${b.speech}</div><div class="bk-row"><span class="bk-tag mt">교재 자료</span>${b.mat}</div></div>`; break;
      case 'ai': inner = `<div class="bai ${b.ghost ? 'ghost' : ''}"><div class="ai-h"><span class="drv ${b.ghost ? 'ghost' : ''}"><span class="orb-s"></span>파생 · <button class="ev-b" data-ev="${(b.ev || []).join(',')}">근거 ${(b.ev || []).length}</button></span><span class="t-cap muted">${b.ghost ? '제안 · ↵ 수락 · Esc 거절' : '에이전트 요약 · 09:12 수락함'}</span></div><div class="ai-t">${b.text}</div>${b.ghost ? '<div class="ai-act"><button class="btn sm volt" data-ai="ok">수락 <kbd>↵</kbd></button><button class="btn sm quiet" data-ai="no">거절 <kbd>Esc</kbd></button><button class="btn sm quiet" data-ai="re">다시</button></div>' : ''}</div>`; break;
      case 'page': inner = `<button class="bpage" data-open="study" style="view-transition-name: note-card"><span class="bp-ic">${icon('note')}</span><span class="bp-t"><b style="view-transition-name: note-title">${b.title}</b><small>${b.sub}</small></span><span class="chip st-draft">초안 · 확인 필요</span><span class="lnk">페이지로 펼치기 ${icon('chev', 's')}</span></button>`; break;
      case 'embed': inner = `<a class="bembed" href="?view=board" data-go="board"><span class="mini-board big" aria-hidden="true"><i class="mb-f"></i><i class="mb-c a"></i><i class="mb-c b"></i><i class="mb-s"></i><i class="mb-s s2"></i><svg viewBox="0 0 200 110"><path d="M70 40 C100 40 104 70 132 70"/></svg></span><span><b class="t-title">기말 지도</b><small class="t-cap muted">보드 임베드 · 카드 8 · 화살표 1</small></span><span class="lnk">보드 열기 ${icon('chev', 's')}</span></a>`; break;
      default: inner = ce('bt p', b.text);
    }
    return `<div class="blk b-${b.t}" data-id="${b.id}">${handle}<div class="bin">${inner}</div></div>`;
  }

  /* ---------------- mount ---------------- */
  const view = {
    mount(el) {
      root = el;
      root.innerHTML = `<div class="notes" id="notes">
        <aside class="ntree" id="ntree" aria-label="노트 목록">
          <div class="nt-h"><b class="t-ui">노트</b><button class="btn sm quiet icon" id="newNote" aria-label="새 노트">${icon('plus')}</button></div>
          <button class="nt-smart" data-open="study">${icon('retry', 's')}복습 <span class="chip st-draft">1 초안</span></button>
          <div class="nt-g">내 노트</div>
          <button class="nt-i" data-open="memo">${icon('note', 's')}퀴즈 3 메모</button>
          ${L.COURSES.map((c) => `<details class="nt-f" ${c.id === 'econ' ? 'open' : ''}><summary><span class="sw c-${c.color}"></span>${c.name}</summary>
            ${c.id === 'econ' ? `<button class="nt-i" data-open="study">${icon('retry', 's')}8주차 복습 노트<span class="dot-d"></span></button><button class="nt-i" data-open="elastic">${icon('note', 's')}8주차 · 탄력성</button><button class="nt-i">${icon('note', 's')}7주차 · 수요와 공급</button>` : `<span class="nt-e">복습 · 강의 노트 · 메모</span>`}</details>`).join('')}
        </aside>
        <div class="npage" id="npage"></div>
      </div>`;
      root.addEventListener('click', onClick);
      root.addEventListener('input', onInput);
      root.addEventListener('keydown', onKeyDown);
      root.addEventListener('change', onChange);
      root.addEventListener('pointerover', onEvHover);
      root.addEventListener('pointerout', onEvHover);
      root.addEventListener('pointerdown', onHandleDown);
      open(L.q.get('note') === 'study' ? 'study' : 'elastic', true);
      ghostHint();
    },
    enter() {
      const want = L.q.get('note') === 'study' ? 'study' : L.q.get('note') === 'new' ? 'new' : null;
      if (want === 'new') newNote(); else if (want && want !== page) open(want);
      mergeSent();
    },
    open: (p) => open(p),
  };
  L.views.notes = view;
  L.notes = { aiBlock: () => aiBlock() };

  function open(p, instant) {
    const go = () => { page = p; $('#npage', root).innerHTML = p === 'study' ? studyTpl() : pageTpl(); $$('.nt-i, .nt-smart', root).forEach((b) => b.classList.toggle('on', b.dataset.open === p)); if (p === 'study') bindStudy(); if (!instant) window.scrollTo(0, 0); };
    if (instant || !document.startViewTransition || L.reduced()) { go(); if (!instant) L.anim($('#npage', root), [{ opacity: 0 }, { opacity: 1 }], { duration: 120, fill: 'none' }); return; }
    // M5: the note card morphs into the study page (element names: note-card, note-title); return runs at 70 %
    document.documentElement.classList.toggle('vt-back', p !== 'study');
    const vt = document.startViewTransition(go);
    vt.finished.finally(() => document.documentElement.classList.remove('vt-back'));
  }
  function pageTpl() {
    return `<article class="ndoc">
      <div class="ncover c-mint"><span class="nc-pat"></span><button class="btn sm ghost nc-btn">커버 바꾸기</button></div>
      <div class="nhead"><span class="nicon t-num-m" aria-hidden="true">8</span>
        <h1 class="t-page" contenteditable="true" id="ntitle">8주차 · 탄력성</h1>
        <div class="nprops"><span class="np"><span class="k">과목</span><span class="chip"><span class="sw c-mint"></span>경제학 기초</span></span><span class="np"><span class="k">주차</span><b class="num">8</b></span><span class="np"><span class="k">종류</span>강의 노트</span><span class="np"><span class="k">근거</span><b class="num">3</b></span><span class="np save"><span class="k">${icon('done', 's')}</span><span id="saveSt">저장됨 · ${N.saved}</span><button class="lnk" id="verBtn">버전 ${N.ver}</button></span></div>
      </div>
      <div class="ngrid"><div class="blocks" id="blocks">${N.blocks.map(blockTpl).join('')}</div>
        <aside class="nmargin"><div class="mnote"><span class="av">하</span><div><b>하린</b><span class="t-cap muted">09:12</span><p>31:05 구간 퀴즈에 그대로 나올 듯. 계산 두 번!</p></div></div>
          <div class="mnote ag"><span class="orb-s"></span><div><b>에이전트</b><span class="t-cap muted">제안</span><p>교재 p.142 예제 3번이 같은 공식이에요. <button class="lnk" data-act="ex">블록으로 넣기</button></p></div></div></aside></div>
    </article>`;
  }
  function mergeSent() { // items sent from 오늘 with N arrive as LMS clips at the end of the page
    if (page !== 'elastic') return;
    const sent = L.store.get('notes:sent', []), have = new Set(N.blocks.map((b) => b.from).filter(Boolean));
    const add = sent.filter((id) => !have.has(id)); if (!add.length) return;
    add.forEach((id) => { const it = L.ITEMS.concat(L.RESUMED_ITEMS).find((x) => x.id === id); if (!it) return; const b = { id: 'c' + id, from: id, t: 'clip', title: it.title, quote: it.quote, src: it.src }; N.blocks.splice(N.blocks.length - 1, 0, b); const last = $$('.blk', root).pop(); last.insertAdjacentHTML('beforebegin', blockTpl(b)); L.anim(last.previousElementSibling, [{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], { duration: 350, easing: L.E.settle }); });
    save(); L.toast(`오늘에서 보낸 클립 ${add.length}개가 노트 끝에 붙었어요`);
  }

  /* ---------------- block editing ---------------- */
  const blk = (el) => el.closest('.blk');
  const data = (el) => N.blocks.find((b) => b.id === blk(el).dataset.id);
  let saveT;
  function onInput(e) {
    const t = e.target; if (!t.matches('[contenteditable]')) return;
    if (t.id === 'ntitle') return;
    const b = data(t); if (!b) return;
    if (t.classList.contains('tg-t') || b.t !== 'toggle') b.text = t.innerText; else b.body = t.innerText;
    const txt = t.innerText;
    if (txt === '/' || (txt.startsWith('/') && slashOpen)) openSlash(t, txt.slice(1)); else closeSlash();
    clearTimeout(saveT); $('#saveSt', root) && ($('#saveSt', root).textContent = '저장 중…'); saveT = setTimeout(save, 600);
  }
  function onKeyDown(e) {
    const t = e.target;
    if (slashOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); slashSel = (slashSel + (e.key === 'ArrowDown' ? 1 : -1) + slashItems.length) % slashItems.length; paintSlash(); return; }
      if (e.key === 'Enter') { e.preventDefault(); pickSlash(slashItems[slashSel]); return; }
      if (e.key === 'Escape') { e.preventDefault(); closeSlash(); return; }
    }
    const ghost = $('.bai.ghost', root);
    if (ghost && !t.closest('[contenteditable]')) { if (e.key === 'Enter') { e.preventDefault(); aiAccept(ghost); return; } if (e.key === 'Escape') { e.preventDefault(); aiReject(ghost); return; } }
    if (!t.matches('[contenteditable]') || t.id === 'ntitle') return;
    const sg = $('.ghost-tx', t);
    if (sg && (e.key === 'Tab' || e.key === 'Enter') && !e.shiftKey) { e.preventDefault(); sg.replaceWith(document.createTextNode(sg.textContent)); data(t).text = t.innerText; save(); L.toast('제안을 받아 썼어요 · 내 문장이 돼요', { ms: 1800 }); return; }
    if (sg && e.key === 'Escape') { e.preventDefault(); sg.remove(); return; }
    if (e.key === ' ' && t.innerText.trim() === '' && data(t).t === 'p') { e.preventDefault(); aiBlock(blk(t)); return; }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const b = data(t), i = N.blocks.indexOf(b);
      const nb = { id: 'b' + Date.now(), t: b.t === 'todo' ? 'todo' : 'p', text: '' };
      N.blocks.splice(i + 1, 0, nb);
      blk(t).insertAdjacentHTML('afterend', blockTpl(nb));
      const ne = blk(t).nextElementSibling; L.anim(ne, [{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 180, fill: 'none' });
      ne.querySelector('[contenteditable]').focus(); save();
    }
    if (e.key === 'Backspace' && t.innerText === '' && N.blocks.length > 1) {
      e.preventDefault(); const b = data(t), i = N.blocks.indexOf(b); const prev = blk(t).previousElementSibling;
      N.blocks.splice(i, 1); blk(t).remove(); save();
      const pe = prev && prev.querySelector('[contenteditable]'); if (pe) { pe.focus(); document.getSelection().collapse(pe, pe.childNodes.length); }
    }
  }
  function onChange(e) {
    const cb = e.target.closest('.btodo input'); if (!cb) return;
    const b = data(cb); b.done = cb.checked; const lab = cb.closest('.btodo'); lab.classList.toggle('done', b.done);
    if (b.done) L.anim(lab.querySelector('.box'), [{ transform: 'scale(.82)' }, { transform: 'none' }], { duration: 510, easing: L.E.success, fill: 'none' });
    save();
  }
  function onClick(e) {
    const b = e.target.closest('button, [data-open]'); if (!b) return;
    if (b.dataset.open) { if (b.dataset.open === 'memo') { L.toast('「퀴즈 3 메모」는 이 시안에서 비어 있어요'); return; } return open(b.dataset.open); }
    if (b.id === 'newNote') return newNote();
    if (b.classList.contains('tg-b')) { const tg = b.closest('.btg'); const d = data(b); d.open = !d.open; tg.classList.toggle('open', d.open); b.setAttribute('aria-expanded', d.open); const body = tg.querySelector('.tg-body'); if (d.open) L.anim(body, [{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 200, fill: 'none' }); save(); return; }
    if (b.dataset.ai) { const g = b.closest('.bai'); if (b.dataset.ai === 'ok') aiAccept(g); else if (b.dataset.ai === 'no') aiReject(g); else { aiReject(g, true); aiBlock(blk(g)); } return; }
    if (b.classList.contains('sg-play')) return playSeg(b.closest('.bseg'));
    if (b.classList.contains('slash-i')) return pickSlash(slashItems[+b.dataset.i]);
    if (b.id === 'verBtn') return L.toast(`버전 ${N.ver} · 09:12 하린 · 09:02 에이전트 클립 추가 · 어제 23:40 하린`, { ms: 3600 });
    if (b.dataset.act === 'ex') { const i = N.blocks.findIndex((x) => x.t === 'book'); const nb = { id: 'b' + Date.now(), t: 'p', text: '예제 3: 가격 5% 인상 → 수요량 10% 감소 → εd = 2 (탄력적)' }; N.blocks.splice(i + 1, 0, nb); $(`.blk[data-id="${N.blocks[i].id}"]`, root).insertAdjacentHTML('afterend', blockTpl(nb)); save(); L.anim($(`.blk[data-id="${nb.id}"]`, root), [{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 280 }); return; }
    if (b.classList.contains('nc-btn')) { const c = $('.ncover', root); const cs = ['c-mint', 'c-lilac', 'c-sky', 'c-peach', 'c-lemon', 'c-rose']; const i = cs.findIndex((x) => c.classList.contains(x)); c.classList.remove(cs[i]); c.classList.add(cs[(i + 1) % cs.length]); return; }
  }
  function newNote() {
    page = 'new';
    $('#npage', root).innerHTML = `<article class="ndoc"><div class="ncover c-lilac"><span class="nc-pat"></span></div><div class="nhead"><span class="nicon t-num-m">+</span><h1 class="t-page" contenteditable="true" data-ph="제목 없음"></h1><div class="nprops"><span class="np"><span class="k">종류</span>메모</span><span class="np save"><span id="saveSt">새 노트 · 저장 전</span></span></div></div><div class="ngrid"><div class="blocks" id="blocks">${blockTpl({ id: 'nb1', t: 'p', text: '' })}</div></div></article>`;
    N.blocks.push(); // separate doc not persisted in the trial
    setTimeout(() => { const t = $('.t-page', root); t.focus(); }, 60);
  }

  /* slash menu */
  let slashOpen = false, slashSel = 0, slashItems = [], slashFor = null;
  function openSlash(t, q) {
    slashFor = t; slashItems = SLASH.filter((s) => !q || s[2].includes(q) || s[0].startsWith(q));
    if (!slashItems.length) return closeSlash();
    let m = $('#slash', root);
    const fresh = !m;
    if (!m) { m = h('<div class="slash" id="slash" role="listbox"></div>'); $('#npage', root).appendChild(m); }
    slashOpen = true; slashSel = Math.min(slashSel, slashItems.length - 1);
    paintSlash();
    const r = t.getBoundingClientRect(), pr = $('#npage', root).getBoundingClientRect();
    m.style.left = r.left - pr.left + 'px'; m.style.top = r.bottom - pr.top + 6 + 'px';
    if (fresh) L.anim(m, [{ opacity: 0, transform: 'translateY(-4px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 150, easing: L.E.sheet, fill: 'none' });
  }
  function paintSlash() {
    const m = $('#slash', root); if (!m) return;
    m.innerHTML = `<div class="sl-g">기본 블록 · LMS · 에이전트</div>` + slashItems.map((s, i) => `<button class="slash-i ${i === slashSel ? 'on' : ''}" data-i="${i}"><span class="tile ${s[0] === 'ai' ? 'volt' : ''}">${s[1] === 'orb' ? '<span class="orb-s"></span>' : icon(s[1])}</span><span>${s[2]}</span><span class="t-cap muted">${s[3]}</span></button>`).join('');
    const on = m.querySelector('.on'); on && on.scrollIntoView({ block: 'nearest' });
  }
  function closeSlash() { slashOpen = false; slashSel = 0; const m = $('#slash', root); if (m) m.remove(); }
  function pickSlash(s) {
    if (!s || !slashFor) return;
    const b = data(slashFor), el0 = blk(slashFor);
    closeSlash();
    if (s[0] === 'ai') { b.text = ''; slashFor.innerText = ''; aiBlock(el0); return; }
    const nb = { id: b.id, t: s[0], text: '' };
    if (s[0] === 'clip') Object.assign(nb, SEED_BLOCKS.find((x) => x.t === 'clip'), { id: b.id });
    if (s[0] === 'seg') Object.assign(nb, SEED_BLOCKS.find((x) => x.t === 'seg'), { id: b.id });
    if (s[0] === 'book') Object.assign(nb, SEED_BLOCKS.find((x) => x.t === 'book'), { id: b.id });
    if (s[0] === 'toggle') nb.body = '';
    N.blocks[N.blocks.indexOf(b)] = nb;
    const ne = h(blockTpl(nb)); el0.replaceWith(ne);
    L.anim(ne, [{ opacity: 0, transform: 'scale(.99)' }, { opacity: 1, transform: 'none' }], { duration: 180, fill: 'none' });
    const c = ne.querySelector('[contenteditable]'); c && c.focus();
    save();
  }

  /* AI block written in place: thinking → streamed words → ghost (↵ accept / Esc reject) */
  async function aiBlock(afterEl) {
    if (page !== 'elastic') open('elastic', true);
    const blocks = $('#blocks', root);
    const anchor = afterEl || $$('.blk', blocks).pop();
    const ab = { id: 'ai' + Date.now(), t: 'ai', text: '', ev: ['b3', 'b8'], ghost: true };
    const i = afterEl ? N.blocks.findIndex((b) => b.id === afterEl.dataset.id) : N.blocks.length - 1;
    const wasEmpty = afterEl && data(afterEl.querySelector('[contenteditable]') || afterEl) && !data(afterEl).text;
    if (wasEmpty) N.blocks[i] = ab; else N.blocks.splice(i + 1, 0, ab);
    const ne = h(`<div class="blk b-ai" data-id="${ab.id}"><button class="bh">${icon('grip')}</button><div class="bin"><div class="bai ghost"><div class="ai-h"><span class="think working"><span class="orb-s"></span><span class="lbl">8주차 전사 읽는 중</span></span></div><div class="ai-t"></div></div></div></div>`);
    if (wasEmpty) anchor.replaceWith(ne); else anchor.after(ne);
    ne.scrollIntoView({ block: 'center', behavior: L.reduced() ? 'auto' : 'smooth' });
    L.anim(ne, [{ opacity: 0, clipPath: 'inset(0 0 100% 0)' }, { opacity: 1, clipPath: 'inset(0 0 0 0)' }], { duration: 260, fill: 'none' });
    L.think('8주차 전사 읽는 중');
    await L.wait(L.reduced() ? 100 : 900);
    $('.lbl', ne).textContent = '요약 쓰는 중'; L.think('요약 쓰는 중');
    const text = '요약 · 8주차의 핵심은 가격탄력성 계산이에요. 교수님은 31:05에서 “기말에 계산 문제로 하나 나간다”고 했고, 퀴즈 3 공지(rev 1)도 범위를 8주차로 잡았어요. 공식 εd = (ΔQ/Q) ÷ (ΔP/P)를 먼저 손으로 풀어 보세요.';
    ab.text = text;
    const out = $('.ai-t', ne);
    if (L.reduced()) out.textContent = text;
    else {
      for (const w of text.split(' ')) { const s = document.createElement('span'); s.textContent = w + ' '; s.style.opacity = 0; out.appendChild(s); s.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, fill: 'forwards' }); await L.wait(22); }
    }
    const fresh = h(blockTpl(ab)); ne.replaceWith(fresh);
    L.anim(fresh.querySelector('.ai-act'), [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 280, fill: 'none' });
    L.think('요약 준비됨 · 확인 필요', false);
    fresh.querySelector('[data-ai="ok"]').focus({ preventScroll: true });
    save();
  }
  function aiAccept(g) {
    const b = data(g); b.ghost = false; const fresh = h(blockTpl(b)); blk(g).replaceWith(fresh);
    L.anim(fresh.querySelector('.bai'), [{ boxShadow: '0 0 0 3px var(--volt)' }, { boxShadow: '0 0 0 0 transparent' }], { duration: 700, fill: 'none' });
    save(); L.toast('수락함 · 파생 블록으로 남아요', { action: '되돌리기', key: '⌘Z', orb: true, onAction: () => aiReject($(`.blk[data-id="${b.id}"] .bai`, root), true) });
  }
  function aiReject(g, silent) {
    if (!g) return; const el0 = blk(g), b = data(g); N.blocks.splice(N.blocks.indexOf(b), 1);
    const a = L.anim(el0, [{ opacity: 1 }, { opacity: 0, transform: 'translateX(8px)' }], { duration: 200, easing: L.E.in });
    (a ? a.finished : Promise.resolve()).then(() => el0.remove()); save();
    if (!silent) L.toast('제안을 버렸어요 · 내 노트는 그대로예요');
  }
  // hovering 근거 highlights the source blocks
  function onEvHover(e) {
    const b = e.target.closest('.ev-b'); if (!b) return;
    const on = e.type === 'pointerover';
    b.dataset.ev.split(',').forEach((id) => { const t = $(`.blk[data-id="${id}"]`, root); t && t.classList.toggle('ev-hi', on); });
  }
  function playSeg(seg) {
    const bar = seg.querySelector('.sg-bar i'), btn = seg.querySelector('.sg-play');
    if (seg.classList.toggle('playing')) {
      btn.innerHTML = icon('pause');
      const a = bar.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 9500, easing: 'linear', fill: 'forwards' });
      const ls = $$('.sg-l', seg); setTimeout(() => { ls.forEach((l, i) => l.classList.toggle('cur', i === 1)); }, 3000);
      a.onfinish = () => { seg.classList.remove('playing'); btn.innerHTML = icon('play'); };
      seg._a = a;
    } else { seg._a && seg._a.pause(); btn.innerHTML = icon('play'); }
  }
  // ⋮⋮ drag to reorder (FLIP)
  function onHandleDown(e) {
    const hd = e.target.closest('.bh'); if (!hd) return;
    e.preventDefault();
    const el0 = blk(hd), list = $('#blocks', root), y0 = e.clientY; let moved = false;
    el0.classList.add('dragging');
    const mv = (ev) => {
      const dy = ev.clientY - y0; if (Math.abs(dy) > 3) moved = true;
      el0.style.transform = `translateY(${dy}px) rotate(${Math.max(-1.5, Math.min(1.5, dy * 0.01))}deg)`;
      const others = $$('.blk', list).filter((x) => x !== el0);
      const tgt = others.find((x) => { const r = x.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
      const cur = el0.nextElementSibling;
      if (tgt !== cur) { const before = el0.getBoundingClientRect().top; L.flip(others, () => { if (tgt) list.insertBefore(el0, tgt); else list.appendChild(el0); }, { dur: 200 }); const after = el0.getBoundingClientRect().top; el0.style.transform = `translateY(${dy - (after - before) + (after - before)}px)`; }
    };
    const up = () => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
      el0.classList.remove('dragging'); const from = el0.style.transform; el0.style.transform = '';
      if (moved) { L.anim(el0, [{ transform: from }, { transform: 'none' }], { duration: 280, easing: L.E.settle, fill: 'none' }); N.blocks = $$('.blk', list).map((x) => N.blocks.find((b) => b.id === x.dataset.id)).filter(Boolean); save(); }
      else { L.toast('블록 메뉴: 위·아래로 끌어서 옮기기 · / 로 바꾸기', { ms: 2200 }); }
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  }

  /* ---------------- 복습 노트 (locked study template) ---------------- */
  const UNITS = [
    { id: 'u1', t: '가격탄력성이란', loc: '강의 08:10–14:30 · 교재 p.140', pre: '가격이 오르면 수요량은 “얼마나” 줄까?', body: ['가격탄력성은 가격이 1% 변할 때 수요량이 몇 % 변하는지를 나타내요.', '같은 가격 인상이라도 소금과 여행 상품은 수요량이 줄어드는 정도가 달라요.'], quote: ['14:02', '“퍼센트로 보는 게 핵심이에요. 단위가 달라도 비교할 수 있으니까.”'], sum: '탄력성 = 수요량 변화율 ÷ 가격 변화율.', q: '단위(원, 개)가 달라도 탄력성을 비교할 수 있는 이유는?', a: '둘 다 변화율(%)로 나누기 때문에 단위가 사라져요.' },
    { id: 'u2', t: '계산 — 기말 언급', loc: '강의 31:05–32:40 · 교재 p.142', pre: '가격 10% 인상, 수요량 20% 감소면 εd는?', body: ['εd = (ΔQ/Q) ÷ (ΔP/P). 부호는 보통 절댓값으로 봐요.', '교수님이 이 구간에서 시험을 직접 언급했어요.'], quote: ['31:05', '“이거 기말에 계산 문제로 하나 나갑니다. 중점 공식은 꼭 외워 오세요.”'], sum: '20% ÷ 10% = 2 → 탄력적.', q: '가격 5% 인상에 수요량 2% 감소면?', a: '2 ÷ 5 = 0.4 → 비탄력적.' },
    { id: 'u3', t: '탄력성과 총수입', loc: '강의 36:40–41:15', pre: '가격을 올리면 매출은 늘까 줄까?', body: ['탄력적이면 가격을 올릴 때 총수입이 줄고, 비탄력적이면 늘어요.'], quote: ['38:20', '“기업이 가격을 올릴지 말지는 결국 이 숫자를 보는 거예요.”'], sum: '|εd| > 1: 가격↑ 총수입↓ · |εd| < 1: 가격↑ 총수입↑', q: '비탄력적 재화의 가격을 올리면 총수입은?', a: '늘어요.' },
    { id: 'u4', t: '곡선 위 이동 vs 곡선 이동', loc: '강의 25:12–27:30', pre: '소득이 오르면 수요곡선은?', body: ['가격 변화는 곡선 위의 이동, 소득·선호 변화는 곡선 자체의 이동이에요.'], quote: ['25:40', '“여기서 매년 절반이 틀립니다.”'], sum: '가격 → 곡선 위 이동 · 그 밖의 요인 → 곡선 이동', q: '선호가 바뀌면 어느 쪽?', a: '곡선 자체가 이동해요.' },
  ];
  function studyTpl() {
    const reads = N.reads || {}, done = Object.values(reads).filter(Boolean).length;
    const confirmed = N.studyDone;
    return `<article class="study ${confirmed ? 'confirmed' : ''}" style="view-transition-name: note-card">
      <header class="st-head">
        <div><span class="wc-k">${icon('retry', 's')}복습 노트<span class="sw c-mint"></span>경제학 기초 · 8주차</span><h1 class="t-page" style="view-transition-name: note-title">8주차 복습 노트</h1>
          <div class="nprops"><span class="np"><span class="k">상태</span><span class="chip ${confirmed ? 'st-ok' : 'st-draft'}" id="stState">${confirmed ? '확정 · 해시 #a41c' : '초안 · 해시 #a41c'}</span></span><span class="np"><span class="k">진도</span><b class="num" id="stProg">읽음 ${done}/4</b></span><span class="np"><span class="drv"><span class="orb-s"></span>파생 · 근거 3</span></span></div></div>
        <div class="st-act">${confirmed ? `<span class="chip st-ok">${icon('check', 's')}확정됨</span>` : `<button class="hold" id="holdBtn" aria-label="꾹 눌러 확인하고 저장 (0.9초)"><svg class="ring" viewBox="0 0 36 36"><circle cx="18" cy="18" r="15"/><circle class="fill" cx="18" cy="18" r="15"/></svg><span class="hl-t">확인하고 저장</span><small>꾹 누르기</small></button>`}
          <button class="btn sm quiet" id="shareBtn">${icon('share', 's')}공유 사본</button><button class="btn sm quiet" data-open="elastic">${icon('chev', 's')}돌아가기</button></div>
      </header>
      <p class="st-note t-label">${confirmed ? '확정했어요. 이제부터 고치는 건 내 수정본으로 남고 다시 승인할 필요는 없어요.' : '에이전트가 강의 전사와 공지에서 만든 초안이에요. 지금 보는 초안(해시 #a41c)을 확인해야 확정돼요.'}</p>
      <div class="st-grid">
        <nav class="st-toc" aria-label="목차">${UNITS.map((u, i) => `<a href="#${u.id}" data-u="${u.id}" class="${reads[u.id] ? 'read' : ''}"><span class="num">${i + 1}</span>${u.t}${reads[u.id] ? icon('check', 's') : ''}</a>`).join('')}
          <details class="st-int"><summary>무결성 · 세부</summary><p class="t-cap">청크 6 · 자기 점검 4 · 체크포인트 4<br>전사 52:10 · 공지 rev 1 · 교재 p.140–142</p></details></nav>
        <div class="st-body">${UNITS.map((u, i) => `<section class="unit" id="${u.id}">
          <div class="u-h"><span class="u-n num">${i + 1}</span><h2>${u.t}</h2><span class="src"><span class="src-k">원문</span>${u.loc}</span></div>
          <p class="u-pre"><b>읽기 전 질문</b>${u.pre}</p>
          ${u.body.map((p) => `<p class="u-p">${p}</p>`).join('')}
          <blockquote class="u-quote"><button class="tc num">${icon('play', 's')}${u.quote[0]}</button>${u.quote[1]}</blockquote>
          <p class="u-sum"><b>요약</b>${u.sum}</p>
          <div class="u-check"><button class="u-q" aria-expanded="false"><b>확인 질문</b>${u.q}<span class="u-a">${u.a}</span></button><button class="btn sm ${reads[u.id] ? 'ghost' : ''}" data-read="${u.id}">${reads[u.id] ? `${icon('check', 's')}읽었어요` : '읽음 체크'}</button></div>
        </section>`).join('')}</div>
        <aside class="st-margin"><div class="mcard"><b>시험 포인트</b><p>31:05 교수 직접 언급 → 계산 1문항</p></div><div class="mcard"><b>헷갈리는 곳</b><p>25:40 “매년 절반이 틀립니다” · 곡선 이동</p></div><div class="mcard mine"><b>내 메모</b><p contenteditable="true">계산 두 번 풀기. 예제 3번.</p></div></aside>
      </div>
    </article>`;
  }
  function bindStudy() {
    const btn = $('#holdBtn', root);
    if (btn) holdToConfirm(btn, () => {
      N.studyDone = true; save();
      const st = $('#stState', root); st.className = 'chip st-ok'; st.textContent = '확정 · 해시 #a41c';
      btn.outerHTML = `<span class="chip st-ok">${icon('check', 's')}확정됨</span>`;
      $('.st-note', root).textContent = '확정했어요. 이제부터 고치는 건 내 수정본으로 남고 다시 승인할 필요는 없어요.';
      const S = L.todayState; if (S) { S.needs = S.needs.filter((n) => n.kind !== 'draft'); $('#needsCount').textContent = S.needs.length; }
      L.toast('확정 · 지금 본 초안(#a41c)을 저장했어요', { orb: true });
    });
    $('#npage', root).onclick = (e) => {
      const r = e.target.closest('[data-read]');
      if (r) { const id = r.dataset.read; N.reads = N.reads || {}; N.reads[id] = !N.reads[id]; save(); const done = Object.values(N.reads).filter(Boolean).length; L.reel($('#stProg', root), `읽음 ${done}/4`); r.className = `btn sm ${N.reads[id] ? 'ghost' : ''}`; r.innerHTML = N.reads[id] ? `${icon('check', 's')}읽었어요` : '읽음 체크'; const a = $(`.st-toc a[data-u="${id}"]`, root); a.classList.toggle('read', N.reads[id]); if (N.reads[id]) L.anim(r, [{ transform: 'scale(.92)' }, { transform: 'none' }], { duration: 490, easing: L.E.snap, fill: 'none' }); }
      const q = e.target.closest('.u-q'); if (q) { const o = q.getAttribute('aria-expanded') !== 'true'; q.setAttribute('aria-expanded', o); }
      if (e.target.closest('#shareBtn')) L.toast('공유 사본을 만들었어요 · 진도(읽음 체크)는 따라가지 않아요', { ms: 3600 });
      const a = e.target.closest('.st-toc a'); if (a) { e.preventDefault(); $('#' + a.dataset.u, root).scrollIntoView({ behavior: L.reduced() ? 'auto' : 'smooth', block: 'start' }); }
    };
  }
  // hold-to-confirm (M9): ring fills linearly over 900 ms; early release rewinds in 220 ms
  function holdToConfirm(btn, done) {
    let a = null, fin = false;
    const fill = btn.querySelector('.fill'), C = 2 * Math.PI * 15;
    fill.style.strokeDasharray = C; fill.style.strokeDashoffset = C;
    const start = (e) => { if (fin) return; e.preventDefault(); btn.classList.add('holding'); a = fill.animate([{ strokeDashoffset: C }, { strokeDashoffset: 0 }], { duration: 900, easing: 'linear', fill: 'forwards' }); a.onfinish = () => { fin = true; btn.classList.remove('holding'); btn.classList.add('done'); done(); }; };
    const cancel = () => { if (fin || !a) return; btn.classList.remove('holding'); const cur = +getComputedStyle(fill).strokeDashoffset.replace('px', ''); a.cancel(); fill.animate([{ strokeDashoffset: cur }, { strokeDashoffset: C }], { duration: 220, easing: L.E.out }); a = null; };
    btn.addEventListener('pointerdown', start); btn.addEventListener('pointerup', cancel); btn.addEventListener('pointerleave', cancel);
    btn.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) start(e); });
    btn.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') cancel(); });
  }
  L.holdToConfirm = holdToConfirm;

  // inline ghost suggestion on the first paragraph (agent): ↵ or Tab accepts, Esc rejects
  function ghostHint() { setTimeout(() => {
    if (!root || page !== 'elastic') return;
    const p = $('.blk[data-id="b2"] [contenteditable]', root);
    if (p && !$('.ghost-tx', p)) { p.insertAdjacentHTML('beforeend', '<span class="ghost-tx" contenteditable="false"> 탄력성이 1보다 크면 ‘탄력적’이라고 해요.</span>'); L.anim($('.ghost-tx', p), [{ opacity: 0 }, { opacity: 1 }], { duration: 280, fill: 'none' }); }
  }, 700); }
})();
