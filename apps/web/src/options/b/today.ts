// Option B 「스튜디오」 — 오늘. Ported from trial B js/app.js (render, connector, inbox verbs, needs, fleet,
// run Gantt, check-off, morning drop, hand-off entrance, resume). Everything reads ctx.model: the story opens
// with the 휴강 judged from the notice body (원문 line marked from core offsets), then the video-only date.
// DP03.3: the bands carry core's data-lms-region names (the first-run stage lands on them; attributes on elements this
// module never replaces, so a repaint keeps them), every course chip data-lms-item, and the live 새로 온 것 holds core's
// example slot between its head and #rows: built once with the view, never written here, 0px tall while empty.
// The inbox region is the whole 새로 온 것 section in preview; live it is #doneState, the box that says why nothing is
// listed, because the live section also holds the student's account panel and 내 자료 (a real '0개'), which are not new
// items and must not be outlined, landed on or counted as the inbox.
import type { Change, CourseView, InboxItemView, MaterialView, ViewModel } from "../../core/types.js";
import { studentInboxHtml, studentInboxLabel } from "../../live/inbox.js";
import { cname, cvar, hm, hours, isLive, liveRound, liveWhy, pipeHTML, quietly, statusHTML, sw, TONE_ORDER, unavailHTML, type AppB, type ViewMod } from "./app.js";
import { $, $$, anim, caretWipe, clamp, closest, decode, draw, E, enter, esc, evidenceHTML, flipKeyed, ICON, must, reduced, roundedPath, setTicker, sleep, svgEl, toast, undoToast } from "./kit.js";

const KIND_CLS: Record<string, string> = { 휴강: "off", 영상에서만: "video", 마감: "due", 복습: "review" };
const STAGE_NAMES = ["로그인", "목록", "본문", "요약"];
/** Fleet status pills. Every pill reads the real ViewModel status; only the scrub replay paints a past state. */
const ST_PILL: Record<string, [string, string]> = { running: ["", "<i class='spin'></i>실행 중"], done: ["done", ICON("check") + "완료"], waiting: ["auth", ICON("lock") + "필요해요"], failed: ["fail", ICON("x") + "실패"], queued: ["wait", "대기"], review: ["wait", "확인 필요"], scheduled: ["wait", "예약됨"], partial: ["wait", "부분 성공"], stopped: ["auth", ICON("lock") + "멈춤"] };
const courseState = (c: CourseView) => c.status === "collected" ? "done" : c.status === "awaiting-auth" ? "waiting" : c.status === "failed" ? "failed" : c.status === "queued" || c.status === "awaiting-budget" ? "queued" : "running";
/** The lead run card: a partial or stopped run is never '실행 중' and never '완료'. */
const RUN_STATE: Record<ViewModel["run"]["phase"], string> = { partial: "partial", stopped: "stopped", collecting: "running", complete: "done", failed: "failed" };
const paintPill = (el: Element | null, st: string) => { if (!el) return; const [cls, word] = ST_PILL[st] ?? ST_PILL.queued!; el.className = `status ${cls}`; el.innerHTML = word; };

/** `live`: the normal URL — the inbox column also holds the student's account panel (core accountSlot), so the real
 *  surfaces are one scroll away on the default view. */
export function todayHTML(live = false): string {
  return `<div class="today-top">
      <div class="ident" id="ident" data-lms-region="hero"></div>
      <article class="needs" id="needs" data-lms-region="needs" aria-live="polite"></article>
      <div class="strip-wrap" id="stripWrap" data-lms-region="strip">
        <div class="strip-head"><span class="sec">과목별 수집</span><span class="mono dim" id="stripSub"></span><span class="grow"></span><span class="mono dim" id="stripVerdict"></span>
          <button class="btn quiet sm" type="button" data-tact="fleet" id="fleetBtn" aria-expanded="false"${live ? " hidden" : ""}>${ICON("expand")}펼치기 <kbd>F</kbd></button></div>
        <div class="strip" id="strip" role="group" aria-label="과목별 수집 상태"></div>
      </div>
    </div>
    <div class="fleet-room" id="fleetRoom" hidden></div>
    <div class="today-body">
      <section class="inbox" aria-label="새로 온 것"${live ? "" : ` data-lms-region="inbox"`}>
        <header class="sec-head"><h2 class="sec">새로 온 것</h2><span class="mono dim" id="inboxCount"></span><span class="grow"></span>
          <span class="keys dim"${live ? " hidden" : ""}><kbd>J</kbd><kbd>K</kbd> 이동 <kbd>X</kbd> 선택 <kbd>B</kbd> 보드 <kbd>N</kbd> 노트 <kbd>E</kbd> 원문 <kbd>⌫</kbd> 봤어요</span></header>
        ${live ? `<div data-lms-slot="example"></div>` : ""}
        <div class="rows" id="rows" role="listbox" aria-label="새로 온 것" tabindex="0"></div>
        <div class="unknown" id="unknown"></div>
        <div class="done-state" id="doneState"${live ? ` data-lms-region="inbox"` : ""} hidden></div>
        ${live ? `<section class="card b-acct-card" aria-labelledby="tAcctH"><header class="card-h"><h2 class="sec" id="tAcctH">학생 계정</h2><a class="btn quiet sm" href="#settings">${ICON("gear")}설정에서 보기</a></header>
          <div class="b-acct" id="todayAcct"></div></section>` : ""}
        <section class="mats" id="mats" aria-label="내 자료"></section>
      </section>
      <aside class="t-rail" aria-label="오늘 수업과 마감">
        <section class="card r-classes" data-lms-region="classes"><header class="card-h"><h3 class="sec">오늘 수업</h3><span class="mono dim">${live ? "시간표 기준" : "09–17"}</span></header><div class="dayline${live ? " live" : ""}" id="dayline"></div></section>
        <section class="card r-due" id="rDue" data-lms-region="deadlines"></section>
        <a class="card r-cont" href="#board" id="rCont"></a>
        <section class="card r-receipt" id="rReceipt"></section>
      </aside>
    </div>
    <svg class="conn-layer" id="connLayer" aria-hidden="true"></svg>
    <button class="conn-pill" type="button" id="connPill" hidden></button>`;
}

