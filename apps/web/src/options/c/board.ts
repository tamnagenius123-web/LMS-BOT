import { bindBoardQuiz } from "../../board-quiz.js";
import { bindQuizDiagnosis } from "../../quiz-diagnosis.js";
// Option C 「크롬」 — 보드, ported from trial C js/board.js onto core's board doc and agent proposals: a hand-built
// pan/zoom canvas (no tldraw, owner decision 4) with cards that keep their 원문 line, stickies, text, arrows and
// frames; the 수집함 tray whose cards drag in 1:1 with velocity tilt and snap magnetically to free frame slots (M2);
// and the agent tidy (M3): the lime cursor arcs in and carries each card of core's deterministic proposal, the frame
// clip-reveals, arrows draw with reasons, and the review bar accepts (↵), rejects (Esc) or goes one by one.
// Every change is a ctx.actions.board / ctx.actions.agent call; the student's own ops keep an undo stack of inverses.
import type { BoardArrowView, BoardFrameView, BoardItem, BoardItemView, BoardOp, Change, ProposalView, Swatch, ViewModel } from "../../core/types.js";
import type { AppC, ViewMod } from "./app.js";
import { overlayClosed, overlayOpened } from "../../core/back.js";
import { boardAgent, trayCaption, trayHtml, traySubtitle } from "./live-state.js";
import { $, $$, anim, clamp, closest, done, E, esc, exitAnim, flip, h, I, must, reduced, root, srcParts } from "./kit.js";

type Pt = { x: number; y: number };
const SWATCHES: Swatch[] = ["mint", "lemon", "sky", "rose", "lilac", "peach"];
const TOOLS: [string, string, string][] = [
  ["v", "선택", '<path d="M4 3l12 6-5.5 1.6L8.8 16z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'],
  ["h", "손", '<path d="M6.5 10V5.5a1.2 1.2 0 0 1 2.4 0V9M8.9 9V4.2a1.2 1.2 0 0 1 2.4 0V9M11.3 9V5.2a1.2 1.2 0 0 1 2.4 0v6.3c0 2.5-1.8 4.5-4.4 4.5-1.8 0-2.9-.8-3.8-2.2L4 10.8a1.2 1.2 0 0 1 2-1.3l.5.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>'],
  ["s", "스티키", '<path d="M4 4h12v8l-4 4H4z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M12 16v-4h4" fill="none" stroke="currentColor" stroke-width="1.5"/>'],
  ["t", "텍스트", '<path d="M5 5h10M10 5v11" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>'],
  ["a", "화살표", '<path d="M4 15 15 5M9 5h6v6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>'],
  ["f", "프레임", '<rect x="3.5" y="5.5" width="13" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M3.5 3v2.5M16.5 3v2.5" stroke="currentColor" stroke-width="1.5"/>'],
];

/** rAF tween with a cubic-bezier for the curved agent paths (WAAPI cannot follow a quadratic arc). */
function bez(x1: number, y1: number, x2: number, y2: number) {
  return (t: number) => { let lo = 0, hi = 1, u = t; for (let i = 0; i < 20; i++) { u = (lo + hi) / 2; const x = 3 * (1 - u) ** 2 * u * x1 + 3 * (1 - u) * u * u * x2 + u ** 3; if (x < t) lo = u; else hi = u; } return 3 * (1 - u) ** 2 * u * y1 + 3 * (1 - u) * u * u * y2 + u ** 3; };
}
const ez = { io: bez(0.2, 0, 0, 1), out: bez(0.23, 1, 0.32, 1), inout: bez(0.65, 0, 0.35, 1) };

