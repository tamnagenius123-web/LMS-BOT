/* core.js — shared motion + UI helpers. Motion helpers are adapted from v3/motion/demo.js
   (anim/flip/roundedPath/draw/ticker/thinkPill/AgentCursor) so every moment uses the same tokens. */
(() => {
  "use strict";
  const root = document.documentElement;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const tok = (n) => getComputedStyle(root).getPropertyValue(n).trim();
  const ms = (n) => parseFloat(tok(n)) || 0;
  const sleep = (t) => new Promise((r) => setTimeout(r, t));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const reduced = () => root.dataset.motion === "reduced" ||
    (root.dataset.motion !== "full" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const EASES = { reveal: "--ease-reveal", out: "--ease-out", in: "--ease-in", io: "--ease-io", sheet: "--ease-sheet", sine: "--ease-sine",
    settle: "--spring-settle", snap: "--spring-snap", success: "--spring-success" };
  const E = new Proxy({}, { get: (_, k) => tok(EASES[k]) || "ease" });
  const stagger = (i, step) => Math.min(i * step, ms("--stagger-cap") || 400);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const icon = (id, cls = "ico") => `<svg class="${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;

  // distance → duration multiplier (ui-library references/timing-easing-tables.md:25)
  const DS = [[0, 0.7], [50, 0.8], [100, 1], [200, 1.3], [300, 1.5], [400, 1.6], [900, 1.9]];
  function distanceScale(d) {
    for (let i = 1; i < DS.length; i++) if (d <= DS[i][0]) { const [d0, s0] = DS[i - 1], [d1, s1] = DS[i]; return lerp(s0, s1, (d - d0) / (d1 - d0)); }
    return DS[DS.length - 1][1];
  }
  function anim(el, kf, o = {}) {
    if (!el) return { finished: Promise.resolve(), cancel() {}, finish() {} };
    return el.animate(kf, { duration: o.dur ?? ms("--m-card"), easing: o.ease ?? E.out, delay: o.delay ?? 0, fill: o.fill ?? "both" });
  }
  const done = (a) => (a && a.finished ? a.finished.catch(() => {}) : Promise.resolve());
  function flip(els, mutate, o = {}) {
    const first = new Map(els.map((e) => [e, e.getBoundingClientRect()]));
    mutate();
    return Promise.all(els.filter((e) => e.isConnected).map((e, i) => {
      const f = first.get(e), l = e.getBoundingClientRect();
      const dx = f.left - l.left, dy = f.top - l.top, sx = o.scale ? f.width / (l.width || 1) : 1, sy = o.scale ? f.height / (l.height || 1) : 1;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01) return null;
      if (reduced()) return e.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 120 }).finished.catch(() => {});
      return e.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, transformOrigin: "0 0" }, { transform: "none", transformOrigin: "0 0" }],
        { duration: o.dur ?? ms("--m-card"), easing: o.ease ?? E.io, delay: stagger(i, o.stagger ?? 0) }).finished.catch(() => {});
    }));
  }
  function roundedPath(pts, r = 10) {
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
      const l1 = Math.hypot(x1 - x0, y1 - y0), l2 = Math.hypot(x2 - x1, y2 - y1);
      if (!l1 || !l2) continue;
      const rr = Math.min(r, l1 / 2, l2 / 2);
      d += ` L${x1 + (x0 - x1) / l1 * rr},${y1 + (y0 - y1) / l1 * rr} Q${x1},${y1} ${x1 + (x2 - x1) / l2 * rr},${y1 + (y2 - y1) / l2 * rr}`;
    }
    const last = pts[pts.length - 1];
    return d + ` L${last[0]},${last[1]}`;
  }
  const NS = "http://www.w3.org/2000/svg";
  function svgEl(tag, attrs, parent) {
    const el = document.createElementNS(NS, tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    if (parent) parent.append(el);
    return el;
  }
  function draw(path, o = {}) {
    path.setAttribute("pathLength", "1");
    path.style.strokeDasharray = o.dash ? "" : "1";
    if (reduced()) { path.style.strokeDashoffset = "0"; return path.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, fill: "both" }); }
    if (o.dash) { // dashed: reveal with a mask-like clip by animating opacity + dash offset of a solid copy is overkill; fade + grow
      return path.animate([{ opacity: 0 }, { opacity: 1 }], { duration: o.dur ?? 420, easing: E.out, delay: o.delay ?? 0, fill: "both" });
    }
    return path.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: o.dur ?? 420, easing: o.ease ?? E.out, delay: o.delay ?? 0, fill: "both" });
  }

  // ---------- odometer ticker ----------
  function setTicker(el, value, animate = true) {
    const str = String(value);
    if (el.dataset.shape !== str.replace(/\d/g, "9")) {
      el.innerHTML = "";
      el.classList.add("ticker");
      [...str].forEach((ch, i) => {
        if (!/\d/.test(ch)) { const s = document.createElement("span"); s.textContent = ch; el.append(s); return; }
        const col = document.createElement("span"); col.className = "col";
        const reel = document.createElement("span"); reel.className = "reel"; reel.setAttribute("aria-hidden", "true");
        for (let d = 0; d < 10; d++) { const s = document.createElement("span"); s.textContent = d; reel.append(s); }
        col.append(reel); col.style.setProperty("--i", str.length - 1 - i);
        el.append(col);
      });
      el.dataset.shape = str.replace(/\d/g, "9");
      el._w = null; animate = false;
    }
    if (!el._w) {
      const m = document.createElement("span"); m.style.cssText = "position:absolute;visibility:hidden;white-space:pre"; el.append(m);
      el._w = [...Array(10).keys()].map((d) => { m.textContent = String(d); return m.getBoundingClientRect().width; });
      m.remove(); if (!el._w[0]) el._w = null;
    }
    el.classList.toggle("animate", animate && !reduced());
    const reels = $$(".reel", el); let k = 0;
    [...str].forEach((ch) => { if (/\d/.test(ch)) { const r = reels[k++]; r.style.setProperty("--d", ch); if (el._w) r.parentElement.style.width = el._w[+ch] + "px"; } });
    el.setAttribute("aria-label", str); el.dataset.value = str;
  }
  // per-digit reel for the cropped numerals (type motion a-nums): only changed digits roll, clip-path keeps the baseline
  function reelSwap(el, from, to, o = {}) {
    el.textContent = "";
    const n = Math.max(from.length, to.length), F = from.padStart(n), T = to.padStart(n);
    const anims = [];
    for (let i = 0; i < n; i++) {
      if (F[i] === T[i]) { el.append(T[i]); continue; }
      const box = document.createElement("span"); box.className = "reelx";
      const nw = document.createElement("span"); nw.textContent = T[i]; nw.style.display = "inline-block";
      const old = document.createElement("span"); old.textContent = F[i]; old.style.cssText = "position:absolute;left:0;top:0;";
      box.append(nw, old); el.append(box);
      if (reduced()) { old.remove(); continue; }
      const k = n - 1 - i, opt = { duration: o.dur ?? 520, delay: (o.delay ?? 0) + k * 28, easing: E.out, fill: "both" };
      anims.push(old.animate([{ transform: "translateY(0)" }, { transform: "translateY(-140%)" }], opt));
      anims.push(nw.animate([{ transform: "translateY(140%)" }, { transform: "translateY(0)" }], opt));
    }
    el.setAttribute("aria-label", to);
    return Promise.all(anims.map(done)).then(() => { el.textContent = to; });
  }
  // split text into masked glyphs (type motion a-hero)
  function splitGlyphs(el) {
    const text = el.textContent; el.textContent = ""; el.setAttribute("aria-label", text);
    const out = [];
    for (const ch of text) {
      const m = document.createElement("span"); m.className = "m"; m.setAttribute("aria-hidden", "true");
      const g = document.createElement("span"); g.className = "g"; g.textContent = ch === " " ? " " : ch; g.style.whiteSpace = "pre";
      m.append(g); el.append(m); out.push(g);
    }
    return out;
  }
  function riseGlyphs(gs, o = {}) {
    if (reduced()) return Promise.resolve();
    return Promise.all(gs.map((g, i) => done(g.animate([{ transform: "translateY(112%) rotate(7deg)" }, { transform: "none" }],
      { duration: 560, delay: (o.delay ?? 0) + i * (o.step ?? 28), easing: E.settle, fill: "both" }))));
  }

  // ---------- thinking pill ----------
  function thinkPill(host, label, o = {}) {
    host.innerHTML = `<span class="think working" role="status"><span class="orb" aria-hidden="true"></span><span class="lblbox"><span class="lbl shimmer">${esc(label)}</span></span><span class="el t-num">0:00</span></span>`;
    const pill = $(".think", host), box = $(".lblbox", host), el = $(".el", host);
    const t0 = performance.now();
    const timer = setInterval(() => { const s = Math.floor((performance.now() - t0) / 1000); el.textContent = `0:${String(s).padStart(2, "0")}`; }, 250);
    if (reduced()) anim(pill, [{ opacity: 0 }, { opacity: 1 }], { dur: 120 });
    else anim(pill, [{ clipPath: "inset(0 100% 0 0 round 999px)", opacity: 0.6 }, { clipPath: "inset(0 0% 0 0 round 999px)", opacity: 1 }], { dur: 260, ease: E.out });
    return {
      pill,
      set(text) {
        const old = $(".lbl:last-child", box), nu = document.createElement("span");
        nu.className = "lbl shimmer"; nu.textContent = text; box.append(nu);
        if (reduced() || !old) { old && old.remove(); return; }
        anim(old, [{ transform: "none", opacity: 1 }, { transform: "translateY(-9px)", opacity: 0 }], { dur: 120, ease: E.in }).finished.then(() => old.remove()).catch(() => {});
        anim(nu, [{ transform: "translateY(9px)", opacity: 0 }, { transform: "none", opacity: 1 }], { dur: 180, ease: E.out, delay: 60 });
      },
      done(text) { this.set(text); clearInterval(timer); pill.classList.remove("working"); setTimeout(() => $$(".lbl", box).forEach((l) => l.classList.remove("shimmer")), 260); },
      stop() { clearInterval(timer); },
      async close() { clearInterval(timer); await done(anim(pill, [{ opacity: 1 }, { opacity: 0, transform: "translateY(-4px)" }], { dur: 180, ease: E.in })); host.innerHTML = ""; },
    };
  }

  // ---------- agent cursor (board) ----------
  class AgentCursor {
    constructor(stage, x, y) {
      this.stage = stage; this.x = x; this.y = y; this.speed = 1; this.yield = false;
      this.el = document.createElement("div"); this.el.className = "agent-cursor"; this.el.setAttribute("aria-hidden", "true");
      this.el.innerHTML = `<span class="ring"></span><svg width="22" height="26" viewBox="0 0 22 26"><path d="M2 2 L2 20 L7 15.4 L10.6 23.4 L13.8 22 L10.3 14.2 L17 14.2 Z" fill="#0d0e10" stroke="#d4ff3f" stroke-width="1.8" stroke-linejoin="round"/></svg><span class="tag">에이전트</span>`;
      stage.append(this.el); this.place();
    }
    place() { this.el.style.transform = `translate(${this.x}px, ${this.y}px)`; }
    show() { return anim(this.el, [{ opacity: 0 }, { opacity: 1 }], { dur: 160, fill: "none" }); }
    async hide() { const tx = this.x + 14, ty = this.y - 10;
      await done(anim(this.el, [{ opacity: 1, transform: `translate(${this.x}px,${this.y}px)` }, { opacity: 0, transform: `translate(${tx}px,${ty}px)` }], { dur: 200, ease: E.in })); this.el.remove(); }
    async moveTo(x, y, carry, k = 1) {
      const x0 = this.x, y0 = this.y, d = Math.hypot(x - x0, y - y0);
      let dur = ms("--agent-move") * Math.min(1.6, distanceScale(d)) * this.speed * k;
      if (this.yield) dur = 280;
      if (reduced()) dur = 1;
      const nx = -(y - y0) / (d || 1), ny = (x - x0) / (d || 1), bend = Math.min(56, d * 0.16);
      const cx = (x0 + x) / 2 + nx * bend, cy = (y0 + y) / 2 + ny * bend;
      const N = 18, kf = [], ckf = [];
      const tilt = carry ? clamp((x - x0) / 60, -4, 4) : 0;
      for (let i = 0; i <= N; i++) {
        const t = i / N, px = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x, py = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y;
        kf.push({ transform: `translate(${px}px, ${py}px)` });
        if (carry) { const r = lerp(carry.r0, carry.r1, t) + Math.sin(Math.PI * t) * tilt;
          ckf.push({ transform: `translate(${px + carry.ox}px, ${py + carry.oy}px) rotate(${r}deg) scale(1.03)` }); }
      }
      const a = this.el.animate(kf, { duration: dur, easing: E.io, fill: "forwards" });
      const b = carry ? carry.el.animate(ckf, { duration: dur, easing: E.io, fill: "forwards" }) : null;
      this.anims = [a, b].filter(Boolean);
      await done(a);
      this.x = x; this.y = y; this.place(); a.cancel();
      if (b) { b.cancel(); }
    }
    click() {
      if (reduced()) return;
      $(".ring", this.el).animate([{ transform: "scale(.5)", opacity: 0.9 }, { transform: "scale(1.7)", opacity: 0 }], { duration: 300, easing: E.out });
      $("svg", this.el).animate([{ transform: "scale(1)" }, { transform: "scale(.86)" }, { transform: "scale(1)" }], { duration: 180, easing: E.io });
    }
  }

  // ---------- storage (per-viewer demo convenience; may throw in private mode) ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem("lmsA-" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("lmsA-" + k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem("lmsA-" + k); } catch (e) {} },
  };

  // ---------- toasts ----------
  function toast(html, o = {}) {
    const host = $("#toasts");
    const t = document.createElement("div"); t.className = "toast"; t.innerHTML = html;
    if (o.undo) { const b = document.createElement("button"); b.type = "button"; b.innerHTML = `${icon("undo")}되돌리기 <kbd>⌘Z</kbd>`; b.onclick = () => { o.undo(); close(); }; t.append(b); toast.lastUndo = o.undo; }
    host.append(t);
    if (reduced()) anim(t, [{ opacity: 0 }, { opacity: 1 }], { dur: 120 });
    else anim(t, [{ opacity: 0, transform: "translateY(14px) scale(.98)" }, { opacity: 1, transform: "none" }], { dur: 350, ease: E.sheet });
    let gone = false;
    function close() { if (gone) return; gone = true; if (toast.lastUndo === o.undo) toast.lastUndo = null;
      done(anim(t, [{ opacity: 1 }, { opacity: 0, transform: "translateY(6px)" }], { dur: 200, ease: E.in })).then(() => t.remove()); }
    setTimeout(close, o.ms ?? 4200);
    return close;
  }

  // ---------- fly an object from a rect to a sidebar destination ----------
  function flyTo(fromRect, label, destEl, o = {}) {
    if (!destEl || !fromRect) return Promise.resolve();
    const d = destEl.getBoundingClientRect();
    if (!d.width) return Promise.resolve();
    const f = document.createElement("div"); f.className = "flyer"; f.innerHTML = label;
    document.body.append(f);
    f.style.left = fromRect.left + "px"; f.style.top = fromRect.top + "px";
    const fw = f.offsetWidth, fh = f.offsetHeight;
    const tx = d.left + d.width / 2 - fromRect.left - fw / 2, ty = d.top + d.height / 2 - fromRect.top - fh / 2;
    if (reduced()) { f.remove(); return Promise.resolve(); }
    const N = 14, kf = [];
    for (let i = 0; i <= N; i++) { const t = i / N, e = t * t * (3 - 2 * t);
      kf.push({ transform: `translate(${tx * e}px, ${ty * e - Math.sin(Math.PI * t) * 60}px) scale(${1 - 0.55 * e})`, opacity: t > 0.85 ? (1 - t) / 0.15 : 1 }); }
    const a = f.animate(kf, { duration: 620, easing: E.io, fill: "both" });
    return done(a).then(() => { f.remove(); if (o.bump) bump(destEl); });
  }
  function bump(el) { if (!el || reduced()) return; el.animate([{ transform: "scale(1)" }, { transform: "scale(1.06)" }, { transform: "scale(1)" }], { duration: 360, easing: E.snap }); }

  // ---------- particles (check-off; never the alert colour, never for agent actions) ----------
  function burst(x, y) {
    if (reduced()) return;
    const cols = ["#d4ff3f", "#0d0e10", "#cfe3ff", "#e3dbff", "#cdf0dc", "#0d0e10", "#d4ff3f", "#ffdcc8"];
    cols.forEach((c, i) => {
      const p = document.createElement("i"); p.className = "pt"; p.style.background = c; p.style.left = x - 3 + "px"; p.style.top = y - 3 + "px";
      document.body.append(p);
      const ang = (i / cols.length) * Math.PI * 2 + 0.3, dist = 32 + (i * 7) % 22;
      p.animate([{ transform: "translate(0,0) rotate(0) scale(1)", opacity: 1 }, { transform: `translate(${Math.cos(ang) * dist}px, ${Math.sin(ang) * dist}px) rotate(${120 + i * 30}deg) scale(.6)`, opacity: 0 }],
        { duration: 520, easing: E.out }).finished.then(() => p.remove());
    });
  }

  // ---------- hold-to-confirm (library .hold-btn, 900ms, rewinds on early release) ----------
  function holdButton(btn, onDone) {
    const fill = $(".fill", btn); const ring = $(".hold-ring .fg", btn);
    let a = null, r = null, t0 = 0, ok = false;
    const H = ms("--m-hold") || 900;
    if (!fill.childElementCount) { fill.innerHTML = [...btn.children].filter((c) => c !== fill).map((c) => c.outerHTML).join(""); }
    const ring2 = $(".hold-ring .fg", fill);
    function start(e) {
      if (ok || btn.disabled) return; e.preventDefault();
      btn.classList.add("holding"); t0 = performance.now();
      a = fill.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)" }], { duration: H, easing: "linear", fill: "forwards" });
      if (ring2) ring2.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: H, easing: "linear", fill: "forwards" });
      if (ring) r = ring.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: H, easing: "linear", fill: "forwards" });
      a.finished.then(() => { if (!btn.classList.contains("holding")) return; ok = true; btn.classList.remove("holding"); btn.classList.add("done"); onDone && onDone(); }).catch(() => {});
    }
    function cancel() {
      if (ok || !a) return; btn.classList.remove("holding");
      const p = Math.min(1, (performance.now() - t0) / H);
      a.cancel(); r && r.cancel();
      fill.animate([{ clipPath: `inset(0 ${100 - p * 100}% 0 0)` }, { clipPath: "inset(0 100% 0 0)" }], { duration: 220, easing: E.out });
      if (ring) ring.animate([{ strokeDashoffset: 1 - p }, { strokeDashoffset: 1 }], { duration: 220, easing: E.out });
      a = null;
    }
    btn.addEventListener("pointerdown", start);
    ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => btn.addEventListener(ev, cancel));
    btn.addEventListener("keydown", (e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) start(e); });
    btn.addEventListener("keyup", (e) => { if (e.key === " " || e.key === "Enter") cancel(); });
    btn.addEventListener("click", (e) => e.preventDefault());
  }

  // ---------- tabs indicator (library .tabs) ----------
  function tabsIndicator(tabs) {
    let ind = $(".tab-ind", tabs);
    if (!ind) { ind = document.createElement("span"); ind.className = "tab-ind"; tabs.prepend(ind); }
    const on = $('button[aria-selected="true"]', tabs);
    if (!on) return;
    ind.style.width = on.offsetWidth + "px";
    ind.style.transform = `translateX(${on.offsetLeft}px)`;
  }

  window.A = { $, $$, tok, ms, sleep, clamp, lerp, reduced, E, stagger, esc, icon, distanceScale, anim, done, flip, roundedPath, svgEl, draw,
    setTicker, reelSwap, splitGlyphs, riseGlyphs, thinkPill, AgentCursor, store, toast, flyTo, bump, burst, holdButton, tabsIndicator, bus: new EventTarget() };
})();