export function initToday(app: AppB): ViewMod & { morningDrop(): void; handoffEntrance(): void } {
  const { ctx, life } = app, m = () => app.m();
  const view = must("#v-today"), live = isLive(m());
  view.innerHTML = todayHTML(live);
  const S = { cur: 0, sel: new Set<string>(), filter: null as string | null, open: new Map<string, boolean>(), fleet: false };
  let lastUndo: (() => void) | null = null, phase = m().run.handoff.phase, lastChecks: number[] = [];

  // ---------- render ----------
  const sorted = (vm: ViewModel) => [...vm.courses].sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]);
  function heroHTML(vm: ViewModel) {
    if (vm.loading) return `<span class="hw">07:30 수집 중</span>`;
    if (vm.review === "error") return `<span class="hw">수집이 멈췄어요</span>`;
    if (vm.run.stale) return `<span class="hw">새로 온 것</span> <span class="hw">모름</span>`;
    return `<span class="hw">새로 온</span> <span class="ticker big" id="newTicker"></span><span class="hw">건,</span> <span class="hw">휴강</span> <span class="ticker big" id="offTicker"></span>`;
  }
  /** Live hero: what is known (the timetable's course count, the collection verdict) and, in the same voice, what is
   *  not — new items read 모름, never a 0 or a 'done'. */
  function liveIdent(vm: ViewModel) {
    // The big figure is what is measured: a stored round's collected/total (preview's own fraction), else the
    // timetable's course count ('empty' = a stored timetable with no course), else — with 시간표 모름.
    const r = vm.run, av = vm.availability.courses, round = liveRound(r);
    const n = av.state === "ok" ? vm.courses.length : av.state === "empty" ? 0 : null;
    const cap = round ? `${round.before ? "이전 수집 결과 · " : ""}과목 수집 · 새 항목 모름` : n === null ? "시간표 모름" : n ? "시간표 과목 · 새 항목 모름" : "시간표 과목 없음";
    must("#ident").innerHTML = `<div class="ident-l">
        <p class="kicker"><span>오늘</span><span class="mono">${esc(vm.clock.dateLabel)} · ${esc(r.label)}</span></p>
        <h1 class="t-hero" id="hero">${vm.loading ? `<span class="hw">확인하고</span> <span class="hw">있어요</span>` : esc(studentInboxLabel(vm))}</h1>
        <p class="ident-sub"><span class="miss">${esc(r.summary)}</span></p></div>
      <div class="ident-r${round?.before ? " before" : ""}" aria-label="시간표와 수집 상태"><div class="frac"><span class="ticker xl" id="okTicker"></span>${round ? `<span class="fr-sl">/</span><span class="xl-d">${round.total}</span>` : ""}</div>
        <div class="frac-cap"><b id="verdict">${esc(round?.before ? r.label : r.verdict)}</b><span>${cap}</span></div></div>`;
    setTicker($("#okTicker"), round ? String(round.done) : n === null ? "—" : String(n), false);
  }
  function renderIdent(vm: ViewModel) {
    if (live) { liveIdent(vm); return; }
    const r = vm.run;
    must("#ident").innerHTML = `<div class="ident-l">
        <p class="kicker"><span>오늘의 드롭</span><span class="mono">${esc(r.label)} · run <b class="runid" id="runId">${esc(r.id)}</b></span></p>
        <h1 class="t-hero" id="hero">${heroHTML(vm)}</h1>
        <p class="ident-sub">${vm.run.stale || vm.loading || vm.review === "error" ? "" : "에이전트가 본문을 읽고 판정했어요. "}<span class="miss">${esc(r.summary)}</span></p></div>
      <div class="ident-r" aria-label="수집 결과"><div class="frac"><span class="ticker xl" id="okTicker"></span><span class="fr-sl">/</span><span class="xl-d">${r.total}</span></div>
        <div class="frac-cap"><b id="verdict">${esc(r.verdict)}</b><span>과목 수집 · ${esc(r.duration)} · US${esc(r.cost)}</span></div></div>`;
    tickers(vm, false);
  }
  function tickers(vm: ViewModel, animated: boolean) {
    const all = vm.inboxTotal, off = Math.min(all, vm.board.tray.filter(t => t.item.kind === "휴강").length);
    setTicker($("#newTicker"), String(all), animated); setTicker($("#offTicker"), String(off), animated); setTicker($("#okTicker"), String(vm.run.collected), animated);
  }
  function renderNeeds(vm: ViewModel) {
    const card = must("#needs"), n = vm.needs[0];
    if (live && vm.availability.needs.state === "loading") { // checking the account: say so, offer nothing to do yet
      card.hidden = false; card.dataset.kind = "verify";
      card.innerHTML = `<span class="needs-rule" aria-hidden="true"></span><div class="needs-main"><div class="needs-top"><span class="needs-chip" id="needsChip">확인 중</span><span class="needs-trail mono">학생 계정</span></div>
        <h2 class="needs-title">${esc(vm.availability.needs.reason)}</h2><p class="needs-why">서버가 답하기 전에는 아무것도 추측해서 보여주지 않아요</p></div>`;
      return;
    }
    if (!n) { card.hidden = true; return; }
    card.hidden = false;
    const ph = vm.run.handoff.phase, login = n.key === "login";
    card.dataset.kind = login ? (ph === "verifying" ? "verify" : "login") : n.key;
    const courseLabel = n.courseIds.length > 1 ? `${n.courseIds.length}과목` : cname(app, n.courseIds[0] ?? "");
    const collapsed = card.classList.contains("collapsed");
    card.innerHTML = `<span class="needs-rule" aria-hidden="true"></span>
      <div class="needs-main"><div class="needs-top" data-short="${esc(n.title)}"><span class="needs-chip" id="needsChip">${login && ph === "verifying" ? "확인 중" : esc(n.chip)}</span>
        <span class="needs-course">${n.courseIds.length === 1 ? sw(app, n.courseIds[0]!) : ""}<span>${esc(courseLabel)}</span></span><span class="needs-trail mono">${esc(n.meta)}</span>${vm.needs.length > 1 ? `<button class="needs-more-m" type="button" data-act="needs-queue" aria-label="확인할 것 ${vm.needs.length - 1}개 더 보기">+${vm.needs.length - 1}</button>` : ""}</div>
        <h2 class="needs-title">${esc(n.title)}</h2><p class="needs-why">${esc(n.why)} <span class="dim">· ${esc(n.consequence)}</span></p></div>
      ${login && n.wait ? `<div class="needs-wait"><span class="ticker wait-t" id="waitTicker"></span><small>${esc(vm.run.handoff.since)}부터 대기</small></div>` : ""}
      <div class="needs-act"><button class="btn plate go" type="button" data-need="${n.id}" ${login && ph === "verifying" ? "disabled" : ""}>${login && ph === "verifying" ? "서버가 확인 중…" : esc(n.primary)} ${ICON("arrow")}</button>
        <button class="btn quiet needs-q" type="button" data-act="needs-queue">${vm.needs.length > 1 ? `+${vm.needs.length - 1} 확인할 것` : "대기열 보기"}</button></div>
      <button class="icon-btn needs-collapse" type="button" data-tact="needs-collapse" aria-label="${collapsed ? "펼치기" : "접기"}" aria-expanded="${!collapsed}">${ICON("chevu")}</button>`;
    if (n.wait) setTicker($("#waitTicker"), n.wait, false);
  }
  function chipMeta(c: CourseView) {
    // live: no notice is read, so a course — collected or not — has 새 항목 모름 under its own detail (the round's fault)
    if (live) { const why = liveWhy(c); return `${why ? `<span class="why">${esc(why)}</span>` : ""}<span class="unk">새 항목 모름</span>`; }
    if (c.status === "collected") return c.newCount == null ? "새 항목 모름" : c.newCount ? `<b>+${c.newCount}</b> 새 항목` : "새 항목 0";
    const t = c.status === "awaiting-auth" ? "로그인에서 멈춤" : c.caption;
    return /모름$/.test(t) ? `<span class="why">${esc(t.replace(/\s*·?\s*모름$/, ""))}</span><span class="unk">· 모름</span>` : `<span class="why">${esc(t)}</span>`;
  }
  const chipHTML = (c: CourseView) => `<button class="cchip${c.tone === "need" ? " need" : ""}${live ? " live" : ""}${S.filter === c.id ? " pressed" : ""}" type="button" data-course="${c.id}" data-lms-item aria-label="${esc(c.name)} ${esc(c.statusWord)}"${live ? ` title="${esc(c.caption)}"` : ""}>
      <span class="cc-name">${sw(app, c.id)}<span>${esc(c.name)}</span></span>${statusHTML(c)}<span class="cc-meta">${chipMeta(c)}</span>${pipeHTML(c)}</button>`;
  function renderStrip(vm: ViewModel) {
    const av = vm.availability.courses, round = live ? liveRound(vm.run) : null;
    must("#strip").innerHTML = live && av.state !== "ok" ? unavailHTML(av.reason, "strip-unavail") : sorted(vm).map(chipHTML).join("");
    must("#stripVerdict").textContent = live ? `${vm.run.verdict}${round ? ` · ${vm.run.ratio}` : ""}` : `${vm.run.label} · ${vm.run.verdict} ${vm.run.ratio}`;
    must("#stripSub").textContent = live ? (av.state === "ok" ? `시간표 ${vm.courses.length}과목 · 새 항목은 모름` : av.state === "empty" ? "시간표 과목 없음" : "시간표 모름") : `${vm.courses.length}과목 · 필요해요 먼저`;
  }
  const visible = (vm: ViewModel) => vm.inbox.filter(x => !S.filter || x.courseId === S.filter);
  function rowHTML(it: InboxItemView, i: number) {
    const s = it.source, open = S.open.get(it.id) ?? i < 2, video = s.kind === "video";
    const label = it.kind === "휴강" ? `<span class="tape" aria-label="휴강"><b>휴강</b><i class="mono">${esc(it.time)}</i></span>`
      : `<span class="kind ${KIND_CLS[it.kind] ?? ""}">${video ? ICON("play") : ""}${esc(it.kind)}${it.dday ? ` ${esc(it.dday)}` : ""}</span>`;
    const tc = s.timecode ? `<button class="tc" type="button" data-seek="${it.courseId}" title="강의 영상 ${esc(s.timecode)}부터">${ICON("play")}${esc(s.timecode)}</button>` : "";
    const cta = it.action ? `<button class="btn quiet sm r-cta" type="button" data-cta="${it.id}">${esc(it.action.label)}</button>` : "";
    return `<article class="row${it.fresh ? " fresh" : ""}${it.stale ? " stale" : ""}" role="option" data-id="${it.id}" data-key="${it.id}" data-course="${it.courseId}" aria-selected="false" tabindex="-1">
      <span class="swipe-bg" aria-hidden="true"><span>보드에 저장 →</span><span>← 봤어요</span></span>
      <div class="r-l"><span class="r-course">${sw(app, it.courseId)}${esc(cname(app, it.courseId))}</span>${label}${it.fresh ? `<span class="new-chip">방금 · 재개 후</span>` : ""}</div>
      <div class="r-m"><h3 class="r-title">${esc(it.title)}</h3>
        <p class="r-sum"><span class="derived" title="에이전트가 쓴 한 줄 · 근거 ${esc(s.chip)}">${ICON("agent")}파생</span><span>${esc(it.summary)}</span></p>
        ${open ? `<div class="r-body">${evidenceHTML(s)}<div class="judge"><button class="orig" type="button" data-src="${s.id}">원문</button><b>${esc(it.why ?? s.note ?? (video ? "공지엔 없음 · 영상에서만" : "본문에서 판정"))}</b>${tc}</div></div>` : ""}
        <div class="src"><button class="src-l" type="button" data-src="${s.id}">원문 · ${esc(s.label)}</button>${it.stale ? `<span class="warn-s">어제 수집 기준</span>` : `<span class="ok">${ICON("check")}${video ? "전사 확인" : "본문 확인"}</span>`}${cta}</div></div>
      <div class="r-act"><button type="button" data-do="board" title="보드에 (B)">${ICON("board")}보드에<kbd>B</kbd></button><button type="button" data-do="note" title="노트에 (N)">${ICON("notes")}노트에<kbd>N</kbd></button>
        ${it.kind === "영상에서만" || it.kind === "마감" ? `<button type="button" data-do="cal" title="캘린더 (C)">${ICON("cal")}<kbd>C</kbd></button>` : ""}<button type="button" data-do="seen" title="봤어요 (⌫)">${ICON("check")}<kbd>⌫</kbd></button></div>
    </article>`;
  }
  /** Live originals use their own reader, without the preview's inferred summaries or triage controls. */
  function liveRows(vm: ViewModel) {
    const rows = must("#rows"), doneEl = must("#doneState");
    rows.innerHTML = ""; rows.hidden = true;
    must("#inboxCount").textContent = studentInboxLabel(vm);
    doneEl.hidden = false;
    doneEl.innerHTML = studentInboxHtml(vm);
    renderUnknown(vm);
  }
  function renderRows(vm: ViewModel) {
    if (live) { liveRows(vm); return; }
    const items = visible(vm), left = vm.inbox.length, rows = must("#rows");
    rows.innerHTML = vm.loading ? `<p class="loading-row dim">${esc(vm.run.summary)}</p>` : items.map(rowHTML).join("");
    must("#inboxCount").textContent = S.filter ? `${cname(app, S.filter)} · ${items.length}건 · 필터 해제는 칩을 다시 눌러요` : vm.run.stale ? `${left}건 · 어제 수집 기준` : `${left}건 · ${vm.run.label} 기준`;
    const doneEl = must("#doneState");
    doneEl.hidden = left > 0 || vm.loading;
    rows.hidden = (left === 0 && !vm.loading);
    if (!doneEl.hidden) {
      const nx = vm.classes.filter(c => c.state !== "cancelled" && c.start > hours(vm.clock.time))[0];
      const handled = vm.board.tray.length > 0 && vm.review !== "empty";
      doneEl.innerHTML = `<p class="done-k mono">${esc(vm.clock.time)} · 오늘 분류 끝</p><h2 class="done-h">${vm.review === "empty" ? "새로 온 게 없어요." : "오늘 끝."}</h2>
        <p class="done-p">${vm.review === "empty" ? `${vm.courses.length}과목 본문까지 확인했고 바뀐 게 없어요. ` : "새로 온 건 다 봤어요. "}${nx ? `다음은 <b>${hm(nx.start)} ${esc(nx.title)}</b>예요.` : ""}</p>
        <div class="done-act"><a class="btn plate" href="#board">${esc(vm.board.title)} 보드 이어서 ${ICON("arrow")}</a>${handled ? `<button class="btn quiet" type="button" data-tact="restore-inbox">처리한 것 되돌리기</button>` : ""}</div>`;
    }
    S.cur = clamp(S.cur, 0, Math.max(0, items.length - 1));
    markCur(false);
    renderUnknown(vm);
  }
  function renderUnknown(vm: ViewModel) {
    const rows = vm.courses.map(c => {
      if (live) {
        // live recovery lives in 설정 (core: every live need targets settings), so the row's button says where it goes
        const why = liveWhy(c), fix = c.status === "failed" ? `${ICON("retry")}설정에서 다시 수집` : c.status === "awaiting-auth" ? `${ICON("lock")}설정에서 로그인 확인` : "";
        return `<div class="unk-row" data-course="${c.id}" data-key="u-${c.id}">${sw(app, c.id)}<b>${esc(c.name)}</b><span>${esc(c.statusWord)}${why ? ` · ${esc(why)}` : ""} — 새 항목은 0건이 아니라 <em>모름</em></span>${fix ? `<button class="btn quiet sm" type="button" data-go="settings">${fix}</button>` : ""}</div>`;
      }
      if (c.status === "awaiting-auth") return `<div class="unk-row" data-course="${c.id}" data-key="u-${c.id}">${sw(app, c.id)}<b>${esc(c.name)}</b><span>인증 대기라 오늘 것은 아직 몰라요 — 0건이 아니라 <em>모름</em></span></div>`;
      if (c.status === "failed") return `<div class="unk-row" data-course="${c.id}" data-key="u-${c.id}">${sw(app, c.id)}<b>${esc(c.name)}</b><span>${esc(c.caption)} — 0건이 아니라 <em>모름</em></span><button class="btn quiet sm" type="button" data-retry="${c.id}">${ICON("retry")}이 과목만 다시</button></div>`;
      if (c.status === "collecting" || c.status === "verifying") return `<div class="unk-row" data-course="${c.id}" data-key="u-${c.id}">${sw(app, c.id)}<b>${esc(c.name)}</b><span><i class="spin"></i>${esc(c.caption)}</span></div>`;
      if (c.status === "collected" && c.newCount === 0) return `<div class="unk-row" data-course="${c.id}" data-key="u-${c.id}">${sw(app, c.id)}<b>${esc(c.name)}</b><span>본문까지 확인했고 바뀐 것 없음 — 0건</span></div>`;
      return "";
    }).join("");
    const el = must("#unknown");
    el.innerHTML = rows; el.hidden = !rows || vm.loading;
  }
  function matLine(mv: MaterialView) {
    const d = mv.analysis.dates[0], body = mv.material.body;
    if (!d) return `<span class="dim">날짜를 찾지 못했어요 · 읽기 단위 ${mv.analysis.units.length}</span>`;
    const ls = body.lastIndexOf("\n", d.start - 1) + 1, nl = body.indexOf("\n", d.end), le = nl < 0 ? body.length : nl;
    return `${esc(body.slice(ls, d.start))}<mark>${esc(body.slice(d.start, d.end))}</mark>${esc(body.slice(d.end, le))}`;
  }
  function renderMats(vm: ViewModel) {
    const host = must("#mats"), list = vm.materials.slice(0, 4);
    host.innerHTML = `<header class="sec-head"><h2 class="sec">내 자료</h2><span class="mono dim">${vm.materials.length}개 · 이 브라우저에만 저장</span><span class="grow"></span>
        <button class="btn quiet sm" type="button" data-act="mat-add">${ICON("plus")}자료 추가</button>${vm.materials.length ? `<button class="btn quiet sm" type="button" data-act="mat-lib">자료함</button>` : ""}</header>
      ${list.length ? list.map(mv => {
        const d = mv.analysis.dates[0], read = mv.read.length, total = mv.analysis.units.length;
        return `<article class="mat-row" data-mat="${esc(mv.id)}"><div class="r-l"><span class="r-course"><i class="sw" style="--c:var(--lime)"></i>${esc(mv.material.course)}</span><span class="kind">${mv.material.kind === "notice" ? "공지" : "강의노트"}</span>${mv.unsaved ? `<span class="warn-s">저장 안 됨</span>` : ""}</div>
          <div class="r-m"><h3 class="r-title">${esc(mv.material.title)}</h3>
            <div class="r-body">${matLine(mv)}<div class="judge"><button class="orig" type="button" data-mat-src="${esc(mv.id)}" ${d ? `data-start="${d.start}" data-end="${d.end}"` : ""}>원문</button><b>${d ? (d.needsReview ? `확인 필요 · ${esc(d.reason ?? "")}` : `${esc(d.date ?? "")}${d.time ? " " + esc(d.time) : ""} · 원문에서 읽음`) : "날짜 없음"}</b>${d?.needsReview ? `<span class="lms-badge lms-badge--review">확인 필요</span>` : ""}</div></div>
            <div class="src"><span>읽음 ${read}/${total} · 날짜 ${mv.analysis.dates.length}</span><span class="grow"></span><button class="btn quiet sm" type="button" data-go-mat="${esc(mv.id)}">${ICON("notes")}노트에서 읽기</button><button class="btn quiet sm" type="button" data-open-mat="${esc(mv.id)}">자료함</button></div></div></article>`;
      }).join("") : `<p class="mats-empty dim">공지나 강의노트를 붙여넣으면 날짜 후보와 읽기 단위를 만들어요. 원문 줄은 그대로 남겨요.</p>`}`;
  }
  /** Live 오늘 수업: today's meetings by period wording (the timetable has no clock times), and why there is no dayline. */
  function liveDayline(vm: ViewModel) {
    const av = vm.availability.classes;
    if (vm.availability.courses.state !== "ok") { must("#dayline").innerHTML = unavailHTML(av.reason); return; }
    const today = vm.courses.flatMap(c => c.meetings.filter(x => x.day === vm.clock.dayIndex).map(x => ({ c, x })))
      .sort((a, b) => (parseInt(a.x.period, 10) || 99) - (parseInt(b.x.period, 10) || 99));
    must("#dayline").innerHTML = (today.length ? `<ul class="t-meet">${today.map(({ c, x }) => `<li><a href="#courses/${esc(c.id)}">${sw(app, c.id)}<b class="mono">${esc(x.period)}</b><span>${esc(c.name)}</span>${c.room ? `<small>${esc(c.room)}</small>` : ""}</a></li>`).join("")}</ul>`
      : `<p class="t-meet-none">시간표상 오늘(${esc(vm.clock.dateLabel.slice(-1))}) 수업이 없어요</p>`) + unavailHTML(av.reason, "t-foot");
  }
  function renderDayline(vm: ViewModel) {
    if (live) { liveDayline(vm); return; }
    const H0 = 9, H1 = 17, PX = 288 / (H1 - H0), y = (h: number) => (h - H0) * PX;
    let out = "";
    for (let h = H0; h <= H1; h++) out += `<span class="hr" style="top:${y(h)}px">${String(h).padStart(2, "0")}</span>${h > H0 && h < H1 ? `<span class="tick" style="top:${y(h)}px"></span>` : ""}`;
    for (const c of vm.classes) {
      const cls = c.state === "cancelled" ? " off" : c.state === "unknown" ? " auth" : "";
      out += `<div class="dl-ev${cls}" style="top:${y(c.start)}px;height:${y(c.end) - y(c.start) - 3}px;--ev-c:${cvar(app, c.courseId)};--ev-bg:var(--${app.m().courses.find(x => x.id === c.courseId)?.swatch ?? "card"})" ${c.sourceId ? `data-src="${c.sourceId}" role="button" tabindex="0"` : ""}>
        <span class="t">${esc(c.title)}</span><small>${esc(c.note)}</small>${c.state === "cancelled" ? `<span class="kind off">휴강</span>` : c.state === "unknown" ? `<span class="status auth">${ICON("lock")}확인 전</span>` : ""}</div>`;
    }
    const now = hours(vm.clock.time);
    if (now >= H0 && now <= H1) out += `<div class="dl-now" style="top:${y(now)}px"><b>${esc(vm.clock.time)}</b></div>`;
    must("#dayline").innerHTML = out;
  }
  function liveRail(vm: ViewModel) {
    const av = vm.availability, b = vm.board;
    must("#rDue").innerHTML = `<header class="card-h"><h3 class="sec">날짜 후보</h3><span class="mono dim">${esc(vm.clock.stamp)}</span></header><lms-course-dates></lms-course-dates>`;
    must("#rCont").innerHTML = `<div class="mini-board" aria-hidden="true"><i></i><i></i><i></i><b></b><span></span></div><div class="cont-t"><span class="sec-s">이어서 하기</span><b>${esc(b.title)}</b><small>${esc(b.subtitle)} · 카드 ${b.items.filter(i => i.type !== "text").length}</small></div>${ICON("arrow").replace("<svg", '<svg class="go-ico"')}`;
    // with a stored round: one dot per timetable course in its round tone (outline = 로그인 확인 필요, dashed = 결과 모름)
    const round = liveRound(vm.run), dot = (c: CourseView) => c.tone === "need" ? "need" : c.tone === "fail" ? "fail" : c.tone === "ok" ? "" : "unk";
    must("#rReceipt").innerHTML = `<header class="card-h"><h3 class="sec">수집 기록</h3><span class="mono dim">${esc(vm.run.verdict)}</span></header>
      ${round ? `<div class="ci-chip receipt-chip"><span class="ci-dots">${vm.courses.map(c => `<b class="${dot(c)}" title="${esc(c.name)} · ${esc(c.statusWord)}"></b>`).join("")}</span><span class="${round.before ? "" : "plus"}">${esc(vm.run.ratio)} 수집</span><span class="minus">새 항목 모름</span></div>` : ""}
      ${av.run.reason ? unavailHTML(av.run.reason) : ""}${av.usage.state === "ok" ? `<p>${esc(av.usage.reason)}</p>` : unavailHTML(av.usage.reason)}`;
  }
  function renderRail(vm: ViewModel) {
    if (live) { liveRail(vm); return; }
    const lit = vm.deadlines.find(d => d.dday === "D-1") ?? vm.deadlines[0], rest = vm.deadlines.filter(d => d !== lit);
    const left = vm.todos.filter(t => !t.done).length;
    must("#rDue").innerHTML = `<header class="card-h"><h3 class="sec">마감</h3><span class="mono dim">${esc(vm.clock.stamp)} 기준</span></header>
      ${lit ? `<div class="due-lit"><span class="lit-num">${esc(lit.dday)}</span><div class="due-lit-t"><b>${esc(lit.title)}</b><span>${esc(cname(app, lit.courseId))} · <span class="mono">${esc(lit.when)}</span></span><span class="sub">제출은 LMS에서 직접 해요</span></div></div>` : ""}
      <ul class="due-list">${rest.map(d => `<li><span class="d mono">${esc(d.dday)}</span><span class="t">${esc(d.title)} <small>${esc(cname(app, d.courseId))} · ${esc(d.when)}${d.stale && d.staleNote ? ` · ${esc(d.staleNote)}` : ""}</small></span></li>`).join("")}</ul>
      <div class="mine"><div class="mine-h"><span class="sec-s">내가 정한 것</span><span class="mono dim">${left}</span></div>
        ${vm.todos.map(t => `<label class="todo${t.done ? " done" : ""}"><input type="checkbox" data-todo="${t.id}" ${t.done ? "checked" : ""}><span class="box" aria-hidden="true">${ICON("check")}</span><span class="tt">${esc(t.text)}</span><span class="mono dim">${esc(cname(app, t.courseId)).slice(0, 4)}</span></label>`).join("")}</div>`;
    const b = vm.board;
    must("#rCont").innerHTML = `<div class="mini-board" aria-hidden="true"><i></i><i></i><i></i><b></b><span></span></div><div class="cont-t"><span class="sec-s">이어서 하기</span><b>${esc(b.title)}</b><small>${esc(b.subtitle)} · 카드 ${b.items.filter(i => i.type !== "text").length}${vm.proposals.some(p => p.kind.startsWith("board")) ? " · 제안 대기" : ""}</small></div>${ICON("arrow").replace("<svg", '<svg class="go-ico"')}`;
    const tone = (c: CourseView) => c.tone === "need" ? "need" : c.tone === "fail" ? "fail" : "";
    must("#rReceipt").innerHTML = `<header class="card-h"><h3 class="sec">수집 영수증</h3><span class="mono dim">run ${esc(vm.run.id)}</span></header>
      <div class="ci-chip receipt-chip"><span class="ci-dots">${vm.courses.map(c => `<b class="${tone(c)}" title="${esc(c.name)}"></b>`).join("")}</span><span class="plus">+${vm.inboxTotal}</span><span class="minus">모름 ${vm.run.unknown.length}</span><span class="mono">US${esc(vm.run.cost)}</span></div>
      <dl class="rc">${vm.usage.parts.map(p => `<dt>${esc(p.label)}</dt><dd class="mono">US$${esc(p.amount)}</dd>`).join("")}<dt>수집 창</dt><dd class="mono">${esc(vm.run.window)}</dd></dl>`;
  }
  /** Every part of 오늘 that reads the model, in one list: onChange's row FLIP wraps this same list, so an answer that
   *  lands after the first paint (live: the overview after the connection) reaches every card (audit r2: the FLIP branch
   *  kept its own shorter list and the 오늘 수업 card stayed on '시간표를 확인하고 있어요'). */
  function renderView(vm: ViewModel) {
    renderIdent(vm); renderNeeds(vm); renderStrip(vm); renderRows(vm); renderMats(vm); renderDayline(vm); renderRail(vm);
  }
  function renderAll() {
    const vm = m();
    renderView(vm);
    if (S.fleet) renderFleet(vm, false);
  }

  // ---------- connector: strip chip → its rows (critique 4; MOTION V1) ----------
  let connFor: string | null = null;
  const conn = must<SVGSVGElement & HTMLElement>("#connLayer"), pill = must("#connPill");
  function rel(el: Element) { const a = el.getBoundingClientRect(), b = view.getBoundingClientRect(); return { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height, b: a.bottom - b.top, top: a.top }; }
  function clearConn(instant = false) {
    connFor = null; pill.hidden = true;
    $("#strip")?.classList.remove("dim"); $("#rows")?.classList.remove("dim");
    $$(".cchip.hl, .row.hl, .unk-row.hl").forEach(e => e.classList.remove("hl"));
    $$<SVGElement & HTMLElement>("path.hover, circle.hover", conn).forEach(p => { if (instant || reduced()) p.remove(); else anim(p, [{ opacity: 1 }, { opacity: 0 }], { dur: 80, ease: "linear" }).finished.then(() => p.remove(), () => p.remove()); });
  }
  function targetsFor(id: string) {
    const needs = $("#needs"), n = m().needs[0];
    if (needs && !needs.hidden && n?.courseIds.includes(id) && n.key === "login") return { kind: "needs", els: [needs] };
    const rows = $$(`#rows .row[data-course="${id}"]`);
    if (rows.length) return { kind: "rows", els: rows };
    const unk = $(`.unk-row[data-course="${id}"]`);
    return unk ? { kind: "unk", els: [unk] } : { kind: "none", els: [] as HTMLElement[] };
  }
  function drawConn(id: string) {
    if (connFor === id || app.view !== "today") return;
    clearConn(true); connFor = id;
    const chip = $(`.cchip[data-course="${id}"]`), t = targetsFor(id);
    if (!chip || !t.els.length) return;
    chip.classList.add("hl"); must("#strip").classList.add("dim");
    const c = rel(chip), cx = c.x + c.w / 2, vh = innerHeight;
    if (t.kind === "needs") {
      const n = rel(t.els[0]!);
      draw(svgEl("path", { d: roundedPath([[cx, c.y - 2], [cx, n.b + 4]], 8), class: "hover" }, conn), { dur: 240 });
      svgEl("circle", { cx, cy: n.b + 4, r: 3, class: "hover" }, conn);
      return;
    }
    must("#rows").classList.add("dim"); t.els.forEach(e => e.classList.add("hl"));
    const railX = rel(must("#rows")).x - 18, y1 = c.b + 16;
    let hidden = 0, shown = 0;
    t.els.forEach((el, i) => {
      const r = rel(el), ty = r.y + 30;
      if (r.top + 30 > vh - 48) { hidden++; return; }
      shown++;
      draw(svgEl("path", { d: roundedPath([[cx, c.b + 2], [cx, y1], [railX, y1], [railX, ty], [r.x + 4, ty]], 10), class: "hover" }, conn), { dur: 240, delay: i * 30 });
      svgEl("circle", { cx: r.x + 4, cy: ty, r: 3, class: "hover" }, conn);
    });
    if (hidden) {
      const yv = vh - 56, vb = view.getBoundingClientRect();
      draw(svgEl("path", { d: roundedPath([[cx, c.b + 2], [cx, y1], [railX, y1], [railX, yv - vb.top]], 10), class: "hover" }, conn), { dur: 240 });
      pill.textContent = `↓ ${hidden}건${shown ? " 더" : ""}`; pill.hidden = false;
      pill.style.left = vb.left + railX + 26 + "px"; pill.style.top = yv + "px";
      pill.onclick = () => { t.els.find(e => e.getBoundingClientRect().top + 30 > vh - 48)?.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" }); clearConn(); };
      enter(pill, { y: 6, dur: 180 });
    }
  }
  /** M6 resting connector: the waiting course's chip → the needs card, at 35%. */
  function restLine(drawIt = false) {
    $$("path.rest, circle.rest", conn).forEach(p => p.remove());
    const needs = $("#needs"), n = m().needs[0];
    if (!needs || needs.hidden || !n || n.key !== "login" || n.courseIds.length !== 1 || app.view !== "today" || innerWidth <= 760 || S.fleet) return;
    const chip = $(`.cchip[data-course="${n.courseIds[0]}"]`);
    if (!chip) return;
    const c = rel(chip), nn = rel(needs), cx = c.x + c.w / 2;
    const p = svgEl("path", { d: roundedPath([[cx, c.y - 2], [cx, nn.b + 3]], 8), class: "rest" }, conn);
    (p as SVGElement & HTMLElement).style.opacity = ".35";
    (svgEl("circle", { cx, cy: nn.b + 3, r: 2.5, class: "rest" }, conn) as SVGElement & HTMLElement).style.opacity = ".35";
    if (drawIt) draw(p, { dur: 320 });
  }
  const strip = must("#strip");
  life.on(strip, "pointerover", e => { const ch = closest<HTMLElement>(e, ".cchip"); if (ch && (e as PointerEvent).pointerType !== "touch") drawConn(ch.dataset.course ?? ""); });
  life.on(strip, "pointerleave", () => clearConn());
  life.on(strip, "focusin", e => { const ch = closest<HTMLElement>(e, ".cchip"); if (ch) drawConn(ch.dataset.course ?? ""); });
  life.on(strip, "focusout", () => clearConn());
  life.on(strip, "click", e => {
    const ch = closest<HTMLElement>(e, ".cchip"), id = ch?.dataset.course;
    if (!ch || !id) return;
    const c = m().courses.find(x => x.id === id);
    if (live) { app.go("courses", id); return; } // live: no inbox rows to filter; the chip opens that course
    if (c?.status === "awaiting-auth") { app.openTakeover(ch); return; }
    S.filter = S.filter === id ? null : id; clearConn(true);
    flipKeyed(must("#rows"), ".row", "data-key", () => renderRows(m()));
    $$(".cchip").forEach(x => x.classList.toggle("pressed", x.dataset.course === S.filter));
  });
  life.on(window, "resize", () => restLine(), { passive: true });

  // ---------- inbox verbs (J/K, X, B/N/C/E/⌫), fly to destination, swipe ----------
  function markCur(scroll = true) {
    const rows = $$("#rows .row"), focused = document.activeElement === $("#rows");
    rows.forEach((r, i) => { r.classList.toggle("cur", i === S.cur && focused); r.classList.toggle("sel", S.sel.has(r.dataset.id ?? "")); r.setAttribute("aria-selected", String(i === S.cur)); });
    if (scroll) rows[S.cur]?.scrollIntoView({ block: "nearest" });
  }
  type Verb = "board" | "note" | "cal" | "seen";
  const DEST = { board: "보드에 올렸어요", note: "강의 노트에 원문 줄과 함께 붙였어요", seen: "봤어요로 넘겼어요" };
  function act(ids: string[], what: Verb) {
    const rows = ids.map(id => $(`#rows .row[data-id="${id}"]`)).filter((r): r is HTMLElement => !!r);
    if (!rows.length) return;
    if (what === "cal") {
      // no state changes here (core has no inbox → calendar action), so nothing flies and no nav count is bumped:
      // 캘린더 opens on the matching date candidate, where the student decides the date
      const it = m().inbox.find(x => x.id === ids[0]), cand = m().candidates.find(c => c.sourceId === it?.source.id && !c.confirmed);
      app.focusCand = cand?.id ?? null;
      anim(rows[0], [{ transform: "none" }, { transform: "translateX(6px)" }, { transform: "none" }], { dur: 200 });
      life.timeout(() => app.go("calendar"), reduced() ? 0 : 180);
      return;
    }
    rows.forEach((row, i) => {
      if (what === "seen") anim(row, [{ transform: "none", opacity: 1 }, { transform: "translateX(-24px)", opacity: 0 }], { dur: 200 });
      else { anim(row, [{ opacity: 1 }, { opacity: 0 }], { dur: 120, ease: "linear" }); app.fly(row, what === "board" ? "board" : "notes", i); }
    });
    life.timeout(() => {
      const undo: (() => void)[] = [];
      flipKeyed(must("#rows"), ".row", "data-key", () => {
        for (const id of ids) {
          if (what === "board") { const card = ctx.actions.inbox.sendToBoard(id); undo.push(() => { if (card) ctx.actions.board.apply({ op: "remove", ids: [card] }); ctx.actions.inbox.restore(id); }); }
          else if (what === "note") { const note = ctx.actions.inbox.sendToNote(id); undo.push(() => { if (note) ctx.actions.notes.apply({ op: "remove", noteId: note, blockId: "clip-" + id }); ctx.actions.inbox.restore(id); }); }
          else { ctx.actions.inbox.markSeen(id); undo.push(() => ctx.actions.inbox.restore(id)); }
        }
      }, { stagger: 20 });
      S.sel.clear();
      const run = () => { flipKeyed(must("#rows"), ".row", "data-key", () => undo.forEach(f => f())); lastUndo = null; };
      lastUndo = run;
      undoToast(`${ids.length > 1 ? ids.length + "건을 " : ""}${what === "board" ? `보드 ‘${esc(m().board.title)}’에 올렸어요` : DEST[what]}`, run, { key: "⌘Z" });
      if (!m().inbox.length && !S.filter) caretWipe($(".done-h"), { dur: 600, delay: 120 });
    }, reduced() ? 0 : 200);
  }
  const rowsEl = must("#rows");
  life.on(rowsEl, "focus", () => markCur(false));
  life.on(rowsEl, "blur", () => markCur(false));
  life.on(view, "click", e => {
    const t = e.target as Element;
    const src = closest<HTMLElement>(e, "[data-src]");
    if (src?.dataset.src) { ctx.actions.openSource({ sourceId: src.dataset.src }); return; }
    const ms = closest<HTMLElement>(e, "[data-mat-src]");
    if (ms) { ctx.actions.openSource({ materialId: ms.dataset.matSrc ?? "", ...(ms.dataset.start ? { start: Number(ms.dataset.start), end: Number(ms.dataset.end) } : {}) }); return; }
    const gm = closest<HTMLElement>(e, "[data-go-mat]");
    if (gm) { app.go("notes", "mat-" + gm.dataset.goMat); return; }
    const om = closest<HTMLElement>(e, "[data-open-mat]");
    if (om) { ctx.actions.materials.open(om.dataset.openMat ?? ""); return; }
    const rt = closest<HTMLElement>(e, "[data-retry]");
    if (rt) { app.retry(rt.dataset.retry ?? ""); return; }
    const ta = closest<HTMLElement>(e, "[data-tact]");
    if (ta) { tact(ta.dataset.tact ?? ""); return; }
    const row = t.closest<HTMLElement>(".row");
    if (!row) return;
    const id = row.dataset.id ?? "";
    const b = closest<HTMLElement>(e, "[data-do]");
    if (b) { act([id], b.dataset.do as Verb); return; }
    const seek = closest<HTMLElement>(e, "[data-seek]");
    if (seek) { app.go("courses", seek.dataset.seek ?? null); return; }
    const cta = closest<HTMLElement>(e, "[data-cta]");
    if (cta) { const it = m().inbox.find(x => x.id === id), tg = it?.action?.target; if (tg?.kind === "view") app.go(tg.view, tg.sub ?? null); else if (tg?.kind === "lms") toast(esc(tg.label)); else if (tg?.kind === "handoff") app.openTakeover(cta); return; }
    const rows = $$("#rows .row"); S.cur = rows.indexOf(row);
    if (e.shiftKey || e.metaKey || e.ctrlKey) { if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id); }
    markCur(false);
  });
  life.on(view, "change", e => {
    const inp = e.target as HTMLInputElement;
    if (!inp.dataset.todo) return;
    const row = inp.closest<HTMLElement>(".todo"), box = row?.querySelector<HTMLElement>(".box"), id = inp.dataset.todo;
    quietly(app, () => ctx.actions.todos.setDone(id, inp.checked));
    row?.classList.toggle("done", inp.checked);
    const mh = $(".mine-h .mono"); if (mh) mh.textContent = String(m().todos.filter(x => !x.done).length);
    if (!inp.checked || !row || !box) return;
    anim(box, [{ transform: "scale(.82)" }, { transform: "none" }], { dur: 380, ease: E.success });
    anim(box.querySelector("svg"), [{ strokeDasharray: 20, strokeDashoffset: 20 }, { strokeDasharray: 20, strokeDashoffset: 0 }], { dur: 180, delay: 40 });
    const now = performance.now(); lastChecks = lastChecks.filter(x => now - x < 10000); lastChecks.push(now);
    if (lastChecks.length < 3 && !reduced()) { // the third check within 10s skips the particles
      const cols = ["var(--lime)", "var(--c-lilac)", "var(--c-sky)", "var(--ink)", "var(--c-mint)"];
      for (let i = 0; i < 8; i++) {
        const p = document.createElement("i"); p.className = "particle"; p.style.background = cols[i % cols.length]!;
        p.style.left = box.offsetLeft + 7 + "px"; p.style.top = box.offsetTop + 7 + "px"; row.append(p);
        const a = (i / 8) * Math.PI * 2 + Math.random() * .4, d = 32 + Math.random() * 22;
        anim(p, [{ transform: "translate(0,0) rotate(0)", opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) rotate(${180 + Math.random() * 180}deg)`, opacity: 0 }], { dur: 520 })
          .finished.then(() => p.remove(), () => p.remove());
      }
    }
    undoToast(`‘${esc(row.querySelector(".tt")?.textContent ?? "")}’ 끝`, () => ctx.actions.todos.setDone(id, false));
  });
  // phone swipe: right = 보드에, left = 봤어요
  life.on(rowsEl, "pointerdown", e => {
    if (e.pointerType !== "touch" && innerWidth > 760) return;
    const row = (e.target as Element).closest<HTMLElement>(".row");
    if (!row || (e.target as Element).closest("button")) return;
    const x0 = e.clientX, y0 = e.clientY; let dx = 0, locked: "x" | "y" | null = null;
    const mv = (ev: PointerEvent) => {
      const ddx = ev.clientX - x0, ddy = ev.clientY - y0;
      if (locked === null && Math.hypot(ddx, ddy) > 8) locked = Math.abs(ddx) > Math.abs(ddy) ? "x" : "y";
      if (locked !== "x") return;
      dx = ddx; row.style.transform = `translateX(${dx}px)`; row.style.background = "var(--card-2)";
    };
    const up = () => {
      removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
      if (locked === "x" && Math.abs(dx) > 90) { row.style.transform = ""; act([row.dataset.id ?? ""], dx > 0 ? "board" : "seen"); }
      else { anim(row, [{ transform: `translateX(${dx}px)` }, { transform: "none" }], { dur: 380, ease: E.snap, fill: "none" }); row.style.transform = ""; row.style.background = ""; }
    };
    addEventListener("pointermove", mv); addEventListener("pointerup", up); addEventListener("pointercancel", up);
    life.add(() => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); });
  });
  function toggleOrig(id: string) {
    const idx = visible(m()).findIndex(x => x.id === id);
    S.open.set(id, !(S.open.get(id) ?? idx < 2));
    flipKeyed(must("#rows"), ".row", "data-key", () => { renderRows(m()); must("#rows").focus(); });
  }
  function tact(a: string) {
    if (a === "fleet") toggleFleet();
    else if (a === "needs-collapse") toggleNeeds();
    else if (a === "restore-inbox") { const vm = m(); flipKeyed(must("#rows"), ".row", "data-key", () => vm.board.tray.forEach(t => { if (!vm.inbox.some(i => i.id === t.item.id)) ctx.actions.inbox.restore(t.item.id); })); }
  }
  function toggleNeeds() {
    const card = must("#needs"), btn = card.querySelector<HTMLElement>(".needs-collapse"), collapse = !card.classList.contains("collapsed");
    const apply = () => { card.classList.toggle("collapsed", collapse); btn?.setAttribute("aria-expanded", String(!collapse)); btn?.setAttribute("aria-label", collapse ? "펼치기" : "접기"); };
    if (typeof document.startViewTransition === "function" && !reduced()) { card.style.viewTransitionName = "handoff"; document.startViewTransition(apply).finished.then(() => { card.style.viewTransitionName = ""; restLine(); }, () => undefined); }
    else { apply(); restLine(); }
  }

  // ---------- Fleet tree (F) + run Gantt ----------
  const runState = (vm: ViewModel) => RUN_STATE[vm.run.phase];
  /** A sub-worker never reads further along than its parent course: while the parent is still collecting,
   *  waiting or failed, a fixture '완료' or '확인 필요' shows the parent's real state instead. */
  const subState = (vm: ViewModel, s: ViewModel["fleet"]["subWorkers"][number]) => {
    const parent = vm.courses.find(c => c.id === s.parent), ps = parent ? courseState(parent) : "queued";
    if (s.status === "wait") return ps; // a hand-off step is exactly as far along as its course
    return ps !== "done" && (s.status === "done" || s.status === "review") ? ps : s.status;
  };
  function renderFleet(vm: ViewModel, animate: boolean) {
    const order = sorted(vm), needsN = order.filter(c => c.tone === "need").length + vm.fleet.subWorkers.filter(s => { const st = subState(vm, s); return st === "waiting" || st === "review"; }).length;
    const card = (o: { id: string; course?: string; name: string; model?: string; task: string; st: string; word?: string; foot: string; extra?: string; lit?: boolean }) => {
      const [cls, own] = ST_PILL[o.st] ?? ST_PILL.queued!, word = o.word ?? own;
      return `<article class="agent-card${o.lit ? " lit" : ""}${o.st === "waiting" ? " need" : ""}" data-fid="${o.id}" ${o.course ? `data-course="${o.course}"` : ""}>
        <h4><span class="ac-n">${o.course ? sw(app, o.course) : `<svg class="ac-mark" aria-hidden="true"><use href="#i-agent"/></svg>`}${esc(o.name)}</span><span class="status ${cls}">${word}</span></h4>
        ${o.model ? `<p class="model">${esc(o.model)}</p>` : ""}<p class="task">${esc(o.task)}</p><div class="foot"><span>${o.foot}</span></div>${o.extra ?? ""}</article>`;
    };
    must("#fleetRoom").innerHTML = `<div class="fleet-bar"><span class="fb-l"><span class="sec">에이전트 방</span><span>${esc(vm.run.label)}의 워커들</span></span><span class="mono">워커 ${vm.courses.length} · 하위 ${vm.fleet.subWorkers.length} · 필요해요 ${needsN} · <b>US${esc(vm.run.cost)}</b></span></div>
      <div class="fleet-tree" id="fleetTree"><svg class="fl-wires" id="flWires" aria-hidden="true"></svg>
        <div class="fleet-col">${card({ id: "run", name: `run ${vm.run.id}`, model: vm.run.window, task: vm.run.task, st: runState(vm), foot: `<b>US${esc(vm.run.cost)}</b> · ${esc(vm.run.duration)}`, lit: true })}<p class="mono dim fl-note">부분 성공을 숨기지 않아요 · 못 읽은 과목은 0이 아니라 모름</p></div>
        <div class="fleet-col" id="flWorkers">${order.map(c => card({ id: "w-" + c.id, course: c.id, name: c.name, task: c.caption || c.next, st: courseState(c), foot: `${esc(c.cost)} · ${esc(c.collectedAt)}`,
          extra: c.status === "awaiting-auth" ? `<button class="btn plate sm answer" type="button" data-act="takeover">이어받기 ${ICON("arrow")}</button>` : c.status === "failed" ? `<button class="btn quiet sm answer" type="button" data-retry="${c.id}">${ICON("retry")}다시</button>` : "" })).join("")}</div>
        <div class="fleet-col" id="flSubs">${vm.fleet.subWorkers.map(s => card({ id: "s-" + s.id, course: s.parent, name: s.name, task: s.detail, st: subState(vm, s),
          // a parked or scheduled sub-worker speaks the core's word (대기 · 인증 대기 · 예약됨), never one of ours
          word: subState(vm, s) === "scheduled" ? esc(s.word) : undefined, foot: esc(s.time),
          extra: s.action && s.status === "wait" && vm.run.handoff.phase === "waiting" ? `<button class="btn plate sm answer" type="button" data-act="takeover">${esc(s.action)} ${ICON("arrow")}</button>` : s.status === "review" ? `<button class="btn quiet sm answer" type="button" data-go-study>검토하기 ${ICON("arrow")}</button>` : "" })).join("")}</div>
      </div><div class="fleet-gantt" id="fleetGantt"></div>`;
    $("[data-go-study]")?.addEventListener("click", () => app.go("notes", "study"));
    renderRunGantt(app, must("#fleetGantt"));
    life.frame(() => fleetWires(animate));
  }
  function fleetWires(animate: boolean) {
    const tree = $("#fleetTree"), svg = $("#flWires");
    if (!tree || !svg) return;
    svg.innerHTML = "";
    const R = (el: HTMLElement) => { let x = 0, y = 0, n: HTMLElement | null = el; while (n && n !== tree) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent as HTMLElement | null; } return { x, y, w: el.offsetWidth, h: el.offsetHeight }; };
    const lead = $('[data-fid="run"]', tree);
    if (!lead) return;
    const par = R(lead), px = par.x + par.w, py = par.y + 28, trunk = px + 14;
    let i = 0;
    $$("#flWorkers .agent-card", tree).forEach(w => {
      const r = R(w), ty = r.y + 22, p = svgEl("path", { d: roundedPath([[px, py], [trunk, py], [trunk, ty], [r.x, ty]], 9) }, svg);
      svgEl("circle", { cx: r.x, cy: ty, r: 3 }, svg);
      if (animate) draw(p, { dur: 420, delay: 200 + i++ * 40 });
    });
    $$("#flSubs .agent-card", tree).forEach(s => {
      const parent = $(`#flWorkers [data-course="${s.dataset.course}"]`, tree);
      if (!parent) return;
      const pr = R(parent), ex = pr.x + pr.w, ey = pr.y + 22, r = R(s), ty = r.y + 22;
      const p = svgEl("path", { d: roundedPath([[ex, ey], [ex + 14, ey], [ex + 14, ty], [r.x, ty]], 9) }, svg);
      svgEl("circle", { cx: r.x, cy: ty, r: 3 }, svg);
      if (animate) draw(p, { dur: 420, delay: 480 + i++ * 40 });
    });
    svgEl("circle", { cx: px, cy: py, r: 3 }, svg);
  }
  function toggleFleet(force?: boolean) {
    if (live) return; // the agent room and run Gantt are the synthetic story's; live has no run record yet
    const open = force ?? !S.fleet;
    if (open === S.fleet) return;
    S.fleet = open;
    const room = must("#fleetRoom"), stripEl = must("#strip"), btn = must("#fleetBtn");
    btn.setAttribute("aria-expanded", String(open)); btn.innerHTML = `${ICON("expand")}${open ? "접기" : "펼치기"} <kbd>F</kbd>`;
    clearConn(true);
    if (open) {
      const from = new Map($$(".cchip").map(c => [c.dataset.course, c.getBoundingClientRect()]));
      renderFleet(m(), true); room.hidden = false; stripEl.hidden = true;
      $$("#fleetTree .agent-card").forEach((card, i) => {
        const f = from.get(card.dataset.course), l = card.getBoundingClientRect();
        if (reduced()) { anim(card, [{ opacity: 0 }, { opacity: 1 }], { dur: 120 }); return; }
        if (f && card.closest("#flWorkers")) anim(card, [{ transformOrigin: "0 0", transform: `translate(${f.left - l.left}px, ${f.top - l.top}px) scale(${f.width / l.width}, ${f.height / l.height})`, opacity: .6 }, { transformOrigin: "0 0", transform: "none", opacity: 1 }], { dur: 350, ease: E.io, delay: i * 20 });
        else enter(card, { y: 10, delay: 120 + Math.min(i * 40, 400) });
      });
      enter(room, { y: 0, dur: 200 });
      restLine();
    } else {
      const from = new Map($$("#flWorkers .agent-card").map(c => [c.dataset.course, c.getBoundingClientRect()]));
      room.hidden = true; stripEl.hidden = false;
      $$(".cchip").forEach((ch, i) => {
        const f = from.get(ch.dataset.course), l = ch.getBoundingClientRect();
        if (!f || reduced()) return;
        anim(ch, [{ transformOrigin: "0 0", transform: `translate(${f.left - l.left}px, ${f.top - l.top}px) scale(${f.width / l.width}, ${f.height / l.height})` }, { transformOrigin: "0 0", transform: "none" }], { dur: 280, ease: E.io, delay: i * 15 });
      });
      restLine();
    }
  }

  // ---------- M1 morning drop · M6 hand-off entrance · resume ----------
  function pulseNeeds() {
    const chip = $("#needsChip");
    if (reduced() || !chip) return;
    anim(chip, [{ transform: "scale(.82)" }, { transform: "none" }], { dur: 380, ease: E.snap });
    anim(chip, [{ boxShadow: "0 0 0 0 rgba(255,106,61,.55)" }, { boxShadow: "0 0 0 10px rgba(255,106,61,0)" }], { dur: 900, fill: "none" });
  }
  function morningDrop() {
    const panel = must("#panel"), cur = must("#curtain"), vm = m();
    if (reduced()) { anim(panel, [{ opacity: 0 }, { opacity: 1 }], { dur: 120 }); return; }
    cur.style.opacity = "1";
    anim(panel, [{ clipPath: "inset(49% 18% round 28px)" }, { clipPath: "inset(0% 0% round 14px)" }], { dur: 720, ease: E.reveal, fill: "none" });
    anim(cur, [{ opacity: 1 }, { opacity: 0 }], { dur: 520, delay: 200, ease: "linear" }).finished.then(() => { cur.style.opacity = "0"; }, () => undefined);
    caretWipe($("#hero"), { dur: 720, delay: 300 });
    decode($("#runId"), vm.run.id, { delay: 380 });
    setTicker($("#newTicker"), "0", false); setTicker($("#offTicker"), "0", false); setTicker($("#okTicker"), "0", false);
    life.timeout(() => tickers(m(), true), 380);
    anim($(".ident-sub"), [{ opacity: 0 }, { opacity: 1 }], { dur: 320, delay: 380 });
    anim($(".frac-cap"), [{ opacity: 0 }, { opacity: 1 }], { dur: 320, delay: 420 });
    $$(".cchip").forEach((c, i) => enter(c, { y: 12, dur: 280, delay: 420 + i * 40 }));
    enter($("#needs"), { y: -10, s: .985, dur: 350, ease: E.sheet, delay: 360 });
    $$("#rows .row").slice(0, 5).forEach((r, i) => anim(r, [{ opacity: 0, transform: `translateY(-30px) rotate(${i % 2 ? 2 : -2}deg)` }, { opacity: 1, transform: "none" }], { dur: 420, ease: E.settle, delay: 540 + i * 50, fill: "backwards" }));
    $$(".t-rail > *").forEach((r, i) => enter(r, { y: 14, delay: 600 + i * 60 }));
    anim($(".needs-rule"), [{ transform: "scaleY(0)" }, { transform: "none" }], { dur: 240, delay: 560 });
    life.timeout(() => { pulseNeeds(); restLine(true); }, 1080);
    const beat = numeralBeat();
    const skip = () => { view.getAnimations({ subtree: true }).concat(panel.getAnimations(), cur.getAnimations()).forEach(a => { try { a.finish(); } catch { /* infinite */ } }); cur.style.opacity = "0"; beat(); };
    life.on(window, "keydown", skip, { capture: true, once: true });
    life.on(window, "pointerdown", skip, { capture: true, once: true });
  }
  /** B20 · the drop's one signature beat (≤ 720ms): today's count as a cropped lime plate with a black numeral,
   *  big over the opening panel, settling into the hero's ticker. Lime is the fill and the numeral is ink, so it
   *  holds in both themes (decision 6). Returns a finisher for the skip handler. */
  function numeralBeat(): () => void {
    const tk = $("#newTicker"), vm = m();
    if (!tk || vm.loading || vm.run.stale || vm.review === "error") return () => undefined;
    const r = tk.getBoundingClientRect(), fs = parseFloat(getComputedStyle(tk).fontSize) || 50;
    const plate = document.createElement("div");
    plate.className = "drop-num"; plate.setAttribute("aria-hidden", "true");
    plate.style.cssText = `left:${r.left - 6}px;top:${r.top + r.height * .06}px;width:${r.width + 12}px;height:${r.height * .88}px;font-size:${fs}px`;
    plate.innerHTML = `<span>${esc(String(vm.inboxTotal))}</span>`;
    app.root.append(plate);
    tk.style.opacity = "0";
    const S = clamp((innerHeight * .46) / r.height, 2.2, 6), dx = innerWidth / 2 - (r.left + r.width / 2), dy = innerHeight * .46 - (r.top + r.height / 2);
    let over = false;
    const finish = () => { if (over) return; over = true; plate.remove(); tk.style.opacity = ""; setTicker(tk, String(m().inboxTotal), false); };
    anim(plate, [{ transform: `translate(${dx}px, ${dy}px) scale(${S})`, borderRadius: "2px" }, { transform: "none", borderRadius: "6px" }], { dur: 560, delay: 160, ease: E.out, fill: "backwards" })
      .finished.then(() => {
        if (over) return;
        setTicker(tk, String(m().inboxTotal), false); tk.style.opacity = "";
        anim(plate, [{ opacity: 1 }, { opacity: 0 }], { dur: 140, ease: "linear" }).finished.then(finish, finish);
      }, finish);
    life.add(finish);
    return finish;
  }
  async function handoffEntrance() {
    if (reduced()) { restLine(); return; }
    const needs = must("#needs");
    needs.style.opacity = "0";
    $$(".cchip").forEach((c, i) => enter(c, { y: 8, dur: 280, delay: i * 30 }));
    await sleep(500);
    needs.style.opacity = "";
    flipKeyed(view, "#stripWrap, .today-body", "id", () => undefined);
    anim(needs, [{ opacity: 0, transform: "translateY(-10px) scale(.985)" }, { opacity: 1, transform: "none" }], { dur: 350, ease: E.sheet, delay: 90 });
    anim($(".needs-rule"), [{ transform: "scaleY(0)" }, { transform: "none" }], { dur: 240, delay: 200 });
    life.timeout(pulseNeeds, 260);
    life.timeout(() => restLine(true), 420);
  }
  async function resumed(vm: ViewModel) {
    const fresh = vm.inbox.filter(i => i.fresh), names = vm.run.handoff.courseIds.map(id => cname(app, id)).join(" · ");
    flipKeyed(view, ".row, .unk-row", "data-key", () => { renderAll(); }, { stagger: 18 });
    if (!reduced()) {
      $$(".row.fresh").forEach((r, i) => anim(r, [{ opacity: 0, transform: `translateY(-30px) rotate(${i % 2 ? 1.5 : -1.5}deg)` }, { opacity: 1, transform: "none" }], { dur: 420, ease: E.settle, delay: 120 + i * 60 }));
      vm.run.handoff.courseIds.forEach(id => { const ch = $(`.cchip[data-course="${id}"]`); if (ch) anim(ch, [{ transform: "scale(.96)" }, { transform: "none" }], { dur: 380, ease: E.snap }); });
      setTicker($("#okTicker"), String(Math.max(0, vm.run.collected - 1)), false);
      life.frame(() => tickers(m(), true));
      const n = $("#needs"); if (n && !n.hidden) anim(n, [{ opacity: .4, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], { dur: 350, ease: E.sheet });
    }
    restLine();
    toast(`<span>${esc(names)} 재개됨 · 새 항목 ${fresh.length}건</span>`, { agent: true });
  }
  function onStatusFlip(prevStatus: Map<string, string>, vm: ViewModel) {
    for (const c of vm.courses) {
      if (prevStatus.get(c.id) === c.status || reduced()) continue;
      const st = $(`.cchip[data-course="${c.id}"] .status`);
      if (st) anim(st, [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { dur: 180 });
    }
  }

  // ---------- module ----------
  let statuses = new Map(m().courses.map(c => [c.id, c.status as string]));
  renderAll();
  app.life.add(() => clearConn(true));
  return {
    enter() {
      renderAll(); life.frame(() => restLine());
      if (live) app.account.claim(must("#todayAcct"));
    },
    leave() {
      clearConn(true); $$("path.rest, circle.rest", conn).forEach(p => p.remove());
      if (live) app.account.release();
    },
    morningDrop, handoffEntrance,
    onChange(vm: ViewModel, c: Change) {
      if (app.quiet || app.view !== "today") { phase = vm.run.handoff.phase; statuses = new Map(vm.courses.map(x => [x.id, x.status as string])); return; }
      const prev = phase; phase = vm.run.handoff.phase;
      if (prev !== "resumed" && phase === "resumed") { void resumed(vm); }
      else if (c.scopes.some(s => s === "inbox" || s === "materials")) {
        flipKeyed(view, ".row, .unk-row", "data-key", () => renderView(vm));
      } else renderAll();
      onStatusFlip(statuses, vm);
      statuses = new Map(vm.courses.map(x => [x.id, x.status as string]));
      if (S.fleet) renderFleet(vm, false);
      life.frame(() => restLine());
    },
    key(e) {
      const k = e.key.toLowerCase(), mod = e.metaKey || e.ctrlKey;
      if (mod && k === "z" && lastUndo) { e.preventDefault(); lastUndo(); return true; }
      if (mod) return false;
      const rows = $$("#rows .row"), cur = rows[S.cur];
      if (k === "j" || k === "k") { e.preventDefault(); if (document.activeElement !== rowsEl) rowsEl.focus({ preventScroll: true }); S.cur = clamp(S.cur + (k === "j" ? 1 : -1), 0, rows.length - 1); markCur(); return true; }
      if (k === "f") { e.preventDefault(); toggleFleet(); return true; }
      if (k === "x" && cur) { const id = cur.dataset.id ?? ""; if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id); markCur(false); return true; }
      const verb = ({ b: "board", n: "note", c: "cal", backspace: "seen", delete: "seen" } as Record<string, Verb>)[k];
      if (verb && cur) { e.preventDefault(); act(S.sel.size ? [...S.sel] : [cur.dataset.id ?? ""], verb); return true; }
      if (k === "e" && cur) { e.preventDefault(); toggleOrig(cur.dataset.id ?? ""); return true; }
      return false;
    },
  };
}

/** Run history Gantt: four stages per course between the run start and that course's collected time, a scrub
 *  line that replays worker states, and stage hover showing what came before and after. Bars never move. */
export function renderRunGantt(app: AppB, host: HTMLElement) {
  const vm = app.m(), T = 120, lanes = [...vm.courses].sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]);
  const secs = (t: string) => { const [, mi, s] = t.split(":").map(Number); return ((mi ?? 30) - 30) * 60 + (s ?? 0); };
  const [w0 = "", w1 = ""] = vm.run.window.split("–"), start = secs(w0), runEnd = Math.min(T, secs(w1));
  const segs = (c: CourseView): [number, number, string][] => {
    const end = Math.max(start + 20, Math.min(T, c.collectedAt.length > 8 ? runEnd : secs(c.collectedAt))), step = (end - start) / 4;
    return c.stages.map((s, i): [number, number, string] => [start + i * step, start + (i + 1) * step, s]).filter(x => x[2] !== "none");
  };
  host.innerHTML = `<div class="gantt runGantt"><div class="gantt-head rg-head"><span class="rg-l"><span class="sec">수집 기록</span><span class="mono dim">${esc(vm.run.window)} · run ${esc(vm.run.id)}</span></span><span class="dim rg-r">기록은 바꿀 수 없어요 · 시간선을 끌면 그 시각의 상태를 다시 봐요</span></div>
    <div class="gantt-grid"><div class="gantt-lanes"><div class="g-ticks rg-lt">과목</div>${lanes.map(c => `<div class="lane">${sw(app, c.id)}${esc(c.name)}</div>`).join("")}</div>
      <div class="gantt-chart rgChart"><div class="g-ticks rgTicks"></div>${lanes.map(() => `<div class="lane-bg"></div>`).join("")}<svg class="g-wires rgWires" aria-hidden="true"></svg><div class="today rgNow" style="left:0"><b></b></div></div></div></div>`;
  const chart = must(".rgChart", host), now = must(".rgNow", host);
  const place = () => {
    const W = chart.clientWidth - 20, xs = (s: number) => 10 + (s / T) * W;
    must(".rgTicks", host).innerHTML = [0, 20, 40, 60, 80, 100, 120].map(s => `<span style="left:${xs(s)}px">${s === 0 ? "07:30" : "+" + s + "s"}</span>`).join("");
    $$(".bar", chart).forEach(b => b.remove());
    lanes.forEach((c, li) => segs(c).forEach(([a, b, st], si) => {
      const bar = document.createElement("div"), cls = st === "done" ? "ok" : st === "wait" ? "need" : st;
      bar.className = `bar ${cls}`; bar.dataset.lane = String(li); bar.dataset.si = String(si);
      bar.style.cssText = `left:${xs(a)}px;width:${Math.max(18, xs(b) - xs(a) - 3)}px;top:${26 + li * 35 + 6}px`;
      bar.textContent = STAGE_NAMES[si] + (st === "fail" ? " ✕" : st === "wait" ? " · 멈춤" : "");
      bar.title = `${c.name} · ${STAGE_NAMES[si]}`;
      chart.append(bar);
    }));
    const svg = must(".rgWires", host); svg.innerHTML = "";
    $$(".bar", chart).forEach(b => {
      const nx = $<HTMLElement>(`.bar[data-lane="${b.dataset.lane}"][data-si="${Number(b.dataset.si) + 1}"]`, chart);
      if (!nx) return;
      svgEl("path", { d: `M${b.offsetLeft + b.offsetWidth},${b.offsetTop + 11} L${nx.offsetLeft},${b.offsetTop + 11}`, "data-a": `${b.dataset.lane}-${b.dataset.si}` }, svg);
    });
    setNow(nowAt, false);
  };
  let nowAt = runEnd;
  /** Moves the scrub line. Only a drag (`replay`) repaints the fleet pills, and only with a past state:
   *  before a course's end it reads '실행 중', after it the course's real status — never a made-up '완료'. */
  const setNow = (s: number, replay: boolean) => {
    nowAt = s;
    const W = chart.clientWidth - 20;
    now.style.left = 10 + (s / T) * W + "px";
    const sec = Math.round(s);
    must("b", now).textContent = `07:${String(30 + Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
    if (!replay) return;
    lanes.forEach(c => {
      const sg = segs(c), end = sg.length ? sg[sg.length - 1]![1] : 0, real = courseState(c);
      paintPill($(`#fleetTree #flWorkers .agent-card[data-course="${c.id}"] .status`), s >= end || real === "queued" ? real : "running");
    });
  };
  const restore = () => lanes.forEach(c => paintPill($(`#fleetTree #flWorkers .agent-card[data-course="${c.id}"] .status`), courseState(c)));
  app.life.frame(place);
  now.addEventListener("pointerdown", e => {
    now.setPointerCapture(e.pointerId);
    const mv = (ev: PointerEvent) => { const r = chart.getBoundingClientRect(); setNow(clamp((ev.clientX - r.left - 10) / (r.width - 20) * T, 0, T), true); };
    const up = () => { now.removeEventListener("pointermove", mv); now.removeEventListener("pointerup", up); now.removeEventListener("pointercancel", up); restore(); setNow(runEnd, false); };
    now.addEventListener("pointermove", mv); now.addEventListener("pointerup", up); now.addEventListener("pointercancel", up);
  });
  chart.addEventListener("pointerover", e => {
    const b = (e.target as Element).closest<HTMLElement>(".bar"), g = must(".runGantt", host);
    $$(".bar", chart).forEach(x => x.classList.remove("pre", "post", "hot"));
    if (!b) { g.classList.remove("focus"); return; }
    g.classList.add("focus"); b.classList.add("hot");
    $$(`.bar[data-lane="${b.dataset.lane}"]`, chart).forEach(x => { if (Number(x.dataset.si) < Number(b.dataset.si)) x.classList.add("pre"); if (Number(x.dataset.si) > Number(b.dataset.si)) x.classList.add("post"); });
  });
  chart.addEventListener("pointerleave", () => { must(".runGantt", host).classList.remove("focus"); $$(".bar", chart).forEach(x => x.classList.remove("pre", "post", "hot")); });
}
