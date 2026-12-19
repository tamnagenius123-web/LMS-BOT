// Option C 「크롬」 — 오늘 on the normal URL (DP03.2): the same chrome (identity band with LCD cells, needs-you band,
// course strip, rail) over only what the student's real sources say. Courses and today's meetings come from the
// timetable (weekday + period wording, never a clock time); the connection and collection words come from core.
// Everything without a source says so in its place with core's availability reason: new items are 모름 (never 0),
// deadlines are body date candidates (확인 전) once that read answers, and the review-note draft and the agent say what
// their own read returned (DP04.42). Below the summary sits the student's account panel
// (ctx.ui.accountSlot) so the real surfaces are on the default route. Its holder is built once and never repainted.
// DP03.3: the 오늘 regions carry core's data-lms-region names (the rail's panes inside their template, the course chips
// data-lms-item), and the new-items section holds core's example slot between its head and #c-rows: built once, never
// written by this module (core alone fills it, only while signed out), and 0px tall while empty (style.css).
// DP04.1: every LCD figure comes from the view model (today-words.ts: date candidates are 후보 · 확인 전, a confirmed
// applied date shows its day, unknown is ??, loading is --). One moment leads: with a need the hero and the LCD step
// back (.has-need) and the needs band is the first thing to act on. Course chips and the rail's meetings open the
// course's own page (#courses/<id>); the review-note pane links to the study page when the study source answered.
import type { Change, NeedView, ViewModel } from "../../core/types.js";
import type { AppC, ViewMod } from "./app.js";
import { studentInboxHtml, studentInboxLabel } from "../../live/inbox.js";
import { $, anim, cState, closest, E, esc, frag, h, I, keepFocus, must, receive, statusTag } from "./kit.js";
import { courseCount, courseWord, headOf, lmsSession, measuredRatio, retainedRound, timetableWord, timeLanes, todayMeetings, toMin } from "./shell.js";
import { matsHTML } from "./today.js";
import { ACCOUNT_CHANGED_EVENT } from "../../live/account-signal.js";
import { mountAttendanceReminders } from "./attendance-reminders.js";
import { dateWords, inboxCell, studyWords } from "./today-words.js";

/** Server reasons arrive verbatim and may already end a sentence. */
const sentence = (s: string) => /[.!?。…]$/.test(s.trim()) ? s.trim() : s.trim() + ".";

/** A course chip's next meeting, in the strip and on each minute tick. */
const meetWord = (c: ViewModel["courses"][number]) => c.next ? `다음 ${c.next}` : "시간표에 요일 없음";

