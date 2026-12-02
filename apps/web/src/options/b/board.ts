import { bindBoardQuiz } from "../../board-quiz.js";
// Option B 「스튜디오」 — 보드. Ported from trial B js/board.js onto core board ops: a hand-built canvas with
// pan/zoom, M2 magnetic tray drag (원문 줄 travels with the card), stickies in Kcalli, student wires (solid,
// wobbly) vs agent wires (dashed until accepted), and M3: the named agent cursor carries the cards of a real
// core proposal, draws its wires and drops its sticky as one ghost batch → 모두 수락 / 하나씩 / 거절, ⌘Z per turn.
import type { BoardArrowView, BoardFrame, BoardItem, BoardItemView, BoardOp, Change, ProposalView, ViewModel } from "../../core/types.js";
import { cname, isLive, quietly, sw, unavailHTML, type AppB, type ViewMod } from "./app.js";
import { $, $$, AgentCursor, anim, clamp, closest, draw, E, enter, esc, ICON, lerp, must, onControl, reduced, sleep, svgEl, thinkPill, toast, undoToast } from "./kit.js";

const W: Record<BoardItem["type"], number> = { card: 232, note: 232, sticky: 184, text: 220 };
const COLORS = ["mint", "peach", "lilac", "sky", "lemon", "rose"] as const;
/** 정리 맡기기 timing (ms): click → review bar within `budget` (judges: ≤ 4.5s), each cursor move ≤ 800ms.
 *  `hide` is the cursor's exit fade (kit AgentCursor.hide). */
const T = { budget: 3600, read: 280, click: 50, settle: 50, hide: 200 } as const;
type Undo = { ops: BoardOp[] } | { turn: number };
type Pt = { x: number; y: number };

/** `live`: the normal URL — 초기화 empties the student's own board (there is no story to return to). */
export function boardHTML(live = false): string {
  return `<div class="wb" id="wb">
    <div class="wb-tray" id="wbTray" aria-label="수집함"><header><span class="sec">수집함</span><span class="mono dim" id="trayN"></span><button class="icon-btn sm" type="button" data-bact="tray" aria-label="수집함 접기">${ICON("chev")}</button></header>
      <p class="tray-hint">끌어서 보드에 놓으면 원문 줄이 따라와요</p>${live ? "<lms-course-dates></lms-course-dates>" : ""}<div class="tray-list" id="trayList"></div></div>
    <div class="wb-vp" id="wbVp" tabindex="0" aria-label="보드 캔버스" data-tool="select"><div class="wb-world" id="wbWorld"><svg class="wb-wires" id="wbWires" aria-hidden="true"></svg></div></div>
    <div class="wb-top-l"><span class="board-name" id="wbName"></span><span class="mono dim" id="wbMeta"></span><span class="save-ind mono" id="wbSaved">저장됨</span></div>
    <div class="wb-top-r"><div class="agent-room-slot" id="wbThink"></div>
      <div class="zoom"><button class="icon-btn sm" type="button" data-z="-" aria-label="축소">${ICON("minus")}</button><button class="zoom-v mono" type="button" data-z="fit" id="zoomV">100%</button><button class="icon-btn sm" type="button" data-z="+" aria-label="확대">${ICON("plus")}</button></div>
      <button class="btn quiet sm" type="button" data-bact="reset">${live ? "비우기" : "초기화"}</button></div>
    <div class="sel-bar" id="selBar" hidden><button class="sb-agent" type="button" data-sel="tidy">${ICON("agent")}정리 맡기기</button><button type="button" data-sel="quiz">퀴즈</button><button type="button" data-sel="note">노트로 만들기</button><button type="button" data-sel="del">지우기</button></div>
    <div class="review-bar" id="reviewBar" hidden><span class="rv-orb">${ICON("agent")}</span><span class="rv-t" id="reviewText"></span>
      <span class="rv-step" id="rvStep" hidden><button class="btn lime sm" type="button" data-rv="keep">유지</button><button class="btn quiet sm" type="button" data-rv="drop">되돌리기</button></span>
      <button class="btn lime sm" type="button" data-rv="accept">모두 수락 <kbd>↵</kbd></button><button class="btn quiet sm" type="button" data-rv="one">하나씩</button><button class="btn quiet sm" type="button" data-rv="reject">거절 <kbd>Esc</kbd></button></div>
    <div class="toolbar" id="toolbar" role="toolbar" aria-label="보드 도구">
      <button type="button" data-tool="select" class="on" aria-label="선택 V">${ICON("cursor")}<kbd>V</kbd></button><button type="button" data-tool="hand" aria-label="손 H">${ICON("hand")}<kbd>H</kbd></button><span class="tb-sep"></span>
      <button type="button" data-tool="sticky" aria-label="스티키 S">${ICON("sticky")}<kbd>S</kbd></button><button type="button" data-tool="text" aria-label="텍스트 T">${ICON("text")}<kbd>T</kbd></button>
      <button type="button" data-tool="wire" aria-label="화살표 A">${ICON("wire")}<kbd>A</kbd></button><button type="button" data-tool="frame" aria-label="프레임 F">${ICON("frame")}<kbd>F</kbd></button><span class="tb-sep"></span>
      ${live ? '<button type="button" data-live-quiz>노트로 퀴즈 만들기</button>' : ""}
      <button class="tb-agent" type="button" data-bact="tidy">${ICON("agent")}<span>정리 맡기기</span><kbd>⌘↵</kbd></button></div>
    <div class="wb-empty" id="wbEmpty" hidden><p id="wbEmptyT"></p>${live ? `<p class="wb-empty-s dim" id="wbEmptyS"></p><p class="wb-empty-k mono dim">S 스티키 · T 텍스트 · F 프레임 · A 화살표</p>` : `<button class="btn lime" type="button" data-bact="all">${ICON("board")}수집함 전부 올리기</button>`}</div>
  </div>`;
}

