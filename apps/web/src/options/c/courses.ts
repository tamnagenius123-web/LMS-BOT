// Option C 「크롬」 — 과목, ported from trial C js/more.js: one card per course (status glyph + word, new count where
// 모름 is never 0, next class/deadline, the 4-stage pipeline), the 경제학 기초 lecture hub (player with ★ key
// segments, verbatim transcript, key-segment cards that go to the board or the note with their timecode), and the
// student's own materials. Attendance is never on the grid; U34.1 (F3-R11) puts a course's attendance opt-in state and
// attempt history, read-only, on that course's own page, with the switch itself in 설정.
// DP04.1 live: the grid's cards word the next date from the view model (후보 n · 확인 전, a confirmed day, 모름; never
// '마감' for a candidate), and #courses/<id> is the course's own page: its collection state from the stored round
// (collected · source unavailable · school login needed, with the one next step), its new items, its date candidates
// and the saved-lecture panel (course-lectures.ts) opened on that course.
import type { BoardItem, Change, CourseView, Source, ViewModel } from "../../core/types.js";
import { mountCourseLectures } from "../../course-lectures.js";
import { mountCourseAttendance } from "./attendance.js";
import type { AppC, ViewMod } from "./app.js";
import { $$, anim, cState, closest, E, esc, I, keepFocus, must, PIPE, replaceAddress, statusTag } from "./kit.js";
import { courseCount, courseWord, measuredRatio } from "./shell.js";
import { cardNote, courseStateWords, dateWords } from "./today-words.js";

const HUB = "ec";
const toSec = (t: string) => { const [a, b] = t.split(":").map(Number); return (a ?? 0) * 60 + (b ?? 0); };

