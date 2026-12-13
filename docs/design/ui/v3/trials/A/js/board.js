/* board.js — 보드: infinite canvas (pan/zoom, semantic zoom), cards with 원문 lines, stickies (낼나 예샘체), arrows, frames,
   tray drag-in with magnetic snap (M2), agent cursor arranging with a ghost suggestion batch (M3), M7 card drop. */
(() => {
  "use strict";
  const { $, $$, anim, done, flip, svgEl, reduced, E, ms, sleep, esc, icon, store, toast, clamp, lerp, AgentCursor, thinkPill } = A;
  const C = D.course;
  const canvas = $("#canvas"), world = $("#world"), svg = $("#b-svg");
  const B = { x: 24, y: 72, z: 0.8, tool: "v", items: [], frames: [], arrows: [], sel: new Set(), pending: null, history: [] };
  const SLOT_W = 240;

  // ---------- model ----------
  function loadModel() {
    const saved = store.get("board", null);
    const base = JSON.parse(JSON.stringify(D.BOARD));
    // world layout tuned so both frames fit a 928px canvas at 80%
    base.frames = [
      { id: "f1", x: 40, y: 96, w: 552, h: 436, title: "퀴즈 3 · 8주차", sub: "12/4(금) 18:00" },
      { id: "f2", x: 632, y: 96, w: 552, h: 436, title: "기말 범위", sub: "빈 칸에 끌어다 놓기", slots: [[24, 24], [288, 24], [24, 232], [288, 232]] },
    ];
    const pos = { b1: [64, 124], s1: [384, 268], s2: [88, 330], b2: [64, 600], n1: [336, 610], s3: [700, 596] };
    base.items.forEach((it) => { if (pos[it.id]) [it.x, it.y] = pos[it.id]; });
    if (saved && saved.v === 3) { B.items = saved.items; B.frames = saved.frames; B.arrows = saved.arrows; }
    else { B.items = base.items; B.frames = base.frames; B.arrows = base.arrows; }
  }
  let saveT = 0;
  function save() { clearTimeout(saveT); saveT = setTimeout(() => store.set("board", { v: 3, items: B.items.filter((i) => !i.ghost), frames: B.frames.filter((f) => !f.ghost), arrows: B.arrows.filter((a) => !a.ghost) }), 200); }
  const itemById = (id) => B.items.find((i) => i.id === id);
  const elOf = (id) => $(`.bitem[data-id="${id}"]`, world);

  // ---------- render ----------
  function cardInner(it) {
    const c = C(it.course || "ec");
    if (it.type === "sticky") return `<div class="inner" style="--rot:${it.rot || -2}deg">${esc(it.text)}<span class="by">${it.ghost ? `<span class="drv"><i></i>파생 · 근거 2</span>` : esc(it.by || "나")}</span></div>`;
    if (it.type === "note") return `<div class="inner"><div class="ne-top"><span class="ne-ic">탄</span><b style="font-size:14px">${esc(it.title)}</b></div><ul>${it.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul><p class="src">노트 · 경제학 기초 · 초안</p></div>`;
    const kindCls = it.kind === "강의" ? "k-video" : D.KINDS[it.kind] || "k-notice";
    const wave = Array.from({ length: 26 }, (_, i) => `<i style="height:${4 + ((i * 37) % 11)}px"></i>`).join("");
    return `<div class="inner">
      <div class="c-top"><span class="tag ${it.agent ? "agent" : kindCls}">${it.agent ? "에이전트" : it.kind}</span><span class="sw sw-${c.sw}"></span><span class="t-cap">${c.name}</span></div>
      <h5>${esc(it.title)}</h5>
      ${it.type === "seg" ? `<div class="seg">${icon("play")}<span class="tc">${it.tc}</span><span class="wave">${wave}</span></div>` : ""}
      ${it.body ? `<p>${esc(it.body)}</p>` : ""}
      <p class="src">${esc(it.src)}</p></div>`;
  }
  function itemEl(it) {
    const el = document.createElement("div");
    el.className = `bitem ${it.type === "sticky" ? "sticky c-" + (it.color || "lemon") : it.type === "note" ? "bcard note-embed" : "bcard"}${it.ghost ? " ghost" : ""}${it.agent && !it.ghost ? " agent-added" : ""}`;
    el.dataset.id = it.id; el.tabIndex = 0; el.setAttribute("role", "group");
    el.setAttribute("aria-label", it.title || it.text || "");
    el.innerHTML = cardInner(it);
    el.style.transform = `translate(${it.x}px, ${it.y}px)`;
    return el;
  }
  function frameEl(f) {
    const el = document.createElement("div"); el.className = "bitem frame" + (f.agent ? " agent-frame" : ""); el.dataset.frame = f.id;
    el.style.transform = `translate(${f.x}px, ${f.y}px)`;
    el.innerHTML = `<div class="inner" style="width:${f.w}px;height:${f.h}px"><span class="ftitle">${f.agent ? `<span class="orb" style="width:12px;height:12px"></span>` : ""}${esc(f.title)} <span class="t-cap">${esc(f.sub || "")}</span></span>${(f.slots || []).map((s, i) => `<span class="slot" data-slot="${i}" style="left:${s[0]}px;top:${s[1]}px;width:${SLOT_W}px;height:184px">여기에 놓기</span>`).join("")}</div>`;
    return el;
  }
  function render() {
    $$(".bitem, .alab", world).forEach((e) => e.remove());
    B.frames.forEach((f) => world.insertBefore(frameEl(f), svg));
    B.items.forEach((it) => world.append(itemEl(it)));
    markSlots(); drawArrows(); applyView(); renderTray();
    $("#b-count").textContent = B.items.length;
  }
  function markSlots() {
    B.frames.forEach((f) => (f.slots || []).forEach((s, i) => {
      const el = $(`.frame[data-frame="${f.id}"] .slot[data-slot="${i}"]`, world); if (!el) return;
      const sx = f.x + s[0], sy = f.y + s[1];
      el.classList.toggle("filled", B.items.some((it) => Math.abs(it.x - sx) < 4 && Math.abs(it.y - sy) < 4));
    }));
  }
  function applyView() {
    world.style.transform = `translate(${B.x}px, ${B.y}px) scale(${B.z})`;
    world.classList.toggle("far", B.z < 0.6);
    const g = $("#grid-bg"); const s = 24 * B.z; g.style.backgroundSize = `${s}px ${s}px`; g.style.backgroundPosition = `${B.x}px ${B.y}px`;
    $("#z-val").textContent = Math.round(B.z * 100) + "%";
  }
  function zoomAt(nz, sx, sy) {
    nz = clamp(nz, 0.3, 2); const r = canvas.getBoundingClientRect();
    const cx = sx - r.left, cy = sy - r.top;
    B.x = cx - (cx - B.x) * (nz / B.z); B.y = cy - (cy - B.y) * (nz / B.z); B.z = nz; applyView();
  }
  function fit(items) {
    const els = items ? items.map(elOf).filter(Boolean) : $$(".bitem", world);
    if (!els.length) return;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    els.forEach((e) => { const m = posOf(e); const w = e.firstElementChild.offsetWidth, h = e.firstElementChild.offsetHeight; x0 = Math.min(x0, m.x); y0 = Math.min(y0, m.y - (e.classList.contains("frame") ? 40 : 0)); x1 = Math.max(x1, m.x + w); y1 = Math.max(y1, m.y + h); });
    const r = canvas.getBoundingClientRect(), pad = 40, top = 70, bot = 90;
    const z = clamp(Math.min((r.width - pad * 2) / (x1 - x0), (r.height - top - bot) / (y1 - y0)), 0.3, 0.9);
    const tx = pad + ((r.width - pad * 2) - (x1 - x0) * z) / 2 - x0 * z, ty = top - y0 * z;
    animateView(tx, ty, z);
  }
  function fitNow() {
    const els = $$(".bitem", world); if (!els.length) return;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    els.forEach((e) => { const m = posOf(e); const w = e.firstElementChild.offsetWidth, h = e.firstElementChild.offsetHeight; x0 = Math.min(x0, m.x); y0 = Math.min(y0, m.y - (e.classList.contains("frame") ? 40 : 0)); x1 = Math.max(x1, m.x + w); y1 = Math.max(y1, m.y + h); });
    const r = canvas.getBoundingClientRect(); if (!r.width) return;
    const pad = innerWidth <= 760 ? 12 : 32, top = 76, bot = 96;
    B.z = clamp(Math.min((r.width - pad * 2) / (x1 - x0), (r.height - top - bot) / (y1 - y0)), 0.35, 0.9);
    if (innerWidth <= 760) { B.z = clamp((r.width - pad * 2) / 600, 0.5, 0.8); x0 = 36; }
    B.x = pad - x0 * B.z; B.y = top - y0 * B.z; applyView(); drawArrows();
  }
  function animateView(tx, ty, tz) {
    if (reduced()) { B.x = tx; B.y = ty; B.z = tz; applyView(); return; }
    const x0 = B.x, y0 = B.y, z0 = B.z, t0 = performance.now(), D_ = 380;
    const step = (t) => { const k = Math.min(1, (t - t0) / D_), e = 1 - Math.pow(1 - k, 3); B.x = lerp(x0, tx, e); B.y = lerp(y0, ty, e); B.z = lerp(z0, tz, e); applyView(); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  function posOf(el) { const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(el.style.transform); return m ? { x: +m[1], y: +m[2] } : { x: 0, y: 0 }; }
  function toWorld(sx, sy) { const r = canvas.getBoundingClientRect(); return { x: (sx - r.left - B.x) / B.z, y: (sy - r.top - B.y) / B.z }; }

  // ---------- arrows ----------
  function box(id) {
    const it = itemById(id), el = elOf(id); if (!it || !el) return null;
    const p = el._live || { x: it.x, y: it.y };
    return { x: p.x, y: p.y, w: el.firstElementChild.offsetWidth, h: el.firstElementChild.offsetHeight };
  }
  function anchors(a, b) {
    const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 }, bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const dx = bc.x - ac.x, dy = bc.y - ac.y;
    if (Math.abs(dx) > Math.abs(dy) * 0.8) return dx > 0 ? [[a.x + a.w + 6, ac.y], [b.x - 8, bc.y], "h"] : [[a.x - 6, ac.y], [b.x + b.w + 8, bc.y], "h"];
    return dy > 0 ? [[ac.x, a.y + a.h + 6], [bc.x, b.y - 8], "v"] : [[ac.x, a.y - 6], [bc.x, b.y + b.h + 8], "v"];
  }
  function arrowD(a, b) {
    const [p, q, o] = anchors(a, b);
    const k = o === "h" ? Math.max(40, Math.abs(q[0] - p[0]) * 0.45) : Math.max(40, Math.abs(q[1] - p[1]) * 0.45);
    const c1 = o === "h" ? [p[0] + Math.sign(q[0] - p[0]) * k, p[1]] : [p[0], p[1] + Math.sign(q[1] - p[1]) * k];
    const c2 = o === "h" ? [q[0] - Math.sign(q[0] - p[0]) * k, q[1]] : [q[0], q[1] - Math.sign(q[1] - p[1]) * k];
    const ang = Math.atan2(q[1] - c2[1], q[0] - c2[0]);
    const mid = { x: (p[0] + 3 * c1[0] + 3 * c2[0] + q[0]) / 8, y: (p[1] + 3 * c1[1] + 3 * c2[1] + q[1]) / 8 };
    return { d: `M${p[0]},${p[1]} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${q[0]},${q[1]}`, end: q, ang, mid };
  }
  function drawArrows(animateIds) {
    svg.innerHTML = ""; $$(".alab", world).forEach((l) => l.remove());
    svg.setAttribute("width", 4000); svg.setAttribute("height", 3000);
    B.arrows.forEach((ar) => {
      const a = box(ar.from), b = box(ar.to); if (!a || !b) return;
      const g = arrowD(a, b);
      const head = `M${g.end[0] - 9 * Math.cos(g.ang - 0.45)},${g.end[1] - 9 * Math.sin(g.ang - 0.45)} L${g.end[0]},${g.end[1]} L${g.end[0] - 9 * Math.cos(g.ang + 0.45)},${g.end[1] - 9 * Math.sin(g.ang + 0.45)}`;
      const anim_ = animateIds && animateIds.includes(ar.id) && !reduced();
      const grp = svgEl("g", {}, svg);
      let p;
      if (ar.ghost && anim_) {
        const mid = "m-" + ar.id;
        const mask = svgEl("mask", { id: mid, maskUnits: "userSpaceOnUse", x: -100, y: -100, width: 4200, height: 3200 }, grp);
        const mp = svgEl("path", { d: g.d, stroke: "#fff", "stroke-width": 8, fill: "none" }, mask);
        A.draw(mp, { dur: 420 });
        p = svgEl("path", { d: g.d, class: "ar ghost", mask: `url(#${mid})` }, grp);
      } else {
        p = svgEl("path", { d: g.d, class: "ar" + (ar.ghost ? " ghost" : "") }, grp);
        if (anim_) A.draw(p, { dur: 420 });
      }
      const h = svgEl("path", { d: head, class: "ah" + (ar.ghost ? " ghost" : "") }, grp);
      if (anim_) h.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: 336, fill: "both" });
      if (ar.label) {
        const l = document.createElement("span"); l.className = "alab" + (ar.ghost ? " ghost" : ""); l.dataset.arrow = ar.id;
        l.innerHTML = (ar.ghost || ar.agent ? `<span class="drv"><i></i>파생</span>` : "") + esc(ar.label);
        l.style.left = g.mid.x + "px"; l.style.top = g.mid.y + "px"; world.append(l);
        if (anim_) anim(l, [{ opacity: 0, transform: "translate(-50%,-50%) scale(.9)" }, { opacity: 1, transform: "translate(-50%,-50%)" }], { dur: 240, delay: 340, ease: E.snap });
      }
    });
  }

  // ---------- drag physics (M2 vocabulary) ----------
  function freeSlots(exceptId) {
    const out = [];
    B.frames.forEach((f) => (f.slots || []).forEach((s, i) => {
      const sx = f.x + s[0], sy = f.y + s[1];
      if (!B.items.some((it) => it.id !== exceptId && Math.abs(it.x - sx) < 4 && Math.abs(it.y - sy) < 4)) out.push({ f, i, x: sx, y: sy, el: $(`.frame[data-frame="${f.id}"] .slot[data-slot="${i}"]`, world) });
    }));
    return out;
  }
  function dragItem(el, e, o = {}) {
    const it = itemById(el.dataset.id); if (!it) return;
    el.classList.add("lifted"); el.style.zIndex = 20;
    const start = toWorld(e.clientX, e.clientY), ox = start.x - it.x, oy = start.y - it.y;
    const st = { x: it.x, y: it.y, sx: e.clientX, lastX: e.clientX, lastT: performance.now(), tilt: 0, tgt: 0, scale: 1, hot: null, moved: false };
    const isCard = it.type !== "sticky";
    let raf = 0, running = true;
    const guide = $(".guide", world) || (() => { const g = document.createElement("div"); g.className = "guide"; world.append(g); return g; })();
    const slots = freeSlots(it.id);
    const tick = () => {
      if (!running) return;
      st.scale = lerp(st.scale, reduced() ? 1 : 1.04, 0.35);
      st.tgt *= 0.86; st.tilt = lerp(st.tilt, reduced() ? 0 : st.tgt, 0.2);
      let px = st.x, py = st.y;
      // magnet: within 72px of a free slot, pulled by (1−d/72)²·0.85
      st.hot = null;
      if (isCard) {
        let best = null; slots.forEach((s) => { const d = Math.hypot(s.x - st.x, s.y - st.y); if (d < 72 && (!best || d < best.d)) best = { s, d }; });
        slots.forEach((s) => s.el && s.el.classList.toggle("hot", best && best.s === s));
        if (best) { const k = (1 - best.d / 72) ** 2 * 0.85; px = lerp(st.x, best.s.x, k); py = lerp(st.y, best.s.y, k); st.hot = best.s; }
      }
      // 6px alignment guide on x against other cards
      let gx = null; B.items.forEach((o2) => { if (o2.id !== it.id && Math.abs(o2.x - px) < 6) gx = o2.x; });
      if (gx != null && !st.hot) { px = gx; guide.style.cssText = `left:${gx}px;top:${py - 200}px;height:600px;opacity:.6`; } else guide.style.opacity = 0;
      el._live = { x: px, y: py };
      el.style.transform = `translate(${px}px, ${py}px) rotate(${st.tilt}deg) scale(${st.scale})`;
      drawArrows();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const move = (ev) => {
      const w = toWorld(ev.clientX, ev.clientY); st.x = w.x - ox; st.y = w.y - oy; st.moved = true;
      const now = performance.now(), dt = Math.max(8, now - st.lastT), vx = (ev.clientX - st.lastX) / dt * 16;
      st.tgt = clamp(vx * 0.05 * 6, -6, 6); st.lastX = ev.clientX; st.lastT = now;
      if (o.onMove) o.onMove(ev);
    };
    const up = (ev) => {
      running = false; cancelAnimationFrame(raf);
      removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
      guide.style.opacity = 0; slots.forEach((s) => s.el && s.el.classList.remove("hot"));
      const from = el._live || { x: st.x, y: st.y }; el._live = null;
      if (o.onDrop && o.onDrop(ev, st)) return;
      const prev = { x: it.x, y: it.y };
      let tx, ty, easing, dur;
      if (st.hot) { tx = st.hot.x; ty = st.hot.y; easing = E.snap; dur = ms("--spring-snap-dur");
        const ft = $(`.frame[data-frame="${st.hot.f.id}"] .ftitle`, world);
        if (ft && !reduced()) ft.animate([{ transform: "rotate(0)" }, { transform: "rotate(-5deg)" }, { transform: "rotate(0)" }], { duration: 420, delay: 120, easing: E.snap });
      } else { tx = Math.round(from.x / 8) * 8; ty = Math.round(from.y / 8) * 8; easing = E.settle; dur = ms("--spring-settle-dur"); }
      it.x = tx; it.y = ty; el.style.transform = `translate(${tx}px, ${ty}px)`;
      el.classList.remove("lifted"); el.style.zIndex = "";
      if (!reduced() && st.moved) {
        el.animate([{ transform: `translate(${from.x}px, ${from.y}px) rotate(${st.tilt}deg) scale(${st.scale})` }, { transform: `translate(${tx}px, ${ty}px)` }], { duration: dur, easing });
        const t0 = performance.now(); const fol = () => { drawArrowsLive(); if (performance.now() - t0 < dur) requestAnimationFrame(fol); }; requestAnimationFrame(fol);
      }
      drawArrows(); markSlots(); save();
      if (st.moved && (prev.x !== tx || prev.y !== ty)) B.history.push({ undo: () => { it.x = prev.x; it.y = prev.y; render(); save(); } });
      if (o.onEnd) o.onEnd(st);
    };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  }
  function drawArrowsLive() {
    $$(".bitem", world).forEach((e) => { if (e.dataset.id && e.getAnimations().length) { const m = new DOMMatrixReadOnly(getComputedStyle(e).transform); e._live = { x: m.m41, y: m.m42 }; } });
    drawArrows(); $$(".bitem", world).forEach((e) => (e._live = null));
  }

  // ---------- tray (M2: drag an LMS card from the tray, FLIP gap, magnetic snap) ----------
  function renderTray() {
    const adds = store.get("boardAdds", []);
    const placed = new Set(B.items.map((i) => i.from).filter(Boolean));
    const items = D.INBOX.concat(D.RESUMED_ITEM);
    $("#tray-list").innerHTML = items.map((it) => { const c = C(it.course);
      return `<div class="titem ${placed.has(it.id) ? "placed" : ""}" data-tray="${it.id}" tabindex="0" aria-label="${esc(it.title)} — 보드로 끌기">
        <div class="t-top"><span class="tag ${D.KINDS[it.kind]}">${it.kind}</span><span class="t-cap">${c.name}</span>${adds.includes(it.id) && !placed.has(it.id) ? `<span class="tag agent" style="margin-left:auto">오늘에서 보냄</span>` : ""}</div>
        <b>${esc(it.title)}</b><p class="src">원문 · ${esc(it.src)}</p></div>`; }).join("");
  }
  function trayDrag(ti, e) {
    const id = ti.dataset.tray; if (id === "note" || ti.classList.contains("placed")) return;
    const src = D.INBOX.concat(D.RESUMED_ITEM).find((x) => x.id === id); if (!src) return;
    e.preventDefault();
    const r = ti.getBoundingClientRect();
    const it = { id: "c-" + id + "-" + Date.now().toString(36), from: id, type: "card", kind: src.kind, course: src.course, title: src.title, body: src.sum, src: "원문 · " + src.src, x: 0, y: 0 };
    // floating clone follows the pointer 1:1 (same frame pickup)
    const ghost = document.createElement("div"); ghost.className = "ghost-drag";
    ghost.innerHTML = `<div class="bitem bcard" style="position:static">${cardInner(it)}</div>`;
    document.body.append(ghost);
    const offX = e.clientX - r.left, offY = e.clientY - r.top;
    let tilt = 0, tgt = 0, lx = e.clientX, lt = performance.now(), sc = 1, cx = e.clientX, cy = e.clientY, raf = 0, on = true, hot = null;
    // tray gap closes with FLIP
    const sibs = $$(".titem", $("#tray")).filter((x) => x !== ti);
    flip(sibs, () => { ti.style.display = "none"; }, { dur: 280 });
    const slots = freeSlots();
    const z = () => B.z;
    const tick = () => {
      if (!on) return;
      sc = lerp(sc, 1.04, 0.35); tgt *= 0.86; tilt = lerp(tilt, reduced() ? 0 : tgt, 0.2);
      let gx = cx - offX * z() / 1, gy = cy - offY * z();
      const cr = canvas.getBoundingClientRect();
      hot = null;
      if (cx > cr.left && cy > cr.top) {
        const w = toWorld(gx, gy); let best = null;
        slots.forEach((s) => { const d = Math.hypot(s.x - w.x, s.y - w.y); if (d < 72 && (!best || d < best.d)) best = { s, d }; });
        slots.forEach((s) => s.el && s.el.classList.toggle("hot", best && best.s === s));
        if (best) { const k = (1 - best.d / 72) ** 2 * 0.85; const tw = { x: lerp(w.x, best.s.x, k), y: lerp(w.y, best.s.y, k) }; gx = cr.left + B.x + tw.x * B.z; gy = cr.top + B.y + tw.y * B.z; hot = best.s; }
      }
      ghost.style.transform = `translate(${gx}px, ${gy}px) rotate(${tilt}deg) scale(${sc * z()})`;
      ghost.style.transformOrigin = "0 0";
      ghost._g = { x: gx, y: gy };
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const move = (ev) => { cx = ev.clientX; cy = ev.clientY; const now = performance.now(), dt = Math.max(8, now - lt); tgt = clamp((ev.clientX - lx) / dt * 16 * 0.3, -6, 6); lx = ev.clientX; lt = now; };
    const up = async (ev) => {
      on = false; cancelAnimationFrame(raf); removeEventListener("pointermove", move); removeEventListener("pointerup", up);
      slots.forEach((s) => s.el && s.el.classList.remove("hot"));
      const cr = canvas.getBoundingClientRect();
      const g = ghost._g || { x: cx, y: cy };
      if (cx < cr.left || cy < cr.top) {
        // back over the tray → FLIP home
        ti.style.display = ""; const tr = ti.getBoundingClientRect();
        if (!reduced()) await done(ghost.animate([{ transform: ghost.style.transform }, { transform: `translate(${tr.left}px, ${tr.top}px) scale(${tr.width / 264})` }], { duration: 280, easing: E.io, fill: "forwards" }));
        ghost.remove(); flip(sibs, () => {}, {}); return;
      }
      const w = hot ? { x: hot.x, y: hot.y } : (() => { const p = toWorld(g.x, g.y); return { x: Math.round(p.x / 8) * 8, y: Math.round(p.y / 8) * 8 }; })();
      it.x = w.x; it.y = w.y; B.items.push(it);
      const el = itemEl(it); world.append(el);
      const fromT = `translate(${(g.x - cr.left - B.x) / B.z}px, ${(g.y - cr.top - B.y) / B.z}px) rotate(${tilt}deg) scale(1.04)`;
      ghost.remove();
      if (!reduced()) el.animate([{ transform: fromT }, { transform: `translate(${it.x}px, ${it.y}px)` }], { duration: hot ? ms("--spring-snap-dur") : ms("--spring-settle-dur"), easing: hot ? E.snap : E.settle });
      if (hot) { const ft = $(`.frame[data-frame="${hot.f.id}"] .ftitle`, world); if (ft && !reduced()) ft.animate([{ transform: "rotate(0)" }, { transform: "rotate(-5deg)" }, { transform: "rotate(0)" }], { duration: 420, delay: 140, easing: E.snap }); }
      ti.style.display = ""; markSlots(); renderTray(); save(); $("#b-count").textContent = B.items.length;
      B.history.push({ undo: () => { B.items = B.items.filter((x) => x !== it); render(); save(); } });
      toast(`<span class="ok">${icon("check")}</span>${hot ? "‘" + hot.f.title + "’ 칸에 붙였어요" : "보드에 올렸어요"} · 원문 줄도 같이 왔어요`, { undo: () => { B.items = B.items.filter((x) => x !== it); render(); save(); } });
    };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  }

  // ---------- selection + tools ----------
  function select(ids, add) {
    if (!add) B.sel.clear(); ids.forEach((i) => B.sel.add(i));
    $$(".bitem[data-id]", world).forEach((e) => e.classList.toggle("sel", B.sel.has(e.dataset.id)));
    showSelbar();
  }
  function showSelbar() {
    $$(".selbar", canvas).forEach((s) => s.remove());
    if (!B.sel.size) return;
    const rs = [...B.sel].map(elOf).filter(Boolean).map((e) => e.getBoundingClientRect());
    if (!rs.length) return;
    const cr = canvas.getBoundingClientRect();
    const top = Math.min(...rs.map((r) => r.top)) - cr.top - 48, left = Math.min(...rs.map((r) => r.left)) - cr.left;
    const bar = document.createElement("div"); bar.className = "selbar";
    bar.style.left = Math.max(8, left) + "px"; bar.style.top = Math.max(64, top) + "px";
    bar.innerHTML = `<button type="button" class="ag" data-sa="ask"><span class="orb" style="width:12px;height:12px"></span>에이전트에게 묻기</button><button type="button" data-sa="sum">요약</button><button type="button" data-sa="link">연결 찾기</button><button type="button" data-sa="group">주제별 묶기</button><button type="button" data-sa="note">노트로 만들기</button><button type="button" data-sa="quiz">퀴즈</button><button type="button" data-sa="date">날짜 제안</button><button type="button" data-sa="color">색</button>`;
    canvas.append(bar);
    if (!reduced()) anim(bar, [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { dur: 160 });
    bar.onclick = (e) => { const b = e.target.closest("[data-sa]"); if (!b) return;
      if (b.dataset.sa === "link" || b.dataset.sa === "group") arrange();
      else if (b.dataset.sa === "quiz") quizDrop();
      else if (b.dataset.sa === "color") { [...B.sel].forEach((id) => { const it = itemById(id); if (it && it.type === "sticky") { const cs = ["lemon", "mint", "rose", "sky", "lilac", "peach"]; it.color = cs[(cs.indexOf(it.color) + 1) % cs.length]; } }); render(); save(); select([...B.sel]); }
      else if (b.dataset.sa === "note") { toast(`${icon("note")}선택한 ${B.sel.size}개로 노트 초안을 만들게요 · 노트에서 확인`); }
      else Shell.openCmd(b.textContent.trim() === "요약" ? "선택한 카드 요약해 줘" : b.textContent.trim() === "날짜 제안" ? "공부 날짜 제안해 줘" : "");
    };
  }
  function setTool(t) { B.tool = t; $$("#toolbar .tb").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tool === t))); canvas.classList.toggle("tool-h", t === "h"); }
  let arrowFrom = null, space = false;
  function wireCanvas() {
    canvas.addEventListener("pointerdown", (e) => {
      if (e.button === 1 || B.tool === "h" || space || (e.pointerType === "touch" && !e.target.closest(".bitem[data-id]"))) { pan(e); return; }
      if (B.run) { B.run.yieldNow(); }
      if (e.target.closest(".toolbar, .b-top, .review, .selbar, .b-think")) return;
      const itEl = e.target.closest(".bitem[data-id]");
      if (B.tool === "s" || B.tool === "t") { if (!itEl) { addSticky(toWorld(e.clientX, e.clientY), B.tool === "t"); setTool("v"); } return; }
      if (B.tool === "f") { if (!itEl) { const w = toWorld(e.clientX, e.clientY); B.frames.push({ id: "f" + Date.now(), x: Math.round(w.x / 8) * 8, y: Math.round(w.y / 8) * 8, w: 320, h: 240, title: "새 프레임", sub: "" }); render(); save(); setTool("v"); } return; }
      if (B.tool === "a") { if (itEl) { if (!arrowFrom) { arrowFrom = itEl.dataset.id; select([arrowFrom]); } else if (arrowFrom !== itEl.dataset.id) { const ar = { id: "a" + Date.now(), from: arrowFrom, to: itEl.dataset.id, label: "" }; B.arrows.push(ar); drawArrows([ar.id]); save(); arrowFrom = null; select([]); setTool("v"); B.history.push({ undo: () => { B.arrows = B.arrows.filter((x) => x !== ar); drawArrows(); save(); } }); } } return; }
      if (itEl) {
        if (itEl.querySelector('[contenteditable="true"]')) return;
        if (!B.sel.has(itEl.dataset.id) || e.shiftKey) select([itEl.dataset.id], e.shiftKey);
        $$(".selbar", canvas).forEach((s) => s.remove());
        dragItem(itEl, e, { onEnd: () => showSelbar() });
        return;
      }
      marquee(e);
    });
    canvas.addEventListener("dblclick", (e) => {
      const s = e.target.closest(".sticky"); if (!s) { if (!e.target.closest(".bitem")) addSticky(toWorld(e.clientX, e.clientY)); return; }
      const inner = $(".inner", s), it = itemById(s.dataset.id);
      inner.contentEditable = "true"; $(".by", inner) && $(".by", inner).remove(); inner.focus();
      document.getSelection().selectAllChildren(inner); document.getSelection().collapseToEnd();
      inner.onblur = () => { inner.contentEditable = "false"; it.text = inner.textContent.trim() || "메모"; render(); save(); };
    });
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) zoomAt(B.z * Math.exp(-e.deltaY * 0.0022), e.clientX, e.clientY);
      else { B.x -= e.deltaX; B.y -= e.deltaY; applyView(); }
      $$(".selbar", canvas).forEach((s) => s.remove());
    }, { passive: false });
    $("#z-in").onclick = () => { const r = canvas.getBoundingClientRect(); zoomAt(B.z * 1.2, r.left + r.width / 2, r.top + r.height / 2); };
    $("#z-out").onclick = () => { const r = canvas.getBoundingClientRect(); zoomAt(B.z / 1.2, r.left + r.width / 2, r.top + r.height / 2); };
    $("#z-fit").onclick = () => fit();
    $("#toolbar").addEventListener("click", (e) => { const b = e.target.closest(".tb"); if (b) setTool(b.dataset.tool); });
    $("#arrange").onclick = () => arrange();
    $("#tray").addEventListener("pointerdown", (e) => { const ti = e.target.closest(".titem"); if (ti) trayDrag(ti, e); });
    const tog = (on) => { $("#bview").classList.toggle("tray-off", innerWidth > 760 && !on); $("#bview").classList.toggle("tray-open", innerWidth <= 760 && on); };
    $("#tray-close").onclick = () => tog(false);
    $("#tray-open").onclick = () => tog(innerWidth <= 760 ? !$("#bview").classList.contains("tray-open") : $("#bview").classList.contains("tray-off"));
    addEventListener("keydown", (e) => {
      if (!$("#v-board").classList.contains("on")) return;
      if (e.key === " " && !e.target.closest("[contenteditable='true'], input, textarea")) { space = true; canvas.classList.add("panning"); if (e.target === canvas || e.target === document.body) e.preventDefault(); }
    });
    addEventListener("keyup", (e) => { if (e.key === " ") { space = false; canvas.classList.remove("panning"); } });
  }
  function onKey(e) {
    if (!$("#v-board").classList.contains("on") || e.target.closest("[contenteditable='true'], input, textarea")) return;
    const k = e.key.toLowerCase();
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); arrange(); return; }
    if ((e.metaKey || e.ctrlKey) && (k === "=" || k === "+")) { e.preventDefault(); $("#z-in").click(); return; }
    if ((e.metaKey || e.ctrlKey) && k === "-") { e.preventDefault(); $("#z-out").click(); return; }
    if ((e.metaKey || e.ctrlKey) && k === "z") { e.preventDefault(); undo(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (B.pending && e.key === "Enter") { e.preventDefault(); acceptAll(); return; }
    if (B.pending && e.key === "Escape") { e.preventDefault(); rejectAll(); return; }
    if (e.key === "Escape") { select([]); arrowFrom = null; setTool("v"); return; }
    if ("vhstaf".includes(k) && k.length === 1) { setTool(k); return; }
    if (k === "1") { fit(); return; }
    if (k === "2" && B.sel.size) { fit([...B.sel].map(itemById)); return; }
    if ((e.key === "Delete" || e.key === "Backspace") && B.sel.size) {
      const gone = B.items.filter((i) => B.sel.has(i.id)), garr = B.arrows.filter((a) => B.sel.has(a.from) || B.sel.has(a.to));
      B.items = B.items.filter((i) => !B.sel.has(i.id)); B.arrows = B.arrows.filter((a) => !garr.includes(a));
      select([]); render(); save();
      toast(`${gone.length}개를 지웠어요`, { undo: () => { B.items.push(...gone); B.arrows.push(...garr); render(); save(); } });
    }
  }
  function undo() { if (toast.lastUndo) { toast.lastUndo(); toast.lastUndo = null; return; } const h = B.history.pop(); if (h) h.undo(); }
  function pan(e) {
    const x0 = e.clientX, y0 = e.clientY, bx = B.x, by = B.y; canvas.classList.add("panning");
    canvas.setPointerCapture(e.pointerId);
    const move = (ev) => { B.x = bx + ev.clientX - x0; B.y = by + ev.clientY - y0; applyView(); };
    const up = () => { canvas.removeEventListener("pointermove", move); canvas.removeEventListener("pointerup", up); if (!space) canvas.classList.remove("panning"); };
    canvas.addEventListener("pointermove", move); canvas.addEventListener("pointerup", up);
  }
  function marquee(e) {
    const cr = canvas.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY; let m = null;
    const move = (ev) => {
      if (!m && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 4) { m = document.createElement("div"); m.className = "marquee"; canvas.append(m); }
      if (!m) return;
      const l = Math.min(x0, ev.clientX), t = Math.min(y0, ev.clientY), w = Math.abs(ev.clientX - x0), h = Math.abs(ev.clientY - y0);
      Object.assign(m.style, { left: l - cr.left + "px", top: t - cr.top + "px", width: w + "px", height: h + "px" });
      const ids = $$(".bitem[data-id]", world).filter((el) => { const r = el.getBoundingClientRect(); return r.right > l && r.left < l + w && r.bottom > t && r.top < t + h; }).map((el) => el.dataset.id);
      select(ids);
    };
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); if (m) m.remove(); else select([]); };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  }
  function addSticky(w, plain) {
    const it = { id: "s" + Date.now().toString(36), type: "sticky", x: Math.round(w.x / 8) * 8, y: Math.round(w.y / 8) * 8, color: plain ? "sky" : "lemon", rot: plain ? 0 : (Math.random() * 4 - 2).toFixed(1), text: plain ? "텍스트" : "메모", by: "나" };
    B.items.push(it); const el = itemEl(it); world.append(el);
    if (!reduced()) el.firstElementChild.animate([{ transform: `rotate(${it.rot}deg) scale(.82)`, opacity: 0 }, { transform: `rotate(${it.rot}deg) scale(1)`, opacity: 1 }], { duration: ms("--spring-snap-dur"), easing: E.snap });
    save(); $("#b-count").textContent = B.items.length;
    B.history.push({ undo: () => { B.items = B.items.filter((x) => x !== it); render(); save(); } });
    setTimeout(() => el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: 0, clientY: 0 })), 30);
  }

  // ---------- M3: the agent arranges (ghost suggestion batch) ----------
  async function arrange() {
    if (B.run || B.pending) return;
    if (Shell.view !== "board") { Shell.go("board"); await sleep(520); }
    const b2 = itemById("b2"), n1 = itemById("n1"), s3 = itemById("s3");
    if (!b2 || !n1 || !s3) { toast(`${icon("check")}지금은 정리할 게 없어요 · 처음 배치로 돌리려면 데모 ‘기본’`); return; }
    select([]);
    const pill = thinkPill($("#b-think"), "보드 읽는 중");
    const cursor = new AgentCursor(world, (canvas.clientWidth - B.x) / B.z + 40, (-B.y) / B.z + 40);
    cursor.show();
    let yielded = false;
    B.run = { yieldNow() { if (yielded) return; yielded = true; cursor.yield = true; pill.set("손대셨네요 · 남은 것만 빠르게"); } };
    const f2 = B.frames.find((f) => f.id === "f2");
    const before = B.items.map((i) => ({ id: i.id, x: i.x, y: i.y }));
    const newFrame = { id: "fa", x: 940, y: 600, w: 260, h: 240, title: "현대시 · 쪽지시험", sub: "다른 과목", agent: true, ghost: true };
    const plan = [ { it: b2, x: f2.x + 24, y: f2.y + 24 }, { it: n1, x: f2.x + 288, y: f2.y + 24 }, { it: s3, x: newFrame.x + 38, y: newFrame.y + 30 } ];
    await sleep(reduced() ? 0 : 360);
    pill.set(`묶는 중 · ${plan.length}개 옮길게요`);
    for (const step of plan) {
      const el = elOf(step.it.id); if (!el) continue;
      const w = el.firstElementChild.offsetWidth;
      // approach at 0.8×, click ring, lift 90ms, carry on the same arc, drop on --spring-settle
      await cursor.moveTo(step.it.x + w - 8, step.it.y + 18, null, 0.8);
      cursor.click();
      if (step === plan[2] && !$('.frame[data-frame="fa"]', world)) {
        B.frames.push(newFrame); const fe = frameEl(newFrame); world.insertBefore(fe, svg);
        if (!reduced()) { anim($(".inner", fe), [{ clipPath: "inset(0 100% 100% 0 round 18px)" }, { clipPath: "inset(0 0 0 0 round 18px)" }], { dur: 420, ease: E.out }); anim($(".ftitle", fe), [{ opacity: 0, transform: "scale(.82)" }, { opacity: 1, transform: "none" }], { dur: ms("--spring-snap-dur"), ease: E.snap, delay: 200 }); }
      }
      if (!reduced() && !yielded) await done(el.animate([{ transform: `translate(${step.it.x}px, ${step.it.y}px)` }, { transform: `translate(${step.it.x}px, ${step.it.y}px) scale(1.03)` }], { duration: 90, fill: "forwards" }));
      el.classList.add("lifted");
      await cursor.moveTo(step.x + w - 8, step.y + 18, { el, ox: -(w - 8), oy: -18, r0: 0, r1: 0 });
      step.it.x = step.x; step.it.y = step.y;
      el.getAnimations().forEach((a) => a.cancel());
      el.style.transform = `translate(${step.x}px, ${step.y}px)`;
      if (!reduced() && !yielded) el.animate([{ transform: `translate(${step.x}px, ${step.y}px) scale(1.03)` }, { transform: `translate(${step.x}px, ${step.y}px)` }], { duration: ms("--spring-settle-dur"), easing: E.settle });
      el.classList.remove("lifted"); el.classList.add("agent-added");
      drawArrows(); markSlots();
      await sleep(reduced() || yielded ? 0 : ms("--agent-beat"));
    }
    // arrows with reasons (dashed until accepted) + one ghost sticky
    pill.set("연결 긋는 중");
    const arrs = [
      { id: "ag1", from: "b1", to: "b2", label: "퀴즈 3 범위 ↔ 31:05 ‘기말 계산’", ghost: true, agent: true },
      { id: "ag2", from: "b2", to: "n1", label: "근거 · 전사 31:05", ghost: true, agent: true },
    ];
    B.arrows.push(...arrs);
    await cursor.moveTo(f2.x + 120, f2.y + 200, null, 0.8);
    drawArrows(arrs.map((a) => a.id));
    await sleep(reduced() ? 0 : 460);
    const gs = { id: "g-st", type: "sticky", x: f2.x + 24 + 28, y: f2.y + 232 + 10, color: "lemon", rot: -1.5, text: "탄력성 계산 연습 2문제 만들까요?", ghost: true };
    B.items.push(gs); const gel = itemEl(gs); world.append(gel);
    if (!reduced()) gel.firstElementChild.animate([{ transform: "rotate(-1.5deg) scale(.82)", opacity: 0 }, { transform: "rotate(-1.5deg) scale(1)", opacity: 1 }], { duration: ms("--spring-snap-dur"), easing: E.snap });
    await sleep(reduced() ? 0 : 300);
    cursor.hide();
    pill.done(`정리 완료 · ${plan.length}개 이동, 화살표 2`);
    B.run = null;
    B.pending = { moves: before, arrows: arrs.map((a) => a.id), items: [gs.id], frames: [newFrame.id] };
    showReview(`이동 <b>${plan.length}</b> · 연결 <b>2</b> · 스티키 <b>1</b>`);
    setTimeout(() => pill.close(), 2200);
  }
  function showReview(what) {
    $$(".review", canvas).forEach((r) => r.remove());
    const bar = document.createElement("div"); bar.className = "review"; bar.setAttribute("role", "region"); bar.setAttribute("aria-label", "에이전트 제안 검토");
    bar.innerHTML = `<span class="orb"></span><span>에이전트 제안 · ${what}</span><button class="btn btn-lime btn-sm" type="button" data-r="all">모두 수락 <kbd>↵</kbd></button><button class="btn btn-ghost btn-sm" type="button" data-r="one">하나씩</button><button class="btn btn-ghost btn-sm" type="button" data-r="no">되돌리기 <kbd>Esc</kbd></button>`;
    canvas.append(bar);
    if (!reduced()) anim(bar, [{ opacity: 0, transform: "translate(-50%, 8px)" }, { opacity: 1, transform: "translate(-50%, 0)" }], { dur: 280, ease: E.sheet });
    bar.onclick = (e) => { const b = e.target.closest("[data-r]"); if (!b) return; if (b.dataset.r === "all") acceptAll(); else if (b.dataset.r === "no") rejectAll(); else acceptOne(); };
  }
  function hideReview() { $$(".review", canvas).forEach((r) => { if (reduced()) r.remove(); else done(anim(r, [{ opacity: 1 }, { opacity: 0 }], { dur: 160, ease: E.in })).then(() => r.remove()); }); }
  function acceptAll() {
    const p = B.pending; if (!p) return; B.pending = null;
    const snapshot = JSON.parse(JSON.stringify({ items: B.items, arrows: B.arrows, frames: B.frames }));
    B.arrows.forEach((a) => { if (p.arrows.includes(a.id)) a.ghost = false; });
    B.items.forEach((i) => { if (p.items.includes(i.id)) { i.ghost = false; i.by = "에이전트 · 수락함"; } });
    B.frames.forEach((f) => { if (p.frames.includes(f.id)) f.ghost = false; });
    render(); save(); hideReview();
    toast(`<span class="ok">${icon("check")}</span>수락했어요 · 한 번에 되돌릴 수 있어요`, { undo: () => { B.items = snapshot.items; B.arrows = snapshot.arrows; B.frames = snapshot.frames; B.pending = p; render(); showReview("다시 검토"); } });
    Shell.log("보드 정리 수락 · 이동 3 · 연결 2 · 스티키 1");
  }
  function acceptOne() {
    const p = B.pending; if (!p) return;
    const nextA = p.arrows.find((id) => B.arrows.find((a) => a.id === id && a.ghost));
    if (nextA) { B.arrows.find((a) => a.id === nextA).ghost = false; drawArrows(); toast(`<span class="ok">${icon("check")}</span>연결 1개 수락 · 남은 제안은 그대로`); save(); return; }
    acceptAll();
  }
  async function rejectAll() {
    const p = B.pending; if (!p) return; B.pending = null;
    B.arrows = B.arrows.filter((a) => !p.arrows.includes(a.id));
    B.items = B.items.filter((i) => !p.items.includes(i.id));
    B.frames = B.frames.filter((f) => !p.frames.includes(f.id));
    const els = p.moves.map((m) => elOf(m.id)).filter(Boolean);
    await flip(els, () => { p.moves.forEach((m) => { const it = itemById(m.id); if (it) { it.x = m.x; it.y = m.y; } }); render(); }, { dur: 350, stagger: 30 });
    render(); save(); hideReview();
    toast(`${icon("undo")}제안을 모두 되돌렸어요 · 보드는 원래대로`);
  }
  // M7 follow-through: three agent-tagged cards drop onto the board (60ms apart, --spring-settle)
  async function quizDrop() {
    if (Shell.view !== "board") { Shell.go("board"); await sleep(560); }
    const f1 = B.frames.find((f) => f.id === "f1");
    const base = { x: f1 ? f1.x + f1.w + 40 : 600, y: f1 ? f1.y + 470 : 600 };
    const qs = [["Q1 · 가격탄력성 계산", "가격이 10% 오를 때 수요량이 15% 줄면 탄력성은?"], ["Q2 · 탄력적/비탄력적", "탄력성 0.4인 재화의 가격을 올리면 총수입은?"], ["Q3 · 31:05 공식", "중점 공식으로 탄력성을 구하는 이유는?"]];
    const made = qs.map(([t, b], i) => ({ id: "q" + Date.now().toString(36) + i, type: "card", kind: "퀴즈", agent: true, ghost: true, course: "ec", title: t, body: b, src: "근거 · 퀴즈 3 공지 rev 1 · 전사 31:05", x: 64 + i * 264, y: 840 }));
    made.forEach((it) => B.items.push(it));
    made.forEach((it, i) => { const el = itemEl(it); world.append(el);
      if (!reduced()) el.animate([{ transform: `translate(${it.x}px, ${it.y - 30}px) rotate(${[-2, 1.6, -1.2][i]}deg)`, opacity: 0, offset: 0 }, { opacity: 1, offset: 0.22 }, { transform: `translate(${it.x}px, ${it.y}px)`, opacity: 1 }], { duration: ms("--spring-settle-dur"), delay: i * 60, easing: E.settle, fill: "backwards" }); });
    setTimeout(() => fit(), 260);
    B.pending = { moves: [], arrows: [], items: made.map((m) => m.id), frames: [] };
    showReview(`카드 <b>3</b> · 연습문제`);
    $("#b-count").textContent = B.items.length;
  }

  // inbox → board (from 오늘, B key)
  A.bus.addEventListener("board-add", (e) => {
    const src = D.INBOX.concat(D.RESUMED_ITEM).find((x) => x.id === e.detail); if (!src) return;
    if (B.items.some((i) => i.from === src.id)) return;
    const slot = freeSlots()[0];
    const it = { id: "c-" + src.id, from: src.id, type: "card", kind: src.kind, course: src.course, title: src.title, body: src.sum, src: "원문 · " + src.src, x: slot ? slot.x : 40, y: slot ? slot.y : 900 };
    B.items.push(it); save(); if (loaded) render();
  });

  let loaded = false;
  function onShow() {
    if (!loaded) { loadModel(); render(); loaded = true; requestAnimationFrame(fitNow); }
    else { renderTray(); }
    document.fonts && document.fonts.load("23px 'Nelna_Yesam-Rg'", "메모").then(() => drawArrows()).catch(() => {});
    requestAnimationFrame(() => drawArrows());
  }
  function reset() { store.del("board"); loaded = false; B.pending = null; $$(".review", canvas).forEach((r) => r.remove()); if (Shell.view === "board") onShow(); }
  wireCanvas();
  addEventListener("keydown", onKey);
  window.Board = { onShow, arrange, quizDrop, reset, B, fit };
})();
