// Option C 「크롬」 — 오늘, ported from trial C js/today.js onto the core model: identity band with the YEAR
// "receive" and the LCD odometer, needs-you band (rule + chip only), the per-course strip with hover wires and
// the agents room (fleet + run Gantt with scrubber), the inbox (body-judged first, 원문 line on every row), the
// student's own materials, and the rail (classes, deadlines, todos with the M8 check-off, continue).
// State changes only go through ctx.actions; animations replay the diff between two models.
// DP03.3: the 오늘 regions carry core's data-lms-region names (inside the templates that repaint them), the course chips
// data-lms-item, and the morning drop stays down while core's first-run stage is up (html[data-lms-onb]).
import { kstDate } from "../../core/kst.js";
import type { Change, CourseView, InboxItemView, MaterialView, NeedView, ViewModel } from "../../core/types.js";
import type { AppC, ViewMod } from "./app.js";
import {
  $, $$, anim, cState, clamp, closest, done, E, esc, exitAnim, flip, frag, h, I, must, ORDER, PIPE, quoteHTML, receive, reduced, reel, root,
  srcLine, statusTag, viewTransition, wait,
} from "./kit.js";
import { toMin } from "./shell.js";

type Verb = "B" | "N" | "A" | "E" | "X";
const DROP_KEY = "lms-bot.v1.c.drop";

function shouldDrop(): boolean {
  // DP03.3: no curtain while core's first-run stage is up (core sets this before the option mounts); checked before
  // drop=1 and before the day's key is spent, so the drop still plays once the stage has closed
  if (document.documentElement.dataset.lmsOnb) return false;
  const q = new URLSearchParams(location.search);
  if (q.get("drop") === "1") return true;
  if (q.get("drop") === "0" || q.has("state")) return false;
  try { // once per tab session, keyed by the Seoul day (U139: the UTC day turns at 09:00 KST); a blocked sessionStorage skips the drop
    const today = kstDate(new Date().toISOString());
    if (sessionStorage.getItem(DROP_KEY) === today) return false;
    sessionStorage.setItem(DROP_KEY, today);
    return true;
  } catch { return false; }
}

// ---------- the student's own materials (자료 추가): 원문 line + date candidates + read progress ----------
function matHTML(x: MaterialView): string {
  const d = x.analysis.dates, units = x.analysis.units.length, readN = x.read.length;
  const dates = d.slice(0, 3).map(c => `<button type="button" class="mat-date ${c.needsReview ? "review" : ""}" data-mat-src="${esc(x.id)}" data-s="${c.start}" data-e="${c.end}"><span class="t-mono">${esc(c.date ? c.date.slice(5).replace("-", "/") + (c.time ? " " + c.time : "") : "날짜 미정")}</span>${c.needsReview ? '<span class="tag need-line">확인 필요</span>' : ""}</button>`).join("");
  const first = d[0];
  return `<article class="row mat c-lilac" data-mat="${esc(x.id)}">
    <div class="row-main">
      <div class="row-meta"><span class="t-label">${esc(x.material.course)}</span><span class="tag line">${I.file}내 자료</span><span class="t-cap muted">${x.material.kind === "notice" ? "공지" : "강의노트"}${x.unsaved ? " · 이 탭에만" : ""}</span></div>
      <h3 class="t-title">${esc(x.material.title)}</h3>
      <p class="row-sum">날짜 후보 <span class="num">${d.length}</span> · 읽기 단위 <span class="num">${units}</span>${x.published ? ` · 읽음 <span class="num">${readN}/${units}</span>` : " · 복습 초안"}</p>
      ${dates ? `<div class="mat-dates">${dates}</div>` : ""}
      <div class="row-foot"><div class="src"><b>원문</b><span>직접 추가</span><span class="sep">·</span><span>${esc(x.material.sourceDate || "작성일 미입력")}</span><span class="sep">·</span><button type="button" data-mat-src="${esc(x.id)}" data-s="${first?.start ?? ""}" data-e="${first?.end ?? ""}">${first ? "날짜 근거" : "본문 확인"}</button></div>
        <div class="row-acts"><button class="verb primary" type="button" data-mat-open="${esc(x.id)}">읽기<kbd>↵</kbd></button><a class="verb" href="#notes/mat-${esc(x.id)}">노트에서</a><a class="verb" href="#calendar">캘린더</a></div></div>
    </div></article>`;
}

/** The 내 자료 section (the same in preview and live: the student's own pastes, kept in this browser only). */
export function matsHTML(ms: MaterialView[]): string {
  return `<div class="inbox-h mats-h"><h2 class="t-section">내 자료</h2><span class="num">${ms.length}</span><span class="hint">직접 붙여넣은 공지·강의노트 · 이 브라우저에만</span></div>
    <div class="rows">${ms.length ? ms.slice(0, 5).map(matHTML).join("") : `<div class="row unknown c-lilac"><div><h3>공지나 강의노트를 붙여넣으면 날짜 후보와 읽기 단위를 만들어 드려요</h3></div><button class="btn btn-ghost btn-sm" type="button" data-mat-add>자료 추가</button></div>`}</div>
    ${ms.length > 5 ? `<button class="btn-link" type="button" data-mat-lib>자료함에서 ${ms.length - 5}개 더 보기</button>` : ""}`;
}

