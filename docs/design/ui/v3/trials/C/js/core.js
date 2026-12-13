// Core: DOM helpers, motion helpers (WAAPI), store, toast, icons, router.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const params = new URLSearchParams(location.search);
  const html = document.documentElement;

  // reduced motion: OS setting OR the in-app 모션 줄이기 toggle (?motion=reduce)
  const store = {
    get(k, d) { try { const v = localStorage.getItem('lmsC.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('lmsC.' + k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem('lmsC.' + k); } catch (e) {} },
  };
  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const reduced = () => mq.matches || html.classList.contains('reduce');
  if (params.get('motion') === 'reduce' || store.get('reduce', false)) html.classList.add('reduce');

  // easing tokens as JS strings (MOTION.md §2)
  const E = {
    out: 'cubic-bezier(0.05, 0.7, 0.1, 1)', in: 'cubic-bezier(0.3, 0, 1, 1)', io: 'cubic-bezier(0.2, 0, 0, 1)',
    sheet: 'cubic-bezier(0.32, 0.72, 0, 1)', reveal: 'cubic-bezier(0.76, 0, 0.24, 1)', sine: 'cubic-bezier(0.37, 0, 0.63, 1)',
    settle: getComputedStyle(html).getPropertyValue('--spring-settle').trim() || 'cubic-bezier(0.2,0,0,1)',
    snap: getComputedStyle(html).getPropertyValue('--spring-snap').trim() || 'cubic-bezier(0.2,0,0,1)',
  };
  // --spring-success (k400 c24, 9.5%) — only the student's own check-off
  E.success = 'linear(0, 0.0756, 0.2499, 0.4591, 0.6601, 0.8282, 0.9531, 1.0346, 1.0787, 1.0943, 1.0905, 1.0755, 1.0558, 1.036, 1.0189, 1.0058, 0.9972, 0.9924, 0.9905, 0.9914, 0.993, 0.9948, 0.9965, 0.9978, 1)';

  // animate with a reduced-motion fallback: transforms dropped, 120ms opacity only
  function anim(el, frames, opts) {
    if (!el) return null;
    if (reduced()) {
      const hasOpacity = frames.some(f => 'opacity' in f);
      const f2 = hasOpacity ? frames.map(f => ({ opacity: f.opacity ?? 1 })) : [{ opacity: 1 }, { opacity: 1 }];
      return el.animate(f2, { duration: 120, delay: 0, fill: opts.fill || 'none', easing: 'linear' });
    }
    return el.animate(frames, opts);
  }
  const wait = (ms) => new Promise(r => setTimeout(r, reduced() ? Math.min(ms, 60) : ms));

  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v; else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat()) if (k != null) el.append(k.nodeType ? k : document.createTextNode(k));
    return el;
  }

  // split text into glyph spans (for the YEAR "receive")
  function split(el) {
    const text = el.textContent; el.textContent = ''; el.setAttribute('aria-label', text);
    return [...text].map(ch => { const g = document.createElement('span'); g.className = 'g'; g.setAttribute('aria-hidden', 'true'); g.textContent = ch; el.append(g); return g; });
  }
  // the display face is "received": YEAR 2050 (hairline) → 2030 (fragments) → 1979 (solid). Real state changes only.
  function receive(el, { delay = 0, stagger = 28, only } = {}) {
    const gs = el.querySelector('.g') ? $$('.g', el) : split(el);
    const set = only ? gs.filter((g, i) => only(g, i)) : gs;
    return set.map((g, i) => anim(g, [
      { fontVariationSettings: '"YEAR" 2050', opacity: .15 },
      { fontVariationSettings: '"YEAR" 2030', opacity: .6, offset: .35 },
      { fontVariationSettings: '"YEAR" 1979', opacity: 1 }],
      { duration: 640, delay: delay + i * stagger, easing: E.out, fill: 'both' }));
  }
  // odometer: per-digit reel; unchanged digits stay; tabular so width never changes
  function reel(el, to, { dur = 520, step = 28, delay = 0 } = {}) {
    const from = el.dataset.v ?? el.textContent; el.dataset.v = to;
    if (reduced()) { el.textContent = to; anim(el, [{ opacity: .3 }, { opacity: 1 }], { duration: 120 }); return; }
    el.textContent = '';
    const n = Math.max(from.length, to.length), F = from.padStart(n), T = to.padStart(n);
    for (let i = 0; i < n; i++) {
      if (F[i] === T[i]) { el.append(T[i]); continue; }
      const box = h('span', { style: 'display:inline-block;position:relative;clip-path:inset(-0.15em -0.1em -0.2em -0.1em)' });
      const nw = h('span', { style: 'display:inline-block' }, T[i]);
      const old = h('span', { style: 'position:absolute;left:0;top:0' }, F[i]);
      box.append(nw, old); el.append(box);
      const k = n - 1 - i, o = { duration: dur, delay: delay + k * step, easing: E.out, fill: 'both' };
      old.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-120%)' }], o);
      nw.animate([{ transform: 'translateY(120%)' }, { transform: 'translateY(0)' }], o);
    }
  }
  // FLIP helper: snapshot rects, mutate, then play
  function flip(els, mutate, { dur = 280, easing = E.io, stagger = 0 } = {}) {
    const first = new Map(els.map(e => [e, e.getBoundingClientRect()]));
    mutate();
    els.forEach((e, i) => {
      if (!e.isConnected) return;
      const a = first.get(e), b = e.getBoundingClientRect();
      const dx = a.left - b.left, dy = a.top - b.top;
      if (Math.abs(dx) < .5 && Math.abs(dy) < .5) return;
      anim(e, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: dur, easing, delay: Math.min(i * stagger, 400) });
    });
  }

  // toasts (rise 350ms --ease-sheet; exit at 70%)
  function toast(msg, { undo, ms = 4200, mono } = {}) {
    const host = $('#toasts');
    const t = h('div', { class: 'toast', role: 'status' },
      h('span', { class: 'ok-dot', html: '<svg viewBox="0 0 12 12"><path d="M2.5 6.2 5 8.5 9.5 3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' }),
      h('span', {}, msg), mono ? h('span', { class: 't-mono' }, mono) : null,
      undo ? h('button', { class: 'undo', onclick: () => { undo(); close(); } }, '되돌리기', h('kbd', {}, '⌘Z')) : null);
    host.append(t);
    anim(t, [{ opacity: 0, transform: 'translateY(14px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 350, easing: E.sheet });
    let gone = false;
    function close() { if (gone) return; gone = true; const a = anim(t, [{ opacity: 1 }, { opacity: 0, transform: 'translateY(8px)' }], { duration: 245, easing: E.in, fill: 'forwards' }); (a ? a.finished : Promise.resolve()).then(() => t.remove()); }
    setTimeout(close, ms);
    if (undo) App.lastUndo = () => { undo(); close(); };
    return close;
  }

  const I = {
    ok: '<svg viewBox="0 0 12 12"><path d="M2.5 6.2 5 8.5 9.5 3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    lock: '<svg viewBox="0 0 12 12"><rect x="2.5" y="5.5" width="7" height="5" rx="1" fill="currentColor"/><path d="M4 5.5V4a2 2 0 0 1 4 0v1.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
    x: '<svg viewBox="0 0 12 12"><path d="M3 3l6 6M9 3 3 9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    run: '<svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="14 6"/></svg>',
    wait: '<svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="1.6" fill="currentColor"/></svg>',
    play: '<svg viewBox="0 0 12 12"><path d="M3.5 2.5v7l6-3.5z" fill="currentColor"/></svg>',
    arrow: '<svg viewBox="0 0 12 12"><path d="M2 6h7M6.5 3 9.5 6l-3 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    ext: '<svg viewBox="0 0 12 12"><path d="M4.5 2.5h5v5M9.5 2.5 3 9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    down: '<svg viewBox="0 0 12 12"><path d="M3 4.5 6 7.5l3-3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    hatch: '<svg viewBox="0 0 12 12"><path d="M1 11 11 1M-2 8 8-2M4 14 14 4" stroke="currentColor" stroke-width="1.4"/></svg>',
    spark: '<svg viewBox="0 0 12 12"><path d="M6 1v3M6 8v3M1 6h3M8 6h3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  };
  const glyph = { ok: I.ok, need: I.lock, fail: I.x, run: I.run, wait: I.wait, check: I.run, budget: I.wait };
  const tagCls = { ok: 'ok', need: 'need', fail: 'fail', run: 'run', wait: '', check: 'run', budget: '' };
  const courseById = (id) => DATA.courses.find(c => c.id === id);
  const statusTag = (state, word) => `<span class="tag ${tagCls[state] || ''}">${glyph[state] || ''}${word || DATA.stateWord[state]}</span>`;
  const srcLine = (src, extra = '') => `<div class="src"><b>원문</b>${src.map((s, i) => (i ? '<span class="sep">·</span>' : '') + `<span>${s}</span>`).join('')}<span class="sep">·</span><button type="button" data-act="E">본문 확인</button>${extra}</div>`;

  // ---------- router with view transitions ----------
  const VIEWS = ['today', 'board', 'notes', 'calendar', 'courses', 'intro'];
  const TITLES = { today: '오늘', board: '보드', notes: '노트', calendar: '캘린더', courses: '과목', intro: '소개' };
  const App = window.App = { $, $$, h, E, anim, wait, reduced, store, split, receive, reel, flip, toast, I, glyph, statusTag, srcLine, courseById, params, view: null, inits: {}, onShow: {} };

  function moveNavInd(v) {
    const a = $(`.nav a[data-view="${v}"]`), ind = $('.nav-ind');
    $$('.nav a, .tabbar a').forEach(x => { if (x.dataset.view === v) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
    if (a && ind) { ind.style.opacity = 1; ind.style.transform = `translateY(${a.offsetTop}px)`; } else if (ind) ind.style.opacity = 0;
  }
  App.go = function go(v, { push = true, instant = false } = {}) {
    if (!VIEWS.includes(v)) v = 'today';
    if (App.view === v) return;
    const apply = () => {
      $$('.view').forEach(s => s.classList.toggle('on', s.dataset.view === v));
      $('#app').classList.toggle('is-rail', v === 'board');
      $('#crumb-t').textContent = TITLES[v];
      document.title = `${TITLES[v]} · LMS-BOT`;
      moveNavInd(v);
      if (!App.inits[v + 'Done'] && App.inits[v]) { App.inits[v](); App.inits[v + 'Done'] = true; }
      App.view = v;
      App.onShow[v] && App.onShow[v]();
    };
    if (push) { const u = new URL(location); u.searchParams.set('view', v); history.pushState({ v }, '', u); }
    if (!instant && document.startViewTransition && !reduced() && App.view) document.startViewTransition(apply);
    else apply();
  };
  addEventListener('popstate', () => App.go(new URLSearchParams(location.search).get('view') || 'today', { push: false }));
})();
