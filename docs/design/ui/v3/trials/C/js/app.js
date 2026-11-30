// Boot: nav, global keys (⌘K, ⌘J, G-chords, ⌘Z), theme (M10), reduce toggle, first view.
(() => {
  const { $, $$, E, anim, reduced, store, params, toast } = App;

  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-view], a[data-view-link]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault(); App.go(a.dataset.view || a.dataset.viewLink);
  });

  // M10 · theme switch: the new theme spreads from the pressed button
  function setTheme(next, from) {
    const apply = () => { document.documentElement.dataset.theme = next; store.set('theme', next); };
    if (!document.startViewTransition || reduced()) { apply(); return; }
    const r = from ? from.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
    const x = r.left + r.width / 2, y = r.top + r.height / 2, R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const vt = document.startViewTransition(apply);
    vt.ready.then(() => {
      document.documentElement.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] }, { duration: 520, easing: E.out, pseudoElement: '::view-transition-new(root)' });
    });
    const rays = $('#theme-ic .rays'); if (rays) rays.animate([{ transform: 'rotate(0) scale(1)', transformOrigin: '8px 8px' }, { transform: 'rotate(90deg) scale(.4)', transformOrigin: '8px 8px' }, { transform: 'rotate(180deg) scale(1)', transformOrigin: '8px 8px' }], { duration: 420, easing: E.out });
  }
  App.setTheme = setTheme;
  $('#theme-btn').onclick = (e) => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', e.currentTarget);

  const rb = $('#reduce-btn');
  const syncReduce = () => rb.setAttribute('aria-pressed', document.documentElement.classList.contains('reduce'));
  rb.onclick = () => { document.documentElement.classList.toggle('reduce'); store.set('reduce', document.documentElement.classList.contains('reduce')); syncReduce(); toast(document.documentElement.classList.contains('reduce') ? '모션 줄이기 켰어요 · 이동 없이 0.12초 페이드만' : '모션 줄이기 껐어요'); };
  syncReduce();

  $('#need-pill').onclick = () => { if (App.view !== 'today') App.go('today'); setTimeout(() => { const n = $('#needs'); n ? n.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' }) : App.panel?.toggle(true); }, 60); };
  $('#acct').onclick = () => App.panel?.toggle(true, 'conn');

  // global keys
  let gArmed = 0;
  addEventListener('keydown', (e) => {
    const typing = e.target.closest && e.target.closest('input, textarea, [contenteditable="true"]');
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); App.cmdk.open({ keyboard: true }); return; }
    if (mod && e.key.toLowerCase() === 'j') { e.preventDefault(); App.panel.toggle(); return; }
    if (mod && e.key.toLowerCase() === 'z' && !typing) { if (App.lastUndo) { e.preventDefault(); App.lastUndo(); App.lastUndo = null; } return; }
    if (typing || mod || e.altKey) return;
    if (e.key === '/' && App.view !== 'notes') { e.preventDefault(); App.cmdk.open({ keyboard: true }); return; }
    if (e.key.toLowerCase() === 'g') { gArmed = Date.now(); return; }
    if (Date.now() - gArmed < 900) {
      const m = { t: 'today', b: 'board', n: 'notes', c: 'calendar', k: 'courses' }[e.key.toLowerCase()];
      if (m) { e.preventDefault(); e.stopImmediatePropagation(); gArmed = 0; App.go(m); }
    }
  }, true);

  if (params.get('full') === '1') document.documentElement.classList.add('full');
  // first view (?view= or #hash)
  const first = params.get('view') || location.hash.slice(1) || 'today';
  App.inits.today && App.inits.today(); App.inits.todayDone = true; // 오늘 always boots (counts, sidebar)
  App.go(first, { push: false, instant: true });
  if (params.get('state') === 'auth') setTimeout(() => App.takeover.open(), 400);
  if (params.get('state') === 'resumed') setTimeout(() => App.today.loginResolved(), 300);
  if (params.get('state') === 'done') { App.today.st.inbox = []; App.today.render(); }
  if (params.get('panel') === '1') setTimeout(() => App.panel.toggle(true), 100);
  if (params.get('cmdk')) setTimeout(() => App.cmdk.open({ keyboard: true, q: params.get('cmdk') === '1' ? '' : params.get('cmdk') }), 300);
})();
