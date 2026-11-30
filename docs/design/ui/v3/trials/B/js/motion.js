/* LMS-BOT v3 · trial B — motion helpers.
   Ported from scratchpad/v3/motion/demo.js:13-207 (anim, flip, roundedPath, draw, arrowHead, setTicker,
   thinkPill, AgentCursor, distanceScale) and adapted to the studio look; plus the B-specific moments
   from the type track: caret wipe, run-id decode, rolling wait timer (type/b.html ?play=b-hero/b-timer). */
window.M = (() => {
  "use strict";
  const root = document.documentElement;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const tok = (n) => getComputedStyle(root).getPropertyValue(n).trim();
  const msTok = (n) => parseFloat(tok(n)) || 0;
  const sleep = (t) => new Promise((r) => setTimeout(r, t));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const reduced = () => root.dataset.motion === "reduced" ||
    (root.dataset.motion !== "full" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const EASE = { reveal: "--ease-reveal", out: "--ease-out", in: "--ease-in", io: "--ease-io", sheet: "--ease-sheet", sine: "--ease-sine",
    settle: "--spring-settle", snap: "--spring-snap", success: "--spring-success" };
  const E = new Proxy({}, { get: (_, k) => tok(EASE[k]) || "ease" });
  const stagger = (i, step) => Math.min(i * step, 400);

  // references/timing-easing-tables.md:25 distance → duration multiplier
  const DS = [[0, 0.7], [50, 0.8], [100, 1], [200, 1.3], [300, 1.5], [400, 1.6], [900, 1.9]];
  function distanceScale(d) {
    for (let i = 1; i < DS.length; i++) if (d <= DS[i][0]) {
      const [d0, s0] = DS[i - 1], [d1, s1] = DS[i];
      return lerp(s0, s1, (d - d0) / (d1 - d0));
    }
    return DS[DS.length - 1][1];
  }

  function anim(el, kf, o = {}) {
    if (!el) return { finished: Promise.resolve(), cancel() {} };
    return el.animate(kf, { duration: o.dur ?? 280, easing: o.ease ?? E.out, delay: o.delay ?? 0,
      fill: o.fill ?? "both", pseudoElement: o.pseudo });
  }
  // enter / fade helpers that respect reduced motion
  function enter(el, o = {}) {
    if (reduced()) return anim(el, [{ opacity: 0 }, { opacity: 1 }], { dur: 120, delay: o.delay ? Math.min(o.delay, 60) : 0, fill: "backwards" });
    return anim(el, [{ opacity: 0, transform: `translateY(${o.y ?? 10}px) ${o.s ? `scale(${o.s})` : ""}` }, { opacity: 1, transform: "none" }],
      { dur: o.dur ?? 280, ease: o.ease ?? E.out, delay: o.delay ?? 0, fill: "backwards" });
  }

  function flip(els, mutate, o = {}) {
    const first = new Map(els.map((e) => [e, e.getBoundingClientRect()]));
    mutate();
    return Promise.all(els.filter((e) => e.isConnected).map((e, i) => {
      const f = first.get(e), l = e.getBoundingClientRect();
      const dx = f.left - l.left, dy = f.top - l.top;
      const sx = o.scale && l.width ? f.width / l.width : 1, sy = o.scale && l.height ? f.height / l.height : 1;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01) return null;
      if (reduced()) return e.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 120 }).finished;
      return e.animate([{ transformOrigin: "0 0", transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` }, { transformOrigin: "0 0", transform: "none" }],
        { duration: o.dur ?? 280, easing: o.ease ?? E.io, delay: stagger(i, o.stagger ?? 0) }).finished;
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
    if (o.dash) { // dashed lines draw with a mask-like clip: animate opacity + a growing dash of the whole length
      return path.animate([{ opacity: 0 }, { opacity: 1 }], { duration: o.dur ?? 320, easing: E.out, delay: o.delay ?? 0, fill: "both" });
    }
    return path.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: o.dur ?? 420, easing: o.ease ?? E.out, delay: o.delay ?? 0, fill: "both" });
  }
  function arrowHead(svg, x, y, angleDeg, o = {}) {
    const g = svgEl("g", { transform: `translate(${x},${y}) rotate(${angleDeg})` }, svg);
    const p = svgEl("path", { d: "M-8,-4.6 L0,0 L-8,4.6", class: o.cls || "" }, g);
    if (!reduced()) p.animate([{ opacity: 0, transform: "scale(.4)" }, { opacity: 1, transform: "none" }], { duration: 160, delay: o.delay ?? 0, easing: E.out, fill: "both" });
    return g;
  }

  // odometer ticker (MOTION.md §4 "Number ticker")
  function setTicker(el, value, animate = true) {
    const str = String(value);
    if (el.dataset.shape !== str.replace(/\d/g, "9")) {
      el.innerHTML = "";
      [...str].forEach((ch, i) => {
        if (!/\d/.test(ch)) { const s = document.createElement("span"); s.className = "sep"; s.textContent = ch; el.append(s); return; }
        const col = document.createElement("span"); col.className = "col";
        const reel = document.createElement("span"); reel.className = "reel"; reel.setAttribute("aria-hidden", "true");
        for (let d = 0; d < 10; d++) { const s = document.createElement("span"); s.textContent = d; reel.append(s); }
        col.append(reel); col.style.setProperty("--i", str.length - 1 - i); el.append(col);
      });
      el.dataset.shape = str.replace(/\d/g, "9");
    }
    el.classList.toggle("animate", animate && !reduced());
    const reels = $$(".reel", el); let k = 0;
    [...str].forEach((ch) => { if (/\d/.test(ch)) reels[k++].style.setProperty("--d", ch); });
    el.setAttribute("aria-label", str); el.dataset.value = str;
  }

  // B · caret wipe: clip opens left→right while a 2px lime caret travels; caret fades at 92%.
  function caretWipe(el, o = {}) {
    if (!el) return;
    const dur = o.dur ?? 720;
    if (reduced()) return anim(el, [{ opacity: 0 }, { opacity: 1 }], { dur: 120, delay: o.delay ?? 0 });
    el.style.position = el.style.position || "relative";
    let caret = el.querySelector(":scope > .caret");
    if (!caret) { caret = document.createElement("i"); caret.className = "caret"; caret.setAttribute("aria-hidden", "true"); el.append(caret); }
    const w = el.getBoundingClientRect().width;
    anim(el, [{ clipPath: "inset(-10% 100% -10% 0)" }, { clipPath: "inset(-10% 0% -10% 0)" }], { dur, ease: E.reveal, delay: o.delay ?? 0 });
    return anim(caret, [{ transform: "translateX(0)", opacity: 1, offset: 0 }, { transform: `translateX(${w}px)`, opacity: 1, offset: 0.92 }, { transform: `translateX(${w}px)`, opacity: 0, offset: 1 }],
      { dur, ease: E.reveal, delay: o.delay ?? 0 });
  }
  // B · run-id decode: scramble through hex, lock left→right, 70ms per char. Tabular mono → no width jitter.
  function decode(el, final, o = {}) {
    if (!el) return;
    if (reduced()) { el.textContent = final; return; }
    const hex = "0123456789abcdef", start = performance.now() + (o.delay ?? 380), step = o.step ?? 70;
    const tick = (t) => {
      const n = Math.floor((t - start) / step);
      let s = "";
      for (let i = 0; i < final.length; i++) s += i < n ? final[i] : (/[0-9a-f]/.test(final[i]) ? hex[(Math.random() * 16) | 0] : final[i]);
      el.textContent = s;
      if (n < final.length) requestAnimationFrame(tick); else el.textContent = final;
    };
    requestAnimationFrame(tick);
  }

  // thinking pill (library .think/.orb, components.css:285-294)
  function thinkPill(host, label, o = {}) {
    host.innerHTML = `<span class="think working"><span class="orb" aria-hidden="true"></span><span class="lblbox"><span class="lbl shimmer">${label}</span></span><span class="el num">0:00</span></span>`;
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
        if (reduced()) { $$(".lbl", box).forEach((l) => l !== nu && l.remove()); return; }
        anim(old, [{ transform: "none", opacity: 1 }, { transform: "translateY(-9px)", opacity: 0 }], { dur: 120, ease: E.in }).finished.then(() => old.remove());
        anim(nu, [{ transform: "translateY(9px)", opacity: 0 }, { transform: "none", opacity: 1 }], { dur: 180, ease: E.out, delay: 60 });
      },
      done(text) { this.set(text); clearInterval(timer); pill.classList.remove("working"); setTimeout(() => $$(".lbl", box).forEach((l) => l.classList.remove("shimmer")), 260); },
      stop() { clearInterval(timer); },
    };
  }

  // agent cursor (MOTION.md M3). The tag is lime with black text; the arrow is ink with a panel outline.
  class AgentCursor {
    constructor(stage, name = "에이전트") {
      this.stage = stage; this.x = stage.clientWidth + 30; this.y = -30; this.speed = 1; this.anims = [];
      this.el = document.createElement("div"); this.el.className = "agent-cursor"; this.el.setAttribute("aria-hidden", "true");
      this.el.innerHTML = `<span class="ring"></span><svg width="22" height="26" viewBox="0 0 22 26"><path d="M2 2 L2 20 L7 15.4 L10.6 23.4 L13.8 22 L10.3 14.2 L17 14.2 Z" fill="var(--lime)" stroke="#0a0b0d" stroke-width="1.6" stroke-linejoin="round"/></svg><span class="tag"><i class="orb-dot"></i>${name}</span>`;
      stage.append(this.el); this.place();
    }
    place() { this.el.style.transform = `translate(${this.x}px, ${this.y}px)`; }
    show() { this.el.style.opacity = 1; return anim(this.el, [{ opacity: 0 }, { opacity: 1 }], { dur: 160, fill: "none" }); }
    async hide() { const tx = this.x + 14, ty = this.y - 10; await anim(this.el, [{ opacity: 1, transform: `translate(${this.x}px,${this.y}px)` }, { opacity: 0, transform: `translate(${tx}px,${ty}px)` }], { dur: 200, ease: E.in }).finished; this.el.remove(); }
    async moveTo(x, y, carry, k = 1) {
      const x0 = this.x, y0 = this.y, d = Math.hypot(x - x0, y - y0);
      const dur = Math.min(800, msTok("--agent-move") * Math.min(1.6, distanceScale(d)) * this.speed * k); // owner tempo: ≤ 800ms
      if (reduced()) { this.x = x; this.y = y; this.place(); if (carry) carry.el.style.transform = `translate(${x + carry.ox}px, ${y + carry.oy}px) rotate(${carry.r1}deg)`; return; }
      const nx = -(y - y0) / (d || 1), ny = (x - x0) / (d || 1), bend = Math.min(56, d * 0.16);
      const cx = (x0 + x) / 2 + nx * bend, cy = (y0 + y) / 2 + ny * bend;
      const N = 18, kf = [], ckf = [];
      const tilt = carry ? clamp((x - x0) / 60, -4, 4) : 0;
      for (let i = 0; i <= N; i++) {
        const t = i / N, px = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x, py = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y;
        kf.push({ transform: `translate(${px}px, ${py}px)` });
        if (carry) { const r = lerp(carry.r0, carry.r1, t) + Math.sin(Math.PI * t) * tilt; ckf.push({ transform: `translate(${px + carry.ox}px, ${py + carry.oy}px) rotate(${r}deg) scale(1.03)` }); }
      }
      const a = this.el.animate(kf, { duration: dur * this.speed, easing: E.io, fill: "forwards" });
      const b = carry ? carry.el.animate(ckf, { duration: dur * this.speed, easing: E.io, fill: "forwards" }) : null;
      this.anims = [a, b].filter(Boolean);
      await a.finished.catch(() => {});
      this.x = x; this.y = y; this.place(); a.cancel();
      if (b) { carry.el.style.transform = `translate(${x + carry.ox}px, ${y + carry.oy}px) rotate(${carry.r1}deg)`; b.cancel(); }
    }
    hurry() { this.speed = 0.25; this.anims.forEach((a) => { try { a.playbackRate = 4; } catch (e) {} }); }
    click() {
      if (reduced()) return;
      $(".ring", this.el).animate([{ transform: "scale(.5)", opacity: 0.9 }, { transform: "scale(1.7)", opacity: 0 }], { duration: 300, easing: E.out });
      $("svg", this.el).animate([{ transform: "scale(1)" }, { transform: "scale(.86)" }, { transform: "scale(1)" }], { duration: 180, easing: E.io });
    }
  }

  // tiny toast
  function toast(html, o = {}) {
    const host = $("#toasts"); if (!host) return;
    const t = document.createElement("div"); t.className = "toast" + (o.agent ? " agent" : ""); t.setAttribute("role", "status");
    t.innerHTML = html; host.append(t);
    enter(t, { y: 14, dur: 350, ease: E.sheet });
    const kill = () => { anim(t, [{ opacity: 1 }, { opacity: 0, transform: "translateY(6px)" }], { dur: 200, ease: E.in }).finished.then(() => t.remove()); };
    t._kill = kill; setTimeout(kill, o.ms ?? 4200);
    return t;
  }
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} },
  };

  return { $, $$, tok, msTok, sleep, clamp, lerp, reduced, E, stagger, distanceScale, anim, enter, flip, roundedPath, svgEl, draw, arrowHead, setTicker, caretWipe, decode, thinkPill, AgentCursor, toast, store };
})();