export function initBoard(app: AppB): ViewMod {
  const { ctx, life } = app, m = () => app.m(), live = isLive(m());
  if (live) life.add(bindBoardQuiz(must("#v-board"), ctx));
  must("#v-board").innerHTML = boardHTML(live);
  /** Live: the agent is not connected yet — every agent entry says so instead of running a scripted proposal. */
  const agentOff = () => { toast(esc(m().availability.agent.reason)); return true; };
  // the agent entries stay where the student expects them, dimmed and titled with core's reason
  if (live) $$<HTMLElement>("#wb .tb-agent, #wb [data-sel='tidy']").forEach(b => { b.dataset.off = ""; b.title = m().availability.agent.reason; });
  const vp = must("#wbVp"), world = must("#wbWorld"), wires = must<SVGSVGElement & HTMLElement>("#wbWires"), wb = must("#wb");
  let cam = { x: 40, y: 40, z: 1 }, camTouched = false, tool = "select", sel = new Set<string>(), oneByOne = false, booted = false;
  let running: { yield(): void } | null = null;
  const undoStack: Undo[] = [], seenNew = new Set<string>(), holdAt = new Map<string, Pt>(), hidden = new Set<string>();
  const items = () => m().board.items, byId = (id: string) => items().find(i => i.id === id);
  const pendingProposal = (): ProposalView | undefined => m().proposals.find(p => p.kind.startsWith("board") && p.pending > 0);
  const apply = (op: BoardOp, opts: { quiet?: boolean } = {}) => {
    const inv = opts.quiet ? quietly(app, () => ctx.actions.board.apply(op)) : ctx.actions.board.apply(op);
    flashSaved();
    return inv;
  };
  const push = (ops: (BoardOp | null)[]) => { const list = ops.filter((o): o is BoardOp => !!o); if (list.length) undoStack.push({ ops: list }); };
  function flashSaved() { const s = $("#wbSaved"); if (!s) return; s.textContent = "저장됨 · 방금"; anim(s, [{ opacity: .3 }, { opacity: 1 }], { dur: 280 }); }

  // ---------- render (keyed, so drags and settles keep their nodes) ----------
  const posOf = (it: BoardItemView): Pt => holdAt.get(it.id) ?? { x: it.x, y: it.y };
  const rot = (it: BoardItem) => it.type === "sticky" ? it.rot : 0;
  const tf = (it: BoardItemView, extra = "") => { const p = posOf(it); return `translate(${p.x}px, ${p.y}px) rotate(${rot(it)}deg)${extra}`; };
  function itemHTML(it: BoardItemView): string {
    const agent = it.by === "agent" || !!it.pending;
    const one = oneByOne && it.pending ? `<span class="one"><button type="button" data-keep="${it.pending.stepId}">유지</button><button type="button" data-drop="${it.pending.stepId}">되돌리기</button></span>` : "";
    if (it.type === "sticky") return `<div class="st-text" ${it.pending ? "" : 'contenteditable="true"'} spellcheck="false" aria-label="스티키">${esc(it.text)}</div>${it.by === "agent" ? `<span class="derived${it.pending ? " ghost" : ""} st-chip">${ICON("agent")}파생 · 근거</span>` : ""}${one}`;
    if (it.type === "text") return `<div class="tx" contenteditable="true" spellcheck="false">${esc(it.text)}</div>`;
    if (it.type === "note") {
      const page = m().notes.pages[it.noteId];
      return `<div class="ci-h"><span class="kind">${ICON("notes")}노트</span><span class="ci-course">${page ? sw(app, page.courseId) + esc(cname(app, page.courseId)) : ""}</span></div>
        <h4 class="ci-t">${esc(it.title)}</h4><p class="ci-b">${it.lines.map(esc).join("<br>")}</p><a class="ci-open" href="#notes/${esc(it.noteId)}">페이지로 펼치기 ${ICON("arrow")}</a>
        ${agent && it.pending ? `<span class="ai-tag">${ICON("agent")}AI가 배치함</span>` : ""}${one}`;
    }
    const video = !!it.timecode;
    const fresh = it.from && !seenNew.has(it.id) && m().board.tray.find(t => t.item.id === it.from)?.sentFromToday;
    return `<div class="ci-h"><span class="kind${video ? " video" : ""}">${video ? ICON("play") : ""}${esc(it.kind)}</span><span class="ci-course">${sw(app, it.courseId)}${esc(cname(app, it.courseId))}</span></div>
      <h4 class="ci-t">${video ? `<button class="tc mono" type="button" tabindex="-1" data-src="${esc(it.sourceId ?? "")}">${ICON("play")}${esc(it.timecode)}</button>` : ""}${esc(it.title)}</h4>
      <p class="ci-b">${esc(it.body)}</p>
      ${video ? `<div class="wave" aria-hidden="true">${Array.from({ length: 34 }, (_, i) => `<i style="height:${4 + Math.abs(Math.sin(i * 1.7) * 14 + Math.sin(i * .6) * 6)}px"></i>`).join("")}</div>` : ""}
      <div class="src">${it.sourceId ? `<button class="src-l" type="button" data-src="${esc(it.sourceId)}">${esc(it.sourceLabel)}</button>` : `<span>${esc(it.sourceLabel)}</span>`}</div>
      ${agent ? `<span class="ai-tag">${ICON("agent")}${it.by === "agent" ? "AI가 만듦" : "AI가 배치함"}</span>` : ""}${fresh ? `<span class="new-tag">방금</span>` : ""}${one}`;
  }
  const sig = (it: BoardItemView) => JSON.stringify([it, oneByOne, it.type === "card" && it.from ? m().board.tray.find(t => t.item.id === it.from)?.sentFromToday && !seenNew.has(it.id) : 0]);
  function countIn(f: BoardFrame) { return items().filter(i => i.x >= f.x && i.x < f.x + f.w && i.y >= f.y && i.y < f.y + f.h).length; }
  function render() {
    const vm = m(), b = vm.board, editing = document.activeElement?.closest?.("[contenteditable='true']")?.closest(".wb-frame, .wb-item") ?? null;
    must("#wbName").textContent = b.title;
    must("#wbMeta").textContent = `${b.subtitle} · 카드 ${b.items.filter(i => i.type !== "text").length}`;
    $$(".wb-frame", world).forEach(n => { if (n !== editing) n.remove(); });
    for (const f of b.frames) {
      if (editing?.getAttribute("data-id") === f.id) continue;
      const d = document.createElement("div");
      d.className = "wb-frame" + (f.pending ? " ghost" : "") + (hidden.has(f.id) ? " pre" : ""); d.dataset.id = f.id;
      d.style.cssText = `transform:translate(${f.x}px,${f.y}px);width:${f.w}px;height:${f.h}px`;
      d.innerHTML = `<span class="fr-title" ${f.pending ? "" : 'contenteditable="true"'} spellcheck="false">${esc(f.title)}</span><span class="fr-sub dim">${esc(f.sub)}</span><span class="fr-n mono">${countIn(f)}</span>${oneByOne && f.pending ? `<span class="one"><button type="button" data-keep="${f.pending.stepId}">유지</button><button type="button" data-drop="${f.pending.stepId}">되돌리기</button></span>` : ""}`;
      world.insertBefore(d, wires);
    }
    const keep = new Set<string>();
    for (const it of b.items) {
      keep.add(it.id);
      let n = world.querySelector<HTMLElement>(`.wb-item[data-id="${CSS.escape(it.id)}"]`);
      if (!n) { n = document.createElement("div"); n.dataset.id = it.id; world.append(n); }
      n.className = `wb-item ${it.type === "card" || it.type === "note" ? "card-item" : it.type}${it.type === "note" ? " note-card" : ""}${it.pending && it.by === "agent" ? " ghost" : ""}${it.pending ? " pending" : ""}${sel.has(it.id) ? " selected" : ""}${hidden.has(it.id) ? " pre" : ""}`;
      n.style.width = W[it.type] + "px";
      if (it.type === "sticky") n.style.setProperty("--st", `var(--st-${it.color})`);
      const s = sig(it);
      if (n.dataset.sig !== s && n !== editing) { n.innerHTML = itemHTML(it); n.dataset.sig = s; }
      if (n.dataset.drag !== "1") n.style.transform = tf(it);
    }
    $$(".wb-item", world).forEach(n => { if (!keep.has(n.dataset.id ?? "")) n.remove(); });
    renderWires();
    must("#wbEmpty").hidden = b.items.length > 0;
    if (live) { must("#wbEmptyT").textContent = "직접 붙여 보세요"; must("#wbEmptyS").textContent = vm.availability.board.reason; }
    else must("#wbEmptyT").textContent = `오늘 모은 ${b.tray.filter(t => !t.placed).length}건을 여기로 끌어와 보세요.`;
    renderTray(vm); updateSelBar(); renderReview();
  }

  // ---------- wires ----------
  function box(id: string) { const it = byId(id), n = world.querySelector<HTMLElement>(`.wb-item[data-id="${CSS.escape(id)}"]`); if (!it) return null; const p = posOf(it); return { x: p.x, y: p.y, w: n?.offsetWidth || W[it.type], h: n?.offsetHeight || (it.type === "sticky" ? 100 : 150) }; }
  function wirePath(a: BoardArrowView) {
    const A = box(a.from), B = box(a.to);
    if (!A || !B) return null;
    const ac = [A.x + A.w / 2, A.y + A.h / 2], bc = [B.x + B.w / 2, B.y + B.h / 2], dx = bc[0]! - ac[0]!, dy = bc[1]! - ac[1]!;
    const h = Math.abs(dx) > Math.abs(dy) * 0.8, s = Math.sign(h ? dx : dy) || 1;
    const p1 = h ? [s > 0 ? A.x + A.w : A.x, ac[1]!] : [ac[0]!, s > 0 ? A.y + A.h : A.y], p2 = h ? [s > 0 ? B.x : B.x + B.w, bc[1]!] : [bc[0]!, s > 0 ? B.y : B.y + B.h];
    const k = Math.max(40, (h ? Math.abs(p2[0]! - p1[0]!) : Math.abs(p2[1]! - p1[1]!)) * 0.45);
    const c1 = h ? [p1[0]! + s * k, p1[1]!] : [p1[0]!, p1[1]! + s * k], c2 = h ? [p2[0]! - s * k, p2[1]!] : [p2[0]!, p2[1]! - s * k];
    const wob = a.by === "student" ? 6 : 0; // hand-drawn wobble on the student's own wires
    return { d: `M${p1[0]},${p1[1]} C${c1[0]! + wob},${c1[1]! - wob} ${c2[0]! - wob},${c2[1]! + wob} ${p2[0]},${p2[1]}`, p2, ang: Math.atan2(p2[1]! - c2[1]!, p2[0]! - c2[0]!) * 180 / Math.PI,
      pts: [p1, c1, c2, p2] as number[][] };
  }
  const bez = (P: number[][], t: number): [number, number] => {
    const u = 1 - t, at = (k: number) => u * u * u * P[0]![k]! + 3 * u * u * t * P[1]![k]! + 3 * u * t * t * P[2]![k]! + t * t * t * P[3]![k]!;
    return [at(0), at(1)];
  };
  /** B13 · a wire label sits on the curve where it covers no card: it walks t = .5 → .3/.7, then one row off
   *  the curve either side. When the wire runs through a gap narrower than the label, the label folds to its
   *  agent mark on the midpoint (`tight`; the words come back on hover/focus and stay in its title). */
  function labelTf(g: NonNullable<ReturnType<typeof wirePath>>, lb: HTMLElement) {
    lb.classList.remove("tight");
    const w = lb.offsetWidth || 180, h = lb.offsetHeight || 26, pad = 6;
    const boxes = items().filter(i => !hidden.has(i.id)).map(i => box(i.id)).filter((b): b is NonNullable<ReturnType<typeof box>> => !!b);
    const free = (x: number, y: number) => !boxes.some(b => b.x < x + w / 2 + pad && b.x + b.w > x - w / 2 - pad && b.y < y + h / 2 + pad && b.y + b.h > y - h / 2 - pad);
    for (let step = 0; step <= 1; step++) for (const t of [.5, .4, .6, .3, .7]) {
      const [x, y] = bez(g.pts, t);
      for (const [dx, dy] of step ? [[0, -(h + 4)], [0, h + 4]] : [[0, 0], [w * .6 + 8, 0], [-w * .6 - 8, 0]]) if (free(x + dx!, y + dy!)) return `translate(${Math.round(x + dx! - w / 2)}px, ${Math.round(y + dy! - h / 2)}px)`;
    }
    lb.classList.add("tight");
    const [x, y] = bez(g.pts, .5), tw = lb.offsetWidth || 26, th = lb.offsetHeight || 26;
    return `translate(${Math.round(x - tw / 2)}px, ${Math.round(y - th / 2)}px)`;
  }
  function renderWires(animIds: string[] = []) {
    wires.innerHTML = "<defs></defs>";
    $$(".wire-label", world).forEach(n => n.remove());
    for (const a of m().board.arrows) {
      if (hidden.has(a.id)) continue;
      const g = wirePath(a);
      if (!g) continue;
      const cls = a.by === "agent" ? (a.pending ? "agent pending" : "agent ok") : "me";
      const p = svgEl("path", { d: g.d, class: "wire " + cls, "data-id": a.id }, wires);
      const head = svgEl("g", { transform: `translate(${g.p2[0]},${g.p2[1]}) rotate(${g.ang})`, class: "head " + cls }, wires);
      svgEl("path", { d: "M-9,-5 L0,0 L-9,5" }, head);
      let lb: HTMLElement | null = null;
      if (a.label) {
        lb = document.createElement("div"); lb.className = "wire-label" + (a.pending ? " pending" : ""); lb.dataset.id = a.id; lb.title = a.label; lb.tabIndex = 0;
        lb.innerHTML = `${ICON("agent")}<span>${esc(a.label)}</span>${a.pending ? "" : `<b class="okc">${ICON("check")}확정</b>`}${oneByOne && a.pending ? `<span class="one"><button type="button" data-keep="${a.pending.stepId}">유지</button><button type="button" data-drop="${a.pending.stepId}">되돌리기</button></span>` : ""}`;
        if (a.sourceId) lb.dataset.src = a.sourceId;
        world.append(lb); lb.style.transform = labelTf(g, lb);
      }
      if (animIds.includes(a.id) && !reduced()) {
        if (a.pending) { // dashed: reveal through a mask that draws
          const id = "mk-" + a.id, mk = svgEl("mask", { id, maskUnits: "userSpaceOnUse", x: -5000, y: -5000, width: 10000, height: 10000 }, must("defs", wires));
          const mp = svgEl("path", { d: g.d, stroke: "#fff", "stroke-width": 8, fill: "none" }, mk);
          p.setAttribute("mask", `url(#${id})`);
          draw(mp, { dur: 420 }).finished.then(() => p.removeAttribute("mask"), () => undefined);
        } else draw(p, { dur: 420 });
        anim(head, [{ opacity: 0 }, { opacity: 1 }], { dur: 160, delay: 336 });
        if (lb) anim(lb, [{ opacity: 0, scale: ".6" }, { opacity: 1, scale: "1" }], { dur: 380, ease: E.snap, delay: 300 });
      }
    }
  }
  let liveT = 0;
  function renderWiresLive() {
    const now = performance.now(); if (now - liveT < 16) return; liveT = now;
    for (const a of m().board.arrows) {
      const g = wirePath(a), p = $(`path.wire[data-id="${CSS.escape(a.id)}"]`, wires);
      if (!g || !p) continue;
      p.setAttribute("d", g.d); p.nextElementSibling?.setAttribute("transform", `translate(${g.p2[0]},${g.p2[1]}) rotate(${g.ang})`);
      const lb = $(`.wire-label[data-id="${CSS.escape(a.id)}"]`, world); if (lb) lb.style.transform = labelTf(g, lb);
    }
  }
  function animateMoves(before: Map<string, Pt>) {
    if (reduced()) return;
    for (const it of items()) {
      const f = before.get(it.id), n = world.querySelector<HTMLElement>(`.wb-item[data-id="${CSS.escape(it.id)}"]`);
      if (!f || !n || (f.x === it.x && f.y === it.y)) continue;
      n.animate([{ transform: `translate(${f.x}px, ${f.y}px) rotate(${rot(it)}deg)` }, { transform: tf(it) }], { duration: 420, easing: E.settle });
    }
  }
  const positions = () => new Map(items().map(i => [i.id, { x: i.x, y: i.y }]));

  // ---------- camera ----------
  function applyCam() {
    world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.z})`;
    world.style.setProperty("--inv", String(1 / cam.z));
    vp.style.backgroundSize = `${20 * cam.z}px ${20 * cam.z}px`; vp.style.backgroundPosition = `${cam.x}px ${cam.y}px`;
    world.classList.toggle("far", cam.z < 0.5);
    must("#zoomV").textContent = Math.round(cam.z * 100) + "%";
    updateSelBar();
  }
  function fit(animate: boolean) {
    const b = m().board, pts = [...b.frames.map(f => [f.x, f.y, f.x + f.w, f.y + f.h]), ...b.items.map(i => [i.x, i.y, i.x + W[i.type], i.y + (i.type === "sticky" ? 100 : 150)])];
    if (!pts.length || !vp.clientWidth) { cam = { x: 60, y: 60, z: 1 }; applyCam(); return; }
    const x0 = Math.min(...pts.map(p => p[0]!)), y0 = Math.min(...pts.map(p => p[1]!)), x1 = Math.max(...pts.map(p => p[2]!)), y1 = Math.max(...pts.map(p => p[3]!));
    const VW = vp.clientWidth, VH = vp.clientHeight, pad = 40, z = clamp(Math.min((VW - pad * 2) / (x1 - x0), (VH - pad * 2 - 70) / (y1 - y0)), 0.35, 1);
    let to = { x: (VW - (x1 - x0) * z) / 2 - x0 * z, y: Math.max(pad + 30, (VH - 70 - (y1 - y0) * z) / 2 + 20) - y0 * z, z };
    const f0 = b.frames[0], fx = f0?.x ?? x0, fy = f0?.y ?? y0;
    if (!animate && z < 1) { // opening view: a readable 100% on the first frame at every width (fit-all gave 91% and 11px labels)
      to = VW < 600 ? { z: 1, x: 12 - fx, y: 64 - fy } : { z: 1, x: pad - fx, y: pad + 30 - fy };
    } else if (VW < 600) { // phone overview: stay readable (≥ 90%) on the first frame; pinch or pan for the rest
      const fz = clamp((VW - 24) / (f0?.w ?? VW), 0.9, 1);
      to = { z: fz, x: 12 - fx * fz, y: 64 - fy * fz };
    }
    if (!animate || reduced()) { cam = to; applyCam(); return; }
    const from = { ...cam }, t0 = performance.now();
    const step = (t: number) => { const k = Math.min(1, (t - t0) / 420), e = 1 - Math.pow(1 - k, 3); cam = { x: lerp(from.x, to.x, e), y: lerp(from.y, to.y, e), z: lerp(from.z, to.z, e) }; applyCam(); if (k < 1) life.frame(step); };
    life.frame(step);
  }
  function zoomAt(f: number, sx: number, sy: number) {
    const nz = clamp(cam.z * f, 0.3, 2.2), wx = (sx - cam.x) / cam.z, wy = (sy - cam.y) / cam.z;
    cam = { x: sx - wx * nz, y: sy - wy * nz, z: nz }; camTouched = true; applyCam();
  }
  const toWorld = (cx: number, cy: number): [number, number] => { const r = vp.getBoundingClientRect(); return [(cx - r.left - cam.x) / cam.z, (cy - r.top - cam.y) / cam.z]; };
  const toScreen = (wx: number, wy: number): [number, number] => { const r = vp.getBoundingClientRect(); return [r.left + cam.x + wx * cam.z, r.top + cam.y + wy * cam.z]; };
  life.on(vp, "wheel", e => {
    e.preventDefault();
    const r = vp.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.0022), e.clientX - r.left, e.clientY - r.top);
    else { cam.x -= e.deltaX; cam.y -= e.deltaY; camTouched = true; applyCam(); }
  }, { passive: false });
  $$<HTMLElement>("[data-z]", wb).forEach(b => life.on(b, "click", () => { const z = b.dataset.z; if (z === "fit") { camTouched = false; fit(true); return; } zoomAt(z === "+" ? 1.2 : 1 / 1.2, vp.clientWidth / 2, vp.clientHeight / 2); }));

  // ---------- pointer: drag, pan, marquee, tools ----------
  let spaceDown = false;
  life.on(window, "keydown", e => { if (e.code === "Space" && app.view === "board" && !(e.target as Element).closest?.("[contenteditable='true'], input, textarea")) { spaceDown = true; vp.classList.add("panning"); e.preventDefault(); } });
  life.on(window, "keyup", e => { if (e.code === "Space") { spaceDown = false; vp.classList.remove("panning"); } });
  const capture = (e: PointerEvent, el: HTMLElement, mv: (ev: PointerEvent) => void, up: (ev: PointerEvent) => void) => {
    try { el.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
    const end = (ev: PointerEvent) => { el.removeEventListener("pointermove", mv); el.removeEventListener("pointerup", end); el.removeEventListener("pointercancel", end); up(ev); };
    el.addEventListener("pointermove", mv); el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
  };
  // two-finger pinch: zoom around the fingers' midpoint; a running one-finger pan re-bases when it ends
  const touches = new Map<number, Pt>();
  let pinch: { d: number } | null = null, pinchGen = 0;
  const spread = () => { const [a, b] = [...touches.values()]; return a && b ? { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null; };
  life.on(vp, "pointerdown", e => {
    if (e.pointerType !== "touch") return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const s = touches.size === 2 ? spread() : null;
    if (s) { pinch = { d: s.d }; pinchGen++; }
  }, { capture: true });
  life.on(vp, "pointermove", e => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const s = pinch ? spread() : null;
    if (!pinch || !s) return;
    const r = vp.getBoundingClientRect();
    zoomAt(s.d / pinch.d, s.x - r.left, s.y - r.top); pinch.d = s.d;
  });
  const touchEnd = (e: PointerEvent) => { if (!touches.delete(e.pointerId)) return; if (touches.size < 2 && pinch) { pinch = null; pinchGen++; } };
  life.on(window, "pointerup", touchEnd); life.on(window, "pointercancel", touchEnd);
  life.on(vp, "pointerdown", e => {
    running?.yield();
    if (e.pointerType === "touch" && touches.size > 1) return; // the second finger belongs to the pinch
    const t = e.target as Element, itemEl = t.closest<HTMLElement>(".wb-item");
    if (e.button === 1 || tool === "hand" || spaceDown || (e.pointerType === "touch" && !itemEl)) { pan(e); return; }
    if (t.closest("[contenteditable='true']") && itemEl?.classList.contains("selected") && t === document.activeElement) return;
    if (t.closest(".fr-title, .wire-label button, .ci-open, .one, [data-src]")) return;
    if (tool === "sticky" || tool === "text") { e.preventDefault(); const [wx, wy] = toWorld(e.clientX, e.clientY); addNote(wx, wy, tool === "text"); setTool("select"); return; }
    if (tool === "wire" && itemEl) { wireDrag(e, itemEl); return; }
    if (tool === "frame" && !itemEl) { frameDrag(e); return; }
    if (itemEl) { itemDrag(e, itemEl); return; }
    marquee(e);
  });
  function pan(e: PointerEvent) {
    let x0 = e.clientX, y0 = e.clientY, c0 = { ...cam }, gen = pinchGen;
    vp.classList.add("panning");
    capture(e, vp, ev => {
      if (pinch) return;
      if (gen !== pinchGen) { gen = pinchGen; x0 = ev.clientX; y0 = ev.clientY; c0 = { ...cam }; return; } // a pinch just ended: re-base
      cam.x = c0.x + ev.clientX - x0; cam.y = c0.y + ev.clientY - y0; camTouched = true; applyCam();
    }, () => { if (!spaceDown) vp.classList.remove("panning"); });
  }
  function itemDrag(e: PointerEvent, node: HTMLElement) {
    const id = node.dataset.id ?? "", it = byId(id);
    if (!it) return;
    if (it.pending) { toast("에이전트 제안은 수락하거나 되돌린 다음에 옮길 수 있어요"); return; }
    if (e.shiftKey) { if (sel.has(id)) sel.delete(id); else sel.add(id); markSel(); return; }
    if (!sel.has(id)) { sel = new Set([id]); markSel(); }
    const group = [...sel].map(byId).filter((g): g is BoardItemView => !!g && !g.pending);
    const start = group.map(g => ({ g, x: g.x, y: g.y, n: world.querySelector<HTMLElement>(`.wb-item[data-id="${CSS.escape(g.id)}"]`)! })).filter(s => s.n);
    const x0 = e.clientX, y0 = e.clientY, gen = pinchGen; let moved = false, vx = 0, lastX = e.clientX, tilt = 0, lift = 1, raf = 0, dx = 0, dy = 0;
    const pinched = () => !!pinch || gen !== pinchGen; // a second finger turned this touch into a pinch: the card stays put
    start.forEach(s => { s.n.classList.add("lifted"); s.n.dataset.drag = "1"; holdAt.set(s.g.id, { x: s.x, y: s.y }); });
    const frame = () => {
      tilt = lerp(tilt, clamp(vx * 0.05, -6, 6), 0.2); lift = lerp(lift, 1.04, 0.35); vx *= 0.85;
      start.forEach(s => { const p = { x: s.x + dx, y: s.y + dy }; holdAt.set(s.g.id, p); s.n.style.transform = `translate(${p.x}px, ${p.y}px) rotate(${rot(s.g) + tilt + (s.g.type === "sticky" ? 2 : 0)}deg) scale(${lift})`; });
      renderWiresLive(); raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    life.add(() => cancelAnimationFrame(raf));
    capture(e, node, ev => {
      if (pinched()) { dx = dy = vx = 0; moved = false; return; }
      dx = (ev.clientX - x0) / cam.z; dy = (ev.clientY - y0) / cam.z;
      if (!moved && Math.hypot(dx, dy) > 2) moved = true;
      vx = ev.clientX - lastX; lastX = ev.clientX;
    }, () => {
      cancelAnimationFrame(raf);
      if (pinched()) { dx = dy = 0; moved = false; }
      const ops: (BoardOp | null)[] = [];
      start.forEach(s => {
        s.n.classList.remove("lifted"); delete s.n.dataset.drag; holdAt.delete(s.g.id);
        const from = s.n.style.transform;
        const to = moved ? { x: Math.round((s.x + dx) / 8) * 8, y: Math.round((s.y + dy) / 8) * 8 } : { x: s.x, y: s.y }; // library demo.js 8px snap
        const target = `translate(${to.x}px, ${to.y}px) rotate(${rot(s.g)}deg)`;
        s.n.style.transform = target;
        if (!reduced()) s.n.animate([{ transform: from }, { transform: target }], { duration: 420, easing: E.settle });
        if (moved) ops.push(apply({ op: "move", id: s.g.id, x: to.x, y: to.y }, { quiet: true }));
      });
      if (moved) { push(ops); renderWires(); updateFrameCounts(); }
      else if (e.detail >= 2) { const ed = node.querySelector<HTMLElement>("[contenteditable='true']"); if (ed) { ed.focus(); caretEnd(ed); } }
      updateSelBar();
    });
  }
  function caretEnd(ed: HTMLElement) { const r = document.createRange(); r.selectNodeContents(ed); r.collapse(false); const s = getSelection(); s?.removeAllRanges(); s?.addRange(r); }
  function updateFrameCounts() { m().board.frames.forEach(f => { const n = $(`.wb-frame[data-id="${CSS.escape(f.id)}"] .fr-n`, world); if (n) n.textContent = String(countIn(f)); }); }
  function marquee(e: PointerEvent) {
    const r = vp.getBoundingClientRect(), x0 = e.clientX - r.left, y0 = e.clientY - r.top, mq = document.createElement("div");
    mq.className = "marquee"; vp.append(mq);
    if (!e.shiftKey) { sel.clear(); markSel(); }
    (document.activeElement as HTMLElement | null)?.closest?.("#wb") && (document.activeElement as HTMLElement).blur();
    capture(e, vp, ev => {
      const x1 = ev.clientX - r.left, y1 = ev.clientY - r.top, L = Math.min(x0, x1), T = Math.min(y0, y1), MW = Math.abs(x1 - x0), MH = Math.abs(y1 - y0);
      Object.assign(mq.style, { left: L + "px", top: T + "px", width: MW + "px", height: MH + "px" });
      const wx0 = (L - cam.x) / cam.z, wy0 = (T - cam.y) / cam.z, wx1 = wx0 + MW / cam.z, wy1 = wy0 + MH / cam.z;
      sel = new Set(items().filter(i => { const b = box(i.id)!; return b.x < wx1 && b.x + b.w > wx0 && b.y < wy1 && b.y + b.h > wy0; }).map(i => i.id));
      markSel();
    }, () => { mq.remove(); updateSelBar(); });
  }
  function markSel() { $$(".wb-item", world).forEach(n => n.classList.toggle("selected", sel.has(n.dataset.id ?? ""))); updateSelBar(); }
  function updateSelBar() {
    const bar = $("#selBar");
    if (!bar) return;
    const its = [...sel].map(byId).filter((i): i is BoardItemView => !!i);
    if (!its.length || running) { bar.hidden = true; return; }
    const bs = its.map(i => box(i.id)!), x0 = Math.min(...bs.map(b => b.x)), x1 = Math.max(...bs.map(b => b.x + b.w)), y0 = Math.min(...bs.map(b => b.y));
    const wr = wb.getBoundingClientRect(), [sx, sy] = toScreen((x0 + x1) / 2, y0), was = bar.hidden;
    bar.hidden = false;
    bar.style.left = clamp(sx - wr.left, bar.offsetWidth / 2 + 8, wr.width - bar.offsetWidth / 2 - 8) + "px"; bar.style.top = Math.max(56, sy - wr.top - 52) + "px";
    if (was) enter(bar, { y: 6, dur: 180 });
  }
  function wireDrag(e: PointerEvent, fromNode: HTMLElement) {
    const from = fromNode.dataset.id ?? "", tmp = svgEl("path", { class: "wire me drafting" }, wires);
    capture(e, vp, ev => { const b = box(from); if (!b) return; const [wx, wy] = toWorld(ev.clientX, ev.clientY); tmp.setAttribute("d", `M${b.x + b.w / 2},${b.y + b.h / 2} L${wx},${wy}`); }, ev => {
      tmp.remove();
      const target = document.elementsFromPoint(ev.clientX, ev.clientY).map(n => n.closest<HTMLElement>(".wb-item")).find(n => n && n.dataset.id !== from);
      if (target?.dataset.id) { const id = "w" + Date.now().toString(36); push([apply({ op: "connect", arrow: { id, from, to: target.dataset.id, label: "", sourceId: null, by: "student" } })]); renderWires([id]); }
      setTool("select");
    });
  }
  function frameDrag(e: PointerEvent) {
    const [x0, y0] = toWorld(e.clientX, e.clientY), d = document.createElement("div");
    d.className = "wb-frame drafting"; world.insertBefore(d, wires);
    let w = 120, h = 80;
    const place = () => { d.style.cssText = `transform:translate(${x0}px,${y0}px);width:${w}px;height:${h}px`; };
    place();
    capture(e, vp, ev => { const [x1, y1] = toWorld(ev.clientX, ev.clientY); w = Math.max(120, x1 - x0); h = Math.max(80, y1 - y0); place(); }, () => {
      d.remove();
      push([apply({ op: "add-frame", frame: { id: "f" + Date.now().toString(36), x: Math.round(x0), y: Math.round(y0), w: Math.round(w), h: Math.round(h), title: "새 프레임", sub: "", slots: [], by: "student" } })]);
      setTool("select");
    });
  }
  function addNote(wx: number, wy: number, isText: boolean) {
    const n = items().filter(i => i.type === "sticky").length;
    const it: BoardItem = isText ? { id: "t" + Date.now().toString(36), type: "text", x: Math.round(wx / 8) * 8, y: Math.round(wy / 8) * 8, text: "텍스트", by: "student" }
      : { id: "s" + Date.now().toString(36), type: "sticky", color: COLORS[n % COLORS.length]!, x: Math.round((wx - 85) / 8) * 8, y: Math.round((wy - 40) / 8) * 8, text: "", rot: Math.round((Math.random() - .5) * 30) / 10, by: "student" };
    push([apply({ op: "add-item", item: it })]);
    const node = world.querySelector<HTMLElement>(`.wb-item[data-id="${it.id}"]`);
    if (node && !reduced()) node.animate([{ transform: `translate(${it.x}px, ${it.y}px) rotate(${rot(it)}deg) scale(.86)`, opacity: 0 }, { transform: `translate(${it.x}px, ${it.y}px) rotate(${rot(it)}deg)`, opacity: 1 }], { duration: 380, easing: E.snap });
    const ed = node?.querySelector<HTMLElement>("[contenteditable]");
    if (ed) { ed.focus(); if (isText) caretEnd(ed); }
  }
  // text edits are saved on input (debounced) without re-rendering the node being typed in
  let editT = 0;
  life.on(world, "input", e => {
    const t = e.target as HTMLElement, n = t.closest<HTMLElement>(".wb-item");
    if (!n) return;
    renderWiresLive();
    clearTimeout(editT);
    editT = life.timeout(() => { const id = n.dataset.id ?? "", text = t.innerText.replace(/\n$/, ""); if (byId(id)) apply({ op: "update-item", id, text }, { quiet: true }); }, 350) as unknown as number;
  });
  life.on(world, "focusout", e => {
    const t = e.target as HTMLElement, fr = t.closest<HTMLElement>(".wb-frame"), st = t.closest<HTMLElement>(".wb-item.sticky");
    if (fr && t.classList.contains("fr-title")) { const f = m().board.frames.find(x => x.id === fr.dataset.id), title = t.innerText.trim(); if (f && title && title !== f.title) push([apply({ op: "update-frame", id: f.id, title }, { quiet: true })]); }
    if (st) {
      clearTimeout(editT);
      const it = byId(st.dataset.id ?? ""), text = (st.querySelector<HTMLElement>(".st-text")?.innerText ?? "").trim();
      if (it && it.type === "sticky" && !it.pending) {
        if (!text) push([apply({ op: "remove", ids: [it.id] })]);
        else if (text !== it.text) push([apply({ op: "update-item", id: it.id, text }, { quiet: true })]);
      }
    }
  });
  function setTool(t: string) { tool = t; $$("#toolbar [data-tool]").forEach(b => b.classList.toggle("on", b.dataset.tool === t)); vp.dataset.tool = t; }
  $$<HTMLElement>("#toolbar [data-tool]").forEach(b => life.on(b, "click", () => setTool(b.dataset.tool ?? "select")));
  function removeSelection() {
    const ids = [...sel].filter(id => !byId(id)?.pending);
    if (!ids.length) return;
    push([apply({ op: "remove", ids })]); sel.clear();
    toast("지웠어요 · 학생이 지운 것이에요 (에이전트는 묻지 않고 지우지 않아요) · ⌘Z");
  }
  /** ⌘Z: the newest entry of this board's own stack; an agent turn already undone elsewhere (toast, panel) is
   *  skipped. With an empty stack it falls back to the core's latest undoable board turn (e.g. after a reload). */
  function undo() {
    if (pendingProposal()) { rejectAll(); return; }
    const before = positions();
    for (let u = undoStack.pop(); u; u = undoStack.pop()) {
      if (!("turn" in u)) { for (const op of [...u.ops].reverse()) ctx.actions.board.apply(op); animateMoves(before); return; }
      if (ctx.actions.agent.undo(u.turn)) { toast("에이전트 실행 한 번을 통째로 되돌렸어요"); animateMoves(before); return; }
    }
    const last = boardTurn();
    if (last && ctx.actions.agent.undo(last.turn)) { toast("에이전트 실행 한 번을 통째로 되돌렸어요"); animateMoves(before); return; }
    toast("되돌릴 게 없어요");
  }
  /** The core's latest undoable agent turn, when it changed this board. */
  const boardTurn = () => { const u = m().undo; return u && !u.undone && u.inverses.some(i => i.target === "board") ? u : null; };
  const canUndoAgent = () => undoStack.some(u => "turn" in u) || !!boardTurn();

  // ---------- 수집함 tray + M2 magnetic drag ----------
  function renderTray(vm: ViewModel) {
    // live: nothing is collected yet, so the tray's count is 모름 and it says what is missing (never '다 올렸어요')
    if (live) { must("#trayN").textContent = "모름"; must("#trayList").innerHTML = unavailHTML(vm.availability.inbox.reason, "tray-empty"); return; }
    const list = vm.board.tray.filter(t => !t.placed);
    must("#trayN").textContent = `오늘 ${list.length}`;
    must("#trayList").innerHTML = list.map(({ item: it }) => `<div class="tray-item" data-tid="${it.id}" tabindex="0" role="button" aria-label="${esc(it.title)} — 끌어서 보드에 놓기, Enter로 바로 올리기">
      <div class="ti-h"><span class="kind ${it.kind === "휴강" ? "off" : it.kind === "영상에서만" ? "video" : ""}">${it.kind === "영상에서만" ? ICON("play") : ""}${esc(it.kind)}</span><span class="ci-course">${sw(app, it.courseId)}${esc(cname(app, it.courseId))}</span></div>
      <b>${esc(it.title)}</b><span class="src"><span>${esc(it.source.label)}</span></span></div>`).join("") || `<p class="tray-empty">다 올렸어요. 새로 온 건 내일 07:30에 와요.</p>`;
  }
  function slotsFor() {
    const out: { x: number; y: number; w: number; h: number; f: string }[] = [];
    for (const f of m().board.frames) {
      const cols = Math.max(1, Math.floor((f.w - 16) / 236));
      for (let r = 0; r < 3; r++) for (let c = 0; c < cols; c++) {
        const s = { x: f.x + 32 + c * 236, y: f.y + 56 + r * 150, w: 220, h: 118, f: f.id };
        const busy = items().some(i => { const b = box(i.id)!; return b.x < s.x + s.w && b.x + b.w > s.x && b.y < s.y + s.h && b.y + b.h > s.y; });
        if (!busy && s.y + s.h < f.y + f.h) out.push(s);
      }
    }
    return out;
  }
  function placeFromTray(itemId: string, at: Pt | null) {
    const before = new Set(items().map(i => i.id));
    const id = ctx.actions.inbox.sendToBoard(itemId);
    if (!id) { toast("이미 보드에 있어요"); return; }
    const ops: (BoardOp | null)[] = [{ op: "remove", ids: [id] }];
    if (at) apply({ op: "move", id, x: at.x, y: at.y });
    undoStack.push({ ops: ops.filter((o): o is BoardOp => !!o) });
    seenNew.add(id); void before;
    const it = byId(id);
    toast(`<span>‘${esc(it?.type === "card" ? it.title : "")}’ — 원문 줄과 함께 올렸어요</span>`);
  }
  const trayList = must("#trayList"), reviewBar = must("#reviewBar"), selBar = must("#selBar");
  life.on(trayList, "keydown", e => { const ti = closest<HTMLElement>(e, ".tray-item"); if (ti && e.key === "Enter") { e.preventDefault(); placeFromTray(ti.dataset.tid ?? "", null); } });
  life.on(trayList, "pointerdown", e => {
    const ti = closest<HTMLElement>(e, ".tray-item");
    if (!ti || e.button !== 0) return;
    e.preventDefault();
    const tid = ti.dataset.tid ?? "", r0 = ti.getBoundingClientRect(), ox = e.clientX - r0.left, oy = e.clientY - r0.top;
    const ghost = ti.cloneNode(true) as HTMLElement;
    ghost.classList.add("tray-ghost"); ghost.style.cssText = `left:0;top:0;width:${r0.width}px;transform:translate(${r0.left}px,${r0.top}px)`; must("#b-float").append(ghost);
    const sibs = $$(".tray-item", must("#trayList")).filter(n => n !== ti), firsts = sibs.map(n => n.getBoundingClientRect().top);
    ti.style.display = "none";
    sibs.forEach((n, i) => { const d = firsts[i]! - n.getBoundingClientRect().top; if (d && !reduced()) n.animate([{ transform: `translateY(${d}px)` }, { transform: "none" }], { duration: 280, easing: E.io }); });
    const slots = slotsFor(), slotEls = slots.map(s => { const n = document.createElement("div"); n.className = "slot"; n.style.cssText = `transform:translate(${s.x}px,${s.y}px);width:${s.w}px;height:${s.h}px`; world.append(n); return n; });
    slotEls.forEach((n, i) => anim(n, [{ opacity: 0 }, { opacity: 1 }], { dur: 180, delay: i * 15 }));
    let px = e.clientX, py = e.clientY, vx = 0, tilt = 0, lift = 1, raf = 0, hot: number | null = null, gx = r0.left, gy = r0.top;
    const frame = () => {
      tilt = lerp(tilt, clamp(vx * 0.05, -6, 6), 0.2); lift = lerp(lift, 1.04, 0.35); vx *= 0.85;
      let tx = px - ox, ty = py - oy, best = 72; hot = null;
      slots.forEach((s, i) => { const [sx, sy] = toScreen(s.x, s.y), d = Math.hypot(tx - sx, ty - sy); if (d < best) { best = d; hot = i; } });
      slotEls.forEach((n, i) => n.classList.toggle("hot", i === hot));
      if (hot !== null) { const [sx, sy] = toScreen(slots[hot]!.x, slots[hot]!.y), k = Math.pow(1 - best / 72, 2) * 0.85; tx = lerp(tx, sx, k); ty = lerp(ty, sy, k); } // magnet (1 − d/72)² · 0.85
      gx = tx; gy = ty;
      ghost.style.transform = `translate(${tx}px, ${ty}px) rotate(${tilt}deg) scale(${lift})`;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const mv = (ev: PointerEvent) => { vx = ev.clientX - px; px = ev.clientX; py = ev.clientY; };
    const up = async (ev: PointerEvent) => {
      removeEventListener("pointermove", mv); removeEventListener("pointerup", up); cancelAnimationFrame(raf);
      const vr = vp.getBoundingClientRect(), over = ev.clientX > vr.left && ev.clientX < vr.right && ev.clientY > vr.top && ev.clientY < vr.bottom && !(ev.target as Element).closest?.(".wb-tray");
      const clean = () => { ghost.remove(); slotEls.forEach(n => n.remove()); };
      if (!over) {
        ti.style.display = ""; const r = ti.getBoundingClientRect();
        await anim(ghost, [{ transform: ghost.style.transform }, { transform: `translate(${r.left}px, ${r.top}px)` }], { dur: 280, ease: E.io }).finished.catch(() => undefined);
        clean(); return;
      }
      const inSlot = hot !== null, s = inSlot ? slots[hot!]! : null;
      let wx: number, wy: number;
      if (s) { wx = s.x; wy = s.y; } else { [wx, wy] = toWorld(gx, gy); wx = Math.round(wx / 8) * 8; wy = Math.round(wy / 8) * 8; }
      const [sx, sy] = toScreen(wx, wy);
      await anim(ghost, [{ transform: ghost.style.transform }, { transform: `translate(${sx}px, ${sy}px) scale(${cam.z * 232 / r0.width})` }], { dur: inSlot ? 380 : 420, ease: inSlot ? E.snap : E.settle }).finished.catch(() => undefined);
      clean();
      placeFromTray(tid, { x: wx, y: wy });
      if (s && !reduced()) { const fl = $(`.wb-frame[data-id="${CSS.escape(s.f)}"] .fr-title`, world); if (fl) anim(fl, [{ transform: "scale(1)" }, { transform: "scale(1.08)" }, { transform: "scale(1)" }], { dur: 360, ease: E.io }); }
    };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
    life.add(() => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); cancelAnimationFrame(raf); });
  });

  // ---------- M3 · agent proposals: cursor carries, draws, drops → one ghost batch ----------
  function worldCursor() {
    const cur = new AgentCursor(world); cur.el.classList.add("in-world");
    const inner = document.createElement("div"); inner.className = "ac-inner"; inner.append(...cur.el.childNodes); cur.el.append(inner);
    return cur;
  }
  function flashReview() { anim($("#reviewBar"), [{ transform: "translate(-50%,0) scale(1)" }, { transform: "translate(-50%,0) scale(1.03)" }, { transform: "translate(-50%,0) scale(1)" }], { dur: 280, ease: E.io }); }
  async function tidy() {
    if (live) { agentOff(); return; }
    if (running) return;
    if (pendingProposal()) { flashReview(); return; }
    sel.clear(); markSel();
    let yielded = false, cur: AgentCursor | null = null, tp: ReturnType<typeof thinkPill> | null = null;
    running = { yield() { if (yielded) return; yielded = true; cur?.hurry(); tp?.set("양보할게요 · 마저 놓는 중"); } };
    const p = quietly(app, () => ctx.actions.agent.propose({ kind: "board-arrange" }));
    if (!p) { running = null; toast(m().board.frames.some(f => f.by === "agent") ? (canUndoAgent() ? "이미 정리한 보드예요 · ⌘Z로 그 실행을 되돌릴 수 있어요" : "이미 정리한 보드예요 · ‘초기화’로 처음 상태로 돌릴 수 있어요") : "정리할 카드가 보드에 없어요"); render(); return; }
    // hold every pending entity where it was; the cursor releases them one by one
    const vm = m();
    vm.board.items.forEach(it => { if (it.pending && it.movedFrom) holdAt.set(it.id, it.movedFrom); else if (it.pending) hidden.add(it.id); });
    vm.board.frames.forEach(f => f.pending && hidden.add(f.id)); vm.board.arrows.forEach(a => a.pending && hidden.add(a.id));
    render();
    tp = thinkPill(must("#wbThink"), "보드 읽는 중"); app.setAgent(true, "보드 정리 중");
    cur = worldCursor(); cur.x = (vp.clientWidth - cam.x) / cam.z + 20; cur.y = -cam.y / cam.z + 40; cur.place(); cur.show();
    must("#selBar").hidden = true;
    const moves = m().board.items.filter(it => it.pending && it.movedFrom), frs = m().board.frames.filter(f => f.pending);
    const arrs = m().board.arrows.filter(x => x.pending), adds = m().board.items.filter(x => x.pending && !x.movedFrom);
    // the judges' budget (tidy ≤ 4.5s, one move ≤ 800ms): every move gets an equal share of what the beats leave
    const beats = T.read + moves.length * (T.click + T.settle) + arrs.length * T.settle + T.hide;
    cur.maxDur = clamp((T.budget - beats) / Math.max(1, moves.length * 2 + frs.length + arrs.length + adds.length), 200, 800);
    await sleep(reduced() ? 0 : T.read);
    tp.set(`묶는 중 · ${moves.length}개 옮길게요`);
    for (const it of moves) {
      const n = world.querySelector<HTMLElement>(`.wb-item[data-id="${CSS.escape(it.id)}"]`), from = it.movedFrom!;
      if (!n) continue;
      const gxo = n.offsetWidth - 18, gyo = 22;
      await cur.moveTo(from.x + gxo, from.y + gyo, null, 0.8);
      cur.click(); await sleep(yielded ? 20 : T.click);
      n.classList.add("lifted", "agent-carry"); n.dataset.drag = "1";
      await cur.moveTo(it.x + gxo, it.y + gyo, { el: n, ox: -gxo, oy: -gyo, r0: rot(it), r1: rot(it) });
      holdAt.delete(it.id); delete n.dataset.drag; n.classList.remove("lifted", "agent-carry");
      n.style.transform = tf(it);
      if (!reduced()) n.animate([{ transform: tf(it, " scale(1.03)") }, { transform: tf(it) }], { duration: 420, easing: E.settle });
      renderWiresLive(); updateFrameCounts();
      await sleep(yielded ? 10 : T.settle);
    }
    if (frs.length) {
      tp.set("묶음 칸 만드는 중");
      for (const f of frs) { await cur.moveTo(f.x + 20, f.y + 20, null, 0.9); hidden.delete(f.id); render(); const n = $(`.wb-frame[data-id="${CSS.escape(f.id)}"]`, world); if (n) anim(n, [{ opacity: 0, clipPath: "inset(0 100% 100% 0 round 14px)" }, { opacity: 1, clipPath: "inset(-4px -4px -4px -4px round 14px)" }], { dur: 420, fill: "none" }); }
    }
    tp.set("연결 긋는 중");
    for (const a of arrs) { // the wire draws out of its source card while the cursor travels to its head
      hidden.delete(a.id); renderWires([a.id]);
      const g = wirePath(a); if (g) await cur.moveTo(g.p2[0]!, g.p2[1]!, null, 0.9);
      await sleep(yielded ? 10 : T.settle);
    }
    tp.set("스티키 남기는 중");
    for (const it of adds) {
      await cur.moveTo(it.x + 40, it.y + 30, null, 0.9);
      hidden.delete(it.id); render();
      const n = world.querySelector(`.wb-item[data-id="${CSS.escape(it.id)}"]`);
      if (n) anim(n, [{ clipPath: "inset(0 100% 100% 0 round 4px)" }, { clipPath: "inset(-20px -20px -20px -20px round 4px)" }], { dur: 420, fill: "none" });
    }
    await cur.hide();
    hidden.clear(); holdAt.clear();
    tp.done(`제안 준비됨 · ${p.summary}`); // still a proposal until the student accepts (never '완료' while pending)
    app.setAgent(false); running = null;
    render();
    // the run was started from a button that still holds focus: ↵ on it would start a run again, so focus moves to
    // 모두 수락 (its ↵ hint stays true); Tab reaches 하나씩 and 거절, and Enter on those does what they say
    if (document.activeElement instanceof HTMLElement && document.activeElement.closest("#toolbar, #selBar")) $<HTMLElement>('#reviewBar [data-rv="accept"]')?.focus({ preventScroll: true });
    life.timeout(() => { if (!pendingProposal()) must("#wbThink").innerHTML = ""; }, 2600);
  }
  async function quiz(q?: string) {
    if (live) { agentOff(); return; }
    if (running) return;
    if (pendingProposal()) { flashReview(); return; }
    const p = quietly(app, () => ctx.actions.agent.propose({ kind: "board-quiz" }));
    if (!p) { toast("연습문제 카드가 이미 제안돼 있어요"); render(); return; }
    render(); fit(true);
    const added = m().board.items.filter(it => it.pending && !it.movedFrom);
    added.forEach((it, i) => { const n = world.querySelector<HTMLElement>(`.wb-item[data-id="${CSS.escape(it.id)}"]`); if (n && !reduced()) n.animate([{ transform: tf(it, " translateY(-30px) rotate(2deg)"), opacity: 0 }, { transform: tf(it), opacity: 1 }], { duration: 420, easing: E.settle, delay: 120 + i * 60, fill: "backwards" }); });
    toast(`<span>연습문제 카드 ${added.length}장을 제안했어요${q ? ` · “${esc(q.slice(0, 14))}”` : ""} · 근거는 퀴즈 3 공지</span>`, { agent: true });
  }
  app.hooks.tidy = () => { void tidy(); };
  app.hooks.quiz = q => { void quiz(q); };
  function renderReview() {
    const p = pendingProposal(), bar = must("#reviewBar");
    if (!p) { if (!bar.hidden) { anim(bar, [{ opacity: 1 }, { opacity: 0, transform: "translate(-50%, 8px)" }], { dur: 200 }).finished.then(() => { bar.hidden = true; }, () => { bar.hidden = true; }); } oneByOne = false; return; }
    const step = oneByOne ? p.steps.find(x => x.status === "pending") ?? null : null, rs = must("#rvStep"), acc = must('[data-rv="accept"]', bar);
    must("#reviewText").textContent = step ? `하나씩 ${p.steps.indexOf(step) + 1}/${p.steps.length} · ${step.label}` : `${p.title} · ${p.summary} 제안`;
    rs.hidden = !step; bar.classList.toggle("one-mode", !!step);
    $$<HTMLElement>("[data-rv]", rs).forEach(b => { b.dataset.step = step?.id ?? ""; });
    acc.classList.toggle("lime", !step); acc.classList.toggle("quiet", !!step);
    if (step) life.frame(() => showStep(step.id));
    if (bar.hidden && !running) { bar.hidden = false; anim(bar, [{ opacity: 0, transform: "translate(-50%, 12px)" }, { opacity: 1, transform: "translate(-50%, 0)" }], { dur: 350, ease: E.sheet }); }
  }
  function acceptAll() {
    const p = pendingProposal();
    if (!p) return;
    const entry: Undo = { turn: p.turn };
    ctx.actions.agent.accept(p.id); undoStack.push(entry); must("#wbThink").innerHTML = "";
    $$(".wire.agent.ok", wires).forEach(x => anim(x, [{ opacity: .4 }, { opacity: 1 }], { dur: 280 }));
    undoToast("제안을 수락했어요 · 한 번에 되돌릴 수 있어요", () => {
      const i = undoStack.indexOf(entry); if (i >= 0) undoStack.splice(i, 1);
      const before = positions(); ctx.actions.agent.undo(p.turn); animateMoves(before);
    }, { agent: true, key: "⌘Z" });
  }
  function rejectAll() {
    const p = pendingProposal();
    if (!p) return;
    const before = new Map(m().board.items.map(i => [i.id, { x: i.x, y: i.y }]));
    ctx.actions.agent.reject(p.id); must("#wbThink").innerHTML = "";
    animateMoves(before);
    // 하나씩 → some steps kept, the rest rejected: the kept part is still one agent turn ⌘Z can undo
    if (m().undo?.proposalId === p.id) { undoStack.push({ turn: p.turn }); toast("나머지 제안을 거절했어요 · 유지한 것은 ⌘Z로 한 번에 되돌려요"); }
    else toast("제안을 거절했어요 · 보드는 그대로예요");
  }
  function decideStep(step: string, keep: boolean) {
    const p = pendingProposal();
    if (!p || !step) return;
    const before = positions();
    if (keep) ctx.actions.agent.accept(p.id, step); else ctx.actions.agent.reject(p.id, step);
    animateMoves(before);
    if (!pendingProposal()) { if (m().undo?.proposalId === p.id) undoStack.push({ turn: p.turn }); toast("하나씩 확인을 끝냈어요"); }
  }
  /** 하나씩: pan (never zoom, so text stays ≥ 12px) until every pending step's 유지 / 되돌리기 sits inside the free
   *  part of the canvas — below the board chrome, above the review bar and toolbar, clear of the option chip. When
   *  they do not all fit (a phone), the current step's card, frame or wire label comes into view instead; a frame
   *  larger than that area shows its control corner. */
  function showStep(stepId: string) {
    const ctl = world.querySelector<HTMLElement>(`[data-keep="${CSS.escape(stepId)}"]`)?.closest<HTMLElement>(".one");
    const node = ctl?.closest<HTMLElement>(".wb-item, .wb-frame, .wire-label");
    if (!ctl || !node) return;
    for (const n of $$(".step-cur", world)) if (n !== node) n.classList.toggle("step-cur", false);
    node.classList.add("step-cur");
    const chrome = [must(".wb-top-r", wb), $<HTMLElement>("#wbThink .think", wb)].map(n => n?.getBoundingClientRect().bottom ?? 0); // the phone's pill drops below the zoom
    const v = vp.getBoundingClientRect(), top = Math.max(v.top, ...chrome) + 12;
    const covers = [reviewBar, must("#toolbar"), document.querySelector<HTMLElement>(".lms-switcher__toggle")].map(n => n?.getBoundingClientRect()).filter((r): r is DOMRect => !!r && r.width > 0);
    const bottom = Math.min(v.bottom, ...covers.map(r => r.top)) - 12, left = v.left + 12, right = v.right - 12;
    const union = (rs: DOMRect[]) => ({ left: Math.min(...rs.map(r => r.left)), top: Math.min(...rs.map(r => r.top)), right: Math.max(...rs.map(r => r.right)), bottom: Math.max(...rs.map(r => r.bottom)) });
    const all = union($$(".one", world).map(n => n.getBoundingClientRect()));
    const fitsAll = all.right - all.left <= right - left && all.bottom - all.top <= bottom - top;
    const a = fitsAll ? all : node.getBoundingClientRect(), c = fitsAll ? all : ctl.getBoundingClientRect();
    const fit = (lo: number, hi: number, n0: number, n1: number, c0: number, c1: number) => {
      if (n1 - n0 <= hi - lo) return n0 < lo ? lo - n0 : n1 > hi ? hi - n1 : 0; // the whole entity fits: minimal pan
      return c1 > hi ? hi - c1 : c0 < lo ? lo - c0 : 0; // too big: keep its control in view
    };
    const dx = fit(left, right, a.left, a.right, c.left, c.right), dy = fit(top, bottom, a.top, a.bottom, c.top, c.bottom);
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    const from = { ...cam }, to = { x: cam.x + dx, y: cam.y + dy, z: cam.z };
    camTouched = true;
    if (reduced()) { cam = to; applyCam(); return; }
    const t0 = performance.now();
    const step = (t: number) => { const k = Math.min(1, (t - t0) / 360), e = 1 - Math.pow(1 - k, 3); cam = { x: lerp(from.x, to.x, e), y: lerp(from.y, to.y, e), z: cam.z }; applyCam(); if (k < 1) life.frame(step); };
    life.frame(step);
  }
  life.on(reviewBar, "click", e => {
    const b = closest<HTMLElement>(e, "[data-rv]");
    if (!b) return;
    if (b.dataset.rv === "accept") acceptAll();
    else if (b.dataset.rv === "reject") rejectAll();
    else if (b.dataset.rv === "keep" || b.dataset.rv === "drop") decideStep(b.dataset.step ?? "", b.dataset.rv === "keep");
    else { oneByOne = true; render(); $<HTMLElement>('#rvStep [data-rv="keep"]')?.focus({ preventScroll: true }); }
  });
  life.on(world, "click", e => {
    const k = closest<HTMLElement>(e, "[data-keep]"), d = closest<HTMLElement>(e, "[data-drop]");
    if (k || d) {
      e.stopPropagation();
      decideStep((k ?? d)!.dataset.keep ?? (k ?? d)!.dataset.drop ?? "", !!k);
      return;
    }
    const s = closest<HTMLElement>(e, "[data-src]");
    if (s?.dataset.src) { e.stopPropagation(); ctx.actions.openSource({ sourceId: s.dataset.src }); }
  });
  life.on(selBar, "click", e => {
    const b = closest<HTMLElement>(e, "[data-sel]");
    if (!b || running) return;
    const mode = b.dataset.sel, its = [...sel].map(byId).filter((i): i is BoardItemView => !!i);
    if (mode === "tidy") void tidy();
    else if (mode === "quiz") void quiz();
    else if (mode === "del") removeSelection();
    else if (mode === "note") {
      const page = m().notes.pages[m().notes.defaultId];
      if (!page) { if (live) toast(esc(m().availability.notes.reason)); return; }
      let after = page.blocks.at(-2)?.id ?? null;
      for (const it of its) {
        const id = "bd-" + it.id + "-" + Date.now().toString(36);
        const block = it.type === "card" ? { id, type: "clip" as const, text: `${it.title} — ${it.body}`, sourceIds: it.sourceId ? [it.sourceId] : [], caption: it.sourceLabel, by: "student" as const, provenance: "user-confirmed" as const }
          : { id, type: "p" as const, text: it.type === "note" ? it.title : it.text, by: "student" as const, provenance: "user-authored" as const };
        ctx.actions.notes.apply({ op: "insert", noteId: page.id, afterId: after, block }); after = id;
      }
      toast(`<span>카드 ${its.length}개로 노트 블록을 만들었어요 · 원문 연결 유지</span><a class="btn quiet sm" href="#notes/${page.id}">열기</a>`);
    }
  });
  life.on(wb, "click", e => {
    const a = closest<HTMLElement>(e, "[data-bact]")?.dataset.bact;
    if (a === "tidy") void tidy();
    else if (a === "reset" && live) {
      if (!m().board.items.length && !m().board.frames.length) { toast("이미 빈 보드예요"); return; }
      if (!confirm("내 보드의 카드·스티키·프레임을 모두 지울까요? 되돌릴 수 없어요.")) return;
      ctx.actions.board.reset(); undoStack.length = 0; camTouched = false; fit(true); toast("보드를 비웠어요");
    }
    else if (a === "reset") { ctx.actions.board.reset(); undoStack.length = 0; camTouched = false; fit(true); toast("보드를 처음 상태로 되돌렸어요 (데모)"); }
    else if (a === "tray") { wb.classList.toggle("tray-closed"); life.timeout(applyCam, 300); }
    else if (a === "all") m().board.tray.filter(t => !t.placed).forEach(t => placeFromTray(t.item.id, null));
  });

  // ---------- module ----------
  const ro = new ResizeObserver(() => { if (app.view !== "board") return; if (!camTouched && vp.clientWidth > 0) fit(false); else applyCam(); });
  ro.observe(vp); life.add(() => ro.disconnect());
  return {
    enter() {
      render();
      if (!booted) { booted = true; life.frame(() => fit(false)); }
      life.frame(() => { renderWires(); updateSelBar(); });
      life.timeout(() => {
        $$(".wb-item .new-tag", world).forEach(t => { const n = t.closest<HTMLElement>(".wb-item"); if (!n) return; seenNew.add(n.dataset.id ?? ""); anim(n, [{ boxShadow: "0 0 0 0 rgba(237,237,234,.5)" }, { boxShadow: "0 0 0 8px rgba(237,237,234,0)" }], { dur: 900, fill: "none" }); });
      }, 400);
    },
    onChange(_vm: ViewModel, c: Change) {
      if (app.quiet || app.view !== "board" || running) return;
      if (c.scopes.length === 0) { applyCam(); return; }
      if (c.scopes.some(s => s === "board" || s === "agent" || s === "inbox")) render();
    },
    key(e) {
      const k = e.key.toLowerCase(), mod = e.metaKey || e.ctrlKey, pend = !!pendingProposal();
      if (mod && e.key === "Enter") { e.preventDefault(); void tidy(); return true; }
      if (mod && k === "z") { e.preventDefault(); undo(); return true; }
      // ↵ accepts only from the canvas: a focused 거절 / 하나씩 / tool button gets its own Enter (judge item 8)
      if (pend && e.key === "Enter" && !onControl(e)) { e.preventDefault(); acceptAll(); return true; }
      if (pend && e.key === "Escape") { e.preventDefault(); rejectAll(); return true; }
      if (mod && (k === "=" || k === "+")) { e.preventDefault(); zoomAt(1.2, vp.clientWidth / 2, vp.clientHeight / 2); return true; }
      if (mod && k === "-") { e.preventDefault(); zoomAt(1 / 1.2, vp.clientWidth / 2, vp.clientHeight / 2); return true; }
      if (mod) return false;
      const t = ({ v: "select", h: "hand", s: "sticky", t: "text", a: "wire", f: "frame" } as Record<string, string>)[k];
      if (t) { setTool(t); return true; }
      if (k === "1") { camTouched = false; fit(true); return true; }
      if ((k === "backspace" || k === "delete") && sel.size) { removeSelection(); return true; }
      if (k === "escape") { sel.clear(); markSel(); return true; }
      return false;
    },
  };
}
