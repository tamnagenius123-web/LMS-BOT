import { bindBoardQuiz } from "../../board-quiz.js";
// 보드 — the dotted whiteboard: frames (with magnetic empty slots), LMS cards with a locked 원문 line, felt-pen
// stickies (Heejoy 600 = student, 300 = agent proposal), hand-drawn arrows, and the agent's orb cursor that
// arranges and links as ghost suggestions (모두 수락 ↵ / 하나씩 / 거절 Esc / 턴 되돌리기). Ported from trial D
// js/board.js. The board itself lives in ctx.model.board; every edit is ctx.actions.board.apply (its inverse
// goes on this view's own ⌘Z stack) and every agent step is ctx.actions.agent.*.
import type { BoardItem, BoardItemView, BoardOp, BoardView, ProposalView, Swatch, ViewModel } from "../../core/types.js";
import type { AppD, ViewMod } from "./app.js";
import {
  $, $$, anim, cc, clamp, closest, distanceScale, done, draw, E, enterActivates, esc, h, icon, must, orb, reduced, svgEl, toast, wait,
} from "./kit.js";

type Rect = { x: number; y: number; w: number; h: number };
const CARD_W = 264, QUIZ_W = 240;
const COLORS: Swatch[] = ["lemon", "rose", "sky", "mint", "lilac", "peach"];

