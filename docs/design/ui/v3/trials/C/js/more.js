// 과목 (index + one hub) and 소개 (showcase: clip-path reveal of the live 오늘, story, demo path).
(() => {
  const { $, $$, h, E, anim, reduced, toast, I, courseById, params } = App;

  // ---------- 과목 ----------
  const NEXT = { econ: ['12/7(월) 09:00', '퀴즈 3 · 12/4(금) 18:00'], data: ['12/8(화) 10:30', '조 명단 · 12/10(목)'], text: ['오늘 15:00', '실습 2 · 12/7(월) 23:59'], fin: ['12/4(금) 13:30', '모름 · 본문 못 읽음'], poem: ['오늘 13:30', '쪽지시험 후보 · 12/4 또는 12/11'], write: ['12/7(월) 15:00', '과제 2 · 12/8(월) 23:59'] };
  function courses() {
    const cs = App.today ? App.today.st.courses : DATA.courses;
    $('#v-courses').innerHTML = `<div class="view-inner">
      <div class="sec-h"><h2 class="t-section">과목</h2><span class="t-mono ks muted">6과목 · 07:30 수집 · 출석은 여기서 다루지 않아요</span></div>
      <div class="cgrid">${cs.map(c => `<button class="ccard c-${c.c}" type="button" data-c="${c.id}">
        <div class="row2">${App.statusTag(c.state === 'check' ? 'run' : c.state, c.id === 'poem' && c.state === 'run' ? '전사 중' : null)}<span class="t-mono muted">${c.at}</span></div>
        <h3>${c.name}</h3>
        <div class="row2"><span class="bignum">${c.newN == null ? '?' : c.newN}</span><span class="t-cap muted" style="line-height:1.3">새 항목${c.newN == null ? '<br>모름 (0 아님)' : ''}</span></div>
        <div class="kv"><span>다음 수업</span><span class="t-mono ks">${NEXT[c.id][0]}</span><span>다음 마감</span><span>${NEXT[c.id][1]}</span></div>
        <div><div class="mp">${c.pipe.map(p => `<i class="${p}"></i>`).join('')}</div><div class="mpl"><span>로그인</span><span>목록</span><span>본문</span><span>요약·전사</span></div></div></button>`).join('')}</div>
      <div class="sec-h" style="margin-top:36px"><h2 class="t-section">경제학 기초 · 강의 영상</h2><span class="t-mono ks muted">8주차 · 영상 확보 → 음성 → 전사 6/6 → 핵심 구간 → 공지 대조</span></div>
      <div class="hub">
        <div class="player" id="player"><div class="slide"><h4>8주차 · 가격탄력성</h4><div class="fx">ε = %ΔQ ÷ %ΔP</div><p>기말 계산 문제 1문항 · 공식 p.142</p></div>
          <div class="ctl"><button type="button" aria-label="재생" id="pl-play">${I.play}</button><span class="t-mono" id="pl-t">31:05</span><div class="sc" id="pl-sc"><span class="pl" id="pl-bar"></span>${[['12:40', 24.3], ['22:10', 42.5], ['31:05', 59.6], ['44:20', 85]].map(([t, p]) => `<span class="mk" style="left:${p}%" data-seek="${t}" title="핵심 구간 ${t}">★</span>`).join('')}</div><span class="t-mono">52:10</span></div></div>
        <div class="tscript"><h4>전사 · 그대로 <span class="tag line" style="margin-left:auto">교정 제안은 옆에만</span></h4><div class="ls" id="tls">
          ${[['30:41', '그래서 분모가 가격 변화율이고요.'], ['31:05', '이거 기말에 계산 문제로 하나 나갑니다.', '중점'], ['31:20', '중점 공식은 꼭 외워 오세요.'], ['31:48', '탄력성이 일보다 크면 탄력적이라고 해요.', '교정 제안: 일 → 1'], ['32:40', '다음은 교차탄력성.']].map(([t, x, n]) => `<button class="ln ${t === '31:05' ? 'on' : ''}" type="button" data-seek="${t}"><span class="t-mono">${t}</span><span>${x}</span></button>${n && n.startsWith('교정') ? `<div class="fix">${n} · 원문은 그대로 둬요</div>` : ''}`).join('')}</div></div>
        <div class="segs-row">${[['12:40', '수요의 법칙 복습', '슬라이드 3 · 공지와 같음'], ['22:10', '공식 판서 (p.142)', '영상에서만 · 판서'], ['31:05', '“기말에 계산 문제로”', '시험 언급 · 영상에서만'], ['44:20', '교차탄력성 예시', '슬라이드 9']].map(([t, b, w]) => `<button class="kseg" type="button" data-seek="${t}"><span class="t-mono">★ ${t}</span><b>${b}</b><span class="why">${w}</span><span class="derived"><span class="orb orb-mini"></span>파생 · 고른 이유 있음</span><span class="acts"><span class="btn btn-ghost btn-xs" data-to="board">보드에</span><span class="btn btn-ghost btn-xs" data-to="notes">노트에</span></span></button>`).join('')}</div>
      </div></div>`;
    const seek = (t) => { const pts = { '12:40': 24.3, '22:10': 42.5, '30:41': 58.8, '31:05': 59.6, '31:20': 60.1, '31:48': 61, '32:40': 62.6, '44:20': 85 }; $('#pl-t').textContent = t; const bar = $('#pl-bar'); anim(bar, [{ width: bar.style.width || '59.6%' }, { width: pts[t] + '%' }], { duration: 280, easing: E.io, fill: 'forwards' }); bar.style.width = pts[t] + '%'; $$('#tls .ln').forEach(l => l.classList.toggle('on', l.dataset.seek === t)); };
    $$('#v-courses [data-seek]').forEach(b => b.addEventListener('click', (e) => { const to = e.target.closest('[data-to]'); if (to) { e.stopPropagation(); toast(to.dataset.to === 'board' ? '보드에 구간 카드로 올렸어요 · ▶ 타임코드 유지' : '노트에 전사 구간 블록으로 붙였어요'); return; } seek(b.dataset.seek); }));
    $$('#v-courses .ccard').forEach(c => c.onclick = () => { const id = c.dataset.c; if (id === 'text' && !App.today.st.loginDone) App.takeover.open(); else if (id === 'fin') { App.go('today'); setTimeout(() => $('#fin-retry')?.click(), 400); } else toast(`${courseById(id).name} 허브 — 데모는 경제학 기초만 열려 있어요`); });
    $('#pl-play').onclick = () => toast('31:05부터 재생 · 전사 줄이 같이 움직여요');
  }
  App.inits.courses = courses;
  App.onShow.courses = () => courses();

  // ---------- 소개 ----------
  function intro() {
    $('#v-intro').innerHTML = `<div class="intro">
      <section class="intro-hero">
        <div><span class="tag ink" style="margin-bottom:14px">v3 · 시안 C · 크롬</span>
          <h1 id="intro-h">학교 LMS는 에이전트가 읽고, 너는 고르기만</h1>
          <p>공지는 제목이 아니라 본문으로 판정하고, 강의 영상에서만 나온 말도 타임코드로 잡아 와요. 모은 건 보드에 펼치고, 노트로 정리하고, 확정은 언제나 네가 해요.</p>
          <div class="cta"><a class="btn" href="?view=today" data-view-link="today">오늘 열기</a><button class="btn btn-ghost" type="button" id="replay">리빌 다시 보기</button></div></div>
        <div class="reveal-wrap" id="rv"><iframe id="rv-if" title="오늘 화면 미리보기" loading="lazy" tabindex="-1" src="index.html?view=today&drop=0&embed=1"></iframe><span class="tag ink badge-live"><span class="orb working" style="width:8px;height:8px;border-radius:50%"></span>실제 화면</span></div>
      </section>
      <section class="story" aria-label="이렇게 시작해요">
        <div class="st"><span class="no">01</span><h3>본문에서 찾은 휴강</h3><p>제목은 그냥 “공지”. 본문의 “12월 3일(목) 수업은 학회 참석으로 <mark>휴강합니다</mark>”를 읽고 캘린더 수업을 휴강으로 바꿔요.</p>${App.srcLine(DATA.inbox[0].src)}</div>
        <div class="st"><span class="no">02</span><h3>영상에서만 나온 말</h3><p>공지엔 없는데 7주차 강의 <span class="num">▶ 18:42</span>에서 “<mark>다음 주 금요일</mark>에 쪽지시험”. 날짜가 모호하니 후보로만 올리고 네가 골라요.</p>${App.srcLine(DATA.inbox[2].src)}</div>
        <div class="st"><span class="no">03</span><h3>보드에서 연결</h3><p>에이전트 커서가 카드를 옮기고 <span class="num">▶ 31:05</span> ‘기말 계산 문제’와 퀴즈 3 범위를 잇는 화살표를 제안해요. 수락은 ↵, 거절은 Esc.</p><a class="btn btn-ghost btn-sm" href="?view=board&agent=1" data-view-link="board" style="align-self:flex-start">보드에서 보기</a></div>
      </section>
      <section class="path"><div class="sec-h"><h2 class="t-section">데모 경로</h2><span class="t-mono ks muted">6단계 · 각 단계는 그 화면 그 상태로 열려요</span></div>
        <ol>${[['로그인 이어받기', '오늘 → 필요해요', '?view=today&state=auth'], ['재개 · 수집', '텍스트 분석 수집됨', '?view=today&state=resumed'], ['보드에 올리기', '수집함 → 끌어 놓기', '?view=board'], ['에이전트 연결', '정리 맡기기 → 수락', '?view=board&agent=1'], ['복습 노트 확인', '꾹 눌러 확정', '?view=notes'], ['후보 날짜 확정', '금요일 칸에 놓기', '?view=calendar']].map(([b, s, u], i) => `<li><a href="index.html${u}"><span class="n">0${i + 1}</span><b>${b}</b><span>${s}</span></a></li>`).join('')}</ol></section>
      <section class="vcards">${[['today', '오늘', 'G T'], ['board', '보드', 'G B'], ['notes', '노트', 'G N'], ['calendar', '캘린더', 'G C'], ['courses', '과목', 'G K']].map(([v, l, k]) => `<a class="vcard" href="?view=${v}" data-view-link="${v}"><div class="th"><iframe title="${l} 미리보기" loading="lazy" tabindex="-1" src="index.html?view=${v}&drop=0&embed=1"></iframe></div><div class="cap">${l}<kbd>${k}</kbd></div></a>`).join('')}</section>
    </div>`;
    const scaleFrames = () => $$('#v-intro iframe').forEach(f => { const w = f.parentElement.getBoundingClientRect().width; f.style.transform = `scale(${w / 1440})`; });
    scaleFrames(); addEventListener('resize', scaleFrames);
    const play = () => { const rv = $('#rv'); anim(rv, [{ clipPath: 'inset(49% 18% 49% 18% round 28px)' }, { clipPath: 'inset(0 0 0 0 round 20px)' }], { duration: 720, easing: E.reveal }); App.receive($('#intro-h'), { delay: 200, stagger: 22 }); };
    $('#replay').onclick = play; play();
  }
  App.inits.intro = intro;
  if (params.get('embed') === '1') document.documentElement.classList.add('embed');
})();