export function initToday(app: AppC): ViewMod {
  const { ctx, life } = app;
  const m = () => app.m();
  const st = { cur: 0, filter: null as string | null, collapsed: null as string | null, room: false, dirty: true, skipRail: false };
  let prev: ViewModel | null = null;
  let checks: number[] = [];

  // ---------- text derived from the model ----------
  const courseOf = (id: string): CourseView | undefined => m().courses.find(c => c.id === id);
  function heroText(vm: ViewModel): string {
    const n = vm.inbox.length, cancel = vm.inbox.filter(i => i.kind === "휴강").length;
    if (vm.loading) return "07:30 수집 중";
    if (vm.run.stale) return `${vm.run.staleAt?.slice(0, 5) ?? "어제"} 기준 ${n}건 · 오늘은 모름`;
    if (!vm.inboxTotal) return "오늘 끝 · 새로 온 것 0";
    if (!n) return "오늘 끝 · 정리 완료";
    return `오늘 새로 온 ${n}건${cancel ? ` · 휴강 ${cancel}` : ""}`;
  }
  function daySum(vm: ViewModel): string {
    if (vm.loading || vm.run.stale) return `<span class="derived"><span class="orb orb-mini"></span>파생</span> ${esc(vm.run.summary)}`;
    const picks = [vm.inbox.find(i => i.kind === "휴강"), vm.inbox.find(i => i.kind === "마감")].filter((x): x is InboxItemView => !!x);
    const lines = picks.map(i => `${esc(courseOf(i.courseId)?.name ?? "")} ${esc(i.title.replace(/^[^,·]+,\s*/, ""))}`).join(", ");
    const names = vm.run.unknown.map(c => c.name).join("·");
    const missing = vm.run.unknown.length
      ? `<b id="c-missing">${esc(names)}${topic(names)} 이 요약에 없어요 — 모름.</b>`
      : `<b id="c-missing">${vm.run.total}과목 모두 이 요약에 들어 있어요.</b>`;
    return `<span class="derived"><span class="orb orb-mini"></span>파생 · 근거 ${vm.inbox.length}</span> ${lines ? lines + ". " : ""}${missing}`;
  }
  /** Topic particle for a Korean word: 은 after a final consonant (batchim), 는 otherwise (or after a non-Hangul end). */
  function topic(word: string): string {
    const code = word.trim().charCodeAt(word.trim().length - 1) - 0xac00;
    return code >= 0 && code <= 11171 && code % 28 !== 0 ? "은" : "는";
  }
  const lcdNew = (vm: ViewModel) => vm.loading ? "--" : vm.run.stale ? "??" : String(vm.inbox.length).padStart(2, "0");

  // ---------- render ----------
  function render() {
    const vm = m();
    const dl = vm.deadlines[0];
    must("#v-today").innerHTML = `
    <div class="view-inner tday" id="c-today">
      <section class="idband" aria-label="오늘 요약" data-lms-region="hero">
        <div class="id-l">
          <div class="kick t-mono ks"><span class="dot" id="c-kick-dot"></span><span>${esc(vm.run.label)} · run ${esc(vm.run.id)}</span><span>·</span><span id="c-verdict">${esc(vm.run.verdict)}</span></div>
          <h1 class="t-hero" id="c-hero">${esc(heroText(vm))}</h1>
          <p class="daysum" id="c-daysum">${daySum(vm)}</p>
        </div>
        <div class="lcd lcd-row" id="c-lcd" role="group" aria-label="숫자 요약">
          <div class="cell"><span class="k"></span><span class="lcd-num" id="c-lcd-new">${lcdNew(vm)}</span><span class="cap">${vm.run.stale ? "새로 온 것 · 모름" : "새로 온 것"}</span></div>
          <div class="cell"><span class="k"></span><span class="lcd-num" id="c-lcd-col">${esc(vm.run.ratio)}</span><span class="cap" id="c-lcd-col-cap">수집 · ${esc(vm.run.verdict)}</span></div>
          <div class="cell hot"><span class="k"></span><span class="lcd-num">${esc(dl?.dday ?? "—")}</span><span class="cap">${dl ? `${esc(dl.title)} · ${esc(dl.when.replace(/\(.\)/, ""))}` : "마감 없음"}</span></div>
        </div>
      </section>
      <div class="needs-wrap" id="c-needs-wrap" data-lms-region="needs"></div>
      <section class="strip-wrap" id="c-strip-wrap" aria-label="과목별 수집 상태" data-lms-region="strip">
        <div class="strip" id="c-strip" role="group" aria-label="과목별 수집 상태"></div>
        <div class="strip-sum"><span class="v" id="c-sum-v"></span><span class="sum-room">에이전트 룸</span><button class="expand" id="c-expand" type="button" aria-expanded="false">펼치기 <kbd>F</kbd></button></div>
      </section>
      <section class="room" id="c-room" hidden aria-label="에이전트 룸"></section>
      <div class="today-body">
        <section aria-label="새로 온 것" data-lms-region="inbox">
          <div class="inbox-h"><h2 class="t-section">새로 온 것</h2><span class="num" id="c-inbox-n">${vm.inbox.length}</span><span id="c-filter-slot"></span>
            <span class="hint"><kbd>J</kbd><kbd>K</kbd> 이동 <kbd>X</kbd> 선택 <kbd>B</kbd> 보드 <kbd>N</kbd> 노트 <kbd>E</kbd> 원문 <kbd>⌫</kbd> 봤어요</span></div>
          <div class="rows" id="c-rows" role="list"></div>
          <div class="mats" id="c-mats"></div>
        </section>
        <aside class="trail" aria-label="오늘 일정과 마감" id="c-trail"></aside>
      </div>
      <svg class="wires" id="c-wires" aria-hidden="true"></svg>
    </div>`;
    renderNeeds(false); renderStrip(); renderRows(); renderMats(); renderRail();
    must("#c-expand").addEventListener("click", () => toggleRoom());
    paintIdent(vm);
    if (st.room) toggleRoom(true, true);
    st.dirty = false;
  }
  function paintIdent(vm: ViewModel) {
    must("#c-kick-dot").style.background = vm.run.phase === "complete" ? "var(--ok)" : vm.run.phase === "failed" || vm.run.phase === "stopped" ? "var(--need)" : "var(--ok)";
    must("#c-sum-v").textContent = `${vm.run.verdict} · ${vm.run.total}과목 고정`;
  }

  // ---------- needs-you (≤144px; rule + chip only) ----------
  function needBody(n: NeedView, q: number, vm: ViewModel): { body: string; act: string } {
    const verifying = n.key === "login" && vm.run.handoff.phase === "verifying";
    const chipIcon = n.key === "login" ? I.lock : n.key === "draft" ? I.spark : I.wait;
    const trace = n.meta.split(/\s*→\s*/).map(x => `<span>${esc(x)}</span>`).join("<i>→</i>");
    const body = `<div class="n-top"><span class="needs-chip">${chipIcon}${esc(verifying ? "확인 중" : n.chip)}</span><span class="t-label soft">${esc(n.primary)}</span><span class="t-mono">1 / ${q}</span></div>
      <h2>${esc(n.title)}</h2>
      <p class="why">${esc(n.why)}.<span class="long"> ${esc(n.consequence)}.</span></p>
      <div class="trace t-cap">${trace}</div>`;
    const later = '<button class="btn btn-ghost" id="c-n-later" type="button">나중에</button>';
    const act = n.key === "login"
      ? `<div class="wait-lcd" title="${esc(vm.run.handoff.since)}부터 기다리는 중"><span class="lcd-num" id="c-wait-num">${esc(n.wait ?? vm.run.handoff.wait)}</span><span class="cap">대기</span></div>
         <div class="acts">${verifying ? '<button class="btn" type="button" disabled><span class="spin"></span>확인 중…</button>' : `<button class="btn" id="c-n-go" type="button">${esc(n.primary)}</button>${later}`}</div>`
      : `<div class="acts"><button class="btn" id="c-n-go" type="button">${esc(n.key === "draft" ? "열어서 확인" : n.key === "candidate" ? "캘린더에서 고르기" : n.primary)}</button>${later}</div>`;
    return { body, act };
  }
  function goNeed(n: NeedView, from?: HTMLElement) {
    if (n.target.kind === "handoff") app.overlays.takeover.open();
    else if (n.target.kind === "view") ctx.go(n.target.view, n.target.sub ?? null);
    else if (n.target.kind === "connect") ctx.ui.openConnect(from);
    else app.toast(n.target.label);
  }
  function renderNeeds(animateIn: boolean) {
    const wrap = $("#c-needs-wrap"); if (!wrap) return;
    const vm = m(), q = vm.needs, top = q[0];
    wrap.innerHTML = "";
    if (!top) return;
    if (st.collapsed === top.id) { wrap.append(needsPill(top)); return; }
    const { body, act } = needBody(top, q.length, vm);
    const rest = q.length - 1;
    const sec = frag(`<section class="needs${top.key === "login" && vm.run.handoff.phase === "verifying" ? " state-check" : ""}" id="c-needs" aria-label="지금 필요해요" role="region"><div>${body}</div><div class="n-r">${act}${rest ? `<button class="more-q" id="c-more-q" type="button" aria-expanded="false">+<span class="num">${rest}</span> 확인할 것 ${I.down}</button>` : ""}</div></section>`);
    wrap.append(sec);
    $("#c-n-go", sec)?.addEventListener("click", e => goNeed(top, e.currentTarget as HTMLElement));
    $("#c-n-later", sec)?.addEventListener("click", () => collapseNeeds(top));
    const mq = $("#c-more-q", sec);
    if (mq) mq.addEventListener("click", e => { e.stopPropagation(); toggleQ(mq, q.slice(1)); });
    if (animateIn) needsIn(sec, 0);
  }
  function needsIn(sec: HTMLElement, d: number) {
    anim(sec, [{ opacity: 0, transform: "translateY(-10px) scale(.985)" }, { opacity: 1, transform: "none" }], { dur: 350, delay: d, ease: E.sheet, fill: "backwards" });
    const rule = h("span", { class: "needs-rule" }); sec.append(rule); // ::before can't animate via WAAPI
    void done(anim(rule, [{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { dur: 240, delay: d + 200, fill: "backwards" })).then(() => rule.remove());
    const chip = $(".needs-chip", sec);
    anim(chip, [{ transform: "scale(.82)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], { dur: 240, delay: d + 260, ease: "steps(6, end)", fill: "backwards" });
    anim(chip, [{ boxShadow: "0 0 0 0 rgba(255,90,31,.45)" }, { boxShadow: "0 0 0 8px rgba(255,90,31,0)" }], { dur: 900, delay: d + 820 });
  }
  function toggleQ(btn: HTMLElement, items: NeedView[]) {
    const open = $("#c-qlist");
    if (open) { open.remove(); btn.setAttribute("aria-expanded", "false"); return; }
    const l = h("div", { class: "qlist pane", id: "c-qlist", role: "menu" });
    items.forEach(n => {
      const b = h("button", { type: "button", role: "menuitem" }, h("span", { class: "r" }, String(n.rank)), h("span", { class: "tag line" }, n.chip), h("span", { class: "grow-1" }, n.title));
      b.addEventListener("click", () => { l.remove(); goNeed(n); });
      l.append(b);
    });
    $("#c-needs")?.after(l); btn.setAttribute("aria-expanded", "true");
    anim(l, [{ opacity: 0, transform: "translateY(-4px) scale(.98)" }, { opacity: 1, transform: "none" }], { dur: 200, ease: E.sheet });
    const off = (e: PointerEvent) => { if (!l.contains(e.target as Node)) { l.remove(); btn.setAttribute("aria-expanded", "false"); document.removeEventListener("pointerdown", off); } };
    life.timeout(() => document.addEventListener("pointerdown", off), 0);
    life.add(() => document.removeEventListener("pointerdown", off));
  }
  function needsPill(n: NeedView): HTMLElement {
    const pill = h("button", { class: "needs-pill", type: "button", id: "c-needs-pill" },
      h("span", { class: "needs-chip", html: (n.key === "login" ? I.lock : I.spark) + esc(n.chip) }), h("span", {}, n.title.split("—")[0]?.trim() ?? n.title),
      n.key === "login" ? h("span", { class: "num" }, n.wait ?? "") : null, h("span", { class: "kbd" }, "펼치기"));
    pill.addEventListener("click", () => { st.collapsed = null; vt(() => renderNeeds(false)); });
    return pill;
  }
  /** 접기: the band morphs into a pill (view transition 'handoff'). */
  function collapseNeeds(n: NeedView) { st.collapsed = n.id; vt(() => renderNeeds(false)); }
  function vt(fn: () => void) {
    viewTransition(fn);
  }

  // ---------- strip ----------
  function renderStrip() {
    const s = $("#c-strip"); if (!s) return;
    const list = [...m().courses].sort((a, b) => ORDER[cState(a)] - ORDER[cState(b)]);
    s.innerHTML = list.map(c => {
      const state = cState(c);
      const tag = state === "run" ? `<span class="tag run"><span class="busy"></span>${esc(c.statusWord)}</span>` : statusTag(state, c.statusWord);
      const n = c.newCount == null ? "모름" : c.newCount ? "+" + c.newCount : "0건";
      return `<button class="cchip c-${c.swatch} ${state === "need" ? "need" : ""}" type="button" data-course="${c.id}" data-lms-item aria-pressed="${st.filter === c.id}">
        <span class="cc-top"><span class="sw"></span><b>${esc(c.name)}</b></span>
        <span class="cc-bot">${tag}<span class="cc-n ${c.newCount ? "has" : ""}">${n}</span></span><span class="pipe" aria-hidden="true" title="로그인 · 목록 · 본문 · 요약">${c.stages.map(p => `<i class="${PIPE[p]}"></i>`).join("")}</span></button>`;
    }).join("");
    $$(".cchip", s).forEach(b => {
      b.addEventListener("pointerenter", () => wireTo(b)); b.addEventListener("focus", () => wireTo(b));
      b.addEventListener("pointerleave", clearWires); b.addEventListener("blur", clearWires);
      b.addEventListener("click", () => setFilter(st.filter === b.dataset.course ? null : b.dataset.course ?? null));
    });
  }
  /** Hover a course chip → SVG connectors to that course's rows; the others dim. */
  function wireTo(chip: HTMLElement) {
    const svg = $("#c-wires"), rootEl = $("#c-today"), view = $("#v-today"); if (!svg || !rootEl || !view) return;
    clearWires();
    const id = chip.dataset.course ?? "", rb = rootEl.getBoundingClientRect(), cb = chip.getBoundingClientRect();
    const rows = $$(`#c-rows .row[data-course="${id}"]`);
    $("#c-strip")?.classList.add("dim"); chip.classList.add("hot");
    $("#c-rows")?.classList.add("dim"); rows.forEach(r => r.classList.add("hot"));
    const x0 = cb.left + cb.width / 2 - rb.left, y0 = cb.bottom - rb.top, vb = view.getBoundingClientRect();
    let paths = "";
    const visible = rows.filter(r => r.getBoundingClientRect().top < vb.bottom - 40);
    visible.forEach(r => {
      const b = r.getBoundingClientRect(), x1 = clamp(cb.left + cb.width / 2, b.left + 60, b.right - 60) - rb.left, y1 = b.top - rb.top;
      const k = Math.max(40, (y1 - y0) * 0.45);
      paths += `<path d="M${x0} ${y0} C ${x0} ${y0 + k}, ${x1} ${y1 - k}, ${x1} ${y1}"/><circle cx="${x1}" cy="${y1}" r="3.5"/>`;
    });
    const hidden = rows.length - visible.length;
    if (hidden > 0 || !rows.length) {
      const yEnd = Math.min(vb.bottom - rb.top - 56, y0 + 260);
      paths += `<path d="M${x0} ${y0} L ${x0} ${yEnd}"/>`;
      const c = courseOf(id);
      const label = rows.length ? `↓ ${hidden}건` : c?.status === "awaiting-auth" ? "로그인 후 확인" : c?.newCount === 0 ? "새 항목 0" : "새 항목 모름";
      const pill = h("button", { class: "wire-pill", type: "button", style: `left:${x0}px;top:${yEnd}px` }, label);
      pill.addEventListener("click", () => rows[visible.length]?.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" }));
      rootEl.append(pill);
    }
    svg.innerHTML = paths;
    $$<SVGPathElement>("path", svg).forEach(p => { const L = p.getTotalLength(); p.style.strokeDasharray = String(L); anim(p, [{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { dur: 320, fill: "both" }); });
    $$<SVGCircleElement>("circle", svg).forEach(c => anim(c, [{ opacity: 0 }, { opacity: 1 }], { dur: 120, delay: 260, fill: "both" }));
  }
  function clearWires() {
    const svg = $("#c-wires"); if (svg) svg.innerHTML = "";
    $$(".wire-pill").forEach(p => p.remove());
    $("#c-strip")?.classList.remove("dim"); $$(".cchip.hot").forEach(c => c.classList.remove("hot"));
    $("#c-rows")?.classList.remove("dim"); $$("#c-rows .row.hot").forEach(r => r.classList.remove("hot"));
  }
  function setFilter(id: string | null) {
    st.filter = id; renderStrip();
    const slot = $("#c-filter-slot"); if (!slot) return;
    slot.innerHTML = "";
    if (id) { const b = h("button", { class: "filter-chip", type: "button" }, `${courseOf(id)?.name ?? ""} ×`); b.addEventListener("click", () => setFilter(null)); slot.append(b); }
    const rows = $$("#c-rows .row");
    void flip(rows, () => rows.forEach(r => { r.hidden = !!id && r.dataset.course !== id && !r.classList.contains("unknown"); }));
  }

  // ---------- inbox ----------
  function kindTag(x: InboxItemView): string {
    if (x.kind === "휴강") return `<span class="tag ink">${I.hatch}휴강</span>`;
    if (x.kind === "영상에서만") return `<span class="tag dashed">${I.play}영상에서만</span>`;
    if (x.kind === "복습") return `<span class="tag line">${I.spark}복습 · 초안</span>`;
    return `<span class="tag line">${esc(x.kind)}</span>`;
  }
  function rowHTML(x: InboxItemView, vm: ViewModel): string {
    const c = vm.courses.find(cc => cc.id === x.courseId);
    const verbs: [Verb, string, string][] = [["B", "보드에", "B"], ["N", "노트에", "N"]];
    if (x.action) verbs.push(["A", x.action.label, x.action.target.kind === "view" && x.action.target.view === "calendar" ? "C" : "↵"]);
    verbs.push(["E", "원문", "E"]);
    const at = x.fresh ? vm.clock.time : x.stale ? vm.run.staleAt ?? "" : (c?.collectedAt ?? "").slice(0, 5);
    return `<article class="row c-${c?.swatch ?? "mint"}" role="listitem" tabindex="-1" data-id="${esc(x.id)}" data-course="${esc(x.courseId)}">
      <div class="row-main">
        <div class="row-meta"><span class="t-label">${esc(c?.name ?? "")}</span>${kindTag(x)}${x.dday ? `<span class="due ${x.dday === "D-1" ? "hot" : ""}">${esc(x.dday)}</span>` : ""}${x.source.timecode ? `<span class="due">▶ ${esc(x.source.timecode)}</span>` : ""}<span class="at"><span class="num">${esc(at)}</span> ${x.fresh ? "재개 후 수집" : "수집"}</span>${x.stale ? '<span class="tag line">오늘 갱신 전</span>' : ""}</div>
        <h3 class="t-title">${esc(x.title)}</h3>
        <p class="row-sum"><span class="derived"><span class="orb orb-mini"></span>파생 · 근거 1</span>${esc(x.summary)}</p>
        ${x.why ? `<p class="row-why">${I.spark}<span>${esc(x.why)}</span></p>` : ""}
        <div class="evidence" hidden>${quoteHTML(x.source)}</div>
        <div class="row-foot">${srcLine(x.source)}
        <div class="row-acts">${verbs.map(([v, l, k], i) => `<button class="verb ${i === 0 ? "primary" : ""}" type="button" data-act="${v}">${esc(l)}<kbd>${k}</kbd></button>`).join("")}<button class="verb" type="button" data-act="X">봤어요<kbd>⌫</kbd></button></div></div>
      </div>
    </article>`;
  }
  /** Courses this run could not read: one dashed row per status, never counted as 0. */
  function unknownHTML(vm: ViewModel): string {
    const groups = new Map<string, CourseView[]>();
    for (const c of vm.courses) if (c.status !== "collected") groups.set(c.status, [...(groups.get(c.status) ?? []), c]);
    return [...groups.entries()].map(([status, cs]) => {
      const first = cs[0]!, names = cs.length > 2 ? `${cs.length}과목` : cs.map(c => esc(c.name)).join("·");
      const tag = statusTag(cState(first), first.statusWord);
      let text = "", act = "";
      if (status === "failed") { text = `${vm.review === "error" ? "학교 서버가 응답하지 않았어요" : "공지 본문을 가져오지 못했어요"} — 새 항목은 0이 아니라 <u>모름</u>이에요`; act = cs.length === 1 ? `<button class="btn btn-ghost btn-sm" type="button" data-retry="${first.id}">이 과목만 다시</button>` : ""; }
      else if (status === "awaiting-auth") { text = "로그인 전이라 오늘 소식은 모름이에요"; act = '<button class="btn btn-ghost btn-sm" type="button" data-open-takeover>이어받기</button>'; }
      else if (status === "verifying") text = "서버가 로그인 세션을 따로 확인하고 있어요 — 아직 모름";
      else if (status === "collecting") text = "본문을 읽는 중이에요 — 끝나면 여기로 올라와요";
      else if (status === "queued") text = "차례를 기다리는 중이에요 — 아직 모름";
      else text = `${esc(first.caption)} — 아직 모름`;
      const busy = status === "verifying" || status === "collecting" ? '<span class="spin"></span>' : "";
      return `<div class="row unknown c-${first.swatch}" data-course="${cs.length === 1 ? first.id : ""}" data-status="${status}"><div><div class="row-meta"><span class="t-label">${names}</span>${tag}</div><h3>${busy}${text}</h3></div>${act}</div>`;
    }).join("");
  }
  function renderRows(o: { from?: Map<string, DOMRect>; fresh?: string[] } = {}) {
    const rows = $("#c-rows"); if (!rows) return;
    const vm = m();
    must("#c-inbox-n").textContent = String(vm.inbox.length);
    if (vm.loading) rows.innerHTML = `<div class="done-state"><p><span class="spin"></span> ${esc(vm.run.summary)}</p></div>` + unknownHTML(vm);
    else if (!vm.inbox.length) {
      rows.innerHTML = `<div class="done-state"><div class="t-hero" id="c-done-hero">오늘 끝</div><p>${vm.inboxTotal ? "새로 온 것을 모두 정리했어요." : "새로 온 것이 없어요."} 다음 수집은 내일 07:30이에요.</p></div>` + unknownHTML(vm);
      receive($("#c-done-hero"));
    } else rows.innerHTML = vm.inbox.map(x => rowHTML(x, vm)).join("") + unknownHTML(vm);
    if (st.filter) $$("#c-rows .row").forEach(r => { r.hidden = r.dataset.course !== st.filter && !r.classList.contains("unknown"); });
    setCur(Math.min(st.cur, Math.max(0, vm.inbox.length - 1)), true);
    // replay: survivors FLIP from where they were; rows new since the last model fly in from their course chip
    if (o.from && !reduced()) {
      $$("#c-rows > *").forEach((r, i) => {
        const id = r.dataset.id ?? "u:" + (r.dataset.status ?? i), a = o.from?.get(id), b = r.getBoundingClientRect();
        if (a) { const dy = a.top - b.top; if (Math.abs(dy) > 1) anim(r, [{ transform: `translateY(${dy}px)` }, { transform: "none" }], { dur: 350, ease: E.sheet }); return; }
        const chip = $(`#c-strip .cchip[data-course="${r.dataset.course}"]`);
        if (r.dataset.id && o.fresh?.includes(r.dataset.id) && chip) {
          const cb = chip.getBoundingClientRect();
          anim(r, [{ transform: `translate(${cb.left - b.left}px, ${cb.top - b.top}px) scale(.4)`, opacity: 0, transformOrigin: "0 0" }, { transform: "none", opacity: 1, transformOrigin: "0 0" }], { dur: 560, ease: E.settle, fill: "backwards" });
        } else anim(r, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { dur: 280, fill: "backwards" });
      });
    }
  }
  function rowRects(): Map<string, DOMRect> {
    return new Map($$("#c-rows > *").map((r, i) => [r.dataset.id ?? "u:" + (r.dataset.status ?? i), r.getBoundingClientRect()]));
  }
  function setCur(i: number, silent = false) {
    st.cur = Math.max(0, i);
    $$("#c-rows .row[data-id]").forEach((r, k) => r.classList.toggle("cur", k === st.cur && !silent));
  }

  /** One verb per item; processed rows fly to the sidebar destination, then core records the decision. */
  async function act(v: Verb | "C", row: HTMLElement) {
    const id = row.dataset.id ?? "", item = m().inbox.find(x => x.id === id); if (!item) return;
    if (v === "E") {
      const ev = $(".evidence", row); if (!ev) return;
      ev.hidden = !ev.hidden;
      if (!ev.hidden) anim(ev, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { dur: 180 });
      return;
    }
    if (v === "A" || v === "C") {
      const t = item.action?.target;
      if (v === "C" && !(t?.kind === "view" && t.view === "calendar")) { ctx.go("calendar"); return; }
      if (!t) return;
      if (t.kind === "view") ctx.go(t.view, t.sub ?? null); else if (t.kind === "handoff") app.overlays.takeover.open();
      else if (t.kind === "connect") ctx.ui.openConnect(row); else app.toast(t.label, { mono: "제출은 학생이" });
      return;
    }
    const dest = v === "B" ? "board" : v === "N" ? "notes" : null;
    await removeRow(row, dest);
    if (v === "B") {
      const cardId = ctx.actions.inbox.sendToBoard(id);
      app.toast(`보드 ‘${m().board.title}’에 올렸어요`, { mono: "원문 줄 유지", undo: () => { if (cardId) ctx.actions.board.apply({ op: "remove", ids: [cardId] }); ctx.actions.inbox.restore(id); } });
    } else if (v === "N") {
      const noteId = ctx.actions.inbox.sendToNote(id), note = noteId ? m().notes.pages[noteId] : null;
      app.toast(`노트 ‘${note?.title ?? "강의 노트"}’에 붙였어요`, { mono: "원문 줄 유지", undo: () => { if (noteId) ctx.actions.notes.apply({ op: "remove", noteId, blockId: "clip-" + id }); ctx.actions.inbox.restore(id); } });
    } else {
      ctx.actions.inbox.markSeen(id);
      app.toast("봤어요로 넘겼어요", { undo: () => ctx.actions.inbox.restore(id) });
    }
  }
  async function removeRow(row: HTMLElement, dest: string | null) {
    const target = dest && (innerWidth > 760 ? $(`.nav a[data-view="${dest}"]`) : $(`.tabbar a[data-view="${dest}"]`));
    const rb = row.getBoundingClientRect();
    if (target && !reduced()) {
      const tb = target.getBoundingClientRect(), ghost = row.cloneNode(true) as HTMLElement;
      ghost.classList.add("flying"); ghost.classList.remove("cur");
      Object.assign(ghost.style, { left: rb.left + "px", top: rb.top + "px", width: rb.width + "px", height: rb.height + "px" });
      root().append(ghost);
      const dx = tb.left + tb.width / 2 - (rb.left + rb.width / 2), dy = tb.top + tb.height / 2 - (rb.top + rb.height / 2);
      void done(ghost.animate([
        { transform: "translate(0,0) scale(1) rotate(0)", opacity: 1 },
        { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - 40}px) scale(.55) rotate(-3deg)`, opacity: 0.9, offset: 0.45 },
        { transform: `translate(${dx}px, ${dy}px) scale(.08) rotate(-6deg)`, opacity: 0 }],
      { duration: 520, easing: E.io, fill: "forwards" })).then(() => { ghost.remove(); target.classList.remove("landed"); void target.offsetWidth; target.classList.add("landed"); });
    }
    row.style.overflow = "hidden";
    await done(exitAnim(row, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: dest ? "scale(.98)" : "translateX(-24px)" }], 280));
  }
  /** Delegated once on the persistent section, so re-renders keep working. */
  function bindRows() {
    const rows = must("#v-today");
    rows.addEventListener("click", e => {
      if (!closest(e, "#c-rows")) return;
      const retry = closest(e, "[data-retry]"); if (retry) { ctx.actions.run.retry(retry.dataset.retry ?? ""); return; }
      if (closest(e, "[data-open-takeover]")) { app.overlays.takeover.open(); return; }
      const r = closest(e, ".row[data-id]"); if (!r) return;
      const all = $$("#c-rows .row[data-id]"); setCur(all.indexOf(r));
      const b = closest(e, "[data-act]"); if (b) void act((b.dataset.act ?? "E") as Verb, r);
    });
    // phone: swipe right to save to the board, left for 봤어요
    let x0: number | null = null, dx = 0, sw: HTMLElement | null = null;
    rows.addEventListener("pointerdown", e => { if (innerWidth > 760 || closest(e, "button, a")) return; sw = closest(e, "#c-rows .row[data-id]"); if (sw) { x0 = e.clientX; dx = 0; } });
    rows.addEventListener("pointermove", e => {
      if (x0 == null || !sw) return; dx = e.clientX - x0;
      if (Math.abs(dx) > 8) sw.style.transform = `translateX(${dx}px) rotate(${dx * 0.02}deg)`;
      sw.style.background = dx > 60 ? "color-mix(in srgb, var(--acc) 30%, var(--pane))" : dx < -60 ? "var(--field-2)" : "";
    });
    const end = () => {
      if (x0 == null || !sw) return; const d = dx, r = sw; x0 = null; sw = null;
      r.style.background = "";
      if (d > 90) { r.style.transform = ""; void act("B", r); }
      else if (d < -90) { r.style.transform = ""; void act("X", r); }
      else { const from = r.style.transform || "none"; r.style.transform = ""; anim(r, [{ transform: from }, { transform: "none" }], { dur: 300, ease: E.settle }); }
    };
    rows.addEventListener("pointerup", end); rows.addEventListener("pointercancel", end);
  }

  function renderMats() {
    const box = $("#c-mats"); if (!box) return;
    box.innerHTML = matsHTML(m().materials);
  }

  // ---------- rail ----------
  function railHTML(vm: ViewModel): string {
    const hours = [9, 10, 11, 12, 13, 14, 15, 16, 17], Y = (x: number) => (x - 9) * 31.5;
    const now = toMin(vm.clock.time) / 60;
    const cls = vm.classes.map(c => {
      const co = vm.courses.find(x => x.id === c.courseId), cl = c.state === "cancelled" ? "cancel" : c.state === "unknown" ? "need" : "ok";
      const tag = c.state === "cancelled" ? `<span class="tag ink">${I.hatch}휴강</span>` : c.state === "unknown" ? `<span class="tag line">${I.lock}확인 못 함</span>` : `<span class="tag line">${esc(c.note.split(" · ")[1] ?? "")}</span>`;
      return `<a href="#calendar" class="cls c-${co?.swatch ?? "mint"} ${cl}" style="top:${Y(c.start)}px;height:${Y(c.end) - Y(c.start)}px" title="${esc(c.note)}"><b>${esc(c.title)}</b><span class="t-mono">${esc(c.note.split(" · ")[0] ?? "")}</span>${tag}</a>`;
    }).join("");
    const study = vm.study;
    // V-13: no draft this run (state 'none') → an honest empty row, never a draft with reading progress to confirm
    const cont = study.state === "none"
      ? `<a class="cont c-mint" href="#notes/study"><span class="ic">${esc(vm.notes.pages[study.noteId]?.icon ?? "복")}</span><span class="grow-1"><b>${esc(vm.notes.pages[study.noteId]?.title ?? "복습 노트")}</b><span class="t-cap muted">복습 노트 · 초안 아직 없음 · 이 과목 수집이 끝나면 만들어요</span></span></a>`
      : `<a class="cont c-mint" href="#notes/study"><span class="ic">${esc(vm.notes.pages[study.noteId]?.icon ?? "복")}</span><span class="grow-1"><b>${esc(vm.notes.pages[study.noteId]?.title ?? "복습 노트")}</b><span class="t-cap muted">복습 노트 · ${study.confirmed ? "확정" : "초안"} · 읽음 확인 ${esc(study.label)}</span><span class="progress"><span style="width:${study.percent}%"></span></span></span></a>`;
    return `
      <div class="pane" data-lms-region="classes"><h3 class="t-ui">오늘 수업 <span class="t-mono">${esc(/\d+\/\d+\(.\)/.exec(vm.clock.stamp)?.[0] ?? vm.clock.dateLabel)}</span></h3>
        <div class="tl">${hours.map(hh => `<span class="hr ${Math.abs(now - hh) < 0.4 ? "hide" : ""}" style="top:${Y(hh)}px">${String(hh).padStart(2, "0")}</span><span class="hl" style="top:${Y(hh)}px"></span>`).join("")}
          ${cls}<div class="now" style="top:${Y(now)}px"><b>${esc(vm.clock.time)}</b></div></div></div>
      <div class="pane" data-lms-region="deadlines"><h3 class="t-ui">마감 <span class="t-mono">${esc(vm.clock.time)} 기준</span></h3>
        <div class="dl">${vm.deadlines.map((d, i) => `<a href="#calendar"><span class="dd ${i === 0 ? "hot" : ""}">${esc(d.dday)}</span><span><b>${esc(d.title)} <span class="t-cap muted dl-c">· ${esc(vm.courses.find(c => c.id === d.courseId)?.name ?? "")}</span></b><span><span class="t-mono">${esc(d.when)}</span> · ${esc(d.note)}</span></span></a>`).join("")}</div></div>
      <div class="pane"><h3 class="t-ui">내 할 일 <span class="t-mono" id="c-todo-n">${vm.todos.filter(t => t.done).length}/${vm.todos.length}</span></h3>
        <div class="todos" id="c-todos">${vm.todos.filter(t => !t.done).map(t => `<div class="todo-row" role="checkbox" aria-checked="false" tabindex="0" data-id="${esc(t.id)}"><span class="cbox"><svg viewBox="0 0 12 12"><path d="M2.5 6.2 5 8.5 9.5 3.5"/></svg></span><span class="txt">${esc(t.text)}</span></div>`).join("") || '<p class="t-cap muted todo-empty">오늘 할 일을 모두 끝냈어요.</p>'}</div>
        <div class="donelist">끝낸 것 <span class="num" id="c-done-n">${vm.todos.filter(t => t.done).length}</span>${vm.todos.some(t => t.done) ? '<button class="btn-link" type="button" data-todo-reset>다시 펼치기</button>' : ""}</div></div>
      <div class="pane"><h3 class="t-ui">이어서</h3>
        ${cont}</div>`;
  }
  function renderRail() {
    const t = $("#c-trail"); if (!t) return;
    t.innerHTML = railHTML(m());
    $$(".todo-row", t).forEach(r => {
      r.addEventListener("click", () => checkOff(r));
      r.addEventListener("keydown", e => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); checkOff(r); } });
    });
    $("[data-todo-reset]", t)?.addEventListener("click", () => ctx.actions.todos.reset());
  }
  /** M8: box pops, the check draws, the row strikes through, particles, then core records it. */
  function checkOff(r: HTMLElement) {
    if (r.classList.contains("done")) return;
    const id = r.dataset.id ?? "";
    r.classList.add("done"); r.setAttribute("aria-checked", "true");
    const box = $(".cbox", r), path = $("path", r);
    anim(box, [{ transform: "scale(.82)" }, { transform: "scale(1)" }], { dur: 510, ease: E.success });
    anim(path, [{ strokeDashoffset: 16 }, { strokeDashoffset: 0 }], { dur: 180, delay: 40, fill: "backwards" });
    const now = performance.now(); checks = checks.filter(t => now - t < 10000); checks.push(now);
    if (checks.length < 3 && !reduced() && box) burst(box);
    life.timeout(() => {
      const sibs = $$("#c-todos .todo-row").filter(x => x !== r);
      void done(exitAnim(r, [{ opacity: 1 }, { opacity: 0, transform: "translateX(8px)" }])).then(() => {
        void flip(sibs, () => { r.remove(); }, { stagger: 20 });
        st.skipRail = true;
        ctx.actions.todos.setDone(id, true);
        const vm = m(), n = vm.todos.filter(t => t.done).length;
        reel($("#c-done-n"), String(n)); reel($("#c-todo-n"), `${n}/${vm.todos.length}`);
        app.toast("할 일 하나 끝냈어요", { undo: () => ctx.actions.todos.setDone(id, false) });
      });
    }, reduced() ? 0 : 560);
  }
  function burst(at: HTMLElement) {
    const cols = ["#d4ff3f", "#0a0c12", "#cfe6ff", "#e0dcff", "#d2f4e4"];
    const host = at.closest<HTMLElement>(".pane"); if (!host) return;
    const hb = host.getBoundingClientRect(), b = at.getBoundingClientRect();
    host.style.position = "relative";
    for (let i = 0; i < 8; i++) {
      const p = h("span", { class: "particle", style: `left:${b.left - hb.left + 6}px;top:${b.top - hb.top + 6}px;background:${cols[i % cols.length]}` });
      host.append(p);
      const a = (i / 8) * Math.PI * 2 + Math.random() * 0.4, d = 32 + Math.random() * 22;
      void done(p.animate([{ transform: "translate(0,0) rotate(0) scale(1)", opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) rotate(${180 + Math.random() * 180}deg) scale(.6)`, opacity: 0 }], { duration: 520, easing: E.out, fill: "forwards" })).then(() => p.remove());
    }
  }

  // ---------- agents room: the strip FLIPs into the fleet ----------
  const RUN0 = 12; // the run started 07:30:12
  const secs = (t: string) => { const [hh, mm, ss] = t.split(":").map(Number); return ((hh ?? 7) - 7) * 3600 + ((mm ?? 30) - 30) * 60 + (ss ?? 0); };
  /** Stage segments per course from its stages and stop time (the run is a record: scrub only). */
  function lanes(vm: ViewModel) {
    const names = ["로그인", "목록", "본문", "요약"];
    return [...vm.courses].sort((a, b) => ORDER[cState(a)] - ORDER[cState(b)]).map(c => {
      const end = Math.max(RUN0 + 8, Math.min(118, secs(c.collectedAt.length > 5 ? c.collectedAt : "07:31:48")));
      const cuts = [RUN0, RUN0 + 2, RUN0 + 2 + (end - RUN0 - 2) * 0.2, RUN0 + 2 + (end - RUN0 - 2) * 0.65, end];
      const segs: { label: string; a: number | "now"; b: number | "now"; cls: string }[] = [];
      c.stages.forEach((s, i) => {
        if (s === "none") return;
        const cls = s === "fail" ? "fail" : s === "wait" ? "need" : s === "run" ? "run" : "";
        segs.push({ label: s === "wait" ? "인증 대기" : names[i] ?? "", a: cuts[i] ?? end, b: s === "wait" || s === "run" ? "now" : cuts[i + 1] ?? end, cls });
      });
      return { c, segs };
    });
  }
  const X = (t: number | "now") => t === "now" ? 96 : t / 120 * 58; // seconds → % (axis break at 58–64%)
  function roomHTML(vm: ViewModel): string {
    const cs = [...vm.courses].sort((a, b) => ORDER[cState(a)] - ORDER[cState(b)]);
    const pill = (c: CourseView) => { const s = cState(c); return s === "ok" ? `<span class="status done">${I.ok}완료</span>` : s === "need" ? `<span class="status wait">${I.lock}필요해요</span>` : s === "fail" ? `<span class="status fail">${I.x}실패</span>` : `<span class="status">${I.run}${esc(c.statusWord)}</span>`; };
    const subs = (c: CourseView) => {
      const ws = vm.fleet.subWorkers.filter(w => w.parent === c.id);
      const rows = ws.map(w => `<div class="sub ${w.status === "wait" ? "need" : ""}"><b>${esc(w.name)}</b><span>${esc(w.detail)}</span><span class="t-mono">${esc(w.time)}</span>${w.action && c.status === "awaiting-auth" ? '<button class="btn btn-acc btn-xs" type="button" data-open-takeover>이어받기</button>' : `<span class="status ${w.status === "done" ? "done" : w.status === "wait" ? "wait" : ""}">${esc(w.word)}</span>`}</div>`).join("");
      const retry = c.status === "failed" ? `<button class="btn btn-ghost btn-xs" type="button" data-retry="${c.id}">이 과목만 다시</button>` : "";
      return rows || retry ? `<div class="sub-col">${rows}${retry}</div>` : "";
    };
    return `
      <div class="room-h"><h2 class="t-section">에이전트 룸</h2><span class="t-mono">run ${esc(vm.run.id)} · ${esc(vm.run.window)} · 오늘 ${esc(vm.usage.spent)}</span>
        <div class="r"><button class="btn btn-ghost btn-sm" type="button" id="c-collapse">접기 <kbd>F</kbd></button></div></div>
      <div class="ftree" id="c-ftree"><svg class="links" id="c-flinks" aria-hidden="true"></svg>
        <div class="agent-card parent" id="c-fparent"><h4>${esc(vm.run.label)} <span class="status ${vm.run.phase === "complete" ? "done" : ""}">${vm.run.phase === "complete" ? I.ok + "완료" : I.run + esc(vm.run.verdict)}</span></h4><p class="model">run ${esc(vm.run.id)} · 과목 ${vm.run.total} · 병렬</p><p class="task">${esc(vm.run.task)}</p>
          <div class="foot"><span>수집 <b class="num">${esc(vm.run.ratio)}</b></span><span class="grow"></span><span>${esc(vm.run.cost)}</span><span>${esc(vm.run.duration)}</span></div></div>
        ${cs.map((c, i) => `<div class="agent-card worker" data-course="${c.id}" style="grid-column:2;grid-row:${i + 1}"><h4><span class="sw c-${c.swatch}"></span>${esc(c.name)}${pill(c)}</h4><p class="task">${esc(c.caption)}</p><div class="foot"><span>${esc(c.collectedAt)}</span><span class="grow"></span><span>${esc(c.cost)}</span></div></div><div class="sub-slot" style="grid-column:3;grid-row:${i + 1}" data-subfor="${c.id}">${subs(c)}</div>`).join("")}
      </div>
      <div class="rgantt"><div class="gh"><b>수집 기록</b><span class="t-mono">로그인 → 목록 → 본문 → 요약 · 막대는 기록이라 못 옮겨요, 시점만 되감기</span></div>
        <div class="rg" id="c-rg"><div class="lanes">${lanes(vm).map(r => `<div><span class="sw c-${r.c.swatch}"></span>${esc(r.c.name)}</div>`).join("")}</div>
        <div class="chart" id="c-rg-chart">${lanes(vm).map((r, i) => r.segs.map((s, k) => { const a = X(s.a), b = X(s.b); return `<span class="seg ${s.cls}" data-lane="${i}" data-k="${k}" style="left:${a}%;width:${Math.max(b - a, 1.2)}%;top:${i * 28 + 5}px" title="${esc(s.label)}">${esc(s.label)}</span>`; }).join("")).join("")}
          <span class="rg-break"></span>
          <div class="scrub" id="c-scrub" style="left:96%" role="slider" tabindex="0" aria-label="수집 시점 되감기" aria-valuetext="${esc(vm.clock.time)}"><b id="c-scrub-t">${esc(vm.clock.time)}</b></div></div></div>
        <div class="rg-scale t-mono"><span>07:30:00</span><span>07:30:30</span><span>07:31:00</span><span>07:31:30</span><span>07:32</span><span>⋯</span><span>09:30</span><span>${esc(vm.clock.time)} 지금</span></div></div>`;
  }
  function layoutRoom() {
    const tree = $("#c-ftree"), par = $("#c-fparent"); if (!tree || !par) return;
    par.style.gridRow = `1 / span ${m().courses.length}`;
    drawLinks();
  }
  function drawLinks() {
    const tree = $("#c-ftree"), svg = $("#c-flinks"), par = $("#c-fparent"); if (!tree || !svg || !par || innerWidth <= 760) return;
    const tb = tree.getBoundingClientRect(), pb = par.getBoundingClientRect();
    const x0 = pb.right - tb.left, y0 = pb.top + pb.height / 2 - tb.top;
    let d = "";
    $$(".agent-card.worker", tree).forEach(w => {
      const b = w.getBoundingClientRect(), x1 = b.left - tb.left, y1 = b.top + b.height / 2 - tb.top, mx = (x0 + x1) / 2;
      const c = courseOf(w.dataset.course ?? "");
      d += `<path class="${c && cState(c) === "need" ? "need" : ""}" d="M${x0} ${y0} C ${mx} ${y0}, ${mx} ${y1}, ${x1} ${y1}"/>`;
      const sub = $(`[data-subfor="${w.dataset.course}"] .sub, [data-subfor="${w.dataset.course}"] .btn`, tree);
      if (sub) { const sb = sub.getBoundingClientRect(); d += `<path class="${c && (c.status === "collecting" || c.status === "verifying") ? "live" : ""}" d="M${b.right - tb.left} ${y1} L ${sb.left - tb.left} ${sb.top + sb.height / 2 - tb.top}"/>`; }
    });
    svg.innerHTML = d;
  }
  function bindRoom() {
    $("#c-collapse")?.addEventListener("click", () => toggleRoom(false));
    const rg = $("#c-rg"), chart = $("#c-rg-chart"), sc = $("#c-scrub"); if (!rg || !chart || !sc) return;
    $$(".seg", chart).forEach(s => {
      s.addEventListener("pointerenter", () => {
        rg.classList.add("hovering");
        const lane = s.dataset.lane, k = Number(s.dataset.k);
        $$(`.seg[data-lane="${lane}"]`, chart).forEach(o => { const kk = Number(o.dataset.k); o.classList.toggle("hl", Math.abs(kk - k) === 1); o.classList.toggle("hl-main", kk === k); });
      });
      s.addEventListener("pointerleave", () => { rg.classList.remove("hovering"); $$(".seg", chart).forEach(o => o.classList.remove("hl", "hl-main")); });
    });
    const vm = m(), L = lanes(vm);
    const orig = new Map($$(".agent-card.worker", must("#c-room")).map(w => [w.dataset.course ?? "", $(".status", w)?.innerHTML ?? ""]));
    const toTime = (p: number) => {
      if (p <= 58) { const s = p / 58 * 120; return `07:${String(30 + Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`; }
      if (p < 64) return "⋯";
      const mm = 30 + (p - 64) / 32 * 11; return `09:${String(Math.floor(mm)).padStart(2, "0")}`;
    };
    const setP = (p: number) => {
      p = clamp(p, 0, 96); sc.style.left = p + "%";
      const t = p >= 95.5 ? vm.clock.time : toTime(p);
      must("#c-scrub-t").textContent = t; sc.setAttribute("aria-valuetext", t);
      L.forEach(r => {
        const w = $(`.agent-card.worker[data-course="${r.c.id}"] .status`); if (!w) return;
        if (p >= 95.5) { w.innerHTML = orig.get(r.c.id) ?? w.innerHTML; return; }
        const seg = r.segs.find(s => X(s.a) <= p && p <= X(s.b)), first = r.segs[0];
        const label = seg ? seg.label : first && p < X(first.a) ? "시작 전" : "끝남";
        w.innerHTML = (seg?.cls === "need" ? I.lock : seg?.cls === "fail" ? I.x : I.run) + esc(label);
      });
    };
    sc.addEventListener("pointerdown", e => {
      sc.setPointerCapture(e.pointerId); const cb = chart.getBoundingClientRect();
      const mv = (ev: PointerEvent) => setP((ev.clientX - cb.left) / cb.width * 100);
      sc.addEventListener("pointermove", mv);
      sc.addEventListener("pointerup", () => sc.removeEventListener("pointermove", mv), { once: true });
    });
    sc.addEventListener("keydown", e => { const p = parseFloat(sc.style.left); if (e.key === "ArrowLeft") setP(p - 2); if (e.key === "ArrowRight") setP(p + 2); });
    $$("[data-retry]", must("#c-room")).forEach(b => b.addEventListener("click", () => ctx.actions.run.retry(b.dataset.retry ?? "")));
    $$("[data-open-takeover]", must("#c-room")).forEach(b => b.addEventListener("click", () => app.overlays.takeover.open()));
  }
  function toggleRoom(force?: boolean, instant = false) {
    const room = $("#c-room"), strip = $("#c-strip-wrap"), ex = $("#c-expand"); if (!room || !strip || !ex) return;
    const open = force ?? Boolean(room.hidden);
    st.room = open;
    if (open) {
      const chips = new Map($$("#c-strip .cchip").map(c => [c.dataset.course ?? "", c.getBoundingClientRect()]));
      room.innerHTML = roomHTML(m()); room.hidden = false; strip.hidden = true; layoutRoom(); bindRoom();
      ex.setAttribute("aria-expanded", "true");
      if (instant) return;
      anim(room, [{ opacity: 0 }, { opacity: 1 }], { dur: 200 });
      $$(".agent-card.worker", room).forEach((w, i) => {
        const a = chips.get(w.dataset.course ?? ""), b = w.getBoundingClientRect(); if (!a) return;
        anim(w, [{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})`, transformOrigin: "0 0", opacity: 0.6 }, { transform: "none", transformOrigin: "0 0", opacity: 1 }], { dur: 480, delay: i * 30, ease: E.io, fill: "backwards" });
      });
      $$<SVGPathElement>("#c-flinks path").forEach((p, i) => { if (p.classList.contains("live")) return; const L = p.getTotalLength(); p.style.strokeDasharray = String(L); anim(p, [{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { dur: 420, delay: 300 + i * 30, fill: "both" }); });
      anim($("#c-fparent"), [{ opacity: 0, transform: "translateX(-12px)" }, { opacity: 1, transform: "none" }], { dur: 350, delay: 120, ease: E.sheet, fill: "backwards" });
    } else {
      const cards = new Map($$("#c-room .agent-card.worker").map(c => [c.dataset.course ?? "", c.getBoundingClientRect()]));
      room.hidden = true; strip.hidden = false; ex.setAttribute("aria-expanded", "false");
      $$("#c-strip .cchip").forEach((c, i) => { const a = cards.get(c.dataset.course ?? ""), b = c.getBoundingClientRect(); if (!a) return; anim(c, [{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)`, opacity: 0.5 }, { transform: "none", opacity: 1 }], { dur: 336, delay: i * 20, ease: E.io }); });
    }
  }

  // ---------- M1 · morning drop ----------
  function drop() {
    const v = $("#v-today"), rootEl = $("#c-today"), views = $("#c-views"); if (!v || !rootEl || !views) return;
    if (reduced()) { anim(rootEl, [{ opacity: 0 }, { opacity: 1 }], { dur: 120 }); return; }
    views.classList.add("dropping");
    const clip = v.animate([{ clipPath: "inset(49% 18% 49% 18% round 28px)" }, { clipPath: "inset(0% 0% 0% 0% round 0px)" }], { duration: 720, easing: E.reveal, fill: "backwards" });
    const end = () => views.classList.remove("dropping");
    void done(clip).then(end);
    receive($("#c-hero"), { delay: 300 });
    const ln = $("#c-lcd-new"); if (ln) { const to = ln.textContent ?? "00"; ln.dataset.v = "00"; ln.textContent = "00"; life.timeout(() => reel(ln, to, { dur: 520 }), 380); }
    [$(".kick", rootEl), $("#c-daysum")].forEach((el, i) => anim(el, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { dur: 320, delay: 380 + i * 60, fill: "backwards" }));
    $$("#c-lcd .cell").forEach((c, i) => anim(c, [{ opacity: 0 }, { opacity: 1 }], { dur: 240, delay: 340 + i * 40, fill: "backwards" }));
    $$("#c-strip .cchip, .strip-sum").forEach((c, i) => anim(c, [{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], { dur: 420, delay: 420 + i * 40, fill: "backwards" }));
    const sec = $("#c-needs"); if (sec) needsIn(sec, 480);
    $$("#c-rows > *").slice(0, 5).forEach((r, i) => anim(r, [{ opacity: 0, transform: `translateY(-30px) rotate(${i % 2 ? 2 : -2}deg)` }, { opacity: 1, transform: "none" }], { dur: 530, delay: 540 + i * 50, ease: E.settle, fill: "backwards" }));
    $$(".trail .pane").forEach((p, i) => anim(p, [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { dur: 420, delay: 600 + i * 60, fill: "backwards" }));
    const skip = () => { [...rootEl.getAnimations({ subtree: true }), ...v.getAnimations()].forEach(a => { try { a.finish(); } catch { /* gone */ } }); end(); off(); };
    const off = () => { removeEventListener("pointerdown", skip, true); removeEventListener("keydown", skip, true); };
    addEventListener("pointerdown", skip, true); addEventListener("keydown", skip, true);
    life.add(off); life.timeout(() => { end(); off(); }, 1500);
  }

  // ---------- keyboard (J/K move, X select, B/N/E/⌫ act, F room) ----------
  life.on(window, "keydown", e => {
    if (app.view !== "today" || e.metaKey || e.ctrlKey || e.altKey || app.overlays.cmdk.isOpen() || app.overlays.takeover.isOpen()) return;
    if (closest(e, "input, textarea, select, [contenteditable='true']") || document.querySelector("dialog[open]")) return;
    const rows = $$("#c-rows .row[data-id]"), k = e.key.toLowerCase();
    const go = (i: number) => { setCur(i); rows[st.cur]?.scrollIntoView({ block: "nearest", behavior: reduced() ? "auto" : "smooth" }); };
    if (k === "j") { e.preventDefault(); go(Math.min(st.cur + 1, rows.length - 1)); }
    else if (k === "k") { e.preventDefault(); go(Math.max(st.cur - 1, 0)); }
    else if (k === "x") rows[st.cur]?.classList.toggle("sel");
    else if (k === "f") toggleRoom();
    else if (["b", "n", "c", "e", "backspace", "delete"].includes(k)) {
      const sel = $$("#c-rows .row.sel"), targets = sel.length ? sel : [rows[st.cur]].filter((r): r is HTMLElement => !!r);
      const v = (k === "backspace" || k === "delete" ? "X" : k.toUpperCase()) as Verb | "C";
      e.preventDefault(); targets.forEach((r, i) => life.timeout(() => void act(v, r), i * 80));
    }
  });
  life.on(window, "resize", () => { if (st.room) drawLinks(); });
  bindRows();

  // ---------- model changes replay as motion ----------
  function onChange(vm: ViewModel, c: Change) {
    const before = prev; prev = vm;
    if (app.view !== "today" || !$("#c-today")) { st.dirty = true; return; }
    if (st.dirty || !before) { render(); return; }
    const sc = new Set(c.scopes);
    const statusChanged = vm.courses.filter(x => before.courses.find(y => y.id === x.id)?.status !== x.status).map(x => x.id);
    if (sc.has("run") || sc.has("review") || sc.has("inbox") || sc.has("materials") || sc.has("calendar") || sc.has("study")) {
      // needs band: when the top item changes, the next one takes its place (FLIP the body)
      const topChanged = before.needs[0]?.id !== vm.needs[0]?.id || before.needs.length !== vm.needs.length || before.run.handoff.phase !== vm.run.handoff.phase;
      if (topChanged) {
        if (before.needs[0]?.id !== vm.needs[0]?.id) st.collapsed = null;
        const below = [$("#c-strip-wrap"), $(".today-body")].filter((x): x is HTMLElement => !!x);
        void flip(below, () => renderNeeds(before.needs[0]?.id !== vm.needs[0]?.id), { dur: 350, ease: E.sheet });
      }
      renderStrip();
      statusChanged.forEach(id => { const t = $(`#c-strip .cchip[data-course="${id}"] .cc-bot .tag`); anim(t, [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { dur: 180 }); });
      if (st.room) { const room = must("#c-room"); room.innerHTML = roomHTML(vm); layoutRoom(); bindRoom(); }
      const fresh = vm.inbox.filter(x => !before.inbox.some(y => y.id === x.id)).map(x => x.id);
      const from = rowRects();
      renderRows({ from, fresh });
      if (sc.has("materials")) renderMats();
      // identity: odometers roll; the display face is received only on a real collection change
      reel($("#c-lcd-new"), lcdNew(vm)); reel($("#c-lcd-col"), vm.run.ratio);
      const cap = $("#c-lcd-col-cap"); if (cap) cap.textContent = `수집 · ${vm.run.verdict}`;
      const v = $("#c-verdict"); if (v) v.textContent = vm.run.verdict;
      const hero = $("#c-hero"), txt = heroText(vm);
      if (hero && hero.getAttribute("aria-label") !== txt && hero.textContent !== txt) {
        hero.textContent = txt; hero.removeAttribute("aria-label");
        if (vm.run.collected !== before.run.collected || c.source === "effect") receive(hero);
      }
      must("#c-daysum").innerHTML = daySum(vm);
      paintIdent(vm);
    }
    if (sc.has("todos") || sc.has("study") || sc.has("run") || sc.has("review") || sc.has("calendar")) {
      if (st.skipRail) st.skipRail = false; else renderRail();
    }
  }

  return {
    show(_sub, first) {
      if (st.dirty || first || !$("#c-today")) render();
      prev = m();
      if (first && shouldDrop()) life.timeout(drop, 40);
    },
    onChange,
    dispose() { clearWires(); },
  };
}