export function initBoard(app: AppD): ViewMod {
  const { ctx, life } = app;
  let host: HTMLElement, wb: HTMLElement, world: HTMLElement, links: SVGSVGElement;
  let cam = { x: 40, y: 20, z: 1 };
  let tool = "v";
  const sel = new Set<string>();
  const undo: BoardOp[][] = [];
  const landed = new Set<string>();
  let busy: { yield: boolean; anims: Animation[]; cursor: HTMLElement | null } | null = null;
  let spaceDown = false;
  let fitted = false;
  const m = () => app.m();
  const B = (): BoardView => m().board;

  // ---------- model access ----------
  const item = (id: string) => B().items.find(i => i.id === id);
  const frame = (id: string) => B().frames.find(f => f.id === id);
  const nodeOf = (id: string) => $<HTMLElement>(`[data-id="${CSS.escape(id)}"]`, world);
  function rect(id: string): Rect | null {
    const it = item(id) ?? frame(id);
    if (!it) return null;
    const e = nodeOf(id);
    const w = "w" in it ? it.w : e?.offsetWidth ?? CARD_W, hh = "h" in it ? it.h : e?.offsetHeight ?? 120;
    return { x: it.x, y: it.y, w, h: hh };
  }
  const pendingProposal = (): ProposalView | undefined => m().proposals.find(p => p.kind.startsWith("board") && p.pending > 0);
  function apply(ops: BoardOp[], label?: string) {
    const inv: BoardOp[] = [];
    app.act("board", () => { for (const op of ops) { const r = ctx.actions.board.apply(op); if (r) inv.unshift(r); } });
    if (inv.length) { undo.push(inv); if (undo.length > 40) undo.shift(); }
    if (label) toast(label, { action: "되돌리기", key: "⌘Z", onAction: doUndo });
  }
  function doUndo() {
    const ops = undo.pop();
    if (!ops) { const t = m().undo; if (t && t.inverses.some(i => i.target === "board")) { ctx.actions.agent.undo(t.turn); toast("에이전트 실행 하나를 통째로 되돌렸어요"); } return; }
    const before = new Map(B().items.map(i => [i.id, { x: i.x, y: i.y }]));
    app.act("board", () => { for (const op of ops) ctx.actions.board.apply(op); });
    reconcile();
    for (const it of B().items) {
      const a = before.get(it.id), e = nodeOf(it.id);
      if (a && e && (a.x !== it.x || a.y !== it.y)) anim(e, [{ translate: `${a.x - it.x}px ${a.y - it.y}px` }, { translate: "0 0" }], { duration: 280, easing: E.io, fill: "none" });
    }
  }

  // ---------- templates ----------
  const KINDS: Record<string, [string, string, string]> = {
    공지: ["notice", "공지", "note"], 휴강: ["notice", "휴강", "x"], 마감: ["notice", "마감", "clock"], 영상에서만: ["lecture", "영상에서만", "film"],
    강의: ["lecture", "강의 구간", "film"], 복습: ["lecture", "복습 초안", "note"], 퀴즈: ["quiz", "연습문제", "quiz"], 교재: ["material", "교재", "book"],
  };
  function itemHTML(it: BoardItemView): string {
    const ghost = it.pending ? " ghost" : "", moved = it.pending && it.movedFrom ? " ghost-moved" : "";
    const pos = `left:${it.x}px;top:${it.y}px`;
    if (it.type === "sticky") {
      const lines = it.text.split("\n").map(l => `<span class="ln">${esc(l) || "&nbsp;"}</span>`).join("");
      return `<div class="wsticky c-${it.color} ${it.by === "agent" ? "by-agent" : ""}${ghost}${moved}" data-id="${esc(it.id)}" style="${pos};width:${it.by === "agent" ? 210 : 190}px;min-height:140px;--rot:${it.rot}deg"><div class="ws-text t-sticky">${lines}</div>${it.by === "agent" ? `<span class="drv ${it.pending ? "ghost" : ""}">${orb()}${it.pending ? "제안" : "파생 · 확정"}</span>` : ""}</div>`;
    }
    if (it.type === "note") {
      const page = m().notes.pages[it.noteId], c = page ? page.course : app.live() ? undefined : app.course("ec");
      return `<div class="wcard wnote ${cc(c)}${ghost}${moved}" data-id="${esc(it.id)}" style="${pos};width:${CARD_W}px"><div class="wn-cover"></div><div class="wc-in"><span class="wc-k">${icon("note", "s")}노트<span class="sw"></span>${esc(c?.name ?? "과목 모름")}</span><b class="wc-title">${esc(it.title)}</b>${it.lines.map(l => `<span class="wc-body">${esc(l)}</span>`).join("")}<button type="button" class="lnk wn-open" data-open-note="${esc(it.noteId)}">노트 열기 ${icon("chev", "s")}</button></div></div>`;
    }
    if (it.type === "text") return `<div class="wtext${ghost}" data-id="${esc(it.id)}" style="${pos}"><span class="t-section">${esc(it.text)}</span></div>`;
    const c = app.course(it.courseId), k = KINDS[it.kind] ?? ["notice", it.kind, "note"];
    const w = k[0] === "quiz" ? QUIZ_W : CARD_W;
    const frameArt = it.timecode ? `<div class="wc-frame" aria-hidden="true"><svg viewBox="0 0 120 64"><path d="M14 10 V54 H110" /><path class="crv" d="M22 16 C40 30 64 44 104 50" /><path class="crv2" d="M30 12 C48 26 72 40 108 44" /></svg><span class="tcb">${icon("play", "s")}<span class="num">${esc(it.timecode)}</span></span></div>` : "";
    return `<div class="wcard ${cc(c)} k-${k[0]}${ghost}${moved}" data-id="${esc(it.id)}" style="${pos};width:${w}px">${frameArt}
      <div class="wc-in"><span class="wc-k">${icon(k[2], "s")}${esc(k[1])}<span class="sw"></span>${esc(c.name)}</span><b class="wc-title">${esc(it.title)}</b>${it.body ? `<span class="wc-body">${esc(it.body)}</span>` : ""}
      ${it.sourceLabel ? `<span class="src wc-src"><span class="src-k">원문</span><span class="wc-sl">${esc(it.sourceLabel.replace(/^(원문|근거) · /, ""))}</span>${it.sourceId ? ` <button type="button" data-src="${esc(it.sourceId)}">본문</button>` : ""}</span>` : ""}
      ${it.by === "agent" ? `<span class="drv ${it.pending ? "ghost" : ""}">${orb()}${it.pending ? "제안 · 근거 2" : "파생 · 확정"}</span>` : ""}</div></div>`;
  }
  function frameHTML(f: BoardView["frames"][number]): string {
    const slots = f.slots.map(([sx, sy], i) => `<span class="wf-slot" data-slot="${i}" style="left:${sx}px;top:${sy}px;width:${CARD_W}px">여기에 놓기</span>`).join("");
    return `<div class="wf${f.pending ? " ghost" : ""}" data-id="${esc(f.id)}" style="left:${f.x}px;top:${f.y}px;width:${f.w}px;height:${f.h}px">${slots}<div class="wf-t"><span class="t-section">${esc(f.title)}</span>${f.sub ? `<span class="wf-sub t-cap">${esc(f.sub)}</span>` : ""}<span class="wf-n num"></span>${f.by === "agent" ? `<span class="drv ${f.pending ? "ghost" : ""}">${orb()}${f.pending ? "제안" : "파생"}</span>` : ""}</div></div>`;
  }
  const sig = (x: object) => JSON.stringify(x, (k, v) => (k === "x" || k === "y" ? undefined : v));

  /** Diff the world against the model: unchanged nodes keep running animations; moved ones only update left/top. */
  function reconcile() {
    if (!world) return;
    const board = B();
    const want = new Map<string, { html: () => string; s: string; x: number; y: number; frame: boolean }>();
    for (const f of board.frames) want.set(f.id, { html: () => frameHTML(f), s: sig(f), x: f.x, y: f.y, frame: true });
    for (const it of board.items) want.set(it.id, { html: () => itemHTML(it), s: sig(it), x: it.x, y: it.y, frame: false });
    for (const el of $$<HTMLElement>("[data-id]", world)) if (!want.has(el.dataset.id ?? "") && !el.classList.contains("leaving")) el.remove();
    for (const [id, w] of want) {
      const el = nodeOf(id);
      if (el && el.dataset.sig === w.s) {
        if (!el.classList.contains("lifting")) { el.style.left = w.x + "px"; el.style.top = w.y + "px"; }
        continue;
      }
      const fresh = h(w.html()); fresh.dataset.sig = w.s;
      if (el) { if (el.classList.contains("sel")) fresh.classList.add("sel"); el.replaceWith(fresh); }
      else if (w.frame) world.insertBefore(fresh, links);
      else world.appendChild(fresh);
    }
    must("#d-wb-empty", host).hidden = board.items.length + board.frames.length > 0;
    // live: the student's own board; an empty one is said, not printed as '카드 0'
    must("#d-wb-count", host).textContent = app.live() && !board.items.length ? "비어 있음" : `카드 ${board.items.length}`;
    drawLinks();
    renderTray();
    renderReview();
    $$<HTMLElement>(".wf-slot", world).forEach(s => {
      const f = s.closest<HTMLElement>(".wf"), fr = f ? frame(f.dataset.id ?? "") : undefined, slot = fr?.slots[Number(s.dataset.slot)];
      s.hidden = !!fr && !!slot && board.items.some(i => Math.abs(i.x - (fr.x + slot[0])) < 24 && Math.abs(i.y - (fr.y + slot[1])) < 24);
    });
  }

  // ---------- arrows ----------
  function anchor(r: Rect, tx: number, ty: number): [number, number] {
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2, dx = tx - cx, dy = ty - cy;
    const s = Math.max(Math.abs(dx) / (r.w / 2 + 6), Math.abs(dy) / (r.h / 2 + 6)) || 1;
    return [cx + dx / s, cy + dy / s];
  }
  function linkPath(from: string, to: string, agent: boolean, live?: Map<string, Rect>) {
    const ra = live?.get(from) ?? rect(from), rb = live?.get(to) ?? rect(to);
    if (!ra || !rb) return null;
    const [x1, y1] = anchor(ra, rb.x + rb.w / 2, rb.y + rb.h / 2), [x2, y2] = anchor(rb, ra.x + ra.w / 2, ra.y + ra.h / 2);
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len, bend = Math.min(60, len * 0.18) * (agent ? -1 : 1);
    const c1: [number, number] = [x1 + dx * 0.3 + nx * bend, y1 + dy * 0.3 + ny * bend], c2: [number, number] = [x1 + dx * 0.7 + nx * bend, y1 + dy * 0.7 + ny * bend];
    return { d: `M${x1},${y1} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${x2},${y2}`, pts: [[x1, y1], c1, c2, [x2, y2]] as [number, number][], ra, rb };
  }
  /** Where a connector's label pill goes: on the curve if that spot is clear of every card, else the clearest spot
   *  along it or just beside it (offset along the normal), else above or below the two cards it joins. */
  /** The part of the world the student can actually see: not under the tray, the head, the toolbar or the 하나씩 list. */
  function visibleWorld(): Rect {
    const r = wb.getBoundingClientRect(), phone = innerWidth < 720;
    const padL = phone || must("#d-tray", host).classList.contains("closed") ? 8 : 304, padR = !phone && $("#d-review.one:not([hidden])", host) ? 372 : 12;
    const [x0, y0] = toWorld(r.left + padL, r.top + 60), [x1, y1] = toWorld(r.right - padR, r.bottom - 90);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function labelSpot(pts: [number, number][], ra: Rect, rb: Rect, w: number, hh: number, vis: Rect, lr?: Map<string, Rect>, placed: Rect[] = []): [number, number] {
    const [p0, p1, p2, p3] = pts;
    if (!p0 || !p1 || !p2 || !p3) return [0, 0];
    const at = (t: number, i: 0 | 1) => { const u = 1 - t; return u * u * u * p0[i] + 3 * u * u * t * p1[i] + 3 * u * t * t * p2[i] + t * t * t * p3[i]; };
    const tan = (t: number, i: 0 | 1) => { const u = 1 - t; return 3 * u * u * (p1[i] - p0[i]) + 6 * u * t * (p2[i] - p1[i]) + 3 * t * t * (p3[i] - p2[i]); };
    // a sticky is tilted (±3°), so its painted corners reach a few px past its box
    const tilt = (r: Rect, sticky: boolean): Rect => sticky ? { x: r.x - 6, y: r.y - 8, w: r.w + 12, h: r.h + 16 } : r;
    const blockers = B().items.map(i => { const r = lr?.get(i.id) ?? rect(i.id); return r && tilt(r, i.type === "sticky"); }).filter((r): r is Rect => !!r)
      .concat(B().frames.map(f => ({ x: f.x, y: f.y - 24, w: Math.min(f.w, (nodeOf(f.id)?.querySelector<HTMLElement>(".wf-t")?.offsetWidth ?? 300) + 24), h: 44 }))) // frame title chips too
      .concat(placed); // and the labels already placed in this pass
    const seen = (cx: number, cy: number) => Math.max(0, Math.min(cx + w / 2, vis.x + vis.w) - Math.max(cx - w / 2, vis.x)) * Math.max(0, Math.min(cy + hh / 2, vis.y + vis.h) - Math.max(cy - hh / 2, vis.y));
    const cost = (cx: number, cy: number) => blockers.reduce((sum, r) => {
      const ox = Math.min(cx + w / 2, r.x + r.w + 6) - Math.max(cx - w / 2, r.x - 6), oy = Math.min(cy + hh / 2, r.y + r.h + 6) - Math.max(cy - hh / 2, r.y - 6);
      return ox > 0 && oy > 0 ? sum + ox * oy : sum;
    }, w * hh - seen(cx, cy)); // a pill half under the tray is as bad as one over a card
    const cands: [number, number][] = [];
    for (const t of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82]) {
      const x = at(t, 0), y = at(t, 1), tx = tan(t, 0), ty = tan(t, 1), l = Math.hypot(tx, ty) || 1, nx = -ty / l, ny = tx / l;
      for (const off of [0, hh, -hh, hh * 2, -hh * 2, hh * 3, -hh * 3]) cands.push([x + nx * off, y + ny * off]);
    }
    const mx = (Math.max(ra.x, rb.x) + Math.min(ra.x + ra.w, rb.x + rb.w)) / 2;
    cands.push([mx, Math.min(ra.y, rb.y) - hh / 2 - 12], [mx, Math.max(ra.y + ra.h, rb.y + rb.h) + hh / 2 + 12]);
    // beside each end card too: above, below, and with the pill's edge on the card's left or right edge
    for (const r of [rb, ra]) for (const cy of [r.y + r.h + hh / 2 + 12, r.y - hh / 2 - 12]) cands.push([r.x + r.w / 2, cy], [r.x + w / 2, cy], [r.x + r.w - w / 2, cy]);
    let best = cands[0] ?? [0, 0], bc = Infinity;
    for (const c of cands) { const k = cost(c[0], c[1]); if (k < bc) { bc = k; best = c; if (k === 0) break; } }
    return best;
  }
  function liveRects(): Map<string, Rect> {
    const out = new Map<string, Rect>();
    for (const el of $$<HTMLElement>(".wcard, .wsticky, .wtext", world)) out.set(el.dataset.id ?? "", { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
    return out;
  }
  function drawLinks(live = false) {
    if (!links) return;
    const lr = live ? liveRects() : undefined;
    const seen = new Set<string>(), placed: Rect[] = [];
    let vis: Rect | null = null;
    for (const a of B().arrows) {
      const p = linkPath(a.from, a.to, a.by === "agent", lr);
      if (!p) continue;
      seen.add(a.id);
      let path = links.querySelector<SVGPathElement>(`[data-l="${CSS.escape(a.id)}"]`);
      if (!path) { path = svgEl("path", { "marker-end": "url(#d-ah)" }); path.dataset.l = a.id; links.appendChild(path); }
      path.setAttribute("d", p.d);
      path.setAttribute("class", `wl ${a.by === "agent" ? "ag" : "me"} ${a.pending ? "ghost" : ""}`);
      let lab = $<HTMLElement>(`.wl-lab[data-l="${CSS.escape(a.id)}"]`, world);
      if (a.label) {
        if (!lab) { lab = h(`<div class="wl-lab" data-l="${esc(a.id)}"></div>`); world.appendChild(lab); }
        const html = `<span class="drv ${a.pending ? "ghost" : ""}">${orb()}${a.pending ? "제안" : "확정"}</span><span class="wl-t">${esc(a.label)}</span>${a.sourceId ? `<button type="button" class="wl-src" data-src="${esc(a.sourceId)}" aria-label="근거 원문">원문</button>` : ""}${a.pending ? `<button type="button" class="wl-ok" data-step-ok="${esc(a.pending.stepId)}" aria-label="이 연결 수락">✓</button><button type="button" class="wl-no" data-step-no="${esc(a.pending.stepId)}" aria-label="이 연결 거절">✕</button>` : ""}`;
        if (lab.dataset.html !== html) { lab.innerHTML = html; lab.dataset.html = html; }
        // the state class goes on before measuring: a pending label inside the 하나씩 list is display:none, and a size
        // read there (0 → a 200px guess) once cached put the accepted, wider label over the cards it joins
        lab.classList.toggle("ghost", !!a.pending);
        if (lab.dataset.k !== html + lastInv && lab.offsetWidth > 0) { lab.dataset.k = html + lastInv; lab.dataset.w = String(lab.offsetWidth); lab.dataset.h = String(lab.offsetHeight); }
        vis ??= visibleWorld();
        const lw = Number(lab.dataset.w) || 200, lh = Number(lab.dataset.h) || 30;
        const [lx, ly] = labelSpot(p.pts, p.ra, p.rb, lw, lh, vis, lr, placed);
        lab.style.left = lx + "px"; lab.style.top = ly + "px";
        if (getComputedStyle(lab).display !== "none") placed.push({ x: lx - lw / 2, y: ly - lh / 2, w: lw, h: lh });
      } else lab?.remove();
    }
    $$<SVGPathElement>("path.wl", links).forEach(p => { if (!seen.has(p.dataset.l ?? "") && !p.classList.contains("drawing")) p.remove(); });
    $$<HTMLElement>(".wl-lab", world).forEach(p => { if (!seen.has(p.dataset.l ?? "")) p.remove(); });
    // ghost trails: where a pending agent move picked the card up
    $$(".wtrail", world).forEach(t => t.remove());
    for (const it of B().items) {
      if (!it.pending || !it.movedFrom) continue;
      const r = rect(it.id);
      if (!r) continue;
      const t = h(`<div class="wtrail" style="left:${it.movedFrom.x}px;top:${it.movedFrom.y}px;width:${r.w}px;height:${r.h}px"></div>`);
      world.insertBefore(t, links);
    }
    for (const f of B().frames) {
      const n = B().items.filter(o => inside(o, f)).length, t = $(`.wf[data-id="${CSS.escape(f.id)}"] .wf-n`, world);
      if (t) t.textContent = n ? String(n) : "";
    }
  }
  function inside(o: BoardItem, f: Rect) { const r = rect(o.id); if (!r) return false; const cx = r.x + r.w / 2, cy = r.y + r.h / 2; return cx > f.x && cx < f.x + f.w && cy > f.y && cy < f.y + f.h; }

  // ---------- camera ----------
  function applyCam() {
    world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.z})`;
    world.style.setProperty("--z", String(cam.z));
    wb.style.backgroundSize = `${20 * cam.z}px ${20 * cam.z}px`;
    wb.style.backgroundPosition = `${cam.x}px ${cam.y}px`;
    world.classList.toggle("far", cam.z < 0.45);
    world.classList.toggle("mid", cam.z < 0.85);
    // semantic zoom: below 100% the canvas text grows by 1/zoom, so nothing on the board reads smaller than it would at 100%
    const inv = Math.max(1, Math.ceil(1000 / cam.z) / 1000);
    if (Math.abs(inv - lastInv) > 0.01) { lastInv = inv; world.style.setProperty("--inv", inv.toFixed(3)); queueLinks(); }
    const zp = $("#d-zp", host); if (zp) zp.textContent = Math.round(cam.z * 100) + "%";
  }
  let lastInv = 0, linksQueued = 0;
  /** Card heights follow the text size, so connectors and labels are redrawn once per frame after a zoom step. */
  function queueLinks() { if (!linksQueued) linksQueued = requestAnimationFrame(() => { linksQueued = 0; drawLinks(); }); }
  function camTo(c: typeof cam, animate: boolean) {
    if (!animate || reduced()) { cam = c; applyCam(); queueLinks(); return; }
    const a = { ...cam }, t0 = performance.now(), D = 320;
    const step = (now: number) => { const t = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - t, 3); cam = { x: a.x + (c.x - a.x) * e, y: a.y + (c.y - a.y) * e, z: a.z + (c.z - a.z) * e }; applyCam(); if (t < 1) requestAnimationFrame(step); else queueLinks(); };
    requestAnimationFrame(step);
  }
  function zoomAt(f: number, sx: number | null, sy: number | null, animate: boolean) {
    const r = wb.getBoundingClientRect(), x = sx === null ? r.width / 2 : sx - r.left, y = sy === null ? r.height / 2 : sy - r.top;
    const z1 = clamp(cam.z * f, 0.3, 2);
    camTo({ x: x - ((x - cam.x) / cam.z) * z1, y: y - ((y - cam.y) / cam.z) * z1, z: z1 }, animate);
  }
  function fit(ids: string[] | null, animate: boolean, padR = 32) {
    const all = [...B().frames.map(f => f.id), ...B().items.map(i => i.id)];
    const rs = (ids ?? all).map(rect).filter((r): r is Rect => !!r);
    if (!rs.length || !wb.offsetWidth) return;
    const x0 = Math.min(...rs.map(r => r.x)), y0 = Math.min(...rs.map(r => r.y)), x1 = Math.max(...rs.map(r => r.x + r.w)), y1 = Math.max(...rs.map(r => r.y + r.h));
    const r = wb.getBoundingClientRect(), phone = innerWidth < 720;
    const padL = must("#d-tray", host).classList.contains("closed") || phone ? 24 : 312, padT = phone ? 64 : 80, padB = phone ? 76 : 100;
    const z = clamp(Math.min((r.width - padL - padR) / (x1 - x0), (r.height - padT - padB) / (y1 - y0)), phone ? 0.5 : 0.45, 1);
    camTo({ z, x: padL + (r.width - padL - padR - (x1 - x0) * z) / 2 - x0 * z, y: padT + Math.max(0, (r.height - padT - padB - (y1 - y0) * z) / 2) - y0 * z }, animate);
  }
  /** The first frame (WEB_ARCHITECTURE '네 옵션이 같이 따르는 것'): 100%, never a fit-all. The board's top-left corner
   *  sits just right of the tray; on a phone the active frame (f1, the first one) starts at the left edge. Fitting
   *  everything stays the student's choice (1, the zoom pill). */
  function openAt100() {
    const phone = innerWidth < 720, fs = B().frames, f1 = fs[0];
    const xs = [...fs.map(f => f.x), ...B().items.map(i => i.x)], ys = [...fs.map(f => f.y - 32), ...B().items.map(i => i.y)];
    const x0 = phone && f1 ? f1.x : xs.length ? Math.min(...xs) : 0, y0 = phone && f1 ? f1.y - 32 : ys.length ? Math.min(...ys) : 0;
    const padL = phone || must("#d-tray", host).classList.contains("closed") ? 16 : 320, padT = phone ? 60 : 72;
    camTo({ z: 1, x: padL - x0, y: padT - y0 }, false);
  }
  const toWorld = (cx: number, cy: number): [number, number] => { const r = wb.getBoundingClientRect(); return [(cx - r.left - cam.x) / cam.z, (cy - r.top - cam.y) / cam.z]; };
  const snap8 = (v: number) => Math.round(v / 8) * 8;
  /** Nearest free 8px-grid spot (cards never land on top of another card). */
  function freeSpot(x: number, y: number, w: number, hh: number, except: string | null): [number, number] {
    const others = B().items.filter(i => i.id !== except).map(i => rect(i.id)).filter((r): r is Rect => !!r);
    const hit = (px: number, py: number) => others.some(o => px < o.x + o.w + 8 && px + w + 8 > o.x && py < o.y + o.h + 8 && py + hh + 8 > o.y);
    if (!hit(x, y)) return [x, y];
    for (let ring = 1; ring < 30; ring++) for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
      const px = snap8(x + dx * ring * 24), py = snap8(y + dy * ring * 24);
      if (!hit(px, py)) return [px, py];
    }
    return [x, y];
  }
  function nearSlot(x: number, y: number): [number, number] | null {
    let best: [number, number] | null = null, bd = 72;
    for (const f of B().frames) for (const [sx, sy] of f.slots) {
      const tx = f.x + sx, ty = f.y + sy, d = Math.hypot(tx - x, ty - y);
      if (d < bd && !B().items.some(i => Math.abs(i.x - tx) < 24 && Math.abs(i.y - ty) < 24)) { bd = d; best = [tx, ty]; }
    }
    return best;
  }

  // ---------- tray ----------
  function renderTray() {
    const list = $("#d-tray-list", host);
    if (!list) return;
    const vm = m(), items = vm.board.tray.filter(t => !t.placed);
    const onBoard = new Set(vm.board.items.flatMap(i => i.type === "note" ? [i.noteId] : []));
    if (vm.source === "live") {
      // nothing is collected on the normal URL yet: the tray says so instead of '모두 보드에 있어요'
      const own = vm.notes.tree.flatMap(g => g.notes).filter(n => !onBoard.has(n.id));
      const html = `<p class="tray-g">오늘 모은 것 · 모름</p><p class="t-cap muted tray-e">${esc(vm.availability.inbox.reason)}</p>`
        + (own.length ? `<p class="tray-g">내 노트</p>` + own.map(n => `<div class="tray-it c-mint" data-note="${esc(n.id)}" tabindex="0" role="button" aria-label="${esc(n.title)} · 보드에 놓기"><span class="wc-k">${icon("note", "s")}${esc(n.kind)}</span><b>${esc(n.title)}</b><span class="t-cap muted">내 노트</span></div>`).join("") : "");
      if (list.dataset.html !== html) { list.innerHTML = html; list.dataset.html = html; }
      return;
    }
    const notes = (vm.notes.tree.find(g => g.course.id === "ec")?.notes ?? []).filter(n => !onBoard.has(n.id));
    const html = `<p class="tray-g">오늘 모은 것 · ${items.length}</p>` + (items.length ? items.map(({ item: it, sentFromToday }) => {
      const c = app.course(it.courseId), src = it.source;
      return `<div class="tray-it ${cc(c)}" data-item="${esc(it.id)}" tabindex="0" role="button" aria-label="${esc(it.title)} · 보드에 놓기"><span class="wc-k">${icon(src.timecode ? "film" : "note", "s")}${esc(it.kind)}<span class="sw"></span>${esc(c.name)}</span><b>${esc(it.title)}</b><span class="src"><span class="src-k">원문</span>${esc(src.label)}</span>${sentFromToday ? '<span class="sent">오늘에서 보냄</span>' : ""}</div>`;
    }).join("") : '<p class="t-cap muted tray-e">오늘 모은 것이 모두 보드에 있어요</p>')
      + (notes.length ? `<p class="tray-g">최근 노트</p>` + notes.map(n => `<div class="tray-it c-mint" data-note="${esc(n.id)}" tabindex="0" role="button" aria-label="${esc(n.title)} · 보드에 놓기"><span class="wc-k">${icon("note", "s")}${esc(n.kind)}</span><b>${esc(n.title)}</b><span class="t-cap muted">내 노트${n.progress ? ` · 읽음 ${esc(n.progress)}` : ""}</span></div>`).join("") : "");
    if (list.dataset.html !== html) { list.innerHTML = html; list.dataset.html = html; }
  }
  function trayToItem(el: HTMLElement, x: number, y: number): BoardItem | null {
    const vm = m();
    if (el.dataset.item) {
      const t = vm.board.tray.find(x2 => x2.item.id === el.dataset.item);
      if (!t) return null;
      const it = t.item;
      return { id: "c-" + it.id, type: "card", x, y, kind: it.kind, courseId: it.courseId, title: it.title, body: it.summary, sourceId: it.sourceId, sourceLabel: "원문 · " + it.source.label, timecode: it.source.timecode, from: it.id, by: "student" };
    }
    const page = el.dataset.note ? vm.notes.pages[el.dataset.note] : undefined;
    if (!page) return null;
    return { id: "n-" + page.id + "-" + Date.now().toString(36), type: "note", x, y, noteId: page.id, title: page.title, lines: [page.kind + " · " + page.course.name, page.blocks.length + "블록"], by: "student" };
  }

  // ---------- interactions ----------
  function setTool(t: string) { tool = t; $$<HTMLElement>("[data-tool]", host).forEach(b => b.setAttribute("aria-pressed", String(b.dataset.tool === t))); wb.dataset.tool = t; }
  function toggleTray(force?: boolean) {
    const t = must("#d-tray", host), open = force ?? t.classList.contains("closed");
    t.classList.toggle("closed", !open); must("#d-tray-btn", host).setAttribute("aria-expanded", String(open));
  }
  function select(ids: string[], add = false) {
    if (!add) sel.clear();
    ids.forEach(i => sel.add(i));
    $$(".sel", world).forEach(e => e.classList.remove("sel"));
    sel.forEach(i => nodeOf(i)?.classList.add("sel"));
    const bar = must("#d-selbar", host);
    if (!sel.size) { bar.hidden = true; return; }
    const rs = [...sel].map(rect).filter((r): r is Rect => !!r);
    if (!rs.length) { bar.hidden = true; return; }
    const x0 = Math.min(...rs.map(r => r.x)), x1 = Math.max(...rs.map(r => r.x + r.w)), y0 = Math.min(...rs.map(r => r.y));
    const sx = cam.x + ((x0 + x1) / 2) * cam.z, sy = cam.y + y0 * cam.z;
    const was = bar.hidden; bar.hidden = false;
    bar.style.left = clamp(sx, bar.offsetWidth / 2 + 8, wb.offsetWidth - bar.offsetWidth / 2 - 8) + "px"; bar.style.top = Math.max(64, sy - 56) + "px";
    if (was) anim(bar, [{ opacity: 0, transform: "translate(-50%, 6px) scale(.98)" }, { opacity: 1, transform: "translate(-50%, 0)" }], { duration: 180, fill: "none" });
  }
  function onSelbar(e: MouseEvent) {
    const b = closest<HTMLElement>(e, "button");
    if (!b) return;
    if (b.dataset.color) {
      const color = b.dataset.color as Swatch;
      apply([...sel].filter(i => item(i)?.type === "sticky").map(id => ({ op: "update-item", id, color }) as BoardOp));
      return;
    }
    const sa = b.dataset.sa;
    if (app.live() && sa && sa !== "date") { agentUnavailable(); return; }
    if (sa === "link" || sa === "group" || sa === "ask") void agent("board-arrange");
    else if (sa === "quiz") void agent("board-quiz");
    else if (sa === "note") { const lec = m().notes.defaultId; toast("선택한 카드는 노트에서 원문 클립으로 쓸 수 있어요", { action: "노트 열기", onAction: () => app.go("notes", lec) }); }
    else if (sa === "sum") app.notes.ai("note-summary");
    else if (sa === "date") app.go("calendar");
  }
  function onKey(e: KeyboardEvent) {
    if (app.view !== "board" || !must("#d-cmd").hidden || !must("#d-sheet").hidden || document.querySelector("dialog[open]")) return;
    const t = e.target instanceof Element ? e.target : null, typing = !!t?.closest("input, textarea, [contenteditable='true']");
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key === "Enter") { e.preventDefault(); void agent("board-arrange"); return; }
    if (mod && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); doUndo(); return; }
    if (typing) return;
    const rv = !must("#d-review", host).hidden && pendingProposal();
    // ↵ = 모두 수락 only from the canvas itself: on a focused 거절, ✕ or 원문 the key presses that control instead
    if (rv && e.key === "Enter" && !enterActivates(t)) { e.preventDefault(); acceptAll(); return; }
    if (rv && e.key === "Escape") { e.preventDefault(); void rejectAll(); return; }
    if (e.code === "Space") { spaceDown = true; wb.classList.add("panning"); e.preventDefault(); return; }
    if (mod || e.altKey) { if (e.key === "=" || e.key === "+") { e.preventDefault(); zoomAt(1.2, null, null, true); } if (e.key === "-") { e.preventDefault(); zoomAt(1 / 1.2, null, null, true); } return; }
    const k = e.key.toLowerCase();
    if (k.length === 1 && "vhstaf".includes(k)) { setTool(k); return; }
    if (k === "1") fit(null, true);
    if (k === "2" && sel.size) fit([...sel], true);
    if ((k === "backspace" || k === "delete") && sel.size) {
      const ids = [...sel].filter(i => !(item(i)?.pending ?? frame(i)?.pending));
      select([]);
      if (ids.length) apply([{ op: "remove", ids }], `${ids.length}개 지웠어요`);
    }
    if (k === "escape") select([]);
  }

  // drag / pan / box-select / create
  function onDown(e: PointerEvent) {
    if (busy) { yieldAgent(); }
    if (e.button === 1 || spaceDown || tool === "h") { startPan(e); return; }
    if (closest(e, "button, [contenteditable='true']")) return;
    const t = closest<HTMLElement>(e, ".wcard, .wsticky, .wtext, .wf-t");
    if (tool === "s" || tool === "t") { const [x, y] = toWorld(e.clientX, e.clientY); if (tool === "s") addSticky(x - 95, y - 60); else addText(x, y); return; }
    if (tool === "f" && !t) { startFrame(e); return; }
    if (tool === "a" && t) { startArrow(e, t); return; }
    if (!t) { if (e.pointerType !== "mouse") startPan(e); else startBox(e); return; }
    const node = t.classList.contains("wf-t") ? t.parentElement : t, id = node?.dataset.id ?? "";
    if (!node) return;
    if (e.shiftKey) { if (sel.has(id)) sel.delete(id); else sel.add(id); select([], true); return; }
    if (!sel.has(id)) select([id]);
    startDrag(e, node);
  }
  function startPan(e: PointerEvent) {
    const x0 = e.clientX, y0 = e.clientY, c0 = { ...cam };
    wb.classList.add("grabbing"); wb.setPointerCapture(e.pointerId);
    const mv = (ev: PointerEvent) => { cam = { ...cam, x: c0.x + ev.clientX - x0, y: c0.y + ev.clientY - y0 }; applyCam(); if (sel.size) select([...sel]); };
    const up = () => { wb.classList.remove("grabbing"); wb.removeEventListener("pointermove", mv); wb.removeEventListener("pointerup", up); };
    wb.addEventListener("pointermove", mv); wb.addEventListener("pointerup", up);
  }
  function startBox(e: PointerEvent) {
    const r = wb.getBoundingClientRect(), x0 = e.clientX - r.left, y0 = e.clientY - r.top, box = must("#d-wb-box", host);
    select([]);
    let moved = false, ids: string[] = [];
    wb.setPointerCapture(e.pointerId);
    const mv = (ev: PointerEvent) => {
      const x1 = ev.clientX - r.left, y1 = ev.clientY - r.top;
      if (Math.hypot(x1 - x0, y1 - y0) > 4) moved = true;
      if (!moved) return;
      box.hidden = false;
      Object.assign(box.style, { left: Math.min(x0, x1) + "px", top: Math.min(y0, y1) + "px", width: Math.abs(x1 - x0) + "px", height: Math.abs(y1 - y0) + "px" });
      const [wx0, wy0] = toWorld(Math.min(x0, x1) + r.left, Math.min(y0, y1) + r.top), [wx1, wy1] = toWorld(Math.max(x0, x1) + r.left, Math.max(y0, y1) + r.top);
      ids = B().items.filter(o => { const q = rect(o.id); return !!q && q.x < wx1 && q.x + q.w > wx0 && q.y < wy1 && q.y + q.h > wy0; }).map(o => o.id);
      $$(".sel", world).forEach(x => x.classList.remove("sel")); ids.forEach(i => nodeOf(i)?.classList.add("sel"));
    };
    const up = () => { wb.removeEventListener("pointermove", mv); wb.removeEventListener("pointerup", up); box.hidden = true; if (moved) select(ids); };
    wb.addEventListener("pointermove", mv); wb.addEventListener("pointerup", up);
  }
  function startDrag(e: PointerEvent, node: HTMLElement) {
    const id0 = node.dataset.id ?? "", fr0 = frame(id0);
    if (item(id0)?.pending || fr0?.pending) { toast("에이전트 제안이에요 · 수락하거나 거절한 뒤에 옮길 수 있어요"); return; }
    const ids = [...sel].filter(i => !(item(i)?.pending ?? frame(i)?.pending));
    if (fr0) for (const o of B().items) if (inside(o, fr0) && !ids.includes(o.id) && !o.pending) ids.push(o.id);
    const start = ids.map(i => { const it = item(i) ?? frame(i), el = nodeOf(i); return it && el ? { id: i, x: it.x, y: it.y, rot: "rot" in it ? it.rot : 0, el } : null; }).filter((s): s is NonNullable<typeof s> => !!s);
    const x0 = e.clientX, y0 = e.clientY;
    let vx = 0, lastX = x0, tilt = 0, lift = 1, moved = false, raf = 0, cur: [number, number] = [x0, y0];
    node.setPointerCapture(e.pointerId);
    const isSticky = node.classList.contains("wsticky");
    start.forEach(s => s.el.classList.add("lifting"));
    let target: HTMLElement | null = null;
    const loop = () => {
      const dx = (cur[0] - x0) / cam.z, dy = (cur[1] - y0) / cam.z;
      vx = vx * 0.8 + (cur[0] - lastX) * 0.2; lastX = cur[0];
      const want = reduced() ? 0 : clamp(vx * 0.5, -6, 6) + (isSticky ? 2 : 0);
      tilt += (want - tilt) * 0.2; lift += ((reduced() ? 1 : 1.03) - lift) * 0.35;
      start.forEach(s => { s.el.style.left = s.x + dx + "px"; s.el.style.top = s.y + dy + "px"; if (s.el === node || start.length < 4) s.el.style.transform = `rotate(${s.rot + tilt}deg) scale(${lift})`; });
      if (!fr0) {
        const n = node.getBoundingClientRect(), [wx, wy] = toWorld(n.left + n.width / 2, n.top + n.height / 2);
        const f = B().frames.find(q => wx > q.x && wx < q.x + q.w && wy > q.y && wy < q.y + q.h);
        target = f ? nodeOf(f.id) : null;
        $$<HTMLElement>(".wf", world).forEach(w => w.classList.toggle("target", w === target));
      }
      drawLinks(true);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const mv = (ev: PointerEvent) => { cur = [ev.clientX, ev.clientY]; if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 3) moved = true; };
    const up = () => {
      cancelAnimationFrame(raf); node.removeEventListener("pointermove", mv); node.removeEventListener("pointerup", up); node.removeEventListener("pointercancel", up);
      $$(".wf.target", world).forEach(w => w.classList.remove("target"));
      const ops: BoardOp[] = [];
      for (const s of start) {
        s.el.classList.remove("lifting");
        let nx = snap8(s.el.offsetLeft), ny = snap8(s.el.offsetTop);
        if (s.id === id0 && !fr0) { const slot = nearSlot(nx, ny); if (slot) [nx, ny] = slot; }
        const ddx = s.el.offsetLeft - nx, ddy = s.el.offsetTop - ny, from = s.el.style.transform || "none";
        s.el.style.left = nx + "px"; s.el.style.top = ny + "px"; s.el.style.transform = "";
        if (moved) { anim(s.el, [{ transform: `translate(${ddx}px, ${ddy}px) ${from}` }, { transform: `rotate(${s.rot}deg)` }], { duration: target ? 380 : 420, easing: target ? E.snap : E.settle, fill: "none" }); ops.push({ op: "move", id: s.id, x: nx, y: ny }); }
      }
      if (target && moved) anim(target.querySelector(".wf-t"), [{ transform: "none" }, { transform: "translateY(-3px) rotate(-1deg)" }, { transform: "none" }], { duration: 260, easing: E.io, fill: "none" });
      if (ops.length) apply(ops);
      drawLinks(); select([...sel]);
    };
    node.addEventListener("pointermove", mv); node.addEventListener("pointerup", up); node.addEventListener("pointercancel", up);
  }
  function startArrow(e: PointerEvent, t: HTMLElement) {
    const fromEl = t.classList.contains("wf-t") ? t.parentElement : t, from = fromEl?.dataset.id ?? "";
    const r0 = rect(from);
    if (!r0 || frame(from)) return;
    const tmp = svgEl("path", { class: "wl me drawing", "marker-end": "url(#d-ah)" }); links.appendChild(tmp);
    wb.setPointerCapture(e.pointerId);
    const mv = (ev: PointerEvent) => { const [x, y] = toWorld(ev.clientX, ev.clientY), [ax, ay] = anchor(r0, x, y); tmp.setAttribute("d", `M${ax},${ay} Q${(ax + x) / 2 + 20},${(ay + y) / 2 - 20} ${x},${y}`); };
    const up = (ev: PointerEvent) => {
      wb.removeEventListener("pointermove", mv); wb.removeEventListener("pointerup", up); tmp.remove();
      const hit = document.elementsFromPoint(ev.clientX, ev.clientY).map(n => n.closest<HTMLElement>(".wcard, .wsticky, .wtext")).find(n => n && n.dataset.id !== from);
      if (hit) {
        const id = "a-" + Date.now().toString(36);
        apply([{ op: "connect", arrow: { id, from, to: hit.dataset.id ?? "", label: "", sourceId: null, by: "student" } }]);
        draw(links.querySelector<SVGPathElement>(`[data-l="${id}"]`), 300);
      }
    };
    wb.addEventListener("pointermove", mv); wb.addEventListener("pointerup", up);
  }
  function startFrame(e: PointerEvent) {
    const [x0, y0] = toWorld(e.clientX, e.clientY);
    const tmp = h(`<div class="wf drawing" style="left:${x0}px;top:${y0}px;width:10px;height:10px"></div>`);
    world.insertBefore(tmp, links);
    let w = 10, hh = 10;
    wb.setPointerCapture(e.pointerId);
    const mv = (ev: PointerEvent) => { const [x, y] = toWorld(ev.clientX, ev.clientY); w = Math.max(160, x - x0); hh = Math.max(120, y - y0); tmp.style.width = w + "px"; tmp.style.height = hh + "px"; };
    const up = () => {
      wb.removeEventListener("pointermove", mv); wb.removeEventListener("pointerup", up); tmp.remove(); setTool("v");
      apply([{ op: "add-frame", frame: { id: "f-" + Date.now().toString(36), x: snap8(x0), y: snap8(y0), w: snap8(w), h: snap8(hh), title: "새 프레임", sub: "", slots: [], by: "student" } }], "프레임을 만들었어요");
    };
    wb.addEventListener("pointermove", mv); wb.addEventListener("pointerup", up);
  }
  function addSticky(x: number, y: number) {
    const [fx, fy] = freeSpot(snap8(x), snap8(y), 190, 140, null);
    const id = "s-" + Date.now().toString(36);
    const color = COLORS[undo.length % COLORS.length] ?? "lemon";
    apply([{ op: "add-item", item: { id, type: "sticky", x: fx, y: fy, color, rot: -3, text: "새 메모", by: "student" } }]);
    setTool("v");
    const n = nodeOf(id);
    if (n) { landSticky(n, 0); life.timeout(() => editSticky(n, true), reduced() ? 0 : 520); }
  }
  /** A sticky lands and writes itself, line by line (type system D motion 2). */
  function landSticky(n: HTMLElement, delay: number): number {
    if (reduced()) { anim(n, [{ opacity: 0 }, { opacity: 1 }], { duration: 120 }); return 0; }
    n.animate([{ transform: "translateY(-40px) rotate(-9deg) scale(1.04)", opacity: 0 }, { transform: "rotate(var(--rot)) scale(1)", opacity: 1 }], { duration: 480, delay, easing: E.settle, fill: "backwards" });
    const ls = $$(".ln", n);
    ls.forEach((ln, i) => ln.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }], { duration: 360, delay: delay + 300 + i * 340, easing: "cubic-bezier(0.3, 0, 0.4, 1)", fill: "backwards" }));
    return delay + 300 + ls.length * 340;
  }
  function addText(x: number, y: number) {
    const id = "t-" + Date.now().toString(36);
    apply([{ op: "add-item", item: { id, type: "text", x: snap8(x), y: snap8(y), text: "제목", by: "student" } }]);
    setTool("v");
    const s = nodeOf(id)?.querySelector<HTMLElement>("span");
    if (s) editText(s, id, "text");
  }
  function editText(s: HTMLElement, id: string, kind: "text" | "frame") {
    s.contentEditable = "true"; s.focus();
    const range = document.createRange(); range.selectNodeContents(s); const selc = getSelection(); selc?.removeAllRanges(); selc?.addRange(range);
    s.onkeydown = ev => { if (ev.key === "Enter" || ev.key === "Escape") { ev.preventDefault(); s.blur(); } };
    s.onblur = () => {
      s.contentEditable = "false";
      const text = (s.textContent ?? "").trim() || (kind === "frame" ? "프레임" : "제목");
      if (kind === "frame") apply([{ op: "update-frame", id, title: text }]); else apply([{ op: "update-item", id, text }]);
    };
  }
  function onDbl(e: MouseEvent) {
    const n = closest<HTMLElement>(e, ".wsticky");
    if (n) { if (!item(n.dataset.id ?? "")?.pending) editSticky(n, false); return; }
    const t = closest<HTMLElement>(e, ".wf-t, .wtext");
    if (t) { const host2 = t.closest<HTMLElement>(".wf") ?? t, s = t.querySelector<HTMLElement>(".t-section"); if (s) editText(s, host2.dataset.id ?? "", host2.classList.contains("wf") ? "frame" : "text"); return; }
    const note = closest<HTMLElement>(e, ".wnote");
    if (note) { const it = item(note.dataset.id ?? ""); if (it?.type === "note") app.go("notes", it.noteId); return; }
    if (!closest(e, ".wcard")) { const [x, y] = toWorld(e.clientX, e.clientY); addSticky(x - 95, y - 60); }
  }
  function editSticky(n: HTMLElement, fresh: boolean) {
    const id = n.dataset.id ?? "", tx = n.querySelector<HTMLElement>(".ws-text");
    if (!tx) return;
    tx.contentEditable = "true"; tx.focus();
    if (fresh) { const r = document.createRange(); r.selectNodeContents(tx); const s = getSelection(); s?.removeAllRanges(); s?.addRange(r); }
    tx.onblur = () => { tx.contentEditable = "false"; const text = tx.innerText.replace(/\n+$/, "").replace(/ /g, " ") || "메모"; apply([{ op: "update-item", id, text }]); };
    tx.onkeydown = ev => { if (ev.key === "Escape") { ev.preventDefault(); tx.blur(); } };
  }

  // tray → board (M2): pickup in the same frame, velocity tilt, frame lights up, magnetic slot, spring-snap
  function onTrayDown(e: PointerEvent) {
    const it = closest<HTMLElement>(e, ".tray-it");
    if (!it || e.button !== 0) return;
    e.preventDefault();
    const r0 = it.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
    const ghost = it.cloneNode(true) as HTMLElement;
    ghost.classList.add("tray-ghost"); Object.assign(ghost.style, { left: r0.left + "px", top: r0.top + "px", width: r0.width + "px" });
    must("#d-toasts").before(ghost); it.classList.add("picked");
    let vx = 0, lx = x0, tilt = 0, lift = 1, cur: [number, number] = [x0, y0], raf = 0, moved = false;
    const loop = () => {
      vx = vx * 0.8 + (cur[0] - lx) * 0.2; lx = cur[0];
      tilt += ((reduced() ? 0 : clamp(vx * 0.5, -6, 6)) - tilt) * 0.2; lift += ((reduced() ? 1 : 1.04) - lift) * 0.35;
      ghost.style.transform = `translate(${cur[0] - x0}px, ${cur[1] - y0}px) rotate(${tilt}deg) scale(${lift})`;
      const [wx, wy] = toWorld(cur[0], cur[1]), f = B().frames.find(q => wx > q.x && wx < q.x + q.w && wy > q.y && wy < q.y + q.h);
      $$<HTMLElement>(".wf", world).forEach(w => w.classList.toggle("target", !!f && w.dataset.id === f.id));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const mv = (ev: PointerEvent) => { cur = [ev.clientX, ev.clientY]; if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 4) moved = true; };
    const up = (ev: PointerEvent) => {
      cancelAnimationFrame(raf); removeEventListener("pointermove", mv); removeEventListener("pointerup", up);
      const tray = must("#d-tray", host), tr = tray.getBoundingClientRect();
      const overTray = !tray.classList.contains("closed") && ev.clientX < tr.right && ev.clientX > tr.left && ev.clientY > tr.top && ev.clientY < tr.bottom;
      $$(".wf.target", world).forEach(w => w.classList.remove("target"));
      if (!moved) { ghost.remove(); it.classList.remove("picked"); placeFromTray(it, null); return; }
      if (overTray) { void done(anim(ghost, [{ transform: ghost.style.transform }, { transform: "none" }], { duration: 280, easing: E.io })).then(() => { ghost.remove(); it.classList.remove("picked"); }); return; }
      const gr = ghost.getBoundingClientRect();
      ghost.remove();
      placeFromTray(it, { x: ev.clientX - 40, y: ev.clientY - 20, gr, tilt });
    };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  }
  /** Drop a tray entry at a screen point (or, for a click / Enter, the first free slot or the view's centre). */
  function placeFromTray(el: HTMLElement, at: { x: number; y: number; gr: DOMRect; tilt: number } | null) {
    let wx: number, wy: number;
    if (at) [wx, wy] = toWorld(at.x, at.y);
    else { const r = wb.getBoundingClientRect(); [wx, wy] = toWorld(r.left + r.width / 2 + 60, r.top + r.height / 2 - 60); }
    const slot = nearSlot(snap8(wx), snap8(wy)) ?? (at ? null : B().frames.flatMap(f => f.slots.map(([sx, sy]) => [f.x + sx, f.y + sy] as [number, number])).find(([x, y]) => !B().items.some(i => Math.abs(i.x - x) < 24 && Math.abs(i.y - y) < 24)) ?? null);
    const [px, py] = slot ?? freeSpot(snap8(wx), snap8(wy), CARD_W, 150, null);
    const o = trayToItem(el, px, py);
    if (!o) return;
    apply([{ op: "add-item", item: o }]);
    const n = nodeOf(o.id);
    if (n && at) { const nr = n.getBoundingClientRect(); anim(n, [{ transform: `translate(${(at.gr.left - nr.left) / cam.z}px, ${(at.gr.top - nr.top) / cam.z}px) rotate(${at.tilt}deg) scale(1.04)` }, { transform: "none" }], { duration: 420, easing: E.snap, fill: "none" }); }
    else if (n) anim(n, [{ transform: "translateY(-30px) rotate(-3deg)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 480, easing: E.settle, fill: "none" });
    if (n) select([o.id]);
    toast(`${esc(o.type === "card" ? o.title : o.type === "note" ? o.title : "")} · 원문 줄과 함께 놓았어요`, { action: "되돌리기", key: "⌘Z", onAction: doUndo, ms: 2600 });
  }

  // ---------- the agent on the board (M3) ----------
  function cursorEl(): HTMLElement {
    const n = h(`<div class="acur" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 2.5 20 10.2l-7.3 2.3-3.1 7.4z"/></svg><span class="acur-tag">${orb()}에이전트</span></div>`);
    world.appendChild(n);
    return n;
  }
  const curPos = { x: 0, y: 0 };
  function curSet(c: HTMLElement, x: number, y: number) { curPos.x = x; curPos.y = y; c.style.transform = `translate(${x}px, ${y}px) scale(calc(1 / var(--z, 1)))`; }
  async function curMove(c: HTMLElement, x: number, y: number, carry: { el: HTMLElement; dx: number; dy: number } | null, run: NonNullable<typeof busy>) {
    const x0 = curPos.x, y0 = curPos.y, d = Math.hypot(x - x0, y - y0), sd = d * cam.z;
    const dur = run.yield ? 0 : Math.min(carry ? 440 : 320, (carry ? 1 : 0.7) * (150 * Math.min(1.6, distanceScale(sd)) + sd * 0.2));
    const bend = Math.min(56, d * 0.2), nx = -(y - y0) / (d || 1), ny = (x - x0) / (d || 1), cx = (x0 + x) / 2 + nx * bend, cy = (y0 + y) / 2 + ny * bend;
    const kf: Keyframe[] = [], ck: Keyframe[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16, px = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * cx + t * t * x, py = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * cy + t * t * y;
      kf.push({ transform: `translate(${px}px, ${py}px) scale(calc(1 / var(--z, 1)))` });
      if (carry) ck.push({ transform: `translate(${px - x + carry.dx * (1 - t) * 0}px, ${py - y}px) rotate(${Math.sin(Math.PI * t) * 4 * (x > x0 ? 1 : -1)}deg) scale(1.03)` });
    }
    const o = c.querySelector<HTMLElement>(".orb-s"), l = d || 1;
    o?.style.setProperty("--px", `${((x - x0) / l) * 1.6}px`); o?.style.setProperty("--py", `${((y - y0) / l) * 1.6}px`);
    if (!dur || reduced()) { curSet(c, x, y); return; }
    const a = c.animate(kf, { duration: dur, easing: E.io, fill: "forwards" }); run.anims.push(a);
    let b: Animation | null = null;
    if (carry) { b = carry.el.animate(ck, { duration: dur, easing: E.io, fill: "forwards" }); run.anims.push(b); }
    const tick = () => { if (a.playState === "running") { drawLinks(true); requestAnimationFrame(tick); } };
    if (carry) requestAnimationFrame(tick);
    await done(a);
    curSet(c, x, y); a.cancel(); b?.cancel();
  }
  function yieldAgent() {
    if (!busy) return;
    busy.yield = true;
    for (const a of busy.anims) { try { a.finish(); } catch { /* gone */ } }
    $$<HTMLElement>("[data-hide]", world).forEach(el => { el.style.opacity = ""; el.style.transform = ""; el.style.clipPath = ""; delete el.dataset.hide; });
    $$<SVGPathElement>("path.wl", links).forEach(p => { p.style.strokeDasharray = ""; p.style.strokeDashoffset = ""; });
    drawLinks();
  }
  /** Set when this mount is torn down: a run in flight stops at its next await instead of writing into the next mount. */
  let dead = false;
  class Gone extends Error {}
  life.add(() => { dead = true; if (busy) yieldAgent(); busy = null; });
  /** Await one beat of the choreography; stop the run if the view was unmounted meanwhile. */
  async function beat(p: Promise<unknown>): Promise<void> { await p; if (dead) throw new Gone("option d unmounted"); }
  /** Live: the agent is not connected yet; say so (core's reason) instead of '이미 정리한 보드예요'. */
  function agentUnavailable() { toast(esc(m().availability.agent.reason || "에이전트는 아직 연결 전이에요"), { orb: true }); }
  async function agent(kind: "board-arrange" | "board-quiz") {
    if (busy || app.view !== "board") return;
    if (app.live()) { agentUnavailable(); return; }
    if (pendingProposal()) { flashReview(); return; }
    select([]);
    const before = new Map(B().items.map(i => [i.id, { x: i.x, y: i.y }]));
    // the run is marked before propose(): propose() notifies subscribers synchronously, and the review bar must stay
    // down until the choreography has finished (a 하나씩 click mid-run would otherwise be swallowed)
    const run = (busy = { yield: false, anims: [] as Animation[], cursor: null as HTMLElement | null });
    const p = app.act("board", () => ctx.actions.agent.propose({ kind }));
    if (!p) { busy = null; toast(kind === "board-arrange" ? "이미 정리한 보드예요 · 활동에서 되돌릴 수 있어요" : "연습문제 카드가 이미 보드에 있어요"); return; }
    reconcile();
    app.think(kind === "board-quiz" ? "퀴즈 3 범위로 문제 만드는 중" : "보드 읽는 중", true);
    must("#d-agent-btn", host).classList.add("working");
    wb.insertAdjacentHTML("beforeend", '<span class="me-tag" id="d-me-tag" aria-hidden="true" hidden>하린</span>');
    try { await play(kind, p.steps, before, run); }
    catch (e) { if (e instanceof Gone) return; console.error(e); }
    const yielded = run.yield;
    run.cursor?.remove();
    $("#d-me-tag", host)?.remove();
    must("#d-agent-btn", host).classList.remove("working");
    yieldAgent(); // finishes whatever is still playing and reveals anything still hidden
    busy = null;
    const n = counts(p.id);
    app.think(yielded ? "양보함 · 제안만 남겼어요" : kind === "board-quiz" ? `연습문제 ${n.add}장 제안` : `정리 제안 · 이동 ${n.move} · 연결 ${n.link}`, false);
    renderReview(); flashReview();
  }
  /** The agent's turn on the board, about 4s end to end: each move ≤ 800ms, connectors drawn together, the sticky
   *  writing itself while the last connector finishes. A pointerdown anywhere on the board yields at once. */
  async function play(kind: "board-arrange" | "board-quiz", steps: ProposalView["steps"], before: Map<string, { x: number; y: number }>, run: NonNullable<typeof busy>) {
    const quick = () => reduced() || run.yield;
    // hide what the proposal added; put moved cards back where the agent will pick them up
    for (const s of steps) {
      if (s.op.op === "move" && "id" in s.op) {
        const el = nodeOf(s.op.id), a = before.get(s.op.id);
        if (el && a) { el.dataset.hide = "1"; el.style.transform = `translate(${a.x - s.op.x}px, ${a.y - s.op.y}px)`; }
      }
      if (s.op.op === "add-item") { const el = nodeOf(s.op.item.id); if (el) { el.dataset.hide = "1"; el.style.opacity = "0"; } }
      if (s.op.op === "add-frame") { const el = nodeOf(s.op.frame.id); if (el) { el.dataset.hide = "1"; el.style.clipPath = "inset(0 100% 0 0 round 18px)"; } }
      if (s.op.op === "connect") { const pth = links.querySelector<SVGPathElement>(`[data-l="${CSS.escape(s.op.arrow.id)}"]`), lab = $<HTMLElement>(`.wl-lab[data-l="${CSS.escape(s.op.arrow.id)}"]`, world); if (pth) { const len = pth.getTotalLength(); pth.style.strokeDasharray = `${len}`; pth.style.strokeDashoffset = `${len}`; } if (lab) { lab.dataset.hide = "1"; lab.style.opacity = "0"; } }
    }
    $$(".wtrail", world).forEach(t => (t as HTMLElement).style.opacity = "0");
    const cur = cursorEl(); run.cursor = cur;
    const xs = B().frames.map(f => f.x + f.w);
    curSet(cur, (xs.length ? Math.max(...xs) : 900) + 80, -40);
    if (!reduced()) run.anims.push(cur.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 }));
    await beat(wait(quick() ? 0 : 160));
    const reveal = (el: HTMLElement | null) => { if (!el) return; el.style.opacity = ""; el.style.transform = ""; el.style.clipPath = ""; delete el.dataset.hide; };
    if (kind === "board-quiz") {
      const first = steps[0]?.op;
      if (first && first.op === "add-item") { fit([...B().frames.map(f => f.id), ...steps.flatMap(s => s.op.op === "add-item" ? [s.op.item.id] : [])], !reduced()); await beat(curMove(cur, first.item.x + 360, first.item.y + 40, null, run)); }
      steps.forEach((s, i) => {
        if (s.op.op !== "add-item") return;
        const el = nodeOf(s.op.item.id); reveal(el);
        const a = anim(el, [{ transform: "translateY(-30px) rotate(-2deg)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 480, delay: i * 70, easing: E.settle, fill: "backwards" });
        if (a) run.anims.push(a);
      });
      await beat(wait(quick() ? 0 : 560));
    } else {
      const moves = steps.flatMap(s => s.op.op === "move" && "id" in s.op ? [s.op] : []);
      const frames = steps.flatMap(s => s.op.op === "add-frame" ? [s.op.frame] : []);
      const arrows = steps.flatMap(s => s.op.op === "connect" ? [s.op.arrow] : []);
      const adds = steps.flatMap(s => s.op.op === "add-item" ? [s.op.item] : []);
      app.think(`묶는 중 · ${moves.length}개 옮길게요`, true);
      for (const op of moves) {
        const el = nodeOf(op.id), a = before.get(op.id), r = rect(op.id);
        if (!el || !a || !r) continue;
        if (run.yield) { reveal(el); continue; }
        await beat(curMove(cur, a.x + r.w - 18, a.y + 16, null, run));
        el.classList.add("agent-hold");
        const ring = h('<i class="acur-ring"></i>'); cur.appendChild(ring);
        if (!reduced()) ring.animate([{ transform: "scale(.4)", opacity: 0.9 }, { transform: "scale(1.6)", opacity: 0 }], { duration: 240, easing: E.out }).onfinish = () => ring.remove(); else ring.remove();
        await beat(wait(run.yield ? 0 : 50));
        el.style.transform = "";
        await beat(curMove(cur, op.x + r.w - 18, op.y + 16, { el, dx: a.x - op.x, dy: a.y - op.y }, run));
        reveal(el); el.classList.remove("agent-hold");
        anim(el, [{ transform: "scale(1.03)" }, { transform: "none" }], { duration: 360, easing: E.settle, fill: "none" });
      }
      // the new frame wipes in while the cursor heads for the first connector
      for (const f of frames) {
        const el = nodeOf(f.id);
        if (el) { const a = quick() ? null : el.animate([{ clipPath: "inset(0 100% 0 0 round 18px)" }, { clipPath: "inset(0 0 0 0 round 18px)" }], { duration: 360, easing: E.out }); if (a) run.anims.push(a); reveal(el); }
      }
      // finished promises are taken when each draw starts: after onfinish cancels it, a.finished would be a new, never-settling promise
      const draws: Promise<void>[] = [];
      if (arrows.length) {
        app.think("연결 찾는 중", true);
        const first = arrows[0], last = arrows[arrows.length - 1], ra = first && rect(first.from), rb = last && rect(last.to);
        if (ra && !run.yield) await beat(curMove(cur, ra.x + ra.w / 2, ra.y + ra.h / 2, null, run));
        arrows.forEach((ar, i) => {
          const pth = links.querySelector<SVGPathElement>(`[data-l="${CSS.escape(ar.id)}"]`), lab = $<HTMLElement>(`.wl-lab[data-l="${CSS.escape(ar.id)}"]`, world);
          const clear = () => { if (pth) { pth.style.strokeDasharray = ""; pth.style.strokeDashoffset = ""; } };
          if (pth && !quick()) {
            const len = pth.getTotalLength();
            const a = pth.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: 360, delay: i * 90, easing: E.out, fill: "forwards" });
            draws.push(done(a));
            a.onfinish = () => { clear(); a.cancel(); };
            run.anims.push(a);
          } else clear();
          reveal(lab);
          const la = anim(lab, [{ opacity: 0, transform: "translate(-50%,-50%) scale(.9)" }, { opacity: 1, transform: "translate(-50%,-50%)" }], { duration: 320, delay: quick() ? 0 : 200 + i * 90, easing: E.snap, fill: "backwards" });
          if (la) run.anims.push(la);
        });
        if (rb && !run.yield) void curMove(cur, rb.x + rb.w / 2 - 10, rb.y + rb.h / 2 - 10, null, run);
        const firstDraw = draws[0];
        if (firstDraw) await beat(firstDraw);
      }
      for (const it of adds) {
        app.think("스티키 쓰는 중", true);
        if (!run.yield) await beat(curMove(cur, it.x + 150, it.y + 20, null, run));
        const el = nodeOf(it.id); reveal(el);
        if (el && !run.yield) { const t = landSticky(el, 0); await beat(wait(Math.min(t, 520))); }
      }
      await beat(Promise.all(draws));
    }
    $$(".wtrail", world).forEach(t => (t as HTMLElement).style.opacity = "");
    if (!quick()) await beat(done(cur.animate([{ opacity: 1 }, { opacity: 0, transform: `translate(${curPos.x + 60}px, ${curPos.y - 40}px) scale(calc(1 / var(--z, 1)))` }], { duration: 180, easing: E.out, fill: "forwards" })));
  }
  function counts(pid: string) {
    const p = m().proposals.find(x => x.id === pid), c = { move: 0, link: 0, add: 0, frame: 0 };
    for (const s of p?.steps ?? []) if (s.status === "pending") { const o = s.op.op; if (o === "move") c.move++; else if (o === "connect") c.link++; else if (o === "add-frame") c.frame++; else if (o === "add-item") c.add++; }
    return c;
  }
  let oneByOne = false;
  const stepTarget = (op: ProposalView["steps"][number]["op"]): string => op.op === "move" && "id" in op ? op.id : op.op === "add-item" ? op.item.id : op.op === "add-frame" ? op.frame.id : op.op === "connect" ? op.arrow.id : "";
  function renderReview() {
    const r = $("#d-review", host);
    if (!r) return;
    const p = pendingProposal();
    if (!p || busy) { r.hidden = true; r.classList.toggle("one", false); if (world.classList.contains("listing")) { world.classList.remove("listing"); queueLinks(); } oneByOne = false; return; }
    const n = counts(p.id);
    const parts = [n.move && `이동 ${n.move}`, n.frame && `프레임 ${n.frame}`, n.link && `연결 ${n.link}`, n.add && `${p.kind === "board-quiz" ? "카드" : "스티키"} ${n.add}`].filter(Boolean).join(" · ");
    const html = oneByOne
      ? `<div class="rv-h">${orb()}<span class="rv-t"><b>하나씩 고르기</b><small>${p.pending}개 남음 · 줄에 올리면 보드에서 보여요</small></span></div><ol class="rv-steps">${p.steps.filter(s => s.status === "pending").map(s => `<li class="rv-step" data-target="${esc(stepTarget(s.op))}"><span class="rv-l">${esc(s.label)}</span>${s.sourceId ? `<button type="button" class="btn sm quiet" data-src="${esc(s.sourceId)}">원문</button>` : ""}<button type="button" class="btn sm volt" data-step-ok="${esc(s.id)}" aria-label="${esc(s.label)} 수락">✓</button><button type="button" class="btn sm ghost" data-step-no="${esc(s.id)}" aria-label="${esc(s.label)} 거절">✕</button></li>`).join("")}</ol><div class="rv-f"><button type="button" class="btn sm volt" data-rv="all">나머지 모두 수락</button><button type="button" class="btn sm quiet" data-rv="no">나머지 거절</button></div>`
      : `${orb()}<span class="rv-t"><b>${parts} 제안</b><small>점선은 아직 제안이에요 · 수락 전에는 내 보드가 아니에요</small></span><button type="button" class="btn sm volt" data-rv="all">모두 수락 <kbd>↵</kbd></button><button type="button" class="btn sm ghost" data-rv="one">하나씩</button><button type="button" class="btn sm quiet" data-rv="no">거절 <kbd>Esc</kbd></button>`;
    if (r.dataset.html !== html) { r.innerHTML = html; r.dataset.html = html; }
    r.classList.toggle("one", oneByOne);
    // the list carries each link's ✓ / ✕ and 원문, so the canvas pills step aside; labels shown again are re-placed
    if (world.classList.contains("listing") !== oneByOne) { world.classList.toggle("listing", oneByOne); queueLinks(); }
    r.hidden = false;
  }
  function flashReview() {
    const r = $("#d-review", host);
    if (!r || r.hidden) return;
    const kf = r.classList.contains("one") ? [{ opacity: 0, transform: "translateX(16px)" }, { opacity: 1, transform: "none" }] : [{ opacity: 0, transform: "translate(-50%, 16px)" }, { opacity: 1, transform: "translate(-50%, 0)" }];
    anim(r, kf, { duration: 350, easing: E.sheet, fill: "none" });
  }
  /** Hovering or focusing a one-by-one row lights the card, frame or connector it would change. */
  function onReviewHover(e: Event) {
    $$(".rv-hl", world).forEach(x => x.classList.toggle("rv-hl", false));
    links.querySelectorAll(".rv-hl").forEach(x => x.classList.toggle("rv-hl", false));
    const row = e.type === "pointerout" || e.type === "focusout" ? null : closest<HTMLElement>(e, ".rv-step");
    const id = row?.dataset.target;
    if (!id) return;
    nodeOf(id)?.classList.add("rv-hl");
    $(`.wl-lab[data-l="${CSS.escape(id)}"]`, world)?.classList.add("rv-hl");
    links.querySelector(`[data-l="${CSS.escape(id)}"]`)?.classList.add("rv-hl");
  }
  function acceptAll() {
    const p = pendingProposal();
    if (!p) return;
    const stickies = p.steps.filter(s => s.status === "pending" && s.op.op === "add-item").map(s => s.op.op === "add-item" ? s.op.item.id : "");
    app.act("board", () => ctx.actions.agent.accept(p.id));
    reconcile();
    for (const id of stickies) { const tx = nodeOf(id)?.querySelector(".ws-text"); anim(tx, [{ opacity: 0.4, fontWeight: 300 }, { opacity: 1, fontWeight: 600 }], { duration: 280, fill: "none" }); }
    $$<SVGPathElement>("path.wl.ag", links).forEach(pth => anim(pth, [{ strokeWidth: 4 }, { strokeWidth: 2 }], { duration: 400, fill: "none" }));
    const turn = m().undo?.turn;
    toast("수락함 · 이제 내 보드의 것이에요", { action: "되돌리기", key: "⌘Z", orb: true, onAction: () => { if (turn !== undefined) ctx.actions.agent.undo(turn); } });
  }
  async function rejectAll() {
    const p = pendingProposal();
    if (!p) return;
    const added = p.steps.filter(s => s.status === "pending").flatMap(s => s.op.op === "add-item" ? [s.op.item.id] : s.op.op === "add-frame" ? [s.op.frame.id] : []);
    const leaving = added.map(nodeOf).filter((x): x is HTMLElement => !!x);
    leaving.forEach(el => el.classList.add("leaving"));
    await Promise.all(leaving.map(el => done(anim(el, [{ opacity: 1 }, { opacity: 0, transform: "scale(.96)" }], { duration: 200 }))));
    leaving.forEach(el => el.remove());
    const before = new Map(B().items.map(i => [i.id, { x: i.x, y: i.y }]));
    app.act("board", () => ctx.actions.agent.reject(p.id));
    reconcile();
    for (const it of B().items) {
      const a = before.get(it.id), e = nodeOf(it.id);
      if (a && e && (a.x !== it.x || a.y !== it.y)) anim(e, [{ translate: `${a.x - it.x}px ${a.y - it.y}px` }, { translate: "0 0" }], { duration: 280, easing: E.io, fill: "none" });
    }
    toast("제안을 모두 거절했어요 · 보드는 그대로예요");
  }
  function decideStep(stepId: string, ok: boolean) {
    const p = pendingProposal();
    if (!p) return;
    app.act("board", () => ok ? ctx.actions.agent.accept(p.id, stepId) : ctx.actions.agent.reject(p.id, stepId));
    reconcile();
  }

  function onClick(e: MouseEvent) {
    const b = closest<HTMLElement>(e, "button");
    if (!b) return;
    if (b.dataset.stepOk) { decideStep(b.dataset.stepOk, true); return; }
    if (b.dataset.stepNo) { decideStep(b.dataset.stepNo, false); return; }
    if (b.dataset.rv === "all") { oneByOne = false; acceptAll(); return; }
    if (b.dataset.rv === "no") { void rejectAll(); return; }
    if (b.dataset.rv === "one") { oneByOne = true; renderReview(); flashReview(); if (innerWidth >= 720) fit(null, true, 372); return; }
    if (b.dataset.openNote) { app.go("notes", b.dataset.openNote); return; }
    if (b.dataset.tool) { setTool(b.dataset.tool); return; }
    if (b.id === "d-agent-btn") { void agent("board-arrange"); return; }
    if (b.id === "d-empty-agent") { ctx.actions.board.reset(); life.timeout(() => { fit(null, false); void agent("board-arrange"); }, 300); return; }
    if (b.id === "d-tray-btn") { toggleTray(); return; }
    if (b.id === "exportBtn") { toast(app.live() ? "내보내기는 아직 연결 전이에요 · 보드는 이 브라우저에 저장돼 있어요" : `${esc(B().title)}를 PNG로 내보냈어요 · 원문 줄 포함 (데모)`); return; }
    if (b.dataset.z === "+") zoomAt(1.2, null, null, true); else if (b.dataset.z === "-") zoomAt(1 / 1.2, null, null, true); else if (b.dataset.z === "fit") fit(null, true);
  }

  /** Cards sent from 오늘 land once with a spring drop when the board is next shown. */
  function landSent() {
    const sent = B().items.filter(i => i.type === "card" && i.from && B().tray.some(t => t.item.id === i.from && t.sentFromToday) && !landed.has(i.id));
    sent.forEach((it, i) => { landed.add(it.id); anim(nodeOf(it.id), [{ transform: "translateY(-40px) rotate(-4deg)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 480, delay: 200 + i * 60, easing: E.settle, fill: "backwards" }); });
    if (sent.length) toast(`오늘에서 보낸 카드 ${sent.length}장이 도착했어요`, { ms: 2600 });
  }

  return {
    mount(el) {
      host = el;
      const live = app.live();
      if (live) life.add(bindBoardQuiz(host, ctx));
      host.innerHTML = `
      <div class="wb" id="d-wb" tabindex="0" aria-label="보드 캔버스">
        <div class="wb-world" id="d-world"><svg class="wb-links" id="d-links" aria-hidden="true"><defs>
          <marker id="d-ah" viewBox="0 0 12 12" refX="9" refY="6" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M2 2 L10 6 L2 10" fill="none" stroke="context-stroke" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></marker>
        </defs></svg></div>
        <div class="wb-box" id="d-wb-box" hidden></div>
      </div>
      <header class="wb-head">
        <div class="wb-name"><button type="button" class="btn quiet sm icon" id="d-tray-btn" aria-label="수집함 열기/닫기" aria-expanded="true">${icon("board")}</button><h2 class="t-section">${esc(B().title)}</h2><span class="t-cap muted">${esc(B().subtitle.replace(/^보드 · /, ""))} · <span id="d-wb-count" class="num"></span></span></div>
        <div class="wb-right">
          <span class="avs"><span class="av me" title="나">${live ? "나" : "하"}</span>${live ? "" : `<span class="av ag" title="에이전트">${orb()}</span>`}</span>
          <div class="zoom"><button type="button" class="btn quiet sm icon" data-z="-" aria-label="축소">${icon("zout")}</button><button type="button" class="zp num" data-z="fit" title="맞춤 (1)" id="d-zp">100%</button><button type="button" class="btn quiet sm icon" data-z="+" aria-label="확대">${icon("zin")}</button></div>
          <button type="button" class="btn sm ghost" id="exportBtn">${icon("share", "s")}내보내기</button>
        </div>
      </header>
      <aside class="tray" id="d-tray" aria-label="수집함">
        <div class="tray-h"><b class="t-ui">수집함</b><span class="t-cap muted">끌어서 보드에 놓기</span></div>
        ${live ? "<lms-course-dates></lms-course-dates>" : ""}<div class="tray-list" id="d-tray-list"></div>
      </aside>
      <div class="wb-tools" role="toolbar" aria-label="보드 도구">
        ${[["v", "pointer", "선택", "V"], ["h", "hand", "손", "H"], ["s", "sticky", "스티키", "S"], ["t", "text", "텍스트", "T"], ["a", "arrow", "화살표", "A"], ["f", "frame", "프레임", "F"]].map(([k, ic, n, key]) => `<button type="button" class="tl-b" data-tool="${k}" aria-pressed="${k === "v"}" title="${n} (${key})" aria-label="${n}">${icon(ic ?? "", "l")}<kbd>${key}</kbd></button>`).join("")}
        <span class="tl-sep"></span>
        ${live ? '<button type="button" class="btn" data-live-quiz>노트로 퀴즈 만들기</button>' : ""}
        <button type="button" class="tl-agent" id="d-agent-btn" title="${live ? "에이전트 · 아직 연결 전" : "에이전트에게 정리 맡기기 (⌘↵)"}"${live ? ' aria-disabled="true"' : ""}>${orb()}<span>${live ? "에이전트 연결 전" : "정리 맡기기"}</span>${live ? "" : "<kbd>⌘↵</kbd>"}</button>
      </div>
      <div class="selbar" id="d-selbar" hidden>${live ? `<button type="button" data-sa="quiz">퀴즈</button>` : `
        <button type="button" data-sa="ask">${orb()}에이전트에게 묻기</button><span class="tl-sep"></span>
        <button type="button" data-sa="sum">${icon("sum", "s")}요약</button><button type="button" data-sa="link">${icon("link", "s")}연결 찾기</button><button type="button" data-sa="group">${icon("group", "s")}주제별 묶기</button><button type="button" data-sa="note">${icon("note", "s")}노트로 만들기</button><button type="button" data-sa="quiz">${icon("quiz", "s")}퀴즈</button><button type="button" data-sa="date">${icon("cal", "s")}날짜 제안</button>`}<span class="tl-sep"></span><span class="sb-colors">${COLORS.map(c => `<button type="button" class="sb-c c-${c}" data-color="${c}" aria-label="스티키 색 ${c}"></button>`).join("")}</span>
      </div>
      <div class="wb-review" id="d-review" hidden></div>
      <div class="wb-empty" id="d-wb-empty" hidden>${live
        ? `<p class="t-title">아직 붙인 것이 없어요</p><p class="t-label muted">${esc(m().availability.board.reason)}</p><p class="t-label muted">S로 스티키, T로 텍스트, F로 프레임을 직접 붙여 보세요. 수집함은 공지·과제를 읽어 오는 기능이 연결되면 채워져요.</p>`
        : `<p class="t-title">오늘 모은 카드를 여기로 끌어와 보세요</p><p class="t-label muted">왼쪽 수집함에서 카드를 끌어 놓으면 원문 줄도 함께 와요.</p><button type="button" class="btn volt" id="d-empty-agent">${orb()}기본 보드로 되돌리고 에이전트가 배치해 보기</button>`}</div>`;
      wb = must("#d-wb", host); world = must("#d-world", host); links = must<SVGSVGElement>("#d-links", host);
      for (const it of B().items) landed.add(it.id);
      reconcile();
      applyCam();
      if (innerWidth < 720) toggleTray(false);
      host.addEventListener("click", onClick);
      wb.addEventListener("wheel", e => {
        e.preventDefault();
        if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.0022), e.clientX, e.clientY, false);
        else { cam = { ...cam, x: cam.x - e.deltaX, y: cam.y - e.deltaY }; applyCam(); if (sel.size) select([...sel]); }
      }, { passive: false });
      wb.addEventListener("pointerdown", onDown);
      wb.addEventListener("dblclick", onDbl);
      must("#d-tray-list", host).addEventListener("pointerdown", onTrayDown);
      must("#d-tray-list", host).addEventListener("keydown", e => { const t = closest<HTMLElement>(e, ".tray-it"); if (t && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); placeFromTray(t, null); } });
      must("#d-selbar", host).addEventListener("click", onSelbar);
      for (const t of ["pointerover", "pointerout", "focusin", "focusout"]) must("#d-review", host).addEventListener(t, onReviewHover);
      // pinch zoom on touch screens
      const pts = new Map<number, [number, number]>();
      let pinch: { d: number; z: number } | null = null;
      wb.addEventListener("pointerdown", e => { if (e.pointerType === "touch") pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) { const [a, b] = [...pts.values()]; if (a && b) pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: cam.z }; } });
      wb.addEventListener("pointermove", e => {
        if (!pts.has(e.pointerId)) return;
        pts.set(e.pointerId, [e.clientX, e.clientY]);
        if (pinch && pts.size === 2) { const [a, b] = [...pts.values()]; if (!a || !b) return; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); zoomAt((pinch.z * d) / pinch.d / cam.z, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, false); }
      });
      const endPt = (e: PointerEvent) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };
      wb.addEventListener("pointerup", endPt); wb.addEventListener("pointercancel", endPt);
      wb.addEventListener("pointermove", e => { const t = $("#d-me-tag", host); if (t) { const r = wb.getBoundingClientRect(); t.style.transform = `translate(${e.clientX - r.left + 14}px, ${e.clientY - r.top + 16}px)`; t.hidden = false; } });
      life.on(document, "keydown", onKey);
      life.on(document, "keyup", (e: KeyboardEvent) => { if (e.code === "Space" && app.view === "board") { spaceDown = false; wb.classList.remove("panning"); } });
      life.on(window, "resize", () => { if (app.view === "board") drawLinks(); });
    },
    show() {
      requestAnimationFrame(() => {
        if (!fitted) { fitted = true; openAt100(); }
        drawLinks(); landSent();
      });
    },
    hide() { if (busy) yieldAgent(); select([]); },
    change(_vm: ViewModel, c, mine) {
      if (!world) return;
      if (!c.scopes.some(s => s === "board" || s === "agent" || s === "inbox" || s === "notes" || s === "review" || s === "run")) return;
      if (mine && busy) return;
      reconcile();
      if (!mine && app.view === "board") landSent();
    },
  };
}
