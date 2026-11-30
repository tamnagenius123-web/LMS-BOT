/* LMS-BOT v3 · trial B — 보드 (whiteboard). Framework-free, hand-built canvas (owner decision 4).
   M2 drag from 수집함 with magnetic slots, M3 agent cursor arranges + draws + adds a sticky as ONE ghost batch,
   pan/zoom with semantic zoom, stickies in Kcalli, student wires (solid) vs agent wires (dashed until accepted),
   accept / one-by-one / reject / undo, persisted in localStorage (demo only). */
(() => {
  "use strict";
  const { $, $$, anim, enter, svgEl, draw, thinkPill, toast, store, sleep, reduced, E, clamp, lerp, AgentCursor } = window.M;
  const L = window.LMSB, D = window.LMSB_DATA, ICON = L.ICON, COURSE = L.COURSE, cvar = L.cvar;
  const KEY = "lmsb:board-v3";
  const Q = new URLSearchParams(location.search);

  const DEF = () => ({
    cam: null,
    frames: [
      { id: "f1", x: 40, y: 40, w: 524, h: 430, title: "8주차 · 탄력성" },
      { id: "f2", x: 600, y: 40, w: 524, h: 430, title: "퀴즈 3 범위" },
    ],
    items: [
      { id: "c2", type: "card", kind: "강의 구간", course: "econ", x: 72, y: 96, w: 232, title: "“기말에 계산 문제 하나는 꼭”", body: "탄력성 공식, 중점 공식으로 하나는 꼭 낼 거예요.", src: "강의 8주차 · ▶ 31:05–32:40 · 전사", tc: "31:05" },
      { id: "c1", type: "card", kind: "공지", course: "econ", x: 632, y: 96, w: 232, title: "퀴즈 3 범위: 8주차 탄력성까지", body: "12/4(금) 18:00 마감. 계산 문제 2문항 포함.", src: "LMS 공지 · 12/01 09:00 · rev 2" },
      { id: "s1", type: "sticky", color: "mint", x: 88, y: 348, w: 184, text: "탄력성 공식 손으로 두 번 써 보기", rot: -1.6 },
      { id: "s2", type: "sticky", color: "peach", x: 648, y: 296, w: 176, text: "계산 문제 = 중점 공식?", rot: 1.4 },
      { id: "c3", type: "card", kind: "과제", course: "econ", x: 1176, y: 64, w: 220, title: "퀴즈 3 (온라인)", body: "12/4(금) 18:00 KST · 제출은 LMS에서 직접", src: "LMS 과제 · 11/28 14:02 · rev 1" },
      { id: "c4", type: "note", course: "econ", x: 1176, y: 236, w: 220, title: "8주차 · 탄력성", body: "복습 노트 · 4단원 · 초안 a3f9", src: "노트 · 에이전트 초안 07:32" },
      { id: "c5", type: "card", kind: "교재", course: "econ", x: 1176, y: 420, w: 220, title: "교재 p.142 — 중점 공식", body: "(ΔQ / 평균 Q) ÷ (ΔP / 평균 P)", src: "교재 위치 · 7장 p.142 · 오프라인 매핑" },
      { id: "s3", type: "sticky", color: "lilac", x: 360, y: 500, w: 176, text: "퀴즈 끝나면 이 보드 정리", rot: -0.8 },
      { id: "s4", type: "sticky", color: "sky", x: 640, y: 504, w: 196, text: "시험 범위: 7–8주차. 7주차는 이미 정리함", rot: 1.1 },
    ],
    wires: [{ id: "w1", from: "s1", to: "c2", by: "me" }],
    tray: ["i1", "i2", "i3", "i5"],
  });
  let B = store.get(KEY, null) || DEF();
  if (Q.get("state") === "empty") B = { cam: null, frames: [], items: [], wires: [], tray: ["i1", "i2", "i3", "i4", "i5"] };
  const save = (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => { store.set(KEY, B); const s = $("#wbSaved"); s.textContent = "저장됨 · 방금"; anim(s, [{ opacity: .3 }, { opacity: 1 }], { dur: 280 }); }, 300); }; })();

  const vp = $("#wbVp"), world = $("#wbWorld"), wires = $("#wbWires"), wb = $("#wb");
  let cam = { x: 40, y: 40, z: 1 }, tool = "select", sel = new Set(), running = null, pending = null, undoStack = [];
  const byId = (id) => B.items.find((i) => i.id === id);

  // ---------- render ----------
  function itemHTML(it) {
    if (it.type === "sticky") return `<div class="st-text" ${it.ghost ? "" : 'contenteditable="true"'} spellcheck="false">${it.text}</div>${it.ghost ? `<span class="derived ghost st-chip">${ICON("agent")}파생 · 근거 2</span>` : ""}`;
    if (it.type === "text") return `<div class="tx" contenteditable="true" spellcheck="false">${it.text}</div>`;
    const c = COURSE[it.course] || { name: "" };
    const kind = it.type === "note" ? `<span class="kind">${ICON("notes")}노트</span>` : `<span class="kind ${it.kind === "강의 구간" ? "video" : ""}">${it.kind === "강의 구간" ? ICON("play") : ""}${it.kind}</span>`;
    return `<div class="ci-h">${kind}<span class="ci-course"><i class="sw" style="--c:${cvar(it.course || "econ")}"></i>${c.name}</span></div>
      <h4 class="ci-t">${it.tc ? `<button class="tc mono" tabindex="-1">${ICON("play")}${it.tc}</button>` : ""}${it.title}</h4>
      <p class="ci-b">${it.body}</p>
      ${it.tc ? `<div class="wave" aria-hidden="true">${Array.from({ length: 34 }, (_, i) => `<i style="height:${4 + Math.abs(Math.sin(i * 1.7) * 14 + Math.sin(i * .6) * 6)}px"></i>`).join("")}</div>` : ""}
      ${it.type === "note" ? `<div class="ci-prog"><span style="width:25%"></span></div><a class="ci-open" href="#notes/study">페이지로 펼치기 ${ICON("arrow")}</a>` : ""}
      <div class="src"><span>원문 · ${it.src}</span></div>
      ${it.agent ? `<span class="ai-tag">${ICON("agent")}AI가 배치함</span>` : ""}
      ${it.isNew ? `<span class="new-tag">방금</span>` : ""}`;
  }
  function el(it) { return world.querySelector(`.wb-item[data-id="${it.id}"]`); }
  function tf(it, extra = "") { return `translate(${it.x}px, ${it.y}px) rotate(${it.rot || 0}deg)${extra}`; }
  function render() {
    $$(".wb-item, .wb-frame, .wire-label, .slot", world).forEach((n) => n.remove());
    B.frames.forEach((f) => {
      const d = document.createElement("div"); d.className = "wb-frame" + (f.ghost ? " ghost" : ""); d.dataset.id = f.id;
      d.style.cssText = `transform:translate(${f.x}px,${f.y}px);width:${f.w}px;height:${f.h}px`;
      d.innerHTML = `<span class="fr-title" contenteditable="true" spellcheck="false">${f.title}</span><span class="fr-n mono">${countIn(f)}</span>`;
      world.insertBefore(d, wires);
    });
    B.items.forEach((it) => {
      const d = document.createElement("div");
      d.className = `wb-item ${it.type === "card" || it.type === "note" ? "card-item" : it.type}${it.type === "note" ? " note-card" : ""}${it.ghost ? " ghost" : ""}${it.agent && it.pending ? " pending" : ""}${sel.has(it.id) ? " selected" : ""}`;
      d.dataset.id = it.id; d.style.width = it.w + "px"; d.style.transform = tf(it);
      if (it.type === "sticky") d.style.setProperty("--st", `var(--st-${it.color})`);
      d.innerHTML = itemHTML(it);
      world.append(d);
    });
    renderWires();
    $("#wbCount").textContent = B.items.filter((i) => i.type !== "text").length;
    $("#wbEmpty").hidden = B.items.length > 0;
    renderTray();
    updateSelBar();
  }
  function countIn(f) { return B.items.filter((i) => i.x >= f.x && i.x < f.x + f.w && i.y >= f.y && i.y < f.y + f.h).length; }
  // anchors: pick the facing sides of two boxes
  function box(it) { const n = el(it); return { x: it.x, y: it.y, w: n ? n.offsetWidth : it.w, h: n ? n.offsetHeight : 120 }; }
  function anchors(a, b) {
    const A = box(a), Bx = box(b), ac = [A.x + A.w / 2, A.y + A.h / 2], bc = [Bx.x + Bx.w / 2, Bx.y + Bx.h / 2];
    const dx = bc[0] - ac[0], dy = bc[1] - ac[1];
    if (Math.abs(dx) > Math.abs(dy) * 0.8) {
      const s = Math.sign(dx);
      return { p1: [s > 0 ? A.x + A.w : A.x, ac[1]], p2: [s > 0 ? Bx.x : Bx.x + Bx.w, bc[1]], h: true, s };
    }
    const s = Math.sign(dy);
    return { p1: [ac[0], s > 0 ? A.y + A.h : A.y], p2: [bc[0], s > 0 ? Bx.y : Bx.y + Bx.h], h: false, s };
  }
  function wirePath(w) {
    const a = byId(w.from), b = byId(w.to); if (!a || !b) return null;
    let { p1, p2, h, s } = anchors(a, b);
    let k = Math.max(40, (h ? Math.abs(p2[0] - p1[0]) : Math.abs(p2[1] - p1[1])) * 0.45);
    let c1 = h ? [p1[0] + s * k, p1[1]] : [p1[0], p1[1] + s * k], c2 = h ? [p2[0] - s * k, p2[1]] : [p2[0], p2[1] - s * k];
    if (w.route === "top") { // arch over whatever sits between the two cards
      const A = box(a), Bb = box(b), top = Math.min(A.y, Bb.y) - 46;
      p1 = [A.x + A.w * 0.62, A.y]; p2 = [Bb.x + Bb.w * 0.38, Bb.y]; c1 = [p1[0] + 40, top - 20]; c2 = [p2[0] - 40, top - 20]; h = false;
    }
    // hand-drawn wobble for the student's own wires (one signature hand-made touch)
    const wob = w.by === "me" ? 6 : 0;
    const d = `M${p1[0]},${p1[1]} C${c1[0] + wob},${c1[1] - wob} ${c2[0] - wob},${c2[1] + wob} ${p2[0]},${p2[1]}`;
    const ang = Math.atan2(p2[1] - c2[1], p2[0] - c2[0]) * 180 / Math.PI;
    const mid = [(p1[0] + 3 * c1[0] + 3 * c2[0] + p2[0]) / 8, (p1[1] + 3 * c1[1] + 3 * c2[1] + p2[1]) / 8];
    return { d, p2, ang, mid, side: !h && w.route !== "top" };
  }
  function renderWires(animIds = []) {
    wires.innerHTML = `<defs></defs>`;
    $$(".wire-label", world).forEach((n) => n.remove());
    B.wires.forEach((w) => {
      const g = wirePath(w); if (!g) return;
      const cls = w.by === "agent" ? (w.pending ? "agent pending" : "agent ok") : "me";
      const p = svgEl("path", { d: g.d, class: "wire " + cls, "data-id": w.id }, wires);
      const head = svgEl("g", { transform: `translate(${g.p2[0]},${g.p2[1]}) rotate(${g.ang})`, class: "head " + cls }, wires);
      svgEl("path", { d: "M-9,-5 L0,0 L-9,5" }, head);
      if (w.label) {
        const lb = document.createElement("div"); lb.className = "wire-label" + (w.pending ? " pending" : ""); lb.dataset.id = w.id;
        lb.style.transform = g.side ? `translate(${g.mid[0] + 12}px, ${g.mid[1]}px) translate(0, -50%)` : `translate(${g.mid[0]}px, ${g.mid[1]}px) translate(-50%, -50%)`;
        lb.innerHTML = `${ICON("agent")}<span>${w.label}</span>${w.pending ? "" : `<b class="okc">${ICON("check")}확정</b>`}${w.pending && pending && pending.oneByOne ? `<span class="one"><button data-keep="${w.id}">유지</button><button data-drop="${w.id}">되돌리기</button></span>` : ""}`;
        world.append(lb);
      }
      if (animIds.includes(w.id)) animateWire(p, head, $(`.wire-label[data-id="${w.id}"]`, world), w);
    });
  }
  function animateWire(p, head, label, w) {
    if (reduced()) return;
    if (w.pending) { // dashed: reveal through a mask that draws
      const id = "mk-" + w.id, defs = $("defs", wires);
      const m = svgEl("mask", { id, maskUnits: "userSpaceOnUse", x: -5000, y: -5000, width: 10000, height: 10000 }, defs);
      const mp = svgEl("path", { d: p.getAttribute("d"), stroke: "#fff", "stroke-width": 8, fill: "none" }, m);
      p.setAttribute("mask", `url(#${id})`);
      draw(mp, { dur: 420 }).finished.then(() => p.removeAttribute("mask"));
    } else draw(p, { dur: 420 });
    anim(head, [{ opacity: 0 }, { opacity: 1 }], { dur: 160, delay: 336 });
    label && anim(label, [{ opacity: 0, scale: ".6" }, { opacity: 1, scale: "1" }], { dur: 490, ease: E.snap, delay: 300 });
  }

  // ---------- camera ----------
  function applyCam() {
    world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.z})`;
    world.style.setProperty("--inv", 1 / cam.z);
    vp.style.backgroundSize = `${20 * cam.z}px ${20 * cam.z}px`;
    vp.style.backgroundPosition = `${cam.x}px ${cam.y}px`;
    world.classList.toggle("far", cam.z < 0.5);
    $("#zoomV").textContent = Math.round(cam.z * 100) + "%";
    updateSelBar();
  }
  function fit(animate) {
    const pts = [...B.frames.map((f) => [f.x, f.y, f.x + f.w, f.y + f.h]), ...B.items.map((i) => [i.x, i.y, i.x + i.w, i.y + (i.type === 'sticky' ? 100 : 150)])];
    if (!pts.length) { cam = { x: 60, y: 60, z: 1 }; applyCam(); return; }
    const x0 = Math.min(...pts.map((p) => p[0])), y0 = Math.min(...pts.map((p) => p[1])), x1 = Math.max(...pts.map((p) => p[2])), y1 = Math.max(...pts.map((p) => p[3]));
    const W = vp.clientWidth, H = vp.clientHeight, pad = 40;
    const z = clamp(Math.min((W - pad * 2) / (x1 - x0), (H - pad * 2 - 70) / (y1 - y0)), 0.35, 1);
    let to = { x: (W - (x1 - x0) * z) / 2 - x0 * z, y: Math.max(pad + 30, (H - 70 - (y1 - y0) * z) / 2 + 20) - y0 * z, z };
    if (W < 600) to = { z: 0.62, x: 12 - x0 * 0.62, y: 70 - y0 * 0.62 }; // phone: start on the first frame, pan for the rest
    if (!animate || reduced()) { cam = to; applyCam(); return; }
    const from = { ...cam }, t0 = performance.now();
    const step = (t) => { const k = Math.min(1, (t - t0) / 420), e = 1 - Math.pow(1 - k, 3); cam = { x: lerp(from.x, to.x, e), y: lerp(from.y, to.y, e), z: lerp(from.z, to.z, e) }; applyCam(); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  function zoomAt(f, sx, sy) {
    const nz = clamp(cam.z * f, 0.3, 2.2), wx = (sx - cam.x) / cam.z, wy = (sy - cam.y) / cam.z;
    cam = { x: sx - wx * nz, y: sy - wy * nz, z: nz }; applyCam(); saveCam();
  }
  const saveCam = () => { B.cam = cam; save(); };
  const toWorld = (cx, cy) => { const r = vp.getBoundingClientRect(); return [(cx - r.left - cam.x) / cam.z, (cy - r.top - cam.y) / cam.z]; };
  const toScreen = (wx, wy) => { const r = vp.getBoundingClientRect(); return [r.left + cam.x + wx * cam.z, r.top + cam.y + wy * cam.z]; };
  vp.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = vp.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.0022), e.clientX - r.left, e.clientY - r.top);
    else { cam.x -= e.deltaX; cam.y -= e.deltaY; applyCam(); saveCam(); }
  }, { passive: false });
  $$("[data-z]").forEach((b) => b.addEventListener("click", () => {
    const z = b.dataset.z; if (z === "fit") return fit(true);
    zoomAt(z === "+" ? 1.2 : 1 / 1.2, vp.clientWidth / 2, vp.clientHeight / 2);
  }));

  // ---------- pointer: drag items, pan, marquee, tools ----------
  let spaceDown = false;
  addEventListener("keydown", (e) => { if (e.code === "Space" && document.documentElement.dataset.view === "board" && !e.target.closest("[contenteditable='true'], input, textarea")) { spaceDown = true; vp.classList.add("panning"); e.preventDefault(); } });
  addEventListener("keyup", (e) => { if (e.code === "Space") { spaceDown = false; vp.classList.remove("panning"); } });

  vp.addEventListener("pointerdown", (e) => {
    if (running) { running.yield(); }
    if (e.button === 1 || tool === "hand" || spaceDown || (e.pointerType === "touch" && !e.target.closest(".wb-item"))) return pan(e);
    const itemEl = e.target.closest(".wb-item");
    if (e.target.closest("[contenteditable='true']") && itemEl && itemEl.classList.contains("selected") && e.detail >= 1 && e.target === document.activeElement) return;
    if (e.target.closest(".fr-title") || e.target.closest(".wire-label button") || e.target.closest(".ci-open")) return;
    if (tool === "sticky" || tool === "text") { e.preventDefault(); const [wx, wy] = toWorld(e.clientX, e.clientY); addSticky(wx, wy, tool === "text"); setTool("select"); return; }
    if (tool === "wire" && itemEl) return wireDrag(e, itemEl);
    if (tool === "frame" && !itemEl) return frameDrag(e);
    if (itemEl) return itemDrag(e, itemEl);
    marquee(e);
  });
  function pan(e) {
    const x0 = e.clientX, y0 = e.clientY, c0 = { ...cam };
    vp.setPointerCapture(e.pointerId); vp.classList.add("panning");
    const mv = (ev) => { cam.x = c0.x + ev.clientX - x0; cam.y = c0.y + ev.clientY - y0; applyCam(); };
    const up = () => { vp.removeEventListener("pointermove", mv); vp.removeEventListener("pointerup", up); if (!spaceDown) vp.classList.remove("panning"); saveCam(); };
    vp.addEventListener("pointermove", mv); vp.addEventListener("pointerup", up);
  }
  function itemDrag(e, node) {
    const id = node.dataset.id, it = byId(id); if (!it) return;
    if (e.shiftKey) { sel.has(id) ? sel.delete(id) : sel.add(id); markSel(); return; }
    if (!sel.has(id)) { sel = new Set([id]); markSel(); }
    const group = [...sel].map(byId).filter(Boolean);
    const start = group.map((g) => ({ g, x: g.x, y: g.y, n: el(g) }));
    const x0 = e.clientX, y0 = e.clientY; let moved = false, vx = 0, lastX = e.clientX, tilt = 0, lift = 1, raf = 0;
    node.setPointerCapture(e.pointerId);
    // pickup in the same frame (timing-easing-tables.md:39 "Drag start | <50ms")
    start.forEach((s) => s.n.classList.add("lifted"));
    const frame = () => {
      tilt = lerp(tilt, clamp(vx * 0.05, -6, 6), 0.2); lift = lerp(lift, 1.04, 0.35); vx *= 0.85;
      start.forEach((s) => { const extraRot = s.g.type === "sticky" ? 2 : 0; s.n.style.transform = `translate(${s.g.x}px, ${s.g.y}px) rotate(${(s.g.rot || 0) + tilt + extraRot}deg) scale(${lift})`; });
      renderWiresLive(); raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const mv = (ev) => {
      const dx = (ev.clientX - x0) / cam.z, dy = (ev.clientY - y0) / cam.z;
      if (!moved && Math.hypot(dx, dy) > 2) moved = true;
      vx = ev.clientX - lastX; lastX = ev.clientX;
      start.forEach((s) => { s.g.x = s.x + dx; s.g.y = s.y + dy; });
    };
    const up = () => {
      cancelAnimationFrame(raf);
      node.removeEventListener("pointermove", mv); node.removeEventListener("pointerup", up); node.removeEventListener("pointercancel", up);
      start.forEach((s) => {
        s.n.classList.remove("lifted");
        const from = s.n.style.transform;
        if (moved) { s.g.x = Math.round(s.g.x / 8) * 8; s.g.y = Math.round(s.g.y / 8) * 8; } // library demo.js:118 8px snap
        s.n.style.transform = tf(s.g);
        if (!reduced()) s.n.animate([{ transform: from }, { transform: tf(s.g) }], { duration: 530, easing: E.settle });
      });
      if (moved) { renderWires(); updateFrameCounts(); save(); }
      else if (e.detail >= 2 || node.classList.contains("sticky")) { const ed = node.querySelector("[contenteditable='true']"); if (ed && e.detail >= 2) { ed.focus(); placeCaretEnd(ed); } }
      updateSelBar();
    };
    node.addEventListener("pointermove", mv); node.addEventListener("pointerup", up); node.addEventListener("pointercancel", up);
  }
  function placeCaretEnd(ed) { const r = document.createRange(); r.selectNodeContents(ed); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
  let liveT = 0;
  function renderWiresLive() { const now = performance.now(); if (now - liveT < 16) return; liveT = now; B.wires.forEach((w) => { const g = wirePath(w); if (!g) return; const p = $(`path.wire[data-id="${w.id}"]`, wires); if (p) { p.setAttribute("d", g.d); const h = p.nextElementSibling; h && h.setAttribute("transform", `translate(${g.p2[0]},${g.p2[1]}) rotate(${g.ang})`); } const lb = $(`.wire-label[data-id="${w.id}"]`, world); if (lb) lb.style.transform = g.side ? `translate(${g.mid[0] + 12}px, ${g.mid[1]}px) translate(0, -50%)` : `translate(${g.mid[0]}px, ${g.mid[1]}px) translate(-50%, -50%)`; }); }
  function updateFrameCounts() { B.frames.forEach((f) => { const n = $(`.wb-frame[data-id="${f.id}"] .fr-n`, world); if (n) n.textContent = countIn(f); }); }
  function marquee(e) {
    const r = vp.getBoundingClientRect(), x0 = e.clientX - r.left, y0 = e.clientY - r.top;
    const m = document.createElement("div"); m.className = "marquee"; vp.append(m);
    if (!e.shiftKey) { sel.clear(); markSel(); }
    document.activeElement && document.activeElement.blur && document.activeElement.closest && document.activeElement.closest("#wb") && document.activeElement.blur();
    vp.setPointerCapture(e.pointerId);
    const mv = (ev) => {
      const x1 = ev.clientX - r.left, y1 = ev.clientY - r.top, L_ = Math.min(x0, x1), T = Math.min(y0, y1), W = Math.abs(x1 - x0), H = Math.abs(y1 - y0);
      Object.assign(m.style, { left: L_ + "px", top: T + "px", width: W + "px", height: H + "px" });
      const wx0 = (L_ - cam.x) / cam.z, wy0 = (T - cam.y) / cam.z, wx1 = wx0 + W / cam.z, wy1 = wy0 + H / cam.z;
      sel = new Set(B.items.filter((i) => { const b = box(i); return b.x < wx1 && b.x + b.w > wx0 && b.y < wy1 && b.y + b.h > wy0; }).map((i) => i.id));
      markSel();
    };
    const up = () => { vp.removeEventListener("pointermove", mv); vp.removeEventListener("pointerup", up); m.remove(); updateSelBar(); };
    vp.addEventListener("pointermove", mv); vp.addEventListener("pointerup", up);
  }
  function markSel() { $$(".wb-item", world).forEach((n) => n.classList.toggle("selected", sel.has(n.dataset.id))); updateSelBar(); }
  function updateSelBar() {
    const bar = $("#selBar"); if (!bar) return;
    if (!sel.size || running) { bar.hidden = true; return; }
    const its = [...sel].map(byId).filter(Boolean); if (!its.length) { bar.hidden = true; return; }
    const bs = its.map(box), x0 = Math.min(...bs.map((b) => b.x)), x1 = Math.max(...bs.map((b) => b.x + b.w)), y0 = Math.min(...bs.map((b) => b.y));
    const wr = wb.getBoundingClientRect(), [sx, sy] = toScreen((x0 + x1) / 2, y0);
    const wasHidden = bar.hidden; bar.hidden = false;
    bar.style.left = clamp(sx - wr.left, bar.offsetWidth / 2 + 8, wr.width - bar.offsetWidth / 2 - 8) + "px"; bar.style.top = Math.max(56, sy - wr.top - 52) + "px";
    $('[data-sel="link"]', bar).disabled = its.length < 2;
    if (wasHidden) enter(bar, { y: 6, dur: 180 });
  }
  function wireDrag(e, fromNode) {
    const from = byId(fromNode.dataset.id); vp.setPointerCapture(e.pointerId);
    const tmp = svgEl("path", { class: "wire me drafting" }, wires);
    const mv = (ev) => { const b = box(from), [wx, wy] = toWorld(ev.clientX, ev.clientY); tmp.setAttribute("d", `M${b.x + b.w / 2},${b.y + b.h / 2} L${wx},${wy}`); };
    const up = (ev) => {
      vp.removeEventListener("pointermove", mv); vp.removeEventListener("pointerup", up); tmp.remove();
      const target = document.elementsFromPoint(ev.clientX, ev.clientY).map((n) => n.closest && n.closest(".wb-item")).find((n) => n && n.dataset.id !== from.id);
      if (target) { const w = { id: "w" + Date.now(), from: from.id, to: target.dataset.id, by: "me" }; B.wires.push(w); renderWires([w.id]); save(); }
      setTool("select");
    };
    vp.addEventListener("pointermove", mv); vp.addEventListener("pointerup", up);
  }
  function frameDrag(e) {
    const [x0, y0] = toWorld(e.clientX, e.clientY); const f = { id: "f" + Date.now(), x: x0, y: y0, w: 10, h: 10, title: "새 프레임" };
    B.frames.push(f); render(); const n = $(`.wb-frame[data-id="${f.id}"]`, world); vp.setPointerCapture(e.pointerId);
    const mv = (ev) => { const [x1, y1] = toWorld(ev.clientX, ev.clientY); f.w = Math.max(120, x1 - x0); f.h = Math.max(80, y1 - y0); n.style.width = f.w + "px"; n.style.height = f.h + "px"; };
    const up = () => { vp.removeEventListener("pointermove", mv); vp.removeEventListener("pointerup", up); save(); setTool("select"); };
    vp.addEventListener("pointermove", mv); vp.addEventListener("pointerup", up);
  }
  const COLORS = ["mint", "peach", "lilac", "sky", "lemon", "rose"];
  function addSticky(wx, wy, isText) {
    const it = isText ? { id: "t" + Date.now(), type: "text", x: Math.round(wx / 8) * 8, y: Math.round(wy / 8) * 8, w: 220, text: "텍스트" }
      : { id: "s" + Date.now(), type: "sticky", color: COLORS[B.items.filter((i) => i.type === "sticky").length % 6], x: Math.round((wx - 85) / 8) * 8, y: Math.round((wy - 40) / 8) * 8, w: 172, text: "", rot: (Math.random() - .5) * 3 };
    B.items.push(it); render(); save();
    const n = el(it); if (!reduced()) n.animate([{ transform: tf(it, " scale(.86)"), opacity: 0 }, { transform: tf(it), opacity: 1 }], { duration: 490, easing: E.snap });
    const ed = n.querySelector("[contenteditable]"); ed.focus(); if (isText) placeCaretEnd(ed);
  }
  world.addEventListener("input", (e) => {
    const n = e.target.closest(".wb-item"), f = e.target.closest(".wb-frame");
    if (n) { const it = byId(n.dataset.id); if (it) it.text = e.target.innerText; renderWiresLive(); }
    if (f) { const fr = B.frames.find((x) => x.id === f.dataset.id); if (fr) fr.title = e.target.innerText; }
    save();
  });
  world.addEventListener("focusout", (e) => { const n = e.target.closest(".sticky"); if (n) { const it = byId(n.dataset.id); if (it && !it.text.trim() && !it.ghost) { B.items = B.items.filter((x) => x !== it); B.wires = B.wires.filter((w) => w.from !== it.id && w.to !== it.id); render(); save(); } } });

  // tools
  function setTool(t) { tool = t; $$("#toolbar [data-tool]").forEach((b) => b.classList.toggle("on", b.dataset.tool === t)); vp.dataset.tool = t; }
  $$("#toolbar [data-tool]").forEach((b) => b.addEventListener("click", () => setTool(b.dataset.tool)));
  addEventListener("keydown", (e) => {
    if (document.documentElement.dataset.view !== "board" || e.target.closest("input, textarea, [contenteditable='true']") || !$("#cmdk").hidden) return;
    const k = e.key.toLowerCase(), mod = e.metaKey || e.ctrlKey;
    if (mod && e.key === "Enter") { e.preventDefault(); tidy(); return; }
    if (mod && k === "z") { e.preventDefault(); undo(); return; }
    if (pending && e.key === "Enter") { e.preventDefault(); acceptAll(); return; }
    if (pending && e.key === "Escape") { e.preventDefault(); rejectAll(); return; }
    if (mod && (k === "=" || k === "+")) { e.preventDefault(); zoomAt(1.2, vp.clientWidth / 2, vp.clientHeight / 2); return; }
    if (mod && k === "-") { e.preventDefault(); zoomAt(1 / 1.2, vp.clientWidth / 2, vp.clientHeight / 2); return; }
    if (mod) return;
    const t = { v: "select", h: "hand", s: "sticky", t: "text", a: "wire", f: "frame" }[k]; if (t) { setTool(t); return; }
    if (k === "1") fit(true);
    if (k === "2" && sel.size) { const bs = [...sel].map(byId).map(box); const x0 = Math.min(...bs.map((b) => b.x)), y0 = Math.min(...bs.map((b) => b.y)), x1 = Math.max(...bs.map((b) => b.x + b.w)), y1 = Math.max(...bs.map((b) => b.y + b.h)); const z = clamp(Math.min(vp.clientWidth / (x1 - x0 + 160), vp.clientHeight / (y1 - y0 + 160)), .4, 1.8); cam = { z, x: vp.clientWidth / 2 - (x0 + x1) / 2 * z, y: vp.clientHeight / 2 - (y0 + y1) / 2 * z }; applyCam(); }
    if ((k === "backspace" || k === "delete") && sel.size) { const ids = [...sel]; B.items = B.items.filter((i) => !ids.includes(i.id)); B.wires = B.wires.filter((w) => !ids.includes(w.from) && !ids.includes(w.to)); sel.clear(); render(); save(); toast("지웠어요 · 학생이 지운 것이에요 (에이전트는 묻지 않고 지우지 않아요)"); }
    if (k === "escape") { sel.clear(); markSel(); }
  });

  // ---------- 수집함 tray + M2 magnetic drag ----------
  function renderTray() {
    const items = (B.tray || []).map((id) => [...D.inbox, ...D.resumed].find((x) => x.id === id)).filter(Boolean);
    $("#trayList").innerHTML = items.map((it) => `<div class="tray-item" data-tid="${it.id}" tabindex="0">
      <div class="ti-h"><span class="kind ${it.kind === "휴강" ? "off" : it.kind === "영상에서만" ? "video" : ""}">${it.kind === "영상에서만" ? ICON("play") : ""}${it.kind}</span><span class="ci-course"><i class="sw" style="--c:${cvar(it.course)}"></i>${COURSE[it.course].name}</span></div>
      <b>${it.title}</b><span class="src"><span>${it.src}</span></span></div>`).join("") || `<p class="tray-empty">다 올렸어요. 새로 온 건 내일 07:30에 와요.</p>`;
    $("#v-board .wb-tray .mono").textContent = `오늘 ${items.length}`;
  }
  function slotsFor() {
    const out = [];
    B.frames.forEach((f) => {
      const cols = Math.max(1, Math.floor((f.w - 16) / 236));
      for (let r = 0; r < 3; r++) for (let c = 0; c < cols; c++) {
        const s = { x: f.x + 32 + c * 236, y: f.y + 56 + r * 150, w: 220, h: 118, f };
        const busy = B.items.some((i) => { const b = box(i); return b.x < s.x + s.w && b.x + b.w > s.x && b.y < s.y + s.h && b.y + b.h > s.y; });
        if (!busy && s.y + s.h < f.y + f.h) out.push(s);
      }
    });
    return out;
  }
  $("#trayList").addEventListener("pointerdown", (e) => {
    const ti = e.target.closest(".tray-item"); if (!ti || e.button !== 0) return;
    e.preventDefault();
    const data = [...D.inbox, ...D.resumed].find((x) => x.id === ti.dataset.tid);
    const r0 = ti.getBoundingClientRect(), ox = e.clientX - r0.left, oy = e.clientY - r0.top;
    const ghost = ti.cloneNode(true); ghost.classList.add("tray-ghost"); ghost.style.cssText = `left:0;top:0;width:${r0.width}px;transform:translate(${r0.left}px,${r0.top}px)`; document.body.append(ghost);
    // tray gap closes with FLIP (MOTION M2)
    const sibs = $$(".tray-item", $("#trayList")).filter((n) => n !== ti);
    const firsts = sibs.map((n) => n.getBoundingClientRect().top);
    ti.style.display = "none";
    sibs.forEach((n, i) => { const d = firsts[i] - n.getBoundingClientRect().top; if (d && !reduced()) n.animate([{ transform: `translateY(${d}px)` }, { transform: "none" }], { duration: 280, easing: E.io }); });
    const slots = slotsFor(); const slotEls = slots.map((s) => { const n = document.createElement("div"); n.className = "slot"; n.style.cssText = `transform:translate(${s.x}px,${s.y}px);width:${s.w}px;height:${s.h}px`; world.append(n); return n; });
    if (!reduced()) slotEls.forEach((n, i) => anim(n, [{ opacity: 0 }, { opacity: 1 }], { dur: 180, delay: i * 15 }));
    let px = e.clientX, py = e.clientY, vx = 0, tilt = 0, lift = 1, raf = 0, hot = null, gx = r0.left, gy = r0.top;
    const frame = () => {
      tilt = lerp(tilt, clamp(vx * 0.05, -6, 6), 0.2); lift = lerp(lift, 1.04, 0.35); vx *= 0.85;
      let tx = px - ox, ty = py - oy;
      // magnet: within 72px of a free slot → pulled by (1 − d/72)² · 0.85
      hot = null; let best = 72;
      slots.forEach((s, i) => { const [sx, sy] = toScreen(s.x, s.y); const d = Math.hypot(tx - sx, ty - sy); if (d < best) { best = d; hot = i; } });
      slotEls.forEach((n, i) => n.classList.toggle("hot", i === hot));
      if (hot !== null) { const [sx, sy] = toScreen(slots[hot].x, slots[hot].y); const k = Math.pow(1 - best / 72, 2) * 0.85; tx = lerp(tx, sx, k); ty = lerp(ty, sy, k); }
      gx = tx; gy = ty;
      ghost.style.transform = `translate(${tx}px, ${ty}px) rotate(${tilt}deg) scale(${lift})`;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const mv = (ev) => { vx = ev.clientX - px; px = ev.clientX; py = ev.clientY; };
    const up = async (ev) => {
      removeEventListener("pointermove", mv); removeEventListener("pointerup", up); cancelAnimationFrame(raf);
      const vr = vp.getBoundingClientRect(), overBoard = ev.clientX > vr.left && ev.clientX < vr.right && ev.clientY > vr.top && ev.clientY < vr.bottom && !ev.target.closest(".wb-tray");
      if (!overBoard) { // FLIP home
        ti.style.display = ""; const r = ti.getBoundingClientRect();
        await anim(ghost, [{ transform: ghost.style.transform }, { transform: `translate(${r.left}px, ${r.top}px)` }], { dur: 280, ease: E.io }).finished;
        ghost.remove(); slotEls.forEach((n) => n.remove()); return;
      }
      let wx, wy, inSlot = hot !== null;
      if (inSlot) { wx = slots[hot].x; wy = slots[hot].y; }
      else { [wx, wy] = toWorld(gx, gy); wx = Math.round(wx / 8) * 8; wy = Math.round(wy / 8) * 8; }
      const it = cardFromInbox(data, wx, wy);
      B.items.push(it); B.tray = B.tray.filter((x) => x !== data.id);
      const [sx, sy] = toScreen(wx, wy);
      await anim(ghost, [{ transform: ghost.style.transform }, { transform: `translate(${sx}px, ${sy}px) scale(${cam.z * 232 / r0.width})` }], { dur: inSlot ? 490 : 530, ease: inSlot ? E.snap : E.settle }).finished;
      ghost.remove(); slotEls.forEach((n) => n.remove());
      render(); save();
      if (inSlot && !reduced()) { const fl = $(`.wb-frame[data-id="${slots[hot].f.id}"] .fr-title`, world); fl && anim(fl, [{ transform: "scale(1)" }, { transform: "scale(1.08)" }, { transform: "scale(1)" }], { dur: 360, ease: E.io }); }
      toast(`<span>'${data.title}' — 원문 줄과 함께 올렸어요</span>`);
    };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  });
  function cardFromInbox(data, x, y) {
    return { id: "b-" + data.id + "-" + Date.now().toString(36), type: "card", kind: data.kind, course: data.course, x, y, w: 232, title: data.title, body: data.sum.split(".")[0] + ".", src: data.src, tc: data.video ? "22:10" : null };
  }
  $("[data-act='tray']").addEventListener("click", () => { wb.classList.toggle("tray-closed"); setTimeout(() => { applyCam(); }, 300); });

  // ---------- M3 · agent tidy: cursor arranges, draws, adds a sticky → ONE ghost batch ----------
  const PLAN = [
    { id: "c4", to: [320, 96] },
    { id: "c5", to: [320, 280] },
    { id: "c3", to: [880, 96] },
  ];
  async function tidy() {
    if (running || pending) { pending && flashReview(); return; }
    if (!B.items.length) return arrangeFromTray();
    const plan = PLAN.filter((p) => byId(p.id) && Math.hypot(byId(p.id).x - p.to[0], byId(p.id).y - p.to[1]) > 20);
    sel.clear(); markSel();
    const before = snapshot();
    const tp = thinkPill($("#wbThink"), "보드 읽는 중"); L.setAgent(true, "보드 정리 중");
    const cur = worldCursor();
    const [vx0, vy0] = [(vp.clientWidth - cam.x) / cam.z + 20, (-cam.y) / cam.z + 40];
    cur.x = vx0; cur.y = vy0; cur.place(); cur.show();
    let yielded = false;
    running = { yield() { if (yielded) return; yielded = true; cur.hurry(); tp.set("양보할게요 · 마저 놓는 중"); } };
    $("#selBar").hidden = true;
    await sleep(reduced() ? 0 : 360);
    tp.set(plan.length ? `묶는 중 · ${plan.length}개 옮길게요` : "연결 찾는 중");
    for (const p of plan) {
      const it = byId(p.id), n = el(it), b = box(it);
      const gx = b.w - 18, gy = 22; // grab point on the card's right edge
      await cur.moveTo(it.x + gx, it.y + gy, null, 0.8);
      cur.click(); await sleep(yielded ? 20 : 90);
      n.classList.add("lifted", "agent-carry");
      it.agent = true; it.pending = true; it.from = it.from || [it.x, it.y];
      await cur.moveTo(p.to[0] + gx, p.to[1] + gy, { el: n, ox: -gx, oy: -gy, r0: it.rot || 0, r1: it.rot || 0 });
      it.x = p.to[0]; it.y = p.to[1];
      n.classList.remove("lifted", "agent-carry");
      if (!reduced()) n.animate([{ transform: tf(it, " scale(1.03)") }, { transform: tf(it) }], { duration: 530, easing: E.settle });
      n.style.transform = tf(it); n.classList.add("pending");
      if (!n.querySelector(".ai-tag")) n.insertAdjacentHTML("beforeend", `<span class="ai-tag">${ICON("agent")}AI가 배치함</span>`);
      renderWiresLive(); updateFrameCounts();
      await sleep(yielded ? 10 : 90);
    }
    tp.set("연결 긋는 중");
    const newW = [
      { id: "aw1", from: "c2", to: "c1", by: "agent", pending: true, route: "top", label: "강의 ▶31:05 ‘기말 계산 문제’ ↔ 공지 ‘퀴즈 3 범위 8주차’" },
      { id: "aw2", from: "c5", to: "c4", by: "agent", pending: true, label: "공식 출처 · 교재 p.142" },
    ].filter((w) => byId(w.from) && byId(w.to) && !B.wires.some((x) => x.id === w.id));
    for (const w of newW) {
      const a = box(byId(w.from));
      await cur.moveTo(a.x + a.w - 8, a.y + a.h / 2, null, 0.8);
      B.wires.push(w); renderWires([w.id]);
      const g = wirePath(w); await cur.moveTo(g.p2[0], g.p2[1], null, 0.9);
      await sleep(yielded ? 10 : 90);
    }
    tp.set("스티키 남기는 중");
    const gs = { id: "g1", type: "sticky", color: "lemon", x: 880, y: 284, w: 200, text: "확인 질문: 가격탄력성이 1.2면 탄력적일까, 비탄력적일까?", rot: -1, ghost: true, agent: true, pending: true };
    if (!byId("g1")) {
      await cur.moveTo(gs.x + 40, gs.y + 30, null, 0.9);
      B.items.push(gs); render();
      const n = el(gs); if (!reduced()) anim(n, [{ clipPath: "inset(0 100% 100% 0 round 4px)" }, { clipPath: "inset(-20px -20px -20px -20px round 4px)" }], { dur: 420, ease: E.out, fill: "none" });
      $$(".wb-item.pending").forEach((x) => x.classList.add("pending"));
    }
    await cur.hide();
    tp.done(`정리 완료 · ${plan.length}개 이동, 화살표 ${newW.length}, 스티키 1`);
    L.setAgent(false);
    running = null;
    pending = { before, oneByOne: false, ids: [...plan.map((p) => p.id), "g1"], wires: newW.map((w) => w.id) };
    showReview(`카드 ${plan.length}개 이동 · 연결 ${newW.length}개 · 스티키 1개 제안`);
    setTimeout(() => { if (!pending) $("#wbThink").innerHTML = ""; }, 2600);
  }
  // the cursor lives in world coordinates (so it can carry cards) but keeps its screen size via --inv
  function worldCursor() {
    const cur = new AgentCursor(world); cur.el.classList.add("in-world");
    const inner = document.createElement("div"); inner.className = "ac-inner"; inner.append(...cur.el.childNodes); cur.el.append(inner);
    return cur;
  }
  function snapshot() { return JSON.parse(JSON.stringify({ items: B.items, wires: B.wires })); }
  function showReview(text) {
    const bar = $("#reviewBar"); $("#reviewText").textContent = text; bar.hidden = false;
    if (!reduced()) anim(bar, [{ opacity: 0, transform: "translate(-50%, 12px)" }, { opacity: 1, transform: "translate(-50%, 0)" }], { dur: 350, ease: E.sheet });
  }
  function hideReview() { const bar = $("#reviewBar"); anim(bar, [{ opacity: 1 }, { opacity: 0, transform: "translate(-50%, 8px)" }], { dur: 200, ease: E.in }).finished.then(() => (bar.hidden = true)); }
  function flashReview() { anim($("#reviewBar"), [{ transform: "translate(-50%,0) scale(1)" }, { transform: "translate(-50%,0) scale(1.03)" }, { transform: "translate(-50%,0) scale(1)" }], { dur: 280, ease: E.io }); }
  function acceptAll() {
    if (!pending) return;
    const prev = pending; undoStack.push(prev.before); pending = null;
    B.items.forEach((i) => { if (i.pending) { i.pending = false; if (i.ghost) { i.ghost = false; i.derivedOk = true; } } });
    B.wires.forEach((w) => { if (w.pending) w.pending = false; });
    render(); save(); hideReview(); $("#wbThink").innerHTML = "";
    if (!reduced()) $$(".wire.agent.ok", wires).forEach((p) => anim(p, [{ opacity: .4 }, { opacity: 1 }], { dur: 280 }));
    const t = toast(`<span>제안을 수락했어요 · 한 번에 되돌릴 수 있어요</span><button class="btn quiet sm">되돌리기 <kbd>⌘Z</kbd></button>`, { agent: true });
    t && $("button", t).addEventListener("click", () => { undo(); t._kill(); });
  }
  function rejectAll() {
    if (!pending) return;
    const before = pending.before; pending = null;
    restore(before); hideReview(); $("#wbThink").innerHTML = "";
    toast("제안을 거절했어요 · 보드는 그대로예요");
  }
  function restore(snap) {
    const firsts = new Map(B.items.map((i) => [i.id, { x: i.x, y: i.y }]));
    B.items = snap.items; B.wires = snap.wires; render(); save();
    if (reduced()) return;
    B.items.forEach((i) => { const f = firsts.get(i.id); if (!f || (f.x === i.x && f.y === i.y)) return; const n = el(i); n.animate([{ transform: `translate(${f.x}px, ${f.y}px) rotate(${i.rot || 0}deg)` }, { transform: tf(i) }], { duration: 530, easing: E.settle }); });
  }
  function undo() { if (pending) return rejectAll(); const s = undoStack.pop(); if (!s) return; restore(s); toast("에이전트 실행 한 번을 되돌렸어요"); }
  $("#reviewBar").addEventListener("click", (e) => {
    const b = e.target.closest("[data-rv]"); if (!b) return;
    if (b.dataset.rv === "accept") acceptAll();
    else if (b.dataset.rv === "reject") rejectAll();
    else { pending.oneByOne = true; renderWires(); $$(".wb-item.pending", world).forEach((n) => n.insertAdjacentHTML("beforeend", `<span class="one"><button data-keep="${n.dataset.id}">유지</button><button data-drop="${n.dataset.id}">되돌리기</button></span>`)); $("#reviewText").textContent = "하나씩: 각 제안에서 유지 / 되돌리기"; }
  });
  world.addEventListener("click", (e) => {
    const k = e.target.closest("[data-keep]"), d = e.target.closest("[data-drop]"); if (!k && !d || !pending) return;
    e.stopPropagation();
    const id = (k || d).dataset.keep || (k || d).dataset.drop;
    const it = byId(id), w = B.wires.find((x) => x.id === id);
    if (k) { if (it) { it.pending = false; if (it.ghost) it.ghost = false; } if (w) w.pending = false; }
    else {
      if (w) B.wires = B.wires.filter((x) => x !== w);
      if (it && it.type === "sticky" && it.agent) B.items = B.items.filter((x) => x !== it);
      else if (it && it.from) { it.x = it.from[0]; it.y = it.from[1]; it.pending = false; it.agent = false; }
    }
    const left = B.items.some((i) => i.pending) || B.wires.some((x) => x.pending);
    render(); save();
    if (left) { $$(".wb-item.pending", world).forEach((n) => n.insertAdjacentHTML("beforeend", `<span class="one"><button data-keep="${n.dataset.id}">유지</button><button data-drop="${n.dataset.id}">되돌리기</button></span>`)); }
    else { undoStack.push(pending.before); pending = null; hideReview(); $("#wbThink").innerHTML = ""; toast("하나씩 확인을 끝냈어요"); }
  });

  // agent suggestions from the selection bar
  $("#selBar").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-sel]"); if (!b || running) return;
    const ids = [...sel]; const its = ids.map(byId).filter(Boolean); if (!its.length) return;
    const mode = b.dataset.sel;
    if (mode === "note") { L.notes && L.notes.addFromBoard(its); toast(`<span>카드 ${its.length}개로 노트 블록을 만들었어요</span><a class="btn quiet sm" href="#notes/quiz">열기</a>`); return; }
    const before = snapshot();
    const label = { ask: "선택 읽는 중", sum: "요약하는 중", link: "연결 찾는 중", group: "주제 묶는 중", quiz: "문제 만드는 중" }[mode];
    const tp = thinkPill($("#wbThink"), label); L.setAgent(true, label);
    $("#selBar").hidden = true; running = { yield() {} };
    const cur = worldCursor();
    const bs = its.map(box), cx = Math.max(...bs.map((x) => x.x + x.w)), cy = Math.min(...bs.map((x) => x.y));
    cur.x = cx + 160; cur.y = cy - 80; cur.place(); cur.show();
    await sleep(500);
    const wNew = [];
    if (mode === "link" && its.length >= 2) {
      const w = { id: "aw" + Date.now(), from: its[0].id, to: its[1].id, by: "agent", pending: true, label: "같은 범위 · 8주차 탄력성 (근거: 공지 rev 2, ▶31:05)" };
      const a = box(its[0]); await cur.moveTo(a.x + a.w, a.y + a.h / 2, null, .8);
      B.wires.push(w); renderWires([w.id]); wNew.push(w.id);
      const g = wirePath(w); await cur.moveTo(g.p2[0], g.p2[1]);
    } else {
      const text = { ask: "이 카드들은 모두 퀴즈 3(12/4 18:00) 범위예요.", sum: `요약: ${its.map((i) => i.title || i.text).join(" · ").slice(0, 60)}…`, group: "주제: 계산 문제 대비 — 공식, 예제, 마감", quiz: "Q. 가격이 10% 오를 때 수요량이 15% 줄면 탄력성은?", link: "연결하려면 카드 두 개를 골라 주세요" }[mode];
      const gs = { id: "g" + Date.now(), type: "sticky", color: "lemon", x: cx + 32, y: cy, w: 196, text, rot: 1, ghost: true, agent: true, pending: true };
      await cur.moveTo(gs.x + 40, gs.y + 30, null, .9);
      B.items.push(gs); render();
      if (!reduced()) anim(el(gs), [{ clipPath: "inset(0 100% 100% 0 round 4px)" }, { clipPath: "inset(-20px -20px -20px -20px round 4px)" }], { dur: 420, fill: "none" });
    }
    await cur.hide(); tp.done("제안 1개"); L.setAgent(false); running = null;
    pending = { before, oneByOne: false };
    showReview(mode === "link" ? "연결 1개 제안" : "스티키 1개 제안");
  });

  // M7 result: three agent-tagged practice cards drop onto the board
  async function dropQuizCards(q) {
    const before = snapshot();
    const base = [{ x: 672, y: 520 }, { x: 912, y: 520 }, { x: 1152, y: 520 }];
    const qs = [["연습 1", "가격 10%↑, 수요량 15%↓ → 탄력성은?"], ["연습 2", "중점 공식으로: P 4→6, Q 120→80"], ["연습 3", "탄력성 1.2는 탄력적? 근거 한 줄"]];
    const add = base.map((p, i) => ({ id: "q" + i + Date.now().toString(36), type: "card", kind: "연습문제", course: "econ", x: p.x, y: p.y, w: 220, title: qs[i][0], body: qs[i][1], src: "파생 · 근거: 공지 rev 2, ▶31:05", agent: true, pending: true }));
    B.items.push(...add); render();
    if (!reduced()) add.forEach((it, i) => { const n = el(it); n.animate([{ transform: tf(it, " translateY(-30px) rotate(2deg)"), opacity: 0 }, { transform: tf(it), opacity: 1 }], { duration: 530, easing: E.settle, delay: i * 60, fill: "backwards" }); });
    const z0 = cam.z; if (z0 > 0.8) fit(true);
    pending = { before }; showReview(`연습문제 카드 3장 제안${q ? ` · “${q.slice(0, 14)}”` : ""}`);
  }
  async function arrangeFromTray() {
    const before = snapshot();
    const tp = thinkPill($("#wbThink"), "배치 구상 중"); L.setAgent(true, "보드 배치 중");
    $("#wbEmpty").hidden = true;
    B.frames = [{ id: "f1", x: 40, y: 40, w: 560, h: 420, title: "이번 주 할 것", ghost: true }, { id: "f2", x: 640, y: 40, w: 560, h: 420, title: "시험·퀴즈", ghost: true }];
    const its = (B.tray || []).map((id) => [...D.inbox, ...D.resumed].find((x) => x.id === id)).filter(Boolean);
    const spots = [[72, 104], [332, 104], [72, 260], [672, 104], [932, 104]];
    B.items = its.map((d, i) => ({ ...cardFromInbox(d, spots[i][0], spots[i][1]), agent: true, pending: true }));
    render(); fit(false);
    if (!reduced()) B.items.forEach((it, i) => el(it).animate([{ transform: tf(it, " translateY(-24px)"), opacity: 0 }, { transform: tf(it), opacity: 1 }], { duration: 530, easing: E.settle, delay: 120 + i * 60, fill: "backwards" }));
    await sleep(900); tp.done(`카드 ${B.items.length}장 · 프레임 2 제안`); L.setAgent(false);
    pending = { before }; showReview(`카드 ${B.items.length}장 · 프레임 2개 제안`);
  }

  // inbox → board (one gesture from 오늘)
  function addFromInbox(it) {
    const loose = B.items.filter((i) => i.x >= 1220);
    const y = 80 + loose.length * 176;
    const card = { ...cardFromInbox(it, 1240, y), isNew: true };
    B.items.push(card); B.tray = (B.tray || []).filter((x) => x !== it.id); save();
    if (document.documentElement.dataset.view === "board") render();
  }

  // ---------- module API ----------
  let booted = false;
  function relayout() { if (document.documentElement.dataset.view === "board") { applyCam(); } }
  L.board = {
    enter() {
      if (!booted) {
        booted = true; render();
        if (B.cam) { cam = B.cam; applyCam(); } else requestAnimationFrame(() => fit(false));
        // the sidebar animates to its rail on 보드; refit until the student moves the camera
        new ResizeObserver(() => { if (!B.cam && vp.clientWidth > 0) fit(false); else applyCam(); }).observe(vp);
      }
      else render();
      requestAnimationFrame(() => { renderWires(); updateSelBar(); });
      setTimeout(() => { $$(".wb-item .new-tag", world).forEach((t) => { const n = t.closest(".wb-item"); const it = byId(n.dataset.id); if (it) delete it.isNew; if (!reduced()) anim(n, [{ boxShadow: "0 0 0 0 rgba(237,237,234,.5)" }, { boxShadow: "0 0 0 8px rgba(237,237,234,0)" }], { dur: 900, fill: "none" }); }); save(); }, 400);
    },
    addFromInbox, tidy, dropQuizCards, relayout, fit: () => fit(true),
    reset() { store.del(KEY); B = DEF(); undoStack = []; pending = null; $("#reviewBar").hidden = true; render(); fit(true); },
    state: () => B,
  };
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-act]"); if (!a) return;
    if (a.dataset.act === "agent-tidy") tidy();
    if (a.dataset.act === "board-reset") { L.board.reset(); toast("보드를 처음 상태로 되돌렸어요 (데모)"); }
  });
  addEventListener("resize", () => { if (document.documentElement.dataset.view === "board") applyCam(); }, { passive: true });
})();
