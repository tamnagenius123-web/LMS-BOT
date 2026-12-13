/* LMS-BOT v3 · trial D — core: synthetic data, motion helpers, storage, router.
   Synthetic data only (목 2026-12-03 09:41 KST, 07:30 수집 run 7f3a, 6과목). No credential value exists anywhere. */
(function () {
  'use strict';
  const L = (window.LMS = {});
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  L.$ = $; L.$$ = $$; L.h = h;
  L.q = new URLSearchParams(location.search);

  /* ---------------- data ---------------- */
  L.NOW = { hm: '09:41', h: 9 + 41 / 60, label: '12월 3일 목', term: '2학기 14주차', dow: 3 };
  L.COURSES = [
    { id: 'text', name: '텍스트 분석', color: 'lilac', slot: '목 15:00', prof: '한 교수' },
    { id: 'fin', name: '금융시장론', color: 'peach', slot: '화 12:00', prof: '서 교수' },
    { id: 'da', name: '데이터 분석 입문', color: 'sky', slot: '목 10:30', prof: '문 교수' },
    { id: 'econ', name: '경제학 기초', color: 'mint', slot: '월·수 10:30', prof: '정 교수' },
    { id: 'poem', name: '현대시 읽기', color: 'lemon', slot: '목 13:30', prof: '윤 교수' },
    { id: 'write', name: '전공 글쓰기', color: 'rose', slot: '화 13:30', prof: '임 교수' },
  ];
  L.course = (id) => L.COURSES.find((c) => c.id === id);
  // per-course collection outcome (DESIGN §3.1): collected / auth / failed, plus run states
  L.RUN = {
    id: '7f3a', at: '07:30', span: '07:30:12–07:31:48', cost: 'US$0.42',
    s: {
      text: { c: 'auth', since: '07:30', t: '07:30:41', stage: 0 },
      fin: { c: 'failed', t: '07:31:10', stage: 2, why: '공지 본문을 가져오지 못했어요' },
      da: { c: 'collected', n: 2, t: '07:31:02', stage: 4 },
      econ: { c: 'collected', n: 2, t: '07:31:20', stage: 4 },
      poem: { c: 'collected', n: 1, t: '07:31:35', stage: 4 },
      write: { c: 'collected', n: 0, t: '07:31:48', stage: 4 },
    },
  };
  L.WORD = { collected: '수집됨', auth: '인증 대기', failed: '실패', running: '수집 중', queued: '대기', budget: '한도 대기', verify: '확인 중' };
  L.ORDER = { auth: 0, budget: 1, failed: 2, verify: 3, running: 3, queued: 4, collected: 5 };

  L.ITEMS = [
    { id: 'i1', course: 'da', kind: '휴강', k: 'cancel', title: '오늘 10:30 수업 휴강', t: '07:31',
      sum: '오늘 첫 수업이 없어요. 다음 수업은 13:30 현대시 읽기예요. 보강 일정은 아직 공지되지 않았어요.',
      why: '제목은 「12/3 수업 안내」였지만 본문 rev 2에서 휴강 문장을 찾았어요',
      quote: '12월 3일(목) 수업은 <mark>학회 참석으로 휴강합니다</mark>. 보강 일정은 추후 공지하겠습니다.',
      src: ['LMS 공지', '데이터 분석 입문', '12/01 09:10', 'rev 2'] },
    { id: 'i2', course: 'poem', kind: '영상에서만', k: 'video', title: '쪽지시험 예고 — 날짜는 후보예요', t: '07:31',
      sum: '공지에는 없고 강의에서만 나온 말이에요. “다음 주”의 기준일이 모호해서 캘린더에는 후보로만 올렸어요.',
      why: '12/03 07:30 공지 스냅샷에는 같은 내용이 없어요',
      quote: '“<mark>다음 주 금요일에 쪽지시험</mark> 볼 거예요. 범위는 엘리엇까지.”',
      src: ['7주차 강의 영상', '현대시 읽기', '▶ 18:42', '전사'], tc: '18:42', cand: true },
    { id: 'i3', course: 'econ', kind: '마감 D-1', k: 'due', title: '퀴즈 3 · 내일 18:00 마감', t: '07:31',
      sum: '8주차 범위, 10문항. 제출은 LMS에서 직접 해요 — 에이전트는 대신 제출하지 않아요.',
      why: '마감 시각은 공지 본문에서 읽었어요',
      quote: '퀴즈 3은 <mark>12월 4일(금) 18시까지</mark> 응시하시기 바랍니다. 문항은 10개입니다.',
      src: ['LMS 공지', '경제학 기초', '12/01 09:00', 'rev 1'] },
    { id: 'i4', course: 'econ', kind: '복습 초안', k: 'draft', title: '8주차 복습 노트 초안 — 확인이 필요해요', t: '07:32',
      sum: '전사 52:10에서 핵심 구간 6개를 골랐어요. 교수님이 시험을 직접 언급한 구간이 1개 있어요.',
      why: '복습 노트는 확인하고 저장해야 확정돼요',
      quote: '“이거 <mark>기말에 계산 문제로 하나 나갑니다</mark>. 중점 공식은 꼭 외워 오세요.”',
      src: ['8주차 강의 영상', '경제학 기초', '▶ 31:05', '전사'], tc: '31:05' },
    { id: 'i5', course: 'da', kind: '공지', k: 'notice', title: '기말 프로젝트 조 편성 — 12/10까지 명단', t: '07:31',
      sum: '3인 1조로 진행하고, 조장이 12/10(목)까지 조원 명단을 내요.',
      why: '날짜가 분명해서 캘린더에 바로 반영했어요',
      quote: '기말 프로젝트는 3인 1조로 진행합니다. <mark>조장은 12월 10일(목)까지</mark> 조원 명단을 제출해 주세요.',
      src: ['LMS 공지', '데이터 분석 입문', '12/02 16:40', 'rev 1'] },
  ];
  // what the resumed 텍스트 분석 worker brings after a verified takeover
  L.RESUMED_ITEMS = [
    { id: 't1', course: 'text', kind: '공지', k: 'notice', title: '오늘 15:00 수업은 실습 — 노트북 지참', t: '09:52',
      sum: '오늘 수업은 실습이에요. 노트북을 챙겨 가면 돼요.', why: '이어받기 뒤 새로 읽은 공지예요',
      quote: '오늘(12/3) 수업은 <mark>실습으로 진행하니 노트북을 지참</mark>해 주세요.', src: ['LMS 공지', '텍스트 분석', '12/03 08:10', 'rev 1'] },
    { id: 't2', course: 'text', kind: '변경', k: 'change', title: '실습 2 마감 12/7 → 12/9로 연장', t: '09:52',
      sum: '실습 2 마감이 이틀 늦춰졌어요. 캘린더의 옛 마감은 「변경됨」으로 남겨 뒀어요.', why: '본문 rev 3에서 날짜가 바뀌었어요',
      quote: '실습 2 제출 기한을 <mark>12월 9일(수) 23:59로 연장</mark>합니다.', src: ['LMS 공지', '텍스트 분석', '12/02 22:05', 'rev 3'] },
  ];
  // needs-you queue, ranked login > budget > draft > candidate
  L.NEEDS = [
    { id: 'n-login', rank: 1, kind: 'login', course: 'text', title: '텍스트 분석 — 학교 로그인을 이어받아 주세요',
      cons: '로그인을 이어받아야 15:00 수업 공지를 확인할 수 있어요', since: '07:30', wait: [2, 11],
      trace: ['07:30:41 세션 만료', '07:30:42 자동 로그인 1회 · 응답 없음', '07:30:58 멈춤 · 반복 시도 안 함'], action: '로그인 이어받기' },
    { id: 'n-draft', rank: 3, kind: 'draft', course: 'econ', title: '8주차 복습 노트 초안 확인', cons: '확인하고 저장해야 확정돼요', action: '검토하기' },
    { id: 'n-cand', rank: 4, kind: 'cand', course: 'poem', title: '쪽지시험 날짜 후보 고르기', cons: '“다음 주 금요일”의 기준일이 모호해요', action: '캘린더에서 고르기' },
  ];
  L.DEADLINES = [
    { id: 'd1', course: 'econ', d: 'D-1', title: '퀴즈 3', when: '12/4(금) 18:00', note: '제출은 LMS에서 직접' },
    { id: 'd2', course: 'text', d: 'D-4', title: '실습 2', when: '12/7(월) 23:59', note: '12/02 수집 기준 · 갱신 못 함', stale: true },
    { id: 'd3', course: 'da', d: 'D-7', title: '기말 조 명단', when: '12/10(목)', note: '공지 본문에서 추출' },
  ];
  L.CLASSES_TODAY = [
    { course: 'da', s: 10.5, e: 11.75, label: '10:30–11:45', cancel: true },
    { course: 'poem', s: 13.5, e: 14.75, label: '13:30–14:45', note: '쪽지시험 예고 (영상)' },
    { course: 'text', s: 15, e: 16.25, label: '15:00–16:15', note: '공지 확인 전 · 인증 대기' },
  ];
  L.TODOS = [
    { id: 'm1', text: '탄력성 공식 손으로 두 번 써 보기', course: 'econ' },
    { id: 'm2', text: '조원 두 명 더 모으기', course: 'da' },
    { id: 'm3', text: '엘리엇 「황무지」 1부 읽기', course: 'poem' },
  ];

  /* ---------------- storage (per-viewer convenience; may be unavailable) ---------------- */
  const NS = 'lmsbot-d:';
  L.store = {
    get(k, d) { try { const v = localStorage.getItem(NS + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(NS + k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(NS + k); } catch (e) {} },
  };
  if (L.q.get('reset')) { try { Object.keys(localStorage).filter((k) => k.startsWith(NS)).forEach((k) => localStorage.removeItem(k)); } catch (e) {} }

  /* ---------------- motion helpers (ported from v3/motion/demo.js:13-207) ---------------- */
  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  L.reduced = () => document.documentElement.dataset.motion === 'reduced' || (mq.matches && document.documentElement.dataset.motion !== 'full');
  L.E = {
    out: 'cubic-bezier(0.05, 0.7, 0.1, 1)', in: 'cubic-bezier(0.3, 0, 1, 1)', io: 'cubic-bezier(0.2, 0, 0, 1)',
    sheet: 'cubic-bezier(0.32, 0.72, 0, 1)', reveal: 'cubic-bezier(0.76, 0, 0.24, 1)', sine: 'cubic-bezier(0.37, 0, 0.63, 1)',
    settle: getComputedStyle(document.documentElement).getPropertyValue('--spring-settle').trim() || 'cubic-bezier(0.2,0,0,1)',
    snap: getComputedStyle(document.documentElement).getPropertyValue('--spring-snap').trim() || 'cubic-bezier(0.2,0,0,1)',
    success: getComputedStyle(document.documentElement).getPropertyValue('--spring-success').trim() || 'cubic-bezier(0.2,0,0,1)',
  };
  L.anim = (el, kf, o = {}) => {
    if (!el) return null;
    if (L.reduced() && !o.keep) {
      const last = Array.isArray(kf) ? kf[kf.length - 1] : null;
      const op = last && last.opacity != null ? [{ opacity: Array.isArray(kf) && kf[0].opacity != null ? kf[0].opacity : 0 }, { opacity: last.opacity }] : [{ opacity: 0.4 }, { opacity: 1 }];
      return el.animate(op, { duration: 120, fill: o.fill || 'none', delay: 0 });
    }
    return el.animate(kf, Object.assign({ duration: 280, easing: L.E.out, fill: 'both' }, o));
  };
  L.stagger = (i, step = 60, cap = 400) => Math.min(i * step, cap);
  // FLIP: measure, mutate, invert, play
  L.flip = (els, mutate, o = {}) => {
    const first = new Map(els.map((e) => [e, e.getBoundingClientRect()]));
    mutate();
    if (L.reduced()) return;
    els.forEach((e, i) => {
      if (!e.isConnected) return;
      const a = first.get(e), b = e.getBoundingClientRect();
      const dx = a.left - b.left, dy = a.top - b.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
      e.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: o.dur || 280, easing: o.easing || L.E.io, delay: (o.step || 0) * i });
    });
  };
  // orthogonal connector with rounded corners (demo.js:60)
  L.roundedPath = (pts, r = 10) => {
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
      const d1 = Math.hypot(x1 - x0, y1 - y0), d2 = Math.hypot(x2 - x1, y2 - y1), rr = Math.min(r, d1 / 2, d2 / 2);
      const ax = x1 + ((x0 - x1) / d1) * rr, ay = y1 + ((y0 - y1) / d1) * rr, bx = x1 + ((x2 - x1) / d2) * rr, by = y1 + ((y2 - y1) / d2) * rr;
      d += ` L${ax},${ay} Q${x1},${y1} ${bx},${by}`;
    }
    const e = pts[pts.length - 1];
    return d + ` L${e[0]},${e[1]}`;
  };
  // stroke draw by dash offset
  L.draw = (path, dur = 420, delay = 0, ease) => {
    if (!path) return null;
    const len = path.getTotalLength();
    path.style.strokeDasharray = path.dataset.dash ? path.dataset.dash : len;
    if (L.reduced()) { path.style.strokeDashoffset = 0; return null; }
    if (path.dataset.dash) { // dashed lines: reveal with a mask-free trick: animate a clip via dashoffset on a solid twin
      return path.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur, delay, fill: 'both', easing: ease || L.E.out });
    }
    return path.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: dur, delay, easing: ease || L.E.out, fill: 'both' });
  };
  // odometer: per-digit reel; optional DANC squash when a digit lands (type system D, motion hint 3)
  L.reel = (el, to, o = {}) => {
    const from = (el.dataset.v != null ? el.dataset.v : el.textContent).trim();
    to = String(to); el.dataset.v = to;
    if (L.reduced() || from === to) { el.textContent = to; return; }
    el.textContent = '';
    const n = Math.max(from.length, to.length), F = from.padStart(n), T = to.padStart(n);
    for (let i = 0; i < n; i++) {
      if (F[i] === T[i]) { el.append(T[i]); continue; }
      const box = document.createElement('span');
      box.style.cssText = 'display:inline-block;position:relative;clip-path:inset(-0.24em -0.1em -0.26em -0.1em);';
      const nw = document.createElement('span'); nw.textContent = T[i]; nw.style.display = 'inline-block';
      const old = document.createElement('span'); old.textContent = F[i]; old.style.cssText = 'position:absolute;left:0;top:0;';
      box.append(nw, old); el.append(box);
      const k = n - 1 - i, oo = { duration: o.dur || 520, delay: (o.delay || 0) + k * 28, easing: L.E.out, fill: 'both' };
      old.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-130%)' }], oo);
      const a = nw.animate([{ transform: 'translateY(130%)' }, { transform: 'translateY(0)' }], oo);
      if (o.squash) nw.animate([{ fontVariationSettings: '"DANC" 100' }, { fontVariationSettings: '"DANC" 84', offset: 0.5 }, { fontVariationSettings: '"DANC" 100' }], { duration: 300, delay: oo.delay + oo.duration * 0.55, easing: 'ease-in-out' });
      a.onfinish = () => { if (el.dataset.v === to) el.textContent = to; };
    }
  };
  // beat drop: DANC wave 72 → 100 → 45 → 72 per glyph inside frozen glyph boxes (type system D motion 1)
  L.splitGlyphs = (el) => {
    if (el.dataset.split) return $$('.g', el);
    el.setAttribute('aria-label', el.textContent); el.dataset.split = '1'; el.classList.add('beat');
    const out = [];
    const walk = (node) => {
      [...node.childNodes].forEach((n) => {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          for (const ch of n.textContent) { const g = document.createElement('span'); g.className = 'g'; g.setAttribute('aria-hidden', 'true'); g.textContent = ch; frag.appendChild(g); out.push(g); }
          node.replaceChild(frag, n);
        } else if (n.nodeType === 1) walk(n);
      });
    };
    walk(el);
    out.forEach((g) => { g.style.width = g.getBoundingClientRect().width + 'px'; });
    return out;
  };
  L.beat = (el, o = {}) => {
    if (!el || L.reduced()) return 0;
    const rest = o.rest || 72, gs = L.splitGlyphs(el);
    if (el._beating) return 0;
    el._beating = true;
    let last;
    gs.forEach((g, i) => {
      if (g.textContent.trim() === '') return;
      last = g.animate([
        { fontVariationSettings: `"DANC" ${rest}`, transform: 'translateY(0)' },
        { fontVariationSettings: '"DANC" 100', transform: 'translateY(-6%)', offset: 0.35 },
        { fontVariationSettings: '"DANC" 45', transform: 'translateY(2%)', offset: 0.7 },
        { fontVariationSettings: `"DANC" ${rest}`, transform: 'translateY(0)' }],
        { duration: 520, delay: (o.delay || 0) + i * 45, easing: 'ease-in-out' });
    });
    const total = (o.delay || 0) + gs.length * 45 + 520;
    setTimeout(() => { el._beating = false; }, total);
    return total;
  };
  L.wait = (ms) => new Promise((r) => setTimeout(r, ms));
  L.distanceScale = (px) => { const t = [[50, 0.8], [100, 1], [200, 1.3], [300, 1.5], [400, 1.6]]; if (px <= 50) return 0.8; for (let i = 1; i < t.length; i++) if (px <= t[i][0]) { const [a, sa] = t[i - 1], [b, sb] = t[i]; return sa + ((px - a) / (b - a)) * (sb - sa); } return 1.6; };

  /* ---------------- icons (one set, 1.5px stroke, 16/20px) ---------------- */
  const P = {
    plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', check: '<path d="m5 12.5 4.2 4.2L19 7"/>',
    lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>', unlock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 6.6-1.6"/>',
    alert: '<path d="M12 4 21 19.5H3z"/><path d="M12 10v4M12 17h.01"/>', retry: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4.2h-4.2"/>',
    play: '<path d="M8 5.5v13l10.5-6.5z"/>', pause: '<path d="M8.5 5.5v13M15.5 5.5v13"/>', star: '<path d="m12 4 2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z"/>',
    board: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><rect x="6.5" y="7.5" width="5" height="4" rx="1"/><path d="M14 9h3.5M14 12.5h3.5M6.5 15.5h11"/>',
    note: '<path d="M6.5 3.5h8l4 4v12a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z"/><path d="M14.5 3.5v4h4M8.5 12h7M8.5 15.5h5"/>',
    cal: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>', eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
    done: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.2 2.4 2.4 4.6-4.8"/>', ext: '<path d="M14 4.5h5.5V10M19.5 4.5 11 13M17 14v4.5a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1H10"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', spin: '<path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5"/>', queue: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12h7"/>',
    film: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="m10 9.5 4.5 2.5-4.5 2.5z"/>', link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>',
    sticky: '<path d="M5 4.5h14v9.5l-5.5 5.5H5z"/><path d="M13.5 19.5V14H19"/>', text: '<path d="M5 6.5V5h14v1.5M12 5v14M9.5 19h5"/>', arrow: '<path d="M5 19 19 5M10 5h9v9"/>',
    frame: '<path d="M7 3.5v17M17 3.5v17M3.5 7h17M3.5 17h17"/>', hand: '<path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V12M11 11V5a1.5 1.5 0 0 1 3 0v6M14 11V6.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-.5a6 6 0 0 1-4.9-2.6L3.9 15a1.5 1.5 0 0 1 2.4-1.8L8 15"/>',
    pointer: '<path d="M5.5 4 18 10.5l-5.2 1.7-2.3 5.3z"/>', grip: '<circle cx="9" cy="7" r=".9"/><circle cx="15" cy="7" r=".9"/><circle cx="9" cy="12" r=".9"/><circle cx="15" cy="12" r=".9"/><circle cx="9" cy="17" r=".9"/><circle cx="15" cy="17" r=".9"/>',
    undo: '<path d="M9 14 4.5 9.5 9 5"/><path d="M4.5 9.5H14a5.5 5.5 0 0 1 0 11h-2"/>', chev: '<path d="m9 6 6 6-6 6"/>', chevd: '<path d="m6 9 6 6 6-6"/>', more: '<circle cx="6" cy="12" r=".9"/><circle cx="12" cy="12" r=".9"/><circle cx="18" cy="12" r=".9"/>',
    zin: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2M8.5 11h5M11 8.5v5"/>', zout: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2M8.5 11h5"/>', fit: '<path d="M4.5 9V5.5a1 1 0 0 1 1-1H9M15 4.5h3.5a1 1 0 0 1 1 1V9M19.5 15v3.5a1 1 0 0 1-1 1H15M9 19.5H5.5a1 1 0 0 1-1-1V15"/>',
    share: '<path d="M12 15V4M8 8l4-4 4 4M5 13v5.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V13"/>', sum: '<path d="M5 6.5h14M5 12h9M5 17.5h11"/>', group: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><path d="M14 17h6M17 14v6"/>',
    quiz: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.5a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2-2.4 3.6M12 17h.01"/>', palette: '<path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.2 0 1.6-.8 1.3-1.7-.4-1.1.1-2.3 1.5-2.3H17a3.5 3.5 0 0 0 3.5-3.5c0-5.3-3.8-9.5-8.5-9.5z"/><circle cx="8" cy="11" r=".9"/><circle cx="11" cy="7.5" r=".9"/><circle cx="15.5" cy="8.5" r=".9"/>',
    book: '<path d="M4.5 5.5a2 2 0 0 1 2-2H19v14H6.5a2 2 0 0 0-2 2z"/><path d="M4.5 19.5a2 2 0 0 0 2 2H19v-4"/>', mic: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5v3"/>',
    filter: '<path d="M4 6h16M7 12h10M10 18h4"/>', trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>', key: '<circle cx="8" cy="14" r="4"/><path d="m11 11 8.5-8.5M16.5 5.5l2 2M14.5 7.5l2 2"/>',
    shield: '<path d="M12 3.5 19 6v5.5c0 4.4-3 7.7-7 9-4-1.3-7-4.6-7-9V6z"/>', bolt: '<path d="M13 3.5 5.5 13.5H12l-1 7 7.5-10H12z"/>', home: '<path d="M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19z"/>',
    send: '<path d="M5 12h13M13 6l6 6-6 6"/>', search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>', h: '<path d="M6 5v14M18 5v14M6 12h12"/>', todo: '<rect x="4.5" y="4.5" width="15" height="15" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
    quote: '<path d="M7 7h4v4c0 3-1.5 5-4 6M14 7h4v4c0 3-1.5 5-4 6"/>', toggle: '<path d="m9 6 6 6-6 6"/>', math: '<path d="M4.5 12h4l2.5 6.5L16 5h4"/>', callout: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M8 10h8M8 14h5"/>',
    div: '<path d="M4 12h16"/>', sun: '<circle cx="12" cy="12" r="4"/>', moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>', motion: '<path d="M3.5 12c2.5-6 5-6 7.5 0s5 6 7.5 0"/>', grad: '<path d="M3 9.5 12 5l9 4.5-9 4.5z"/><path d="M7 11.5v4.2c1.4 1.3 3 1.9 5 1.9s3.6-.6 5-1.9v-4.2"/>',
  };
  L.icon = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;
  L.GLYPH = { collected: 'done', auth: 'lock', failed: 'x', running: 'spin', queued: 'queue', budget: 'clock', verify: 'spin' };
  L.stChip = (c, extra = '') => {
    const cls = { collected: 'st-ok', auth: 'st-auth', failed: 'st-fail', running: 'st-run', queued: 'st-wait', budget: 'st-wait', verify: 'st-run' }[c];
    return `<span class="chip ${cls} ${c === 'running' || c === 'verify' ? 'spinning' : ''}" data-st="${c}">${L.icon(L.GLYPH[c])}<span>${L.WORD[c]}</span>${extra}</span>`;
  };
  L.srcLine = (s, o = {}) => `<div class="src">${o.noK ? '' : '<span class="src-k">원문</span>'}${s.map((x, i) => `${i ? '<span class="sep">·</span>' : ''}<span class="nowrap">${x}</span>`).join('')}<span class="sep">·</span><button type="button" data-act="source">본문 확인</button></div>`;

  /* ---------------- toast ---------------- */
  L.toast = (msg, o = {}) => {
    const t = h(`<div class="toast">${o.orb ? '<span class="orb-s"></span>' : ''}<span>${msg}</span>${o.action ? `<button class="btn sm">${o.action}${o.key ? ` <kbd>${o.key}</kbd>` : ''}</button>` : ''}</div>`);
    $('#toasts').appendChild(t);
    L.anim(t, [{ opacity: 0, transform: 'translateY(14px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 350, easing: L.E.sheet });
    let done = false;
    const close = () => { if (done) return; done = true; const a = L.anim(t, [{ opacity: 1 }, { opacity: 0, transform: 'translateY(8px)' }], { duration: 200, easing: L.E.in }); (a ? a.finished : Promise.resolve()).then(() => t.remove()); };
    if (o.action) t.querySelector('button').onclick = () => { o.onAction && o.onAction(); close(); };
    setTimeout(close, o.ms || 4200);
    return close;
  };

  /* ---------------- thinking pill (top bar) ---------------- */
  let thinkT0 = 0, thinkTimer = null;
  L.think = (label, working = true) => {
    const pill = $('#think'), lbl = $('#thinkLbl'), el = $('#thinkEl');
    if (lbl.textContent !== label && !L.reduced()) {
      lbl.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: 'translateY(-60%)', opacity: 0 }], { duration: 120, easing: L.E.in }).onfinish = () => {
        lbl.textContent = label; lbl.animate([{ transform: 'translateY(60%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: L.E.out });
      };
    } else lbl.textContent = label;
    pill.classList.toggle('working', working);
    clearInterval(thinkTimer);
    if (working) {
      thinkT0 = performance.now(); el.hidden = false; el.textContent = '0:00';
      thinkTimer = setInterval(() => { const s = Math.floor((performance.now() - thinkT0) / 1000); el.textContent = `0:${String(s).padStart(2, '0')}`; }, 250);
    } else { el.hidden = true; }
  };

  /* ---------------- router ---------------- */
  L.views = {};
  L.view = null;
  const VIEWS = ['today', 'board', 'notes', 'calendar', 'courses', 'settings', 'intro'];
  const CRUMB = { today: ['오늘', `${L.NOW.label} · ${L.NOW.term}`], board: ['보드', '기말 지도 · 경제학 기초'], notes: ['노트', '경제학 기초 · 8주차'], calendar: ['캘린더', '11월 30일 – 12월 6일'], courses: ['과목', '2학기 6과목'], settings: ['연결', '계정 · 세션 · 권한'], intro: ['LMS-BOT', '놀이터 · v3 시안 D'] };
  L.parseView = () => { const v = L.q.get('view') || location.hash.slice(1).split('&')[0]; return VIEWS.includes(v) ? v : 'today'; };
  L.go = (v, o = {}) => {
    if (!VIEWS.includes(v)) return;
    const same = v === L.view;
    const swap = () => {
      VIEWS.forEach((k) => { const sec = $('#v-' + k); if (sec) sec.hidden = k !== v; });
      const mod = L.views[v];
      if (mod && !mod.mounted) { mod.mount($('#v-' + v)); mod.mounted = true; }
      L.view = v;
      document.body.dataset.view = v;
      $('#app').classList.toggle('is-rail', v === 'board' || L.railPinned === true);
      $('#crumbT').textContent = CRUMB[v][0]; $('#crumbS').textContent = CRUMB[v][1];
      $$('[data-go]').forEach((a) => { if (a.closest('#nav') || a.closest('#tabbar')) a.toggleAttribute('aria-current', a.dataset.go === v), a.getAttribute('aria-current') !== null && a.setAttribute('aria-current', 'page'); });
      L.moveInd();
      if (!o.noScroll) window.scrollTo(0, 0);
      if (mod && mod.enter) mod.enter(o);
    };
    if (!o.noHistory) {
      const u = new URL(location.href); u.searchParams.set('view', v);
      ['note', 'state', 'drop', 'cal', 'course', 'board', 'step', 'play'].forEach((k) => { if (!(o.keep || []).includes(k)) u.searchParams.delete(k); });
      if (o.params) Object.entries(o.params).forEach(([k, val]) => u.searchParams.set(k, val));
      u.hash = '';
      history.pushState({ v }, '', u);
      L.q = u.searchParams;
    }
    if (same) { if (L.views[v] && L.views[v].enter) L.views[v].enter(o); return; }
    if (document.startViewTransition && !o.instant && L.view) document.startViewTransition(swap);
    else swap();
  };
  L.moveInd = () => {
    const ind = $('#nav .ind'), cur = $('#nav a[aria-current="page"]');
    if (!ind) return;
    ind.style.opacity = cur ? 1 : 0;
    if (cur) ind.style.transform = `translateY(${cur.offsetTop}px)`;
  };
  window.addEventListener('popstate', () => { L.q = new URLSearchParams(location.search); L.go(L.parseView(), { noHistory: true }); });

  /* ---------------- theme (M10) ---------------- */
  L.toggleTheme = (btn) => {
    const r = document.documentElement, next = r.dataset.theme === 'dark' ? 'light' : 'dark';
    const apply = () => { r.dataset.theme = next; L.store.set('theme', next); const ic = $('#themeBtn'); ic.innerHTML = next === 'dark' ? L.icon('moon') : `<svg class="i sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path class="rays" d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>`; };
    if (!document.startViewTransition || L.reduced()) { apply(); return; }
    const b = (btn || $('#themeBtn')).getBoundingClientRect();
    const x = b.left + b.width / 2, y = b.top + b.height / 2;
    r.style.setProperty('--tx', x + 'px'); r.style.setProperty('--ty', y + 'px');
    r.style.setProperty('--tr', Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 'px');
    r.classList.add('theme-vt');
    const vt = document.startViewTransition(apply);
    vt.finished.finally(() => r.classList.remove('theme-vt'));
  };
  L.setMotion = (m) => { const r = document.documentElement; if (m === 'reduced') r.dataset.motion = 'reduced'; else delete r.dataset.motion; L.store.set('motion', m); };
})();