export function initBoard(app: AppC): ViewMod {
  const { ctx, life } = app;
  const m = () => app.m(), B = () => app.m().board;
  const view = { x: 0, y: 0, z: 1 };
  let tool = "v", sel = new Set<string>(), arrowFrom: string | null = null, spaceDown = false;
  let busy = false, yielded = false, alive = true, fitted = false, trayClosed = false, built = false;
  let choreo: { pid: string; shown: Set<string> } | null = null;
  let pinch: { d0: number; z0: number } | null = null;
  const undo: BoardOp[] = [];
  const seenProps = new Set<string>();
  let vp: HTMLElement, world: HTMLElement, svg: SVGGElement, cursor: HTMLElement;

  // ---------- lookup ----------
  const itemById = (id: string) => B().items.find(i => i.id === id);
  const frameById = (id: string) => B().frames.find(f => f.id === id);
  const propOf = (pid: string | undefined) => m().proposals.find(p => p.id === pid);
  const boardProp = (): ProposalView | undefined => m().proposals.find(p => p.kind.startsWith("board") && p.pending > 0);
  const elOf = (id: string) => world.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
  const sizeOf = (id: string) => { const el = elOf(id); return el ? { w: el.offsetWidth, h: el.offsetHeight } : { w: 264, h: 160 }; };
  /** Student op through core, inverse kept for ⌘Z. */
  function apply(op: BoardOp): BoardOp | null { const inv = ctx.actions.board.apply(op); if (inv) undo.push(inv); undo.splice(0, Math.max(0, undo.length - 50)); return inv; }

  // ---------- markup ----------
  function shell() {
    const live = app.live();
    if (live) { life.add(bindBoardQuiz(must("#v-board"), ctx)); life.add(bindQuizDiagnosis(must("#v-board"))); }
    must("#v-board").innerHTML = `
    <div class="wb" id="c-wb">
      <div class="wb-vp" id="c-wb-vp" tabindex="0" aria-label="보드 캔버스. 끌어서 이동, 스페이스+끌기로 화면 이동, ⌘± 확대">
        <div class="wb-world" id="c-wb-world"><svg class="wb-links" aria-hidden="true"><defs>
          <marker id="c-mh" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="mh"/></marker>
          <marker id="c-mhp" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="mhp"/></marker></defs><g id="c-wb-paths"></g></svg>
          <div class="acur" id="c-acur" hidden><svg viewBox="0 0 22 22"><path d="M3 2.5 18 9.6l-6.6 1.9L8.6 18z" fill="var(--acc)" stroke="#0a0c12" stroke-width="1.6" stroke-linejoin="round"/></svg><span class="ring"></span><span class="tagn"><span class="orb working orb-dot"></span>에이전트</span></div>
        </div>
      </div>
      <header class="wb-head">
        <div class="wb-name"><span class="ic"></span><span class="t-section" id="c-wb-title"></span><span class="t-cap" id="c-wb-sub"></span></div>
        <div class="presence" title="지금 이 보드에 있는 사람"><span class="p me">${live ? "나" : "하"}</span><span class="p ag"><span class="orb" id="c-wb-orb"></span></span></div>
        <div class="r">
          ${live ? '<button class="btn btn-acc" id="c-wb-tidy" type="button" aria-describedby="c-wb-agent-why"><span class="orb orb-ic"></span><span>노트로 퀴즈<span class="long"> 만들기</span></span></button><span class="sr" id="c-wb-agent-why"></span><button class="btn btn-sm" type="button" data-quiz-diagnosis>내 퀴즈 진단</button><button class="btn btn-sm" id="c-wb-retry" type="button" hidden>다시 확인</button>'
            : '<button class="btn btn-acc" id="c-wb-tidy" type="button"><span class="orb orb-ic"></span><span>정리<span class="long"> 맡기기</span></span><kbd class="kbd-acc">⌘↵</kbd></button>'}
          <div class="zoom"><button class="zout" type="button" aria-label="축소" data-z="-1">−</button><button class="num" id="c-wb-zoom" type="button" title="1 = 화면에 맞추기">100%</button><button class="zin" type="button" aria-label="확대" data-z="1">+</button></div>
          <button class="btn btn-ghost" type="button" id="c-wb-export">내보내기</button>
        </div>
      </header>
      <aside class="wb-tray" id="c-wb-tray" aria-label="수집함"><div class="tray-h"><span class="t-section">수집함</span><span class="t-cap muted" id="c-tray-cap">${live ? "" : "오늘"}</span><button class="icon-btn r" id="c-tray-x" type="button" aria-label="수집함 접기">${I.x}</button></div>
        <div class="tray-sub" id="c-tray-sub"${live && !traySubtitle(m()) ? " hidden" : ""}>${live ? esc(traySubtitle(m())) : "끌어서 보드에 놓으면 원문 줄이 같이 와요"}</div><div class="tray-body">${live ? "<lms-course-dates></lms-course-dates>" : ""}<div class="tray-list" id="c-tray-list"></div></div></aside>
      <button class="btn btn-ghost btn-sm tray-tab" id="c-tray-open" type="button" aria-controls="c-wb-tray" aria-expanded="false" hidden>수집함</button>
      <div class="wb-tools" role="toolbar" aria-label="보드 도구">
        ${TOOLS.map(([k, l, p]) => `<button class="tb" type="button" data-tool="${k}" aria-pressed="${k === "v"}" title="${l} (${k.toUpperCase()})" aria-label="${l}"><svg viewBox="0 0 20 20">${p}</svg><kbd>${k.toUpperCase()}</kbd></button>`).join("")}
        ${live ? "" : '<span class="sep"></span><button class="btn btn-acc ag" type="button" id="c-wb-ask"><span class="orb orb-ic"></span>에이전트</button>'}
      </div>
      ${live ? '<div class="wb-live-empty" id="c-wb-empty" hidden><p class="t-ui"></p><p class="t-cap muted">스티키 <kbd>S</kbd> · 텍스트 <kbd>T</kbd> · 프레임 <kbd>F</kbd>로 직접 붙여요</p><button class="btn btn-sm" type="button" data-wb-sticky>스티키 붙이기</button></div>' : ""}
      <div class="wb-think" id="c-wb-think" hidden><span class="think"><span class="orb working"></span><span id="c-wbt-l">보드 읽는 중</span><span class="t-mono" id="c-wbt-t">0:00</span></span></div>
      <div class="wb-review" id="c-wb-review" hidden></div>
      <div class="wb-selbar" id="c-wb-selbar" hidden></div>
    </div>`;
    vp = must("#c-wb-vp"); world = must("#c-wb-world"); svg = must<SVGGElement>("#c-wb-paths"); cursor = must("#c-acur");
    bindChrome(); bindCanvas();
    built = true;
  }

  // ---------- items ----------
  function cardKind(it: Extract<BoardItem, { type: "card" }>): "seg" | "book" | "lms" {
    const s = it.sourceId ? m().sources[it.sourceId] : undefined;
    return it.timecode ? "seg" : s?.kind === "textbook" ? "book" : "lms";
  }
  function propChip(it: { pending: BoardItemView["pending"] }) {
    const st = it.pending && propOf(it.pending.proposalId)?.steps.find(s => s.id === it.pending?.stepId);
    return it.pending ? `<span class="agent-chip"><span class="orb"></span>${st?.sourceId ? "파생 · 근거 1" : "에이전트 제안"}</span>` : "";
  }
  const propActs = (it: { pending: BoardItemView["pending"] }) => it.pending
    ? `<div class="prop-acts"><button class="y" type="button" data-accept="${esc(it.pending.proposalId)}" data-step="${esc(it.pending.stepId)}" aria-label="이것만 수락">${I.ok}</button><button type="button" data-reject="${esc(it.pending.proposalId)}" data-step="${esc(it.pending.stepId)}" aria-label="이것만 거절">${I.x}</button></div>` : "";
  function itemHTML(it: BoardItemView): string {
    const moved = !!it.movedFrom;
    const chip = moved ? '<span class="agent-chip"><span class="orb"></span>AI가 옮김</span>' : propChip(it);
    if (it.type === "sticky") {
      const prop = !!it.pending && !moved;
      return `<div class="sticky-in ${prop ? "prop" : ""}">${it.pending ? chip + '<div class="st-gap"></div>' : ""}<div class="t-sticky" ${prop ? "" : 'contenteditable="true" spellcheck="false"'} data-ph="메모">${esc(it.text)}</div><span class="by">${prop ? "에이전트 제안" : it.by === "agent" ? "에이전트" : app.live() ? "나" : "하린"}</span>${propActs(it)}</div>`;
    }
    if (it.type === "text") return `<div class="t-title wtext-ed" contenteditable="true" spellcheck="false">${esc(it.text)}</div>${propActs(it)}`;
    if (it.type === "note") {
      const page = m().notes.pages[it.noteId];
      return `<div class="card-top"><span class="tag line">노트</span><span class="t-cap">${esc(page?.course.name ?? "")}</span>${chip}<span class="sw"></span></div><h4>${esc(it.title)}</h4><a class="np" href="#notes/${esc(it.noteId)}"><b>노트 임베드</b>${it.lines.map(esc).join(" · ")}</a>${propActs(it)}`;
    }
    const c = m().courses.find(x => x.id === it.courseId), k = cardKind(it);
    const src = `<div class="src"><b>원문</b>${srcParts(it.sourceLabel.replace(/^원문 · /, ""))}${it.sourceId ? `<span class="sep">·</span><button type="button" data-src="${esc(it.sourceId)}">본문</button>` : ""}</div>`;
    const top = `<div class="card-top"><span class="tag ${k === "seg" ? "dashed" : "line"}">${k === "seg" ? I.play : ""}${esc(it.kind)}</span><span class="t-cap">${esc(c?.name ?? "")}</span>${chip}<span class="sw"></span></div>`;
    if (k === "seg") return `${top}<h4>${esc(it.title)}</h4><div class="wave">${Array.from({ length: 34 }, (_, i) => `<i class="${i > 10 && i < 22 ? "on" : ""}" style="height:${4 + Math.round(Math.abs(Math.sin(i * 1.7)) * 14 + (i % 3) * 2)}px"></i>`).join("")}</div><p><span class="num">▶ ${esc(it.timecode ?? "")}</span> · ${esc(it.body)}</p>${src}${propActs(it)}`;
    return `${top}<h4>${esc(it.title)}</h4>${it.body ? `<p>${esc(it.body)}</p>` : ""}${src}${propActs(it)}`;
  }
  const itemClass = (it: BoardItemView) => {
    const sw = it.type === "card" ? m().courses.find(c => c.id === it.courseId)?.swatch ?? "mint" : it.type === "sticky" ? it.color : it.type === "note" ? m().notes.pages[it.noteId]?.course.swatch ?? "mint" : "mint";
    const base = it.type === "sticky" ? "sticky" : it.type === "text" ? "wtext" : "wcard" + (it.type === "note" ? " note" : "");
    return `wb-item ${base} c-${sw}${it.pending && it.type !== "sticky" && !it.movedFrom ? " prop" : ""}${it.movedFrom ? " moved" : ""}${sel.has(it.id) ? " sel" : ""}`;
  };
  const transformOf = (it: Pt & { type: string; rot?: number }, p: Pt = it) => `translate(${p.x}px, ${p.y}px) rotate(${it.type === "sticky" ? it.rot ?? 0 : 0}deg)`;
  /** Reconciles the DOM with core's projected board: keeps nodes (and focus) where it can, FLIPs moved ones. */
  function sync(o: { animate?: boolean } = {}) {
    if (!built || !alive) return; // a choreography still awaiting a timer may land after unmount
    const b = B();
    must("#c-wb-title").textContent = b.title;
    // the board lives in this browser only (core store board.main; no board route yet), said as plainly as 자료 추가 says
    // it (DP04.35: '저장됨' alone read as saved everywhere, DP04.31's tab-only pattern per device)
    must("#c-wb-sub").textContent = `${b.subtitle} · 이 브라우저에만 저장`;
    // frames
    const fids = new Set(b.frames.map(f => f.id));
    $$("[data-frame]", world).forEach(el => { if (!fids.has(el.dataset.frame ?? "")) el.remove(); });
    b.frames.forEach(f => mountFrame(f));
    // items
    const ids = new Set(b.items.map(i => i.id));
    $$(".wb-item", world).forEach(el => { if (!ids.has(el.dataset.id ?? "")) { if (o.animate && !reduced()) { el.style.pointerEvents = "none"; void done(exitAnim(el, [{ opacity: 1 }, { opacity: 0, transform: el.style.transform + " scale(.96)" }], 280)).then(() => el.remove()); } else el.remove(); } });
    b.items.forEach(it => mountItem(it, o.animate ?? false));
    $$(".wb-ghost", world).forEach(g => { if (!b.items.some(i => i.movedFrom && i.id === g.dataset.ghost)) g.remove(); });
    b.items.filter(i => i.movedFrom).forEach(i => {
      let g = world.querySelector<HTMLElement>(`[data-ghost="${CSS.escape(i.id)}"]`);
      if (!g) { g = h("div", { class: "wb-ghost", "data-ghost": i.id }); world.prepend(g); }
      const s = sizeOf(i.id), from = i.movedFrom ?? i;
      Object.assign(g.style, { transform: `translate(${from.x}px, ${from.y}px)`, width: s.w + "px", height: s.h + "px" });
      g.hidden = !!choreo && !choreo.shown.has(i.id);
    });
    drawLinks();
    renderReview();
    renderTray();
    syncAgent();
    // live: an empty board says so (core's reason), with the student's own tools as the way in
    const empty = $("#c-wb-empty");
    if (empty) { const av = m().availability.board; empty.hidden = av.state !== "empty"; must("p.t-ui", empty).textContent = av.reason; }
  }
  function mountItem(it: BoardItemView, animate: boolean) {
    let el = elOf(it.id);
    const sig = JSON.stringify([it.type, it.pending, !!it.movedFrom, it.type === "sticky" ? [it.color, it.text] : it.type === "text" ? it.text : it.type === "card" ? [it.title, it.body, it.sourceLabel] : it.type === "note" ? [it.title, it.lines] : 0]);
    if (!el) {
      el = h("div", { "data-id": it.id, tabindex: "0", role: "group", "aria-label": it.type === "sticky" || it.type === "text" ? it.text || "메모" : it.title });
      world.append(el);
      bindItem(el);
    }
    const editing = !!el.querySelector("[contenteditable]:focus");
    el.className = itemClass(it) + (el.classList.contains("drag") ? " drag" : "");
    if (el.dataset.sig !== sig && !editing) { el.innerHTML = itemHTML(it); el.dataset.sig = sig; }
    if (el.classList.contains("drag")) return;
    const hold = choreo && it.pending?.proposalId === choreo.pid && !choreo.shown.has(it.id);
    const to = hold && it.movedFrom ? transformOf(it, it.movedFrom) : transformOf(it);
    const from = el.style.transform;
    el.style.transform = to;
    el.style.opacity = hold && !it.movedFrom ? "0" : "";
    if (animate && from && from !== to && !hold) anim(el, [{ transform: from }, { transform: to }], { dur: 336, ease: E.io });
  }
  function mountFrame(f: BoardFrameView) {
    let el = world.querySelector<HTMLElement>(`[data-frame="${CSS.escape(f.id)}"]`);
    if (!el) { el = h("div", { class: "wframe", "data-frame": f.id }); world.prepend(el); }
    el.classList.toggle("prop", !!f.pending);
    Object.assign(el.style, { transform: `translate(${f.x}px, ${f.y}px)`, width: f.w + "px", height: f.h + "px" });
    el.style.opacity = choreo && f.pending?.proposalId === choreo.pid && !choreo.shown.has(f.id) ? "0" : "";
    const sig = JSON.stringify([f.title, f.sub, f.pending]);
    if (el.dataset.sig !== sig) {
      el.dataset.sig = sig;
      el.innerHTML = `<div class="frame-t"><span class="t-section">${esc(f.title)}</span><span class="${/[가-힣]/.test(f.sub) ? "t-cap muted" : "t-mono"}">${esc(f.sub)}</span>${f.pending ? `<span class="agent-chip"><span class="orb"></span>에이전트 제안</span><span class="fr-acts"><button class="y" type="button" data-accept="${esc(f.pending.proposalId)}" data-step="${esc(f.pending.stepId)}" aria-label="프레임 수락">${I.ok}</button><button type="button" data-reject="${esc(f.pending.proposalId)}" data-step="${esc(f.pending.stepId)}" aria-label="프레임 거절">${I.x}</button></span>` : ""}</div>`;
    }
  }

  // ---------- arrows ----------
  function anchors(a: Pt & { id: string }, b: Pt & { id: string }) {
    const sa = sizeOf(a.id), sb = sizeOf(b.id);
    const ac = { x: a.x + sa.w / 2, y: a.y + sa.h / 2 }, bc = { x: b.x + sb.w / 2, y: b.y + sb.h / 2 }, dx = bc.x - ac.x, dy = bc.y - ac.y;
    if (Math.abs(dx) > Math.abs(dy) * 0.8) { const s = Math.sign(dx) || 1; return [{ x: s > 0 ? a.x + sa.w : a.x, y: ac.y, nx: s, ny: 0 }, { x: s > 0 ? b.x - 6 : b.x + sb.w + 6, y: bc.y, nx: -s, ny: 0 }] as const; }
    const s = Math.sign(dy) || 1;
    return [{ x: ac.x, y: s > 0 ? a.y + sa.h : a.y, nx: 0, ny: s }, { x: bc.x, y: s > 0 ? b.y - 6 : b.y + sb.h + 6, nx: 0, ny: -s }] as const;
  }
  /** Where an item is drawn right now (a held agent move still sits at its origin). */
  function posOf(id: string): (Pt & { id: string }) | null {
    const it = itemById(id); if (!it) return null;
    const el = elOf(id);
    const mt = el && /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(el.style.transform);
    return mt ? { id, x: Number(mt[1]), y: Number(mt[2]) } : { id, x: it.x, y: it.y };
  }
  function linkPath(l: BoardArrowView) {
    const a = posOf(l.from), b = posOf(l.to); if (!a || !b) return null;
    const [p, q] = anchors(a, b), k = Math.max(50, Math.hypot(q.x - p.x, q.y - p.y) * 0.35);
    const c1 = { x: p.x + p.nx * k, y: p.y + p.ny * k }, c2 = { x: q.x + q.nx * k, y: q.y + q.ny * k };
    const at = (t: number): Pt => { const u = 1 - t; return { x: u ** 3 * p.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t ** 3 * q.x, y: u ** 3 * p.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t ** 3 * q.y }; };
    return { d: `M${p.x} ${p.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${q.x} ${q.y}`, p, mid: at(0.5), at };
  }
  type Rect = { x: number; y: number; w: number; h: number };
  /** World rectangles a link label must not cover: every card/sticky where it is drawn now, and the frame titles. */
  function textRects(): Rect[] {
    const out: Rect[] = [];
    for (const it of B().items) { const at = posOf(it.id), s = sizeOf(it.id); if (at) out.push({ x: at.x, y: at.y, w: s.w, h: s.h }); }
    $$<HTMLElement>("[data-frame]", world).forEach(fe => {
      const f = frameById(fe.dataset.frame ?? ""), t = $<HTMLElement>(".frame-t", fe);
      if (f && t) out.push({ x: f.x + t.offsetLeft, y: f.y + t.offsetTop, w: t.offsetWidth, h: t.offsetHeight });
    });
    return out;
  }
  const hit = (a: Rect, b: Rect, pad = 6) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
  /** Where a link label goes so it never sits on card text (judges' must-fix, A6b/B13): the curve's middle when that is
   *  clear, else the nearest clear point along the curve, else just above or below the two cards it links (a leader
   *  line keeps it tied to the arrow); with nothing clear, the spot that covers the least. */
  function labelSpot(l: BoardArrowView, g: NonNullable<ReturnType<typeof linkPath>>, w: number, hh: number, avoid: Rect[]): Pt {
    const a = posOf(l.from), b = posOf(l.to), sa = sizeOf(l.from), sb = sizeOf(l.to);
    const cands: Pt[] = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8].map(t => g.at(t));
    if (a && b) {
      const top = Math.min(a.y, b.y), bottom = Math.max(a.y + sa.h, b.y + sb.h), left = Math.min(a.x, b.x), right = Math.max(a.x + sa.w, b.x + sb.w);
      for (const dx of [0, -w / 2, w / 2]) cands.push({ x: g.mid.x + dx, y: top - hh / 2 - 10 }, { x: g.mid.x + dx, y: bottom + hh / 2 + 10 });
      cands.push({ x: left - w / 2 - 12, y: g.mid.y }, { x: right + w / 2 + 12, y: g.mid.y });
    }
    const box = (c: Pt): Rect => ({ x: c.x - w / 2, y: c.y - hh / 2, w, h: hh });
    const cover = (c: Pt) => avoid.reduce((n, r) => { const bx = box(c); const ox = Math.min(bx.x + bx.w, r.x + r.w) - Math.max(bx.x, r.x), oy = Math.min(bx.y + bx.h, r.y + r.h) - Math.max(bx.y, r.y); return n + (ox > 0 && oy > 0 ? ox * oy : 0); }, 0);
    return cands.find(c => !avoid.some(r => hit(box(c), r))) ?? cands.reduce((best, c) => cover(c) < cover(best) ? c : best);
  }
  function drawLinks(only?: Set<string>) {
    const arrows = B().arrows, keep = new Set(arrows.map(a => a.id));
    $$("[data-link], [data-dot], [data-lead]", svg as unknown as HTMLElement).forEach(e => { const id = e.getAttribute("data-link") ?? e.getAttribute("data-dot") ?? e.getAttribute("data-lead") ?? ""; if (!keep.has(id)) e.remove(); });
    const avoid = arrows.some(l => l.label || l.pending) ? textRects() : [];
    $$("[data-lbl]", world).forEach(e => { if (!keep.has(e.dataset.lbl ?? "")) e.remove(); });
    arrows.forEach(l => {
      if (only && !only.has(l.from) && !only.has(l.to)) return;
      const g = linkPath(l); if (!g) return;
      const hidden = !!choreo && l.pending?.proposalId === choreo.pid && !choreo.shown.has(l.id);
      let path = svg.querySelector<SVGPathElement>(`[data-link="${CSS.escape(l.id)}"]`);
      if (!path) { path = document.createElementNS("http://www.w3.org/2000/svg", "path"); path.dataset.link = l.id; svg.append(path); }
      path.setAttribute("class", "ln" + (l.pending ? " prop" : ""));
      path.setAttribute("d", g.d);
      path.style.visibility = hidden ? "hidden" : "";
      if (!path.dataset.drawing) path.setAttribute("marker-end", l.pending ? "url(#c-mhp)" : "url(#c-mh)");
      let dot = svg.querySelector<SVGCircleElement>(`[data-dot="${CSS.escape(l.id)}"]`);
      if (!dot) { dot = document.createElementNS("http://www.w3.org/2000/svg", "circle"); dot.dataset.dot = l.id; dot.setAttribute("class", "end"); dot.setAttribute("r", "4"); svg.append(dot); }
      dot.setAttribute("cx", String(g.p.x)); dot.setAttribute("cy", String(g.p.y)); dot.style.visibility = hidden ? "hidden" : "";
      let lb = world.querySelector<HTMLElement>(`[data-lbl="${CSS.escape(l.id)}"]`);
      if (!l.label && !l.pending) { lb?.remove(); return; }
      if (!lb) { lb = h("div", { class: "wlabel", "data-lbl": l.id }); world.append(lb); lb.addEventListener("mouseenter", () => path?.classList.add("hl")); lb.addEventListener("mouseleave", () => path?.classList.remove("hl")); }
      lb.classList.toggle("prop", !!l.pending);
      const sig = JSON.stringify([l.label, l.pending, l.sourceId]);
      if (lb.dataset.sig !== sig) {
        lb.dataset.sig = sig;
        lb.innerHTML = `${l.pending ? "" : `<span class="ok-chk">${I.ok}</span>`}<span>${esc(l.label || "연결")}</span>${l.sourceId ? `<button type="button" class="lbl-src" data-src="${esc(l.sourceId)}">원문</button>` : ""}${l.pending ? `<span class="acts"><button class="y" type="button" data-accept="${esc(l.pending.proposalId)}" data-step="${esc(l.pending.stepId)}" aria-label="이 연결 수락">${I.ok}</button><button type="button" data-reject="${esc(l.pending.proposalId)}" data-step="${esc(l.pending.stepId)}" aria-label="이 연결 거절">${I.x}</button></span>` : ""}`;
      }
      const spot = labelSpot(l, g, lb.offsetWidth, lb.offsetHeight, avoid);
      avoid.push({ x: spot.x - lb.offsetWidth / 2, y: spot.y - lb.offsetHeight / 2, w: lb.offsetWidth, h: lb.offsetHeight });
      lb.style.left = spot.x + "px"; lb.style.top = spot.y + "px"; lb.style.visibility = hidden ? "hidden" : "";
      let lead = svg.querySelector<SVGPathElement>(`[data-lead="${CSS.escape(l.id)}"]`);
      if (Math.hypot(spot.x - g.mid.x, spot.y - g.mid.y) > 24) {
        if (!lead) { lead = document.createElementNS("http://www.w3.org/2000/svg", "path"); lead.dataset.lead = l.id; lead.setAttribute("class", "lead"); svg.prepend(lead); }
        lead.setAttribute("d", `M${spot.x} ${spot.y} L ${g.mid.x} ${g.mid.y}`); lead.style.visibility = hidden ? "hidden" : "";
      } else lead?.remove();
    });
  }
  function drawIn(id: string, delay = 0) {
    const path = svg.querySelector<SVGPathElement>(`[data-link="${CSS.escape(id)}"]`); if (!path) return;
    const L = path.getTotalLength(), dash = path.style.strokeDasharray;
    path.dataset.drawing = "1"; path.removeAttribute("marker-end");
    path.style.strokeDasharray = String(L); path.style.strokeDashoffset = String(L);
    const a = anim(path, [{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { dur: 420, delay, fill: "both" });
    life.timeout(() => path.setAttribute("marker-end", path.classList.contains("prop") ? "url(#c-mhp)" : "url(#c-mh)"), delay + (reduced() ? 0 : 336));
    void done(a).then(() => { a?.cancel(); path.style.strokeDasharray = dash; path.style.strokeDashoffset = ""; delete path.dataset.drawing; });
    const lb = world.querySelector(`[data-lbl="${CSS.escape(id)}"]`);
    anim(lb, [{ opacity: 0, transform: "translate(-50%,-50%) scale(.9)" }, { opacity: 1, transform: "translate(-50%,-50%)" }], { dur: 490, delay: delay + 300, ease: E.snap, fill: "backwards" });
  }

  // ---------- view: pan / zoom ----------
  function applyView() {
    world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
    vp.style.backgroundPosition = `${view.x}px ${view.y}px`;
    vp.style.backgroundSize = `${20 * view.z}px ${20 * view.z}px`;
    world.classList.toggle("far", view.z < 0.55);
    const zl = $("#c-wb-zoom"); if (zl) zl.textContent = Math.round(view.z * 100) + "%";
    cursor.style.setProperty("--iz", String(1 / view.z));
    placeSelbar();
  }
  function zoomAt(z: number, cx?: number, cy?: number) {
    z = clamp(z, 0.3, 2);
    const r = vp.getBoundingClientRect(), px = (cx ?? r.left + r.width / 2) - r.left, py = (cy ?? r.top + r.height / 2) - r.top;
    const wx = (px - view.x) / view.z, wy = (py - view.y) / view.z;
    view.z = z; view.x = px - wx * z; view.y = py - wy * z; applyView();
  }
  type Box = { minx: number; miny: number; maxx: number; maxy: number };
  /** Bounding box of world rectangles ([x1, y1, x2, y2]); null when there are none. */
  function boxOf(rects: number[][]): Box | null {
    if (!rects.length) return null;
    return { minx: Math.min(...rects.map(a => a[0] ?? 0)), miny: Math.min(...rects.map(a => a[1] ?? 0)), maxx: Math.max(...rects.map(a => a[2] ?? 0)), maxy: Math.max(...rects.map(a => a[3] ?? 0)) };
  }
  const worldBox = () => boxOf([...B().items.map(i => { const s = sizeOf(i.id); return [i.x, i.y, i.x + s.w, i.y + s.h]; }), ...B().frames.map(f => [f.x, f.y - 40, f.x + f.w, f.y + f.h])]);
  /** The part of the canvas left free by the header, the 수집함 tray and the tool dock (+ review bar on phones). */
  function area() {
    const r = vp.getBoundingClientRect(), phone = innerWidth <= 760, trayW = !phone && !trayClosed ? 292 : 0, top = phone ? 56 : 64;
    return { phone, left: trayW + (phone ? 12 : 24), top: top + 14, w: r.width - trayW - (phone ? 24 : 48), h: r.height - top - (phone ? 150 : 90) };
  }
  function goView(to: { x: number; y: number; z: number }, animated: boolean): Promise<void> {
    if (!animated || reduced()) { Object.assign(view, to); applyView(); return Promise.resolve(); }
    const from = { ...view };
    return tween(420, ez.io, t => { view.x = from.x + (to.x - from.x) * t; view.y = from.y + (to.y - from.y) * t; view.z = from.z + (to.z - from.z) * t; applyView(); });
  }
  /** Centres a world box in the free area at zoom z (or pins its top-left when it is larger than the area). */
  function frameBox(b: Box, z: number) {
    const a = area(), w = (b.maxx - b.minx) * z, hh = (b.maxy - b.miny) * z;
    return { z, x: w <= a.w ? a.left + (a.w - w) / 2 - b.minx * z : a.left - b.minx * z, y: hh <= a.h ? a.top + (a.h - hh) / 2 - b.miny * z : a.top - b.miny * z };
  }
  /** The readable floor for views the app opens by itself; only the student's own zoom goes below it. */
  const READABLE = 1;
  /** 1 / the zoom number: fit the whole board, an explicit choice that may go down to 30%. */
  function fit(animated: boolean) {
    const b = worldBox(), a = area(); if (a.w < 50 || a.h < 50) return;
    // nothing on the board to fit (a new live board): the control still answers, back to 100% (DP04.35)
    if (!b) { zoomAt(1); return; }
    void goView(frameBox(b, clamp(Math.min(a.w / (b.maxx - b.minx), a.h / (b.maxy - b.miny)), 0.3, 1)), animated);
  }
  /** The opening view is readable first: no board text renders under 12px (its smallest label is 12px at 100%).
   *  Desktop fits the whole board only at 100% and otherwise anchors on the active frame; phones open on it at 100%. */
  function home() {
    const b = worldBox(), a = area(), f = B().frames.find(x => !x.pending); if (!b || a.w < 50 || a.h < 50) return;
    if (a.phone && f) { void goView({ z: 1, x: a.left - f.x, y: a.top - (f.y - 40) }, false); return; }
    void goView(frameBox(b, READABLE), false);
  }
  /** Brings a set of world rectangles into view without zooming out past the readable floor. */
  function reveal(rects: number[][]): Promise<void> {
    const b = boxOf(rects), a = area(); if (!b || a.w < 50 || a.h < 50) return Promise.resolve();
    return goView(frameBox(b, READABLE), true);
  }
  const toWorld = (cx: number, cy: number): Pt => { const r = vp.getBoundingClientRect(); return { x: (cx - r.left - view.x) / view.z, y: (cy - r.top - view.y) / view.z }; };
  const toScreen = (wx: number, wy: number): Pt => { const r = vp.getBoundingClientRect(); return { x: r.left + view.x + wx * view.z, y: r.top + view.y + wy * view.z }; };
  function tween(dur: number, ease: (t: number) => number, fn: (t: number) => void): Promise<void> {
    if (reduced()) { fn(1); return Promise.resolve(); }
    return new Promise(res => {
      const t0 = performance.now();
      const step = (now: number) => { if (!alive) { res(); return; } const t = yielded ? 1 : Math.min(1, (now - t0) / dur); fn(ease(t)); if (t < 1) requestAnimationFrame(step); else res(); };
      requestAnimationFrame(step);
    });
  }

  // ---------- item drag: 1:1, velocity tilt, lift, 8px settle ----------
  function bindItem(el: HTMLElement) {
    el.addEventListener("pointerdown", e => {
      if (e.button !== 0 || tool === "h" || spaceDown) return;
      const id = el.dataset.id ?? "", it = itemById(id); if (!it) return;
      if (tool === "a") { e.stopPropagation(); arrowPick(id); return; }
      const ed = (e.target as Element).closest("[contenteditable]");
      if (ed && document.activeElement === ed) return;
      if (closest(e, "button, a")) return;
      e.stopPropagation(); e.preventDefault();
      yieldNow();
      if (!e.shiftKey && !sel.has(id)) setSel([id]); else if (e.shiftKey) { if (sel.has(id)) sel.delete(id); else sel.add(id); setSel([...sel]); }
      const group = [...sel].map(itemById).filter((i): i is BoardItemView => !!i && !i.pending);
      if (!group.length) { if (it.pending) app.toast("제안은 수락한 뒤 옮길 수 있어요"); return; }
      const starts = group.map(g => ({ g, x: g.x, y: g.y, cur: { x: g.x, y: g.y }, el: elOf(g.id) })).filter((s): s is typeof s & { el: HTMLElement } => !!s.el);
      const p0 = toWorld(e.clientX, e.clientY);
      let last = { x: e.clientX, t: performance.now() }, vx = 0, tilt = 0, lift = 1, moved = false;
      el.setPointerCapture(e.pointerId);
      starts.forEach(s => s.el.classList.add("drag"));
      const ids = new Set(group.map(g => g.id));
      const mv = (ev: PointerEvent) => {
        const p = toWorld(ev.clientX, ev.clientY), dx = p.x - p0.x, dy = p.y - p0.y;
        if (!moved && Math.hypot(dx, dy) < 2) return;
        moved = true;
        const now = performance.now(), inst = (ev.clientX - last.x) / Math.max(1, now - last.t) * 16; last = { x: ev.clientX, t: now };
        vx += (inst - vx) * 0.3; tilt += (clamp(vx * 0.5, -6, 6) - tilt) * 0.2; lift += (1.04 - lift) * 0.35;
        starts.forEach(s => {
          s.cur = { x: s.x + dx, y: s.y + dy };
          const base = s.g.type === "sticky" ? 2 + s.g.rot : 0;
          s.el.style.transform = `translate(${s.cur.x}px, ${s.cur.y}px) rotate(${reduced() ? base : tilt + base}deg) scale(${reduced() ? 1 : lift})`;
        });
        drawLinks(ids); placeSelbar();
      };
      const up = () => {
        el.removeEventListener("pointermove", mv); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
        starts.forEach(s => {
          s.el.classList.remove("drag");
          if (!moved) { s.el.style.transform = transformOf(s.g); return; }
          const from = s.el.style.transform, x = Math.round(s.cur.x / 8) * 8, y = Math.round(s.cur.y / 8) * 8; // lib demo.js:118 8px snap
          s.el.style.transform = transformOf(s.g, { x, y });
          anim(s.el, [{ transform: from }, { transform: s.el.style.transform }], { dur: 530, ease: E.settle });
          apply({ op: "move", id: s.g.id, x, y });
        });
        drawLinks(ids); placeSelbar();
      };
      el.addEventListener("pointermove", mv); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    });
    el.addEventListener("dblclick", () => { const ed = $<HTMLElement>("[contenteditable]", el); if (ed) { ed.focus(); document.getSelection()?.selectAllChildren(ed); } });
    el.addEventListener("input", e => {
      const ed = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>("[contenteditable]") : null; if (!ed) return;
      const id = el.dataset.id ?? "";
      clearTimeout(Number(el.dataset.t ?? 0));
      el.dataset.t = String(window.setTimeout(() => { apply({ op: "update-item", id, text: ed.textContent ?? "" }); }, 400));
    });
    el.addEventListener("focusout", e => {
      const ed = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>("[contenteditable]") : null; if (!ed) return;
      const it = itemById(el.dataset.id ?? ""), text = ed.textContent ?? "";
      if (it && (it.type === "sticky" || it.type === "text") && it.text !== text) { clearTimeout(Number(el.dataset.t ?? 0)); apply({ op: "update-item", id: it.id, text }); }
    });
  }

  // ---------- selection + floating bar ----------
  function setSel(ids: string[]) {
    sel = new Set(ids);
    $$(".wb-item", world).forEach(e => e.classList.toggle("sel", sel.has(e.dataset.id ?? "")));
    placeSelbar(true);
  }
  function placeSelbar(rebuild = false) {
    const bar = $("#c-wb-selbar"), wb = $("#c-wb"); if (!bar || !wb) return;
    if (!sel.size || busy) { bar.hidden = true; return; }
    const els = [...sel].map(elOf).filter((x): x is HTMLElement => !!x); if (!els.length) { bar.hidden = true; return; }
    const rs = els.map(e => e.getBoundingClientRect()), wr = wb.getBoundingClientRect();
    const x = (Math.min(...rs.map(r => r.left)) + Math.max(...rs.map(r => r.right))) / 2 - wr.left, y = Math.min(...rs.map(r => r.top)) - wr.top - 14;
    if (rebuild || bar.hidden) {
      bar.innerHTML = `<button class="ask" type="button" data-sb="ask"><span class="orb"></span>에이전트에게 묻기</button><button type="button" data-sb="link">연결 찾기</button><button type="button" data-sb="group">주제별 묶기</button><button type="button" data-sb="note">노트로</button><button type="button" data-sb="quiz">퀴즈</button><button type="button" data-sb="date">날짜 제안</button><span class="sep"></span>${SWATCHES.map(c => `<span class="sw c-${c}" role="button" tabindex="0" data-color="${c}" aria-label="색 ${c}"></span>`).join("")}`;
      if (bar.hidden) { bar.hidden = false; anim(bar, [{ opacity: 0, transform: "translate(-50%, calc(-100% + 6px))" }, { opacity: 1, transform: "translate(-50%, -100%)" }], { dur: 180 }); }
    }
    bar.style.left = clamp(x, 260, wr.width - 260) + "px"; bar.style.top = Math.max(110, y) + "px";
  }
  function selAction(k: string) {
    if (k === "link" || k === "group" || k === "ask") void tidy();
    else if (k === "quiz") quiz();
    else if (k === "note") ctx.go("notes", app.live() ? null : "lec13");
    else if (k === "date") ctx.go("calendar");
  }

  // ---------- canvas pointer: pan, marquee, tools ----------
  function bindCanvas() {
    // Two-finger pinch zooms around the midpoint (phones). Tracked in the capture phase so a finger that lands on a
    // card still counts; while a pinch is on, the one-finger pan below stands still.
    const fingers = new Map<number, Pt>();
    const pair = () => { const [a, b] = [...fingers.values()]; return a && b ? { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null; };
    vp.addEventListener("pointerdown", e => {
      if (e.pointerType !== "touch") return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const p = pair(); if (fingers.size === 2 && p) pinch = { d0: p.d, z0: view.z };
    }, true);
    vp.addEventListener("pointermove", e => {
      if (!fingers.has(e.pointerId)) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const p = pair(); if (pinch && p) zoomAt(pinch.z0 * p.d / pinch.d0, p.x, p.y);
    }, true);
    const lift = (e: PointerEvent) => { fingers.delete(e.pointerId); if (fingers.size < 2) pinch = null; };
    vp.addEventListener("pointerup", lift, true); vp.addEventListener("pointercancel", lift, true);
    vp.addEventListener("pointerdown", e => {
      if (pinch) return;
      if (closest(e, ".wb-item, .wlabel, .frame-t button")) return;
      yieldNow();
      const panMode = tool === "h" || spaceDown || e.button === 1 || e.pointerType === "touch";
      if (tool === "s" && !panMode) { const p = toWorld(e.clientX, e.clientY); addSticky(p.x - 94, p.y - 40); setTool("v"); return; }
      if (tool === "t" && !panMode) { const p = toWorld(e.clientX, e.clientY); addText(p.x, p.y); setTool("v"); return; }
      vp.setPointerCapture(e.pointerId);
      if (panMode) {
        vp.classList.add("panning");
        const s = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
        const mv = (ev: PointerEvent) => {
          if (ev.pointerId !== e.pointerId) return;
          if (pinch) { Object.assign(s, { x: ev.clientX, y: ev.clientY, vx: view.x, vy: view.y }); return; } // resume panning from here after the pinch
          view.x = s.vx + ev.clientX - s.x; view.y = s.vy + ev.clientY - s.y; applyView();
        };
        const up = (ev: PointerEvent) => { if (ev.pointerId !== e.pointerId) return; vp.classList.remove("panning"); vp.removeEventListener("pointermove", mv); vp.removeEventListener("pointerup", up); vp.removeEventListener("pointercancel", up); };
        vp.addEventListener("pointermove", mv); vp.addEventListener("pointerup", up); vp.addEventListener("pointercancel", up);
        return;
      }
      const wb = must("#c-wb"), r0 = wb.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
      const box = h("div", { class: "marquee" }); wb.append(box);
      if (!e.shiftKey) setSel([]);
      const mv = (ev: PointerEvent) => Object.assign(box.style, { left: Math.min(sx, ev.clientX) - r0.left + "px", top: Math.min(sy, ev.clientY) - r0.top + "px", width: Math.abs(ev.clientX - sx) + "px", height: Math.abs(ev.clientY - sy) + "px" });
      const up = (ev: PointerEvent) => {
        vp.removeEventListener("pointermove", mv); vp.removeEventListener("pointerup", up);
        const b = box.getBoundingClientRect(); box.remove();
        if (b.width < 6 && b.height < 6) return;
        if (tool === "f") {
          const a = toWorld(b.left, b.top), z = toWorld(b.right, b.bottom);
          const f = { id: "f" + Date.now().toString(36), x: Math.round(a.x / 8) * 8, y: Math.round(a.y / 8) * 8, w: Math.max(120, Math.round((z.x - a.x) / 8) * 8), h: Math.max(80, Math.round((z.y - a.y) / 8) * 8), title: "새 프레임", sub: "", slots: [] as [number, number][], by: "student" as const };
          apply({ op: "add-frame", frame: f });
          anim(world.querySelector(`[data-frame="${f.id}"]`), [{ clipPath: "inset(0 100% 100% 0 round 16px)" }, { clipPath: "inset(-48px -4px -4px -4px round 16px)" }], { dur: 420, ease: E.reveal });
          setTool("v"); return;
        }
        const hit = $$(".wb-item", world).filter(el => { const r = el.getBoundingClientRect(); return r.right > b.left && r.left < b.right && r.bottom > b.top && r.top < b.bottom; }).map(el => el.dataset.id ?? "");
        setSel([...new Set([...(ev.shiftKey ? sel : []), ...hit])]);
      };
      vp.addEventListener("pointermove", mv); vp.addEventListener("pointerup", up);
    });
    vp.addEventListener("wheel", e => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) zoomAt(view.z * Math.exp(-e.deltaY * 0.0025), e.clientX, e.clientY);
      else { view.x -= e.deltaX; view.y -= e.deltaY; applyView(); }
    }, { passive: false });
    world.addEventListener("click", e => {
      const a = closest(e, "[data-accept]"), r = closest(e, "[data-reject]");
      if (a) { e.stopPropagation(); acceptOne(a.dataset.accept ?? "", a.dataset.step ?? ""); }
      else if (r) { e.stopPropagation(); rejectOne(r.dataset.reject ?? "", r.dataset.step ?? ""); }
    });
  }
  function setTool(t: string) {
    tool = t;
    $$(".wb-tools .tb").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.tool === t)));
    vp.classList.toggle("tool-h", t === "h");
    vp.style.cursor = t === "s" || t === "t" || t === "f" ? "crosshair" : "";
    if (t === "a") app.toast("화살표: 시작 카드 → 끝 카드를 차례로 누르세요");
    arrowFrom = null;
  }
  function arrowPick(id: string) {
    if (!arrowFrom) { arrowFrom = id; setSel([id]); return; }
    if (arrowFrom === id) return;
    const arrow = { id: "a" + Date.now().toString(36), from: arrowFrom, to: id, label: "", sourceId: null, by: "student" as const };
    arrowFrom = null; setTool("v");
    if (apply({ op: "connect", arrow })) { drawIn(arrow.id); app.toast("화살표를 그렸어요", { undo: () => ctx.actions.board.apply({ op: "remove", ids: [arrow.id] }) }); }
  }
  function addSticky(x: number, y: number) {
    const b = B(), color = SWATCHES[b.items.filter(i => i.type === "sticky").length % SWATCHES.length] ?? "lemon";
    const it: BoardItem = { id: "s" + Date.now().toString(36), type: "sticky", x: Math.round(x / 8) * 8, y: Math.round(y / 8) * 8, color, rot: Math.round((Math.random() - 0.5) * 30) / 10, text: "", by: "student" };
    apply({ op: "add-item", item: it });
    const el = elOf(it.id); if (!el) return;
    anim(el, [{ transform: `translate(${it.x}px, ${it.y - 30}px) rotate(${(it.type === "sticky" ? it.rot : 0) - 6}deg) scale(1.04)`, opacity: 0 }, { transform: el.style.transform, opacity: 1 }], { dur: 530, ease: E.settle });
    life.timeout(() => $<HTMLElement>("[contenteditable]", el)?.focus(), 60);
    setSel([it.id]);
  }
  function addText(x: number, y: number) {
    const it: BoardItem = { id: "t" + Date.now().toString(36), type: "text", x: Math.round(x), y: Math.round(y), text: "제목", by: "student" };
    apply({ op: "add-item", item: it });
    const ed = $<HTMLElement>("[contenteditable]", elOf(it.id) ?? world);
    life.timeout(() => { ed?.focus(); if (ed) document.getSelection()?.selectAllChildren(ed); }, 30);
  }
  function exportMd() {
    const b = B(), lines = [`# ${b.title}`, "", `> ${b.subtitle} · ${m().demoLabel}`, ""];
    for (const f of b.frames.filter(x => !x.pending)) lines.push(`## ${f.title}${f.sub ? ` — ${f.sub}` : ""}`, "");
    for (const it of b.items.filter(x => !x.pending || x.movedFrom)) {
      if (it.type === "card") lines.push(`- **${it.title}** (${it.kind}) — ${it.body}`, `  - ${it.sourceLabel}${it.timecode ? ` · ▶ ${it.timecode}` : ""}`);
      else if (it.type === "sticky" || it.type === "text") lines.push(`- ${it.text || "(빈 메모)"} · ${it.by === "agent" ? "에이전트" : "학생"}`);
      else lines.push(`- 노트 임베드: ${it.title}`);
    }
    for (const a of b.arrows.filter(x => !x.pending)) lines.push(`- 연결: ${itemLabel(a.from)} → ${itemLabel(a.to)}${a.label ? ` (${a.label})` : ""}`);
    const blob = new Blob([lines.join("\n") + "\n"], { type: "text/markdown;charset=utf-8" }), url = URL.createObjectURL(blob);
    const a = h("a", { href: url, download: `${b.title.replace(/\s+/g, "-")}.md` }) as HTMLAnchorElement;
    document.body.append(a); a.click(); a.remove(); life.timeout(() => URL.revokeObjectURL(url), 1000);
    app.toast("Markdown으로 내보냈어요 · 카드마다 원문 줄 포함", { mono: `${b.title.replace(/\s+/g, "-")}.md` });
  }
  const itemLabel = (id: string) => { const it = itemById(id); return !it ? id : it.type === "card" || it.type === "note" ? it.title : it.text; };

  // ---------- tray → board (M2 magnetic snap into core's free frame slots) ----------
  function freeSlots() {
    const b = B(), out: { frameId: string; title: string; x: number; y: number; w: number; h: number }[] = [];
    for (const f of b.frames) for (const [sx, sy] of f.slots) {
      const x = f.x + sx, y = f.y + sy;
      if (!b.items.some(i => Math.abs(i.x - x) < 4 && Math.abs(i.y - y) < 4)) out.push({ frameId: f.id, title: f.title, x, y, w: 264, h: 180 });
    }
    return out;
  }
  /** Live: the header key is the note quiz (the board's one real proposal route) while vm.availability.agent is ok;
   *  otherwise it stays in place, aria-disabled, and says the agent's own reason. */
  function syncAgent() {
    const b = $("#c-wb-tidy"); if (!b || !app.live()) return;
    const ag = boardAgent(m());
    b.toggleAttribute("data-live-quiz", ag.quiz);
    if (ag.quiz) b.removeAttribute("aria-disabled"); else b.setAttribute("aria-disabled", "true");
    must("#c-wb-agent-why").textContent = ag.quiz ? "저장된 강의 노트를 골라 퀴즈 카드 제안을 받아요" : ag.reason;
    const retry = $("#c-wb-retry"); if (retry) retry.hidden = !(ag.retry && ctx.ui.retryReads);
  }
  function renderTray() {
    const l = $("#c-tray-list"); if (!l) return;
    if (app.live()) {
      const cap = $("#c-tray-cap"); if (cap) cap.textContent = trayCaption(m());
      const sub = $("#c-tray-sub"); if (sub) { sub.textContent = traySubtitle(m()); sub.hidden = !sub.textContent; }
      const html = trayHtml(m()); if (l.dataset.sig === html) return;
      // keep the student's place: a focused filter tab or key is focused again after the re-render
      const fe = document.activeElement instanceof HTMLElement && l.contains(document.activeElement) ? document.activeElement : null;
      const key = fe ? ["data-student-inbox-filter", "data-student-inbox-source", "data-student-inbox-next"].find(a => fe.hasAttribute(a)) : undefined;
      const val = key && fe ? fe.getAttribute(key) ?? "" : "";
      l.innerHTML = html; l.dataset.sig = html;
      if (key) $<HTMLElement>(`[${key}="${CSS.escape(val)}"]`, l)?.focus();
      return;
    }
    const tray = B().tray;
    l.innerHTML = tray.length ? tray.map(({ item: x, placed }) => {
      const c = m().courses.find(cc => cc.id === x.courseId);
      return `<div class="titem c-${c?.swatch ?? "mint"} ${placed ? "on-board" : ""}" data-tid="${esc(x.id)}" tabindex="0" role="button" aria-label="${esc(x.title)} — ${placed ? "보드에 있음" : "보드로 끌기"}"><span class="tag ${x.kind === "영상에서만" ? "dashed" : "line"}">${esc(x.kind)}</span> <span class="t-cap muted">${esc(c?.name ?? "")}${placed ? " · 보드에 있음" : ""}</span><b>${esc(x.title)}</b><div class="src"><b>원문</b>${srcParts(x.source.label)}</div></div>`;
    }).join("") : app.live() ? `<p class="t-cap muted tray-empty">${esc(m().availability.inbox.reason)}</p>` : '<p class="t-cap muted tray-empty">오늘 온 것이 아직 없어요.</p>';
  }
  function cardFor(id: string, at: Pt): BoardItem | null {
    const t = B().tray.find(x => x.item.id === id); if (!t) return null;
    const x = t.item;
    return { id: "c-" + x.id, type: "card", x: at.x, y: at.y, kind: x.kind, courseId: x.courseId, title: x.title, body: x.summary, sourceId: x.source.id, sourceLabel: "원문 · " + x.source.label, timecode: x.source.timecode, from: x.id, by: "student" };
  }
  function bindTray() {
    const list = must("#c-tray-list");
    list.addEventListener("pointerdown", e => {
      const t = closest(e, ".titem"); if (!t || e.button !== 0) return;
      e.preventDefault();
      const tid = t.dataset.tid ?? "", entry = B().tray.find(x => x.item.id === tid); if (!entry) return;
      if (entry.placed) { app.toast("이미 보드에 있어요 · 원문 줄 유지"); return; }
      const proto = cardFor(tid, { x: 0, y: 0 }); if (!proto) return;
      const c = m().courses.find(cc => cc.id === entry.item.courseId);
      const g = h("div", { class: "drag-ghost" }, h("div", { class: `wcard c-${c?.swatch ?? "mint"}`, html: itemHTML({ ...proto, pending: null, movedFrom: null }) }));
      root().append(g);
      const tb = t.getBoundingClientRect(), off = { x: e.clientX - tb.left, y: e.clientY - tb.top }, z = view.z;
      let pos = { x: tb.left, y: tb.top }, vx = 0, tilt = 0, lift = 1, last = { x: e.clientX, t: performance.now() };
      const inner = g.firstElementChild as HTMLElement; inner.style.transformOrigin = "0 0";
      const draw = () => { g.style.transform = `translate(${pos.x}px, ${pos.y}px) rotate(${reduced() ? 0 : tilt}deg) scale(${(reduced() ? 1 : lift) * z})`; };
      draw();
      const sibs = $$(".titem", list).filter(s => s !== t);
      const restoreSlot = () => { t.style.display = ""; };
      void flip(sibs, () => { t.style.display = "none"; }, { dur: 280 });
      const fr = freeSlots();
      const slotEls = fr.map(s => { const el = h("div", { class: "slot" }); Object.assign(el.style, { transform: `translate(${s.x}px, ${s.y}px)`, width: s.w + "px", height: s.h + "px" }); world.append(el); return el; });
      let lit = -1;
      const mv = (ev: PointerEvent) => {
        const now = performance.now(), inst = (ev.clientX - last.x) / Math.max(1, now - last.t) * 16; last = { x: ev.clientX, t: now };
        vx += (inst - vx) * 0.3; tilt += (clamp(vx * 0.5, -6, 6) - tilt) * 0.2; lift += (1.04 - lift) * 0.35;
        let px = ev.clientX - off.x * z, py = ev.clientY - off.y * z; lit = -1;
        let best: { i: number; sp: Pt } | null = null, bd = 1e9;
        fr.forEach((s, i) => { const sp = toScreen(s.x, s.y), d = Math.hypot(sp.x - px, sp.y - py); if (d < bd) { bd = d; best = { i, sp }; } });
        const bb = best as { i: number; sp: Pt } | null;
        if (bb && bd < 72) { const k = (1 - bd / 72) ** 2 * 0.85; px += (bb.sp.x - px) * k; py += (bb.sp.y - py) * k; lit = bb.i; }
        slotEls.forEach((el, i) => el.classList.toggle("lit", i === lit));
        pos = { x: px, y: py }; draw();
      };
      const up = (ev: PointerEvent) => {
        removeEventListener("pointermove", mv); removeEventListener("pointerup", up);
        const trayEl = must("#c-wb-tray"), tr = trayEl.getBoundingClientRect();
        if (!trayClosed && innerWidth > 760 && ev.clientX < tr.right && ev.clientX > tr.left) { // over the tray → FLIP home
          void done(g.animate([{ transform: g.style.transform }, { transform: `translate(${tb.left}px, ${tb.top}px) rotate(0) scale(${z})` }], { duration: reduced() ? 1 : 280, easing: E.io, fill: "forwards" }))
            .then(() => { g.remove(); slotEls.forEach(s => s.remove()); restoreSlot(); });
          return;
        }
        const slot = lit >= 0 ? fr[lit] : undefined;
        const w = toWorld(pos.x, pos.y), at = slot ? { x: slot.x, y: slot.y } : { x: Math.round(w.x / 8) * 8, y: Math.round(w.y / 8) * 8 };
        const sp = toScreen(at.x, at.y);
        void done(g.animate([{ transform: g.style.transform }, { transform: `translate(${sp.x}px, ${sp.y}px) rotate(0) scale(${z})` }], { duration: reduced() ? 1 : slot ? 490 : 530, easing: slot ? E.snap : E.settle, fill: "forwards" })).then(() => {
          g.remove(); slotEls.forEach(s => s.remove()); restoreSlot();
          const card = cardFor(tid, at); if (!card) return;
          const inv = apply({ op: "add-item", item: card });
          if (slot) anim(world.querySelector(`[data-frame="${slot.frameId}"] .frame-t`), [{ transform: "scale(1)" }, { transform: "scale(1.06)", offset: 0.4 }, { transform: "scale(1)" }], { dur: 360, ease: E.io });
          app.toast(slot ? `‘${slot.title}’에 넣었어요 · 원문 줄 유지` : "보드에 올렸어요 · 원문 줄 유지", { undo: inv ? () => ctx.actions.board.apply(inv) : undefined });
        });
      };
      addEventListener("pointermove", mv); addEventListener("pointerup", up);
    });
  }

  // ---------- agent: proposals, cursor, tidy (M3) ----------
  let thinkIv = 0;
  function think(label: string, on = true) {
    const t = $("#c-wb-think"); if (!t) return;
    if (!on) { void done(exitAnim(t, [{ opacity: 1 }, { opacity: 0 }], 280)).then(() => { t.hidden = true; t.getAnimations().forEach(a => a.cancel()); }); clearInterval(thinkIv); return; }
    must("#c-wbt-l").textContent = label;
    if (t.hidden) {
      t.hidden = false;
      anim($(".think", t), [{ clipPath: "inset(0 50% 0 50% round 18px)" }, { clipPath: "inset(0 0 0 0 round 18px)" }], { dur: 320 });
      const t0 = performance.now(); clearInterval(thinkIv);
      thinkIv = life.interval(() => { const el = $("#c-wbt-t"); if (el) el.textContent = `0:${String(Math.floor((performance.now() - t0) / 1000)).padStart(2, "0")}`; }, 250);
    } else anim($("#c-wbt-l"), [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { dur: 180 });
  }
  /** The student's press wins at once (judges' must-fix: '학생이 누르면 즉시 양보한다'): pending pauses end, tweens land
   *  on their last frame, running reveal/draw/drop animations finish, and the choreography stops where it is; the
   *  proposal itself is untouched and waits in the review bar. */
  let wakers: (() => void)[] = [];
  function pause(ms: number): Promise<void> {
    if (yielded) return Promise.resolve();
    return new Promise(res => { const t = setTimeout(end, reduced() ? Math.min(ms, 60) : ms); function end() { clearTimeout(t); wakers = wakers.filter(f => f !== end); res(); } wakers.push(end); });
  }
  function yieldNow() {
    if (!busy || yielded) return;
    yielded = true;
    wakers.splice(0).forEach(f => f());
  }
  const cur: Pt = { x: 0, y: 0 };
  function setCur(x: number, y: number) { cur.x = x; cur.y = y; cursor.style.transform = `translate(${x}px, ${y}px) scale(var(--iz, 1))`; }
  const dScale = (d: number) => d <= 50 ? 0.8 : d <= 100 ? 0.8 + (d - 50) / 50 * 0.2 : d <= 200 ? 1 + (d - 100) / 100 * 0.3 : d <= 300 ? 1.3 + (d - 200) / 100 * 0.2 : Math.min(1.6, 1.5 + (d - 300) / 100 * 0.1);
  /** Agent motion the student watches stays ≤ 800ms per move and yields on any pointerdown. */
  function arcTo(x: number, y: number, speed = 1, carry?: { id: string; el: HTMLElement; ox: number; oy: number }) {
    const sx = cur.x, sy = cur.y, d = Math.hypot(x - sx, y - sy) * view.z, dur = Math.min(800, 300 * dScale(d) * speed);
    const lift = Math.min(90, d * 0.18), cx = (sx + x) / 2, cy = Math.min(sy, y) - lift;
    return tween(dur, ez.inout, t => {
      const px = (1 - t) ** 2 * sx + 2 * (1 - t) * t * cx + t * t * x, py = (1 - t) ** 2 * sy + 2 * (1 - t) * t * cy + t * t * y;
      setCur(px, py);
      if (carry) { const tilt = Math.sin(Math.PI * t) * 4 * Math.sign(x - sx || 1); carry.el.style.transform = `translate(${px - carry.ox}px, ${py - carry.oy}px) rotate(${tilt}deg) scale(1.03)`; drawLinks(new Set([carry.id])); }
    });
  }
  async function ring() { if (yielded) return; anim($(".ring", cursor), [{ opacity: 0.9, transform: "scale(.4)" }, { opacity: 0, transform: "scale(1.4)" }], { dur: 300 }); await pause(50); }
  async function carryCard(id: string, from: Pt, to: Pt) {
    const el = elOf(id); if (!el || !choreo) return;
    await arcTo(from.x + 40, from.y + 24, 0.5); await ring();
    el.classList.add("drag"); await pause(30);
    await arcTo(to.x + 40, to.y + 24, 0.7, { id, el, ox: 40, oy: 24 });
    const it = itemById(id);
    el.classList.remove("drag");
    choreo.shown.add(id);
    const fromT = el.style.transform, toT = it ? transformOf(it) : transformOf({ ...to, type: "card" });
    el.style.transform = toT;
    if (!yielded) anim(el, [{ transform: fromT }, { transform: toT }], { dur: 530, ease: E.settle });
    const g = world.querySelector<HTMLElement>(`[data-ghost="${CSS.escape(id)}"]`); if (g) { g.hidden = false; if (!yielded) anim(g, [{ opacity: 0 }, { opacity: 1 }], { dur: 200 }); }
    drawLinks(new Set([id]));
    await pause(20);
  }
  /** Plays the arrival of a proposal: cursor-carried moves, frame clip-reveal, arrows drawing, stickies and cards dropping.
   *  Budget: the whole tidy reaches its review bar in ≤ 4.5s, each cursor move ≤ 800ms, and any pointerdown speeds it up. */
  async function choreograph(p: ProposalView) {
    choreo = { pid: p.id, shown: new Set() }; busy = true;
    sync();
    $("#c-wb-orb")?.classList.add("working");
    if (reduced()) { choreo = null; sync(); $("#c-wb-orb")?.classList.remove("working"); busy = false; canvasFocus(); return; }
    const vr = vp.getBoundingClientRect(), start = toWorld(vr.right + 30, vr.top + vr.height * 0.45);
    cursor.hidden = false; setCur(start.x, start.y);
    anim(cursor, [{ opacity: 0 }, { opacity: 1 }], { dur: 200 });
    const moves = p.steps.filter(s => s.status === "pending" && s.op.op === "move" && s.from);
    if (moves.length) { think("보드 읽는 중"); await pause(160); if (!yielded) think(`묶는 중 · ${moves.length}개 옮길게요`); }
    else think("카드 쓰는 중");
    for (const s of moves) { if (!alive || yielded || choreo?.pid !== p.id) break; if (s.op.op === "move" && "id" in s.op && s.from) await carryCard(s.op.id, s.from, { x: s.op.x, y: s.op.y }); }
    for (const s of p.steps) {
      if (!alive || yielded || choreo?.pid !== p.id || s.status !== "pending") continue;
      const op = s.op;
      if (op.op === "add-frame") {
        choreo.shown.add(op.frame.id); sync();
        const fe = world.querySelector(`[data-frame="${CSS.escape(op.frame.id)}"]`);
        anim(fe, [{ clipPath: "inset(0 0 100% 0 round 16px)" }, { clipPath: "inset(-48px -4px -4px -4px round 16px)" }], { dur: 420, ease: E.reveal, fill: "backwards" });
        anim(fe?.querySelector(".frame-t"), [{ transform: "scale(.8)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], { dur: 490, delay: 200, ease: E.snap, fill: "backwards" });
        await pause(160); // the clip-reveal keeps running under the arrows that follow
      } else if (op.op === "connect") {
        think("연결 그리는 중");
        const a = posOf(op.arrow.from), b = posOf(op.arrow.to);
        if (a && b) await arcTo((a.x + b.x) / 2 + 120, (a.y + b.y) / 2 + 40, 0.4);
        choreo.shown.add(op.arrow.id); drawLinks(); drawIn(op.arrow.id);
        await pause(120);
      } else if (op.op === "add-item") {
        await arcTo(op.item.x + 40, op.item.y + 20, 0.5); await ring();
        choreo.shown.add(op.item.id); sync();
        const el = elOf(op.item.id);
        if (el) anim(el, [{ transform: el.style.transform + " translateY(-30px) rotate(-3deg)", opacity: 0 }, { transform: el.style.transform, opacity: 1 }], { dur: 530, ease: E.settle, fill: "backwards" });
        await pause(40);
      }
    }
    if (!alive) return;
    think(`제안 준비됨 · ${p.summary}`);
    if (yielded) settleNow();
    else { const out = toWorld(vr.right + 40, vr.top + 60); await tween(160, ez.out, t => setCur(cur.x + (out.x - cur.x) * t, cur.y + (out.y - cur.y) * t)); }
    cursor.hidden = true; busy = false; yielded = false; choreo = null;
    $("#c-wb-orb")?.classList.remove("working");
    sync();
    canvasFocus();
    life.timeout(() => think("", false), 1400);
  }
  /** After a yield: every reveal, draw and drop still running lands on its last frame (loops are left alone). */
  function settleNow() {
    for (const a of [...world.getAnimations({ subtree: true }), ...cursor.getAnimations({ subtree: true })]) {
      if (a.effect?.getComputedTiming().iterations === Infinity) continue;
      try { a.finish(); } catch { /* already gone */ }
    }
    $$<SVGPathElement>("[data-drawing]", svg as unknown as HTMLElement).forEach(path => { path.style.strokeDasharray = ""; path.style.strokeDashoffset = ""; delete path.dataset.drawing; });
  }
  /** The review bar's ↵ / Esc read from the canvas: focus goes back to it when the request came from the 정리 button. */
  function canvasFocus() {
    const fe = document.activeElement;
    if (app.view === "board" && (!fe || fe === document.body || fe.id === "c-wb-tidy" || fe.id === "c-wb-ask")) vp.focus({ preventScroll: true });
  }
  /** Live has no board tidy route: say so in the agent's own terms (vm.availability.agent), never a scripted proposal. */
  function agentOff(): boolean {
    if (!app.live()) return false;
    const ag = boardAgent(m());
    // the chip names the subject, not a state: core's reason already says why (DP04.5: a served route that is not
    // ready, or could not be read, is never called 연결 전)
    app.toast(ag.tidy, { mono: ag.quiz ? "보드 정리" : "에이전트" });
    return true;
  }
  async function tidy() {
    if (busy || app.view !== "board" || agentOff()) return;
    const open = boardProp();
    if (open) { app.toast("먼저 지난 제안을 수락하거나 거절해 주세요"); return; }
    setSel([]);
    const p = ctx.actions.agent.propose({ kind: "board-arrange" });
    if (!p) { app.toast("이미 정리된 보드예요 · 스티키를 더 붙이면 다시 묶어 볼게요"); return; }
    app.log(`보드 ‘${B().title}’ · 정리 제안 (${p.summary})`);
  }
  function quiz() {
    if (agentOff()) return;
    const p = ctx.actions.agent.propose({ kind: "board-quiz" });
    if (!p) { app.toast("이미 제안한 퀴즈 카드가 보드에 있어요"); return; }
    app.log(`보드 ‘${B().title}’ · 퀴즈 카드 제안 (${p.summary})`);
  }
  function renderReview() {
    const r = $("#c-wb-review"); if (!r) return;
    const p = boardProp();
    if (!p || (choreo && choreo.pid === p.id)) { if (!r.hidden) void done(exitAnim(r, [{ opacity: 1 }, { opacity: 0, transform: "translate(-50%, 8px)" }], 350)).then(() => { r.hidden = true; r.getAnimations().forEach(a => a.cancel()); }); return; }
    const sig = `${p.id}:${p.pending}`;
    if (r.dataset.sig === sig && !r.hidden) return;
    const fresh = r.hidden; r.dataset.sig = sig; r.hidden = false; r.dataset.pid = p.id;
    const srcN = new Set(p.steps.map(s => s.sourceId).filter(Boolean)).size;
    r.innerHTML = `<span class="orb"></span><span class="tx">에이전트 제안 · ${esc(p.summary)}<span class="t-mono">근거 ${srcN} · 남은 ${p.pending}</span></span><button class="btn btn-ghost btn-sm more" type="button" data-rv="one">하나씩</button><button class="btn btn-ghost btn-sm" type="button" data-rv="no">거절 <kbd>Esc</kbd></button><button class="btn btn-acc btn-sm" type="button" data-rv="yes">모두 수락 <kbd>↵</kbd></button><button class="rv-min" type="button" data-rv="min" aria-label="제안 바 접기" aria-expanded="true">${I.down}</button>`;
    r.dataset.n = "제안 확인하기";
    if (fresh) anim(r, [{ opacity: 0, transform: "translate(-50%, 12px)" }, { opacity: 1, transform: "translate(-50%, 0)" }], { dur: 350, ease: E.sheet });
  }
  function acceptAll() {
    const p = boardProp(); if (!p) return;
    ctx.actions.agent.accept(p.id);
    $$(".wlabel .ok-chk", world).forEach((c, i) => anim(c, [{ transform: "scale(.6)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], { dur: 490, delay: i * 60, ease: E.snap, fill: "backwards" }));
    app.log(`보드 ‘${B().title}’ · 에이전트 제안 수락 (${p.summary})`);
    app.toast("수락했어요 · 확정으로 바뀌었어요", { mono: `턴 ${p.turn}`, undo: () => { ctx.actions.agent.undo(p.turn); } });
  }
  function rejectAll() {
    const p = boardProp(); if (!p) return;
    ctx.actions.agent.reject(p.id);
    app.toast("제안을 모두 거절했어요 · 보드는 그대로예요");
  }
  function acceptOne(pid: string, step: string) { ctx.actions.agent.accept(pid, step); }
  function rejectOne(pid: string, step: string) { ctx.actions.agent.reject(pid, step); }

  // ---------- phone: the 수집함 opens as a sheet over the canvas from its tab (the side tray has no room) ----------
  const phone = () => innerWidth <= 760;
  let trayEntry = 0; // the phone sheet's history entry (back.ts): Back closes it
  function phoneTray(open: boolean, fromHistory = false) {
    const t = must("#c-wb-tray"), tab = must("#c-tray-open");
    if (open && !trayEntry) trayEntry = overlayOpened(() => phoneTray(false, true));
    if (!open && trayEntry) { const id = trayEntry; trayEntry = 0; if (!fromHistory) overlayClosed(id); }
    t.classList.toggle("sheet", open); tab.setAttribute("aria-expanded", String(open));
    if (open) $<HTMLElement>("#c-tray-x", t)?.focus(); else if (t.contains(document.activeElement)) tab.focus();
  }
  function syncTrayTab() {
    const tab = $("#c-tray-open"); if (!tab) return;
    tab.hidden = phone() ? false : !trayClosed;
    if (!phone()) { if (trayEntry) phoneTray(false); must("#c-wb-tray").classList.remove("sheet"); tab.setAttribute("aria-expanded", String(!trayClosed)); }
  }

  // DP04.48: on a phone the header wraps (its right-hand group drops to a second row), so the sheet and its tab start
  // below the header's real height, never over 다시 확인 or 정리. The height is published as --wb-head-h.
  function followHeader() {
    const head = $<HTMLElement>(".wb-head"), host = head?.parentElement;
    if (!head || !host || typeof ResizeObserver === "undefined") return;
    const sync = () => host.style.setProperty("--wb-head-h", `${Math.ceil(head.getBoundingClientRect().height)}px`);
    const watch = new ResizeObserver(sync); watch.observe(head); sync();
    life.add(() => watch.disconnect());
  }

  // ---------- chrome + keys ----------
  function bindChrome() {
    $$(".wb-tools .tb").forEach(b => b.addEventListener("click", () => setTool(b.dataset.tool ?? "v")));
    must("#c-wb-tidy").addEventListener("click", () => void tidy());
    $("#c-wb-retry")?.addEventListener("click", () => ctx.ui.retryReads?.());
    followHeader();
    $("#c-wb-ask")?.addEventListener("click", () => void tidy());
    $$(".zoom [data-z]").forEach(b => b.addEventListener("click", () => zoomAt(view.z * (Number(b.dataset.z) > 0 ? 1.2 : 1 / 1.2))));
    must("#c-wb-zoom").addEventListener("click", () => fit(true));
    must("#c-wb-export").addEventListener("click", exportMd);
    must("#c-tray-x").addEventListener("click", () => { if (phone()) { phoneTray(false); return; } trayClosed = true; must("#c-wb-tray").classList.add("closed"); must("#c-tray-open").hidden = false; });
    must("#c-tray-open").addEventListener("click", () => { if (phone()) { phoneTray(!must("#c-wb-tray").classList.contains("sheet")); return; } trayClosed = false; must("#c-wb-tray").classList.remove("closed"); must("#c-tray-open").hidden = true; });
    syncTrayTab();
    must("#c-wb-review").addEventListener("click", e => {
      const b = closest(e, "[data-rv]"); if (!b) return;
      const k = b.dataset.rv, r = must("#c-wb-review");
      if (k === "yes") acceptAll(); else if (k === "no") rejectAll();
      else if (k === "one") { app.toast("카드·연결에 올리면 ✓ ✕ 가 나와요"); world.querySelector(".wlabel.prop, .wb-item .prop-acts")?.closest(".wb-item, .wlabel")?.scrollIntoView({ block: "center" }); }
      else if (k === "min") { const mn = r.classList.toggle("min"); b.setAttribute("aria-expanded", String(!mn)); b.style.transform = mn ? "rotate(180deg)" : ""; }
    });
    must("#c-wb-selbar").addEventListener("click", e => {
      const sb = closest(e, "[data-sb]"); if (sb) { selAction(sb.dataset.sb ?? ""); return; }
      const col = closest(e, "[data-color]");
      if (col) [...sel].map(itemById).forEach(i => { if (i && i.type === "sticky" && !i.pending) apply({ op: "update-item", id: i.id, color: (col.dataset.color ?? "lemon") as Swatch }); });
    });
    bindTray();
    $("[data-wb-sticky]")?.addEventListener("click", () => app.cmds.addSticky?.());
  }
  life.on(window, "keydown", e => {
    if (app.view !== "board" || app.overlays.cmdk.isOpen() || app.overlays.takeover.isOpen() || document.querySelector("dialog[open]")) return;
    const typing = !!closest(e, "[contenteditable='true'], input, textarea, select");
    const mod = e.metaKey || e.ctrlKey;
    if (!e.repeat && !["Meta", "Control", "Shift", "Alt"].includes(e.key)) yieldNow(); // a key is a press too
    if (e.code === "Space" && !typing) { spaceDown = true; vp.classList.add("pan"); e.preventDefault(); return; }
    if (mod && e.key === "Enter") { e.preventDefault(); void tidy(); return; }
    if (mod && (e.key === "=" || e.key === "+")) { e.preventDefault(); zoomAt(view.z * 1.2); return; }
    if (mod && e.key === "-") { e.preventDefault(); zoomAt(view.z / 1.2); return; }
    if (mod && e.key.toLowerCase() === "z" && !typing && !e.defaultPrevented) { const inv = undo.pop(); if (inv) { e.preventDefault(); ctx.actions.board.apply(inv); } return; }
    if (typing || mod || e.altKey) { if (e.key === "Escape" && typing) (e.target as HTMLElement).blur(); return; }
    if (e.key === "Escape" && $("#c-wb-tray.sheet")) { e.preventDefault(); phoneTray(false); return; }
    // ↵ / Esc decide the whole proposal only from the canvas or the page: on a focused control (거절, a per-step ✕,
    // a card) the key belongs to that control, so Enter on 거절 can never accept everything.
    const p = boardProp(), onControl = !!closest(e, "button, a[href], summary, [role='button'], [tabindex]:not(#c-wb-vp)");
    if (p && !busy && !onControl && e.key === "Enter") { e.preventDefault(); acceptAll(); return; }
    if (p && !busy && !onControl && e.key === "Escape") { e.preventDefault(); rejectAll(); return; }
    if (e.key === "Escape") { setSel([]); setTool("v"); return; }
    const k = e.key.toLowerCase();
    if (k.length === 1 && "vhstaf".includes(k)) setTool(k);
    if (k === "1") fit(true);
    if (k === "2" && sel.size) { const rs = [...sel].map(elOf).filter((x): x is HTMLElement => !!x).map(x => x.getBoundingClientRect()); if (rs.length) zoomAt(Math.min(1.4, view.z * 1.5), (Math.min(...rs.map(r => r.left)) + Math.max(...rs.map(r => r.right))) / 2, (Math.min(...rs.map(r => r.top)) + Math.max(...rs.map(r => r.bottom))) / 2); }
    if ((k === "backspace" || k === "delete") && sel.size) {
      const del = [...sel].map(itemById).filter((i): i is BoardItemView => !!i && (i.type === "sticky" || i.type === "text") && !i.pending);
      if (!del.length) { app.toast("LMS 카드는 지우지 않아요 · 스티키와 텍스트만 지워요"); return; }
      const inv = apply({ op: "remove", ids: del.map(d => d.id) }); setSel([]);
      app.toast(`스티키 ${del.length}개를 지웠어요`, { undo: inv ? () => ctx.actions.board.apply(inv) : undefined });
    }
  });
  life.on(window, "keyup", e => { if (e.code === "Space") { spaceDown = false; vp?.classList.remove("pan"); } });
  life.on(window, "resize", () => { if (app.view === "board" && built) { placeSelbar(); syncTrayTab(); } });
  app.cmds.addSticky = () => { if (!built) return; const r = vp.getBoundingClientRect(), p = toWorld(r.left + r.width / 2, r.top + r.height / 2); addSticky(p.x - 94, p.y - 75); };
  app.cmds.tidy = () => void tidy();

  /** New proposals that arrive while the board is visible play their arrival; quiz cards also bring the view to them. */
  function arrivals() {
    for (const p of m().proposals) {
      if (!p.kind.startsWith("board") || seenProps.has(p.id)) continue;
      seenProps.add(p.id);
      if (!p.pending || busy) continue;
      // quiz cards land below the frames: bring their spot into view first (no zoom-out past the readable floor)
      const spots = p.kind === "board-quiz" ? p.steps.flatMap(s => s.op.op === "add-item" && "item" in s.op ? [[s.op.item.x, s.op.item.y, s.op.item.x + 264, s.op.item.y + 170]] : []) : [];
      busy = true; yielded = false;
      void (spots.length ? reveal(spots) : Promise.resolve()).then(() => choreograph(p));
      return true;
    }
    return false;
  }
  return {
    show(_sub, first) {
      if (!built) { shell(); sync(); }
      else sync();
      if (first || !fitted) { requestAnimationFrame(() => { home(); fitted = true; drawLinks(); if (!arrivals()) renderReview(); }); }
      else if (!arrivals()) renderReview();
    },
    onChange(_vm: ViewModel, c: Change) {
      if (!built) return;
      if (!c.scopes.some(s => s === "board" || s === "agent" || s === "inbox" || s === "notes" || s === "review" || s === "run")) return;
      if (app.view === "board" && arrivals()) return;
      sync({ animate: c.source !== "sync" });
    },
    dispose() { alive = false; clearInterval(thinkIv); },
  };
}
