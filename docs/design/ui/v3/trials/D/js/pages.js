/* 과목 (index + hub with lecture player, synced transcript, key segments), 연결 (settings: ToolAccessMap, RuleBuilder,
   usage, sessions, request log), and the showcase landing (intro). */
(function () {
  'use strict';
  const L = window.LMS, { $, $$, h, icon } = L;

  /* ================= 과목 ================= */
  const NEXT = { text: ['목 15:00', '실습 2 · 12/7(월)'], fin: ['화 12:00', '독서노트 · 마감 지남'], da: ['금 10:30', '기말 조 명단 · 12/10'], econ: ['월 10:30', '퀴즈 3 · 12/4(금) 18:00'], poem: ['목 13:30', '쪽지시험 · 날짜 후보'], write: ['목 16:30', '면담 · 변경됨'] };
  const SEGS = [
    { tc: '14:02', s: 842, t: '퍼센트로 보는 이유', why: '정의를 처음 말한 구간', line: '“퍼센트로 보는 게 핵심이에요. 단위가 달라도 비교할 수 있으니까.”' },
    { tc: '25:12', s: 1512, t: '곡선 위 이동 vs 곡선 이동', why: '“매년 절반이 틀린다”는 경고', line: '“여기서 매년 절반이 틀립니다.”' },
    { tc: '31:05', s: 1865, t: '기말 계산 문제', why: '교수가 시험을 직접 언급 · 퀴즈 3 공지와 겹침', line: '“이거 기말에 계산 문제로 하나 나갑니다.”', star: true },
    { tc: '38:20', s: 2300, t: '탄력성과 총수입', why: '공식 응용 예제', line: '“기업이 가격을 올릴지 말지는 결국 이 숫자를 보는 거예요.”' },
  ];
  const TRANS = [
    ['30:41', '자, 그럼 앞에서 본 공식을 다시 써 볼게요.'], ['30:52', '수요량 변화율을 가격 변화율로 나눈 값이에요.'], ['31:05', '이거 기말에 계산 문제로 하나 나갑니다.', 1],
    ['31:12', '중점 공식은 꼭 외워 오세요.'], ['31:22', '분모 분자 헷갈리면 안 돼요. 매년 바꿔 쓰는 사람이 있어요.', 0, '“분모 분자” ← 자동 전사 “분묘 분자” 수정 제안'], ['31:40', '예를 들어 가격이 10% 오르고 수요량이 20% 줄면?'], ['32:05', '2가 나오죠. 1보다 크니까 탄력적이에요.'], ['32:40', '이제 총수입하고 연결해 봅시다.'],
  ];
  const courses = {
    mount(el) { this.root = el; this.render(); el.addEventListener('click', (e) => this.click(e)); },
    enter() { const c = L.q.get('course'); if ((c || null) !== (this.cur || null)) this.render(); },
    render() {
      const c = L.q.get('course'); this.cur = c;
      this.root.innerHTML = c ? hubTpl(L.course(c) || L.course('econ')) : indexTpl();
      if (c) bindPlayer(this.root);
    },
    click(e) {
      const card = e.target.closest('[data-course-card]');
      if (card) { L.go('courses', { params: { course: card.dataset.courseCard } }); return; }
      const t = e.target.closest('[data-tab]');
      if (t) { $$('[data-tab]', this.root).forEach((x) => x.setAttribute('aria-selected', x === t)); $$('.tabp', this.root).forEach((p) => { p.hidden = p.dataset.p !== t.dataset.tab; }); const ind = $('.tabs-ind', this.root); ind.style.width = t.offsetWidth + 'px'; ind.style.transform = `translateX(${t.offsetLeft}px)`; return; }
      const b = e.target.closest('[data-seg-to]');
      if (b) { L.toast(b.dataset.segTo === 'board' ? '기말 지도 보드에 강의 구간 카드로 올렸어요 · 타임코드 포함' : '「8주차 · 탄력성」에 전사 구간 블록으로 넣었어요'); return; }
      if (e.target.closest('[data-act="back"]')) L.go('courses');
      if (e.target.closest('[data-act="draft"]')) L.toast('과제 초안을 노트로 만들었어요 · 제출은 LMS에서 직접', { action: '열기', onAction: () => L.go('notes') });
    },
  };
  L.views.courses = courses;
  function pipe(st) {
    const steps = ['로그인', '목록', '본문', '요약'];
    return `<span class="pipe4">${steps.map((s, i) => { const c = st.c === 'collected' || i < st.stage ? 'ok' : (st.c === 'auth' && i === 0) || (st.c === 'failed' && i === st.stage) ? (st.c === 'auth' ? 'wait' : 'bad') : 'idle'; return `<i class="p-${c}" title="${s}">${c === 'ok' ? icon('check', 's') : c === 'bad' ? icon('x', 's') : c === 'wait' ? icon('lock', 's') : ''}</i>`; }).join('')}</span>`;
  }
  function indexTpl() {
    const run = (L.todayState || { run: L.RUN }).run;
    return `<div class="pg"><header class="pg-h"><h1 class="t-page">과목</h1><span class="t-label muted">2학기 · 6과목 · 07:30 수집 기준</span></header>
      <div class="cgrid">${L.COURSES.map((c, i) => { const st = run.s[c.id]; const n = st.c === 'collected' ? (st.n ? '+' + st.n : '0') : '?'; return `<button class="ccard c-${c.color}" data-course-card="${c.id}">
        <span class="cc-num"><span class="t-num-m">${n}</span><small>${st.c === 'collected' ? '새 항목' : '모름'}</small></span>
        <span class="cc-body"><span class="cc-row"><b class="t-title">${c.name}</b>${L.stChip(st.c)}</span>
        <span class="cc-meta"><span>${icon('clock', 's')}다음 수업 <b class="num">${NEXT[c.id][0]}</b></span><span>${icon('cal', 's')}${NEXT[c.id][1]}</span></span>
        <span class="cc-row">${pipe(st)}<span class="t-cap muted">0${i + 1}</span></span></span></button>`; }).join('')}</div></div>`;
  }
  function hubTpl(c) {
    const st = (L.todayState || { run: L.RUN }).run.s[c.id];
    return `<div class="pg hub"><header class="hub-h c-${c.color}"><button class="btn sm quiet" data-act="back">${icon('chev', 's flip')}과목</button>
        <div class="hub-t"><span class="hub-sw t-num-m">${c.name.slice(0, 1)}</span><div><h1 class="t-page">${c.name}</h1><p class="t-label soft">${c.slot} · ${c.prof} · ${L.stChip(st.c)}</p></div></div></header>
      <div class="tabs hub-tabs" role="tablist"><span class="tabs-ind"></span>${['개요', '강의 영상', '공지', '과제', '수집 기록'].map((t, i) => `<button role="tab" data-tab="${i}" aria-selected="${i === 1}">${t}${i === 2 ? ' <span class="num">3</span>' : ''}</button>`).join('')}</div>
      <section class="tabp" data-p="1">
        <div class="vid-pipe">${['영상 확보', '음성', '전사 6/6', '핵심 구간 4', '공지 대조'].map((s, i) => `<span class="vp ok">${icon('check', 's')}${s}</span>${i < 4 ? '<i class="vp-a"></i>' : ''}`).join('')}<span class="t-cap muted">8주차 강의 영상 · 52:10 · 07:31 처리</span></div>
        <div class="lec">
          <div class="player" id="player">
            <div class="pl-frame"><div class="slide"><b>가격탄력성</b><span>ε<sub>d</sub> = (ΔQ/Q) ÷ (ΔP/P)</span><svg viewBox="0 0 200 110"><path d="M20 10 V100 H190"/><path d="M30 20 C70 50 110 80 180 92"/></svg></div>
              <div class="pl-ctrl"><button class="pl-pp" id="plPP" aria-label="재생">${icon('play')}</button><span class="num" id="plT">31:05</span><div class="pl-track" id="plTrack"><i class="pl-fill" id="plFill"></i>${SEGS.map((s) => `<button class="pl-mk ${s.star ? 'star' : ''}" style="left:${(s.s / 3130) * 100}%" data-seek="${s.s}" title="${s.tc} ${s.t}">${icon('star', 's')}</button>`).join('')}<i class="pl-head" id="plHead"></i></div><span class="num muted">52:10</span><button class="pl-sp">1.5×</button></div></div>
          </div>
          <div class="trans" id="trans"><div class="tr-h"><b>전사</b><span class="t-cap muted">원문 · 수정 제안은 옆에 따로</span></div>${TRANS.map(([t, x, cur, fix]) => `<button class="tr-l ${cur ? 'cur' : ''}" data-tl="${t}"><span class="num">${t}</span><span>${x}${fix ? `<small class="fix"><span class="drv ghost"><span class="orb-s"></span>제안</span>${fix}</small>` : ''}</span></button>`).join('')}</div>
        </div>
        <div class="sec-h" style="margin-top:22px"><h2 class="t-section">핵심 구간</h2><span class="t-cap muted">에이전트가 고른 이유를 함께 적어요</span></div>
        <div class="segs">${SEGS.map((s) => `<article class="segc ${s.star ? 'star' : ''}"><button class="sg-f c-${c.color}" data-seek="${s.s}"><svg viewBox="0 0 120 64"><path d="M14 10 V54 H110"/><path d="M22 16 C40 30 64 44 104 50"/></svg><span class="tcb">${icon('play', 's')}<span class="num">${s.tc}</span></span>${s.star ? '<span class="only-v">시험 언급</span>' : ''}</button>
          <b class="t-title">${s.t}</b><p class="sg-q">${s.line}</p><p class="sg-why"><span class="drv"><span class="orb-s"></span>파생</span>${s.why}</p><div class="sg-act"><button class="btn sm ghost" data-seg-to="board">${icon('board', 's')}보드에</button><button class="btn sm ghost" data-seg-to="note">${icon('note', 's')}노트에</button></div></article>`).join('')}</div>
      </section>
      <section class="tabp" data-p="0" hidden><p class="t-body soft">이번 주: 퀴즈 3 (12/4 18:00) · 8주차 복습 노트 초안 · 새 항목 ${st.n || 0}건.</p></section>
      <section class="tabp" data-p="2" hidden>${L.ITEMS.filter((i) => i.course === 'econ' || c.id !== 'econ').slice(0, 3).map((it) => `<article class="nrow"><b class="t-title">${it.title}</b><div class="quote">${it.quote}</div>${L.srcLine(it.src)}</article>`).join('')}</section>
      <section class="tabp" data-p="3" hidden><article class="nrow"><b class="t-title">퀴즈 3 · 12/4(금) 18:00</b><p class="t-label soft">10문항 · 8주차 범위. 에이전트는 초안까지만 만들어요.</p><div class="row-act"><button class="btn sm ghost" data-act="draft">${icon('note', 's')}초안 만들기</button><a class="btn sm ghost" href="#" onclick="return false">LMS에서 제출하기 ↗</a></div></article></section>
      <section class="tabp" data-p="4" hidden><p class="t-body soft">수집 기록은 오늘 화면의 에이전트 룸에서 시각을 되감아 볼 수 있어요. 기록은 고칠 수 없어서 막대는 끌리지 않아요.</p><a class="btn sm ghost" href="?view=today&fleet=1" data-go="today">에이전트 룸 열기</a></section>
    </div>`;
  }
  function bindPlayer(r) {
    requestAnimationFrame(() => { const t = $('.hub-tabs [aria-selected="true"]', r), ind = $('.tabs-ind', r); if (t && ind) { ind.style.width = t.offsetWidth + 'px'; ind.style.transform = `translateX(${t.offsetLeft}px)`; } });
    let pos = 1865, playing = null;
    const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    const set = (s, anim) => {
      const from = pos; pos = s; const pct = (s / 3130) * 100;
      const head = $('#plHead', r), fill = $('#plFill', r);
      if (anim && !L.reduced()) { head.animate([{ left: (from / 3130) * 100 + '%' }, { left: pct + '%' }], { duration: 420, easing: L.E.io }); fill.animate([{ width: (from / 3130) * 100 + '%' }, { width: pct + '%' }], { duration: 420, easing: L.E.io }); }
      head.style.left = pct + '%'; fill.style.width = pct + '%'; $('#plT', r).textContent = fmt(s);
      const lines = $$('.tr-l', r); let cur = lines[0];
      lines.forEach((l) => { const [m, ss] = l.dataset.tl.split(':').map(Number); if (m * 60 + ss <= s) cur = l; });
      lines.forEach((l) => l.classList.toggle('cur', l === cur)); cur.scrollIntoView({ block: 'nearest', behavior: L.reduced() ? 'auto' : 'smooth' });
    };
    set(pos);
    r.addEventListener('click', (e) => {
      const sk = e.target.closest('[data-seek]'); if (sk) { set(+sk.dataset.seek, true); $('#player', r).scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
      const tl = e.target.closest('[data-tl]'); if (tl) { const [m, ss] = tl.dataset.tl.split(':').map(Number); set(m * 60 + ss, true); return; }
      if (e.target.closest('#plPP')) { const b = $('#plPP', r); if (playing) { clearInterval(playing); playing = null; b.innerHTML = icon('play'); } else { b.innerHTML = icon('pause'); playing = setInterval(() => set(pos + 1), 650); } }
    });
    const tr = $('#plTrack', r);
    tr.addEventListener('pointerdown', (e) => { if (e.target.closest('[data-seek]')) return; const go = (ev) => { const b = tr.getBoundingClientRect(); set(Math.max(0, Math.min(1, (ev.clientX - b.left) / b.width)) * 3130); }; go(e); tr.setPointerCapture(e.pointerId); tr.onpointermove = go; tr.onpointerup = () => { tr.onpointermove = null; }; });
  }

  /* ================= 연결 ================= */
  const settings = {
    mount(el) {
      const resumed = L.todayState && L.todayState.resumed;
      el.innerHTML = `<div class="pg set"><header class="pg-h"><h1 class="t-page">연결</h1><span class="t-label muted">계정 · 세션 · 에이전트가 할 수 있는 일</span></header>
        <section class="sset"><h2 class="t-section">학교 계정</h2>
          <div class="srow"><span class="s-ic">${icon('key')}</span><div class="grow"><b>smartID</b><small>암호화 저장됨 · 값은 표시하지 않음</small></div><button class="btn sm ghost">다시 입력</button><button class="hold-btn hold-del" id="delCred"><span class="fill"></span><span>꾹 눌러 삭제</span></button></div></section>
        <section class="sset"><h2 class="t-section">세션</h2>
          ${[['LMS', resumed ? 'collected' : 'auth', resumed ? '유효 · 09:52 확인' : '만료 · 07:30:41'], ['Canvas', 'collected', '유효 · 09:52 확인'], ['유세인트', 'collected', '유효 · 07:30 확인']].map(([n, c, s]) => `<div class="srow"><span class="s-ic">${icon('link')}</span><div class="grow"><b>${n}</b><small>${s}</small></div><span class="chip ${c === 'auth' ? 'st-auth' : 'st-ok'}">${icon(c === 'auth' ? 'lock' : 'done')}${c === 'auth' ? '만료' : '유효'}</span>${c === 'auth' ? '<button class="btn sm" data-take="1">이어받기</button>' : ''}</div>`).join('')}</section>
        <section class="sset two"><div><h2 class="t-section">모델 키</h2><div class="srow"><span class="s-ic">${icon('key')}</span><div class="grow"><b>전사 모델</b><small>설정됨 · 값은 표시하지 않음</small></div><span class="chip st-ok">${icon('done')}정상</span></div><div class="srow"><span class="s-ic">${icon('key')}</span><div class="grow"><b>요약 모델</b><small>설정됨 · 값은 표시하지 않음</small></div><span class="chip st-ok">${icon('done')}정상</span></div></div>
          <div><h2 class="t-section">사용량</h2><div class="usage"><div class="use-n"><span class="t-num-m">3.20</span><small>US$ / 5.00 · 오늘</small></div><div class="meter"><i class="a" style="width:48%"></i><i class="b" style="width:16%"></i></div><p class="t-cap muted"><i class="lgd a"></i>전사 2.40 <i class="lgd b"></i>요약 0.80 · 한도에 닿으면 내일 07:30에 이어서</p></div></div></section>
        <section class="sset"><h2 class="t-section">에이전트 권한 지도</h2><p class="t-label muted">읽을 수 있는 것, 제안만 할 수 있는 것, 절대 하지 않는 것.</p>
          <div class="tool-map" id="tmap">
            <div class="tool-col">${[['LMS 공지·과제 읽기', 'used', '오늘 41회'], ['강의 영상 전사', 'used', '6/6 청크'], ['유세인트 시간표 읽기', 'used', '07:30']].map(([n, s, sub]) => `<div class="tool t-${s}"><b>${n}</b><span class="sub">${sub}</span></div>`).join('')}</div>
            <div class="center-agent"><span class="orb-s" style="width:28px;height:28px"></span><b>에이전트</b><span class="t-cap muted">초안까지만 · 모든 요청은 실행 전에 기록</span></div>
            <div class="tool-col">${[['서비스 캘린더 쓰기', 'used', '제안 → 수락해야 반영'], ['노트·보드 쓰기', 'used', '유령 제안으로만'], ['과제 제출', 'denied', '잠김 · 제출은 학생이 LMS에서']].map(([n, s, sub]) => `<div class="tool t-${s} ${s === 'denied' ? 'none' : ''}"><b>${s === 'denied' ? icon('lock', 's') : ''}${n}</b><span class="sub">${sub}</span></div>`).join('')}</div>
            <svg class="tm-wires" id="tmWires"></svg></div></section>
        <section class="sset"><h2 class="t-section">자동화 규칙</h2>
          <div class="rules">
            <div class="rule"><span class="andor">언제</span><span class="token">날짜가 분명한 공지</span><span class="t-label">가 오면</span><span class="andor">그러면</span><span class="token">캘린더에 제안</span></div>
            <div class="rule"><span class="andor">언제</span><span class="token">새 강의 영상</span><span class="t-label">이 올라오면</span><span class="andor">그러면</span><span class="token">전사 + 핵심 구간</span><span class="token">한도 안에서</span></div>
            <div class="rule"><span class="andor">언제</span><span class="token">세션 만료</span><span class="andor">그러면</span><span class="token">자동 로그인 1회</span><span class="token">실패하면 사람에게</span><input class="tok-in" placeholder="+ 조건" aria-label="조건 추가" id="tokIn"></div>
          </div></section>
        <section class="sset"><h2 class="t-section">요청 기록</h2>
          <div class="log">${[['09:52:20', 'LMS 세션 확인 · 텍스트 분석', '허용'], ['07:31:10', '금융시장론 공지 본문 가져오기', '실패'], ['07:31:02', 'LMS 공지 목록 읽기 · 6과목', '허용'], ['07:30:42', '자동 로그인 1회 · 텍스트 분석', '응답 없음'], ['07:30:12', 'LMS에 글쓰기 요청', '거절']].map(([t, w, r]) => `<details class="lrow"><summary><span class="num">${t}</span><span class="grow">${w}</span><span class="chip ${r === '허용' ? 'st-ok' : r === '거절' ? 'st-auth' : 'st-wait'}">${r}</span></summary><p class="t-cap muted">${r === '거절' ? '설계상 막힘 · 쓰기 권한 없음 · 요청 해시 3f9a…c41e' : r === '실패' ? '세부 정보: source_unavailable · 다음 시도 10:00' : r === '응답 없음' ? '세부 정보: reauth_required · 반복 시도 안 함' : 'run 7f3a'}</p></details>`).join('')}</div></section>
      </div>`;
      const btn = $('#delCred', el); let t;
      btn.addEventListener('pointerdown', () => { btn.classList.add('holding'); t = setTimeout(() => { btn.classList.remove('holding'); L.toast('데모라 실제로 지우지는 않았어요 · 실제라면 되돌릴 수 없어요'); }, 800); });
      ['pointerup', 'pointerleave'].forEach((ev) => btn.addEventListener(ev, () => { btn.classList.remove('holding'); clearTimeout(t); }));
      el.addEventListener('click', (e) => { if (e.target.closest('[data-take]')) L.takeover.open('text'); });
      $('#tokIn', el).addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.value.trim()) { const s = h(`<span class="token">${e.target.value.trim()}</span>`); e.target.before(s); e.target.value = ''; L.anim(s, [{ transform: 'scale(.8)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 490, easing: L.E.snap }); } });
      requestAnimationFrame(() => tmWires(el));
      addEventListener('resize', () => L.view === 'settings' && tmWires(el));
    },
    enter() { const el = $('#v-settings'); requestAnimationFrame(() => tmWires(el)); },
  };
  function tmWires(el) {
    const svg = $('#tmWires', el); if (!svg) return; const m = svg.parentElement.getBoundingClientRect(); svg.setAttribute('viewBox', `0 0 ${m.width} ${m.height}`);
    const c = $('.center-agent', el).getBoundingClientRect();
    svg.innerHTML = $$('.tool', el).map((t) => { const r = t.getBoundingClientRect(); const left = r.right < c.left; const x1 = left ? r.right - m.left : r.left - m.left, y1 = r.top + r.height / 2 - m.top, x2 = left ? c.left - m.left : c.right - m.left, y2 = c.top + c.height / 2 - m.top; const mx = (x1 + x2) / 2; return `<path class="${t.classList.contains('none') ? 'deny' : ''}" d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}"/>`; }).join('');
  }
  L.views.settings = settings;

  /* ================= intro (showcase landing; scroll-linked motion lives only here) ================= */
  const intro = {
    mount(el) {
      el.innerHTML = `<div class="intro">
        <section class="in-hero">
          <p class="in-kick t-label">숭실대 LMS 대리 에이전트 · 시안 D 「놀이터」</p>
          <h1 class="in-title" id="inTitle"><span class="ln">LMS는 에이전트가 읽고,</span><span class="ln">정리는 <span class="stk">보드</span>에서.</span></h1>
          <p class="in-sub t-body soft">아침 07:30, 에이전트가 6과목을 돌며 공지 <b>본문</b>과 강의 영상을 읽어 와요. 너는 그걸 보드에 펼치고, 노트에 적고, 날짜만 고르면 돼요. 제출은 언제나 네가 해요.</p>
          <div class="in-cta"><a class="btn" href="?view=today" data-go="today">오늘 열기 <span class="arr">→</span></a><a class="btn ghost" href="#demo">데모 경로 6단계</a><button class="btn quiet" id="replay">${icon('retry', 's')}다시 펼치기</button></div>
          <div class="reveal" id="reveal"><div class="rv-frame"><iframe src="?view=today&embed=1&drop=0&bar=0" title="오늘 화면 실시간 미리보기" loading="eager" tabindex="-1"></iframe></div><span class="rv-tag"><span class="orb-s"></span>실제 오늘 화면</span></div>
        </section>
        <section class="in-acts">
          <article class="in-act sr-in"><span class="act-n t-num-m">01</span><h3 class="t-section">제목이 아니라 본문으로</h3><p class="t-label soft">제목은 「12/3 수업 안내」. 본문 rev 2 안에 휴강이 있었어요.</p>
            <div class="act-card"><span class="ttl"><s>12/3 수업 안내</s><small>제목만 보면 평범</small></span><div class="quote">12월 3일(목) 수업은 <mark>학회 참석으로 휴강합니다</mark>.</div><span class="src"><span class="src-k">원문</span>LMS 공지 · 12/01 09:10 · rev 2</span></div></article>
          <article class="in-act sr-in"><span class="act-n t-num-m">02</span><h3 class="t-section">공지에 없고 영상에만</h3><p class="t-label soft">강의 18:42에서만 나온 쪽지시험. 날짜가 모호하니 후보로 남겨요.</p>
            <div class="act-card"><div class="quote"><span class="tc">${icon('play', 's')}<span class="num">18:42</span></span>“<mark>다음 주 금요일에 쪽지시험</mark> 볼 거예요.”</div><span class="cands"><span class="cand-b">12/4(금)</span><span class="cand-b">12/11(금)</span></span></div></article>
          <article class="in-act sr-in"><span class="act-n t-num-m">03</span><h3 class="t-section">그리고 보드로</h3><p class="t-label soft">카드는 원문 줄을 달고 오고, 에이전트는 화살표만 제안해요.</p>
            <div class="act-card board-mini"><span class="bm-card">퀴즈 3 범위 · 8주차</span><span class="bm-card b2">▶ 31:05 기말 계산</span><span class="bm-sticky t-sticky">공식 두 번!</span><svg viewBox="0 0 300 150"><path class="ag" d="M90 60 C140 30 170 30 200 58"/></svg><span class="acur-mini"><span class="orb-s"></span>에이전트</span></div></article>
        </section>
        <section class="in-views"><div class="sec-h"><h2 class="t-section">다섯 군데면 충분해요</h2></div>
          <div class="vcards">${[['today', '오늘', '모아 온 것과 필요해요 하나', 'today'], ['board', '보드', '카드·스티키·화살표, 에이전트 커서', 'board'], ['notes', '노트', '블록 · AI 블록 · 복습 노트', 'notes'], ['calendar', '캘린더', '주간 플래너 · 후보 확정 · 플랜', 'calendar'], ['courses', '과목', '강의 영상 · 전사 · 핵심 구간', 'courses']].map(([k, n, d, v], i) => `<a class="vcard sr-in" href="?view=${v}" data-go="${v}"><span class="vc-img"><img src="shots/thumbs/${k}.png" alt="${n} 화면" loading="lazy"></span><span class="vc-t"><b>${n}</b><small>${d}</small></span><span class="vc-n num">0${i + 1}</span></a>`).join('')}</div></section>
        <section class="in-demo" id="demo"><div class="sec-h"><h2 class="t-section">데모 경로</h2><span class="t-cap muted">눌러서 그 상태로 바로 가기</span></div>
          <ol class="steps6">${[['로그인 이어받기', '필요해요 → 서버 브라우저 시트', '?view=today&state=auth'], ['재개·수집', '확인 중 → 재개됨, 새 항목이 날아와요', '?view=today&state=resumed'], ['보드에 올리기', '수집함에서 끌어 놓기', '?view=board'], ['에이전트 연결', '커서가 옮기고 화살표를 제안', '?view=board&play=agent'], ['복습 노트 확인', '꾹 눌러 확인하고 저장', '?view=notes&note=study'], ['후보 날짜 확정', '끌어서 날짜에 놓기', '?view=calendar']].map(([t, d, u], i) => `<li class="sr-in"><a href="${u}"><span class="s-n t-num-m">${i + 1}</span><span><b>${t}</b><small>${d}</small></span>${icon('chev')}</a></li>`).join('')}</ol></section>
        <footer class="in-foot t-cap muted">합성 데이터만 써요 · 자격증명 값은 어디에도 그리지 않아요 · 에이전트는 초안까지, 제출은 학생이</footer>
      </div>`;
      $('#replay', el).addEventListener('click', () => this.reveal());
      // scroll-linked entries switch on with the first real scroll, so nothing is hidden before the student scrolls
      const arm = () => { if (L.view === 'intro') document.documentElement.classList.add('scrolly'); };
      addEventListener('wheel', arm, { once: true, passive: true }); addEventListener('touchmove', arm, { once: true, passive: true }); addEventListener('keydown', (e) => { if (['ArrowDown', 'PageDown', ' '].includes(e.key)) arm(); }, { once: true });
      el.addEventListener('click', (e) => { const a = e.target.closest('.steps6 a'); if (a) { e.preventDefault(); location.href = a.getAttribute('href'); } });
    },
    enter() { setTimeout(() => this.reveal(), 60); },
    reveal() {
      const r = $('#reveal'), t = $('#inTitle'), f = $('.rv-frame'); if (f) { const s = f.offsetWidth / 1440; f.style.setProperty('--rs', s); f.style.height = Math.min(640, Math.round(900 * s)) + 'px'; }
      if (L.reduced()) return;
      r.animate([{ clipPath: 'inset(46% 22% 46% 22% round 28px)' }, { clipPath: 'inset(0% 0% 0% 0% round 22px)' }], { duration: 900, easing: L.E.reveal, fill: 'backwards', delay: 260 });
      $$('.ln', t).forEach((ln, i) => ln.animate([{ transform: 'translateY(100%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 560, delay: i * 90, easing: L.E.settle, fill: 'backwards' }));
      setTimeout(() => L.beat(t), 700);
    },
  };
  L.views.intro = intro;
})();
