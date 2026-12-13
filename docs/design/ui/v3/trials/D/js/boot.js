/* boot: global navigation, shortcuts, theme, first route, morning drop */
(function () {
  'use strict';
  const L = window.LMS, { $, $$ } = L;

  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-go]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    const params = {};
    if (a.dataset.note) params.note = a.dataset.note;
    if (a.dataset.course) params.course = a.dataset.course;
    if (a.dataset.state) params.state = a.dataset.state;
    L.go(a.dataset.go, { params });
    if (a.dataset.note && L.views.notes && L.views.notes.open) L.views.notes.open(a.dataset.note);
  });
  $('#openCmd').addEventListener('click', (e) => L.cmd.open(e.currentTarget));
  $('#openCmdM').addEventListener('click', (e) => L.cmd.open(e.currentTarget));
  $('#think').addEventListener('click', () => L.panel.toggle());
  $('#needsPill').addEventListener('click', () => L.panel.toggle(true, 'needs'));
  $('#themeBtn').addEventListener('click', (e) => L.toggleTheme(e.currentTarget));
  $('#railToggle').addEventListener('click', () => { L.railPinned = !$('#app').classList.contains('is-rail'); $('#app').classList.toggle('is-rail', L.railPinned); });
  if (document.documentElement.dataset.theme === 'dark') $('#themeBtn').innerHTML = L.icon('moon');

  // keyboard: ⌘K / Ctrl+K, /, ⌘J, G-chords, [ , ?
  let chord = 0;
  document.addEventListener('keydown', (e) => {
    const typing = e.target.closest('input, textarea, [contenteditable="true"]');
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#cmd').hidden ? L.cmd.open(null, true) : L.cmd.close(); return; }
    if (mod && e.key.toLowerCase() === 'j') { e.preventDefault(); L.panel.toggle(); return; }
    if (e.key === 'Escape') { if (!$('#cmd').hidden) return L.cmd.close(); if (!$('#sheet').hidden) return L.takeover.close(); if (!$('#panel').hidden) return L.panel.toggle(false); }
    if (typing || mod || e.altKey) return;
    if (e.key === '/' && L.view !== 'notes') { e.preventDefault(); L.cmd.open(null, true); return; }
    if (e.key === '[') { L.railPinned = !$('#app').classList.contains('is-rail'); $('#app').classList.toggle('is-rail', L.railPinned); return; }
    if (e.key.toLowerCase() === 'g') { chord = performance.now(); return; }
    if (performance.now() - chord < 900) {
      const m = { t: 'today', b: 'board', n: 'notes', c: 'calendar', k: 'courses' }[e.key.toLowerCase()];
      chord = 0;
      if (m) { e.preventDefault(); e.stopImmediatePropagation(); L.go(m); }
    }
  }, true);

  addEventListener('scroll', () => $('#top').classList.toggle('scrolled', scrollY > 4), { passive: true });
  addEventListener('resize', () => L.moveInd());

  // first route
  const v = L.parseView();
  L.go(v, { noHistory: true, instant: true });
  document.fonts && document.fonts.ready.then(() => { L.moveInd(); });
  // morning drop: first open of the day on 오늘 (or ?drop=1); never in embeds or screenshots that ask for calm
  if (v === 'today' && !document.documentElement.classList.contains('embed') && L.q.get('drop') !== '0' && !L.q.get('state')) {
    const go = () => L.drop && L.drop(L.q.get('drop') === '1');
    document.fonts ? Promise.race([document.fonts.ready, L.wait(1200)]).then(go) : go();
  }
  L.demoBar && L.demoBar();
})();
