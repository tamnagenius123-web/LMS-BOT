// 오늘: identity · needs-you · status strip (+fleet), inbox triage, rail, dark room (numerals + plan Gantt),
// takeover sheet (M6), morning drop (M1), check-off (M8). Ported from trial A js/today.js; every number,
// status and item comes from ctx.model and every change goes through ctx.actions.
// Live (DP03.2, model.source 'live'): the same bands over the student's real timetable and account state; every band
// without a real source draws core's availability reason (새 항목은 0이 아니라 모름), and the account panel sits under
// the summary so the real student surfaces are on the default route.
// DP03.3: the bands carry core's data-lms-region names (the first-run stage lands on them), every course chip
// data-lms-item, and the live new-items section holds core's example slot between its head and #inbox: built once with
// the page, never repainted, filled and shown by core alone.
import type { Change, CourseView, InboxItemView, NeedView, ViewModel } from "../../core/types.js";
import type { AppA } from "./app.js";
import { studentInboxHtml, studentInboxLabel } from "../../live/inbox.js";
import {
  $, $$, anim, burst, captionDetail, closest, done, E, esc, flip, flyTo, hasRound, icon, kindClass, M, must, quoteHTML, reduced, reelSwap,
  riseGlyphs, roundedPath, roundParts, setTicker, sleep, spinning, splitGlyphs, STATUS_ICON, svgEl, draw, tabsIndicator, toast, vtLocal, root,
} from "./kit.js";

const TABS: [string, string][] = [["all", "전체"], ["공지", "공지"], ["마감", "마감"], ["영상에서만", "영상"], ["복습", "복습"]];
const PIPE: Record<string, string> = { done: "d", wait: "w", fail: "x", run: "run", none: "" };
const SUB_CLASS: Record<string, string> = { wait: "wait", scheduled: "", done: "done", review: "lit" };