export function initCourses(app: AppC): ViewMod {
  const { ctx } = app;
  const lectures = app.live() ? mountCourseLectures(document) : null;
  if (lectures) app.life.add(lectures.dispose);
  const m = () => app.m();
  let dirty = true, cur = "", sub: string | null = null, focusHead = false;
  // U117: a course the ready timetable does not have. The line stays until the student navigates again; keepGone carries
  // it across the hashchange that our own location.replace fires.
  let gone = "", keepGone = false;
  /** Back from a course page to the grid: that course's card takes focus (else it would fall to <body>). */
  let focusCard: string | null = null;

  function lines(s: Source) {
    return s.body.split("\n").map(l => /^\[(\d+:\d+)\]\s*(.*)$/.exec(l)).filter((x): x is RegExpExecArray => !!x).map(x => ({ t: x[1] ?? "", text: x[2] ?? "" }));
  }
  /** Live: each card is what the timetable said (name, weekday + period, room) and core's collection words; new items
   *  are 모름 until a stored round measures them; deadlines are body date candidates (확인 전) once that read answers
   *  (DP04.42). No lecture hub: there is no video or transcript source. */
  /** A first collection read the course's first inventory: nothing is 'new' yet, which is a known answer, not 모름. */
  const newsRow = (c: CourseView) => c.firstCollection
    ? `<div class="row2"><span class="tag line">첫 수집</span><span class="t-cap muted cc-lh">새 항목은 다음 수집부터 세요</span></div>`
    : `<div class="row2"><span class="bignum">${c.newCount == null ? "?" : c.newCount}</span><span class="t-cap muted cc-lh">새 항목${c.newCount == null ? "<br>모름 (0 아님)" : ""}</span></div>`;
  function liveCard(c: CourseView, vm: ViewModel): string {
    const where = [c.schedule, c.room].filter(Boolean).join(" · ") || "시간표에 요일·강의실 없음";
    return `<button class="ccard c-${c.swatch}" type="button" data-c="${esc(c.id)}">
        <div class="row2">${statusTag(cState(c), courseWord(vm, c))}</div>
        <h3>${esc(c.name)}</h3>
        ${newsRow(c)}
        <div class="kv"><span>다음 수업</span><span class="t-mono ks">${esc(c.next || "모름")}</span><span>날짜</span><span>${esc(dateWords(vm, c.id).line)}</span><span>수업</span><span>${esc(where)}</span></div>
        ${((note: string) => note ? `<p class="t-cap muted cc-cap">${esc(note)}</p>` : "")(cardNote(c))}${timesOf(c, vm)}</button>`;
  }
  /** U29.2: a course with clock times says where they came from; one without says it knows weekdays and periods only. */
  function timesOf(c: CourseView, vm: ViewModel): string {
    return c.meetings.some(x => x.start) && vm.periodCitation ? `<p class="t-cap muted cc-cite">수업 시각 · ${esc(vm.periodCitation)}</p>` : "";
  }
  /** #courses/<id>: one course from the timetable, its stored-round state and the entry points that exist for it. */
  function renderCourse(c: CourseView, vm: ViewModel) {
    const st = courseStateWords(vm, c), dw = dateWords(vm, c.id);
    const where = [c.schedule, c.room].filter(Boolean).join(" · ") || "시간표에 요일·강의실 없음";
    const inboxAv = vm.availability.inbox, items = vm.inbox.filter(x => x.courseId === c.id);
    const news = inboxAv.state === "ok" || inboxAv.state === "empty" ? (items.length ? `${items.length}건` : "이 과목의 새 항목 없음")
      : inboxAv.state === "loading" ? "읽는 중" : "모름";
    must("#v-courses").innerHTML = `<div class="view-inner course-page c-${c.swatch}" data-course-page="${esc(c.id)}">
      <a class="btn-link back" href="#courses">← 과목 전체</a>
      <header class="cp-head"><span class="sw" aria-hidden="true"></span><h2 class="t-section" tabindex="-1" id="c-course-h">${esc(c.name)}</h2>${statusTag(cState(c), courseWord(vm, c))}</header>
      <p class="t-cap muted cp-where">${esc(where)}${c.next ? ` · 다음 수업 ${esc(c.next)}` : ""} · ${c.meetings.some(x => x.start) && vm.periodCitation ? `수업 시각 ${esc(vm.periodCitation)}` : "교시 시각은 아직 몰라요"}</p>
      <section class="cp-state tone-${st.tone}" aria-labelledby="c-cp-state"><div><h3 id="c-cp-state">${esc(st.title)}</h3>${st.body ? `<p>${esc(st.body)}</p>` : ""}</div>${st.action ? `<button class="btn btn-sm" type="button" data-cp-go="${st.action.view}">${esc(st.action.label)}</button>` : ""}</section>
      <div class="cp-grid">
        <a class="cp-tile" href="#today"><span class="t-label">공지·과제</span><b>${esc(news)}</b><span class="t-cap muted">${esc(inboxAv.state === "ok" || inboxAv.state === "empty" ? "오늘의 새로 온 것에서 열어요" : inboxAv.reason)}</span></a>
        <a class="cp-tile" href="#calendar"><span class="t-label">날짜</span><b>${esc(dw.line)}</b><span class="t-cap muted">${esc(dw.kind === "candidates" ? "본문에서 찾은 날짜예요 · 캘린더에서 확인해요" : vm.availability.deadlines.reason)}</span></a>
        <a class="cp-tile" href="#notes"><span class="t-label">강의 노트</span><b>노트 열기</b><span class="t-cap muted">과목별 강의 노트와 복습 초안</span></a>
      </div>
      ${app.live() ? '<section class="cp-attend" aria-labelledby="c-cp-attend-h"></section>' : ""}
    </div>`;
    const attend = document.querySelector<HTMLElement>("#v-courses .cp-attend");
    if (attend) mountCourseAttendance(attend, c.id);
    if (lectures) { lectures.setCourses(vm.courses, c.id); must("#v-courses .view-inner").append(lectures.panel); }
    dirty = false;
    // a course page takes focus on its heading once (also when the timetable lands after the route), so keyboard and
    // screen-reader users land on what they opened
    if (focusHead) { focusHead = false; document.getElementById("c-course-h")?.focus(); }
  }
  function renderLive() {
    const vm = m(), av = vm.availability.courses;
    const one = sub && av.state === "ok" ? vm.courses.find(x => x.id === sub) : undefined;
    if (one) { renderCourse(one, vm); return; }
    // U117: only a ready timetable without the id counts as gone (a loading one keeps the id waiting). Focus moves only
    // when it was in this view or nowhere, never out of the palette or a dialog the student is using.
    let moveFocus = false;
    if (sub && av.state === "ok") {
      const active = document.activeElement;
      moveFocus = !active || active === document.body || !!active.closest("#v-courses");
      sub = null; focusHead = false; focusCard = null;
      gone = "이 과목은 지금 시간표에 없어요 · 과목 전체를 보여 드려요";
      ctx.ui.announce(gone);
      // replace, not push: Back goes to where the student was before the stale address; hashchange keeps the route in step
      replaceAddress("#courses", () => app.view === "courses" && !!gone && (keepGone = true));
    }
    const body = av.state === "ok" ? `<div class="cgrid">${vm.courses.map(c => liveCard(c, vm)).join("")}</div>`
      : `<div class="row unknown live-gap"><div><div class="row-meta"><span class="t-label">시간표</span><span class="tag line">${av.state === "loading" ? "확인 중" : av.state === "empty" ? "비어 있음" : "볼 수 없음"}</span></div><h3>${esc(av.reason)}</h3></div>${av.state === "loading" ? "" : `${av.state === "unavailable" && ctx.ui.retryReads ? '<button class="btn btn-ghost btn-sm" type="button" data-c-retry>다시 확인</button>' : ""}<a class="btn btn-ghost btn-sm" href="#settings">설정 열기</a>`}</div>`;
    must("#v-courses").innerHTML = `<div class="view-inner">
      <div class="sec-h"><h2 class="t-section" id="c-courses-h" tabindex="-1">과목</h2><span class="t-cap muted">${esc([vm.term?.label, courseCount(vm), vm.run.label, measuredRatio(vm)].filter(Boolean).join(" · "))}</span></div>
      ${gone ? `<p class="t-cap live-gone">${esc(gone)}</p>` : ""}${body}
      ${av.state === "ok" ? "" : `<p class="t-cap muted live-why c-courses-empty">${av.state === "empty" ? "학교가 과목을 올리면 과목마다 카드가 생겨요" : "시간표를 읽으면 과목마다 카드가 생겨요"} · 카드에서 수집 상태, 새 항목, 다음 수업과 본문의 날짜 후보를 봐요</p>`}
      ${av.state === "ok" ? `<p class="t-cap muted live-why">${esc(vm.availability.run.reason)}</p>` : ""}
      ${matSection(vm)}
    </div>`;
    if (lectures) { lectures.setCourses(vm.courses); must("#v-courses .view-inner").append(lectures.panel); }
    dirty = false;
    if (focusCard) { const id = focusCard; focusCard = null; document.querySelector<HTMLElement>(`#v-courses .ccard[data-c="${CSS.escape(id)}"]`)?.focus(); }
    if (moveFocus) document.getElementById("c-courses-h")?.focus();
  }
  function matSection(vm: ViewModel): string {
    return `<div class="sec-h hub-h"><h2 class="t-section">내 자료</h2><span class="t-mono ks muted">${vm.materials.length} · 직접 붙여넣은 공지·강의노트 · 이 브라우저에만</span><span class="r"><button class="btn btn-ghost btn-sm" type="button" data-mat-lib>자료함</button><button class="btn btn-sm" type="button" data-mat-add>자료 추가</button></span></div>
      <div class="mat-grid">${vm.materials.length ? vm.materials.slice(0, 6).map(x => `<button class="ccard c-lilac mat-card" type="button" data-mat-open="${esc(x.id)}"><div class="row2"><span class="tag line">${I.file}내 자료</span><span class="t-mono muted">${x.material.kind === "notice" ? "공지" : "강의노트"}</span></div><h3>${esc(x.material.title)}</h3><span class="t-cap muted">${esc(x.material.course)} · 날짜 ${x.analysis.dates.length}${x.analysis.dates.some(d => d.needsReview) ? " · 확인 필요" : ""} · ${x.published ? `읽음 ${x.read.length}/${x.analysis.units.length}` : "복습 초안"}</span></button>`).join("") : '<p class="t-cap muted">아직 없어요. 공지나 강의노트를 붙여넣으면 날짜 후보와 읽기 단위를 만들어 드려요.</p>'}</div>`;
  }
  function render() {
    if (app.live()) { renderLive(); return; }
    const vm = m(), hub = vm.courses.find(c => c.id === HUB);
    const seg0 = vm.segments[0], src = seg0 ? vm.sources[seg0.sourceId] : undefined;
    const total = toSec(/(\d+:\d+)/.exec(vm.fleet.subWorkers.find(w => w.parent === HUB && w.status === "done")?.detail ?? "")?.[1] ?? "52:10");
    const pct = (t: string) => Math.min(99, toSec(t) / total * 100);
    cur = cur || seg0?.timecode || "";
    must("#v-courses").innerHTML = `<div class="view-inner">
      <div class="sec-h"><h2 class="t-section" id="c-courses-h" tabindex="-1">과목</h2><span class="t-cap muted">${vm.courses.length}과목 · ${esc(vm.run.label)}</span></div>
      <div class="cgrid">${vm.courses.map(c => `<button class="ccard c-${c.swatch}" type="button" data-c="${c.id}">
        <div class="row2">${statusTag(cState(c), c.statusWord)}<span class="t-mono muted">${esc(c.collectedAt)}</span></div>
        <h3>${esc(c.name)}</h3>
        <div class="row2"><span class="bignum">${c.newCount == null ? "?" : c.newCount}</span><span class="t-cap muted cc-lh">새 항목${c.newCount == null ? "<br>모름 (0 아님)" : ""}</span></div>
        <div class="kv"><span>다음 수업</span><span class="t-mono ks">${esc(c.next)}</span><span>다음 마감</span><span>${esc(c.due)}</span><span>수업</span><span>${esc(c.schedule)} · ${esc(c.room)}</span></div>
        <div><div class="mp">${c.stages.map(p => `<i class="${PIPE[p]}"></i>`).join("")}</div><div class="mpl"><span>로그인</span><span>목록</span><span>본문</span><span>요약</span></div></div></button>`).join("")}</div>
      ${hub && src ? `<div class="sec-h hub-h"><h2 class="t-section">${esc(hub.name)} · 강의 영상</h2><span class="t-mono ks muted">${esc(src.title.split(" · ")[1] ?? "")} · 영상 확보 → 음성 → 전사 → 핵심 구간 → 공지 대조</span></div>
      <div class="hub">
        <div class="player"><div class="slide"><h4>${esc(vm.notes.pages["lec13"]?.title ?? "강의")}</h4><div class="fx">ε = %ΔQ ÷ %ΔP</div><p>기말 계산 문제 1문항 · 교재 p.142</p></div>
          <div class="ctl"><button type="button" aria-label="재생" data-play>${I.play}</button><span class="t-mono" id="c-pl-t">${esc(cur)}</span><div class="sc"><span class="pl" id="c-pl-bar" style="width:${pct(cur)}%"></span>${vm.segments.map(s => `<span class="mk" style="left:${pct(s.timecode)}%" data-seek="${esc(s.timecode)}" title="핵심 구간 ${esc(s.timecode)}">★</span>`).join("")}</div><span class="t-mono">${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}</span></div></div>
        <div class="tscript"><h4>전사 · 그대로 <span class="tag line tr-tag">교정 제안은 옆에만</span></h4><div class="ls">
          ${lines(src).map(l => `<button class="ln ${l.t === cur ? "on" : ""}" type="button" data-seek="${esc(l.t)}"><span class="t-mono">${esc(l.t)}</span><span>${esc(l.text)}</span></button>`).join("")}</div>
          <div class="tr-src">${`<div class="src"><b>원문</b><span>${esc(src.label)}</span><span class="sep">·</span><button type="button" data-src="${esc(src.id)}">본문 확인</button></div>`}</div></div>
        <div class="segs-row">${vm.segments.map(s => `<div class="kseg" role="group" aria-label="핵심 구간 ${esc(s.timecode)}"><button type="button" class="kseg-seek" data-seek="${esc(s.timecode)}"><span class="t-mono">★ ${esc(s.timecode)}</span><b>${esc(s.title)}</b><span class="why">${esc(s.why)}</span></button><span class="derived"><span class="orb orb-mini"></span>파생 · 고른 이유 있음</span><span class="acts"><button class="btn btn-ghost btn-xs" type="button" data-to="board" data-tc="${esc(s.timecode)}">보드에</button><button class="btn btn-ghost btn-xs" type="button" data-to="notes" data-tc="${esc(s.timecode)}">노트에</button></span></div>`).join("")}</div>
      </div>` : ""}
      ${matSection(vm)}
    </div>`;
    dirty = false;
  }
  function seek(t: string) {
    cur = t;
    const total = toSec(/(\d+:\d+)/.exec(m().fleet.subWorkers.find(w => w.parent === HUB && w.status === "done")?.detail ?? "")?.[1] ?? "52:10");
    const bar = document.getElementById("c-pl-bar"), lab = document.getElementById("c-pl-t");
    if (lab) lab.textContent = t;
    if (bar) { const to = Math.min(99, toSec(t) / total * 100) + "%"; anim(bar, [{ width: bar.style.width || "0%" }, { width: to }], { dur: 280, ease: E.io }); bar.style.width = to; }
    $$("#v-courses .tscript .ln").forEach(l => l.classList.toggle("on", l.dataset.seek === t));
  }
  function send(to: string, tc: string) {
    const vm = m(), s = vm.segments.find(x => x.timecode === tc), src = s && vm.sources[s.sourceId]; if (!s || !src) return;
    const line = src.body.split("\n").find(l => l.startsWith(`[${tc}]`))?.replace(/^\[\d+:\d+\]\s*/, "") ?? s.title;
    if (to === "board") {
      const id = "seg-" + tc.replace(":", ""), maxY = Math.max(0, ...vm.board.items.map(i => i.y));
      const item: BoardItem = { id, type: "card", x: 64, y: maxY + 240, kind: "강의", courseId: src.courseId ?? HUB, title: s.title, body: s.why, sourceId: src.id, sourceLabel: `원문 · ${src.label.split(" · ")[0]} · ${tc} · 전사`, timecode: tc, from: null, by: "student" };
      const inv = ctx.actions.board.apply({ op: "add-item", item });
      app.toast(inv ? "보드에 구간 카드로 올렸어요" : "이미 보드에 있는 구간이에요", { mono: "▶ " + tc, undo: inv ? () => ctx.actions.board.apply(inv) : undefined });
    } else {
      const note = vm.notes.pages["lec13"]; if (!note) return;
      const after = note.blocks.at(-2)?.id ?? null;
      const inv = ctx.actions.notes.apply({ op: "insert", noteId: note.id, afterId: after, block: { id: "seg-" + tc.replace(":", ""), type: "segment", text: line, sourceIds: [src.id], caption: `${src.title.split(" · ")[1] ?? "강의 영상"} · ${tc} · 전사`, by: "student", provenance: "original" } });
      app.toast(inv ? `노트 ‘${note.title}’에 전사 구간으로 붙였어요` : "이미 노트에 있는 구간이에요", { mono: "▶ " + tc, undo: inv ? () => ctx.actions.notes.apply(inv) : undefined });
    }
  }
  must("#v-courses").addEventListener("click", e => {
    if (closest(e, "[data-c-retry]")) { ctx.ui.retryReads?.(); return; }
    const go = closest(e, "[data-cp-go]"); if (go) { ctx.go(go.dataset.cpGo === "settings" ? "settings" : "today"); return; }
    const to = closest(e, "[data-to]"); if (to) { send(to.dataset.to ?? "", to.dataset.tc ?? ""); return; }
    const sk = closest(e, "[data-seek]"); if (sk) { seek(sk.dataset.seek ?? ""); return; }
    if (closest(e, "[data-play]")) { app.toast(`${cur}부터 재생 · 전사 줄이 같이 움직여요`, { mono: "데모" }); return; }
    const card = closest(e, ".ccard[data-c]"); if (!card) return;
    const c = m().courses.find(x => x.id === card.dataset.c); if (!c) return;
    // live: every card opens the course's own page, which carries its next step (log in again, collect again)
    if (app.live()) { ctx.go("courses", c.id); return; }
    if (c.status === "awaiting-auth") app.overlays.takeover.open();
    else if (c.status === "failed") ctx.actions.run.retry(c.id);
    else if (c.id === HUB) document.querySelector(".hub")?.scrollIntoView({ block: "start", behavior: "smooth" });
    else app.toast(`${c.name} 허브 — 데모는 ${m().courses.find(x => x.id === HUB)?.name ?? ""}만 열려 있어요`);
  });

  return {
    show(next) {
      if (keepGone && !next) keepGone = false; else gone = "";
      const moved = app.live() && next !== sub, prev = sub; sub = app.live() ? next : null;
      focusHead = moved && !!sub;
      focusCard = moved && !sub && prev ? prev : null;
      if (moved || dirty || !document.querySelector("#v-courses .cgrid, #v-courses .course-page")) render();
    },
    hide() { lectures?.clear(); dirty = true; gone = ""; keepGone = false; },
    onChange(_vm: ViewModel, c: Change) {
      if (!c.scopes.some(s => ["run", "review", "materials", "inbox", "prefs"].includes(s))) return;
      if (app.view === "courses") keepFocus(must("#v-courses"), render); else dirty = true;
    },
  };
}