export function initTodayLive(app: AppC): ViewMod {
  const { ctx } = app;
  const m = () => app.m();
  const sec = must("#v-today");
  let built = false, collapsed: string | null = null;

  function build() {
    sec.innerHTML = `<div class="view-inner tday tday-live" id="c-today">
      <section class="idband" id="c-live-id" aria-label="오늘 요약" data-lms-region="hero"></section>
      <div class="needs-wrap" id="c-needs-wrap" data-lms-region="needs"></div>
      <section class="strip-wrap" id="c-strip-wrap" aria-label="과목" data-lms-region="strip"></section>
      <div class="today-body">
        <div class="live-main">
          <div id="c-remind"></div>
          <section aria-label="새로 온 것" data-lms-region="inbox"><div class="inbox-h"><h2 class="t-section">새로 온 것</h2><span class="num" id="c-inbox-count">모름</span></div><div data-lms-slot="example"></div><div class="rows" id="c-rows"></div></section>
          <section class="pane acct-frame" aria-labelledby="c-acct-h">
            <div class="set-acct-h"><h2 class="t-ui" id="c-acct-h">학생 계정</h2><span class="tag line">실제 데이터</span><a class="btn-link acct-more" href="#settings">설정에서 보기</a></div>
            <p class="t-cap muted set-note">연결 · 시간표 · 강의 노트 · 기억 · 녹음 — 실제 학생 계정 화면을 그대로 보여 줘요</p>
            <div class="acct-slot" id="c-today-slot"></div>
          </section>
          <div class="mats" id="c-mats"></div>
        </div>
        <aside class="trail" id="c-trail" aria-label="오늘 수업과 마감"></aside>
      </div></div>`;
    built = true;
    document.addEventListener(ACCOUNT_CHANGED_EVENT, releaseReminders);
    app.life.add(() => {
      document.removeEventListener(ACCOUNT_CHANGED_EVENT, releaseReminders);
      releaseReminders();
    });
  }

  // First-run onboarding mounts Today before the student connects. Never bind its
  // reminder controls to that anonymous session or reuse them for another account.
  let reminders: ReturnType<typeof mountAttendanceReminders> | undefined;
  function releaseReminders() {
    if (!reminders) return;
    reminders.dispose();
    reminders = undefined;
    sec.querySelector("#c-remind")?.replaceChildren();
  }
  function syncReminders(vm: ViewModel) {
    if (vm.needs.some(n => n.id === "need-account-connect")) { releaseReminders(); return; }
    if (reminders || vm.run.session.state !== "valid") return;
    // A new host isolates delegated listeners and late answers from the previous pane.
    const host = document.createElement("div");
    must("#c-remind").replaceChildren(host);
    reminders = mountAttendanceReminders(host, { courseName: key => m().courses.find(c => c.id === key)?.name ?? key });
  }

  // ---------- identity band: words from core, counts only where a source answered ----------
  /** The hero names the cause in the timetable's own words: '아직 저장된 시간표가 없어요' (awaiting_collection),
   *  'LMS가 아직 연결되지 않았어요', '시간표를 읽지 못했어요' (no or unreadable answer) …; never '읽지 못했어요' for a timetable that
   *  simply is not stored yet. */
  function heroText(vm: ViewModel): string {
    const av = vm.availability.courses;
    if (vm.loading) return "학생 계정 확인 중";
    if (av.state === "ok") return `시간표 ${vm.courses.length}과목 · ${studentInboxLabel(vm)}`;
    if (av.state === "empty") return "시간표가 비어 있어요";
    return headOf(av.reason) || "시간표를 읽지 못했어요";
  }
  /** The hero's display face is for a count or a short status; a longer reason (core's 403 sentence) takes the reading
   *  face (.long), so it is never a two-line display headline. */
  const HERO_SHORT = 16;
  /** The summary under the hero, without repeating the hero's opening clause ('시간표 3과목', '아직 저장된 시간표가 없어요'). */
  function daySum(vm: ViewModel, hero: string): string {
    const s = vm.run.summary, first = headOf(s);
    return first && hero.startsWith(first) && s.startsWith(first + " · ") ? s.slice(first.length + 3) : s;
  }
  /** Cell 2: like the preview's 수집 cell, the stored round's measured ratio (n/t) with core's verdict; without a round
   *  the timetable's course count (??/-- while it cannot be read or is still read; never a measured-looking 00). */
  function courseCell(vm: ViewModel): { num: string; cap: string; tone: string } {
    const s = vm.availability.courses.state, ratio = measuredRatio(vm);
    if (ratio) return { num: ratio.replace(/^이전 /, ""), cap: `${retainedRound(vm) ? "이전 결과" : "수집"} · ${vm.run.verdict}`, tone: vm.run.phase };
    if (s === "ok" || s === "empty") return { num: String(vm.courses.length).padStart(2, "0"), cap: "시간표 과목", tone: "" };
    return { num: s === "loading" ? "--" : "??", cap: s === "loading" ? "시간표 · 확인 중" : "시간표 · 모름", tone: "" };
  }
  function paintIdent(vm: ViewModel) {
    const el = must("#c-live-id"), before = $("#c-hero")?.getAttribute("aria-label") ?? $("#c-hero")?.textContent ?? "";
    const cc = courseCell(vm), sess = lmsSession(vm), hero = heroText(vm), dw = dateWords(vm);
    // a long figure (D-12, 1/12) steps down a size so it never leaves its cell
    const cell = (num: string, cap: string, attrs = "") => `<div class="cell" ${attrs}><span class="k"></span><span class="lcd-num${num.length > 3 ? " long" : ""}">${esc(num)}</span><span class="cap">${esc(cap)}</span></div>`;
    el.innerHTML = `<div class="id-l">
        <div class="kick t-mono ks"><span class="dot" style="background:${sess.tone === "ok" ? "var(--ok)" : sess.tone === "need" ? "var(--need)" : "var(--muted)"}"></span><span>${esc(vm.demoLabel)}</span><span>·</span><span>LMS 세션 ${esc(sess.word)}</span></div>
        <h1 class="t-hero${hero.length > HERO_SHORT ? " long" : ""}" id="c-hero">${esc(hero)}</h1>
        <p class="daysum" id="c-daysum">${esc(daySum(vm, hero))}</p>
      </div>
      <div class="lcd lcd-row" role="group" aria-label="숫자 요약">
        ${cell(inboxCell(vm).num, studentInboxLabel(vm))}
        ${cell(cc.num, cc.cap, `data-run="${esc(cc.tone)}"`)}
        ${cell(dw.num, dw.cap, `data-dates="${dw.kind}" title="${esc(vm.availability.deadlines.reason)}"`)}
      </div>`;
    must("#c-today").classList.toggle("has-need", vm.needs.length > 0);
    if (before && before !== hero) receive($("#c-hero"));
  }

  // ---------- needs-you: at most one; an account need opens core's gate (connect), a retry need goes to 설정 ----------
  function needHTML(n: NeedView, q: number): string {
    return `<section class="needs" id="c-needs" aria-label="지금 필요해요" role="region"><div>
        <div class="n-top"><span class="needs-chip">${n.key === "retry" ? I.x : I.lock}${esc(n.chip)}</span><span class="t-label soft">${esc(n.meta)}</span><span class="t-mono">1 / ${q}</span></div>
        <h2>${esc(n.title)}</h2>
        <p class="why">${esc(sentence(n.why))}<span class="long"> ${esc(sentence(n.consequence))}</span></p></div>
      <div class="n-r"><div class="acts"><button class="btn" id="c-n-go" type="button">${esc(n.primary)}</button><button class="btn btn-ghost" id="c-n-later" type="button">나중에</button></div></div></section>`;
  }
  function renderNeeds() {
    const wrap = must("#c-needs-wrap"), vm = m(), top = vm.needs[0], av = vm.availability.needs;
    wrap.replaceChildren();
    if (!top) {
      // checking: a spinner and core's reason; a live empty queue: one quiet line that says the rest is 모름 (never cleared)
      if (av.state === "loading") wrap.append(h("p", { class: "needs-wait t-cap muted" }, h("span", { class: "spin" }), av.reason));
      else if (av.reason) wrap.append(h("p", { class: "needs-none t-cap muted" }, h("span", { class: "ring", "aria-hidden": "true" }), av.reason));
      return;
    }
    if (collapsed === top.id) {
      const pill = h("button", { class: "needs-pill", type: "button", id: "c-needs-pill" },
        h("span", { class: "needs-chip", html: (top.key === "retry" ? I.x : I.lock) + esc(top.chip) }), h("span", {}, top.title), h("span", { class: "kbd" }, "펼치기"));
      pill.addEventListener("click", () => { collapsed = null; renderNeeds(); });
      wrap.append(pill); return;
    }
    const band = frag(needHTML(top, vm.needs.length));
    wrap.append(band);
    $("#c-n-go", band)?.addEventListener("click", e => {
      if (top.target.kind === "view") ctx.go(top.target.view, top.target.sub ?? null);
      else if (top.target.kind === "connect") ctx.ui.openConnect(e.currentTarget as HTMLElement);
    });
    $("#c-n-later", band)?.addEventListener("click", () => { collapsed = top.id; renderNeeds(); });
  }

  // ---------- course strip: the timetable as read, or the reason it cannot be shown ----------
  function renderStrip() {
    const wrap = must("#c-strip-wrap"), vm = m(), av = vm.availability.courses;
    wrap.classList.toggle("gap", av.state !== "ok");
    if (av.state !== "ok") {
      const tag = av.state === "loading" ? `<span class="tag run"><span class="busy"></span>확인 중</span>` : `<span class="tag line">${av.state === "empty" ? "비어 있음" : "볼 수 없음"}</span>`;
      // the needs band above already carries the next step (the gate or 설정); the button stays only without a need
      const toSettings = av.state !== "loading" && !vm.needs.length;
      // the hero already names the cause: the row keeps its tag and only what the hero leaves out (said once, not twice)
      const hero = heroText(vm), rest = av.state === "loading" ? "" : av.state === "empty" || !av.reason.startsWith(hero) ? av.reason
        : av.reason.slice(hero.length).replace(/^ · /, "");
      wrap.innerHTML = `<div class="row unknown"><div><div class="row-meta"><span class="t-label">시간표</span>${tag}</div>${rest ? `<h3>${esc(rest)}</h3>` : ""}</div>${toSettings ? '<a class="btn btn-ghost btn-sm" href="#settings">설정 열기</a>' : ""}</div>`;
      return;
    }
    // each chip: core's word for this course (a stored round's 수집 완료 · 로그인 확인 필요 · 수집 실패, a retained round
    // marked 이전), then the first inventory, measured count or unknown count; the caption includes any fault.
    const ratio = measuredRatio(vm);
    // plain buttons in a labelled group: role="listitem" on a <button> would hide that it is a button (and the account
    // panel's own timetable list is the page's one list of these courses)
    wrap.innerHTML = `<div class="strip" id="c-strip" role="group" aria-label="과목별 수집 상태">${vm.courses.map(c => `<button class="cchip c-${c.swatch} ${cState(c) === "need" ? "need" : ""}" type="button" data-course="${esc(c.id)}" data-lms-item title="${esc(`${c.name} · ${c.caption}`)}">
        <span class="cc-top"><span class="sw"></span><b>${esc(c.name)}</b></span>
        <span class="cc-bot">${statusTag(cState(c), courseWord(vm, c))}<span class="cc-n t-cap">${c.firstCollection ? "첫 수집" : c.newCount == null ? "새 항목 모름" : c.newCount ? "+" + c.newCount : "0건"}</span></span>
        <span class="cc-meet t-cap">${esc(meetWord(c))}</span></button>`).join("")}</div>
      <div class="strip-sum"><span class="v">${esc(vm.run.verdict)}</span>${vm.term ? `<span class="t-cap">${esc(vm.term.label)}</span>` : ""}${vm.run.duration !== "—" ? `<span class="t-cap">${retainedRound(vm) ? "이전 수집" : "수집"} ${esc(vm.run.window)} · ${esc(vm.run.duration)}</span>` : ""}${ratio ? `<span class="num">${esc(ratio)}</span>` : ""}<span class="sum-room">${esc(courseCount(vm))}</span></div>`;
  }

  // ---------- main column: new items are unknown; the student's own materials are real ----------
  function renderRows() {
    const vm = m();
    const label = studentInboxLabel(vm), count = must("#c-inbox-count");
    // digits in the pixel numerals; a Korean phrase ('새 항목 모름') in the reading face, never letter-spaced mono
    count.textContent = label; count.className = /^\d/.test(label) ? "num" : "inbox-word";
    must("#c-rows").innerHTML = studentInboxHtml(vm);
    must("#c-mats").innerHTML = matsHTML(vm.materials);
  }

  // U29.2: today's classes with clock times (a published period table) on a timeline at those times, the hours widened
  // to fit them; the line says where the times came from.
  function timelineHTML(vm: ViewModel): string {
    const lo = Math.min(9, ...vm.classes.map(c => Math.floor(c.start))), hi = Math.max(17, ...vm.classes.map(c => Math.ceil(c.end)));
    const Y = (x: number) => (x - lo) * 31.5, now = toMin(vm.clock.time) / 60;
    const hours = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
    const lanes = timeLanes(vm.classes);
    const cls = vm.classes.map((c, i) => {
      const co = vm.courses.find(x => x.id === c.courseId), [time, room] = c.note.split(" · "), { lane, of } = lanes[i]!, off = c.state === "cancelled";
      const across = of > 1 ? `left:calc(8px + (100% - 8px) * ${lane / of});right:auto;width:calc((100% - 8px) / ${of} - 2px);` : "";
      return `<a href="#courses/${encodeURIComponent(c.courseId)}" class="cls c-${co?.swatch ?? "mint"} ${off ? "cancel" : "ok"}" style="${across}top:${Y(c.start)}px;height:${Y(c.end) - Y(c.start)}px" title="${esc(`${c.title} · ${c.note}`)}" aria-label="${esc(`${off ? "휴강 · " : ""}${c.title} ${time} · ${room}`)}"><b>${esc(c.title)}</b><span class="t-mono">${esc(time ?? "")} · ${esc(room ?? "")}</span>${off ? `<span class="tag ink">${I.hatch}휴강</span>` : ""}</a>`;
    }).join("");
    return `<div class="tl" style="height:${Y(hi)}px">${hours.map(hh => `<span class="hr ${Math.abs(now - hh) < 0.4 ? "hide" : ""}" style="top:${Y(hh)}px">${String(hh).padStart(2, "0")}</span><span class="hl" style="top:${Y(hh)}px"></span>`).join("")}
      ${cls}${now >= lo && now <= hi ? `<div class="now" style="top:${Y(now)}px"><b>${esc(vm.clock.time)}</b></div>` : ""}</div>${cancelLines(vm)}`;
  }
  /** U52: each cancelled class today names its notice span and opens the notice. */
  function cancelLines(vm: ViewModel): string {
    const marked = [...vm.classes.filter(c => c.state === "cancelled" && c.sourceId).map(c => ({ title: c.title, sourceId: c.sourceId! })),
      ...vm.week.allDay.filter(a => a.day === vm.clock.dayIndex && a.kind === "class" && a.sourceId).map(a => ({ title: a.text.replace(/^휴강 · /, ""), sourceId: a.sourceId! }))];
    return marked.map(x => { const s = vm.sources[x.sourceId];
      return `<p class="t-cap c-cancel-why" data-cancel-why><span class="tag ink">휴강</span> ${esc(x.title)} · 본문 “${esc(s?.body ?? "")}” <button type="button" class="btn-link" data-src="${esc(x.sourceId)}">본문 확인</button></p>`; }).join("");
  }

  // ---------- rail: today's classes (at their times when the period table gives them), then what is not connected yet ----------
  function renderRail() {
    const vm = m(), all = todayMeetings(vm), ok = vm.availability.courses.state === "ok";
    // timed meetings are drawn on the timeline; a meeting without clock times keeps its weekday and period wording
    const meet = vm.classes.length ? all.filter(x => !x.timed) : all;
    const day = /\d+\/\d+\(.\)/.exec(vm.clock.stamp)?.[0] ?? vm.clock.dateLabel, study = studyWords(vm);
    const list = ok ? (vm.classes.length ? timelineHTML(vm) : "") + (meet.length
      ? `<div class="meets">${meet.map(x => `<a href="#courses/${encodeURIComponent(x.course.id)}" class="meet c-${x.course.swatch}" title="${esc(x.course.name)}"><span class="sw"></span><b>${esc(x.course.name)}</b><span class="num">${esc(x.period)}</span>${x.course.room ? `<span class="t-cap muted">${esc(x.course.room)}</span>` : ""}</a>`).join("")}</div>`
      : vm.classes.length ? "" : `<p class="live-empty">${esc(timetableWord(vm))}</p>`) : "";
    must("#c-trail").innerHTML = `
      <div class="pane" data-lms-region="classes"><h3 class="t-ui">오늘 수업 <span class="t-mono">${esc(day)}</span></h3>${list}<p class="t-cap muted live-why">${esc(ok ? vm.availability.classes.reason : timetableWord(vm))}</p></div>
      <div class="pane" data-lms-region="deadlines"><h3 class="t-ui">날짜 후보</h3><lms-course-dates></lms-course-dates></div>
      <div class="pane"><h3 class="t-ui">이어서 · 복습 노트</h3><p class="t-cap muted live-why">${esc(study.text)}</p>${study.href ? `<a class="btn btn-ghost btn-sm rail-go" href="${study.href}">${esc(study.cta)}</a>` : ""}</div>`;
  }

  /** U74: a minute tick, in place: the LCD (a passed date drops out), each chip's next meeting, and the now-line. Nothing
   *  focusable is replaced. */
  function paintClock() {
    const vm = m();
    paintIdent(vm);
    for (const b of document.querySelectorAll<HTMLElement>("#c-strip .cchip[data-course]")) {
      const c = vm.courses.find(x => x.id === b.dataset.course), meet = b.querySelector(".cc-meet");
      if (c && meet) meet.textContent = meetWord(c);
    }
    const tl = $("#c-trail .tl");
    if (!tl || !vm.classes.length) return;
    const t = document.createElement("template");
    t.innerHTML = timelineHTML(vm);
    const fresh = t.content.querySelector(".tl");
    tl.querySelector(".now")?.remove();
    const line = fresh?.querySelector(".now");
    if (line) tl.append(line);
    const hrs = fresh ? [...fresh.querySelectorAll(".hr")] : [];
    tl.querySelectorAll(".hr").forEach((h, i) => h.classList.toggle("hide", !!hrs[i]?.classList.contains("hide")));
  }

  function paint() {
    if (!built) return;
    const vm = m();
    syncReminders(vm);
    // a live refresh rebuilds these parts: the focused control comes back instead of focus falling to <body>
    keepFocus(sec, () => { paintIdent(vm); renderNeeds(); renderStrip(); renderRows(); renderRail(); });
  }

  sec.addEventListener("click", e => { const c = closest(e, "#c-strip .cchip[data-course]"); if (c?.dataset.course) ctx.go("courses", c.dataset.course); });

  return {
    show(_sub, first) {
      if (!built) build();
      paint();
      app.account.show(must("#c-today-slot"));
      if (first) anim($("#c-live-id"), [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { dur: 320, ease: E.out });
    },
    hide() { if (built) app.account.hide(must("#c-today-slot")); },
    onChange(_vm: ViewModel, c: Change) {
      if (!built) return;
      if (c.scopes.length && c.scopes.every(s => s === "clock")) { paintClock(); return; }
      if (c.scopes.some(s => ["run", "inbox", "calendar", "study", "materials", "review", "agent", "board", "notes", "plan", "todos"].includes(s))) paint();
    },
  };
}
