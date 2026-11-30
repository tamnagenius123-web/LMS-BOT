// 보드 — pan/zoom canvas, draggable cards/stickies, frames, arrows, tray drag (M2),
// agent cursor tidy (M3), ⌘K quiz cards, accept/undo batches. Hand-built (owner decision 4: no tldraw/React).
(() => {
  const { $, $$, h, E, anim, wait, reduced, store, toast, I, courseById, params } = App;
  const B = App.board = {};
  const KEY = 'board.v2';
  const BASE = {
    frames: [{ id: 'f1', x: 40, y: 80, w: 620, h: 470, title: '퀴즈 3 범위', sub: '8주차까지 · 12/4(금) 18:00' }],
    items: [
      { id: 'c1', type: 'lms', x: 72, y: 132, course: 'econ', kind: '공지', title: '퀴즈 3 범위: 8주차 탄력성까지', text: '12/4(금) 18:00 마감 · 10문항. 제출은 LMS에서 직접.', src: ['LMS 공지', '12/01 09:00', 'rev 1'] },
      { id: 's1', type: 'sticky', x: 404, y: 322, r: -1.5, color: 'mint', text: '탄력성 공식 손으로 다시 쓰기', by: '하린' },
      { id: 's2', type: 'sticky', x: 92, y: 346, r: 1.2, color: 'lemon', text: '가격 1%↑ → 수요량 몇 %↓ ?', by: '하린' },
      { id: 'n1', type: 'note', x: 470, y: 640, course: 'econ', title: '8주차 · 탄력성', np: '복습 노트 · 초안 · 블록 9 · 근거 3' },
      { id: 'c2', type: 'seg', x: 860, y: 560, course: 'econ', kind: '강의 구간', title: '“기말에 계산 문제로 하나 나갑니다”', time: '▶ 31:05–32:40', src: ['8주차 강의 영상', '▶ 31:05', '전사'] },
      { id: 'c3', type: 'book', x: 150, y: 660, course: 'econ', kind: '교재', title: '교재 p.142 · 가격탄력성 공식', text: 'ε = (ΔQ/Q) ÷ (ΔP/P) — 8주차 ▶ 22:10에 같은 식을 판서했어요.', src: ['교재 p.142', '▶ 22:10', '오프라인 매핑'] },
    ],
    links: [{ id: 'a1', from: 'c1', to: 's1' }],
  };
  let S = null;            // state
  const view = { x: 0, y: 0, z: 1 };
  let tool = 'v', sel = new Set(), batch = null, agentBusy = false, yieldFast = false;
  let vp, world, svg, cursor;

  const clone = (o) => JSON.parse(JSON.stringify(o));
  function load() { const s = params.get('reset') === '1' ? null : store.get(KEY, null); S = s && s.items ? s : clone(BASE); }
  function save() { store.set(KEY, { frames: S.frames.filter(f => !f.prop), items: S.items.filter(i => !i.prop), links: S.links.filter(l => !l.prop) }); }
  const byId = (id) => S.items.find(i => i.id === id) || S.frames.find(f => f.id === id);

  // ---------- markup ----------
  function shell() {
    $('#v-board').innerHTML = `
    <div class="wb" id="wb">
      <div class="wb-vp" id="wb-vp" tabindex="0" aria-label="보드 캔버스. 끌어서 이동, 스페이스+끌기로 화면 이동, ⌘± 확대">
        <div class="wb-world" id="wb-world"><svg class="wb-links" id="wb-links" aria-hidden="true"><defs>
          <marker id="mh" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" style="fill:var(--ink)"/></marker>
          <marker id="mhp" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" style="fill:var(--muted)"/></marker></defs><g id="wb-paths"></g></svg>
          <div class="guide" id="wb-guide"></div>
          <div class="acur" id="acur" hidden><svg viewBox="0 0 22 22"><path d="M3 2.5 18 9.6l-6.6 1.9L8.6 18z" fill="var(--acc)" stroke="#0a0c12" stroke-width="1.6" stroke-linejoin="round"/></svg><span class="ring"></span><span class="tagn"><span class="orb working" style="width:8px;height:8px;border-radius:50%"></span>에이전트</span></div>
        </div>
      </div>
      <header class="wb-head">
        <div class="wb-name"><span class="ic"></span><span class="t-section">기말 지도</span><span class="t-cap">보드 · 경제학 기초 · 저장됨</span></div>
        <div class="presence" title="지금 이 보드에 있는 사람"><span class="p me">하</span><span class="p ag"><span class="orb"></span></span></div>
        <div class="r">
          <button class="btn btn-acc" id="wb-tidy" type="button"><span class="orb" style="width:14px;height:14px;border-radius:50%"></span>정리 맡기기 <kbd style="background:transparent;border-color:rgba(10,12,18,.25);box-shadow:none">⌘↵</kbd></button>
          <div class="zoom"><button class="zout" type="button" aria-label="축소" data-z="-1">−</button><button class="num" id="wb-zoom" type="button" title="1 = 화면에 맞추기">100%</button><button class="zin" type="button" aria-label="확대" data-z="1">+</button></div>
          <button class="btn btn-ghost" type="button" id="wb-export">내보내기</button>
        </div>
      </header>
      <aside class="wb-tray" id="wb-tray" aria-label="수집함"><div class="tray-h"><span class="t-section">수집함</span><span class="t-mono muted">오늘</span><button class="icon-btn r" id="tray-x" type="button" aria-label="수집함 접기">${I.x}</button></div>
        <div class="tray-sub">끌어서 보드에 놓으면 원문 줄이 같이 와요</div><div class="tray-list" id="tray-list"></div></aside>
      <button class="btn btn-ghost btn-sm tray-tab" id="tray-open" type="button" hidden>수집함</button>
      <div class="wb-tools" role="toolbar" aria-label="보드 도구">
        ${[['v', '선택', '<path d="M4 3l12 6-5.5 1.6L8.8 16z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'], ['h', '손', '<path d="M6.5 10V5.5a1.2 1.2 0 0 1 2.4 0V9M8.9 9V4.2a1.2 1.2 0 0 1 2.4 0V9M11.3 9V5.2a1.2 1.2 0 0 1 2.4 0v6.3c0 2.5-1.8 4.5-4.4 4.5-1.8 0-2.9-.8-3.8-2.2L4 10.8a1.2 1.2 0 0 1 2-1.3l.5.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>'], ['s', '스티키', '<path d="M4 4h12v8l-4 4H4z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M12 16v-4h4" fill="none" stroke="currentColor" stroke-width="1.5"/>'], ['t', '텍스트', '<path d="M5 5h10M10 5v11" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>'], ['a', '화살표', '<path d="M4 15 15 5M9 5h6v6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>'], ['f', '프레임', '<rect x="3.5" y="5.5" width="13" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M3.5 3v2.5M16.5 3v2.5" stroke="currentColor" stroke-width="1.5"/>']].map(([k, l, p]) => `<button class="tb" type="button" data-tool="${k}" aria-pressed="${k === 'v'}" title="${l} (${k.toUpperCase()})" aria-label="${l}"><svg viewBox="0 0 20 20">${p}</svg><kbd>${k.toUpperCase()}</kbd></button>`).join('')}
        <span class="sep"></span><button class="btn btn-acc ag" type="button" id="wb-ask"><span class="orb" style="width:14px;height:14px;border-radius:50%"></span>에이전트</button>
      </div>
      <div class="wb-think" id="wb-think" hidden><span class="think"><span class="orb working"></span><span id="wbt-l">보드 읽는 중</span><span class="t-mono" id="wbt-t">0:00</span></span></div>
      <div class="wb-review" id="wb-review" hidden></div>
      <div class="wb-selbar" id="wb-selbar" hidden></div>
    </div>`;
    vp = $('#wb-vp'); world = $('#wb-world'); svg = $('#wb-paths'); cursor = $('#acur');
  }

  function itemHTML(it) {
    const c = it.course ? courseById(it.course) : null;
    const prop = it.prop ? `<span class="agent-chip"><span class="orb"></span>파생 · 근거 ${it.n || 2}</span>` : '';
    const pa = it.prop ? `<div class="prop-acts"><button class="y" type="button" data-accept="${it.id}" aria-label="이것만 수락">${I.ok}</button><button type="button" data-reject="${it.id}" aria-label="이것만 거절">${I.x}</button></div>` : '';
    const src = it.src ? `<div class="src"><b>원문</b>${it.src.map((s, i) => (i ? '<span class="sep">·</span>' : '') + s).join('')}</div>` : '';
    if (it.type === 'sticky') return `<div class="sticky-in ${it.prop ? 'prop' : ''}">${it.prop ? prop + '<div style="height:8px"></div>' : ''}<div class="t-sticky" ${it.prop ? '' : 'contenteditable="true" spellcheck="false"'}>${it.text}</div><span class="by">${it.prop ? '에이전트 제안' : it.by || '하린'}</span>${pa}</div>`;
    if (it.type === 'text') return `<div class="t-title" contenteditable="true" style="min-width:120px;padding:4px 6px;font-size:20px;font-weight:800;outline:none">${it.text}</div>`;
    const top = `<div class="card-top"><span class="tag ${it.type === 'seg' ? 'dashed' : 'line'}">${it.type === 'seg' ? I.play : ''}${it.kind || '노트'}</span><span class="t-cap">${c ? c.name : ''}</span>${prop}<span class="sw"></span></div>`;
    if (it.type === 'note') return `${top}<h4>${it.title}</h4><div class="np"><b>노트 임베드</b>${it.np}</div>${pa}`;
    if (it.type === 'seg') return `${top}<h4>${it.title}</h4><div class="wave">${Array.from({ length: 34 }, (_, i) => `<i class="${i > 10 && i < 22 ? 'on' : ''}" style="height:${4 + Math.round(Math.abs(Math.sin(i * 1.7)) * 14 + (i % 3) * 2)}px"></i>`).join('')}</div><p><span class="num">${it.time}</span> · 공지에는 없는 말이에요.</p>${src}${pa}`;
    return `${top}<h4>${it.title}</h4>${it.text ? `<p>${it.text}</p>` : ''}${src}${pa}`;
  }
  function mountItem(it, { hidden } = {}) {
    let el = world.querySelector(`[data-id="${it.id}"]`);
    if (!el) {
      const c = it.course ? courseById(it.course).c : it.color;
      el = h('div', { class: `wb-item ${it.type === 'sticky' ? 'sticky' : it.type === 'text' ? 'wtext' : 'wcard ' + (it.type === 'note' ? 'note' : '')} c-${c || 'mint'} ${it.prop && it.type !== 'sticky' ? 'prop' : ''}`, 'data-id': it.id, tabindex: '0', role: 'group', 'aria-label': it.title || it.text });
      world.append(el);
      bindItem(el);
    }
    el.className = el.className.replace(/\bprop\b/g, '').trim() + (it.prop && it.type !== 'sticky' ? ' prop' : '');
    el.innerHTML = itemHTML(it);
    place(el, it);
    if (hidden) el.style.opacity = 0;
    $$('[data-accept]', el).forEach(b => b.onclick = (e) => { e.stopPropagation(); acceptOne(b.dataset.accept); });
    $$('[data-reject]', el).forEach(b => b.onclick = (e) => { e.stopPropagation(); rejectOne(b.dataset.reject); });
    const ed = $('[contenteditable]', el); if (ed) ed.addEventListener('input', () => { it.text = ed.textContent; save(); });
    return el;
  }
  const place = (el, it, extra = '') => { el.style.transform = `translate(${it.x}px, ${it.y}px) rotate(${it.r || 0}deg)${extra}`; };
  function mountFrame(f) {
    let el = world.querySelector(`[data-frame="${f.id}"]`);
    if (!el) { el = h('div', { class: 'wframe', 'data-frame': f.id }); world.prepend(el); }
    el.classList.toggle('prop', !!f.prop);
    Object.assign(el.style, { transform: `translate(${f.x}px, ${f.y}px)`, width: f.w + 'px', height: f.h + 'px' });
    el.innerHTML = `<div class="frame-t"><span class="t-section">${f.title}</span><span class="t-mono">${f.sub || ''}</span>${f.prop ? `<span class="agent-chip"><span class="orb"></span>파생 · 근거 2</span>` : ''}</div>`;
    return el;
  }
  function renderAll() {
    $$('.wb-item, .wframe, .wlabel', world).forEach(e => e.remove());
    S.frames.forEach(mountFrame); S.items.forEach(it => mountItem(it)); drawLinks();
  }

  // ---------- arrows ----------
  const sizeOf = (it) => { const el = world.querySelector(`[data-id="${it.id}"]`); return el ? { w: el.offsetWidth, h: el.offsetHeight } : { w: 264, h: 160 }; };
  function anchors(a, b) {
    const sa = sizeOf(a), sb = sizeOf(b);
    const ac = { x: a.x + sa.w / 2, y: a.y + sa.h / 2 }, bc = { x: b.x + sb.w / 2, y: b.y + sb.h / 2 };
    const dx = bc.x - ac.x, dy = bc.y - ac.y;
    if (Math.abs(dx) > Math.abs(dy) * .8) { const s = Math.sign(dx) || 1; return [{ x: s > 0 ? a.x + sa.w : a.x, y: ac.y, nx: s, ny: 0 }, { x: s > 0 ? b.x - 6 : b.x + sb.w + 6, y: bc.y, nx: -s, ny: 0 }]; }
    const s = Math.sign(dy) || 1; return [{ x: ac.x, y: s > 0 ? a.y + sa.h : a.y, nx: 0, ny: s }, { x: bc.x, y: s > 0 ? b.y - 6 : b.y + sb.h + 6, nx: 0, ny: -s }];
  }
  function linkPath(l) {
    const a = byId(l.from), b = byId(l.to); if (!a || !b) return null;
    let [p, q] = anchors(a, b); let k = Math.max(50, Math.hypot(q.x - p.x, q.y - p.y) * .35);
    if (l.arc === 'top') { const sa = sizeOf(a), sb = sizeOf(b); p = { x: a.x + sa.w / 2, y: a.y, nx: 0, ny: -1 }; q = { x: b.x + sb.w / 2, y: b.y - 6, nx: 0, ny: -1 }; k = 76; }
    const c1 = { x: p.x + p.nx * k, y: p.y + p.ny * k }, c2 = { x: q.x + q.nx * k, y: q.y + q.ny * k };
    const mid = { x: .125 * p.x + .375 * c1.x + .375 * c2.x + .125 * q.x, y: .125 * p.y + .375 * c1.y + .375 * c2.y + .125 * q.y };
    return { d: `M${p.x} ${p.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${q.x} ${q.y}`, p, q, mid };
  }
  function drawLinks(only) {
    S.links.forEach(l => {
      if (only && !only.has(l.from) && !only.has(l.to)) return;
      const g = linkPath(l); if (!g) return;
      let path = svg.querySelector(`[data-link="${l.id}"]`);
      if (!path) { path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.dataset.link = l.id; svg.append(path); }
      path.setAttribute('class', 'ln' + (l.prop ? ' prop' : ''));
      path.setAttribute('d', g.d);
      if (!path.dataset.drawing) path.setAttribute('marker-end', l.prop ? 'url(#mhp)' : 'url(#mh)');
      let dot = svg.querySelector(`[data-dot="${l.id}"]`);
      if (!dot) { dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); dot.dataset.dot = l.id; dot.setAttribute('class', 'end'); dot.setAttribute('r', 4); svg.append(dot); }
      dot.setAttribute('cx', g.p.x); dot.setAttribute('cy', g.p.y);
      if (l.label) {
        let lb = world.querySelector(`[data-lbl="${l.id}"]`);
        if (!lb) { lb = h('div', { class: 'wlabel', 'data-lbl': l.id }); world.append(lb); }
        lb.classList.toggle('prop', !!l.prop);
        lb.innerHTML = `${l.prop ? '' : `<span class="ok-chk">${I.ok}</span>`}<span>${l.label}</span>${l.prop ? `<span class="acts"><button class="y" type="button" aria-label="이 연결 수락">${I.ok}</button><button type="button" aria-label="이 연결 거절">${I.x}</button></span>` : ''}`;
        lb.style.left = g.mid.x + 'px'; lb.style.top = g.mid.y + 'px';
        const [y, n] = $$('.acts button', lb); if (y) { y.onclick = () => acceptOne(l.id); n.onclick = () => rejectOne(l.id); }
        lb.onmouseenter = () => path.classList.add('hl'); lb.onmouseleave = () => path.classList.remove('hl');
      }
    });
  }
  function drawIn(l, delay = 0) {
    const path = svg.querySelector(`[data-link="${l.id}"]`); if (!path) return;
    const L = path.getTotalLength(); path.dataset.drawing = '1'; path.removeAttribute('marker-end');
    const dash = path.style.strokeDasharray; path.style.strokeDasharray = `${L}`; path.style.strokeDashoffset = L;
    const a = anim(path, [{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { duration: 420, delay, easing: E.out, fill: 'both' });
    setTimeout(() => { path.setAttribute('marker-end', l.prop ? 'url(#mhp)' : 'url(#mh)'); }, delay + (reduced() ? 0 : 336));
    (a ? a.finished : Promise.resolve()).then(() => { a && a.cancel(); path.style.strokeDasharray = dash; path.style.strokeDashoffset = ''; delete path.dataset.drawing; });
    const lb = world.querySelector(`[data-lbl="${l.id}"]`); if (lb) anim(lb, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.9)' }, { opacity: 1, transform: 'translate(-50%,-50%)' }], { duration: 490, delay: delay + 300, easing: E.snap, fill: 'backwards' });
  }

  // ---------- view: pan / zoom ----------
  function applyView() {
    world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
    vp.style.backgroundPosition = `${view.x}px ${view.y}px`;
    vp.style.backgroundSize = `${20 * view.z}px ${20 * view.z}px`;
    world.classList.toggle('far', view.z < .55);
    const zl = $('#wb-zoom'); if (zl) zl.textContent = Math.round(view.z * 100) + '%';
    cursor.style.setProperty('--iz', 1 / view.z);
    placeSelbar();
  }
  function zoomAt(z, cx, cy) {
    z = Math.max(.3, Math.min(2, z));
    const r = vp.getBoundingClientRect(); const px = (cx ?? r.left + r.width / 2) - r.left, py = (cy ?? r.top + r.height / 2) - r.top;
    const wx = (px - view.x) / view.z, wy = (py - view.y) / view.z;
    view.z = z; view.x = px - wx * z; view.y = py - wy * z; applyView();
  }
  function fit(animated) {
    const xs = [...S.items, ...S.frames].map(i => { const s = i.w ? { w: i.w, h: i.h } : sizeOf(i); return [i.x, i.y - (i.w ? 40 : 0), i.x + s.w, i.y + s.h]; });
    const minx = Math.min(...xs.map(a => a[0])), miny = Math.min(...xs.map(a => a[1])), maxx = Math.max(...xs.map(a => a[2])), maxy = Math.max(...xs.map(a => a[3]));
    const r = vp.getBoundingClientRect(); const trayW = innerWidth > 760 && !$('#wb-tray').classList.contains('closed') ? 292 : 0;
    const aw = r.width - trayW - 48, ah = r.height - 64 - 90;
    if (aw < 50 || ah < 50) return;
    const z = Math.max(.3, Math.min(1, aw / (maxx - minx), ah / (maxy - miny)));
    const to = { z, x: trayW + 24 + (aw - (maxx - minx) * z) / 2 - minx * z, y: 64 + 14 + (ah - (maxy - miny) * z) / 2 - miny * z };
    if (!animated || reduced()) { Object.assign(view, to); applyView(); return; }
    const from = { ...view }; tween(420, ez.io, (t) => { view.x = from.x + (to.x - from.x) * t; view.y = from.y + (to.y - from.y) * t; view.z = from.z + (to.z - from.z) * t; applyView(); });
  }
  const toWorld = (cx, cy) => { const r = vp.getBoundingClientRect(); return { x: (cx - r.left - view.x) / view.z, y: (cy - r.top - view.y) / view.z }; };
  const toScreen = (wx, wy) => { const r = vp.getBoundingClientRect(); return { x: r.left + view.x + wx * view.z, y: r.top + view.y + wy * view.z }; };

  // ---------- easing + tween (rAF) for curved agent paths ----------
  function bez(x1, y1, x2, y2) { return (t) => { let lo = 0, hi = 1, u = t; for (let i = 0; i < 20; i++) { u = (lo + hi) / 2; const x = 3 * (1 - u) ** 2 * u * x1 + 3 * (1 - u) * u * u * x2 + u ** 3; if (x < t) lo = u; else hi = u; } return 3 * (1 - u) ** 2 * u * y1 + 3 * (1 - u) * u * u * y2 + u ** 3; }; }
  const ez = { io: bez(.2, 0, 0, 1), out: bez(.05, .7, .1, 1), inout: bez(.65, 0, .35, 1) };
  function tween(dur, ease, fn) {
    if (reduced()) { fn(1); return Promise.resolve(); }
    return new Promise(res => { const t0 = performance.now(); const step = (now) => { const d = yieldFast ? Math.min(dur, 280) : dur; const t = Math.min(1, (now - t0) / d); fn(ease(t)); if (t < 1) requestAnimationFrame(step); else res(); }; requestAnimationFrame(step); });
  }

  // ---------- item drag: 1:1, velocity tilt, lift, 8px settle ----------
  function bindItem(el) {
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || tool === 'h' || spaceDown) return;
      const it = byId(el.dataset.id); if (!it) return;
      if (tool === 'a') { e.stopPropagation(); arrowPick(it); return; }
      if (e.target.closest('[contenteditable="true"]') && document.activeElement === e.target.closest('[contenteditable]')) return;
      if (e.target.closest('button')) return;
      e.stopPropagation(); e.preventDefault();
      if (agentBusy) yieldFast = true;
      if (!e.shiftKey && !sel.has(it.id)) setSel([it.id]); else if (e.shiftKey) { sel.has(it.id) ? sel.delete(it.id) : sel.add(it.id); setSel([...sel]); }
      const group = [...sel].map(byId).filter(i => i && i.x != null && !i.w);
      const starts = group.map(g => ({ g, x: g.x, y: g.y, el: world.querySelector(`[data-id="${g.id}"]`) }));
      const p0 = toWorld(e.clientX, e.clientY); let last = { x: e.clientX, t: performance.now() }, vx = 0, tilt = 0, lift = 1, moved = false;
      el.setPointerCapture(e.pointerId);
      starts.forEach(s => s.el.classList.add('drag'));
      const ids = new Set(group.map(g => g.id));
      const mv = (ev) => {
        const p = toWorld(ev.clientX, ev.clientY), dx = p.x - p0.x, dy = p.y - p0.y;
        if (!moved && Math.hypot(dx, dy) < 2) return; moved = true;
        const now = performance.now(); const inst = (ev.clientX - last.x) / Math.max(1, now - last.t) * 16; last = { x: ev.clientX, t: now };
        vx = vx + (inst - vx) * .3; tilt = tilt + (Math.max(-6, Math.min(6, vx * .5)) - tilt) * .2; lift = lift + (1.04 - lift) * .35;
        starts.forEach(s => { s.g.x = s.x + dx; s.g.y = s.y + dy; const base = s.g.type === 'sticky' ? 2 : 0; s.el.style.transform = `translate(${s.g.x}px, ${s.g.y}px) rotate(${(s.g.r || 0) + (reduced() ? 0 : tilt + base)}deg) scale(${reduced() ? 1 : lift})`; });
        drawLinks(ids); placeSelbar();
      };
      const up = () => {
        el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
        starts.forEach(s => {
          s.el.classList.remove('drag');
          if (!moved) { place(s.el, s.g); return; }
          const from = s.el.style.transform; s.g.x = Math.round(s.g.x / 8) * 8; s.g.y = Math.round(s.g.y / 8) * 8; // lib demo.js:118 8px snap
          place(s.el, s.g);
          anim(s.el, [{ transform: from }, { transform: s.el.style.transform }], { duration: 530, easing: E.settle });
        });
        drawLinks(ids); save(); placeSelbar();
      };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    });
    el.addEventListener('dblclick', (e) => { const ed = $('[contenteditable]', el); if (ed) { ed.focus(); document.getSelection().selectAllChildren(ed); } });
  }

  // ---------- selection + floating bar ----------
  function setSel(ids) {
    sel = new Set(ids);
    $$('.wb-item', world).forEach(e => e.classList.toggle('sel', sel.has(e.dataset.id)));
    placeSelbar(true);
  }
  function placeSelbar(rebuild) {
    const bar = $('#wb-selbar'); if (!bar) return;
    if (!sel.size || agentBusy) { bar.hidden = true; return; }
    const els = [...sel].map(id => world.querySelector(`[data-id="${id}"]`)).filter(Boolean); if (!els.length) { bar.hidden = true; return; }
    const rs = els.map(e => e.getBoundingClientRect()), wr = $('#wb').getBoundingClientRect();
    const x = (Math.min(...rs.map(r => r.left)) + Math.max(...rs.map(r => r.right))) / 2 - wr.left, y = Math.min(...rs.map(r => r.top)) - wr.top - 14;
    if (rebuild || bar.hidden) {
      bar.innerHTML = `<button class="ask" type="button" data-sb="ask"><span class="orb"></span>에이전트에게 묻기</button><button type="button" data-sb="sum">요약</button><button type="button" data-sb="link">연결 찾기</button><button type="button" data-sb="group">주제별 묶기</button><button type="button" data-sb="note">노트로 만들기</button><button type="button" data-sb="quiz">퀴즈</button><button type="button" data-sb="date">날짜 제안</button><span class="sep"></span>${['mint', 'lemon', 'sky', 'rose', 'lilac', 'peach'].map(c => `<span class="sw c-${c}" role="button" tabindex="0" data-color="${c}" aria-label="색 ${c}"></span>`).join('')}`;
      $$('[data-sb]', bar).forEach(b => b.onclick = () => selAction(b.dataset.sb));
      $$('[data-color]', bar).forEach(b => b.onclick = () => { [...sel].map(byId).filter(i => i.type === 'sticky' && !i.prop).forEach(i => { i.color = b.dataset.color; const el = world.querySelector(`[data-id="${i.id}"]`); el.className = el.className.replace(/c-\w+/, 'c-' + i.color); }); save(); });
      if (bar.hidden) { bar.hidden = false; anim(bar, [{ opacity: 0, transform: 'translate(-50%, calc(-100% + 6px))' }, { opacity: 1, transform: 'translate(-50%, -100%)' }], { duration: 180, easing: E.out }); }
    }
    bar.style.left = Math.max(260, Math.min(wr.width - 260, x)) + 'px'; bar.style.top = Math.max(110, y) + 'px';
  }
  function selAction(k) {
    if (k === 'link' || k === 'group' || k === 'ask') return agentTidy();
    if (k === 'quiz') return dropQuizCards();
    if (k === 'note') { App.go('notes'); return; }
    if (k === 'date') { App.go('calendar'); return; }
    if (k === 'sum') { addAgentSticky('선택한 카드 요약: 퀴즈 3은 8주차 탄력성까지, 31:05에서 계산 문제 예고.'); }
  }

  // ---------- canvas pointer: pan, marquee, tools ----------
  let spaceDown = false, arrowFrom = null;
  function bindCanvas() {
    vp.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.wb-item, .wlabel')) return;
      if (agentBusy) yieldFast = true;
      const panMode = tool === 'h' || spaceDown || e.button === 1 || e.pointerType === 'touch';
      if (tool === 's' && !panMode) { const p = toWorld(e.clientX, e.clientY); addSticky(p.x - 94, p.y - 40); setTool('v'); return; }
      if (tool === 't' && !panMode) { const p = toWorld(e.clientX, e.clientY); addText(p.x, p.y); setTool('v'); return; }
      vp.setPointerCapture(e.pointerId);
      if (panMode) {
        vp.classList.add('panning'); const s = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
        const mv = (ev) => { view.x = s.vx + ev.clientX - s.x; view.y = s.vy + ev.clientY - s.y; applyView(); };
        const up = () => { vp.classList.remove('panning'); vp.removeEventListener('pointermove', mv); vp.removeEventListener('pointerup', up); };
        vp.addEventListener('pointermove', mv); vp.addEventListener('pointerup', up); return;
      }
      // marquee (or frame draw with F)
      const r0 = $('#wb').getBoundingClientRect(); const sx = e.clientX, sy = e.clientY;
      const box = h('div', { class: 'marquee' }); $('#wb').append(box); if (!e.shiftKey) setSel([]);
      const mv = (ev) => { const x = Math.min(sx, ev.clientX) - r0.left, y = Math.min(sy, ev.clientY) - r0.top; Object.assign(box.style, { left: x + 'px', top: y + 'px', width: Math.abs(ev.clientX - sx) + 'px', height: Math.abs(ev.clientY - sy) + 'px' }); };
      const up = (ev) => {
        vp.removeEventListener('pointermove', mv); vp.removeEventListener('pointerup', up); const b = box.getBoundingClientRect(); box.remove();
        if (b.width < 6 && b.height < 6) return;
        if (tool === 'f') { const a = toWorld(b.left, b.top), z = toWorld(b.right, b.bottom); const f = { id: 'f' + Date.now(), x: Math.round(a.x / 8) * 8, y: Math.round(a.y / 8) * 8, w: Math.round((z.x - a.x) / 8) * 8, h: Math.round((z.y - a.y) / 8) * 8, title: '새 프레임', sub: '' }; S.frames.push(f); const el = mountFrame(f); anim(el, [{ clipPath: 'inset(0 100% 100% 0 round 16px)' }, { clipPath: 'inset(0 0 0 0 round 16px)' }], { duration: 420, easing: E.reveal }); save(); setTool('v'); return; }
        const hit = $$('.wb-item', world).filter(el => { const r = el.getBoundingClientRect(); return r.right > b.left && r.left < b.right && r.bottom > b.top && r.top < b.bottom; }).map(el => el.dataset.id);
        setSel([...new Set([...(ev.shiftKey ? sel : []), ...hit])]);
      };
      vp.addEventListener('pointermove', mv); vp.addEventListener('pointerup', up);
    });
    vp.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) zoomAt(view.z * Math.exp(-e.deltaY * .0025), e.clientX, e.clientY);
      else { view.x -= e.deltaX; view.y -= e.deltaY; applyView(); }
    }, { passive: false });
    addEventListener('keydown', (e) => {
      if (App.view !== 'board') return;
      if (!document.getElementById('cmdk').hidden || !document.getElementById('takeover').hidden) return;
      const typing = e.target.closest('[contenteditable="true"], input, textarea');
      if (e.code === 'Space' && !typing) { spaceDown = true; vp.classList.add('pan'); e.preventDefault(); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); agentTidy(); return; }
      if ((e.metaKey || e.ctrlKey) && (e.key === '=' || e.key === '+')) { e.preventDefault(); zoomAt(view.z * 1.2); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === '-') { e.preventDefault(); zoomAt(view.z / 1.2); return; }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) { if (e.key === 'Escape' && typing) e.target.blur(); return; }
      if (batch && e.key === 'Enter') { e.preventDefault(); acceptAll(); return; }
      if (batch && e.key === 'Escape') { e.preventDefault(); rejectAll(); return; }
      if (e.key === 'Escape') { setSel([]); setTool('v'); return; }
      const k = e.key.toLowerCase();
      if ('vhstaf'.includes(k) && k.length === 1) setTool(k);
      if (k === '1') fit(true);
      if (k === '2' && sel.size) zoomToSel();
      if ((k === 'backspace' || k === 'delete') && sel.size) { const del = [...sel].map(byId).filter(i => i && (i.type === 'sticky' || i.type === 'text') && !i.prop); if (!del.length) { toast('LMS 카드는 지우지 않아요 · 보드에서 빼기만 할 수 있어요'); return; } const before = clone(S); S.items = S.items.filter(i => !del.includes(i)); S.links = S.links.filter(l => !del.some(d => d.id === l.from || d.id === l.to)); renderAll(); save(); setSel([]); toast(`스티키 ${del.length}개를 지웠어요`, { undo: () => { S = before; renderAll(); save(); } }); }
    });
    addEventListener('keyup', (e) => { if (e.code === 'Space') { spaceDown = false; vp.classList.remove('pan'); } });
  }
  function zoomToSel() { const els = [...sel].map(id => world.querySelector(`[data-id="${id}"]`)); const rs = els.map(e => e.getBoundingClientRect()); const cx = (Math.min(...rs.map(r => r.left)) + Math.max(...rs.map(r => r.right))) / 2, cy = (Math.min(...rs.map(r => r.top)) + Math.max(...rs.map(r => r.bottom))) / 2; zoomAt(Math.min(1.4, view.z * 1.5), cx, cy); }
  function setTool(t) { tool = t; $$('.wb-tools .tb').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === t)); vp.classList.toggle('tool-h', t === 'h'); vp.style.cursor = t === 's' || t === 't' || t === 'f' ? 'crosshair' : ''; if (t === 'a') toast('화살표: 시작 카드 → 끝 카드를 차례로 누르세요'); arrowFrom = null; }
  function arrowPick(it) {
    if (!arrowFrom) { arrowFrom = it; setSel([it.id]); return; }
    if (arrowFrom.id === it.id) return;
    const l = { id: 'a' + Date.now(), from: arrowFrom.id, to: it.id }; S.links.push(l); drawLinks(); drawIn(l); save(); arrowFrom = null; setTool('v');
    toast('화살표를 그렸어요', { undo: () => { S.links = S.links.filter(x => x !== l); svg.querySelector(`[data-link="${l.id}"]`)?.remove(); svg.querySelector(`[data-dot="${l.id}"]`)?.remove(); save(); } });
  }
  function addSticky(x, y, text = '') {
    const it = { id: 's' + Date.now(), type: 'sticky', x: Math.round(x / 8) * 8, y: Math.round(y / 8) * 8, r: (Math.random() - .5) * 3, color: ['mint', 'lemon', 'sky', 'rose', 'lilac', 'peach'][S.items.length % 6], text: text || '', by: '하린' };
    S.items.push(it); const el = mountItem(it);
    anim(el, [{ transform: `translate(${it.x}px, ${it.y - 30}px) rotate(${it.r - 6}deg) scale(1.04)`, opacity: 0 }, { transform: el.style.transform, opacity: 1 }], { duration: 530, easing: E.settle });
    const ed = $('[contenteditable]', el); setTimeout(() => ed && ed.focus(), 60); setSel([it.id]); save();
    return it;
  }
  B.addSticky = () => { const r = vp.getBoundingClientRect(); const p = toWorld(r.left + r.width / 2, r.top + r.height / 2); addSticky(p.x - 94, p.y - 75, ''); };
  function addText(x, y) { const it = { id: 't' + Date.now(), type: 'text', x, y, text: '제목' }; S.items.push(it); const el = mountItem(it); const ed = $('[contenteditable]', el); setTimeout(() => { ed.focus(); document.getSelection().selectAllChildren(ed); }, 30); save(); }

  // ---------- tray → board (M2 magnetic snap) ----------
  function trayItems() { const t = App.today?.st; const list = [...(t ? t.inbox : DATA.inbox)]; return list.filter(x => !S.items.some(i => i.from === x.id)); }
  function renderTray() {
    const l = $('#tray-list'); if (!l) return;
    const items = trayItems();
    l.innerHTML = items.length ? items.map(x => { const c = courseById(x.course); return `<div class="titem c-${c.c}" data-tid="${x.id}" tabindex="0" role="button" aria-label="${x.title} — 보드로 끌기"><span class="tag ${x.kind === '영상에서만' ? 'dashed' : 'line'}">${x.kind}</span> <span class="t-cap muted">${c.name}</span><b>${x.title}</b>${App.srcLine(x.src)}</div>`; }).join('') : `<p class="t-cap muted" style="padding:8px 4px">오늘 온 것을 모두 보드에 올렸어요.</p>`;
    $$('.titem', l).forEach(bindTray);
  }
  function slots() {
    const out = [];
    S.frames.forEach(f => { const cols = Math.max(1, Math.floor((f.w - 16) / 296)), rows = Math.max(1, Math.floor((f.h - 40) / 200)); for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const s = { f, x: f.x + 24 + c * 296, y: f.y + 40 + r * 200, w: 264, h: 168 }; const busy = S.items.some(i => { const z = sizeOf(i); return i.x < s.x + s.w - 30 && i.x + z.w > s.x + 30 && i.y < s.y + s.h - 30 && i.y + z.h > s.y + 30; }); if (!busy) out.push(s); } });
    return out;
  }
  function bindTray(t) {
    t.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return; e.preventDefault();
      const x = trayItems().find(i => i.id === t.dataset.tid); if (!x) return;
      const c = courseById(x.course);
      const it = { id: 'c' + Date.now(), from: x.id, type: x.kind === '영상에서만' ? 'seg' : 'lms', course: x.course, kind: x.kind, title: x.title, text: x.sum, time: x.video ? '▶ 18:42' : null, src: x.src };
      const g = h('div', { class: 'drag-ghost' }, h('div', { class: `wcard c-${c.c}`, html: itemHTML(it) }));
      document.body.append(g);
      const tb = t.getBoundingClientRect();
      const off = { x: e.clientX - tb.left, y: e.clientY - tb.top };
      let pos = { x: tb.left, y: tb.top }, vx = 0, tilt = 0, lift = 1, last = { x: e.clientX, t: performance.now() };
      const z = view.z; g.firstChild.style.transformOrigin = '0 0';
      const draw = () => { g.style.transform = `translate(${pos.x}px, ${pos.y}px) rotate(${reduced() ? 0 : tilt}deg) scale(${(reduced() ? 1 : lift) * z})`; };
      draw();
      // tray gap closes (FLIP)
      const sibs = $$('.titem', $('#tray-list')).filter(s => s !== t);
      App.flip(sibs, () => { t.style.display = 'none'; }, { dur: 280 });
      const fr = slots(); const slotEls = fr.map(s => { const el = h('div', { class: 'slot' }); Object.assign(el.style, { transform: `translate(${s.x}px, ${s.y}px)`, width: s.w + 'px', height: s.h + 'px' }); world.append(el); return el; });
      let lit = -1;
      const mv = (ev) => {
        const now = performance.now(); const inst = (ev.clientX - last.x) / Math.max(1, now - last.t) * 16; last = { x: ev.clientX, t: now };
        vx += (inst - vx) * .3; tilt += (Math.max(-6, Math.min(6, vx * .5)) - tilt) * .2; lift += (1.04 - lift) * .35;
        let px = ev.clientX - off.x * z, py = ev.clientY - off.y * z; lit = -1;
        let best = null, bd = 1e9;
        fr.forEach((s, i) => { const sp = toScreen(s.x, s.y); const d = Math.hypot(sp.x - px, sp.y - py); if (d < bd) { bd = d; best = { i, sp }; } });
        if (best && bd < 72) { const k = (1 - bd / 72) ** 2 * .85; px += (best.sp.x - px) * k; py += (best.sp.y - py) * k; lit = best.i; }
        slotEls.forEach((el, i) => el.classList.toggle('lit', i === lit));
        pos = { x: px, y: py }; draw();
      };
      const up = (ev) => {
        removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
        const tray = $('#wb-tray').getBoundingClientRect();
        const overTray = ev.clientX < tray.right && ev.clientX > tray.left && !$('#wb-tray').classList.contains('closed');
        if (overTray) { // FLIP home
          const a = g.animate([{ transform: g.style.transform }, { transform: `translate(${tb.left}px, ${tb.top}px) rotate(0) scale(${z})` }], { duration: 280, easing: E.io, fill: 'forwards' });
          a.finished.then(() => { g.remove(); slotEls.forEach(s => s.remove()); App.flip(sibs, () => { t.style.display = ''; }, { dur: 280 }); });
          return;
        }
        let wpos, ease = E.settle, dur = 530, frameHit = null;
        if (lit >= 0) { wpos = { x: fr[lit].x, y: fr[lit].y }; ease = E.snap; dur = 490; frameHit = fr[lit].f; }
        else { const w = toWorld(pos.x, pos.y); wpos = { x: Math.round(w.x / 8) * 8, y: Math.round(w.y / 8) * 8 }; }
        const sp = toScreen(wpos.x, wpos.y);
        const a = g.animate([{ transform: g.style.transform }, { transform: `translate(${sp.x}px, ${sp.y}px) rotate(0) scale(${z})` }], { duration: reduced() ? 1 : dur, easing: ease, fill: 'forwards' });
        a.finished.then(() => {
          g.remove(); slotEls.forEach(s => s.remove());
          it.x = wpos.x; it.y = wpos.y; S.items.push(it); mountItem(it); save(); renderTray();
          if (frameHit) { const fl = world.querySelector(`[data-frame="${frameHit.id}"] .frame-t`); anim(fl, [{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: .4 }, { transform: 'scale(1)' }], { duration: 360, easing: E.io }); }
          toast(frameHit ? `‘${frameHit.title}’에 넣었어요 · 원문 줄 유지` : '보드에 올렸어요 · 원문 줄 유지', { undo: () => { S.items = S.items.filter(i => i !== it); world.querySelector(`[data-id="${it.id}"]`)?.remove(); save(); renderTray(); } });
        });
      };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
  }
  B.receiveFromToday = (x) => {
    if (!S) load();
    const it = { id: 'c' + Date.now(), from: x.id, type: x.kind === '영상에서만' ? 'seg' : 'lms', course: x.course, kind: x.kind, title: x.title, text: x.sum, time: x.video ? '▶ 18:42' : null, src: x.src, x: 1120, y: 120 + (S.items.filter(i => i.from).length % 3) * 200, fresh: true };
    S.items.push(it); save(); if (world) { mountItem(it); renderTray(); }
  };
  B.undoFromToday = (x) => { S.items = S.items.filter(i => i.from !== x.id); save(); if (world) { renderAll(); renderTray(); } };

  // ---------- agent: batch, cursor, tidy (M3) ----------
  function think(label, on = true) {
    const t = $('#wb-think'); if (!on) { const a = anim(t, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' }); (a ? a.finished : Promise.resolve()).then(() => { t.hidden = true; a && a.cancel(); }); return; }
    $('#wbt-l').textContent = label;
    if (t.hidden) { t.hidden = false; anim($('.think', t), [{ clipPath: 'inset(0 50% 0 50% round 18px)' }, { clipPath: 'inset(0 0 0 0 round 18px)' }], { duration: 320, easing: E.out }); const t0 = performance.now(); clearInterval(think.iv); think.iv = setInterval(() => { $('#wbt-t').textContent = `0:${String(Math.floor((performance.now() - t0) / 1000)).padStart(2, '0')}`; }, 250); }
    else anim($('#wbt-l'), [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: E.out });
  }
  const cur = { x: 0, y: 0 };
  function setCur(x, y, rot = 0) { cur.x = x; cur.y = y; cursor.style.transform = `translate(${x}px, ${y}px) scale(var(--iz, 1)) rotate(${rot}deg)`; }
  const dScale = (d) => d <= 50 ? .8 : d <= 100 ? .8 + (d - 50) / 50 * .2 : d <= 200 ? 1 + (d - 100) / 100 * .3 : d <= 300 ? 1.3 + (d - 200) / 100 * .2 : Math.min(1.6, 1.5 + (d - 300) / 100 * .1);
  function arcTo(x, y, speed = 1, carry) {
    const sx = cur.x, sy = cur.y, d = Math.hypot(x - sx, y - sy) * view.z; const dur = 300 * dScale(d) * speed; // --agent-move × distanceScale (table:25), ≤1.6×
    const lift = Math.min(90, d * .18); const cx = (sx + x) / 2, cy = Math.min(sy, y) - lift;
    return tween(dur, ez.inout, (t) => {
      const px = (1 - t) ** 2 * sx + 2 * (1 - t) * t * cx + t * t * x, py = (1 - t) ** 2 * sy + 2 * (1 - t) * t * cy + t * t * y;
      setCur(px, py);
      if (carry) { const tilt = Math.sin(Math.PI * t) * 4 * Math.sign(x - sx || 1); carry.it.x = px - carry.ox; carry.it.y = py - carry.oy; carry.el.style.transform = `translate(${carry.it.x}px, ${carry.it.y}px) rotate(${tilt}deg) scale(1.03)`; drawLinks(new Set([carry.it.id])); }
    });
  }
  async function ring() { const r = $('.ring', cursor); anim(r, [{ opacity: .9, transform: 'scale(.4)' }, { opacity: 0, transform: 'scale(1.4)' }], { duration: 300, easing: E.out }); await wait(150); }
  async function moveCard(id, to) {
    const it = byId(id), el = world.querySelector(`[data-id="${id}"]`); if (!it || !el) return;
    await arcTo(it.x + 40, it.y + 24, .8); await ring();
    el.classList.add('drag'); anim(el, [{ transform: el.style.transform }, { transform: el.style.transform + ' scale(1.03)' }], { duration: 90, fill: 'forwards' }); await wait(90);
    await arcTo(to.x + 40, to.y + 24, 1, { it, el, ox: 40, oy: 24 });
    el.getAnimations().forEach(a => a.cancel());
    const from = el.style.transform; it.x = to.x; it.y = to.y; place(el, it); el.classList.remove('drag');
    anim(el, [{ transform: from }, { transform: el.style.transform }], { duration: 530, easing: E.settle });
    drawLinks(new Set([id])); await wait(90);
  }
  function startBatch(kind) { batch = { kind, before: clone({ items: S.items, frames: S.frames, links: S.links }), ids: [] }; }
  function review(text) {
    const r = $('#wb-review'); r.hidden = false;
    r.innerHTML = `<span class="orb"></span><span class="tx">${text}<span class="t-mono">근거 2 · run b21c</span></span><button class="btn btn-ghost btn-sm more" type="button" id="rv-one">하나씩</button><button class="btn btn-ghost btn-sm" type="button" id="rv-no">거절 <kbd>Esc</kbd></button><button class="btn btn-acc btn-sm" type="button" id="rv-yes">모두 수락 <kbd>↵</kbd></button><button class="mini" type="button" id="rv-min" aria-label="제안 바 접기" aria-expanded="true">${I.down}</button>`;
    r.dataset.n = '제안 확인하기';
    $('#rv-min').onclick = () => { const m = r.classList.toggle('min'); $('#rv-min').setAttribute('aria-expanded', !m); $('#rv-min').style.transform = m ? 'rotate(180deg)' : ''; };
    anim(r, [{ opacity: 0, transform: 'translate(-50%, 12px)' }, { opacity: 1, transform: 'translate(-50%, 0)' }], { duration: 350, easing: E.sheet });
    $('#rv-yes').onclick = acceptAll; $('#rv-no').onclick = rejectAll;
    $('#rv-one').onclick = () => { toast('카드·연결 위에 올리면 ✓ ✕ 가 나와요'); const first = world.querySelector('.wlabel.prop, .wb-item .prop-acts'); first && first.closest('.wb-item, .wlabel')?.scrollIntoView?.({ block: 'center' }); };
  }
  function hideReview() { const r = $('#wb-review'); if (r.hidden) return; const a = anim(r, [{ opacity: 1 }, { opacity: 0, transform: 'translate(-50%, 8px)' }], { duration: 245, easing: E.in, fill: 'forwards' }); (a ? a.finished : Promise.resolve()).then(() => { r.hidden = true; a && a.cancel(); }); }
  function settleProps() { const any = S.items.some(i => i.prop) || S.links.some(l => l.prop) || S.frames.some(f => f.prop); if (!any && batch) { batch = null; hideReview(); } }
  function acceptOne(id) {
    const o = byId(id) || S.links.find(l => l.id === id); if (!o) return; delete o.prop;
    if (S.links.includes(o)) drawLinks(); else if (o.w) mountFrame(o); else mountItem(o);
    save(); settleProps();
  }
  function rejectOne(id) {
    const l = S.links.find(x => x.id === id);
    if (l) { S.links = S.links.filter(x => x !== l); svg.querySelector(`[data-link="${id}"]`)?.remove(); svg.querySelector(`[data-dot="${id}"]`)?.remove(); world.querySelector(`[data-lbl="${id}"]`)?.remove(); }
    else { S.items = S.items.filter(i => i.id !== id); const el = world.querySelector(`[data-id="${id}"]`); if (el) { const a = anim(el, [{ opacity: 1 }, { opacity: 0, transform: el.style.transform + ' scale(.96)' }], { duration: 200, easing: E.in, fill: 'forwards' }); (a ? a.finished : Promise.resolve()).then(() => el.remove()); } }
    save(); settleProps();
  }
  function acceptAll() {
    if (!batch) return; const b = batch;
    S.items.forEach(i => delete i.prop); S.links.forEach(l => delete l.prop); S.frames.forEach(f => delete f.prop);
    renderAll(); save(); batch = null; hideReview();
    $$('.wlabel .ok-chk', world).forEach((c, i) => anim(c, [{ transform: 'scale(.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 490, delay: i * 60, easing: E.snap, fill: 'backwards' }));
    App.panel.log(`보드 ‘기말 지도’ · 에이전트 제안 수락 (${b.kind})`, true);
    toast('수락했어요 · 확정으로 바뀌었어요', { undo: () => { S = { ...S, ...clone(b.before) }; renderAll(); save(); } });
  }
  function rejectAll() {
    if (!batch) return; const before = batch.before; batch = null; hideReview();
    // FLIP every moved card back, remove proposals
    const moved = S.items.filter(i => { const o = before.items.find(x => x.id === i.id); return o && (o.x !== i.x || o.y !== i.y); });
    const firsts = new Map(moved.map(i => [i.id, world.querySelector(`[data-id="${i.id}"]`).style.transform]));
    S = { ...S, ...clone(before) }; renderAll(); save();
    moved.forEach(i => { const el = world.querySelector(`[data-id="${i.id}"]`); anim(el, [{ transform: firsts.get(i.id) }, { transform: el.style.transform }], { duration: 336, easing: E.io }); });
    toast('제안을 모두 거절했어요 · 보드는 그대로예요');
  }
  async function agentTidy() {
    if (agentBusy || App.view !== 'board') return;
    if (batch) { toast('먼저 지난 제안을 수락하거나 거절해 주세요'); return; }
    if (S.frames.some(f => f.id === 'f2')) { toast('이미 정리된 보드예요 · 스티키를 더 붙이면 다시 묶어 볼게요'); return; }
    agentBusy = true; yieldFast = false; setSel([]); startBatch('정리');
    $('.presence .p.ag .orb').classList.add('working');
    think('보드 읽는 중');
    const vr = vp.getBoundingClientRect(); const start = toWorld(vr.right + 30, vr.top + vr.height * .45);
    cursor.hidden = false; setCur(start.x, start.y);
    anim(cursor, [{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
    await wait(360); think('묶는 중 · 3개 옮길게요');
    await moveCard('n1', { x: 360, y: 128 });
    await moveCard('c2', { x: 760, y: 128 });
    await moveCard('c3', { x: 760, y: 376 });
    // frame clip-reveals around the moved cards; label nods on spring-snap
    const f2 = { id: 'f2', x: 736, y: 80, w: 316, h: 600, title: '기말 계산 문제', sub: '31:05 · p.142', prop: true };
    S.frames.push(f2); const fe = mountFrame(f2);
    anim(fe, [{ clipPath: 'inset(0 0 100% 0 round 16px)' }, { clipPath: 'inset(-48px -4px -4px -4px round 16px)' }], { duration: 420, easing: E.reveal, fill: 'backwards' });
    anim($('.frame-t', fe), [{ transform: 'scale(.8)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 490, delay: 200, easing: E.snap, fill: 'backwards' });
    await wait(yieldFast ? 60 : 420); think('연결 그리는 중 · 2개');
    const l1 = { id: 'p1', from: 'c2', to: 'c1', arc: 'top', prop: true, label: '<span class="num">▶ 31:05</span> ‘기말 계산 문제’ ↔ 퀴즈 3 범위 8주차' };
    const l2 = { id: 'p2', from: 'c3', to: 'c2', prop: true, label: '교재 <span class="num">p.142</span> 공식 = 31:05에 쓴 식' };
    S.links.push(l1, l2); drawLinks();
    await arcTo(760, 280, .8); drawIn(l1); await wait(yieldFast ? 40 : 300); drawIn(l2); await wait(yieldFast ? 40 : 420);
    const s3 = { id: 'g1', type: 'sticky', x: 1092, y: 140, r: 1, color: 'rose', prop: true, n: 2, text: '31:05 구간과 p.142를 같이 복습하기' };
    S.items.push(s3); await arcTo(1110, 160, .8); await ring(); const se = mountItem(s3);
    anim(se, [{ transform: `translate(${s3.x}px, ${s3.y - 24}px) rotate(-4deg)`, opacity: 0 }, { transform: se.style.transform, opacity: 1 }], { duration: 530, easing: E.settle, fill: 'backwards' });
    think('정리 완료 · 3개 이동, 화살표 2');
    const out = toWorld(vr.right + 40, vr.top + 60); await tween(200, ez.out, (t) => setCur(cur.x + (out.x - cur.x) * t, cur.y + (out.y - cur.y) * t));
    cursor.hidden = true; agentBusy = false; $('.presence .p.ag .orb').classList.remove('working');
    review('에이전트 제안 · 이동 3 · 프레임 1 · 연결 2 · 스티키 1');
    App.panel.log('보드 ‘기말 지도’ · 정리 제안 (이동 3, 프레임 1, 연결 2, 스티키 1)', false);
    setTimeout(() => think('', false), 1600);
  }
  B.agentTidy = agentTidy;
  function addAgentSticky(text) {
    if (!batch) startBatch('요약');
    const r = vp.getBoundingClientRect(); const p = toWorld(r.left + r.width * .7, r.top + 120);
    const it = { id: 'g' + Date.now(), type: 'sticky', x: p.x, y: p.y, r: -1, color: 'sky', prop: true, n: 2, text };
    S.items.push(it); const el = mountItem(it); anim(el, [{ opacity: 0, transform: el.style.transform + ' translateY(-24px)' }, { opacity: 1, transform: el.style.transform }], { duration: 530, easing: E.settle });
    review('에이전트 제안 · 스티키 1');
  }
  B.dropQuizCards = async () => {
    if (!S) load(); if (!world) return;
    if (!batch) startBatch('퀴즈');
    const Q = [['연습 1 · 계산', 'P 1,000→1,100원, Q 200→180개일 때 가격탄력성은?'], ['연습 2 · 판단', '탄력성이 1보다 크면 가격을 올릴 때 총수입은?'], ['연습 3 · 개념', '교차탄력성의 부호가 음수면 두 재화는 어떤 관계?']];
    const baseY = 600;
    for (let i = 0; i < 3; i++) {
      const it = { id: 'q' + Date.now() + i, type: 'lms', course: 'econ', kind: '퀴즈', title: Q[i][0], text: Q[i][1], prop: true, n: 2, x: 712 + i * 22, y: 96 + i * 30, r: [-3, 1.5, -0.5][i], src: ['퀴즈 3 공지 rev 1', '▶ 31:05'] }; // a fanned stack, newest on top
      S.items.push(it); const el = mountItem(it);
      anim(el, [{ transform: `translate(${it.x}px, ${it.y - 60}px) rotate(${it.r * 2}deg) scale(1.04)`, opacity: 0 }, { transform: el.style.transform, opacity: 1 }], { duration: 530, delay: i * 60, easing: E.settle, fill: 'backwards' });
    }
    review('에이전트 제안 · 퀴즈 카드 3');
  };

  // ---------- init ----------
  App.inits.board = () => {
    load(); shell(); renderAll(); renderTray(); bindCanvas();
    $$('.wb-tools .tb').forEach(b => b.onclick = () => setTool(b.dataset.tool));
    $('#wb-tidy').onclick = agentTidy; $('#wb-ask').onclick = agentTidy;
    $$('.zoom [data-z]').forEach(b => b.onclick = () => zoomAt(view.z * (b.dataset.z > 0 ? 1.2 : 1 / 1.2)));
    $('#wb-zoom').onclick = () => fit(true);
    $('#wb-export').onclick = () => toast('Markdown으로 내보냈어요 · 카드마다 원문 줄 포함', { mono: '기말-지도.md' });
    $('#tray-x').onclick = () => { $('#wb-tray').classList.add('closed'); $('#tray-open').hidden = false; };
    $('#tray-open').onclick = () => { $('#wb-tray').classList.remove('closed'); $('#tray-open').hidden = true; };
    requestAnimationFrame(() => { fit(false); });
    if (params.get('agent') === '1') setTimeout(agentTidy, 900);
    if (params.get('quiz') === '1') setTimeout(() => B.dropQuizCards(), 900);
    addEventListener('resize', () => App.view === 'board' && placeSelbar());
  };
  App.onShow.board = () => { if (world) { renderTray(); requestAnimationFrame(() => fit(false)); } };
})();
