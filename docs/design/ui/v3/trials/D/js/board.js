/* 보드 — infinite dotted whiteboard: frames, LMS cards with a locked 원문 line, felt-pen stickies, arrows,
   the agent's orb cursor that arranges and links as ghost suggestions (accept ↵ / reject Esc / undo ⌘Z). */
(function () {
  'use strict';
  const L = window.LMS, { $, $$, h, icon } = L;
  const KEY = 'board:v5';
  const SEED = () => ({
    cam: { x: 40, y: 20, z: 0.86 },
    objs: [
      { id: 'f1', type: 'frame', x: 60, y: 70, w: 700, h: 570, title: '8주차 · 탄력성' },
      { id: 'f2', type: 'frame', x: 820, y: 70, w: 560, h: 570, title: '퀴즈 3 범위' },
      { id: 'c2', type: 'card', kind: 'lecture', course: 'econ', x: 400, y: 140, w: 290, title: '“기말에 계산 문제로 하나 나갑니다”', body: '중점 공식은 꼭 외워 오라고 했어요.', tc: '31:05', src: ['8주차 강의 영상', '31:05–32:40', '전사'] },
      { id: 's1', type: 'sticky', color: 'lemon', x: 110, y: 160, w: 200, h: 150, rot: -3, text: '탄력성 공식\n손으로 두 번 써 보기', author: 'me' },
      { id: 'c1', type: 'card', kind: 'notice', course: 'econ', x: 860, y: 140, w: 280, title: '퀴즈 3 범위: 8주차 탄력성까지', body: '12/4(금) 18:00 마감 · 10문항. 계산 문제 2개.', src: ['LMS 공지', '12/01 09:00', 'rev 1'] },
      { id: 's2', type: 'sticky', color: 'rose', x: 1170, y: 140, w: 180, h: 140, rot: 2.5, text: '퀴즈 3 =\n금요일 18:00!!', author: 'me' },
      { id: 'c3', type: 'card', kind: 'material', course: 'econ', x: 300, y: 730, w: 260, title: '교재 p.142 · 가격탄력성 공식', body: 'εd = (ΔQ/Q) ÷ (ΔP/P). 오프라인 강의 녹음과 맵핑.', src: ['교재 위치', 'p.142', '맵핑 신뢰 높음'] },
      { id: 'c4', type: 'card', kind: 'lecture', course: 'econ', x: 640, y: 760, w: 270, title: '수요곡선 위 이동 vs 곡선 이동', body: '가격이 바뀌면 곡선 위를 움직이고, 소득이 바뀌면 곡선이 움직여요.', tc: '25:12', src: ['8주차 강의 영상', '25:12–27:30', '전사'] },
      { id: 's3', type: 'sticky', color: 'sky', x: 90, y: 730, w: 170, h: 140, rot: -2, text: '계산 문제\n= 탄력성?', author: 'me' },
      { id: 'n1', type: 'note', course: 'econ', x: 1000, y: 730, w: 260, title: '8주차 복습 노트', sub: '복습 노트 · 초안 · 근거 3' },
    ],
    links: [{ id: 'l1', from: 'c2', to: 's1', author: 'me' }],
    accepted: false,
  });
  let B = L.store.get(KEY, null);
  if (!B || L.q.get('board') === 'reset') B = SEED();
  if (L.q.get('board') === 'empty') B = { cam: { x: 0, y: 0, z: 1 }, objs: [], links: [], empty: true };
  const save = () => { if (!B.empty) L.store.set(KEY, B); };
  const obj = (id) => B.objs.find((o) => o.id === id);
  const undo = [];
  let root, wb, world, linkSvg, tool = 'v', sel = new Set(), agentBusy = null;

  /* ---------------- templates ---------------- */
  const KIND = { notice: ['공지', 'note'], lecture: ['강의 구간', 'film'], material: ['교재', 'book'], video: ['영상에서만', 'film'], quiz: ['연습문제', 'quiz'] };
  function objTpl(o) {
    const c = o.course && L.course(o.course);
    const ghost = o.ghost ? ' ghost' : '';
    if (o.type === 'frame') return `<div class="wf" data-id="${o.id}" style="left:${o.x}px;top:${o.y}px;width:${o.w}px;height:${o.h}px"><div class="wf-t"><span class="t-section">${o.title}</span><span class="wf-n num"></span></div></div>`;
    if (o.type === 'sticky') return `<div class="wsticky c-${o.color} ${o.author === 'agent' ? 'by-agent' : ''}${ghost}" data-id="${o.id}" style="left:${o.x}px;top:${o.y}px;width:${o.w}px;min-height:${o.h}px;--rot:${o.rot || 0}deg"><div class="ws-text t-sticky">${esc(o.text).split('\n').map((l) => `<span class="ln">${l || '&nbsp;'}</span>`).join('')}</div>${o.author === 'agent' ? `<span class="drv ${o.ghost ? 'ghost' : ''}"><span class="orb-s"></span>${o.ghost ? '제안' : '파생 · 확정'}</span>` : ''}</div>`;
    if (o.type === 'note') return `<div class="wcard wnote c-${c.color}" data-id="${o.id}" style="left:${o.x}px;top:${o.y}px;width:${o.w}px"><div class="wn-cover"></div><div class="wc-in"><span class="wc-k">${icon('note', 's')}노트</span><b class="wc-title">${o.title}</b><span class="t-cap muted">${o.sub}</span><div class="wn-lines"><i></i><i></i><i class="s"></i></div></div></div>`;
    if (o.type === 'text') return `<div class="wtext" data-id="${o.id}" style="left:${o.x}px;top:${o.y}px"><span class="t-section" contenteditable="false">${esc(o.text)}</span></div>`;
    const k = KIND[o.kind] || KIND.notice;
    return `<div class="wcard c-${c.color} k-${o.kind}${ghost}" data-id="${o.id}" style="left:${o.x}px;top:${o.y}px;width:${o.w}px">
      ${o.kind === 'lecture' ? `<div class="wc-frame" aria-hidden="true"><svg viewBox="0 0 120 64"><path d="M14 10 V54 H110" /><path class="crv" d="M22 16 C40 30 64 44 104 50" /><path class="crv2" d="M30 12 C48 26 72 40 108 44" /></svg><span class="tcb">${icon('play', 's')}<span class="num">${o.tc}</span></span></div>` : ''}
      <div class="wc-in"><span class="wc-k">${icon(k[1], 's')}${k[0]}<span class="sw"></span>${c.name}</span><b class="wc-title">${o.title}</b>${o.body ? `<span class="wc-body">${o.body}</span>` : ''}
      ${o.src ? `<span class="src wc-src"><span class="src-k">원문</span>${o.src.join(' · ')}</span>` : ''}${o.author === 'agent' ? `<span class="drv ${o.ghost ? 'ghost' : ''}"><span class="orb-s"></span>${o.ghost ? '제안 · 근거 2' : '파생 · 확정'}</span>` : ''}</div></div>`;
  }
  const esc = (s) => String(s).replace(/[&<>]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[m]));

  /* ---------------- mount ---------------- */
  const view = {
    mount(el) {
      root = el;
      root.innerHTML = `
      <div class="wb" id="wb" tabindex="0" aria-label="보드 캔버스">
        <div class="wb-world" id="world"><svg class="wb-links" id="links" aria-hidden="true"><defs>
          <marker id="ah" viewBox="0 0 12 12" refX="9" refY="6" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M2 2 L10 6 L2 10" fill="none" stroke="context-stroke" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></marker>
        </defs></svg></div>
        <div class="wb-box" id="wbBox" hidden></div>
      </div>
      <header class="wb-head">
        <div class="wb-name"><button class="btn quiet sm icon" id="trayBtn" aria-label="수집함 열기/닫기" aria-expanded="true">${icon('board')}</button><h2 class="t-section" id="wbTitle">기말 지도</h2><span class="t-cap muted">경제학 기초 · <span id="wbCount" class="num"></span></span></div>
        <div class="wb-right">
          <span class="avs"><span class="av me" title="하린">하</span><span class="av ag" title="에이전트"><span class="orb-s"></span></span></span>
          <div class="zoom"><button class="btn quiet sm icon" data-z="-" aria-label="축소">${icon('zout')}</button><button class="zp num" data-z="fit" title="맞춤 (1)" id="zp">86%</button><button class="btn quiet sm icon" data-z="+" aria-label="확대">${icon('zin')}</button></div>
          <button class="btn sm ghost" id="exportBtn">${icon('share', 's')}내보내기</button>
        </div>
      </header>
      <aside class="tray" id="tray" aria-label="수집함">
        <div class="tray-h"><b class="t-ui">수집함</b><span class="t-cap muted">끌어서 보드에 놓기</span></div>
        <div class="tray-list" id="trayList"></div>
      </aside>
      <div class="wb-tools" id="tools" role="toolbar" aria-label="보드 도구">
        ${[['v', 'pointer', '선택', 'V'], ['h', 'hand', '손', 'H'], ['s', 'sticky', '스티키', 'S'], ['t', 'text', '텍스트', 'T'], ['a', 'arrow', '화살표', 'A'], ['f', 'frame', '프레임', 'F']].map(([k, ic, n, key]) => `<button class="tl-b" data-tool="${k}" aria-pressed="${k === 'v'}" title="${n} (${key})">${icon(ic, 'l')}<kbd>${key}</kbd></button>`).join('')}
        <span class="tl-sep"></span>
        <button class="tl-agent" id="agentBtn" title="에이전트에게 정리 맡기기 (⌘↵)"><span class="orb-s"></span><span>정리 맡기기</span><kbd>⌘↵</kbd></button>
      </div>
      <div class="selbar" id="selbar" hidden>
        <button data-sa="ask"><span class="orb-s"></span>에이전트에게 묻기</button><span class="tl-sep"></span>
        <button data-sa="sum">${icon('sum', 's')}요약</button><button data-sa="link">${icon('link', 's')}연결 찾기</button><button data-sa="group">${icon('group', 's')}주제별 묶기</button><button data-sa="note">${icon('note', 's')}노트로 만들기</button><button data-sa="quiz">${icon('quiz', 's')}퀴즈</button><button data-sa="date">${icon('cal', 's')}날짜 제안</button><span class="tl-sep"></span><span class="sb-colors">${['lemon', 'rose', 'sky', 'mint', 'lilac', 'peach'].map((c) => `<button class="sb-c c-${c}" data-color="${c}" aria-label="${c}"></button>`).join('')}</span>
      </div>
      <div class="review" id="review" hidden></div>
      <div class="wb-empty" id="wbEmpty" hidden><p class="t-title">오늘 모은 5건을 여기로 끌어와 보세요</p><p class="t-label muted">왼쪽 수집함에서 카드를 끌어 놓으면 원문 줄도 함께 와요.</p><button class="btn volt" id="emptyAgent"><span class="orb-s"></span>에이전트가 배치해 보기</button></div>`;
      wb = $('#wb', root); world = $('#world', root); linkSvg = $('#links', root);
      renderAll();
      renderTray();
      bind();
      applyCam();
      if (innerWidth < 720) toggleTray(false);
      if (!L.store.get(KEY, null) || L.q.get('board') === 'reset') requestAnimationFrame(() => { if (innerWidth < 720) fit(['f1'], true); else fitNow(); });
    },
    enter() {
      requestAnimationFrame(() => { drawLinks(); placeSent(); if (L.q.get('play') === 'agent') setTimeout(() => agent('tidy'), 500); });
    },
  };
  L.views.board = view;
  L.board = { agent: (k) => agent(k) };

  function renderAll() {
    $$('.wf, .wcard, .wsticky, .wtext', world).forEach((e) => e.remove());
    const frag = document.createDocumentFragment();
    B.objs.slice().sort((a, b) => (a.type === 'frame' ? -1 : 0) - (b.type === 'frame' ? -1 : 0)).forEach((o) => frag.appendChild(h(objTpl(o))));
    world.appendChild(frag);
    world.appendChild(linkSvg); // links above frames, below cards? keep svg after frames
    $$('.wcard, .wsticky, .wtext', world).forEach((e) => world.appendChild(e));
    $('#wbEmpty', root).hidden = B.objs.length > 0;
    $('#wbCount', root).textContent = `카드 ${B.objs.filter((o) => o.type !== 'frame').length}`;
    requestAnimationFrame(drawLinks);
  }
  function el(id) { return $(`[data-id="${id}"]`, world); }
  function rect(o) { const e = el(o.id); return { x: o.x, y: o.y, w: e ? e.offsetWidth : o.w, h: e ? e.offsetHeight : o.h || 100 }; }

  /* ---------------- links (hand-drawn arrows) ---------------- */
  function anchor(r, tx, ty) { // point on rect border toward (tx,ty)
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2, dx = tx - cx, dy = ty - cy;
    const sx = Math.abs(dx) / (r.w / 2 + 6), sy = Math.abs(dy) / (r.h / 2 + 6), s = Math.max(sx, sy) || 1;
    return [cx + dx / s, cy + dy / s];
  }
  function linkPath(l) {
    const a = obj(l.from), b = obj(l.to); if (!a || !b) return null;
    const ra = rect(a), rb = rect(b);
    const [x1, y1] = anchor(ra, rb.x + rb.w / 2, rb.y + rb.h / 2), [x2, y2] = anchor(rb, ra.x + ra.w / 2, ra.y + ra.h / 2);
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len, bend = Math.min(60, len * 0.18) * (l.author === 'agent' ? -1 : 1);
    return { d: `M${x1},${y1} C${x1 + dx * 0.3 + nx * bend},${y1 + dy * 0.3 + ny * bend} ${x1 + dx * 0.7 + nx * bend},${y1 + dy * 0.7 + ny * bend} ${x2},${y2}`, mx: x1 + dx / 2 + nx * bend * 0.75, my: y1 + dy / 2 + ny * bend * 0.75 };
  }
  function drawLinks() {
    if (!linkSvg) return;
    const seen = new Set();
    B.links.forEach((l) => {
      const p = linkPath(l); if (!p) return;
      seen.add(l.id);
      let path = linkSvg.querySelector(`[data-l="${l.id}"]`);
      if (!path) { path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.dataset.l = l.id; path.setAttribute('marker-end', 'url(#ah)'); linkSvg.appendChild(path); }
      path.setAttribute('d', p.d);
      path.setAttribute('class', `wl ${l.author === 'agent' ? 'ag' : 'me'} ${l.ghost ? 'ghost' : ''}`);
      let lab = $(`.wl-lab[data-l="${l.id}"]`, world);
      if (l.label) {
        if (!lab) { lab = h(`<div class="wl-lab" data-l="${l.id}"></div>`); world.appendChild(lab); }
        lab.innerHTML = `<span class="drv ${l.ghost ? 'ghost' : ''}"><span class="orb-s"></span>${l.ghost ? '제안' : '확정'}</span><span>${l.label}</span>`;
        lab.style.left = p.mx + 'px'; lab.style.top = p.my + 'px';
        lab.classList.toggle('ghost', !!l.ghost);
      } else if (lab) lab.remove();
    });
    $$('path.wl', linkSvg).forEach((p) => { if (!seen.has(p.dataset.l)) p.remove(); });
    $$('.wl-lab', world).forEach((p) => { if (!seen.has(p.dataset.l)) p.remove(); });
    // frame counts
    B.objs.filter((o) => o.type === 'frame').forEach((f) => { const n = B.objs.filter((o) => o.type !== 'frame' && inside(o, f)).length; const t = $(`.wf[data-id="${f.id}"] .wf-n`, world); if (t) t.textContent = n ? `${n}` : ''; });
  }
  const inside = (o, f) => { const r = rect(o); const cx = r.x + r.w / 2, cy = r.y + r.h / 2; return cx > f.x && cx < f.x + f.w && cy > f.y && cy < f.y + f.h; };

  /* ---------------- camera ---------------- */
  function applyCam() {
    const { x, y, z } = B.cam;
    world.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
    world.style.setProperty('--z', z);
    wb.style.backgroundSize = `${20 * z}px ${20 * z}px`;
    wb.style.backgroundPosition = `${x}px ${y}px`;
    world.classList.toggle('far', z < 0.45);
    const zp = $('#zp', root); if (zp) zp.textContent = Math.round(z * 100) + '%';
  }
  function zoomAt(f, sx, sy, animate) {
    const r = wb.getBoundingClientRect(); sx = sx == null ? r.width / 2 : sx - r.left; sy = sy == null ? r.height / 2 : sy - r.top;
    const z0 = B.cam.z, z1 = Math.max(0.3, Math.min(2, z0 * f));
    const nx = sx - ((sx - B.cam.x) / z0) * z1, ny = sy - ((sy - B.cam.y) / z0) * z1;
    camTo({ x: nx, y: ny, z: z1 }, animate);
  }
  function camTo(c, animate) {
    if (!animate || L.reduced()) { B.cam = c; applyCam(); save(); return; }
    const a = { ...B.cam }, t0 = performance.now(), D = 320;
    const step = (now) => { const t = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - t, 3); B.cam = { x: a.x + (c.x - a.x) * e, y: a.y + (c.y - a.y) * e, z: a.z + (c.z - a.z) * e }; applyCam(); if (t < 1) requestAnimationFrame(step); else save(); };
    requestAnimationFrame(step);
  }
  function fitNow() { const r0 = B.cam; fit(null, true); void r0; }
  function fit(ids, instant) {
    const list = ids ? B.objs.filter((o) => ids.includes(o.id)) : B.objs; if (!list.length) return;
    const rs = list.map(rect), x0 = Math.min(...rs.map((r) => r.x)), y0 = Math.min(...rs.map((r) => r.y)), x1 = Math.max(...rs.map((r) => r.x + r.w)), y1 = Math.max(...rs.map((r) => r.y + r.h));
    const r = wb.getBoundingClientRect(), padL = $('#tray', root).classList.contains('closed') || innerWidth < 720 ? 40 : 320, padT = 80, padB = 100;
    const z = Math.max(innerWidth < 720 ? 0.5 : 0.3, Math.min(1.4, Math.min((r.width - padL - 40) / (x1 - x0), (r.height - padT - padB) / (y1 - y0))));
    camTo({ z, x: padL + (r.width - padL - 40 - (x1 - x0) * z) / 2 - x0 * z, y: padT + (r.height - padT - padB - (y1 - y0) * z) / 2 - y0 * z }, !instant);
  }
  const toWorld = (cx, cy) => { const r = wb.getBoundingClientRect(); return [(cx - r.left - B.cam.x) / B.cam.z, (cy - r.top - B.cam.y) / B.cam.z]; };

  /* ---------------- tray ---------------- */
  function renderTray() {
    const sent = L.store.get('board:sent', []);
    const all = L.ITEMS.concat(L.RESUMED_ITEMS);
    const onBoard = new Set(B.objs.map((o) => o.from).filter(Boolean));
    const items = all.filter((i) => !onBoard.has(i.id) && (sent.includes(i.id) || L.ITEMS.includes(i)));
    $('#trayList', root).innerHTML = `<p class="tray-g">오늘 모은 것</p>` + items.map((it) => { const c = L.course(it.course); return `<div class="tray-it c-${c.color}" data-item="${it.id}" tabindex="0"><span class="wc-k">${icon(it.tc ? 'film' : 'note', 's')}${it.kind}<span class="sw"></span>${c.name}</span><b>${it.title}</b><span class="src"><span class="src-k">원문</span>${it.src.slice(0, 1).concat(it.src.slice(2)).join(' · ')}</span>${sent.includes(it.id) ? '<span class="sent">오늘에서 보냄</span>' : ''}</div>`; }).join('') +
      `<p class="tray-g">최근 노트</p><div class="tray-it c-mint" data-note="n-elastic"><span class="wc-k">${icon('note', 's')}노트</span><b>8주차 · 탄력성</b><span class="t-cap muted">내 노트 · 09:12 수정</span></div>`;
  }
  function placeSent() { // items sent from 오늘 with B land on the board once, with a spring drop
    const sent = L.store.get('board:sent', []), placed = new Set(B.objs.map((o) => o.from).filter(Boolean));
    const todo = sent.filter((id) => !placed.has(id)); if (!todo.length || B.empty) return;
    const r = wb.getBoundingClientRect();
    todo.forEach((id, i) => {
      const it = L.ITEMS.concat(L.RESUMED_ITEMS).find((x) => x.id === id); if (!it) return;
      const [wx, wy] = toWorld(r.left + r.width / 2 - 140 + i * 30, r.top + r.height / 2 - 60 + i * 30);
      const o = itemToCard(it, wx, wy); B.objs.push(o); world.appendChild(h(objTpl(o)));
      const e = el(o.id); L.anim(e, [{ transform: 'translateY(-40px) rotate(-4deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 530, delay: 200 + i * 60, easing: L.E.settle });
    });
    save(); renderTray(); drawLinks();
    L.toast(`오늘에서 보낸 카드 ${todo.length}장이 도착했어요`, { ms: 2600 });
  }
  function itemToCard(it, x, y) {
    return { id: 'c' + Math.random().toString(36).slice(2, 7), from: it.id, type: 'card', kind: it.k === 'video' ? 'video' : it.tc ? 'lecture' : 'notice', course: it.course, x: Math.round(x / 8) * 8, y: Math.round(y / 8) * 8, w: 270, title: it.title, body: it.sum.split('.')[0] + '.', tc: it.tc, src: [it.src[0], it.src[2], it.src[3]] };
  }

  /* ---------------- interactions ---------------- */
  function bind() {
    $('#tools', root).addEventListener('click', (e) => { const b = e.target.closest('[data-tool]'); if (b) setTool(b.dataset.tool); });
    $('#agentBtn', root).addEventListener('click', () => agent('tidy'));
    $('#emptyAgent', root).addEventListener('click', () => { B = SEED(); B.empty = false; renderAll(); fit(); setTimeout(() => agent('tidy'), 600); });
    $('#trayBtn', root).addEventListener('click', () => toggleTray());
    $('#exportBtn', root).addEventListener('click', () => L.toast('기말 지도를 PNG로 내보냈어요 · 원문 줄 포함 (데모)'));
    root.querySelector('.zoom').addEventListener('click', (e) => { const b = e.target.closest('[data-z]'); if (!b) return; if (b.dataset.z === '+') zoomAt(1.2, null, null, true); else if (b.dataset.z === '-') zoomAt(1 / 1.2, null, null, true); else fit(); });
    $('#selbar', root).addEventListener('click', onSelbar);
    wb.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.0022), e.clientX, e.clientY);
      else { B.cam.x -= e.deltaX; B.cam.y -= e.deltaY; applyCam(); }
    }, { passive: false });
    wb.addEventListener('pointerdown', onDown);
    wb.addEventListener('dblclick', onDbl);
    $('#trayList', root).addEventListener('pointerdown', onTrayDown);
    document.addEventListener('keydown', onKey);
    document.addEventListener('keyup', (e) => { if (e.code === 'Space' && L.view === 'board') { spaceDown = false; wb.classList.remove('panning'); } });
    addEventListener('resize', () => L.view === 'board' && drawLinks());
    // student's name-tag cursor follows the pointer while the agent is on the board
    wb.addEventListener('pointermove', (e) => { const t = $('#meTag', root); if (!t) return; t.style.transform = `translate(${e.clientX - wb.getBoundingClientRect().left + 14}px, ${e.clientY - wb.getBoundingClientRect().top + 16}px)`; });
  }
  function toggleTray(force) {
    const t = $('#tray', root), open = force != null ? force : t.classList.contains('closed');
    t.classList.toggle('closed', !open); $('#trayBtn', root).setAttribute('aria-expanded', open);
  }
  function setTool(t) {
    tool = t; $$('[data-tool]', root).forEach((b) => b.setAttribute('aria-pressed', b.dataset.tool === t));
    wb.dataset.tool = t;
  }
  let spaceDown = false;
  function onKey(e) {
    if (L.view !== 'board' || !$('#cmd').hidden) return;
    const typing = e.target.closest('input, textarea, [contenteditable="true"]');
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); agent('tidy'); return; }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); doUndo(); return; }
    if (typing) return;
    if (!$('#review', root).hidden) { if (e.key === 'Enter') { e.preventDefault(); accept(); return; } if (e.key === 'Escape') { e.preventDefault(); reject(); return; } }
    if (e.code === 'Space') { spaceDown = true; wb.classList.add('panning'); e.preventDefault(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) { if (e.key === '=' || e.key === '+') { e.preventDefault(); zoomAt(1.2, null, null, true); } if (e.key === '-') { e.preventDefault(); zoomAt(1 / 1.2, null, null, true); } return; }
    const k = e.key.toLowerCase();
    if ('vhstaf'.includes(k) && k.length === 1) { setTool(k); return; }
    if (k === '1') fit(); if (k === '2' && sel.size) fit([...sel]);
    if ((k === 'backspace' || k === 'delete') && sel.size) { const ids = [...sel]; pushUndo(); B.objs = B.objs.filter((o) => !ids.includes(o.id)); B.links = B.links.filter((l) => !ids.includes(l.from) && !ids.includes(l.to)); select([]); renderAll(); save(); L.toast(`${ids.length}개 지웠어요`, { action: '되돌리기', key: '⌘Z', onAction: doUndo }); }
    if (k === 'escape') select([]);
  }
  function pushUndo() { undo.push(JSON.stringify({ objs: B.objs, links: B.links })); if (undo.length > 30) undo.shift(); }
  function doUndo() { const s = undo.pop(); if (!s) return; const v = JSON.parse(s); const before = new Map(B.objs.map((o) => [o.id, rect(o)])); B.objs = v.objs; B.links = v.links; renderAll(); save(); B.objs.forEach((o) => { const a = before.get(o.id), e = el(o.id); if (a && e && (a.x !== o.x || a.y !== o.y)) L.anim(e, [{ transform: `translate(${a.x - o.x}px, ${a.y - o.y}px)` }, { transform: 'none' }], { duration: 280, easing: L.E.io }); }); $('#review', root).hidden = true; }

  function select(ids, add) {
    if (!add) sel.clear(); ids.forEach((i) => sel.add(i));
    $$('.sel', world).forEach((e) => e.classList.remove('sel'));
    sel.forEach((i) => { const e = el(i); e && e.classList.add('sel'); });
    const bar = $('#selbar', root);
    if (!sel.size) { bar.hidden = true; return; }
    const rs = [...sel].map((i) => obj(i)).filter(Boolean).map(rect);
    const x0 = Math.min(...rs.map((r) => r.x)), x1 = Math.max(...rs.map((r) => r.x + r.w)), y0 = Math.min(...rs.map((r) => r.y));
    const sx = B.cam.x + ((x0 + x1) / 2) * B.cam.z, sy = B.cam.y + y0 * B.cam.z;
    const wasHidden = bar.hidden; bar.hidden = false;
    bar.style.left = Math.max(bar.offsetWidth / 2 + 8, Math.min(wb.offsetWidth - bar.offsetWidth / 2 - 8, sx)) + 'px'; bar.style.top = Math.max(64, sy - 56) + 'px';
    if (wasHidden) L.anim(bar, [{ opacity: 0, transform: 'translate(-50%, 6px) scale(.98)' }, { opacity: 1, transform: 'translate(-50%, 0)' }], { duration: 180, easing: L.E.out, fill: 'none' });
  }
  function onSelbar(e) {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.color) { pushUndo(); sel.forEach((i) => { const o = obj(i); if (o && o.type === 'sticky') { o.color = b.dataset.color; const n = el(i); n.className = n.className.replace(/c-\w+/, 'c-' + o.color); } }); save(); return; }
    const sa = b.dataset.sa;
    if (sa === 'link' || sa === 'group' || sa === 'ask') return agent('tidy');
    if (sa === 'quiz') return agent('quiz');
    if (sa === 'note') { L.toast('선택한 카드로 노트를 만들었어요 · 원문 줄 유지', { action: '열기', onAction: () => L.go('notes', { params: { note: 'elastic' } }) }); return; }
    if (sa === 'sum') { L.toast('요약 스티키를 제안했어요 · ↵ 수락', { orb: true }); return agent('sum'); }
    if (sa === 'date') { L.go('calendar'); }
  }

  // drag / pan / box-select / create
  let drag = null;
  function onDown(e) {
    if (e.button === 1 || spaceDown || tool === 'h') return startPan(e);
    if (agentBusy) { agentBusy.yield = true; }
    const t = e.target.closest('.wcard, .wsticky, .wtext, .wf-t');
    if (e.target.closest('[contenteditable="true"]')) return;
    if (tool === 's' || tool === 't') { const [x, y] = toWorld(e.clientX, e.clientY); return tool === 's' ? addSticky(x - 90, y - 60) : addText(x, y); }
    if (tool === 'f' && !t) return startFrame(e);
    if (tool === 'a' && t) return startArrow(e, t);
    if (!t) { if (e.pointerType !== 'mouse') return startPan(e); return startBox(e); }
    const node = t.classList.contains('wf-t') ? t.parentElement : t, id = node.dataset.id;
    if (e.shiftKey) { sel.has(id) ? sel.delete(id) : sel.add(id); select([], true); return; }
    if (!sel.has(id)) select([id]);
    startDrag(e, node);
  }
  function startPan(e) {
    const x0 = e.clientX, y0 = e.clientY, c0 = { ...B.cam };
    wb.classList.add('grabbing'); wb.setPointerCapture(e.pointerId);
    const mv = (ev) => { B.cam.x = c0.x + ev.clientX - x0; B.cam.y = c0.y + ev.clientY - y0; applyCam(); select([...sel], false); };
    const up = () => { wb.classList.remove('grabbing'); wb.removeEventListener('pointermove', mv); wb.removeEventListener('pointerup', up); save(); };
    wb.addEventListener('pointermove', mv); wb.addEventListener('pointerup', up);
  }
  function startBox(e) {
    const r = wb.getBoundingClientRect(), x0 = e.clientX - r.left, y0 = e.clientY - r.top, box = $('#wbBox', root);
    select([]); let moved = false;
    wb.setPointerCapture(e.pointerId);
    const mv = (ev) => {
      const x1 = ev.clientX - r.left, y1 = ev.clientY - r.top; if (Math.hypot(x1 - x0, y1 - y0) > 4) moved = true; if (!moved) return;
      box.hidden = false; Object.assign(box.style, { left: Math.min(x0, x1) + 'px', top: Math.min(y0, y1) + 'px', width: Math.abs(x1 - x0) + 'px', height: Math.abs(y1 - y0) + 'px' });
      const [wx0, wy0] = toWorld(Math.min(x0, x1) + r.left, Math.min(y0, y1) + r.top), [wx1, wy1] = toWorld(Math.max(x0, x1) + r.left, Math.max(y0, y1) + r.top);
      const ids = B.objs.filter((o) => o.type !== 'frame').filter((o) => { const q = rect(o); return q.x < wx1 && q.x + q.w > wx0 && q.y < wy1 && q.y + q.h > wy0; }).map((o) => o.id);
      $$('.sel', world).forEach((x) => x.classList.remove('sel')); ids.forEach((i) => el(i).classList.add('sel')); box.dataset.ids = ids.join(',');
    };
    const up = () => { wb.removeEventListener('pointermove', mv); wb.removeEventListener('pointerup', up); box.hidden = true; if (moved && box.dataset.ids) select(box.dataset.ids.split(',').filter(Boolean)); box.dataset.ids = ''; };
    wb.addEventListener('pointermove', mv); wb.addEventListener('pointerup', up);
  }
  function startDrag(e, node) {
    const ids = [...sel], o0 = obj(node.dataset.id);
    // dragging a frame carries what sits inside it
    if (o0.type === 'frame') B.objs.forEach((o) => { if (o.type !== 'frame' && inside(o, o0) && !ids.includes(o.id)) ids.push(o.id); });
    const start = ids.map((i) => ({ o: obj(i), x: obj(i).x, y: obj(i).y, e: el(i) })).filter((s) => s.o);
    const x0 = e.clientX, y0 = e.clientY; let vx = 0, lastX = x0, tilt = 0, lift = 1, moved = false, raf = 0, cur = [x0, y0];
    pushUndo();
    node.setPointerCapture(e.pointerId);
    const isSticky = node.classList.contains('wsticky');
    start.forEach((s) => s.e.classList.add('lifting')); // pickup in the same frame (<50 ms)
    const loop = () => {
      const dx = (cur[0] - x0) / B.cam.z, dy = (cur[1] - y0) / B.cam.z;
      vx = vx * 0.8 + (cur[0] - lastX) * 0.2; lastX = cur[0];
      const target = L.reduced() ? 0 : Math.max(-6, Math.min(6, vx * 0.5)) + (isSticky ? 2 : 0);
      tilt += (target - tilt) * 0.2; lift += ((L.reduced() ? 1 : 1.03) - lift) * 0.35;
      start.forEach((s) => { s.o.x = s.x + dx; s.o.y = s.y + dy; s.e.style.left = s.o.x + 'px'; s.e.style.top = s.o.y + 'px'; if (s.e === node || start.length < 4) s.e.style.transform = `rotate(${(s.o.rot || 0) + tilt}deg) scale(${lift})`; });
      // a frame under the dragged object lights up (magnetic target)
      const f = o0.type !== 'frame' && B.objs.find((q) => q.type === 'frame' && inside(o0, q));
      $$('.wf', world).forEach((w) => w.classList.toggle('target', f && w.dataset.id === f.id));
      drawLinks();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const mv = (ev) => { cur = [ev.clientX, ev.clientY]; if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 3) moved = true; };
    const up = () => {
      cancelAnimationFrame(raf); node.removeEventListener('pointermove', mv); node.removeEventListener('pointerup', up);
      const f = $('.wf.target', world); $$('.wf.target', world).forEach((w) => w.classList.remove('target'));
      start.forEach((s) => {
        s.e.classList.remove('lifting');
        const nx = Math.round(s.o.x / 8) * 8, ny = Math.round(s.o.y / 8) * 8, ddx = s.o.x - nx, ddy = s.o.y - ny;
        s.o.x = nx; s.o.y = ny; s.e.style.left = nx + 'px'; s.e.style.top = ny + 'px';
        const from = s.e.style.transform || 'none'; s.e.style.transform = '';
        if (moved) L.anim(s.e, [{ transform: `translate(${ddx}px, ${ddy}px) ${from}` }, { transform: `rotate(${s.o.rot || 0}deg)` }], { duration: f ? 490 : 530, easing: f ? L.E.snap : L.E.settle, fill: 'none' });
      });
      if (f && moved) { const t = f.querySelector('.wf-t'); L.anim(t, [{ transform: 'none' }, { transform: 'translateY(-3px) rotate(-1deg)' }, { transform: 'none' }], { duration: 260, easing: L.E.io, fill: 'none' }); }
      if (!moved) undo.pop();
      drawLinks(); save(); select([...sel]);
    };
    node.addEventListener('pointermove', mv); node.addEventListener('pointerup', up);
  }
  function startArrow(e, t) {
    const from = (t.classList.contains('wf-t') ? t.parentElement : t).dataset.id;
    const tmp = document.createElementNS('http://www.w3.org/2000/svg', 'path'); tmp.setAttribute('class', 'wl me drawing'); tmp.setAttribute('marker-end', 'url(#ah)'); linkSvg.appendChild(tmp);
    const r0 = rect(obj(from)), sx = r0.x + r0.w / 2, sy = r0.y + r0.h / 2;
    wb.setPointerCapture(e.pointerId);
    const mv = (ev) => { const [x, y] = toWorld(ev.clientX, ev.clientY); const [ax, ay] = anchor(r0, x, y); tmp.setAttribute('d', `M${ax},${ay} Q${(ax + x) / 2 + 20},${(ay + y) / 2 - 20} ${x},${y}`); };
    const up = (ev) => {
      wb.removeEventListener('pointermove', mv); wb.removeEventListener('pointerup', up); tmp.remove();
      const hit = document.elementsFromPoint(ev.clientX, ev.clientY).map((n) => n.closest && n.closest('.wcard, .wsticky')).find((n) => n && n.dataset.id !== from);
      if (hit) { pushUndo(); B.links.push({ id: 'l' + Date.now(), from, to: hit.dataset.id, author: 'me' }); drawLinks(); save(); const p = linkSvg.lastElementChild; L.draw(p, 300); }
      void sx; void sy;
    };
    wb.addEventListener('pointermove', mv); wb.addEventListener('pointerup', up);
  }
  function startFrame(e) {
    const [x0, y0] = toWorld(e.clientX, e.clientY);
    const o = { id: 'f' + Date.now(), type: 'frame', x: x0, y: y0, w: 10, h: 10, title: '새 프레임' };
    pushUndo(); B.objs.unshift(o); world.insertBefore(h(objTpl(o)), world.firstChild); const n = el(o.id);
    wb.setPointerCapture(e.pointerId);
    const mv = (ev) => { const [x, y] = toWorld(ev.clientX, ev.clientY); o.w = Math.max(80, x - x0); o.h = Math.max(60, y - y0); n.style.width = o.w + 'px'; n.style.height = o.h + 'px'; };
    const up = () => { wb.removeEventListener('pointermove', mv); wb.removeEventListener('pointerup', up); setTool('v'); save(); drawLinks(); };
    wb.addEventListener('pointermove', mv); wb.addEventListener('pointerup', up);
  }
  function addSticky(x, y, text = '', opts = {}) {
    const o = Object.assign({ id: 's' + Date.now(), type: 'sticky', color: 'lemon', x: Math.round(x / 8) * 8, y: Math.round(y / 8) * 8, w: 190, h: 140, rot: -3, text: text || '새 메모', author: 'me' }, opts);
    pushUndo(); B.objs.push(o); world.appendChild(h(objTpl(o))); const n = el(o.id);
    landSticky(n);
    setTool('v'); save(); drawLinks();
    if (!text && !opts.author) setTimeout(() => editSticky(n, true), L.reduced() ? 0 : 560);
    return o;
  }
  // sticky lands and writes itself (type system D motion 2)
  function landSticky(n, delay = 0) {
    if (L.reduced()) { L.anim(n, [{ opacity: 0 }, { opacity: 1 }], { duration: 120 }); return 0; }
    n.animate([{ transform: 'translateY(-40px) rotate(-9deg) scale(1.04)', opacity: 0 }, { transform: `rotate(var(--rot)) scale(1)`, opacity: 1 }], { duration: 530, delay, easing: L.E.settle, fill: 'backwards' });
    const lines = $$('.ln', n);
    lines.forEach((ln, i) => ln.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 420, delay: delay + 360 + i * 420, easing: 'cubic-bezier(0.3, 0, 0.4, 1)', fill: 'backwards' }));
    return delay + 360 + lines.length * 420;
  }
  function addText(x, y) { const o = { id: 't' + Date.now(), type: 'text', x, y, text: '제목' }; pushUndo(); B.objs.push(o); world.appendChild(h(objTpl(o))); setTool('v'); save(); const s = el(o.id).querySelector('span'); s.contentEditable = 'true'; s.focus(); document.execCommand('selectAll'); s.onblur = () => { s.contentEditable = 'false'; o.text = s.textContent; save(); }; }
  function onDbl(e) {
    const n = e.target.closest('.wsticky'); if (n) return editSticky(n);
    const t = e.target.closest('.wf-t, .wtext'); if (t) { const s = t.querySelector('.t-section, span'); const o = obj((t.closest('.wf') || t).dataset.id); s.contentEditable = 'true'; s.focus(); s.onblur = () => { s.contentEditable = 'false'; if (o.type === 'frame') o.title = s.textContent; else o.text = s.textContent; save(); }; return; }
    if (!e.target.closest('.wcard')) { const [x, y] = toWorld(e.clientX, e.clientY); addSticky(x - 90, y - 60); }
  }
  function editSticky(n, fresh) {
    const o = obj(n.dataset.id), tx = n.querySelector('.ws-text');
    tx.contentEditable = 'true'; tx.focus();
    if (fresh) document.execCommand('selectAll');
    tx.onblur = () => { tx.contentEditable = 'false'; o.text = tx.innerText.replace(/\n+$/, ''); tx.innerHTML = esc(o.text).split('\n').map((l) => `<span class="ln">${l || '&nbsp;'}</span>`).join(''); save(); };
    tx.onkeydown = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); tx.blur(); } };
  }

  // tray → board (M2): pickup in the same frame, velocity tilt, frame lights up, spring-snap
  function onTrayDown(e) {
    const it = e.target.closest('.tray-it'); if (!it || e.button !== 0) return;
    e.preventDefault();
    const r0 = it.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
    const ghost = it.cloneNode(true); ghost.classList.add('tray-ghost'); Object.assign(ghost.style, { left: r0.left + 'px', top: r0.top + 'px', width: r0.width + 'px' });
    document.body.appendChild(ghost); it.classList.add('picked');
    let vx = 0, lx = x0, tilt = 0, lift = 1, cur = [x0, y0], raf;
    const loop = () => {
      vx = vx * 0.8 + (cur[0] - lx) * 0.2; lx = cur[0];
      tilt += ((L.reduced() ? 0 : Math.max(-6, Math.min(6, vx * 0.5))) - tilt) * 0.2; lift += ((L.reduced() ? 1 : 1.04) - lift) * 0.35;
      ghost.style.transform = `translate(${cur[0] - x0}px, ${cur[1] - y0}px) rotate(${tilt}deg) scale(${lift})`;
      const [wx, wy] = toWorld(cur[0], cur[1]); const f = B.objs.find((q) => q.type === 'frame' && wx > q.x && wx < q.x + q.w && wy > q.y && wy < q.y + q.h);
      $$('.wf', world).forEach((w) => w.classList.toggle('target', !!f && w.dataset.id === f.id));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const mv = (ev) => { cur = [ev.clientX, ev.clientY]; };
    const up = (ev) => {
      cancelAnimationFrame(raf); removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
      const overTray = ev.clientX < $('#tray', root).getBoundingClientRect().right && !$('#tray', root).classList.contains('closed');
      $$('.wf.target', world).forEach((w) => w.classList.remove('target'));
      if (overTray) { ghost.animate([{ transform: ghost.style.transform }, { transform: 'none' }], { duration: 280, easing: L.E.io }).onfinish = () => { ghost.remove(); it.classList.remove('picked'); }; return; }
      const id = it.dataset.item; const src = L.ITEMS.concat(L.RESUMED_ITEMS).find((x) => x.id === id);
      const [wx, wy] = toWorld(ev.clientX - 40, ev.clientY - 20);
      pushUndo();
      const o = src ? itemToCard(src, wx, wy) : { id: 'n' + Date.now(), type: 'note', course: 'econ', x: Math.round(wx / 8) * 8, y: Math.round(wy / 8) * 8, w: 260, title: '8주차 · 탄력성', sub: '내 노트 · 09:12 수정' };
      B.objs.push(o); world.appendChild(h(objTpl(o)));
      const n = el(o.id), gr = ghost.getBoundingClientRect(), nr = n.getBoundingClientRect();
      ghost.remove(); it.remove();
      L.anim(n, [{ transform: `translate(${(gr.left - nr.left) / B.cam.z}px, ${(gr.top - nr.top) / B.cam.z}px) rotate(${tilt}deg) scale(1.04)` }, { transform: 'none' }], { duration: 490, easing: L.E.snap, fill: 'none' });
      save(); drawLinks(); select([o.id]);
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  }

  /* ---------------- the agent on the board (M3) ---------------- */
  class Cursor {
    constructor() {
      this.n = h(`<div class="acur" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 2.5 20 10.2l-7.3 2.3-3.1 7.4z"/></svg><span class="acur-tag"><span class="orb-s"></span>에이전트</span></div>`);
      world.appendChild(this.n); this.x = 0; this.y = 0;
    }
    set(x, y) { this.x = x; this.y = y; this.n.style.transform = `translate(${x}px, ${y}px) scale(calc(1 / var(--z, 1)))`; }
    look(dx, dy) { const o = this.n.querySelector('.orb-s'); const l = Math.hypot(dx, dy) || 1; o.style.setProperty('--px', `${(dx / l) * 1.6}px`); o.style.setProperty('--py', `${(dy / l) * 1.6}px`); }
    async move(x, y, carry, fast) {
      const x0 = this.x, y0 = this.y, d = Math.hypot(x - x0, y - y0);
      const sd = d * B.cam.z; // screen distance
      const dur = fast ? 280 : Math.min(760, (carry ? 1 : 0.8) * (240 * Math.min(1.6, L.distanceScale(sd)) + sd * 0.3));
      const bend = Math.min(56, d * 0.2), nx = -(y - y0) / (d || 1), ny = (x - x0) / (d || 1);
      const cx = (x0 + x) / 2 + nx * bend, cy = (y0 + y) / 2 + ny * bend;
      const kf = [], ck = [];
      for (let i = 0; i <= 18; i++) {
        const t = i / 18, px = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * cx + t * t * x, py = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * cy + t * t * y;
        kf.push({ transform: `translate(${px}px, ${py}px) scale(calc(1 / var(--z, 1)))` });
        if (carry) ck.push({ left: px + carry.ox + 'px', top: py + carry.oy + 'px', transform: `rotate(${Math.sin(Math.PI * t) * 4 * (x > x0 ? 1 : -1)}deg) scale(1.03)` });
      }
      this.look(x - x0, y - y0);
      const a = this.n.animate(kf, { duration: dur, easing: L.E.io, fill: 'forwards' });
      let b; if (carry) b = carry.e.animate(ck, { duration: dur, easing: L.E.io, fill: 'forwards' });
      const tick = () => { if (a.playState === 'running') { drawLinks(); requestAnimationFrame(tick); } };
      if (carry) requestAnimationFrame(tick);
      this.cur = [a, b];
      await a.finished.catch(() => {});
      this.x = x; this.y = y; this.set(x, y); a.cancel();
      if (b) { carry.o.x = x + carry.ox; carry.o.y = y + carry.oy; carry.e.style.left = carry.o.x + 'px'; carry.e.style.top = carry.o.y + 'px'; b.cancel(); }
    }
    ring() { const r = h('<i class="acur-ring"></i>'); this.n.appendChild(r); r.animate([{ transform: 'scale(.4)', opacity: 0.9 }, { transform: 'scale(1.6)', opacity: 0 }], { duration: 300, easing: L.E.out }).onfinish = () => r.remove(); }
    async leave() { const a = this.n.animate([{ opacity: 1 }, { opacity: 0, transform: `translate(${this.x + 60}px, ${this.y - 40}px) scale(calc(1 / var(--z, 1)))` }], { duration: 200, easing: L.E.in, fill: 'forwards' }); await a.finished.catch(() => {}); this.n.remove(); }
  }
  const beat = () => L.wait(L.reduced() ? 0 : 90);
  let pending = null; // the suggestion batch awaiting review
  async function agent(kind) {
    if (agentBusy || L.view !== 'board') return;
    if (pending) reject(true);
    const run = (agentBusy = { yield: false, kind });
    const snapshot = JSON.stringify({ objs: B.objs, links: B.links });
    pushUndo();
    select([]);
    L.think('보드 읽는 중');
    $('#agentBtn', root).classList.add('working');
    wb.insertAdjacentHTML('beforeend', '<span class="me-tag" id="meTag" aria-hidden="true">하린</span>');
    const cur = new Cursor();
    const fr2 = obj('f2') || B.objs.find((o) => o.type === 'frame');
    const startX = fr2 ? fr2.x + fr2.w + 120 : 1400;
    cur.set(startX, -60);
    if (!L.reduced()) cur.n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
    await L.wait(L.reduced() ? 0 : 420);
    const batch = { moves: [], links: [], adds: [] };
    const doMove = async (id, tx, ty) => {
      const o = obj(id); if (!o) return;
      const e = el(id), r = rect(o);
      batch.moves.push({ id, x: o.x, y: o.y });
      if (run.yield || L.reduced()) { const a = { x: o.x, y: o.y }; o.x = tx; o.y = ty; e.style.left = tx + 'px'; e.style.top = ty + 'px'; L.anim(e, [{ transform: `translate(${a.x - tx}px, ${a.y - ty}px)` }, { transform: 'none' }], { duration: 280, easing: L.E.io, fill: 'none' }); return; }
      await cur.move(r.x + r.w - 18, r.y + 16, null);
      cur.ring(); e.classList.add('agent-hold');
      await L.wait(90);
      await cur.move(tx + r.w - 18, ty + 16, { e, o, ox: -(r.w - 18), oy: -16 });
      e.classList.remove('agent-hold');
      L.anim(e, [{ transform: 'scale(1.03)' }, { transform: `rotate(${o.rot || 0}deg)` }], { duration: 530, easing: L.E.settle, fill: 'none' });
      e.classList.add('ghost-moved');
      await beat();
    };
    const doLink = async (from, to, label) => {
      const l = { id: 'g' + Math.random().toString(36).slice(2, 6), from, to, author: 'agent', ghost: true, label };
      B.links.push(l); batch.links.push(l.id); drawLinks();
      const p = linkSvg.querySelector(`[data-l="${l.id}"]`), lab = $(`.wl-lab[data-l="${l.id}"]`, world);
      if (!run.yield && !L.reduced()) {
        const r = rect(obj(from)); await cur.move(r.x + r.w / 2, r.y + r.h / 2);
        const len = p.getTotalLength(); p.style.strokeDasharray = `${len}`;
        const a = p.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: 420, easing: L.E.out });
        const rb = rect(obj(to)); cur.move(rb.x + rb.w / 2 - 10, rb.y + rb.h / 2 - 10);
        if (lab) lab.animate([{ opacity: 0, transform: 'translate(-50%,-50%) scale(.9)' }, { opacity: 1, transform: 'translate(-50%,-50%)' }], { duration: 490, delay: 340, easing: L.E.snap, fill: 'backwards' });
        await a.finished; p.style.strokeDasharray = '';
        await L.wait(140);
      }
    };
    const doSticky = async (x, y, text) => {
      if (!run.yield && !L.reduced()) await cur.move(x + 150, y + 20);
      const o = addSticky(x, y, text, { author: 'agent', ghost: true, color: 'lemon', rot: 2, w: 210 });
      undo.pop();
      batch.adds.push(o.id);
      await L.wait(run.yield || L.reduced() ? 0 : 900);
    };
    if (kind === 'tidy' || kind === 'sum') {
      if (obj('c3') && obj('f1')) {
        L.think('묶는 중 · 2개 옮길게요');
        await doMove('c3', 100, 420);
        await doMove('c4', 420, 420);
        L.think('연결 찾는 중');
        await doLink('c2', 'c1', '31:05 ↔ 퀴즈 3 범위');
        await doLink('c3', 'c2', '같은 공식 · 교재 p.142 ↔ 강의 31:05');
        L.think('스티키 쓰는 중');
        await doSticky(1120, 360, kind === 'sum' ? '8주차 한 줄 요약:\n가격 1% → 수요량 몇 %?' : '계산 문제 대비:\n%ΔQ ÷ %ΔP 외우기');
      } else {
        await doSticky(200, 200, '오늘 모은 카드를\n과목별로 묶어 볼까요?');
      }
    } else if (kind === 'quiz') {
      L.think('퀴즈 3 범위로 문제 만드는 중');
      const f = obj('f2') || { x: 820, y: 70, w: 560 };
      const qs = ['가격이 10% 오를 때 수요량이 20% 줄면 탄력성은?', '탄력적인 재화의 가격을 올리면 총수입은?', '수요곡선 위 이동과 곡선 이동을 구분하라'];
      if (!L.reduced()) await cur.move(f.x + 300, f.y + 300);
      for (let i = 0; i < 3; i++) {
        const o = { id: 'q' + i + Date.now(), type: 'card', kind: 'quiz', course: 'econ', x: f.x + 40 + i * 176, y: f.y + 300, w: 164, title: `연습문제 ${i + 1}`, body: qs[i], src: ['근거', i === 2 ? '강의 25:12' : '공지 rev 1 · 강의 31:05'], author: 'agent', ghost: true };
        B.objs.push(o); world.appendChild(h(objTpl(o))); batch.adds.push(o.id);
        L.anim(el(o.id), [{ transform: 'translateY(-30px) rotate(-2deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 530, delay: i * 60, easing: L.E.settle, fill: 'backwards' });
      }
      await L.wait(L.reduced() ? 0 : 700);
    }
    await cur.leave();
    $('#meTag', root) && $('#meTag', root).remove();
    $('#agentBtn', root).classList.remove('working');
    agentBusy = null;
    pending = { batch, snapshot, kind };
    const n = { m: batch.moves.length, l: batch.links.length, a: batch.adds.length };
    L.think(run.yield ? '양보함 · 제안만 남겼어요' : `정리 완료 · 이동 ${n.m} · 연결 ${n.l}`, false);
    showReview(n);
    drawLinks(); save();
    L.activity && L.activity.unshift({ t: '09:4' + (2 + L.activity.length % 6), what: `보드 「기말 지도」 ${kind === 'quiz' ? '연습문제 3' : '정리'}`, sub: `이동 ${n.m} · 연결 ${n.l} · 추가 ${n.a} · 제안`, undo: true });
  }
  function showReview(n) {
    const r = $('#review', root);
    const parts = [n.m && `이동 ${n.m}개`, n.l && `연결 ${n.l}개`, n.a && `${pending.kind === 'quiz' ? '카드' : '스티키'} ${n.a}개`].filter(Boolean).join(', ');
    r.innerHTML = `<span class="orb-s"></span><span class="rv-t"><b>${parts} 제안</b><small>점선은 아직 제안이에요 · 근거에 올리면 원문이 보여요</small></span>
      <button class="btn sm volt" id="rvAcc">모두 수락 <kbd>↵</kbd></button><button class="btn sm ghost" id="rvOne">하나씩</button><button class="btn sm quiet" id="rvRej">거절 <kbd>Esc</kbd></button>`;
    r.hidden = false;
    L.anim(r, [{ opacity: 0, transform: 'translate(-50%, 16px)' }, { opacity: 1, transform: 'translate(-50%, 0)' }], { duration: 350, easing: L.E.sheet, fill: 'none' });
    $('#rvAcc', r).onclick = () => accept(); $('#rvRej', r).onclick = () => reject(); $('#rvOne', r).onclick = () => oneByOne();
  }
  function accept(only) {
    if (!pending) return;
    const { batch } = pending;
    batch.links.filter((id) => !only || only === id).forEach((id) => { const l = B.links.find((x) => x.id === id); if (l) l.ghost = false; });
    batch.adds.filter((id) => !only || only === id).forEach((id) => {
      const o = obj(id); if (!o) return; o.ghost = false;
      const n = el(id); const fresh = h(objTpl(o)); n.replaceWith(fresh);
      if (o.type === 'sticky') L.anim(fresh.querySelector('.ws-text'), [{ opacity: 0.4, fontWeight: 300 }, { opacity: 1, fontWeight: 600 }], { duration: 280, fill: 'none' });
    });
    $$('.ghost-moved', world).forEach((e) => e.classList.remove('ghost-moved'));
    drawLinks();
    $$('path.wl.ag', linkSvg).forEach((p) => L.anim(p, [{ strokeWidth: 4 }, { strokeWidth: 2 }], { duration: 400, fill: 'none' }));
    if (only) return;
    pending = null; save();
    hideReview();
    L.toast('수락함 · 이제 내 보드의 것이에요', { action: '되돌리기', key: '⌘Z', onAction: doUndo, orb: true });
  }
  function reject(silent) {
    if (!pending) return;
    const v = JSON.parse(pending.snapshot);
    const before = new Map(B.objs.map((o) => [o.id, { x: o.x, y: o.y }]));
    pending.batch.adds.forEach((id) => { const e = el(id); if (e) L.anim(e, [{ opacity: 1 }, { opacity: 0, transform: 'scale(.96)' }], { duration: 200, easing: L.E.in }); });
    setTimeout(() => {
      B.objs = v.objs; B.links = v.links; renderAll();
      B.objs.forEach((o) => { const a = before.get(o.id), e = el(o.id); if (a && e && (a.x !== o.x || a.y !== o.y)) L.anim(e, [{ transform: `translate(${a.x - o.x}px, ${a.y - o.y}px)` }, { transform: 'none' }], { duration: 280, easing: L.E.io, fill: 'none' }); });
      save();
    }, silent ? 0 : 200);
    undo.pop();
    pending = null; hideReview();
    if (!silent) L.toast('제안을 모두 거절했어요 · 보드는 그대로예요');
  }
  function oneByOne() {
    if (!pending) return;
    const ids = pending.batch.links.concat(pending.batch.adds);
    const r = $('#review', root);
    r.innerHTML = `<span class="orb-s"></span><span class="rv-t"><b>하나씩 고르기</b><small>${ids.length}개 남음</small></span>` + ids.map((id, i) => `<button class="btn sm ghost" data-one="${id}">${i + 1} 수락</button>`).join('') + '<button class="btn sm volt" id="rvAcc">나머지 모두</button>';
    r.onclick = (e) => { const b = e.target.closest('[data-one]'); if (b) { accept(b.dataset.one); b.disabled = true; b.textContent = '✓ 수락'; } };
    $('#rvAcc', r).onclick = () => accept();
  }
  function hideReview() { const r = $('#review', root); const a = L.anim(r, [{ opacity: 1 }, { opacity: 0, transform: 'translate(-50%, 10px)' }], { duration: 200, easing: L.E.in }); (a ? a.finished : Promise.resolve()).then(() => { r.hidden = true; }); }
})();