export function initToday(app: AppA) {
  const { ctx, life } = app;
  const host = must("#v-today");
  host.innerHTML = `<div class="wrap">
    <div class="ident" id="ident" data-lms-region="hero">
      <div>
        <div class="drop-no"><button class="t-section drop-replay" id="drop-title" type="button" title="오늘의 드롭 다시 보기">오늘의 드롭</button><span class="no">No.1203</span></div>
        <div class="ident-title t-page" id="ident-title"></div>
        <div class="ident-sub" id="ident-sub"></div>
      </div>
      <div class="receipt" id="receipt"></div>
      <div class="ident-agent" data-mascot-slot="ident"><span class="tag" data-mascot-word></span></div>
    </div>
    <div id="needs-slot" data-lms-region="needs"></div>
    <div class="strip-wrap" id="strip-wrap" data-lms-region="strip">
      <div class="fleet-head">${icon("fleet")}<span class="t-section">수집 플릿</span><span class="meta" id="fleet-meta"></span><span class="sp"></span>
        <button class="btn btn-sm btn-lime" id="fleet-close" type="button">접기 <kbd style="background:rgba(13,14,16,.08);box-shadow:none;color:inherit">F</kbd></button></div>
      <div class="strip" id="strip" role="group" aria-label="과목별 수집 상태"></div>
      <svg class="fleet-wires" id="fleet-wires" aria-hidden="true"></svg>
    </div>
    <div class="body">
      <div class="body-main">
      <section aria-label="받은 것" data-lms-region="inbox">
        <div class="inbox-h"><span class="t-section">받은 것</span><div class="tabs" id="inbox-tabs" role="tablist" aria-label="받은 것 필터"></div><span class="sp"></span>
          <div class="keys-hint"><span><kbd>J</kbd><kbd>K</kbd> 이동</span><span><kbd>B</kbd> 보드</span><span><kbd>N</kbd> 노트</span><span><kbd>E</kbd> 원문</span><span><kbd>⌫</kbd> 봤어요</span></div></div>
        ${app.live() ? `<div data-lms-slot="example"></div>` : ""}
        <div class="inbox" id="inbox" role="list"></div>
      </section>
      <section class="a-acct-sec" id="today-acct-sec" aria-labelledby="today-acct-h" hidden>
        <div class="sec-h"><span class="t-section" id="today-acct-h">학생 계정</span><span class="t-cap muted">연결 · 시간표 · 강의 노트 · 기억 · 녹음</span><span class="sp"></span><button class="btn btn-ghost btn-sm" type="button" data-go-settings>${icon("gear")}설정</button></div>
        <div class="a-acct" id="today-acct"></div>
      </section>
      </div>
      <aside class="rail-col" aria-label="오늘 일정">
        <div class="rcard" data-lms-region="classes"><h4>오늘 수업 <span class="sp"></span><span class="t-cap" id="tl-date">12/3 목</span></h4><div class="tl" id="tl"></div></div>
        <div class="rcard" data-lms-region="deadlines"><h4>${app.live() ? "날짜 후보" : "다가오는 마감"} <span class="sp"></span><span class="t-cap">제출은 LMS에서 직접</span></h4><div class="dl" id="dl"></div></div>
        <div class="rcard"><h4>내 할 일 <span class="sp"></span><span class="t-cap" id="todo-count"></span></h4><div class="todo-list" id="todos"></div><div class="done-list" id="done-list"></div></div>
        <div class="rcard cont" id="cont"></div>
      </aside>
    </div>
    <section class="room" id="room" aria-label="에이전트 룸">
      <div class="room-h"><span class="t-section">에이전트 룸</span><span class="meta" id="room-meta"></span><span class="sp"></span>
        <button class="btn btn-sm btn-lime" type="button" data-expand-fleet>수집 플릿 펼치기 <kbd style="background:rgba(13,14,16,.08);box-shadow:none;color:inherit">F</kbd></button></div>
      <div class="nums" id="nums">
        <div class="num-cell"><span class="t-cap" id="n-wait-cap"></span><span class="t-num-xl" id="n-wait"></span></div>
        <div class="num-cell"><span class="t-cap" id="n-col-cap"></span><span class="t-num-xl" id="n-col"></span></div>
        <div class="num-cell hot"><span class="t-cap" id="n-due-cap"></span><span class="t-num-xl" id="n-due"></span></div>
      </div>
      <div class="room-grid"><div id="gantt-today"></div></div>
    </section>
  </div>`;

  const S = { filter: "all", course: null as string | null, sel: -1, fleet: false, folded: false, numsPlayed: false, dropping: false, checks: [] as number[],
    phase: app.m().run.handoff.phase, ratio: app.m().run.ratio, wait: app.m().run.handoff.wait, inboxIds: app.m().inbox.map(i => i.id).join() };
  const m = () => app.m();
  const ok = () => m().courses.filter(c => c.status === "collected").length;
  const live = () => app.live();
  /** An honest stand-in for a band with no real source: what is missing, in core's words. */
  const unavail = (tag: string, reason: string, extra = "") => `<div class="a-unavail"><span class="tag line">${esc(tag)}</span><p>${esc(reason)}</p>${extra}</div>`;
  const toSettings = (label: string) => `<button class="btn btn-ghost btn-sm" type="button" data-go-settings>${icon("gear")}${esc(label)}</button>`;
  const knownCourses = () => { const st = m().availability.courses.state; return st === "ok" || st === "empty"; };

  // ---------------- band 1: identity ----------------
  function renderIdent() {
    const vm = m(), n = vm.inbox.length, cancel = vm.inbox.filter(i => i.kind === "휴강").length, t = must("#ident-title");
    if (live()) {
      const [, mo = "", d = ""] = /^\d{4}-(\d{2})-(\d{2})/.exec(vm.clock.iso) ?? [];
      must(".drop-no .no").textContent = `No.${mo}${d}`;
      t.innerHTML = `${esc(studentInboxLabel(vm))}<span class="sep">/</span><span>${knownCourses() ? `시간표 ${vm.courses.length}과목` : esc(vm.run.verdict)}</span>`;
      must("#ident-sub").textContent = vm.run.summary;
      renderReceipt();
      return;
    }
    if (vm.loading) t.innerHTML = `수집 중 <span class="muted" style="margin-left:8px">07:30</span><span class="sep">/</span><span>끝난 과목부터</span>`;
    else if (vm.run.stale) t.innerHTML = `새로 온 것 <span class="muted" style="margin-left:8px">모름</span><span class="sep">/</span><span>지난 수집 ${n}건</span>`;
    else if (!n) t.innerHTML = `새로 온 것&nbsp;<span class="tk" id="tk-n"></span>건<span class="sep">/</span><span>오늘 끝</span>`;
    else t.innerHTML = `새로 온&nbsp;<span class="tk" id="tk-n"></span>건<span class="sep">/</span>휴강 ${cancel}<span class="sep">/</span>마감 ${esc(vm.deadlines[0]?.dday ?? "")}`;
    const tk = $("#tk-n"); if (tk) setTicker(tk, String(n), false);
    must("#ident-sub").textContent = vm.run.summary;
    renderReceipt();
  }
  // Live: a course outside any stored round (queued) is an open square — not run, not done.
  function dotClass(c: CourseView) { return c.status === "collected" ? "" : c.status === "failed" ? "fail" : c.status === "awaiting-auth" ? "wait" : live() && c.status === "queued" ? "unk" : "run"; }
  function renderReceipt() {
    const r = m().run;
    if (live()) {
      // Live: no run id, window or cost exists. A stored round (collection.result) gives the measured n/t and a result per
      // course; without one the timetable count is the one real figure and every course dot stays open (결과 모름).
      const round = hasRound(r), cs = m().courses;
      const big = round ? r.ratio : knownCourses() ? `${cs.length}과목` : "모름";
      must("#receipt").innerHTML = `<span class="t-cap">${esc(r.label)} · ${esc(app.reason("run") || r.summary)}</span>
        <span class="verdict">${esc(r.verdict)} <span class="big t-num">${esc(big)}</span></span>
        ${cs.length ? `<span class="ci-chip" title="과목별 결과 · 새 항목 모름"><span class="ci-dots">${cs.map(c => `<b class="${round ? dotClass(c) : "unk"}" title="${esc(c.name)} · ${esc(c.statusWord)}"></b>`).join("")}</span><span>${esc([...(round ? roundParts(r) : []), "새 항목 모름"].join(" · "))}</span></span>` : ""}`;
      return;
    }
    const parts = ([[r.collected, "수집"], [r.counts["awaiting-auth"], "인증 대기"], [r.counts.failed, "실패"], [r.counts.collecting + r.counts.verifying, "진행 중"], [r.counts["awaiting-budget"], "한도 대기"]] as [number, string][])
      .filter(([n], i) => i === 0 || n).map(([n, l]) => n + " " + l).join(" · ");
    must("#receipt").innerHTML = `<span class="t-cap">${esc(r.label)} · run ${esc(r.id)} · ${esc(r.window)}</span>
      <span class="verdict">${esc(r.verdict)} <span class="big t-num" id="rc-col">${r.ratio}</span></span>
      <span class="ci-chip" title="과목별 결과"><span class="ci-dots">${m().courses.map(c => `<b class="${dotClass(c)}" title="${esc(c.name)}"></b>`).join("")}</span><span>${parts}</span></span>`;
  }

  // ---------------- band 2: needs-you ----------------
  function whyHTML(q: NeedView) {
    const h = m().run.handoff;
    // the wait clause is its own span: phones drop it here and show the compact .needs-wait in the chip row instead
    const wait = q.key === "login" && q.wait ? `<span class="why-wait"> · ${esc(h.since)}부터 <b class="t-num" id="wait">${esc(h.wait)}</b> 대기</span>` : "";
    return `${esc(q.why)}${wait}`;
  }
  function renderNeeds() {
    const slot = must("#needs-slot"), needs = m().needs, q = needs[0];
    if (!q) { slot.innerHTML = ""; return; }
    const verifying = q.key === "login" && m().run.handoff.phase === "verifying";
    if (S.folded) {
      slot.innerHTML = `<button class="needs-pill" type="button" id="needs-unfold"><span class="tag need">${esc(q.chip)}</span>${esc(q.title)}<span class="btn btn-xs">${esc(q.primary)}</span></button>`;
      must("#needs-unfold").onclick = () => vtLocal(() => { S.folded = false; renderNeeds(); });
      return;
    }
    slot.innerHTML = `<section class="needs${verifying ? " state-check" : ""}" id="needs" aria-live="polite" data-key="${q.key}">
      <div style="min-width:0">
        <div class="needs-top"><span class="tag need needs-chip"><span class="pulse"></span>${verifying ? "확인 중" : esc(q.chip)}</span><span class="t-cap">${esc(q.meta)}</span>${q.key === "login" && q.wait ? `<span class="needs-wait"><b class="t-num">${esc(m().run.handoff.wait)}</b> 대기</span>` : ""}</div>
        <h1 class="needs-title" id="needs-title" title="${esc(q.title)}">${esc(q.title)}</h1>
        <p class="needs-why" title="${esc(q.consequence)}">${whyHTML(q)}</p>
        <p class="needs-cons t-cap">${esc(q.consequence)}</p>
      </div>
      <div class="needs-act">
        <div class="row1"><button class="btn" type="button" id="needs-go" ${verifying ? "disabled" : ""}>${verifying ? "서버에서 확인 중…" : esc(q.primary)} <span class="arr">${icon("arrow")}</span></button><button class="btn btn-ghost" type="button" id="needs-later">접기</button></div>
        ${needs.length > 1 ? `<button class="needs-more" type="button" data-apanel>+<span class="n">${needs.length - 1}</span> 확인할 것 · ${needs.slice(1).map(x => esc(x.chip)).join(", ")}</button>` : `<span class="needs-more">이게 마지막이에요</span>`}
      </div>
    </section>`;
    must("#needs-go").onclick = e => app.follow(q.target, e.currentTarget as HTMLElement);
    must("#needs-later").onclick = () => vtLocal(() => { S.folded = true; renderNeeds(); });
  }

  // ---------------- band 3: status strip / fleet ----------------
  function chipHTML(c: CourseView) {
    const pipe = c.stages.map(s => PIPE[s] ?? "");
    return `<button class="cchip" type="button" data-course="${c.id}" data-lms-item aria-label="${esc(c.name)} ${c.statusWord}">
      <span class="sw sw-${c.swatch}"></span><span class="nm">${esc(c.name)}</span>
      <span class="st"><span class="tag ${c.tone}">${spinning(c) ? `<svg class="ico spin" style="width:11px;height:11px"><use href="#i-refresh"/></svg>` : icon(STATUS_ICON[c.status])}${c.statusWord}</span><span class="t-cap">${esc(live() ? captionDetail(c) : c.caption)}</span></span>
      <span class="xtra"><span class="pipe4">${pipe.map(p => p === "run" ? `<span class="belt"></span>` : `<i class="${p}"></i>`).join("")}</span><span>${c.newCount === null ? "<b>모름</b>" : `새 <b>${c.newCount}</b>`}</span><span class="sp"></span><span>${esc(c.collectedAt)}</span><span>${esc(c.cost)}</span></span>
    </button>`;
  }
  function parentStatus() {
    const r = m().run, login = m().needs.some(x => x.key === "login");
    return login ? ["wait", "필요해요 1"] : r.phase === "complete" ? ["done", "완료"] : ["", r.verdict];
  }
  function renderStrip() {
    if (live()) {
      const vm = m(), av = vm.availability.courses;
      // No timetable to draw: its count is 모름 (never 0). The needs band above already carries the way to 설정 when an
      // account need exists (e.g. '설정에서 수집 시작' while no timetable is stored yet), so this band adds a button only without one.
      must("#strip").innerHTML = av.state === "ok" ? vm.courses.map(chipHTML).join("")
        : unavail(av.state === "loading" ? "확인 중" : av.state === "empty" ? "시간표 없음" : "시간표 모름", av.reason, vm.needs.length ? "" : toSettings("설정에서 학생 계정 보기"));
      return;
    }
    const vm = m(), r = vm.run, [cls, word] = parentStatus();
    must("#strip").innerHTML = `<article class="agent-card parent-card" id="parent-card">
        <h4>${esc(r.label)} <span class="status ${cls}">${esc(word ?? "")}</span></h4>
        <p class="model">run ${esc(r.id)} · 과목 워커 ${vm.courses.length} · 하위 ${vm.fleet.subWorkers.length}</p>
        <p class="task">${esc(r.task)}</p>
        <div class="foot"><span><b>${r.ratio}</b> 수집 · ${esc(r.duration)}</span><span><b>${esc(r.cost)}</b> · 한도 ${esc(r.budget)}</span></div>
      </article>
      ${vm.courses.map(chipHTML).join("")}
      <div class="strip-sum"><span class="t-cap muted">과목에 올리면 줄이 이어져요</span><button class="btn btn-ghost btn-sm" type="button" data-expand-fleet>${icon("fleet")}펼치기 <kbd>F</kbd></button></div>`;
    must("#fleet-meta").innerHTML = `run ${esc(r.id)} · <b>${r.ratio}</b> 수집 · 과목 워커 ${vm.courses.length} · 하위 ${vm.fleet.subWorkers.length} · ${esc(r.cost)}`;
    if (S.course) $$(".cchip").forEach(x => x.classList.toggle("filt", x.dataset.course === S.course));
    if (S.fleet) layoutFleet(false);
  }
  function hoverChip(id: string | null, on: boolean) {
    $$(".cchip").forEach(c => { c.classList.toggle("hot", on && c.dataset.course === id); c.classList.toggle("dim", on && c.dataset.course !== id && !S.fleet); });
    $$("#inbox .row").forEach(r => r.classList.toggle("dim", on && r.dataset.course !== id));
    drawWire(on ? id : null);
  }
  // connector from a chip to its inbox rows (liked ref: fleet parent→child lines)
  let wireTimer = 0;
  function drawWire(id: string | null) {
    const svg = $("#wire-layer"); if (!svg) return;
    svg.innerHTML = ""; $$(".more-pill").forEach(p => p.remove());
    if (!id || S.fleet || app.view !== "today") return;
    const chip = $(`.cchip[data-course="${id}"]`); if (!chip) return;
    const rows = $$(`#inbox .row[data-course="${id}"]`);
    const cr = chip.getBoundingClientRect(), sx = cr.left + 18, sy = cr.bottom;
    svgEl("circle", { cx: sx, cy: sy, r: 3.5 }, svg);
    const vh = innerHeight;
    if (!rows.length) {
      draw(svgEl("path", { d: roundedPath([[sx, sy], [sx, sy + 26]]) }, svg), { dur: 200 });
      const pill = document.createElement("div"); pill.className = "more-pill"; pill.style.left = sx - 12 + "px"; pill.style.top = sy + 30 + "px";
      const c = app.course(id);
      pill.textContent = c.newCount === null ? "모름 · " + c.statusWord : "새 항목 0건"; root().append(pill);
      return;
    }
    const visible = rows.filter(r => r.getBoundingClientRect().top < vh - 40);
    const ib = must("#inbox").getBoundingClientRect(), tx = ib.left - 14;
    if (!visible.length) {
      const y2 = vh - 64;
      draw(svgEl("path", { d: roundedPath([[sx, sy], [sx, sy + 18], [tx, sy + 18], [tx, y2]]) }, svg), { dur: 240 });
      const pill = document.createElement("button"); pill.className = "more-pill"; pill.type = "button"; pill.style.left = tx - 20 + "px"; pill.style.top = y2 + "px";
      pill.textContent = `↓ ${rows.length}건`; pill.onclick = () => rows[0]?.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" });
      root().append(pill);
      return;
    }
    visible.forEach((r, i) => {
      const y = r.getBoundingClientRect().top + 26;
      draw(svgEl("path", { d: roundedPath([[sx, sy], [sx, sy + 14], [tx, sy + 14], [tx, y], [ib.left + 2, y]], 10) }, svg), { dur: 240, delay: i * 40 });
      const c = svgEl("circle", { cx: ib.left + 2, cy: y, r: 3.5 }, svg);
      anim(c, [{ opacity: 0 }, { opacity: 1 }], { dur: 120, delay: 200 + i * 40 });
    });
  }
  const strip = must("#strip");
  strip.addEventListener("pointerover", e => { const c = closest(e, ".cchip"); if (c) { clearTimeout(wireTimer); hoverChip(c.dataset.course ?? null, true); } });
  strip.addEventListener("pointerout", e => { const c = closest(e, ".cchip"); if (c && !c.contains(e.relatedTarget as Node | null)) wireTimer = window.setTimeout(() => hoverChip(null, false), 60); });
  strip.addEventListener("focusin", e => { const c = closest(e, ".cchip"); if (c) hoverChip(c.dataset.course ?? null, true); });
  strip.addEventListener("focusout", () => hoverChip(null, false));
  strip.addEventListener("click", e => {
    const c = closest(e, ".cchip"); if (!c) return;
    const id = c.dataset.course ?? "";
    // Live: nothing to filter (the inbox has no real source yet). A course the stored round could not collect is fixed in
    // 설정 (log in again, collect again); any other goes to its card. There is no login hand-off sheet on the normal URL.
    if (live()) { const st = app.course(id).status; app.go(st === "awaiting-auth" || st === "failed" ? "settings" : "courses"); return; }
    if (S.fleet) { if (app.course(id).status === "awaiting-auth") openTakeover(c); return; }
    S.course = S.course === id ? null : id;
    renderInbox(true); $$(".cchip").forEach(x => x.classList.toggle("filt", x.dataset.course === S.course));
  });
  life.on(window, "scroll", () => { if ($("#wire-layer")?.childElementCount) { const h = $(".cchip.hot"); drawWire(h?.dataset.course ?? null); } }, { passive: true });

  function layoutFleet(withWires = true) {
    const st = must("#strip");
    $$(".subw", st).forEach(s => s.remove());
    const chips = $$(".cchip", st);
    chips.forEach((c, i) => { c.style.gridRow = S.fleet ? String(i + 1) : ""; c.style.gridColumn = S.fleet ? "2" : ""; });
    if (!S.fleet) return;
    const rowOf = Object.fromEntries(m().courses.map((c, i) => [c.id, i + 1]));
    const used: Record<number, boolean> = {};
    for (const s of m().fleet.subWorkers) {
      let r = rowOf[s.parent] ?? 1; while (used[r]) r++; used[r] = true;
      const lit = SUB_CLASS[s.status] === "lit";
      const el = document.createElement("article"); el.className = "agent-card subw" + (lit ? " lit-card" : ""); el.dataset.parent = s.parent;
      el.style.gridColumn = "3"; el.style.gridRow = String(r); el.style.padding = "10px 12px";
      el.innerHTML = `<h4 style="font-size:13px">${esc(s.name)}<span class="status ${lit ? "" : SUB_CLASS[s.status]}">${esc(s.word)}</span></h4>
        <div class="subw-meta"><span>${esc(s.detail)}</span><span class="t-num">${esc(s.time)}</span>${s.action ? `<button class="btn btn-xs" type="button" data-sub-takeover>${esc(s.action)}</button>` : ""}</div>`;
      st.append(el);
    }
    $$<HTMLButtonElement>("[data-sub-takeover]", st).forEach(b => (b.onclick = e => { e.stopPropagation(); openTakeover(b); }));
    if (withWires) requestAnimationFrame(() => drawFleetWires(true));
  }
  function drawFleetWires(animate: boolean) {
    const svg = must("#fleet-wires"); svg.innerHTML = "";
    if (!S.fleet) return;
    const wrap = must("#strip-wrap").getBoundingClientRect(), P = must("#parent-card").getBoundingClientRect();
    const px = P.right - wrap.left, py = P.top + P.height / 2 - wrap.top, trunk = px + 26;
    svgEl("circle", { cx: px, cy: py, r: 3.5 }, svg);
    $$("#strip .cchip").forEach((c, i) => {
      const r = c.getBoundingClientRect(), y = r.top + r.height / 2 - wrap.top, x = r.left - wrap.left;
      const p = svgEl("path", { d: roundedPath([[px, py], [trunk, py], [trunk, y], [x, y]], 10), class: app.course(c.dataset.course ?? "").status === "awaiting-auth" ? "need" : "" }, svg);
      if (animate) draw(p, { dur: 320, delay: 120 + i * 40 });
    });
    $$("#strip .subw").forEach((s, i) => {
      const parent = $(`#strip .cchip[data-course="${s.dataset.parent}"]`); if (!parent) return;
      const a = parent.getBoundingClientRect(), b = s.getBoundingClientRect();
      const x1 = a.right - wrap.left, y1 = a.top + a.height / 2 - wrap.top, x2 = b.left - wrap.left, y2 = b.top + b.height / 2 - wrap.top, mx = (x1 + x2) / 2;
      const p = svgEl("path", { d: roundedPath([[x1, y1], [mx, y1], [mx, y2], [x2, y2]], 10), class: app.course(s.dataset.parent ?? "").status === "awaiting-auth" ? "need" : "" }, svg);
      svgEl("circle", { cx: x1, cy: y1, r: 3 }, svg);
      if (animate) draw(p, { dur: 320, delay: 380 + i * 50 });
    });
  }
  async function toggleFleet(on = !S.fleet) {
    if (on === S.fleet || (on && live())) return; // live: no sub-workers exist (agent area not connected)
    const wrap = must("#strip-wrap"), chips = $$("#strip .cchip");
    hoverChip(null, false);
    if (on && wrap.getBoundingClientRect().top > innerHeight * 0.6) wrap.scrollIntoView({ block: "start", behavior: "auto" });
    const moving = flip(chips, () => { S.fleet = on; wrap.classList.toggle("fleet", on); layoutFleet(false); }, { dur: 420, stagger: 30 });
    if (on && !reduced()) {
      anim(wrap, [{ backgroundColor: "rgba(13,14,16,0)" }, { backgroundColor: getComputedStyle(wrap).backgroundColor }], { dur: 300, ease: "linear", fill: "none" });
      anim($("#parent-card"), [{ opacity: 0, transform: "translateX(-12px)" }, { opacity: 1, transform: "none" }], { dur: 280, delay: 80 });
      $$("#strip .subw").forEach((s, i) => anim(s, [{ opacity: 0, transform: "translateX(-10px)" }, { opacity: 1, transform: "none" }], { dur: 280, delay: 300 + i * 50 }));
      anim($(".fleet-head"), [{ opacity: 0 }, { opacity: 1 }], { dur: 200 });
    }
    if (!on) must("#fleet-wires").innerHTML = "";
    await moving;
    if (on) drawFleetWires(true);
  }

  // ---------------- inbox ----------------
  const matches = (it: InboxItemView, f: string) => f === "all" || it.kind === f || (f === "공지" && it.kind === "휴강");
  const visibleItems = () => m().inbox.filter(it => matches(it, S.filter) && (!S.course || it.courseId === S.course));
  function rowHTML(it: InboxItemView) {
    const c = app.course(it.courseId);
    return `<article class="row" role="listitem" tabindex="-1" data-id="${it.id}" data-course="${it.courseId}">
      <span class="rule-c sw-${c.swatch}"></span>
      <div style="min-width:0">
        <div class="r-top">${it.fresh ? `<span class="tag agent">새로</span>` : ""}${it.stale ? `<span class="tag line">지난 수집</span>` : ""}<span class="tag ${kindClass(it.kind)}">${it.kind}</span><span class="t-cap crs">${esc(c.name)}</span><span class="t-cap">· ${esc(it.time)}</span></div>
        <h3 class="t-title">${esc(it.title)}</h3>
        <p class="sum"><span class="drv" title="에이전트가 본문에서 요약"><i></i>파생 · 근거 1</span>${esc(it.summary)}</p>
        <p class="src">원문 · <b>${esc(it.source.label)}</b> · <span class="ok-mark">본문 확인</span><span aria-hidden="true">·</span><button class="t-cap exp-btn" type="button" data-exp>원문 보기</button></p>
        <div class="exp"><div><p class="quote">${quoteHTML(it.source)}</p>${it.why ? `<p class="t-cap muted" style="margin:8px 0 0">${esc(it.why)}</p>` : ""}<button class="t-cap exp-btn" type="button" data-src style="margin-top:8px">원문 전체 열기 ↗</button></div></div>
        ${it.action ? `<div class="inline-act"><button class="btn btn-ghost btn-sm" type="button" data-inline>${esc(it.action.label)}</button></div>` : ""}
      </div>
      <div class="r-act">
        ${it.dday ? `<span class="dd t-num">${esc(it.dday)}</span>` : "<span></span>"}
        <div class="acts">
          <button class="act-b" type="button" data-act="board" title="보드에 올리기">${icon("board")}보드 <kbd>B</kbd></button>
          <button class="act-b" type="button" data-act="note" title="노트에 담기">${icon("note")}노트 <kbd>N</kbd></button>
          <button class="act-b" type="button" data-act="seen" title="봤어요" aria-label="봤어요">${icon("check")}<kbd>⌫</kbd></button>
        </div>
      </div>
    </article>`;
  }
  function renderInbox(animateRows: boolean) {
    const vm = m(), tabs = must("#inbox-tabs");
    if (live()) {
      tabs.innerHTML = "";
      must("#inbox").innerHTML = studentInboxHtml(vm);
      S.sel = -1; S.inboxIds = "";
      app.mascot.place();
      return;
    }
    tabs.innerHTML = TABS.map(([k, l]) => `<button type="button" role="tab" aria-selected="${S.filter === k}" data-f="${k}">${l}<span class="n">${vm.inbox.filter(it => matches(it, k)).length}</span></button>`).join("");
    requestAnimationFrame(() => tabsIndicator(tabs));
    const box = must("#inbox"), items = visibleItems();
    let html = items.map(rowHTML).join("");
    if (vm.loading) html = `<div class="done-state"><span class="t-hero">수집 중</span><p>07:30 수집이 진행 중이에요. 끝난 과목부터 여기에 올라와요.</p></div>`;
    // nothing new and nothing waiting on anyone: the quiet day gets the mascot (bigger, beside its word tag)
    else if (!vm.inbox.length) html = `<div class="done-state">${vm.needs.length ? "" : `<div class="done-agent" data-mascot-slot="empty"><span class="tag" data-mascot-word></span></div>`}<span class="t-hero">오늘 끝</span><p>${vm.inboxTotal ? "새로 온 것을 모두 정리했어요." : "새로 온 것이 없어요."} 다음 수집은 내일 07:30이에요.</p><button class="btn btn-ghost btn-sm" type="button" data-go-board>보드 열기</button></div>`;
    else if (!items.length) html = `<div class="done-state"><p>${S.course ? esc(app.course(S.course).name) + "에서 " : ""}이 필터에 맞는 새 항목이 없어요.</p><button class="btn btn-ghost btn-sm" type="button" id="clear-filter">필터 지우기</button></div>`;
    const unknown = vm.run.unknown;
    if (!vm.loading && vm.inbox.length && unknown.length) {
      const failed = unknown.filter(c => c.status === "failed");
      html += `<div class="unknown">${icon("eye")}<span>이 목록에 없는 과목 · ${unknown.map(c => `<b>${esc(c.name)}</b> ${c.statusWord}`).join(" · ")} → 새 항목은 <b>모름</b></span><span class="sp"></span>${failed.length ? `<button class="btn btn-ghost btn-sm" type="button" id="retry-fail">${icon("refresh")}${failed.length === 1 ? esc(failed[0]!.name) + "만 다시" : "실패한 과목 다시"}</button>` : ""}</div>`;
    }
    box.innerHTML = html;
    const cf = $("#clear-filter"); if (cf) cf.onclick = () => { S.course = null; S.filter = "all"; $$(".cchip").forEach(x => x.classList.remove("filt")); renderInbox(true); };
    const rf = $("#retry-fail"); if (rf) rf.onclick = () => { for (const c of vm.run.unknown.filter(x => x.status === "failed")) ctx.actions.run.retry(c.id); };
    const gb = $("[data-go-board]", box); if (gb) gb.onclick = () => app.go("board");
    if (S.sel >= items.length) S.sel = items.length - 1;
    markSel(false);
    if (animateRows && !reduced()) $$(".row", box).forEach((r, i) => anim(r, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { dur: 280, delay: i * 30 }));
    wireSwipe();
    S.inboxIds = vm.inbox.map(i => i.id).join();
    app.mascot.place(); // the empty-state slot may have just appeared or gone
  }
  function markSel(scroll = true) {
    const rows = $$("#inbox .row");
    rows.forEach((r, i) => r.classList.toggle("sel", i === S.sel));
    const r = rows[S.sel];
    if (scroll && r) { r.focus({ preventScroll: true }); r.scrollIntoView({ block: "nearest", behavior: reduced() ? "auto" : "smooth" }); }
  }
  async function removeRow(row: HTMLElement, how: "board" | "note" | "seen") {
    const id = row.dataset.id ?? "", it = m().inbox.find(x => x.id === id);
    if (!it || row.classList.contains("leaving")) return;
    const r = row.getBoundingClientRect(), phone = innerWidth <= 760;
    const dest = how === "seen" ? null : $(phone ? `#tabbar a[data-view="${how === "board" ? "board" : "notes"}"]` : `.nav-item[data-view="${how === "board" ? "board" : "notes"}"]`);
    row.classList.add("leaving");
    if (dest) void flyTo({ left: r.left + 40, top: r.top + 14 }, `<span class="tag ${kindClass(it.kind)}">${it.kind}</span>${esc(it.title.slice(0, 18))}…`, dest, { bump: true });
    await done(anim(row, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: how === "seen" ? "translateX(-24px)" : "translateX(24px)" }], { dur: 200 }));
    const siblings = $$("#inbox .row, #inbox .unknown").filter(x => x !== row);
    let noteId: string | null = null;
    await flip(siblings, () => {
      row.remove();
      app.act("today", () => {
        if (how === "board") ctx.actions.inbox.sendToBoard(id);
        else if (how === "note") noteId = ctx.actions.inbox.sendToNote(id);
        else ctx.actions.inbox.markSeen(id);
      });
    }, { dur: 280, stagger: 20 });
    renderInbox(false); renderIdent();
    const label = how === "board" ? `보드 ‘${esc(m().board.title)}’에 올렸어요` : how === "note" ? `노트 ‘${esc(app.page(noteId ?? "lec13")?.title ?? "")}’에 담았어요` : "봤어요로 정리했어요";
    toast(`<span class="ok">${icon("check")}</span>${label}`, { undo: () => { ctx.actions.inbox.restore(id); } });
  }
  const inbox = must("#inbox");
  must("#inbox-tabs").addEventListener("click", e => { const b = closest(e, "button[data-f]"); if (!b) return; S.filter = b.dataset.f ?? "all"; renderInbox(true); });
  inbox.addEventListener("click", e => {
    const row = closest(e, ".row"); if (!row) return;
    S.sel = $$("#inbox .row").indexOf(row);
    const act = closest(e, "[data-act]");
    if (act) { e.stopPropagation(); void removeRow(row, act.dataset.act as "board" | "note" | "seen"); return; }
    if (closest(e, "[data-exp]")) { row.classList.toggle("open"); return; }
    const it = m().inbox.find(x => x.id === row.dataset.id);
    if (closest(e, "[data-src]") && it) { ctx.actions.openSource({ sourceId: it.sourceId }); return; }
    if (closest(e, "[data-inline]") && it?.action) { app.follow(it.action.target, closest(e, "[data-inline]")); return; }
    markSel(false);
  });
  function wireSwipe() {
    if (innerWidth > 760) return;
    $$("#inbox .row").forEach(row => {
      let x0 = 0, y0 = 0, dx = 0, on = false, locked = false;
      row.onpointerdown = e => { if (e.pointerType === "mouse") return; x0 = e.clientX; y0 = e.clientY; dx = 0; on = true; locked = false; };
      row.onpointermove = e => {
        if (!on) return; dx = e.clientX - x0; const dy = e.clientY - y0;
        if (!locked && Math.abs(dy) > Math.abs(dx)) { on = false; return; }
        if (Math.abs(dx) > 8) { locked = true; row.setPointerCapture(e.pointerId); row.style.transform = `translateX(${dx}px)`; row.style.background = dx > 0 ? "var(--lime-soft)" : "var(--field)"; }
      };
      row.onpointerup = () => {
        if (!on) return; on = false; row.style.background = "";
        if (dx > 90) void removeRow(row, "board"); else if (dx < -90) void removeRow(row, "seen");
        else if (locked) void done(anim(row, [{ transform: `translateX(${dx}px)` }, { transform: "none" }], { dur: M.snap, ease: E.snap })).then(() => (row.style.transform = ""));
      };
      row.onpointercancel = () => { on = false; row.style.transform = ""; row.style.background = ""; };
    });
  }
  life.on(document, "keydown", (e: KeyboardEvent) => {
    if (app.view !== "today") return;
    const t = e.target instanceof Element ? e.target : null;
    if (t?.closest("input, textarea, select, [contenteditable='true'], dialog, .lms-switcher") || e.metaKey || e.ctrlKey || e.altKey) return;
    const rows = $$("#inbox .row"), k = e.key.toLowerCase();
    if (k === "f") { e.preventDefault(); void toggleFleet(); return; }
    if (!rows.length) return;
    const cur = rows[S.sel];
    if (k === "j" || (e.key === "ArrowDown" && S.sel >= 0)) { e.preventDefault(); S.sel = Math.min(rows.length - 1, S.sel + 1); markSel(); }
    else if (k === "k" || (e.key === "ArrowUp" && S.sel >= 0)) { e.preventDefault(); S.sel = Math.max(0, S.sel - 1); markSel(); }
    else if (!cur) return;
    else if (k === "x") { cur.classList.toggle("picked"); }
    else if (k === "b") void removeRow(cur, "board");
    else if (k === "n") void removeRow(cur, "note");
    else if (k === "e") cur.classList.toggle("open");
    else if (k === "c") { const it = m().inbox.find(x => x.id === cur.dataset.id); if (it?.action) app.follow(it.action.target, cur); }
    else if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); void removeRow(cur, "seen"); }
  });

  // ---------------- rail ----------------
  const nowH = () => { const [h = 9, mm = 41] = m().clock.time.split(":").map(Number); return h + mm / 60; };
  function renderRail() {
    if (live()) { renderRailLive(); return; }
    const vm = m(), H0 = 9, H1 = 17, H = 300 / (H1 - H0);
    let h = "";
    for (let t = H0; t <= H1; t++) h += `<span class="hr" style="top:${(t - H0) * H}px">${String(t).padStart(2, "0")}</span><span class="hl" style="top:${(t - H0) * H}px"></span>`;
    for (const ev of vm.classes) {
      const c = app.course(ev.courseId);
      h += `<div class="ev ${ev.state === "cancelled" ? "cancel" : "sw-" + c.swatch}" style="top:${(ev.start - H0) * H + 2}px;height:${(ev.end - ev.start) * H - 4}px"><b>${esc(ev.title)}</b><small>${esc(ev.note)}</small>${ev.state === "cancelled" ? `<span class="tag k-cancel">휴강</span>` : ev.state === "unknown" ? `<span class="tag ${c.tone}">${icon(STATUS_ICON[c.status])}${c.statusWord}</span>` : ""}</div>`;
    }
    h += `<div class="now" style="top:${(nowH() - H0) * H}px"><span>${vm.clock.time}</span></div>`;
    must("#tl").innerHTML = h;
    must("#dl").innerHTML = vm.deadlines.map(d => `<div class="dl-row ${d.far ? "far" : ""}"><span class="dn t-num">${esc(d.dday)}</span><div><b>${esc(d.title)} <span class="t-cap muted" style="font-weight:500">· ${esc(app.course(d.courseId).name)}</span></b><small>${esc(d.when)} · ${esc(d.note)}</small></div></div>`).join("");
    renderTodos(); renderCont();
  }
  /** Live rail: today's meetings by weekday and period only (no clock time is invented), the rest says what is missing. */
  function renderRailLive() {
    const vm = m(), [, mo = "", d = ""] = /^\d{4}-(\d{2})-(\d{2})/.exec(vm.clock.iso) ?? [];
    must("#tl-date").textContent = `${Number(mo)}/${Number(d)} ${vm.clock.dateLabel.split(" ").pop() ?? ""}`;
    const tl = must("#tl"); tl.classList.add("a-list");
    const today = vm.courses.flatMap(c => c.meetings.filter(x => x.day === vm.clock.dayIndex).map(x => ({ c, x })));
    tl.innerHTML = vm.availability.courses.state !== "ok" ? `<p class="a-note">${esc(vm.availability.classes.reason)}</p>`
      : (today.length ? today.map(({ c, x }) => `<div class="a-meet"><span class="sw sw-${c.swatch}"></span><b>${esc(c.name)}</b><span class="t-cap">${esc(x.period)}${c.room ? " · " + esc(c.room) : ""}</span></div>`).join("")
        : `<p class="a-note">오늘은 시간표에 수업이 없어요.</p>`) + `<p class="a-note">${esc(app.reason("classes"))}</p>`;
    must("#dl").innerHTML = `<lms-course-dates></lms-course-dates>`;
    must("#todos").innerHTML = `<p class="a-note">할 일은 공지·과제 본문에서 만들어요 · 읽어 오는 기능이 아직 연결 전이에요</p>`;
    must("#done-list").innerHTML = "";
    must("#todo-count").textContent = "모름";
    renderCont();
  }
  function renderCont() {
    const s = m().study;
    // V-13: no draft this run (live: always) — an honest empty state, never a draft to confirm.
    if (s.state === "none") {
      const why = live() ? app.reason("study") : `이번 수집에서 ${app.page(s.noteId)?.course.name ?? "이 과목"} 본문을 아직 못 읽어 초안이 없어요`;
      must("#cont").innerHTML = `<h4 style="margin-bottom:4px">이어서</h4><b>복습 노트 초안 없음</b><p class="a-note">${esc(why)}</p>`;
      return;
    }
    must("#cont").innerHTML = `<h4 style="margin-bottom:4px">이어서</h4><b>${esc(app.page(s.noteId)?.title ?? "")}</b>
      <div class="progress"><span style="width:${s.percent}%"></span></div>
      <div class="row2"><span>읽음 ${s.read.length}/${s.units.length} · 확인 문제 ${s.checked.length}/${s.questions.length}${s.confirmed ? " · 확정" : ""}</span><a href="#notes" data-note="${s.noteId}" class="t-num" style="color:var(--ink)">열기 →</a></div>`;
  }
  function renderTodos() {
    const todos = m().todos, open = todos.filter(t => !t.done), fin = todos.filter(t => t.done);
    must("#todos").innerHTML = open.map(t => `<div class="todo" role="checkbox" aria-checked="false" tabindex="0" data-id="${t.id}"><span class="box"><svg viewBox="0 0 16 16"><path class="ck" d="m3.2 8.4 3 3 6.6-6.8"/></svg></span><span class="lbl">${esc(t.text)}</span></div>`).join("") || `<p class="t-cap muted" style="margin:4px 0">다 했어요.</p>`;
    must("#done-list").innerHTML = fin.length ? `끝낸 것 <b class="t-num" id="fin-n">${fin.length}</b> · ${fin.map(t => esc(t.text)).join(", ")} <button type="button" class="t-cap" id="todo-reset" style="color:var(--ink);font-weight:700;margin-left:6px">되돌리기</button>` : "";
    must("#todo-count").innerHTML = `<span class="t-num">${open.length}</span>개 남음`;
    const rs = $("#todo-reset"); if (rs) rs.onclick = () => ctx.actions.todos.reset();
  }
  async function checkTodo(row: HTMLElement) {
    const id = row.dataset.id ?? "";
    if (row.classList.contains("checked")) return;
    row.classList.add("checked"); row.setAttribute("aria-checked", "true");
    const box = must(".box", row), r = box.getBoundingClientRect(), now = performance.now();
    S.checks = S.checks.filter(t => now - t < 10000); S.checks.push(now);
    if (!reduced()) {
      anim(box, [{ transform: "scale(.82)" }, { transform: "scale(1)" }], { dur: M.snap, ease: E.success });
      const ck = must<SVGPathElement>(".ck", box); ck.setAttribute("pathLength", "1"); ck.style.strokeDasharray = "1";
      anim(ck, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { dur: 180, delay: 40 });
      if (S.checks.length < 3) burst(r.left + r.width / 2, r.top + r.height / 2);
      await sleep(560);
      await done(anim(row, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(12px)" }], { dur: 200 }));
    }
    await flip($$("#todos .todo").filter(x => x !== row), () => { row.remove(); app.act("today", () => ctx.actions.todos.setDone(id, true)); }, { dur: 280, stagger: 20 });
    renderTodos();
    toast(`<span class="ok">${icon("check")}</span>끝낸 것으로 옮겼어요`, { undo: () => ctx.actions.todos.setDone(id, false) });
  }
  must("#todos").addEventListener("click", e => { const r = closest(e, ".todo"); if (r) void checkTodo(r); });
  must("#todos").addEventListener("keydown", e => { const r = closest(e, ".todo"); if (r && (e.key === " " || e.key === "Enter")) { e.preventDefault(); void checkTodo(r); } });

  // ---------------- dark room ----------------
  function renderRoom() {
    const vm = m(), h = vm.run.handoff;
    if (live()) {
      must("#room-meta").textContent = `${vm.run.label} · ${vm.demoLabel}`;
      const av = vm.availability.courses, round = hasRound(vm.run);
      // 시간표: the count when the timetable answered; otherwise why it is 모름 (the first clause of core's reason).
      must("#n-wait-cap").innerHTML = `시간표 · <b>${esc(knownCourses() ? "학생 계정" : av.state === "loading" ? "확인 중" : av.reason.split(" · ")[0] ?? "")}</b>`;
      must("#n-wait").textContent = knownCourses() ? String(vm.courses.length) : "모름";
      must("#n-wait").classList.toggle("a-word", !knownCourses());
      must("#n-due").classList.add("a-word");
      // 수집 (the preview's ratio cell): the stored round's measured n/t, else 모름; new items stay 모름 either way.
      must("#n-col-cap").innerHTML = `수집 · <b>${esc(vm.run.verdict)}</b> · 새 항목 모름`;
      must("#n-col").textContent = round ? vm.run.ratio : "모름";
      must("#n-col").classList.toggle("a-word", !round);
      must("#n-due-cap").innerHTML = `다음 마감 · <b>연결 전</b>`;
      must("#n-due").textContent = "모름";
      return;
    }
    must("#room-meta").textContent = `${vm.run.label} · run ${vm.run.id} · ${vm.courses.length}과목 병렬`;
    must("#n-wait").textContent = h.phase === "none" ? "0:00" : h.wait;
    must("#n-col").textContent = vm.run.ratio;
    must("#n-wait-cap").innerHTML = h.phase === "resumed" ? `로그인 대기 · <b>해결됨 ${esc(vm.clock.time)}</b>` : h.phase === "none" ? "로그인 대기 · <b>없음</b>"
      : h.scope === "all" ? "로그인 대기 · <b>학교 로그인 · 6과목</b>" : `로그인 대기 · <b>${h.courseIds.map(id => esc(app.course(id).name)).join(", ")}</b>`;
    must("#n-col-cap").innerHTML = `수집 · <b>${esc(vm.run.verdict)}</b>`;
    const d = vm.deadlines[0];
    must("#n-due-cap").innerHTML = d ? `${esc(d.title)} · <b>${esc(d.when)}</b> · ${esc(app.course(d.courseId).name)}` : "";
    must("#n-due").textContent = d?.dday ?? "";
  }
  const io = new IntersectionObserver(ents => ents.forEach(en => {
    if (!en.isIntersecting || S.numsPlayed || reduced()) return;
    S.numsPlayed = true;
    $$("#nums .t-num-xl").forEach((n, i) => anim(n, [{ transform: "translateY(105%)" }, { transform: "none" }], { dur: 620, delay: i * 60, ease: E.settle }));
  }), { threshold: 0.4 });
  io.observe(must("#nums"));
  life.add(() => io.disconnect());

  // ---------------- takeover sheet (M6) ----------------
  let sheet: { wrap: HTMLElement; close: () => Promise<void> } | null = null;
  function paintSheet() {
    if (!sheet) return;
    const h = m().run.handoff, steps = $$("#tko-steps .st", sheet.wrap);
    h.steps.forEach((s, i) => { const el = steps[i]; if (!el) return; el.className = "st " + (s.state === "done" ? "done" : s.state === "on" ? "on" : ""); el.innerHTML = (s.state === "done" ? icon("check") : `${i + 1} `) + s.label; });
    const btn = $<HTMLButtonElement>("#tko-done", sheet.wrap), probe = $("#tko-probe", sheet.wrap);
    if (h.phase === "verifying" && btn && probe) {
      btn.disabled = true; btn.textContent = "서버에서 확인 중…";
      // Core is still verifying: neither session is confirmed yet (BA10: uncertain never renders as done).
      probe.innerHTML = `<span class="probe"><span><svg class="ico spin"><use href="#i-refresh"/></svg>LMS 확인 중…</span><span><svg class="ico spin"><use href="#i-refresh"/></svg>Canvas 확인 중…</span></span>`;
    }
    if (h.phase === "resumed" && probe) probe.innerHTML = `<span class="probe"><span style="color:var(--ok)">${icon("check")}LMS</span><span style="color:var(--ok)">${icon("check")}Canvas</span></span>`;
  }
  function openTakeover(origin: HTMLElement | null) {
    // The normal URL has no login hand-off sheet (and never shows a credential field outside the account panel): a school
    // login that a stored round waits for is redone in 설정.
    if (live()) { app.go("settings"); return; }
    const h = m().run.handoff;
    if (h.phase !== "waiting" && h.phase !== "verifying") { toast(`${icon("check")}지금은 이어받을 로그인이 없어요`); return; }
    const hostEl = must("#overlays"), all = h.scope === "all";
    hostEl.innerHTML = `<div class="sheet-wrap" id="tko" role="dialog" aria-modal="true" aria-labelledby="tko-t">
      <div class="sheet-scrim" data-close></div>
      <div class="sheet" id="tko-sheet">
        <div class="sh-head"><div><span class="tag need">로그인 이어받기</span><h2 class="t-section" id="tko-t">${all ? "학교 로그인 · 6과목" : esc(h.courseIds.map(id => app.course(id).name).join(", ")) + " · 학교 로그인"}</h2>
          <p class="t-cap muted" style="margin:6px 0 0">에이전트가 연 서버 브라우저를 그대로 넘겨받아요. 로그인만 하면 멈춘 지점부터 이어서 모아요.</p></div>
          <button class="ibtn" type="button" data-close aria-label="닫기 (멈춘 수집은 그대로 기다려요)">${icon("x")}</button></div>
        <div class="browser">
          <div class="br-bar"><span class="dots"><i></i><i></i><i></i></span><span class="url">${icon("lock")}학교 통합 로그인 · 서버 브라우저</span><span>남은 시간 <span class="exp t-num" id="tko-exp">${esc(h.expires)}</span></span></div>
          <div class="br-view"><div><div class="br-mock"><div class="ln" style="width:46%"></div><div class="fld">학번</div><div class="fld">비밀번호</div><div class="bt"></div><div class="ln" style="width:70%"></div></div>
            <p class="br-cap">시연에서는 빈 자리만 보여줘요 · 실제로는 학교 로그인 화면이 이 자리에 떠요</p></div></div>
        </div>
        <div class="sh-note">${icon("shield")}입력은 학교 사이트로만 가요 · LMS-BOT은 입력값을 받거나 기록하지 않아요</div>
        <div class="sh-steps" id="tko-steps"><span class="st"></span><span class="ar">→</span><span class="st"></span><span class="ar">→</span><span class="st"></span></div>
        <div class="sh-foot"><span class="probe t-cap muted" id="tko-probe">닫아도 멈춘 수집은 그대로 기다려요 · 만료되면 브라우저만 닫혀요</span><span class="sp"></span>
          <button class="btn btn-ghost" type="button" data-close>나중에</button><button class="btn" type="button" id="tko-done">로그인 끝났어요 <span class="arr">${icon("arrow")}</span></button></div>
      </div></div>`;
    const wrap = must("#tko"), sh = must("#tko-sheet"), scrim = must(".sheet-scrim", wrap);
    if (reduced()) anim(sh, [{ opacity: 0 }, { opacity: 1 }], { dur: 120 });
    else {
      const o = origin?.getBoundingClientRect(), s = sh.getBoundingClientRect();
      sh.style.transformOrigin = `${o ? o.left + o.width / 2 - s.left : s.width / 2}px ${o ? o.top + o.height / 2 - s.top : s.height / 2}px`;
      anim(sh, [{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "none" }], { dur: M.panel, ease: E.sheet });
      anim(scrim, [{ opacity: 0 }, { opacity: 1 }], { dur: 200, ease: "linear" });
    }
    let sec = 299;
    const iv = window.setInterval(() => { sec--; const e = $("#tko-exp"); if (e) e.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`; if (sec <= 0) clearInterval(iv); }, 1000);
    const onEsc = (e: KeyboardEvent) => { if (e.key === "Escape") void close(); };
    const close = async () => {
      if (!sheet) return;
      sheet = null; clearInterval(iv); document.removeEventListener("keydown", onEsc);
      anim(scrim, [{ opacity: 1 }, { opacity: 0 }], { dur: 180 });
      await done(anim(sh, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.98)" }], { dur: 245 }));
      wrap.remove(); origin?.focus?.({ preventScroll: true });
    };
    sheet = { wrap, close };
    life.add(() => { clearInterval(iv); document.removeEventListener("keydown", onEsc); });
    document.addEventListener("keydown", onEsc);
    $$("[data-close]", wrap).forEach(b => (b.onclick = () => void close()));
    paintSheet();
    const go = must<HTMLButtonElement>("#tko-done"); go.focus({ preventScroll: true });
    // The student's "done" is not proof: core runs an independent check before resuming.
    go.onclick = () => ctx.actions.run.confirmLogin();
  }

  // the status chip swaps its tag (90ms out, 180ms in)
  function morphChip(cid: string) {
    const old = $(`.cchip[data-course="${cid}"]`); if (!old) return;
    const tmp = document.createElement("div"); tmp.innerHTML = chipHTML(app.course(cid));
    const nu = tmp.firstElementChild as HTMLElement, oldTag = must(".st", old), nuTag = must(".st", nu), oldX = $(".xtra", old), nuX = $(".xtra", nu);
    old.setAttribute("aria-label", nu.getAttribute("aria-label") ?? "");
    if (reduced()) { oldTag.replaceWith(nuTag); if (oldX && nuX) oldX.replaceWith(nuX); return; }
    void done(anim(oldTag, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-4px)" }], { dur: 90 })).then(() => {
      oldTag.replaceWith(nuTag); anim(nuTag, [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { dur: 180 });
      if (oldX?.isConnected && nuX) oldX.replaceWith(nuX);
    });
  }
  async function resumeFlow(prevRatio: string, prevWait: string, prevIds: string) {
    if (sheet) { paintSheet(); await sleep(reduced() ? 120 : 520); await sheet?.close(); }
    if (app.view !== "today") { renderAll(); return; }
    window.scrollTo({ top: 0, behavior: "auto" });
    const needs = $("#needs");
    if (needs) { needs.classList.add("state-check"); const chip = $(".needs-chip", needs); if (chip?.lastChild) chip.lastChild.textContent = "재개됨"; }
    await sleep(reduced() ? 50 : 220);
    for (const c of m().courses) morphChip(c.id);
    renderReceipt(); renderStrip();
    toast(`<span class="ok">${icon("check")}</span>재개됨 · ${m().run.handoff.scope === "all" ? "6과목" : "텍스트 분석"} 수집을 멈춘 지점부터 이어가요`);
    const ratio = m().run.ratio;
    void reelSwap(must("#n-col"), prevRatio, ratio);
    void reelSwap(must("#n-wait"), prevWait, m().run.handoff.wait);
    const ck = $("#clock"); if (ck) void reelSwap(ck, ck.textContent ?? "", m().clock.time);
    const rc = $("#rc-col"); if (rc) void reelSwap(rc, prevRatio, ratio);
    await vtLocal(() => renderNeeds());
    const before = prevIds ? prevIds.split(",").length : 0;
    renderInbox(false);
    const fresh = m().inbox.find(i => i.fresh), row = fresh ? $(`#inbox .row[data-id="${fresh.id}"]`) : null;
    if (row && !reduced() && !prevIds.split(",").includes(fresh?.id ?? "")) {
      $$("#inbox .row").filter(r => r !== row).forEach((r, i) => anim(r, [{ transform: `translateY(-${row.offsetHeight}px)` }, { transform: "none" }], { dur: 350, ease: E.sheet, delay: i * 18 }));
      anim(row, [{ opacity: 0, transform: "translateY(-30px) rotate(-1.6deg)" }, { opacity: 1, offset: 0.25 }, { opacity: 1, transform: "none" }], { dur: M.settle, ease: E.settle, delay: 120 });
    }
    renderIdent();
    const tk = $("#tk-n"); if (tk) { setTicker(tk, String(before), false); requestAnimationFrame(() => requestAnimationFrame(() => setTicker(tk, String(m().inbox.length), true))); }
    renderRoom(); renderRail();
  }

  // ---------------- M1 morning drop (once a day; skips on any key or click) ----------------
  async function morningDrop() {
    if (S.dropping || app.view !== "today") return;
    S.dropping = true;
    const view = must("#v-today");
    if (reduced()) { await done(anim(view, [{ opacity: 0 }, { opacity: 1 }], { dur: 120 })); S.dropping = false; return; }
    window.scrollTo(0, 0);
    const vm = m(), n = vm.inbox.length;
    const cur = document.createElement("div"); cur.id = "drop-curtain";
    // Live: the count of new items is unknown (no notice reader yet), so the drop says 모름 and never 0.
    // The needs phrase is core's needsCount: '필요해요 확인 중' while checking and '계정 할 일 없음 · 나머지는 모름' for a live 0.
    const meta = live() ? `<span class="tag agent">새 항목 모름</span><span>${knownCourses() ? `시간표 ${vm.courses.length}과목` : esc(vm.run.verdict)} · ${esc(vm.needsCount.phrase)}</span>`
      : `<span class="tag agent">새로 ${n}건</span><span>휴강 ${vm.inbox.filter(i => i.kind === "휴강").length} · 마감 ${esc(vm.deadlines[0]?.dday ?? "")} · ${esc(vm.needsCount.phrase)}</span>`;
    cur.innerHTML = `<div class="dc-kick"><span class="logo-mark"></span>LMS-BOT · ${esc(vm.clock.dateLabel)} · ${esc(vm.run.label)}</div>
      <div class="dc-body"><div id="dc-title">오늘의 드롭</div>
      <div id="dc-meta">${meta}</div></div>
      <div class="dc-numbox"><span id="dc-num">${live() ? "??" : String(n).padStart(2, "0")}</span></div>`;
    root().append(cur);
    const gs = splitGlyphs(must("#dc-title", cur));
    const finishAll = () => document.getAnimations().forEach(a => {
      const t = (a.effect as KeyframeEffect | null)?.target;
      if (!(a instanceof CSSTransition) && t instanceof Element && (view.contains(t) || cur.contains(t) || t === cur)) { try { a.finish(); } catch { /* finite only */ } }
    });
    const onSkip = (e: Event) => { if (e instanceof KeyboardEvent && e.key === "Tab") return; finishAll(); };
    cur.addEventListener("pointerdown", onSkip); window.addEventListener("keydown", onSkip, { once: true });
    const all: (Animation | null)[] = [];
    gs.forEach((g, i) => all.push(anim(g, [{ transform: "translateY(112%) rotate(7deg)" }, { transform: "none" }], { dur: 560, delay: 60 + i * 28, ease: E.settle })));
    all.push(anim(must("#dc-meta", cur), [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { dur: 320, delay: 300 }));
    all.push(anim(must("#dc-num", cur), [{ transform: "translateY(100%)" }, { transform: "none" }], { dur: 620, delay: 140, ease: E.settle }));
    all.push(anim(cur, [{ clipPath: "inset(0 0 0% 0)" }, { clipPath: "inset(0 0 100% 0)" }], { dur: 480, delay: 700, ease: E.reveal }));
    const t0 = 640, needs = $("#needs");
    all.push(anim($("#drop-title"), [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { dur: 320, delay: t0 }));
    all.push(anim($("#ident-title"), [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { dur: 320, delay: t0 + 40 }));
    all.push(anim($("#receipt"), [{ opacity: 0 }, { opacity: 1 }], { dur: 320, delay: t0 + 100, ease: "linear" }));
    const tk = $("#tk-n"); if (tk) { setTicker(tk, "0", false); life.timeout(() => setTicker(tk, String(n), true), t0 + 80); }
    if (needs) {
      all.push(anim(needs, [{ opacity: 0, transform: "translateY(-10px) scale(.985)" }, { opacity: 1, transform: "none" }], { dur: 350, delay: t0 + 90, ease: E.sheet }));
      needs.animate([{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { duration: 240, delay: t0 + 200, easing: E.out, fill: "both", pseudoElement: "::before" });
      const title = $("#needs-title"); if (title) void riseGlyphs(splitGlyphs(title), { delay: t0 + 120 });
      const chip = $(".needs-chip", needs);
      all.push(anim(chip, [{ transform: "skewX(-6deg) scale(.82)" }, { transform: "skewX(-6deg) scale(1)" }], { dur: M.snap, delay: t0 + 260, ease: E.snap }));
      all.push(anim($(".pulse", chip ?? undefined), [{ opacity: 0.6, transform: "scale(1)" }, { opacity: 0, transform: "scale(1.35, 1.7)" }], { dur: 900, delay: t0 + 420, fill: "none" }));
    }
    $$("#strip .cchip").forEach((c, i) => all.push(anim(c, [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { dur: 280, delay: t0 + 160 + i * 40 })));
    all.push(anim($("#strip .strip-sum"), [{ opacity: 0 }, { opacity: 1 }], { dur: 280, delay: t0 + 400 }));
    const rots = [-2.2, 1.8, -1.4, 2, -1.6, 1.2];
    $$("#inbox .row").slice(0, 6).forEach((r, i) => all.push(anim(r, [{ opacity: 0, transform: `translateY(-30px) rotate(${(rots[i] ?? 0) * 0.5}deg)`, offset: 0 }, { opacity: 1, offset: 0.22 }, { opacity: 1, transform: "none" }], { dur: M.settle, delay: t0 + 280 + i * 50, ease: E.settle })));
    await Promise.all(all.map(done));
    cur.remove(); window.removeEventListener("keydown", onSkip);
    S.dropping = false;
  }
  must("#drop-title").onclick = () => void morningDrop();

  // ---------------- wiring ----------------
  function renderAll() {
    host.classList.toggle("is-live", live());
    renderIdent(); renderNeeds(); renderStrip(); renderInbox(false); renderRail(); renderRoom();
  }
  /** Live: the account panel under the summary (the default route's way to the real student surfaces). */
  function placeAccount() {
    const sec = must("#today-acct-sec");
    sec.hidden = !live();
    if (live() && app.view === "today") app.account.claim(must("#today-acct"));
  }
  life.on(root(), "click", (e: Event) => { if (closest(e, "#v-today [data-go-settings]")) { e.preventDefault(); app.go("settings"); } });
  life.on(root(), "click", (e: Event) => {
    if (!closest(e, "[data-expand-fleet]")) return;
    e.preventDefault();
    if (!S.fleet) { must("#strip-wrap").scrollIntoView({ block: "start", behavior: "auto" }); window.scrollBy(0, -72); }
    void toggleFleet();
  });
  must("#fleet-close").onclick = () => void toggleFleet(false);
  life.on(window, "resize", () => { if (S.fleet) drawFleetWires(false); tabsIndicator($("#inbox-tabs")); });
  renderAll();
  // Live: no plan rows exist (deadlines are not read yet), so the room says why instead of drawing an empty Gantt.
  if (live()) must("#gantt-today").innerHTML = `<div class="a-unavail a-unavail--room"><b>이번 주 플랜</b><p>${esc(app.reason("deadlines"))} · 공부 블록은 마감이 들어오면 만들어요</p></div>`;
  else app.gantt.mount(must("#gantt-today"), { title: "이번 주 플랜" });

  function onChange(vm: ViewModel, c: Change) {
    // Live: every snapshot change can add or drop whole bands (courses arrive, the account changes); redraw them all.
    if (live()) { if (app.origin !== "today") { renderAll(); placeAccount(); } return; }
    const h = vm.run.handoff;
    if (c.scopes.includes("review")) { S.phase = h.phase; S.ratio = vm.run.ratio; S.wait = h.wait; S.folded = false; renderAll(); return; }
    if (h.phase !== S.phase) {
      const prev = { ratio: S.ratio, wait: S.wait, ids: S.inboxIds };
      S.phase = h.phase;
      if (h.phase === "verifying") { paintSheet(); for (const id of h.courseIds) morphChip(id); renderReceipt(); renderNeeds(); }
      else if (h.phase === "resumed") void resumeFlow(prev.ratio, prev.wait, prev.ids);
      else renderAll();
      S.ratio = vm.run.ratio; S.wait = h.wait;
      return;
    }
    if (c.scopes.includes("run")) { for (const cv of vm.courses) morphChip(cv.id); renderIdent(); renderRoom(); if (app.origin !== "today") renderInbox(false); }
    if (app.origin === "today") return;
    if (c.scopes.includes("inbox") || c.scopes.includes("materials")) { renderInbox(false); renderIdent(); }
    if (c.scopes.includes("todos")) renderTodos();
    if (c.scopes.includes("study") || c.scopes.includes("calendar")) { renderNeeds(); renderCont(); }
    S.ratio = vm.run.ratio; S.wait = h.wait;
  }

  app.today = {
    openTakeover, morningDrop, toggleFleet,
    onShow() { renderAll(); placeAccount(); requestAnimationFrame(() => tabsIndicator($("#inbox-tabs"))); },
    onChange,
    dispose() { void sheet?.close(); },
  };
}
