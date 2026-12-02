import { bindBoardQuiz } from "../../board-quiz.js";
// 보드: infinite canvas (pan/zoom, semantic zoom), cards with 원문 lines, stickies, arrows, frames, tray
// drag-in with magnetic snap (M2), the agent cursor arranging as a ghost proposal (M3), quiz cards (M7).
// Ported from trial A js/board.js. The board document lives in core: every edit is a BoardOp sent through
// ctx.actions.board.apply (its inverse feeds ⌘Z); agent work is a proposal accepted or rejected in core.
// Live (DP03.2): the student's own board only (core's empty '내 보드'); the tray and the agent say what is not
// connected yet instead of offering collected cards or scripted proposals.
import type { BoardItemView, BoardOp, Change, ProposalView, ViewModel } from "../../core/types.js";
import type { AppA } from "./app.js";
import {
  $, $$, AgentCursor, anim, clamp, closest, done, draw, E, esc, flip, icon, kindClass, lerp, M, must, reduced, sleep, svgEl, takeUndo, thinkPill, toast, root,
} from "./kit.js";

const SLOT_W = 240;
type Slot = { frameId: string; title: string; x: number; y: number; el: HTMLElement | null };

export function initBoard(app: AppA) {
  const { ctx, life } = app;
  const host = must("#v-board");
  if (app.live()) life.add(bindBoardQuiz(host, ctx));
  host.innerHTML = `<div class="bview" id="bview">
    <aside class="tray" id="tray" aria-label="수집함">
      <h4>수집함 <span class="t-cap">오늘 온 것</span><span class="sp"></span><button class="ibtn" id="tray-close" type="button" aria-label="수집함 접기">${icon("back")}</button></h4>
      ${app.live() ? "<lms-course-dates></lms-course-dates>" : ""}<div id="tray-list"></div>
      <h4 style="margin-top:18px">최근 노트</h4>
      <div id="tray-notes">${app.live() ? "" : `<a class="titem" href="#notes" data-note="lec13"><div class="t-top"><span class="tag k-review">노트</span><span class="t-cap">경제학 기초</span></div><b>${esc(app.page("lec13")?.title ?? "")}</b></a>`}</div>
    </aside>
    <div class="canvas" id="canvas" tabindex="0" aria-label="보드 캔버스 — 끌어서 이동, Ctrl+휠로 확대">
      <div class="grid-bg" id="grid-bg"></div>
      <div class="world" id="world"><svg class="b-svg" id="b-svg" width="10" height="10" aria-hidden="true"></svg></div>
      <div class="b-top">
        <button class="ibtn tray-open" id="tray-open" type="button" aria-label="수집함 열기">${icon("panel")}</button>
        <div class="b-name"><span class="t-section" id="b-title"></span><span class="t-cap"><span id="b-sub"></span> · <span class="t-num" id="b-count"></span>개</span></div>
        <span class="sp"></span>
        <div class="zoomer"><button class="ibtn" id="z-out" type="button" aria-label="축소">${icon("minus")}</button><span class="zv t-num" id="z-val">100%</span><button class="ibtn" id="z-in" type="button" aria-label="확대">${icon("plus")}</button><button class="ibtn zfit" id="z-fit" type="button" aria-label="화면에 맞춤 (1)">${icon("fit")}</button><button class="ibtn zex" type="button" aria-label="내보내기">${icon("export")}</button></div>
      </div>
      <div class="b-think" id="b-think"></div>
      <div class="toolbar" id="toolbar" role="toolbar" aria-label="보드 도구">
        ${[["v", "select", "선택"], ["h", "hand", "손"], ["s", "sticky", "스티키"], ["t", "text", "텍스트"], ["a", "line", "화살표"], ["f", "frame", "프레임"]].map(([k, ic, l]) => `<button class="tb" data-tool="${k}" aria-pressed="${k === "v"}" type="button" title="${l} ${k!.toUpperCase()}" aria-label="${l}">${icon(ic!)}<small>${k!.toUpperCase()}</small></button>`).join("")}
        <span class="tb-sep"></span>
        ${app.live() ? '<button type="button" data-live-quiz>노트로 퀴즈 만들기</button>' : ""}
        <button class="tb-agent" id="arrange" type="button"><span class="orb" aria-hidden="true"></span>정리 맡기기<kbd>⌘↵</kbd></button>
      </div>
    </div>
  </div>`;
  const canvas = must("#canvas"), world = must("#world"), svg = must<SVGSVGElement>("#b-svg");
  const isLive = () => app.live();
  host.classList.toggle("is-live", isLive());
  /** Live: the agent is not connected; say so where a scripted proposal would have started. */
  const agentOff = () => { toast(`${icon("x")}${esc(app.reason("agent") || "에이전트는 아직 연결 전이에요")}`); };
  const B = { x: 24, y: 72, z: 0.8, tool: "v", sel: new Set<string>(), history: [] as BoardOp[], running: null as null | { yieldNow(): void }, fitted: false };
  const live = new WeakMap<HTMLElement, { x: number; y: number }>();
  const board = () => app.m().board;
  const itemById = (id: string) => board().items.find(i => i.id === id);
  const elOf = (id: string) => $(`.bitem[data-id="${id}"]`, world);
  const pendingProposal = (): ProposalView | undefined => app.m().proposals.find(p => p.kind.startsWith("board") && p.pending > 0);
  /** Student edit → core; the inverse goes on this board's ⌘Z stack. */
  function apply(op: BoardOp, opts: { history?: boolean } = {}) {
    const inv = app.act("board", () => ctx.actions.board.apply(op));
    if (inv && opts.history !== false) B.history.push(inv);
    return inv;
  }

  // ---------- render ----------
  function cardInner(it: BoardItemView) {
    if (it.type === "sticky") return `<div class="inner" style="--rot:${it.rot}deg">${esc(it.text)}<span class="by">${it.pending ? `<span class="drv"><i></i>파생 · 근거 2</span>` : it.by === "agent" ? "에이전트 · 수락함" : "나"}</span></div>`;
    if (it.type === "text") return `<div class="inner" style="--rot:0deg">${esc(it.text)}<span class="by">나</span></div>`;
    if (it.type === "note") {
      const pg = app.page(it.noteId), glyph = (it.title.split(" · ").pop() ?? it.title).trim().charAt(0);
      return `<div class="inner"><div class="ne-top"><span class="ne-ic">${esc(glyph)}</span><b style="font-size:14px">${esc(it.title)}</b></div><ul>${it.lines.map(l => `<li>${esc(l)}</li>`).join("")}</ul><p class="src">노트 · ${esc(pg?.course.name ?? "")} · 초안</p></div>`;
    }
    const c = app.course(it.courseId), agent = it.by === "agent";
    const wave = Array.from({ length: 26 }, (_, i) => `<i style="height:${4 + ((i * 37) % 11)}px"></i>`).join("");
    return `<div class="inner">
      <div class="c-top"><span class="tag ${agent ? "agent" : kindClass(it.kind)}">${agent ? "에이전트" : esc(it.kind)}</span><span class="sw sw-${c.swatch}"></span><span class="t-cap">${esc(c.name)}</span></div>
      <h5>${esc(it.title)}</h5>
      ${it.timecode ? `<div class="seg">${icon("play")}<span class="tc">${esc(it.timecode)}</span><span class="wave">${wave}</span></div>` : ""}
      ${it.body ? `<p>${esc(it.body)}</p>` : ""}
      <p class="src">${it.sourceId ? `<button type="button" class="src-btn" data-src="${esc(it.sourceId)}">${esc(it.sourceLabel)}</button>` : esc(it.sourceLabel)}</p></div>`;
  }
  function itemEl(it: BoardItemView) {
    const el = document.createElement("div");
    const sticky = it.type === "sticky" || it.type === "text";
    el.className = `bitem ${sticky ? "sticky c-" + (it.type === "sticky" ? it.color : "sky") : it.type === "note" ? "bcard note-embed" : "bcard"}${it.pending ? " ghost" : ""}${it.by === "agent" && !it.pending ? " agent-added" : ""}`;
    el.dataset.id = it.id; el.tabIndex = 0; el.setAttribute("role", "group");
    el.setAttribute("aria-label", it.type === "sticky" || it.type === "text" ? it.text : it.title);
    el.innerHTML = cardInner(it);
    el.style.transform = `translate(${it.x}px, ${it.y}px)`;
    return el;
  }
  function frameEl(f: ViewModel["board"]["frames"][number]) {
    const el = document.createElement("div"); el.className = "bitem frame" + (f.by === "agent" ? " agent-frame" : "") + (f.pending ? " ghost-frame" : ""); el.dataset.frame = f.id;
    el.style.transform = `translate(${f.x}px, ${f.y}px)`;
    el.innerHTML = `<div class="inner" style="width:${f.w}px;height:${f.h}px"><span class="ftitle">${f.by === "agent" ? `<span class="orb" style="width:12px;height:12px"></span>` : ""}${esc(f.title)} <span class="t-cap">${esc(f.sub)}</span></span>${f.slots.map((s, i) => `<span class="slot" data-slot="${i}" style="left:${s[0]}px;top:${s[1]}px;width:${SLOT_W}px;height:184px">여기에 놓기</span>`).join("")}</div>`;
    return el;
  }
  function render() {
    $$(".bitem, .alab", world).forEach(e => e.remove());
    const b = board();
    for (const f of b.frames) world.insertBefore(frameEl(f), svg);
    for (const it of b.items) world.append(itemEl(it));
    markSlots(); drawArrows(); applyView(); renderTray(); paintHead(); paintEmpty();
    $$(".bitem[data-id]", world).forEach(e => e.classList.toggle("sel", B.sel.has(e.dataset.id ?? "")));
    const p = pendingProposal();
    if (p) showReview(p); else hideReview(true);
  }
  /** Live: an empty board says what it is for (and that only this browser keeps it), never a blank canvas. */
  function paintEmpty() {
    const reason = isLive() && board().items.length + board().frames.length === 0 ? app.reason("board") : "";
    let el = $(".a-board-empty", canvas);
    if (!reason) { el?.remove(); return; }
    if (!el) { el = document.createElement("div"); el.className = "a-board-empty"; canvas.append(el); }
    el.innerHTML = `<b>${esc(board().title)}</b><p>${esc(reason)}</p><p class="t-cap muted">더블클릭이나 <kbd>S</kbd> 스티키 · <kbd>T</kbd> 텍스트로 시작해요</p>`;
  }
  function paintHead() {
    const b = board();
    must("#b-title").textContent = b.title; must("#b-sub").textContent = b.subtitle; must("#b-count").textContent = String(b.items.length);
  }
  function markSlots() {
    for (const f of board().frames) f.slots.forEach((s, i) => {
      const el = $(`.frame[data-frame="${f.id}"] .slot[data-slot="${i}"]`, world); if (!el) return;
      const sx = f.x + s[0], sy = f.y + s[1];
      el.classList.toggle("filled", board().items.some(it => Math.abs(it.x - sx) < 4 && Math.abs(it.y - sy) < 4));
    });
  }
  function applyView() {
    world.style.transform = `translate(${B.x}px, ${B.y}px) scale(${B.z})`;
    world.classList.toggle("far", B.z < 0.6);
    const g = must("#grid-bg"), s = 24 * B.z; g.style.backgroundSize = `${s}px ${s}px`; g.style.backgroundPosition = `${B.x}px ${B.y}px`;
    must("#z-val").textContent = Math.round(B.z * 100) + "%";
  }
  function zoomAt(nz: number, sx: number, sy: number) {
    nz = clamp(nz, 0.3, 2); const r = canvas.getBoundingClientRect(), cx = sx - r.left, cy = sy - r.top;
    B.x = cx - (cx - B.x) * (nz / B.z); B.y = cy - (cy - B.y) * (nz / B.z); B.z = nz; applyView();
  }
  const posOf = (el: HTMLElement) => { const mt = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(el.style.transform); return mt ? { x: +mt[1]!, y: +mt[2]! } : { x: 0, y: 0 }; };
  function bounds(els: HTMLElement[]) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const e of els) { const p = posOf(e), f = e.firstElementChild as HTMLElement | null; const w = f?.offsetWidth ?? 0, h = f?.offsetHeight ?? 0;
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y - (e.classList.contains("frame") ? 40 : 0)); x1 = Math.max(x1, p.x + w); y1 = Math.max(y1, p.y + h); }
    return { x0, y0, x1, y1 };
  }
  function fit(ids?: string[]) {
    const els = ids ? ids.map(elOf).filter((e): e is HTMLElement => !!e) : $$(".bitem", world);
    if (!els.length) return;
    const { x0, y0, x1, y1 } = bounds(els), r = canvas.getBoundingClientRect(), pad = 40, top = 70, bot = 90;
    const z = clamp(Math.min((r.width - pad * 2) / (x1 - x0), (r.height - top - bot) / (y1 - y0)), 0.3, 0.9);
    animateView(pad + ((r.width - pad * 2) - (x1 - x0) * z) / 2 - x0 * z, top - y0 * z, z);
  }
  function fitNow() {
    const els = $$(".bitem", world); if (!els.length) return;
    let { x0, y0, x1, y1 } = bounds(els);
    const r = canvas.getBoundingClientRect(); if (!r.width) return;
    const phone = innerWidth <= 760, pad = phone ? 12 : 32, top = 76, bot = 96;
    B.z = clamp(Math.min((r.width - pad * 2) / (x1 - x0), (r.height - top - bot) / (y1 - y0)), 0.35, 0.9);
    // The board opens at a readable 100% on the first frame at every width (fitting the whole world gave 76% at
    // 1440 and 61% on phones: 7–10px card text). Pan, pinch or ⌘± to move; 1 / the fit button for the overview.
    const f = board().frames[0];
    if (f) { B.z = 1; x0 = f.x; y0 = f.y - 40; }
    B.x = pad - x0 * B.z; B.y = top - y0 * B.z; applyView(); drawArrows();
  }
  function animateView(tx: number, ty: number, tz: number) {
    if (reduced()) { B.x = tx; B.y = ty; B.z = tz; applyView(); return; }
    const x0 = B.x, y0 = B.y, z0 = B.z, t0 = performance.now(), D = 380;
    const step = (t: number) => { const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3); B.x = lerp(x0, tx, e); B.y = lerp(y0, ty, e); B.z = lerp(z0, tz, e); applyView(); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  const toWorld = (sx: number, sy: number) => { const r = canvas.getBoundingClientRect(); return { x: (sx - r.left - B.x) / B.z, y: (sy - r.top - B.y) / B.z }; };

  // ---------- arrows ----------
  function box(id: string) {
    const it = itemById(id), el = elOf(id); if (!it || !el) return null;
    const p = live.get(el) ?? { x: it.x, y: it.y }, f = el.firstElementChild as HTMLElement | null;
    return { x: p.x, y: p.y, w: f?.offsetWidth ?? 0, h: f?.offsetHeight ?? 0 };
  }
  type Box = NonNullable<ReturnType<typeof box>>;
  const hits = (a: Box, b: Box, gap = 0) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
  /** World boxes of the placed items (live positions while something moves). */
  const itemBoxes = (exceptId: string | null = null) => board().items.flatMap(it => { if (it.id === exceptId) return []; const b = box(it.id); return b ? [b] : []; });
  let RING: [number, number][] | null = null;
  /** Nearest spot on the 8px grid where a w×h item clears every item by 8px (searched outward, ≤480px). */
  function freeSpot(x: number, y: number, w: number, h: number, exceptId: string | null = null) {
    const rs = itemBoxes(exceptId);
    if (!RING) { const r: [number, number][] = []; for (let i = -60; i <= 60; i++) for (let j = -60; j <= 60; j++) r.push([i * 8, j * 8]); RING = r.sort((a, b) => Math.hypot(...a) - Math.hypot(...b)); }
    for (const [dx, dy] of RING) { const c = { x: x + dx, y: y + dy, w, h }; if (!rs.some(r => hits(c, r, 8))) return { x: c.x, y: c.y }; }
    return { x, y };
  }
  function arrowD(a: Box, b: Box) {
    const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 }, bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 }, dx = bc.x - ac.x, dy = bc.y - ac.y;
    const [p, q, o]: [[number, number], [number, number], "h" | "v"] = Math.abs(dx) > Math.abs(dy) * 0.8
      ? (dx > 0 ? [[a.x + a.w + 6, ac.y], [b.x - 8, bc.y], "h"] : [[a.x - 6, ac.y], [b.x + b.w + 8, bc.y], "h"])
      : (dy > 0 ? [[ac.x, a.y + a.h + 6], [bc.x, b.y - 8], "v"] : [[ac.x, a.y - 6], [bc.x, b.y + b.h + 8], "v"]);
    const k = o === "h" ? Math.max(40, Math.abs(q[0] - p[0]) * 0.45) : Math.max(40, Math.abs(q[1] - p[1]) * 0.45);
    const c1 = o === "h" ? [p[0] + Math.sign(q[0] - p[0]) * k, p[1]] : [p[0], p[1] + Math.sign(q[1] - p[1]) * k];
    const c2 = o === "h" ? [q[0] - Math.sign(q[0] - p[0]) * k, q[1]] : [q[0], q[1] - Math.sign(q[1] - p[1]) * k];
    const ang = Math.atan2(q[1] - c2[1]!, q[0] - c2[0]!);
    const mid = { x: (p[0] + 3 * c1[0]! + 3 * c2[0]! + q[0]) / 8, y: (p[1] + 3 * c1[1]! + 3 * c2[1]! + q[1]) / 8 };
    const at = (t: number) => { const u = 1 - t; return { x: u * u * u * p[0] + 3 * u * u * t * c1[0]! + 3 * u * t * t * c2[0]! + t * t * t * q[0], y: u * u * u * p[1] + 3 * u * u * t * c1[1]! + 3 * u * t * t * c2[1]! + t * t * t * q[1] }; };
    return { d: `M${p[0]},${p[1]} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${q[0]},${q[1]}`, end: q, ang, mid, at };
  }
  /** A label's centre: on the arrow if a free stretch exists, else pushed off it along the normal; never over a card. */
  function labelSpot(g: ReturnType<typeof arrowD>, w: number, h: number, avoid: Box[]) {
    const free = (c: { x: number; y: number }) => !avoid.some(r => hits({ x: c.x - w / 2, y: c.y - h / 2, w, h }, r, 4));
    for (const t of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74]) { const c = g.at(t); if (free(c)) return c; }
    const a = g.at(0.46), b = g.at(0.54), len = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
    for (let d = 16; d <= 200; d += 12) for (const sg of [1, -1]) { const c = { x: g.mid.x + nx * d * sg, y: g.mid.y + ny * d * sg }; if (free(c)) return c; }
    return g.mid;
  }
  const labelSize = new Map<string, { w: number; h: number }>();
  function drawArrows(animateIds: string[] = []) {
    svg.innerHTML = ""; $$(".alab", world).forEach(l => l.remove());
    svg.setAttribute("width", "4000"); svg.setAttribute("height", "3000");
    const avoid = itemBoxes();
    for (const ar of board().arrows) {
      const a = box(ar.from), b = box(ar.to); if (!a || !b) continue;
      const g = arrowD(a, b), ghost = !!ar.pending, play = animateIds.includes(ar.id) && !reduced();
      const head = `M${g.end[0] - 9 * Math.cos(g.ang - 0.45)},${g.end[1] - 9 * Math.sin(g.ang - 0.45)} L${g.end[0]},${g.end[1]} L${g.end[0] - 9 * Math.cos(g.ang + 0.45)},${g.end[1] - 9 * Math.sin(g.ang + 0.45)}`;
      const grp = svgEl("g", {}, svg);
      if (ghost && play) {
        const mid = "m-" + ar.id, mask = svgEl("mask", { id: mid, maskUnits: "userSpaceOnUse", x: -100, y: -100, width: 4200, height: 3200 }, grp);
        draw(svgEl("path", { d: g.d, stroke: "#fff", "stroke-width": 8, fill: "none" }, mask), { dur: 420 });
        svgEl("path", { d: g.d, class: "ar ghost", mask: `url(#${mid})` }, grp);
      } else {
        const p = svgEl("path", { d: g.d, class: "ar" + (ghost ? " ghost" : "") }, grp);
        if (play) draw(p, { dur: 420 });
      }
      const h = svgEl("path", { d: head, class: "ah" + (ghost ? " ghost" : "") }, grp);
      if (play) h.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: 336, fill: "both" });
      if (ar.label) {
        const l = document.createElement("span"); l.className = "alab" + (ghost ? " ghost" : ""); l.dataset.arrow = ar.id;
        l.innerHTML = (ghost || ar.by === "agent" ? `<span class="drv"><i></i>파생</span>` : "") + esc(ar.label);
        world.append(l);
        const key = l.className + l.innerHTML;
        let sz = labelSize.get(key); if (!sz) { sz = { w: l.offsetWidth, h: l.offsetHeight }; labelSize.set(key, sz); }
        const c = labelSpot(g, sz.w, sz.h, avoid);
        l.style.left = c.x + "px"; l.style.top = c.y + "px";
        avoid.push({ x: c.x - sz.w / 2, y: c.y - sz.h / 2, w: sz.w, h: sz.h });
        if (play) anim(l, [{ opacity: 0, transform: "translate(-50%,-50%) scale(.9)" }, { opacity: 1, transform: "translate(-50%,-50%)" }], { dur: 240, delay: 340, ease: E.snap });
      }
    }
  }
  function drawArrowsLive() {
    $$(".bitem", world).forEach(e => { if (e.dataset.id && e.getAnimations().length) { const mx = new DOMMatrixReadOnly(getComputedStyle(e).transform); live.set(e, { x: mx.m41, y: mx.m42 }); } });
    drawArrows(); $$(".bitem", world).forEach(e => live.delete(e));
  }

  // ---------- drag physics (M2 vocabulary) ----------
  function freeSlots(exceptId: string | null = null): Slot[] {
    const out: Slot[] = [];
    for (const f of board().frames) f.slots.forEach((s, i) => {
      const sx = f.x + s[0], sy = f.y + s[1];
      if (!board().items.some(it => it.id !== exceptId && Math.abs(it.x - sx) < 4 && Math.abs(it.y - sy) < 4))
        out.push({ frameId: f.id, title: f.title, x: sx, y: sy, el: $(`.frame[data-frame="${f.id}"] .slot[data-slot="${i}"]`, world) });
    });
    return out;
  }
  function nod(frameId: string, delay = 120) {
    const ft = $(`.frame[data-frame="${frameId}"] .ftitle`, world);
    if (ft && !reduced()) ft.animate([{ transform: "rotate(0)" }, { transform: "rotate(-5deg)" }, { transform: "rotate(0)" }], { duration: 420, delay, easing: E.snap });
  }
  function dragItem(el: HTMLElement, e: PointerEvent, onEnd: () => void) {
    const it = itemById(el.dataset.id ?? ""); if (!it || it.pending) return;
    el.classList.add("lifted"); el.style.zIndex = "20";
    const start = toWorld(e.clientX, e.clientY), ox = start.x - it.x, oy = start.y - it.y;
    const st = { x: it.x, y: it.y, lastX: e.clientX, lastT: performance.now(), tilt: 0, tgt: 0, scale: 1, hot: null as Slot | null, moved: false };
    const isCard = it.type === "card" || it.type === "note";
    let raf = 0, running = true;
    const guide = $(".guide", world) ?? (() => { const g = document.createElement("div"); g.className = "guide"; world.append(g); return g; })();
    const slots = freeSlots(it.id);
    const tick = () => {
      if (!running) return;
      st.scale = lerp(st.scale, reduced() ? 1 : 1.04, 0.35); st.tgt *= 0.86; st.tilt = lerp(st.tilt, reduced() ? 0 : st.tgt, 0.2);
      let px = st.x, py = st.y;
      st.hot = null;
      if (isCard) {
        // magnet: within 72px of a free slot, pulled by (1−d/72)²·0.85
        let best: { s: Slot; d: number } | null = null;
        for (const s of slots) { const d = Math.hypot(s.x - st.x, s.y - st.y); if (d < 72 && (!best || d < best.d)) best = { s, d }; }
        slots.forEach(s => s.el?.classList.toggle("hot", best?.s === s));
        if (best) { const k = (1 - best.d / 72) ** 2 * 0.85; px = lerp(st.x, best.s.x, k); py = lerp(st.y, best.s.y, k); st.hot = best.s; }
      }
      let gx: number | null = null;
      for (const o2 of board().items) if (o2.id !== it.id && Math.abs(o2.x - px) < 6) gx = o2.x;
      if (gx !== null && !st.hot) { px = gx; guide.style.cssText = `left:${gx}px;top:${py - 200}px;height:600px;opacity:.6`; } else guide.style.opacity = "0";
      live.set(el, { x: px, y: py });
      el.style.transform = `translate(${px}px, ${py}px) rotate(${st.tilt}deg) scale(${st.scale})`;
      drawArrows();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const move = (ev: PointerEvent) => {
      const w = toWorld(ev.clientX, ev.clientY); st.x = w.x - ox; st.y = w.y - oy; st.moved = true;
      const now = performance.now(), dt = Math.max(8, now - st.lastT), vx = (ev.clientX - st.lastX) / dt * 16;
      st.tgt = clamp(vx * 0.3, -6, 6); st.lastX = ev.clientX; st.lastT = now;
    };
    const up = () => {
      running = false; cancelAnimationFrame(raf);
      removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
      guide.style.opacity = "0"; slots.forEach(s => s.el?.classList.remove("hot"));
      const from = live.get(el) ?? { x: st.x, y: st.y }; live.delete(el);
      let tx: number, ty: number, easing: string, dur: number;
      if (st.hot) { tx = st.hot.x; ty = st.hot.y; easing = E.snap; dur = M.snap; nod(st.hot.frameId); }
      else { tx = Math.round(from.x / 8) * 8; ty = Math.round(from.y / 8) * 8; easing = E.settle; dur = M.settle; }
      el.style.transform = `translate(${tx}px, ${ty}px)`;
      el.classList.remove("lifted"); el.style.zIndex = "";
      if (st.moved && (it.x !== tx || it.y !== ty)) apply({ op: "move", id: it.id, x: tx, y: ty });
      if (!reduced() && st.moved) {
        el.animate([{ transform: `translate(${from.x}px, ${from.y}px) rotate(${st.tilt}deg) scale(${st.scale})` }, { transform: `translate(${tx}px, ${ty}px)` }], { duration: dur, easing });
        const t0 = performance.now(); const fol = () => { drawArrowsLive(); if (performance.now() - t0 < dur) requestAnimationFrame(fol); }; requestAnimationFrame(fol);
      }
      drawArrows(); markSlots(); onEnd();
    };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  }

  // ---------- tray (drag a collected card in; FLIP gap; magnetic snap) ----------
  function renderTray() {
    if (isLive()) {
      // No collected items exist on the normal URL yet; recent notes are the student's own pages.
      must("#tray-list").innerHTML = `<p class="a-note">${esc(app.reason("inbox"))}</p>`;
      const pages = Object.values(app.m().notes.pages).slice(0, 3);
      must("#tray-notes").innerHTML = pages.length ? pages.map(p => `<a class="titem" href="#notes" data-note="${esc(p.id)}"><div class="t-top"><span class="tag k-review">노트</span><span class="t-cap">${esc(p.course.name)}</span></div><b>${esc(p.title)}</b></a>`).join("")
        : `<p class="a-note">아직 노트가 없어요</p>`;
      return;
    }
    must("#tray-list").innerHTML = board().tray.map(({ item: it, placed, sentFromToday }) => `<div class="titem ${placed ? "placed" : ""}" data-tray="${it.id}" tabindex="0" aria-label="${esc(it.title)} — 보드로 끌기">
      <div class="t-top"><span class="tag ${kindClass(it.kind)}">${it.kind}</span><span class="t-cap">${esc(app.course(it.courseId).name)}</span>${sentFromToday && !placed ? `<span class="tag agent" style="margin-left:auto">오늘에서 보냄</span>` : ""}</div>
      <b>${esc(it.title)}</b><p class="src">원문 · ${esc(it.source.label)}</p></div>`).join("");
  }
  function trayDrag(ti: HTMLElement, e: PointerEvent) {
    const id = ti.dataset.tray ?? "", entry = board().tray.find(x => x.item.id === id);
    if (!entry || entry.placed) return;
    e.preventDefault();
    const src = entry.item, r = ti.getBoundingClientRect();
    const card: BoardItemView = { id: `c-${id}-${Date.now().toString(36)}`, type: "card", x: 0, y: 0, kind: src.kind, courseId: src.courseId, title: src.title, body: src.summary,
      sourceId: src.sourceId, sourceLabel: "원문 · " + src.source.label, timecode: src.source.timecode, from: id, by: "student", pending: null, movedFrom: null };
    const ghost = document.createElement("div"); ghost.className = "ghost-drag";
    ghost.innerHTML = `<div class="bitem bcard" style="position:static">${cardInner(card)}</div>`;
    root().append(ghost);
    const offX = e.clientX - r.left, offY = e.clientY - r.top;
    let tilt = 0, tgt = 0, lx = e.clientX, lt = performance.now(), sc = 1, cx = e.clientX, cy = e.clientY, raf = 0, on = true, hot: Slot | null = null, g = { x: cx, y: cy };
    const sibs = $$(".titem", must("#tray")).filter(x => x !== ti);
    void flip(sibs, () => { ti.style.display = "none"; }, { dur: 280 });
    const slots = freeSlots();
    const tick = () => {
      if (!on) return;
      sc = lerp(sc, 1.04, 0.35); tgt *= 0.86; tilt = lerp(tilt, reduced() ? 0 : tgt, 0.2);
      let gx = cx - offX * B.z, gy = cy - offY * B.z;
      const cr = canvas.getBoundingClientRect();
      hot = null;
      if (cx > cr.left && cy > cr.top) {
        const w = toWorld(gx, gy); let best: { s: Slot; d: number } | null = null;
        for (const s of slots) { const d = Math.hypot(s.x - w.x, s.y - w.y); if (d < 72 && (!best || d < best.d)) best = { s, d }; }
        slots.forEach(s => s.el?.classList.toggle("hot", best?.s === s));
        if (best) { const k = (1 - best.d / 72) ** 2 * 0.85; gx = cr.left + B.x + lerp(w.x, best.s.x, k) * B.z; gy = cr.top + B.y + lerp(w.y, best.s.y, k) * B.z; hot = best.s; }
      }
      ghost.style.transform = `translate(${gx}px, ${gy}px) rotate(${tilt}deg) scale(${sc * B.z})`; ghost.style.transformOrigin = "0 0";
      g = { x: gx, y: gy };
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const move = (ev: PointerEvent) => { cx = ev.clientX; cy = ev.clientY; const now = performance.now(), dt = Math.max(8, now - lt); tgt = clamp((ev.clientX - lx) / dt * 16 * 0.3, -6, 6); lx = ev.clientX; lt = now; };
    const up = async () => {
      on = false; cancelAnimationFrame(raf); removeEventListener("pointermove", move); removeEventListener("pointerup", up);
      slots.forEach(s => s.el?.classList.remove("hot"));
      const cr = canvas.getBoundingClientRect();
      if (cx < cr.left || cy < cr.top) {
        ti.style.display = ""; const tr = ti.getBoundingClientRect();
        await done(anim(ghost, [{ transform: ghost.style.transform }, { transform: `translate(${tr.left}px, ${tr.top}px) scale(${tr.width / 264})` }], { dur: 280, ease: E.io, fill: "forwards" }));
        ghost.remove(); void flip(sibs, () => {}); return;
      }
      const gi = ghost.querySelector<HTMLElement>(".inner"), cw = gi?.offsetWidth ?? 240, ch = gi?.offsetHeight ?? 180;
      const w = hot ? { x: hot.x, y: hot.y } : (() => { const p = toWorld(g.x, g.y); return freeSpot(Math.round(p.x / 8) * 8, Math.round(p.y / 8) * 8, cw, ch); })();
      const { pending: _p, movedFrom: _m, ...item } = { ...card, x: w.x, y: w.y };
      apply({ op: "add-item", item });
      render();
      const el = elOf(item.id);
      const fromT = `translate(${(g.x - cr.left - B.x) / B.z}px, ${(g.y - cr.top - B.y) / B.z}px) rotate(${tilt}deg) scale(1.04)`;
      ghost.remove();
      if (el) anim(el, [{ transform: fromT }, { transform: `translate(${w.x}px, ${w.y}px)` }], { dur: hot ? M.snap : M.settle, ease: hot ? E.snap : E.settle, fill: "none" });
      if (hot) nod(hot.frameId, 140);
      const undo = () => { ctx.actions.board.apply({ op: "remove", ids: [item.id] }); };
      toast(`<span class="ok">${icon("check")}</span>${hot ? "‘" + esc(hot.title) + "’ 칸에 붙였어요" : "보드에 올렸어요"} · 원문 줄도 같이 왔어요`, { undo });
    };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  }

  // ---------- selection + tools ----------
  function select(ids: string[], add = false) {
    if (!add) B.sel.clear(); ids.forEach(i => B.sel.add(i));
    $$(".bitem[data-id]", world).forEach(e => e.classList.toggle("sel", B.sel.has(e.dataset.id ?? "")));
    showSelbar();
  }
  function showSelbar() {
    $$(".selbar", canvas).forEach(s => s.remove());
    if (!B.sel.size) return;
    const rs = [...B.sel].map(elOf).filter((e): e is HTMLElement => !!e).map(e => e.getBoundingClientRect());
    if (!rs.length) return;
    const cr = canvas.getBoundingClientRect();
    const bar = document.createElement("div"); bar.className = "selbar";
    bar.style.left = Math.max(8, Math.min(...rs.map(r => r.left)) - cr.left) + "px"; bar.style.top = Math.max(64, Math.min(...rs.map(r => r.top)) - cr.top - 48) + "px";
    // Live: no agent asks (not connected); colour is the student's own edit and stays.
    bar.innerHTML = isLive() ? `<button type="button" data-sa="quiz">퀴즈</button><button type="button" data-sa="color">색</button>`
      : `<button type="button" class="ag" data-sa="ask"><span class="orb" style="width:12px;height:12px"></span>에이전트에게 묻기</button><button type="button" data-sa="sum">요약</button><button type="button" data-sa="link">연결 찾기</button><button type="button" data-sa="group">주제별 묶기</button><button type="button" data-sa="note">노트로 만들기</button><button type="button" data-sa="quiz">퀴즈</button><button type="button" data-sa="date">날짜 제안</button><button type="button" data-sa="color">색</button>`;
    canvas.append(bar);
    anim(bar, [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { dur: 160 });
    bar.onclick = e => {
      const b = closest(e, "[data-sa]"); if (!b) return;
      const sa = b.dataset.sa;
      if (sa === "link" || sa === "group") void arrange();
      else if (sa === "quiz") void quizDrop();
      else if (sa === "color") {
        const cs = ["lemon", "mint", "rose", "sky", "lilac", "peach"] as const;
        for (const id of B.sel) { const it = itemById(id); if (it?.type === "sticky") apply({ op: "update-item", id, color: cs[(cs.indexOf(it.color) + 1) % cs.length] }); }
        render();
      } else if (sa === "note") toast(`${icon("note")}선택한 ${B.sel.size}개로 노트 초안을 만들게요 · 노트에서 확인`);
      else app.shell.openCmd(sa === "sum" ? "선택한 카드 요약해 줘" : sa === "date" ? "공부 날짜 제안해 줘" : "");
    };
  }
  function setTool(t: string) { B.tool = t; $$("#toolbar .tb").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.tool === t))); canvas.classList.toggle("tool-h", t === "h"); }
  let arrowFrom: string | null = null, space = false;
  // Two-finger pinch on touch screens: the world point under the starting midpoint stays under the fingers.
  // Tracked in the capture phase so a second finger stops the one-finger pan/drag before it starts.
  const touches = new Map<number, { x: number; y: number }>();
  let pinch: { d0: number; z0: number; wx: number; wy: number } | null = null, pinchSeen = false;
  canvas.addEventListener("pointerdown", e => {
    if (e.pointerType !== "touch") return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size !== 2) return;
    const [a, b] = [...touches.values()] as [{ x: number; y: number }, { x: number; y: number }];
    const w = toWorld((a.x + b.x) / 2, (a.y + b.y) / 2);
    pinch = { d0: Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)), z0: B.z, wx: w.x, wy: w.y }; pinchSeen = true;
    $$(".selbar", canvas).forEach(s => s.remove());
  }, true);
  canvas.addEventListener("pointermove", e => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!pinch || touches.size < 2) return;
    const [a, b] = [...touches.values()] as [{ x: number; y: number }, { x: number; y: number }], r = canvas.getBoundingClientRect();
    B.z = clamp(pinch.z0 * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d0, 0.3, 2);
    B.x = (a.x + b.x) / 2 - r.left - pinch.wx * B.z; B.y = (a.y + b.y) / 2 - r.top - pinch.wy * B.z; applyView(); drawArrows();
  }, true);
  const touchEnd = (e: PointerEvent) => { if (!touches.delete(e.pointerId)) return; if (touches.size < 2) pinch = null; if (!touches.size) pinchSeen = false; };
  life.on(window, "pointerup", touchEnd, true); life.on(window, "pointercancel", touchEnd, true);
  canvas.addEventListener("pointerdown", e => {
    if (touches.size > 1) return; // second finger: pinch, not a pan or a drag
    if (closest(e, ".src-btn")) return;
    if (e.button === 1 || B.tool === "h" || space || (e.pointerType === "touch" && !closest(e, ".bitem[data-id]"))) { pan(e); return; }
    if (B.running) B.running.yieldNow();
    if (closest(e, ".toolbar, .b-top, .review, .selbar, .b-think")) return;
    const itEl = closest(e, ".bitem[data-id]");
    if (B.tool === "s" || B.tool === "t") { if (!itEl) { addSticky(toWorld(e.clientX, e.clientY), B.tool === "t"); setTool("v"); } return; }
    if (B.tool === "f") {
      if (!itEl) { const w = toWorld(e.clientX, e.clientY); apply({ op: "add-frame", frame: { id: "f" + Date.now().toString(36), x: Math.round(w.x / 8) * 8, y: Math.round(w.y / 8) * 8, w: 320, h: 240, title: "새 프레임", sub: "", slots: [], by: "student" } }); render(); setTool("v"); }
      return;
    }
    if (B.tool === "a") {
      if (!itEl) return;
      const id = itEl.dataset.id ?? "";
      if (!arrowFrom) { arrowFrom = id; select([id]); }
      else if (arrowFrom !== id) {
        const ar = { id: "a" + Date.now().toString(36), from: arrowFrom, to: id, label: "", sourceId: null, by: "student" as const };
        apply({ op: "connect", arrow: ar }); drawArrows([ar.id]); arrowFrom = null; select([]); setTool("v");
      }
      return;
    }
    if (itEl) {
      if (itEl.querySelector('[contenteditable="true"]')) return;
      if (!B.sel.has(itEl.dataset.id ?? "") || e.shiftKey) select([itEl.dataset.id ?? ""], e.shiftKey);
      $$(".selbar", canvas).forEach(s => s.remove());
      dragItem(itEl, e, showSelbar);
      return;
    }
    marquee(e);
  });
  canvas.addEventListener("click", e => { const s = closest(e, ".src-btn"); if (s?.dataset.src) ctx.actions.openSource({ sourceId: s.dataset.src }); });
  canvas.addEventListener("dblclick", e => {
    const s = closest(e, ".sticky");
    if (!s) { if (!closest(e, ".bitem")) addSticky(toWorld(e.clientX, e.clientY)); return; }
    editSticky(s);
  });
  function editSticky(s: HTMLElement) {
    const inner = $(".inner", s), id = s.dataset.id ?? "";
    if (!inner || itemById(id)?.pending) return;
    inner.contentEditable = "true"; $(".by", inner)?.remove(); inner.focus();
    const sel = document.getSelection(); sel?.selectAllChildren(inner); sel?.collapseToEnd();
    inner.onblur = () => { inner.contentEditable = "false"; apply({ op: "update-item", id, text: (inner.textContent ?? "").trim() || "메모" }); render(); };
  }
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) zoomAt(B.z * Math.exp(-e.deltaY * 0.0022), e.clientX, e.clientY);
    else { B.x -= e.deltaX; B.y -= e.deltaY; applyView(); }
    $$(".selbar", canvas).forEach(s => s.remove());
  }, { passive: false });
  const centre = () => { const r = canvas.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] as const; };
  must("#z-in").onclick = () => zoomAt(B.z * 1.2, ...centre());
  must("#z-out").onclick = () => zoomAt(B.z / 1.2, ...centre());
  must("#z-fit").onclick = () => fit();
  must("#toolbar").addEventListener("click", e => { const b = closest(e, ".tb"); if (b?.dataset.tool) setTool(b.dataset.tool); });
  must("#arrange").onclick = () => void arrange();
  must("#tray").addEventListener("pointerdown", e => { const ti = closest(e, ".titem[data-tray]"); if (ti) trayDrag(ti, e); });
  const bview = must("#bview"), tog = (on: boolean) => { bview.classList.toggle("tray-off", innerWidth > 760 && !on); bview.classList.toggle("tray-open", innerWidth <= 760 && on); };
  must("#tray-close").onclick = () => tog(false);
  must("#tray-open").onclick = () => tog(innerWidth <= 760 ? !bview.classList.contains("tray-open") : bview.classList.contains("tray-off"));
  life.on(window, "keydown", (e: KeyboardEvent) => {
    if (app.view !== "board") return;
    const t = e.target instanceof Element ? e.target : null;
    if (e.key === " " && !t?.closest("[contenteditable='true'], input, textarea, dialog, .lms-switcher")) { space = true; canvas.classList.add("panning"); if (t === canvas || t === document.body) e.preventDefault(); }
  });
  life.on(window, "keyup", (e: KeyboardEvent) => { if (e.key === " ") { space = false; canvas.classList.remove("panning"); } });
  life.on(window, "keydown", (e: KeyboardEvent) => {
    if (app.view !== "board") return;
    const t = e.target instanceof Element ? e.target : null;
    if (t?.closest("[contenteditable='true'], input, textarea, select, dialog, .lms-switcher")) return;
    const k = e.key.toLowerCase(), p = pendingProposal();
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); void arrange(); return; }
    if ((e.metaKey || e.ctrlKey) && (k === "=" || k === "+")) { e.preventDefault(); zoomAt(B.z * 1.2, ...centre()); return; }
    if ((e.metaKey || e.ctrlKey) && k === "-") { e.preventDefault(); zoomAt(B.z / 1.2, ...centre()); return; }
    if ((e.metaKey || e.ctrlKey) && k === "z") { e.preventDefault(); undo(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // While the agent is still placing its proposal a key is the student taking over: it stops the agent and nothing
    // else, so the review bar comes up and the next key decides.
    if (B.running && (e.key === "Enter" || e.key === "Escape")) { e.preventDefault(); B.running.yieldNow(); return; }
    // ↵ accepts the whole proposal only from the board itself. On a focused control (되돌리기, 하나씩, a card, a tool)
    // Enter belongs to that control: accepting there would apply what the student was about to refuse.
    const onControl = !!t && t !== canvas && !!t.closest("button, a[href], summary, [role='button'], [role='checkbox'], [tabindex]:not(#canvas)");
    if (p && e.key === "Enter" && !onControl) { e.preventDefault(); acceptAll(p); return; }
    if (p && e.key === "Escape") { e.preventDefault(); void rejectAll(p); return; }
    if (e.key === "Escape") { select([]); arrowFrom = null; setTool("v"); return; }
    if ("vhstaf".includes(k) && k.length === 1) { setTool(k); return; }
    if (k === "1") { fit(); return; }
    if (k === "2" && B.sel.size) { fit([...B.sel]); return; }
    if ((e.key === "Delete" || e.key === "Backspace") && B.sel.size) {
      const ids = [...B.sel], inv = apply({ op: "remove", ids });
      select([]); render();
      toast(`${ids.length}개를 지웠어요`, { undo: () => { if (inv) ctx.actions.board.apply(inv); } });
    }
  });
  function undo() {
    const u = takeUndo(); if (u) { u(); return; }
    const inv = B.history.pop(); if (inv) { app.act("board", () => ctx.actions.board.apply(inv)); render(); }
  }
  function pan(e: PointerEvent) {
    const x0 = e.clientX, y0 = e.clientY, bx = B.x, by = B.y; canvas.classList.add("panning");
    try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    // once a pinch has started, the remaining finger does not resume this pan (it would jump to the old baseline)
    const move = (ev: PointerEvent) => { if (pinchSeen) return; B.x = bx + ev.clientX - x0; B.y = by + ev.clientY - y0; applyView(); };
    const up = () => { canvas.removeEventListener("pointermove", move); canvas.removeEventListener("pointerup", up); if (!space) canvas.classList.remove("panning"); };
    canvas.addEventListener("pointermove", move); canvas.addEventListener("pointerup", up);
  }
  function marquee(e: PointerEvent) {
    const cr = canvas.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY; let mq: HTMLElement | null = null;
    const move = (ev: PointerEvent) => {
      if (!mq && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 4) { mq = document.createElement("div"); mq.className = "marquee"; canvas.append(mq); }
      if (!mq) return;
      const l = Math.min(x0, ev.clientX), t = Math.min(y0, ev.clientY), w = Math.abs(ev.clientX - x0), h = Math.abs(ev.clientY - y0);
      Object.assign(mq.style, { left: l - cr.left + "px", top: t - cr.top + "px", width: w + "px", height: h + "px" });
      select($$(".bitem[data-id]", world).filter(el => { const r = el.getBoundingClientRect(); return r.right > l && r.left < l + w && r.bottom > t && r.top < t + h; }).map(el => el.dataset.id ?? ""));
    };
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); if (mq) mq.remove(); else select([]); };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  }
  function addSticky(w: { x: number; y: number }, plain = false) {
    const id = "s" + Date.now().toString(36);
    const item = plain ? { id, type: "text" as const, x: Math.round(w.x / 8) * 8, y: Math.round(w.y / 8) * 8, text: "텍스트", by: "student" as const }
      : { id, type: "sticky" as const, x: Math.round(w.x / 8) * 8, y: Math.round(w.y / 8) * 8, color: "lemon" as const, rot: Math.round((Math.random() * 4 - 2) * 10) / 10, text: "메모", by: "student" as const };
    apply({ op: "add-item", item }); render();
    const el = elOf(id);
    const rot = item.type === "sticky" ? item.rot : 0;
    if (el) anim(el.firstElementChild, [{ transform: `rotate(${rot}deg) scale(.82)`, opacity: 0 }, { transform: `rotate(${rot}deg) scale(1)`, opacity: 1 }], { dur: M.snap, ease: E.snap });
    setTimeout(() => { const s = elOf(id); if (s) editSticky(s); }, 30);
  }

  // ---------- M3: the agent arranges (one proposal, decided in core) ----------
  async function arrange() {
    if (B.running) return;
    if (isLive()) { agentOff(); return; }
    if (pendingProposal()) { toast(`${icon("check")}먼저 지금 제안을 수락하거나 되돌려 주세요`); return; }
    if (app.view !== "board") { app.go("board"); await sleep(520); }
    select([]);
    const before = new Map(board().items.map(i => [i.id, { x: i.x, y: i.y }]));
    const p = app.act("board", () => ctx.actions.agent.propose({ kind: "board-arrange" }));
    if (!p) { toast(`${icon("check")}지금은 정리할 게 없어요 · 이미 정리했거나 카드가 옮겨졌어요`); return; }
    const pill = thinkPill(must("#b-think"), "보드 읽는 중");
    const cursor = new AgentCursor(world, (canvas.clientWidth - B.x) / B.z + 40, -B.y / B.z + 40);
    cursor.show();
    // The student's press wins at once (JUDGING: 학생이 누르면 즉시 양보한다). The cursor freezes where it was caught,
    // every pause resolves, the in-flight reveals jump to their end and the rest of the proposal lands on its spot
    // without being carried. Nothing is accepted: the same proposal waits for 모두 수락 / 하나씩 / 되돌리기.
    let yielded = false, wake: (() => void) | null = null;
    const flights = new Set<Animation>();
    const track = (a: Animation | null) => { if (a) { flights.add(a); void done(a).then(() => flights.delete(a)); } return a; };
    const pause = (ms: number) => yielded || reduced() || !ms ? Promise.resolve()
      : new Promise<void>(r => { const id = setTimeout(() => { wake = null; r(); }, ms); wake = () => { clearTimeout(id); wake = null; r(); }; });
    B.running = { yieldNow() {
      if (yielded) return;
      yielded = true; cursor.stop(); wake?.();
      for (const a of flights) { try { a.finish(); } catch { /* infinite or gone */ } }
      pill.set("손대셨네요 · 멈추고 제안만 남겨요");
    } };
    // draw the projected board but keep moved cards where they were; the cursor carries them
    render(); hideReview(true);
    for (const [id, pos] of before) { const el = elOf(id); if (el && (itemById(id)?.x !== pos.x || itemById(id)?.y !== pos.y)) { el.style.transform = `translate(${pos.x}px, ${pos.y}px)`; live.set(el, pos); } }
    const newFrames = p.steps.flatMap(s => s.op.op === "add-frame" ? [s.op.frame.id] : []);
    const newArrows = p.steps.flatMap(s => s.op.op === "connect" ? [s.op.arrow.id] : []);
    const newItems = p.steps.flatMap(s => s.op.op === "add-item" ? [s.op.item.id] : []);
    newFrames.forEach(id => { const f = $(`.frame[data-frame="${id}"]`, world); if (f) f.style.visibility = "hidden"; });
    newItems.forEach(id => { const e = elOf(id); if (e) e.style.visibility = "hidden"; });
    svg.style.visibility = "hidden"; $$(".alab", world).forEach(l => (l.style.visibility = "hidden"));
    const showFrames = (play: boolean) => newFrames.forEach(fid => {
      const fe = $(`.frame[data-frame="${fid}"]`, world); if (!fe || !fe.style.visibility) return;
      fe.style.visibility = "";
      if (!play) return;
      track(anim($(".inner", fe), [{ clipPath: "inset(0 100% 100% 0 round 18px)" }, { clipPath: "inset(0 0 0 0 round 18px)" }], { dur: 420 }));
      track(anim($(".ftitle", fe), [{ opacity: 0, transform: "scale(.82)" }, { opacity: 1, transform: "none" }], { dur: M.snap, ease: E.snap, delay: 200 }));
    });
    /** A move's card on its proposed spot (idempotent: the loop and the yield path both call it). */
    const land = (id: string, x: number, y: number, settle: boolean) => {
      const el = elOf(id); if (!el) return;
      el.getAnimations().forEach(a => a.cancel());
      el.style.transform = `translate(${x}px, ${y}px)`; live.delete(el); el.classList.remove("lifted");
      if (settle && !reduced()) track(anim(el, [{ transform: `translate(${x}px, ${y}px) scale(1.03)` }, { transform: `translate(${x}px, ${y}px)` }], { dur: M.settle, ease: E.settle, fill: "none" }));
    };
    await pause(240);
    const moves = p.steps.flatMap(s => s.op.op === "move" && "x" in s.op && s.from ? [{ id: s.op.id, x: s.op.x, y: s.op.y, from: s.from }] : []);
    if (!yielded) pill.set(`묶는 중 · ${moves.length}개 옮길게요`);
    for (const [i, mv] of moves.entries()) {
      if (yielded) break;
      const el = elOf(mv.id); if (!el) continue;
      const w = (el.firstElementChild as HTMLElement | null)?.offsetWidth ?? 200;
      await cursor.moveTo(mv.from.x + w - 8, mv.from.y + 18, null, 0.6);
      if (yielded) break;
      cursor.click();
      if (i === moves.length - 1) showFrames(true);
      if (!reduced()) await done(track(el.animate([{ transform: `translate(${mv.from.x}px, ${mv.from.y}px)` }, { transform: `translate(${mv.from.x}px, ${mv.from.y}px) scale(1.03)` }], { duration: 70, fill: "forwards" })));
      if (yielded) break;
      el.classList.add("lifted");
      await cursor.moveTo(mv.x + w - 8, mv.y + 18, { el, ox: -(w - 8), oy: -18, r0: 0, r1: 0 }, 0.85);
      land(mv.id, mv.x, mv.y, !yielded);
      markSlots();
      await pause(40);
    }
    // Whatever the cursor did not carry (all of it after a press) lands now, still as a ghost proposal.
    for (const mv of moves) { const el = elOf(mv.id); if (el && el.style.transform !== `translate(${mv.x}px, ${mv.y}px)`) land(mv.id, mv.x, mv.y, false); }
    markSlots(); showFrames(false);
    if (!yielded) {
      pill.set("연결 긋는 중");
      const target = board().frames.find(f => f.slots.length);
      if (target) await cursor.moveTo(target.x + 120, target.y + 200, null, 0.6);
    }
    svg.style.visibility = ""; drawArrows(yielded ? [] : newArrows);
    await pause(380);
    for (const id of newItems) {
      const gel = elOf(id); if (!gel) continue;
      gel.style.visibility = "";
      const it = itemById(id), rot = it?.type === "sticky" ? it.rot : 0;
      if (!yielded) track(anim(gel.firstElementChild, [{ transform: `rotate(${rot}deg) scale(.82)`, opacity: 0 }, { transform: `rotate(${rot}deg) scale(1)`, opacity: 1 }], { dur: M.snap, ease: E.snap }));
    }
    await pause(200);
    void (yielded ? cursor.vanish() : cursor.hide());
    // still a proposal: nothing is done until the student accepts it (BA10 wording)
    pill.done(`제안 준비됨 · ${moves.length}개 이동, 화살표 ${newArrows.length} — 확인을 기다려요`);
    B.running = null;
    // A key pressed during the run only yields, so the proposal is still pending here; re-read it from core anyway.
    const cur = pendingProposal(); if (cur) showReview(cur);
    life.timeout(() => void pill.close(), 2600);
    app.log("보드 정리 제안 · " + p.summary);
  }
  function showReview(p: ProposalView | undefined) {
    if (!p) return;
    const existing = $(".review", canvas);
    // Message and actions are two groups: one row on desktop, two rows on phones (the actions then share the full
    // width, so all three stay on screen down to 320px).
    const html = `<span class="rv-msg"><span class="orb"></span><span>에이전트 제안 · ${esc(p.summary)}${p.accepted ? ` · 수락 ${p.accepted}` : ""}</span></span><span class="rv-acts"><button class="btn btn-lime btn-sm" type="button" data-r="all">모두 수락 <kbd>↵</kbd></button><button class="btn btn-ghost btn-sm" type="button" data-r="one">하나씩</button><button class="btn btn-ghost btn-sm" type="button" data-r="no">되돌리기 <kbd>Esc</kbd></button></span>`;
    if (existing) { existing.innerHTML = html; existing.dataset.p = p.id; return; }
    const bar = document.createElement("div"); bar.className = "review"; bar.setAttribute("role", "region"); bar.setAttribute("aria-label", "에이전트 제안 검토"); bar.dataset.p = p.id;
    bar.innerHTML = html;
    canvas.append(bar);
    // `translate`, not `transform`: the bar's centring transform (desktop) or its full-width placement (phone) stays CSS's.
    anim(bar, [{ opacity: 0, translate: "0 8px" }, { opacity: 1, translate: "0 0" }], { dur: 280, ease: E.sheet });
    bar.onclick = e => {
      const b = closest(e, "[data-r]"), cur = app.m().proposals.find(x => x.id === bar.dataset.p); if (!b || !cur) return;
      if (b.dataset.r === "all") acceptAll(cur); else if (b.dataset.r === "no") void rejectAll(cur); else acceptOne(cur);
    };
  }
  function hideReview(instant = false) {
    $$(".review", canvas).forEach(r => { if (instant || reduced()) r.remove(); else void done(anim(r, [{ opacity: 1 }, { opacity: 0 }], { dur: 160 })).then(() => r.remove()); });
  }
  function acceptAll(p: ProposalView) {
    app.act("board", () => ctx.actions.agent.accept(p.id));
    render(); hideReview();
    const turn = p.turn;
    toast(`<span class="ok">${icon("check")}</span>수락했어요 · 한 번에 되돌릴 수 있어요`, { undo: () => { const els = $$(".bitem[data-id]", world); void flip(els, () => { app.act("board", () => ctx.actions.agent.undo(turn)); render(); }, { dur: 350, stagger: 30 }); } });
  }
  function acceptOne(p: ProposalView) {
    const step = p.steps.find(s => s.status === "pending"); if (!step) return;
    app.act("board", () => ctx.actions.agent.accept(p.id, step.id));
    render();
    const left = app.m().proposals.find(x => x.id === p.id)?.pending ?? 0;
    toast(`<span class="ok">${icon("check")}</span>${esc(step.label)} · 수락${left ? ` · 남은 제안 ${left}개는 그대로` : ""}`);
  }
  async function rejectAll(p: ProposalView) {
    const els = $$(".bitem[data-id]", world);
    await flip(els, () => { app.act("board", () => ctx.actions.agent.reject(p.id)); render(); }, { dur: 350, stagger: 30 });
    hideReview();
    toast(`${icon("undo")}남은 제안을 모두 되돌렸어요 · 보드는 원래대로`);
  }
  // M7 follow-through: three agent cards drop in as one proposal (60ms apart)
  async function quizDrop() {
    if (isLive()) { agentOff(); return; }
    if (pendingProposal()) { toast(`${icon("check")}먼저 지금 제안을 수락하거나 되돌려 주세요`); return; }
    if (app.view !== "board") { app.go("board"); await sleep(560); }
    const p = app.act("board", () => ctx.actions.agent.propose({ kind: "board-quiz" }));
    if (!p) return;
    render();
    p.steps.forEach((s, i) => {
      if (s.op.op !== "add-item") return;
      const it = s.op.item, el = elOf(it.id);
      if (el) anim(el, [{ transform: `translate(${it.x}px, ${it.y - 30}px) rotate(${[-2, 1.6, -1.2][i] ?? 0}deg)`, opacity: 0, offset: 0 }, { opacity: 1, offset: 0.22 }, { transform: `translate(${it.x}px, ${it.y}px)`, opacity: 1 }], { dur: M.settle, delay: i * 60, ease: E.settle, fill: "backwards" });
    });
    life.timeout(() => fit(), 260);
    app.log("연습문제 카드 제안 · " + p.summary);
  }

  let shown = false;
  app.board = {
    arrange, quizDrop,
    onShow() {
      render();
      if (!B.fitted) { B.fitted = true; requestAnimationFrame(fitNow); }
      document.fonts?.load("23px 'Nelna_Yesam-Rg'", "메모").then(() => drawArrows(), () => {});
      requestAnimationFrame(() => drawArrows());
      shown = true;
    },
    onChange(_m: ViewModel, c: Change) {
      if (!shown || app.view !== "board" || B.running) return;
      if (app.origin === "board") { paintHead(); renderTray(); return; }
      if (c.scopes.some(s => s === "board" || s === "inbox" || s === "agent" || s === "review" || s === "run")) render();
    },
  };
}
