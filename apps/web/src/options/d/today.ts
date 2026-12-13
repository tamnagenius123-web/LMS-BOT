// 오늘 — identity hero, the needs-you band, the course strip (+ agents room: fleet × pipeline gantt), the inbox
// rows with their 원문 line, and the rail (classes, deadlines, own to-dos, materials, continue). Ported from
// trial D js/today.js; rows, counts and states come from ctx.model, every change from ctx.actions.
// DP03.3: the bands carry core's data-lms-region names (the first-run landing reads them): hero (.id-l), needs, strip,
// inbox, classes and deadlines (in the rail's template), agent (#d-ms-today, the one mascot's 오늘 slot); every course
// chip carries data-lms-item. Attributes only: no markup or style of D's changes with them.
import type { Change, CourseView, InboxItemView, NeedView, ViewModel } from "../../core/types.js";
import type { AppD, ViewMod } from "./app.js";
import {
  $, $$, anim, beat, cc, closest, done, draw, E, esc, hm, icon, KIND, kindWord, materialQuote, must, orb, quoteHtml,
  reduced, reel, roundedPath, splitGlyphs, srcLine, srcRef, stagger, stChip, STATUS_ORDER, svgEl, toast, toHours,
} from "./kit.js";
import { initTodayLive } from "./today-live.js";

const H0 = 9, H1 = 17, PX = 54;

export function initToday(app: AppD): ViewMod {
  const { ctx, life } = app;
  let host: HTMLElement;
  const S = { filter: null as string | null, sel: 0, multi: new Set<string>(), kbd: false, roomOpen: false, phase: "", pendingResume: false, removing: 0 };
  const m = () => app.m();

  // ---------- derived copy ----------
  const cancelCount = (vm: ViewModel) => vm.classes.filter(c => c.state === "cancelled").length;
  function heroHTML(vm: ViewModel) {
    if (vm.loading) return `07:30 수집 <span class="stk">중</span>`;
    if (vm.run.stale) return `오늘 새로 온 것 <span class="stk">모름</span>`;
    return `오늘 새로 온 <span class="stk">${vm.inboxTotal}건</span> · 휴강 ${cancelCount(vm)}`;
  }
  function subHTML(vm: ViewModel) {
    const missing = vm.run.unknown.map(c => `${esc(c.name)}(${esc(c.statusWord)})`).join(", ");
    if (vm.loading) return `<span class="drv">${orb("working")}수집 중</span><span>끝난 과목부터 보여줘요 · <b>${esc(vm.run.ratio)}</b></span>`;
    if (vm.run.stale) return `<span class="drv ghost">${orb()}지난 수집 ${vm.inboxTotal}건</span><span><b class="num">${esc(vm.run.staleAt ?? "")}</b> 기준 · 새 항목은 0이 아니라 모름</span><span class="sep">·</span><span class="soft">${esc(vm.run.verdict)} · 수집 <span class="num">${esc(vm.run.ratio)}</span></span>`;
    const resumed = vm.run.handoff.phase === "resumed";
    return `<span class="drv">${orb()}파생 · 근거 ${vm.inboxTotal}</span><span>07:30 수집${resumed ? ` + <span class="num">${esc(vm.clock.time)}</span> 재개` : ""} · <b>${esc(vm.run.verdict)} ${esc(vm.run.ratio)}</b></span>${missing ? `<span class="sep">·</span><span class="soft">요약에서 빠진 과목: ${missing}</span>` : ""}`;
  }

  // ---------- needs-you ----------
  const NEED_ICON = { login: "lock", budget: "clock", draft: "note", candidate: "cal", retry: "retry", account: "lock" } as const;
  const NEED_WORD = { login: "로그인", budget: "한도", draft: "초안 확인", candidate: "날짜 후보", retry: "수집 멈춤", account: "계정" } as const;
  function needHTML(n: NeedView, all: NeedView[]) {
    const vm = m(), rest = all.length - 1, live = vm.source === "live";
    const parts = n.meta.split(" → ");
    // live needs name no course (they are about the student account): an account mark, never a course's colour
    const mark = live && !n.courseIds.length ? `<span class="tk">${icon("link", "s")}</span>` : `<span class="sw ${cc(app.course(n.courseIds[0] ?? ""))}"></span>`;
    const trace = n.key === "login"
      ? `<ol class="nd-trace" aria-label="멈춘 기록">${parts.map((t, i) => `<li><span class="tk">${icon(i === parts.length - 1 ? "pause" : i === 0 ? "clock" : "retry", "s")}</span>${i === 0 ? `<span class="num">${esc(vm.run.handoff.since)}</span> ` : ""}${esc(t)}</li>`).join("")}</ol>`
      : `<div class="nd-trace nd-trace-c">${mark}${esc(n.meta)}</div>`;
    const wait = n.wait ? ` · <span class="num">${esc(vm.run.handoff.since)}</span>부터 <b class="num" id="d-nd-wait">${esc(n.wait)}</b> 대기` : "";
    return `<section class="needs" id="d-needs" data-need="${esc(n.id)}" aria-label="${live ? "필요해요 · 학생 계정" : "지금 필요해요"}">
      <span class="need-rule"></span>
      <div class="nd-main">
        <div class="nd-top"><span class="need-chip">${icon(NEED_ICON[n.key], "s")}${esc(n.chip)}</span><span class="t-cap muted">${live ? "학생 계정" : NEED_WORD[n.key]} · 대기열 1/${all.length}</span></div>
        <h2 class="t-title nd-title">${esc(n.title)}</h2>
        <p class="t-label soft nd-cons">${esc(n.why)}${wait}</p>
      </div>
      ${trace}
      <div class="nd-act">
        <button type="button" class="btn" data-need-go="${esc(n.id)}">${esc(n.primary)} <span class="arr">→</span></button>
        ${rest > 0 ? `<button type="button" class="btn quiet sm" id="ndMore" aria-expanded="false">+${rest} 확인할 것 ${icon("chevd", "s")}</button>` : ""}
      </div>
      <div class="nd-pop" id="d-nd-pop" hidden>${all.slice(1).map(x => `<button type="button" class="nd-pop-row" data-need-go="${esc(x.id)}"><span class="sw ${cc(app.course(x.courseIds[0] ?? ""))}"></span><span><b>${esc(x.title)}</b><small>${esc(x.consequence)}</small></span><span class="lnk">${esc(x.primary)} ${icon("chev", "s")}</span></button>`).join("")}</div>
    </section>`;
  }
  function needAction(id: string | undefined, from?: HTMLElement) {
    const n = m().needs.find(x => x.id === id);
    if (!n) return;
    if (n.target.kind === "handoff") app.openTakeover();
    else if (n.target.kind === "view") app.go(n.target.view, n.target.sub ?? null);
    else if (n.target.kind === "connect") ctx.ui.openConnect(from);
  }

  // ---------- strip ----------
  function chipHTML(c: CourseView) {
    // live: even a collected course's new items are 모름 (no notice is read yet), so the tail says what is unknown
    const tail = c.newCount === null ? `<span class="cn-z">${c.status === "collecting" || c.status === "verifying" ? "…" : app.live() ? "새 항목 모름" : "모름"}</span>`
      : c.newCount ? `<b class="cn-n num">+${c.newCount}</b>` : '<span class="cn-z">새 항목 없음</span>';
    return `<button type="button" class="cchip ${cc(c)}" data-course="${esc(c.id)}" data-lms-item data-st="${c.status}" aria-pressed="${S.filter === c.id}" aria-label="${esc(c.name)} ${esc(c.statusWord)}">
      <span class="cc-top"><span class="sw"></span><span class="cc-name">${esc(c.name)}</span>${c.status === "awaiting-auth" ? '<span class="need-badge dot" aria-hidden="true"></span>' : ""}</span>
      <span class="cc-bot">${stChip(c)}${tail}</span></button>`;
  }
  const sorted = () => [...m().courses].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);

  // ---------- rows ----------
  const visible = () => m().inbox.filter(i => !S.filter || i.courseId === S.filter);
  function itemHTML(it: InboxItemView) {
    const c = app.course(it.courseId), k = KIND[it.kind], src = it.source, vm = m();
    const video = src.kind === "video";
    const cand = it.kind === "영상에서만" ? vm.candidates.find(x => x.sourceId === it.sourceId) : undefined;
    const hint = ["강의일 기준", "오늘 기준"];
    const candHTML = cand ? cand.confirmed
      ? `<div class="it-cand"><span class="chip st-ok">${icon("check", "s")}${esc(cand.confirmed.label)}로 직접 확정</span><button type="button" class="lnk" data-act="uncand" data-cand="${esc(cand.id)}">${icon("undo", "s")}되돌리기</button></div>`
      : `<div class="it-cand"><span class="t-cap muted">후보</span>${cand.options.map((o, i) => `<button type="button" class="cand-b" data-act="cand" data-cand="${esc(cand.id)}" data-i="${i}">${esc(o.label)} <small>${hint[i] ?? ""}</small></button>`).join("")}</div>` : "";
    const lms = it.action?.target.kind === "lms" ? it.action : null;
    return `<article class="item ${cc(c)} ${it.fresh ? "fresh" : ""}" data-id="${esc(it.id)}" data-course="${esc(it.courseId)}" tabindex="0" aria-label="${esc(c.name)} ${esc(kindWord(it))} ${esc(it.title)}">
      <div class="it-kind"><span class="kind k-${k.k}">${icon(k.ic, "s")}${esc(kindWord(it))}</span></div>
      <div class="it-body">
        <div class="it-h"><span class="it-course"><span class="sw"></span>${esc(c.name)}</span><span class="sep">·</span><span class="num muted">${esc(it.time)}</span>${it.kind === "영상에서만" ? '<span class="only-v">공지에 없음</span>' : ""}${it.stale ? '<span class="only-v">지난 수집</span>' : ""}</div>
        <h3 class="t-title it-title">${esc(it.title)}</h3>
        <p class="it-sum"><span class="drv">${orb()}파생</span><span>${esc(it.summary)}</span></p>
        <blockquote class="quote">${src.timecode ? `<button type="button" class="tc" data-act="source">${icon("play", "s")}<span class="num">${esc(src.timecode)}</span></button>` : ""}${video ? "“" : ""}${quoteHtml(src)}${video ? "”" : ""}</blockquote>
        ${srcLine(src.label, 'data-act="source"')}
        ${it.why ?? src.note ? `<p class="it-why">${icon("eye", "s")}<span>${esc(it.why ?? src.note ?? "")}</span></p>` : ""}
        ${candHTML}
      </div>
      <div class="it-act">
        <button type="button" class="act" data-act="board" title="보드에 올리기 (B)">${icon("board")}<span>보드에</span><kbd>B</kbd></button>
        <button type="button" class="act" data-act="note" title="노트에 담기 (N)">${icon("note")}<span>노트에</span><kbd>N</kbd></button>
        ${it.kind === "복습" ? `<button type="button" class="act" data-act="review" title="초안 검토">${icon("eye")}<span>검토</span></button>`
          : it.kind === "영상에서만" ? `<button type="button" class="act" data-act="calendar" title="캘린더에서 확정 (C)">${icon("cal")}<span>확정</span><kbd>C</kbd></button>` : ""}
        ${lms ? `<a class="act" href="#courses/${esc(it.courseId)}" data-act="lms" title="${esc(lms.target.kind === "lms" ? lms.target.label : "")}">${icon("ext")}<span>LMS에서 제출 ↗</span></a>` : ""}
        <button type="button" class="act quiet" data-act="seen" title="봤어요 (⌫)">${icon("check")}<span>봤어요</span></button>
      </div>
    </article>`;
  }

  // ---------- rail ----------
  function railHTML(vm: ViewModel) {
    const y = (hh: number) => (hh - H0) * PX;
    const hours = Array.from({ length: H1 - H0 + 1 }, (_, i) => H0 + i);
    const classes = vm.classes.map(k => {
      const c = app.course(k.courseId), range = `${hm(k.start)}–${hm(k.end)}`;
      const note = k.state === "cancelled" ? `<span class="tape">휴강</span><button type="button" class="ev-note" ${k.sourceId ? srcRef(k.sourceId) : ""}>공지 본문에서 판정 · 원문 보기</button>`
        : k.state === "unknown" ? `<span class="ev-note">${icon("lock", "s")}공지 확인 전 · ${esc(c.statusWord)}</span>`
        : `<span class="ev-note">${esc(k.note.split(" · ").slice(1).join(" · "))}</span>`;
      return `<div class="tl-ev ${cc(c)} ${k.state === "cancelled" ? "cancel" : ""}" style="top:${y(k.start)}px;height:${(k.end - k.start) * PX - 4}px" data-course="${esc(k.courseId)}"><span class="ev-r1"><b>${esc(c.name)}</b><span class="num">${range}</span></span>${note}</div>`;
    }).join("");
    const dl = vm.deadlines.map(d => {
      const c = app.course(d.courseId);
      return `<div class="dl ${cc(c)}"><span class="dl-n t-num-m">${esc(d.dday.replace("-", "‑"))}</span><div><b class="t-title">${esc(d.title)}</b><span class="t-label soft">${esc(c.name)} · <span class="num">${esc(d.when)}</span></span><small class="t-cap muted">${d.stale ? icon("lock", "s") : ""}${esc(d.note)}</small></div></div>`;
    }).join("");
    const open = vm.todos.filter(t => !t.done), fin = vm.todos.filter(t => t.done);
    const todo = (t: ViewModel["todos"][number]) => `<label class="todo ${t.done ? "checked" : ""}" data-id="${esc(t.id)}"><input type="checkbox" class="sr" ${t.done ? "checked" : ""}><span class="box">${icon("check", "s")}</span><span class="tx">${esc(t.text)}</span><span class="sw ${cc(app.course(t.courseId))}"></span></label>`;
    const now = toHours(vm.clock.time);
    return `
      <section class="rcard" data-lms-region="classes">
        <header class="sec-h"><h3 class="t-section">오늘 수업</h3><span class="sp"></span><span class="t-cap muted">유세인트 시간표</span></header>
        <div class="tl" style="height:${(H1 - H0) * PX}px">
          ${hours.map(hh => `<span class="tl-h num" style="top:${y(hh)}px">${String(hh).padStart(2, "0")}</span>`).join("")}
          ${classes}
          ${now >= H0 && now <= H1 ? `<div class="tl-now" style="top:${y(now)}px"><b class="num">${esc(vm.clock.time)}</b></div>` : ""}
        </div>
        ${now < H0 ? `<p class="tl-off t-cap muted">지금 <span class="num">${esc(vm.clock.time)}</span> · 첫 수업 전이에요</p>` : now > H1 ? `<p class="tl-off t-cap muted">지금 <span class="num">${esc(vm.clock.time)}</span> · 오늘 수업이 끝났어요</p>` : ""}
      </section>
      <section class="rcard" data-lms-region="deadlines">
        <header class="sec-h"><h3 class="t-section">다가오는 마감</h3><span class="sp"></span><a class="lnk" href="#calendar" data-go="calendar">캘린더 ${icon("chev", "s")}</a></header>
        <div class="dls">${dl}</div>
      </section>
      <section class="rcard">
        <header class="sec-h"><h3 class="t-section">내 할 일</h3><span class="sp"></span><span class="t-cap muted" id="d-todo-cnt"><span class="num" data-v="${fin.length}">${fin.length}</span>/${vm.todos.length}</span></header>
        <div class="todos" id="d-todos">${open.map(todo).join("")}</div>
        <div class="todos-done" id="d-todos-done" ${fin.length ? "" : "hidden"}><span class="t-cap muted">끝낸 것</span>${fin.map(todo).join("")}</div>
      </section>
      <section class="rcard mats">
        <header class="sec-h"><h3 class="t-section">내 자료</h3><span class="sp"></span><button type="button" class="lnk" data-mat-add>${icon("plus", "s")}자료 추가</button></header>
        ${matsHTML(vm)}
      </section>
      <section class="rcard cont">
        <header class="sec-h"><h3 class="t-section">이어서 하기</h3></header>
        <a class="cont-card" href="#board" data-go="board">
          <span class="mini-board" aria-hidden="true"><i class="mb-f"></i><i class="mb-c a"></i><i class="mb-c b"></i><i class="mb-s"></i><i class="mb-s s2"></i><svg viewBox="0 0 200 110"><path d="M70 40 C100 40 104 70 132 70" /></svg></span>
          <span><b class="t-title">${esc(vm.board.title)}</b><small class="t-cap muted">${esc(vm.board.subtitle)} · 카드 ${vm.board.items.length}</small></span>${icon("chev")}
        </a>
      </section>`;
  }
  function matsHTML(vm: ViewModel) {
    if (!vm.materials.length) return `<p class="t-label muted mat-empty">공지나 강의노트를 붙여넣으면 날짜 후보와 읽기 단위를 만들어요. 이 브라우저에만 저장돼요.</p>`;
    return `<div class="mat-l">${vm.materials.slice(0, 3).map(x => {
      const d = x.analysis.dates[0], units = x.analysis.units.length;
      return `<article class="mat-i">
        <div class="mat-h"><b class="t-title">${esc(x.material.title)}</b>${x.unsaved ? '<span class="chip st-wait">이 탭에만</span>' : ""}</div>
        <span class="t-cap muted">${esc(x.material.course)} · ${x.material.kind === "transcript" ? "강의 전사" : "공지"} · 날짜 ${x.analysis.dates.length} · 읽음 ${x.read.length}/${units}</span>
        ${d ? `<div class="mat-d"><span class="chip ${d.needsReview ? "st-draft" : "st-ok"}">${icon("cal", "s")}${esc(d.date ?? "날짜 미정")}${d.time ? " " + esc(d.time) : ""}${d.needsReview ? " · 확인 필요" : ""}</span></div>
          <blockquote class="quote">${materialQuote(x.material.body, d.start, d.end)}</blockquote>` : '<p class="t-cap muted">날짜를 찾지 못했어요 · 읽기 단위로만 나눴어요</p>'}
        <div class="mat-a">${d ? `<button type="button" class="btn sm ghost" data-mat-src="${esc(x.id)}" data-start="${d.start}" data-end="${d.end}">원문 보기</button>` : ""}<a class="btn sm ghost" href="#notes/mat-${esc(x.id)}" data-go="notes" data-sub="mat-${esc(x.id)}">${icon("note", "s")}노트에서 읽기</a></div>
      </article>`;
    }).join("")}${vm.materials.length > 3 ? `<button type="button" class="lnk" data-mat-lib>자료함에서 ${vm.materials.length - 3}개 더 ${icon("chev", "s")}</button>` : ""}</div>`;
  }

  /** The normal URL's 오늘 (today-live.ts): built from core's live model only, sharing the band, chips and materials. */
  const lv = initTodayLive(app, { needHTML, chipHTML, matsHTML });

  // ---------- agents room: fleet tree × pipeline gantt ----------
  const STAGE_NAMES = ["로그인", "목록", "본문", "요약"];
  const T1 = 150;
  const secs = (t: string) => { const [, mm, ss] = t.split(":"); return (Number(mm ?? 30) - 30) * 60 + Number(ss ?? 0); };
  /** Seconds into the 07:30 window for 'now' while the run is still going (?state=loading: 07:31); otherwise the
   *  record is closed and 'now' sits past the break at the right edge. The scrubber never goes past now. */
  function nowIn(vm: ViewModel): number | null {
    if (!vm.loading && vm.run.phase !== "collecting") return null;
    const [hh, mm] = vm.clock.time.split(":"), s = hh === "07" ? (Number(mm) - 30) * 60 : -1;
    return s > 0 && s < T1 ? s : null;
  }
  const stamp = (t: number) => `07:${String(30 + Math.floor(t / 60)).padStart(2, "0")}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
  interface Lane { id: string; course: CourseView; sub: boolean; name: string; note: string; word: string; bars: { n: string; a: number; b: number; f: string }[]; wait?: string; unknown?: string; status: string }
  function lanes(vm: ViewModel): Lane[] {
    const out: Lane[] = [], now = nowIn(vm);
    for (const c of vm.courses) {
      const end = c.status === "collected" ? Math.max(40, Math.min(110, secs(c.collectedAt))) : 70;
      const bars: Lane["bars"] = [];
      c.stages.forEach((s, i) => {
        if (s === "none") return;
        const a = 12 + ((end - 12) * i) / 4, b = 12 + ((end - 12) * (i + 1)) / 4;
        // a stage still running reaches up to now: it has no end yet
        bars.push({ n: STAGE_NAMES[i] ?? "", a, b: s === "wait" ? 41 : s === "run" && now !== null ? Math.max(b, now) : b, f: s === "fail" || s === "wait" ? "fail" : s === "run" ? "live" : "" });
      });
      const ln: Lane = { id: c.id, course: c, sub: false, name: c.name, note: "", word: c.statusWord, bars, status: c.status };
      if (c.status === "awaiting-auth") ln.wait = vm.run.handoff.wait;
      if (c.status === "failed") ln.unknown = "새 항목 모름";
      out.push(ln);
      for (const w of vm.fleet.subWorkers.filter(x => x.parent === c.id)) {
        const sb: Lane["bars"] = w.status === "done" ? [{ n: w.name.split(" · ")[0] ?? w.name, a: end - 10, b: Math.min(T1 - 8, end + 38), f: "" }]
          : w.status === "review" ? [{ n: "복습 초안", a: Math.min(T1 - 40, end + 38), b: Math.min(T1 - 4, end + 70), f: "draft" }] : [];
        // core parks a worker whose course is not where the story put it (status 'scheduled', the course's word):
        // its fixture detail (e.g. a 10:00 retry) does not hold then, so the card shows only what core says
        const parked = w.status === "scheduled" && w.word === c.statusWord;
        out.push({ id: w.id, course: c, sub: true, name: w.name, note: parked ? w.time : `${w.detail} · ${w.time}`, word: w.word, bars: sb, status: w.status, unknown: w.status === "scheduled" ? w.word : undefined });
      }
    }
    return out;
  }
  function roomHTML(vm: ViewModel) {
    const L = lanes(vm), x = (s: number) => (s / T1) * 100, now = nowIn(vm), tEnd = now ?? T1;
    const cards = L.map(ln => {
      const c = ln.course;
      const pill = ln.sub ? (ln.status === "review" ? `<span class="status st-draft">${esc(ln.word)}</span>` : ln.status === "done" ? `<span class="status st-ok">${esc(ln.word)}</span>` : ln.status === "wait" ? `<span class="status s-need">${esc(ln.word)}</span>` : `<span class="status">${esc(ln.word)}</span>`)
        : c.status === "awaiting-auth" ? '<span class="status s-need">필요해요</span>' : c.status === "failed" ? '<span class="status fail">실패</span>' : c.status === "collected" ? '<span class="status done">수집됨</span>' : `<span class="status">${esc(c.statusWord)}</span>`;
      const line = ln.sub ? esc(ln.note) : c.status === "awaiting-auth" ? "세션 만료 · 자동 로그인 1회 · 멈춤" : c.status === "failed" ? "본문 단계에서 멈춤 · 새 항목 모름" : c.status === "collected" ? `새 항목 ${c.newCount === null ? "모름" : `${c.newCount}건`} · <span class="num">${esc(c.collectedAt)}</span>` : esc(c.caption);
      const act = !ln.sub && c.status === "awaiting-auth" ? '<button type="button" class="btn sm volt" data-act="takeover">이어받기</button>' : !ln.sub && c.status === "failed" ? `<button type="button" class="btn sm ghost" data-act="retry" data-course="${esc(c.id)}" title="이 과목만 다시">다시</button>` : "";
      const lit = !ln.sub && c.status === "awaiting-auth" ? "waitlit" : "";
      return `<article class="agent-card fl-card ${ln.sub ? "sub" : ""} ${lit} ${cc(c)}" data-lane="${esc(ln.id)}" data-course="${esc(c.id)}">
        <h4><span class="fl-n">${ln.sub ? "" : '<span class="sw"></span>'}${esc(ln.name)}</span>${pill}</h4>
        <p class="model">${line}</p>${act}</article>`;
    }).join("");
    // a stage bar carries both marks and CSS shows one: ✓ once the stage has ended at the scrubbed time, the in-progress
    // arc while it runs (.live), none before it starts (.future); a failure keeps its ✕ and a draft has no mark
    const mark = (f: string) => f === "fail" ? icon("x", "s") : f === "draft" ? "" : `<span class="gm-done">${icon("check", "s")}</span><span class="gm-run">${icon("spin", "s")}</span>`;
    const lanesHTML = L.map(ln => `<div class="g-lane ${ln.sub ? "sub" : ""}" data-lane="${esc(ln.id)}">${ln.bars.map((b, i) => `<span class="bar g-bar ${b.f}" data-lane="${esc(ln.id)}" data-i="${i}" data-a="${b.a}" data-b="${b.b}"${b.f === "live" ? ' data-run="1"' : ""} style="left:${x(b.a)}%;width:calc(${x(b.b - b.a)}% - 3px)"><span>${mark(b.f)}${esc(b.n)}</span></span>`).join("")}
        ${ln.wait ? `<span class="g-wait" style="left:${x(58)}%"><span>${icon("lock", "s")}<b class="num">${esc(ln.wait)}</b> 대기 · 사람을 기다려요</span></span>` : ""}
        ${ln.unknown ? `<span class="g-unknown" style="left:${x(ln.sub ? 20 : 72)}%">${esc(ln.unknown)}</span>` : ""}</div>`).join("");
    const ticks = [0, 30, 60, 90, 120].filter(s => now === null || Math.abs(s - now) >= 20).map(s => `<span class="num" style="left:${x(s)}%">${stamp(s)}</span>`).join("")
      + (now !== null ? `<span class="g-nowlbl in num" style="left:${x(now)}%">${esc(vm.clock.time)} 지금</span>` : "");
    const subs = vm.fleet.subWorkers.length;
    return `<section class="room" id="d-room" aria-label="에이전트 룸">
      <header class="room-h">
        <div><h3 class="t-section">에이전트 룸</h3><p class="t-label">과목마다 수집 워커 하나가 동시에 돌아요. 멈춘 곳은 사람을 기다리고, 못 읽은 곳은 0이 아니라 ‘모름’이에요.</p></div>
        <span class="sp"></span>
        <div class="room-meta"><span><b class="num">${vm.courses.length}</b> 워커 · <b class="num">${subs}</b> 하위</span><span><b class="num">${vm.run.collected}</b> 수집됨</span><span><b class="num">${vm.run.counts["awaiting-auth"]}</b> 필요해요</span><span class="num">${esc(vm.run.cost)}</span></div>
        <button type="button" class="btn sm ghost-d" id="d-room-close">접기 <kbd>F</kbd></button>
      </header>
      <div class="room-grid">
        <div class="fl-col">
          <article class="agent-card fl-parent" id="d-fl-parent">
            <h4><span class="fl-n">${orb()}${esc(vm.run.label)}</span><span class="status">${esc(vm.run.verdict)} ${esc(vm.run.ratio)}</span></h4>
            <p class="model">run ${esc(vm.run.id)} · <span class="num">${esc(vm.run.window)}</span></p>
            <p class="fl-cost"><span class="num">${esc(vm.run.duration)}</span><span class="num">${esc(vm.run.cost)} / ${esc(vm.run.budget)}</span></p>
          </article>
          <div class="fl-kids">${cards}</div>
        </div>
        <div class="gantt g-room" id="d-groom">
          <div class="g-axis"><div class="g-ticks">${ticks}</div>${now === null ? `<span class="g-break">⋯</span><span class="g-nowlbl num">${esc(vm.clock.time)} 지금</span>` : ""}</div>
          <div class="g-chart" id="d-gchart">${lanesHTML}<span class="g-now${now === null ? "" : " in"}"${now === null ? "" : ` style="left:${x(now)}%"`}></span><div class="today g-scrub" id="d-gscrub" style="left:${x(tEnd)}%" role="slider" tabindex="0" aria-label="수집 시점 되감기" aria-valuemin="0" aria-valuemax="${tEnd}" aria-valuenow="${tEnd}" aria-valuetext="${stamp(tEnd)}"><b class="num" id="d-gscrub-t">${stamp(tEnd)}</b></div></div>
          <p class="g-hint t-cap">스크러버를 끌면 그 시각의 상태를 다시 보여줘요 · 막대에 올리면 앞뒤 단계가 이어져 보여요 · 기록은 고칠 수 없어요</p>
        </div>
        <svg class="fl-wires" id="d-fl-wires" aria-hidden="true"></svg>
      </div>
    </section>`;
  }

  // ---------- render ----------
  function render() {
    const vm = m(), n0 = vm.needs[0];
    host.innerHTML = `
      <div class="td-wrap" id="d-today">
        <header class="idrow">
          <div class="id-l" data-lms-region="hero">
            <h1 class="t-hero" id="d-hero" tabindex="-1">${heroHTML(vm)}</h1>
            <p class="id-sub t-label" id="d-idsub">${subHTML(vm)}</p>
          </div>
          <div class="id-r">
            <div class="ms-unit" id="d-ms-today" data-lms-region="agent"><span class="ms-img"></span><span class="ms-txt"><small class="t-cap muted">에이전트</small><b class="chip ms-word"></b></span></div>
            <button type="button" class="lnk" id="d-replay" title="모닝 드롭 다시 보기">${icon("retry", "s")}모닝 드롭</button>
          </div>
        </header>
        <div id="d-needs-wrap" data-lms-region="needs">${n0 ? needHTML(n0, vm.needs) : ""}</div>
        <section class="strip" id="d-strip" aria-label="과목별 수집 상태" data-lms-region="strip">
          <div class="strip-scroll" id="d-strip-scroll">${sorted().map(chipHTML).join("")}</div>
          <div class="strip-sum">
            <span class="t-cap muted"><span class="num">07:30</span> 수집 · run ${esc(vm.run.id)}</span>
            <b class="t-ui" id="d-verdict">${esc(vm.run.verdict)} ${esc(vm.run.ratio)}</b>
            <button type="button" class="btn sm ghost" id="d-room-btn" aria-expanded="false">펼치기 <kbd>F</kbd></button>
          </div>
          <span class="strip-count t-cap">${vm.courses.length}과목</span>
        </section>
        <div id="d-room-wrap"></div>
        <div class="body-grid">
          <section class="inbox" id="d-inbox" aria-label="새로 온 것" data-lms-region="inbox">
            <header class="sec-h"><h2 class="t-section">새로 온 것</h2><span class="t-cap muted" id="d-basis"></span><span class="sp"></span>
              <span class="kb-hint t-cap"><kbd>J</kbd><kbd>K</kbd> 이동 <kbd>X</kbd> 선택 <kbd>B</kbd> 보드 <kbd>N</kbd> 노트 <kbd>E</kbd> 원문</span></header>
            <div class="filter-bar" id="d-filter" hidden></div>
            <div class="rows" id="d-rows"></div>
            <div class="inbox-done" id="d-inbox-done" hidden></div>
            <p class="missing" id="d-missing"></p>
          </section>
          <aside class="rail-col" id="d-rail-col">${railHTML(vm)}</aside>
        </div>
      </div>
      <svg class="wires" id="d-wires" aria-hidden="true"></svg>
      <button type="button" class="jump-pill" id="d-jump" hidden></button>`;
    S.roomOpen = false;
    renderRows(false);
    renderMissing();
    S.phase = vm.run.handoff.phase;
    app.placeMascot(); // the hero row was rebuilt: the one mascot moves into its new slot
  }
  function renderHead() {
    const vm = m(), hero = must("#d-hero", host);
    const html = heroHTML(vm);
    if (hero.dataset.src !== html) { hero.removeAttribute("data-split"); hero.classList.remove("beat"); hero.innerHTML = html; hero.dataset.src = html; }
    must("#d-idsub", host).innerHTML = subHTML(vm);
    must("#d-verdict", host).textContent = `${vm.run.verdict} ${vm.run.ratio}`;
  }
  function renderNeeds(animate: boolean) {
    const vm = m(), wrap = must("#d-needs-wrap", host), cur = $<HTMLElement>("#d-needs", wrap), n0 = vm.needs[0];
    const same = cur && n0 && cur.dataset.need === n0.id;
    if (same && n0) { const html = needHTML(n0, vm.needs); if (cur.outerHTML !== html) cur.outerHTML = html; return; }
    const swap = () => { wrap.innerHTML = n0 ? needHTML(n0, vm.needs) : ""; if (animate) enterNeeds(); };
    if (cur && animate && !reduced()) void done(anim(cur, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-8px) scale(.985)" }], { duration: 200, fill: "forwards" })).then(swap);
    else swap();
  }
  function enterNeeds() {
    const n = $<HTMLElement>("#d-needs", host);
    if (!n) return;
    if (reduced()) { anim(n, [{ opacity: 0 }, { opacity: 1 }], { duration: 120 }); return; }
    anim(n, [{ opacity: 0, transform: "translateY(-10px) scale(.985)" }, { opacity: 1, transform: "none" }], { duration: 350, easing: E.sheet, fill: "backwards" });
    anim(n.querySelector(".need-rule"), [{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { duration: 240, delay: 200, fill: "backwards" });
    const chip = n.querySelector(".need-chip");
    anim(chip, [{ transform: "scale(.82)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], { duration: 420, delay: 260, easing: E.snap, fill: "backwards" });
    chip?.animate([{ boxShadow: "0 0 0 0 rgba(245,80,30,.45)" }, { boxShadow: "0 0 0 8px rgba(245,80,30,0)" }], { duration: 900, delay: 480, easing: E.out });
  }
  function refreshChips(morph: boolean) {
    const sc = $("#d-strip-scroll", host);
    if (!sc) return;
    const before = new Map($$<HTMLElement>(".cchip", sc).map(c => [c.dataset.course ?? "", c.dataset.st ?? ""]));
    sc.innerHTML = sorted().map(chipHTML).join("");
    if (!morph) return;
    $$<HTMLElement>(".cchip", sc).forEach(c => {
      if (before.get(c.dataset.course ?? "") === c.dataset.st) return;
      anim(c.querySelector(".chip"), [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: 180 });
      if (c.dataset.st === "collected") anim(c, [{ transform: "scale(1.04)" }, { transform: "none" }], { duration: 420, easing: E.snap });
    });
  }
  /** Re-render rows; existing rows FLIP, new ones arrive (from `from` when given, e.g. the resumed course chip). */
  function renderRows(animate: boolean, from?: DOMRect) {
    const vm = m(), rows = must("#d-rows", host), list = visible();
    const first = new Map($$<HTMLElement>(".item", rows).map(r => [r.dataset.id ?? "", r.getBoundingClientRect()]));
    rows.innerHTML = list.map(itemHTML).join("");
    const doneEl = must("#d-inbox-done", host);
    const allDone = vm.inbox.length === 0;
    doneEl.hidden = !allDone;
    if (allDone) renderDone(); else doneEl.innerHTML = "";
    must("#d-basis", host).textContent = vm.run.stale ? `${vm.run.staleAt ?? ""} 수집 기준 · 오늘 새로 온 것은 모름` : `어제 21:40 이후 · ${vm.courses.length}과목 중 ${vm.run.collected}과목 기준`;
    const fb = must("#d-filter", host);
    fb.hidden = !S.filter;
    if (S.filter) { const c = app.course(S.filter); fb.innerHTML = `<span class="t-label">필터 · <span class="sw ${cc(c)}"></span> ${esc(c.name)}</span><span class="t-cap muted">${list.length}건</span><button type="button" class="btn sm quiet" id="d-clear-filter">${icon("x", "s")} 해제</button>`; }
    markSel(false);
    if (!animate) return;
    let fresh = 0;
    $$<HTMLElement>(".item", rows).forEach(r => {
      const a = first.get(r.dataset.id ?? "");
      const b = r.getBoundingClientRect();
      if (a) { if (Math.abs(a.top - b.top) > 1 && !reduced()) r.animate([{ transform: `translateY(${a.top - b.top}px)` }, { transform: "none" }], { duration: 350, easing: E.io }); return; }
      if (from) anim(r, [{ transform: `translate(${from.left - b.left}px, ${from.top - b.top}px) scale(.3)`, opacity: 0, transformOrigin: "top left" }, { transform: "none", opacity: 1, transformOrigin: "top left" }], { duration: 620, delay: fresh * 90, easing: E.io });
      else anim(r, [{ opacity: 0, transform: "translateY(-10px)" }, { opacity: 1, transform: "none" }], { duration: 280, delay: stagger(fresh) });
      fresh++;
    });
  }
  function renderDone() {
    const vm = m(), d = must("#d-inbox-done", host);
    if (vm.inboxTotal === 0) {
      d.innerHTML = `<div class="done-hero"><h3 class="t-hero">${vm.loading ? "모으는 중" : "새로 온 것 없음"}</h3><p class="t-body soft">${esc(vm.run.summary)}</p></div>`;
      return;
    }
    const board = vm.board.tray.filter(t => t.sentFromToday).length;
    const notes = Object.values(vm.notes.pages).reduce((a, p) => a + p.blocks.filter(b => b.id.startsWith("clip-")).length, 0);
    const nx = vm.classes.find(c => c.state !== "cancelled" && c.start > toHours(vm.clock.time));
    d.innerHTML = `<div class="done-hero"><h3 class="t-hero" id="d-done-hero">오늘 끝</h3><p class="t-body soft">오늘 새로 온 건 다 봤어요.${nx ? ` 다음 수업은 <b class="num">${hm(nx.start)}</b> ${esc(nx.title)}예요.` : ""}</p>
      <div class="done-nums"><div class="nb c-mint"><span class="t-num-m">${vm.inboxTotal}</span><small>처리함</small></div><div class="nb c-sky"><span class="t-num-m">${board}</span><small>보드로</small></div><div class="nb c-lemon"><span class="t-num-m">${notes}</span><small>노트로</small></div></div>
      <div class="done-act"><a class="btn" href="#board" data-go="board">${esc(vm.board.title)} 보드 이어서 <span class="arr">→</span></a><button type="button" class="btn ghost" id="d-undo-all">${icon("undo", "s")} 다시 펼치기</button></div></div>`;
    life.timeout(() => beat($("#d-done-hero", host)), 200);
  }
  function renderMissing() {
    const vm = m(), el = must("#d-missing", host);
    if (!vm.run.unknown.length) { el.innerHTML = `${icon("done", "s")}<span>${vm.courses.length}과목 모두 이번 수집에 들어갔어요. 한 과목이라도 못 읽으면 이 자리에 적어요.</span>`; return; }
    const failed = vm.run.unknown.filter(c => c.status === "failed");
    el.innerHTML = `${icon("eye", "s")}<span>${vm.run.unknown.map(c => `<b>${esc(c.name)}</b>(${esc(c.statusWord)})`).join(", ")}의 새 항목은 0이 아니라 <b>모름</b>이에요.</span>${failed.length === 1 && vm.review === "live" ? `<button type="button" class="btn sm ghost" data-act="retry" data-course="${esc(failed[0]?.id ?? "")}">${esc(failed[0]?.name ?? "")}만 다시</button>` : ""}`;
  }
  function renderRail(animTodos: boolean) {
    const col = $("#d-rail-col", host);
    if (!col) return;
    const before = new Map($$<HTMLElement>(".todo", col).map(t => [t.dataset.id ?? "", t.getBoundingClientRect()]));
    col.innerHTML = railHTML(m());
    if (!animTodos || reduced()) return;
    $$<HTMLElement>(".todo", col).forEach(t => {
      const a = before.get(t.dataset.id ?? ""), b = t.getBoundingClientRect();
      if (a && Math.abs(a.top - b.top) > 1) t.animate([{ transform: `translateY(${a.top - b.top}px)` }, { transform: "none" }], { duration: 280, easing: E.io });
    });
  }

  // ---------- interactions ----------
  function onClick(e: MouseEvent) {
    const b = closest<HTMLElement>(e, "button, a[data-act], [data-src]");
    if (!b || b.matches("[data-go], [data-mat-add], [data-mat-lib], [data-mat-src]")) return;
    const row = b.closest<HTMLElement>(".item"), act = b.dataset.act;
    if (b.dataset.needGo) { const pop = $("#d-nd-pop", host); if (pop) pop.hidden = true; needAction(b.dataset.needGo, b); return; }
    if (b.id === "ndMore") { toggleNeedPop(b); return; }
    if (b.id === "d-room-btn" || b.id === "d-room-close") { toggleRoom(); return; }
    if (b.id === "d-replay") { app.today.drop(true); return; }
    if (b.id === "d-clear-filter") { S.filter = null; renderRows(true); refreshChips(false); return; }
    if (b.id === "d-undo-all") { for (const t of m().board.tray) ctx.actions.inbox.restore(t.item.id); return; }
    if (b.classList.contains("cchip") && app.live()) { app.go("courses", b.dataset.course ?? ""); return; }
    if (b.classList.contains("cchip")) {
      S.filter = S.filter === b.dataset.course ? null : b.dataset.course ?? null;
      unwire(); renderRows(false); refreshChips(false);
      if (S.filter) anim($("#d-rows", host), [{ opacity: 0.4 }, { opacity: 1 }], { duration: 180 });
      return;
    }
    if (act === "takeover") { app.openTakeover(); return; }
    if (act === "retry") { const c = b.dataset.course ?? ""; ctx.actions.run.retry(c); app.think(`${app.course(c).name} 다시 읽는 중`, true); return; }
    if (b.dataset.src) { app.openSource(b.dataset.src); return; }
    if (!row) return;
    const it = m().inbox.find(x => x.id === row.dataset.id);
    if (!it) return;
    if (act === "board") sendTo(row, it, "board");
    else if (act === "note") sendTo(row, it, "notes");
    else if (act === "seen") seen(row, it);
    else if (act === "review") app.go("notes", "study");
    else if (act === "calendar") app.go("calendar");
    else if (act === "source") ctx.actions.openSource({ sourceId: it.sourceId });
    else if (act === "lms") { e.preventDefault(); const t = it.action?.target; toast(`${icon("ext", "s")} ${esc(t?.kind === "lms" ? t.label : "제출은 LMS에서 직접 해요")}`); }
    else if (act === "cand" || act === "uncand") {
      const cand = m().candidates.find(x => x.id === b.dataset.cand);
      if (!cand) return;
      if (act === "uncand") { app.act("today", () => ctx.actions.calendar.unconfirm(cand.id)); renderRows(false); return; }
      const o = cand.options[Number(b.dataset.i)];
      if (!o) return;
      app.act("today", () => ctx.actions.calendar.confirm(cand.id, o.day, o.label));
      renderRows(false);
      toast(`쪽지시험을 ${esc(o.label)}로 직접 확정했어요 · 모호한 이유는 카드에 남겨요`, { action: "되돌리기", onAction: () => ctx.actions.calendar.unconfirm(cand.id) });
    }
  }
  function toggleNeedPop(btn: HTMLElement, force?: boolean) {
    const pop = $<HTMLElement>("#d-nd-pop", host);
    if (!pop) return;
    const open = force ?? pop.hidden;
    pop.hidden = !open; btn.setAttribute("aria-expanded", String(open));
    if (open) anim(pop, [{ opacity: 0, transform: "translateY(-6px) scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 200, easing: E.sheet });
  }

  // hover a course chip → connector to its rows (critique 4, MOTION V1)
  let wiredFor: string | null = null;
  function onOver(e: PointerEvent) {
    const c = closest<HTMLElement>(e, ".cchip");
    if (c && c.dataset.course !== wiredFor) wire(c);
    const bar = closest<HTMLElement>(e, ".g-bar");
    if (bar) chainHi(bar, true);
  }
  function onOut(e: PointerEvent) {
    const c = closest<HTMLElement>(e, ".cchip"), rel = e.relatedTarget instanceof Node ? e.relatedTarget : null;
    if (c && !c.contains(rel)) unwire();
    const bar = closest<HTMLElement>(e, ".g-bar");
    if (bar && !bar.contains(rel)) chainHi(bar, false);
  }
  function wire(chip: HTMLElement) {
    if (S.roomOpen || window.innerWidth < 720 || app.live()) return;
    wiredFor = chip.dataset.course ?? null;
    const svg = must<SVGSVGElement>("#d-wires", host), hr = host.getBoundingClientRect();
    svg.innerHTML = "";
    const rows = $$<HTMLElement>(`.item[data-course="${wiredFor}"]`, host);
    $$<HTMLElement>(".item", host).forEach(r => r.classList.toggle("dim", !rows.includes(r)));
    $$<HTMLElement>(".cchip", host).forEach(x => x.classList.toggle("dim", x !== chip));
    const cr = chip.getBoundingClientRect();
    const sx = cr.left + cr.width / 2 - hr.left, sy = cr.bottom - hr.top;
    const pill = must("#d-jump", host);
    pill.hidden = true;
    if (!rows.length) {
      const c = app.course(wiredFor ?? "");
      pill.hidden = false; pill.classList.add("tip");
      pill.style.left = sx + "px"; pill.style.top = sy + 10 + "px";
      // a collected course whose new items were not counted is 모름, never '0건 확인'
      pill.innerHTML = c.status === "collected" ? (c.newCount === null ? "수집 완료 · 새 항목 모름" : c.newCount ? "모두 처리함" : "새 항목 없음 · 0건 확인") : c.status === "awaiting-auth" ? `${icon("lock", "s")}인증 대기 · 아직 모름` : `${icon("x", "s")}${esc(c.statusWord)} · 모름`;
      return;
    }
    pill.classList.remove("tip");
    const vb = innerHeight - 8;
    let off = 0;
    rows.forEach((r, i) => {
      const rr = r.getBoundingClientRect();
      if (rr.top > vb - 40) { off++; return; }
      const tx = rr.left - hr.left, ty = rr.top - hr.top + 26, midY = sy + 18 + i * 6;
      const p = svgEl("path", { d: roundedPath([[sx, sy], [sx, midY], [tx - 18, midY], [tx - 18, ty], [tx, ty]], 12) });
      svg.appendChild(p); draw(p, 240, i * 40);
      const dot = svgEl("circle", { cx: tx, cy: ty, r: 3.5 }); svg.appendChild(dot);
      anim(dot, [{ opacity: 0, transform: "scale(.4)" }, { opacity: 1, transform: "none" }], { duration: 160, delay: 200 + i * 40 });
    });
    if (off) {
      const ty = vb - hr.top - 30, tx = must("#d-rows", host).getBoundingClientRect().left - hr.left + 24;
      const p = svgEl("path", { d: roundedPath([[sx, sy], [sx, sy + 22], [tx, sy + 22], [tx, ty]], 12) });
      svg.appendChild(p); draw(p, 240);
      pill.hidden = false; pill.style.left = tx + "px"; pill.style.top = ty + "px";
      pill.innerHTML = `${icon("chevd", "s")}<b class="num">${off}</b>건 더`;
      pill.onclick = () => { rows.find(r => r.getBoundingClientRect().top > vb - 40)?.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" }); unwire(); };
    }
  }
  function unwire() {
    wiredFor = null;
    const svg = $("#d-wires", host); if (svg) svg.innerHTML = "";
    $$(".item.dim, .cchip.dim", host).forEach(x => x.classList.remove("dim"));
    const pill = $("#d-jump", host); if (pill && !pill.matches(":hover")) pill.hidden = true;
  }

  // row → destination: the row flies to the sidebar entry (one gesture)
  function flyTo(row: HTMLElement, dest: "board" | "notes") {
    const side = $("#d-side");
    const target = side && getComputedStyle(side).display !== "none" ? $(`#d-nav a[data-go="${dest}"]`) : $(`#d-tabbar a[data-go="${dest}"]`);
    if (!target || reduced()) return;
    const a = row.getBoundingClientRect(), b = target.getBoundingClientRect();
    const ghost = row.cloneNode(true) as HTMLElement;
    ghost.classList.add("fly-ghost");
    Object.assign(ghost.style, { left: a.left + "px", top: a.top + "px", width: a.width + "px", height: a.height + "px" });
    must("#d-toasts").before(ghost);
    const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
    const an = ghost.animate([
      { transform: "none", opacity: 1, borderRadius: "16px" },
      { transform: `translate(${dx * 0.55}px, ${dy * 0.5 - 40}px) scale(.42) rotate(-3deg)`, opacity: 0.9, offset: 0.55 },
      { transform: `translate(${dx}px, ${dy}px) scale(.06)`, opacity: 0, borderRadius: "40px" }], { duration: 620, easing: E.io, fill: "both" });
    void done(an).then(() => { ghost.remove(); target.classList.remove("landing"); void target.offsetWidth; target.classList.add("landing"); });
  }
  function removeRow(row: HTMLElement, dir: number) {
    S.removing++;
    const go = () => { row.remove(); S.removing = Math.max(0, S.removing - 1); if (!$$(".item", host).length || !S.removing) renderRows(false); };
    if (reduced()) { go(); return; }
    row.style.overflow = "hidden";
    const h0 = row.offsetHeight;
    const a = row.animate([{ height: h0 + "px", opacity: dir ? 1 : 0, transform: "none", marginBottom: "0px" },
      { height: "0px", opacity: 0, transform: dir ? `translateX(${dir * 60}px)` : "none", paddingTop: "0px", paddingBottom: "0px", borderWidth: "0px", marginBottom: "-12px" }], { duration: 280, easing: E.io, fill: "both" });
    a.onfinish = go;
  }
  function sendTo(row: HTMLElement, it: InboxItemView, dest: "board" | "notes") {
    row.style.visibility = "hidden";
    flyTo(row, dest);
    removeRow(row, 0);
    if (dest === "board") {
      const card = app.act("today", () => ctx.actions.inbox.sendToBoard(it.id));
      toast(`${esc(m().board.title)} 보드에 올렸어요 · 원문 줄도 함께`, { action: "되돌리기", key: "⌘Z", onAction: () => { if (card) ctx.actions.board.apply({ op: "remove", ids: [card] }); ctx.actions.inbox.restore(it.id); } });
    } else {
      const noteId = app.act("today", () => ctx.actions.inbox.sendToNote(it.id));
      const page = noteId ? m().notes.pages[noteId] : undefined;
      toast(`「${esc(page?.title ?? "강의 노트")}」에 클립으로 담았어요`, { action: "되돌리기", key: "⌘Z", onAction: () => { if (noteId) ctx.actions.notes.apply({ op: "remove", noteId, blockId: "clip-" + it.id }); ctx.actions.inbox.restore(it.id); } });
    }
  }
  function seen(row: HTMLElement, it: InboxItemView) {
    removeRow(row, -1);
    app.act("today", () => ctx.actions.inbox.markSeen(it.id));
    toast("봤어요로 넘겼어요", { action: "되돌리기", ms: 2600, onAction: () => ctx.actions.inbox.restore(it.id) });
  }

  // keyboard triage: J/K, X, B/N/C/E/⌫, F
  function onKey(e: KeyboardEvent) {
    if (app.view !== "today" || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target instanceof Element ? e.target : null;
    if (t?.closest("input, textarea, select, [contenteditable='true']") || !must("#d-cmd").hidden || !must("#d-sheet").hidden || document.querySelector("dialog[open]")) return;
    const rows = $$<HTMLElement>(".item", host), k = e.key.toLowerCase();
    if (app.live()) return; // no rows and no agents room on the normal URL
    if (k === "f") { e.preventDefault(); toggleRoom(); return; }
    if (!rows.length) return;
    if (k === "j" || (k === "arrowdown" && t?.closest(".item"))) { e.preventDefault(); S.kbd = true; S.sel = Math.min(rows.length - 1, S.sel + 1); markSel(true); }
    else if (k === "k" || (k === "arrowup" && t?.closest(".item"))) { e.preventDefault(); S.kbd = true; S.sel = Math.max(0, S.sel - 1); markSel(true); }
    else if (k === "x") { const r = rows[S.sel]; if (!r) return; const id = r.dataset.id ?? ""; if (S.multi.has(id)) S.multi.delete(id); else S.multi.add(id); markSel(false); }
    else if (k === "b" || k === "n" || k === "backspace" || k === "e" || k === "c") {
      e.preventDefault();
      const targets = S.multi.size ? rows.filter(r => S.multi.has(r.dataset.id ?? "")) : [rows[S.sel]].filter((r): r is HTMLElement => !!r);
      S.multi.clear();
      targets.forEach((r, i) => life.timeout(() => {
        const it = m().inbox.find(x => x.id === r.dataset.id);
        if (!it) return;
        if (k === "b") sendTo(r, it, "board"); else if (k === "n") sendTo(r, it, "notes"); else if (k === "backspace") seen(r, it);
        else if (k === "e") ctx.actions.openSource({ sourceId: it.sourceId }); else app.go("calendar");
      }, i * 90));
    }
  }
  function markSel(focus: boolean) {
    const rows = $$<HTMLElement>(".item", host);
    S.sel = Math.min(S.sel, Math.max(0, rows.length - 1));
    rows.forEach((r, i) => { r.classList.toggle("sel", i === S.sel && S.kbd); r.classList.toggle("multi", S.multi.has(r.dataset.id ?? "")); });
    if (focus) rows[S.sel]?.focus({ preventScroll: false });
  }

  // phone: swipe right = 보드에, swipe left = 봤어요
  let sw: { row: HTMLElement; x: number; y: number; dx: number; lock: "x" | "y" | null } | null = null;
  function swDown(e: PointerEvent) {
    const row = closest<HTMLElement>(e, ".item");
    if (!row || e.pointerType === "mouse" || closest(e, "button, a")) return;
    sw = { row, x: e.clientX, y: e.clientY, dx: 0, lock: null };
  }
  function swMove(e: PointerEvent) {
    if (!sw) return;
    const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
    if (sw.lock === null && Math.hypot(dx, dy) > 8) sw.lock = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    if (sw.lock !== "x") return;
    sw.dx = dx; sw.row.style.transform = `translateX(${dx}px) rotate(${dx * 0.02}deg)`;
    sw.row.dataset.swipe = dx > 40 ? "board" : dx < -40 ? "seen" : "";
  }
  function swEnd() {
    if (!sw) return;
    const { row, dx } = sw; sw = null;
    const it = m().inbox.find(x => x.id === row.dataset.id);
    if (it && dx > 90) { row.style.transform = ""; sendTo(row, it, "board"); }
    else if (it && dx < -90) seen(row, it);
    else { if (!reduced()) row.animate([{ transform: row.style.transform || "none" }, { transform: "none" }], { duration: 300, easing: E.settle }); row.style.transform = ""; row.dataset.swipe = ""; }
  }

  // own to-dos: check-off with a small burst (M8) — never for agent actions, never the alert colour
  let lastChecks: number[] = [];
  function onTodo(e: Event) {
    const lab = closest<HTMLElement>(e, ".todo"), input = e.target instanceof HTMLInputElement ? e.target : null;
    if (!lab || !input) return;
    const id = lab.dataset.id ?? "", on = input.checked, box = lab.querySelector(".box");
    lab.classList.toggle("checked", on);
    if (on) {
      anim(box, [{ transform: "scale(.82)" }, { transform: "scale(1)" }], { duration: 420, easing: E.success });
      const now = performance.now(); lastChecks = lastChecks.filter(t => now - t < 10000); lastChecks.push(now);
      if (lastChecks.length < 3 && box) burst(box);
    }
    app.act("today", () => ctx.actions.todos.setDone(id, on));
    life.timeout(() => { renderRail(true); reel($("#d-todo-cnt .num", host), m().todos.filter(t => t.done).length); }, on && !reduced() ? 520 : 0);
    if (on) toast("할 일 하나 끝 · 잘했어요", { action: "되돌리기", ms: 2600, onAction: () => ctx.actions.todos.setDone(id, false) });
  }
  function burst(at: Element) {
    if (reduced()) return;
    const r = at.getBoundingClientRect(), cols = ["#d4ff3f", "#2f6bff", "#17171a", "#e6defe", "#cff2df", "#ffdcca", "#d4e7ff", "#17171a"];
    for (let i = 0; i < 8; i++) {
      const p = document.createElement("i"); p.className = "particle"; p.style.background = cols[i] ?? "#d4ff3f";
      p.style.left = r.left + r.width / 2 + "px"; p.style.top = r.top + r.height / 2 + "px";
      must("#d-toasts").before(p);
      const ang = (i / 8) * Math.PI * 2 + 0.3, d = 32 + (i % 3) * 11;
      p.animate([{ transform: "translate(-50%,-50%) scale(1) rotate(0)", opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(ang) * d}px), calc(-50% + ${Math.sin(ang) * d}px)) scale(.6) rotate(${120 + i * 30}deg)`, opacity: 0 }], { duration: 520, easing: E.out }).onfinish = () => p.remove();
    }
  }

  // ---------- agents room ----------
  function toggleRoom(force?: boolean) {
    if (app.live()) return;
    const open = force ?? !S.roomOpen;
    if (open === S.roomOpen) return;
    unwire();
    const wrap = must("#d-room-wrap", host), btn = must("#d-room-btn", host), strip = must("#d-strip", host);
    btn.setAttribute("aria-expanded", String(open));
    btn.innerHTML = open ? "접기 <kbd>F</kbd>" : "펼치기 <kbd>F</kbd>";
    if (open) {
      const chipRects = new Map($$<HTMLElement>(".cchip", host).map(c => [c.dataset.course ?? "", c.getBoundingClientRect()]));
      wrap.innerHTML = roomHTML(m());
      S.roomOpen = true;
      bindRoom();
      strip.classList.add("expanded");
      requestAnimationFrame(() => {
        drawWires(!reduced());
        if (reduced()) { anim(wrap, [{ opacity: 0 }, { opacity: 1 }], { duration: 120 }); return; }
        const room = must("#d-room", host);
        room.animate([{ clipPath: "inset(0 0 100% 0 round 20px)" }, { clipPath: "inset(0 0 0 0 round 20px)" }], { duration: 520, easing: E.out });
        $$<HTMLElement>(".fl-card:not(.sub)", host).forEach((card, i) => {
          const a = chipRects.get(card.dataset.course ?? ""), b = card.getBoundingClientRect();
          if (!a) return;
          card.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})`, transformOrigin: "top left", opacity: 0.4 },
            { transform: "none", transformOrigin: "top left", opacity: 1 }], { duration: 520, delay: i * 40, easing: E.io, fill: "backwards" });
        });
        $$(".fl-card.sub, .fl-parent", host).forEach((c, i) => anim(c, [{ opacity: 0, transform: "translateX(-8px)" }, { opacity: 1, transform: "none" }], { duration: 280, delay: 360 + i * 50 }));
        $$(".g-bar", host).forEach((b, i) => anim(b, [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }], { duration: 360, delay: 380 + stagger(i, 18, 400) }));
      });
    } else {
      const room = $("#d-room", host);
      const fin = () => { wrap.innerHTML = ""; S.roomOpen = false; strip.classList.remove("expanded"); };
      if (reduced() || !room) { fin(); return; }
      room.animate([{ clipPath: "inset(0 0 0 0 round 20px)", opacity: 1 }, { clipPath: "inset(0 0 100% 0 round 20px)", opacity: 0.6 }], { duration: 336, easing: E.out }).onfinish = fin;
    }
  }
  function alignLanes() {
    const k = $(".fl-card", host), ch = $<HTMLElement>("#d-gchart", host), lane = $(".g-lane", host);
    if (!k || !ch || !lane) return;
    const cur = parseFloat(getComputedStyle(ch).paddingTop) || 0;
    ch.style.paddingTop = Math.max(0, cur + (k.getBoundingClientRect().top - lane.getBoundingClientRect().top)) + "px";
    // each lane takes the height of its card so bars line up with the fleet column
    const cards = $$<HTMLElement>(".fl-card", host), ls = $$<HTMLElement>(".g-lane", host);
    ls.forEach((l, i) => { const c = cards[i], nx = cards[i + 1]; if (c) l.style.height = (nx ? nx.getBoundingClientRect().top - c.getBoundingClientRect().top : c.offsetHeight) + "px"; l.style.marginBottom = "0"; });
    // a stage chip narrower than its word drops the tick icon rather than clipping the word ('로그인' → '로그')
    $$<HTMLElement>(".g-bar", host).forEach(b => { b.classList.remove("tight"); if (b.scrollWidth > b.clientWidth + 1) b.classList.add("tight"); });
  }
  function drawWires(animate: boolean) {
    alignLanes();
    const svg = $<SVGSVGElement>("#d-fl-wires", host), par = $("#d-fl-parent", host);
    if (!svg || !par || !svg.parentElement) return;
    const grid = svg.parentElement.getBoundingClientRect();
    svg.setAttribute("viewBox", `0 0 ${grid.width} ${grid.height}`);
    svg.innerHTML = "";
    const P = par.getBoundingClientRect(), px = P.left - grid.left + 22, py = P.bottom - grid.top;
    $$<HTMLElement>(".fl-card", host).forEach((card, i) => {
      const r = card.getBoundingClientRect(), ty = r.top - grid.top + 22;
      let d: string;
      if (card.classList.contains("sub")) {
        const parent = $(`.fl-card[data-lane="${card.dataset.course}"]:not(.sub)`, host)?.getBoundingClientRect();
        if (!parent) return;
        const sx = parent.left - grid.left + 18;
        d = roundedPath([[sx, parent.bottom - grid.top], [sx, ty], [r.left - grid.left, ty]], 8);
      } else d = roundedPath([[px, py], [px, ty], [r.left - grid.left, ty]], 10);
      const p = svgEl("path", { d, class: card.classList.contains("sub") ? "sub" : "" });
      svg.appendChild(p);
      if (animate) draw(p, 320, 300 + i * 40);
    });
  }
  function chainHi(bar: HTMLElement, on: boolean) {
    const room = $("#d-room", host);
    if (!room) return;
    const lane = bar.dataset.lane, i = Number(bar.dataset.i);
    room.classList.toggle("chain", on);
    $$(".g-bar", room).forEach(b => b.classList.remove("hi", "pre", "post"));
    if (!on) return;
    bar.classList.add("hi");
    $$<HTMLElement>(`.g-bar[data-lane="${lane}"]`, room).forEach(b => { const j = Number(b.dataset.i); if (j < i) b.classList.add("pre"); if (j > i) b.classList.add("post"); });
  }
  function bindRoom() {
    const scrub = must("#d-gscrub", host), chart = must("#d-gchart", host), tMax = nowIn(m()) ?? T1;
    let drag = false;
    const setT = (t: number) => {
      t = Math.max(0, Math.min(tMax, t)); // the record ends at now: no scrubbing into a future it has not seen
      scrub.style.left = (t / T1) * 100 + "%";
      scrub.setAttribute("aria-valuenow", String(Math.round(t))); scrub.setAttribute("aria-valuetext", stamp(t));
      must("#d-gscrub-t", host).textContent = stamp(t);
      $$<HTMLElement>(".g-bar", host).forEach(b => { const a = Number(b.dataset.a), e = Number(b.dataset.b); b.classList.toggle("future", t < a); b.classList.toggle("live", t >= a && (t < e || b.dataset.run === "1")); });
      $$<HTMLElement>(".fl-card", host).forEach(card => {
        const bars = $$<HTMLElement>(`.g-bar[data-lane="${card.dataset.lane}"]`, host);
        card.classList.toggle("lit", bars.some(b => b.classList.contains("live")));
        card.classList.toggle("idle", bars.length > 0 && !bars.some(b => !b.classList.contains("future")));
      });
    };
    const fromX = (x: number) => { const r = chart.getBoundingClientRect(); return ((x - r.left) / r.width) * T1; };
    scrub.addEventListener("pointerdown", e => { drag = true; scrub.setPointerCapture(e.pointerId); scrub.classList.add("drag"); });
    scrub.addEventListener("pointermove", e => { if (drag) setT(fromX(e.clientX)); });
    scrub.addEventListener("pointerup", () => { drag = false; scrub.classList.remove("drag"); });
    chart.addEventListener("dblclick", () => setT(tMax));
    scrub.addEventListener("keydown", e => { const v = Number(scrub.getAttribute("aria-valuenow")); if (e.key === "ArrowLeft") setT(v - 5); if (e.key === "ArrowRight") setT(v + 5); });
  }

  // ---------- resumed after a verified hand-off (M6) ----------
  function resume() {
    if (app.view !== "today") { app.go("today"); S.pendingResume = true; return; }
    S.pendingResume = false;
    const ta = $(`.cchip[data-st="verifying"], .cchip[data-st="awaiting-auth"]`, host), from = ta?.getBoundingClientRect();
    refreshChips(true);
    renderNeeds(true);
    renderRows(true, from);
    renderHead();
    life.timeout(() => beat($("#d-hero", host)), 400);
    renderRail(false); renderMissing();
    app.think("에이전트 · 대기", false);
    const fresh = m().inbox.filter(i => i.fresh).length;
    toast(`재개됨 · ${fresh ? `새 항목 ${fresh}건` : "멈춘 지점부터 다시 모았어요"}`, { orb: true });
  }

  // ---------- morning drop (M1, D version: jersey numerals + dancing title, then the slit opens) ----------
  function drop(force: boolean) {
    if (app.view !== "today" || app.live()) return;
    const cur = must("#d-curtain"), vm = m();
    cur.innerHTML = `<div class="dc-in"><p class="dc-date t-label"><span class="num">12/3</span> 목 · <span class="num">07:30</span> 수집</p>
      <h2 class="t-hero dc-title" id="d-dc-title">오늘의 드롭</h2>
      <div class="dc-num"><span class="t-num-xl" id="d-dc-num" data-v="00">00</span><span class="dc-unit">건</span></div>
      <p class="dc-cap t-label">본문 읽고 판정 · ${esc(vm.run.verdict)} ${esc(vm.run.ratio)} · 탭하면 건너뛰기</p></div>`;
    cur.hidden = false;
    const appEl = must("#d-app"), tab = $("#d-tabbar");
    if (reduced()) {
      cur.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, delay: 200, fill: "forwards" }).onfinish = () => { cur.hidden = true; cur.getAnimations().forEach(a => a.cancel()); };
      return;
    }
    void force;
    const anims: Animation[] = [];
    const push = (a: Animation | null) => { if (a) anims.push(a); };
    const T = must("#d-dc-title"), gs = splitGlyphs(T);
    gs.forEach((g, i) => push(g.animate([{ transform: "translateY(110%)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 560, delay: 120 + i * 28, easing: E.settle, fill: "both" })));
    life.timeout(() => beat(T), 640);
    life.timeout(() => reel($("#d-dc-num"), String(vm.inboxTotal).padStart(2, "0"), { squash: true }), 380);
    push(must(".dc-cap", cur).animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: 380, fill: "both" }));
    push(must(".dc-date", cur).animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 320, delay: 200, fill: "both" }));
    const OPEN = 1150;
    document.documentElement.classList.add("dropping");
    const VH = innerHeight, AH = appEl.offsetHeight, top0 = scrollY + VH * 0.49, bot0 = Math.max(0, AH - scrollY - VH * 0.51), bot1 = Math.max(0, AH - scrollY - VH);
    const mid = scrollY + VH * 0.5, botM = Math.max(0, AH - mid);
    push(appEl.animate([{ clipPath: `inset(${mid}px 18% ${botM}px 18% round 28px)`, offset: 0 }, { clipPath: `inset(${top0}px 18% ${bot0}px 18% round 28px)`, offset: 0.1 }, { clipPath: `inset(${scrollY}px 0% ${bot1}px 0% round 0px)` }], { duration: 800, delay: OPEN, easing: E.reveal, fill: "backwards" }));
    if (tab && getComputedStyle(tab).display !== "none") push(tab.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: OPEN + 500, fill: "backwards" }));
    appEl.style.position = "relative"; appEl.style.zIndex = "2";
    $$(".cchip", host).forEach((c, i) => push(c.animate([{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], { duration: 280, delay: OPEN + 420 + i * 40, easing: E.out, fill: "backwards" })));
    $$(".item", host).forEach((c, i) => push(c.animate([{ opacity: 0, transform: `translateY(-30px) rotate(${i % 2 ? 2 : -2}deg)` }, { opacity: 1, transform: "none" }], { duration: 530, delay: OPEN + 540 + i * 50, easing: E.settle, fill: "backwards" })));
    const nd = $("#d-needs", host);
    if (nd) push(nd.animate([{ opacity: 0, transform: "translateY(-10px) scale(.985)" }, { opacity: 1, transform: "none" }], { duration: 350, delay: OPEN + 300, easing: E.sheet, fill: "backwards" }));
    life.timeout(() => beat($("#d-hero", host)), OPEN + 560);
    const end = life.timeout(finish, OPEN + 760);
    function finish() {
      clearTimeout(end); cur.hidden = true; appEl.style.zIndex = ""; appEl.style.position = "";
      document.documentElement.classList.remove("dropping");
      removeEventListener("keydown", skip, true); removeEventListener("pointerdown", skip, true);
    }
    function skip() { anims.forEach(a => { try { a.finish(); } catch { /* gone */ } }); finish(); }
    addEventListener("keydown", skip, true); addEventListener("pointerdown", skip, true);
    life.add(() => { removeEventListener("keydown", skip, true); removeEventListener("pointerdown", skip, true); document.documentElement.classList.remove("dropping"); });
  }
  app.today = { resume, drop, toggleRoom: () => toggleRoom() };

  // wait timer rolls one digit at a time, never blinks
  let waitSec = 0;
  life.interval(() => {
    const el = $<HTMLElement>("#d-nd-wait", host);
    if (!el) return;
    if (!waitSec) { const [a, b] = (el.textContent ?? "0:00").split(":"); waitSec = Number(a) * 60 + Number(b); }
    waitSec++;
    reel(el, `${Math.floor(waitSec / 60)}:${String(waitSec % 60).padStart(2, "0")}`, { dur: 420 });
  }, 60000);

  return {
    mount(el) {
      host = el;
      if (app.live()) lv.build(el); else render();
      host.addEventListener("click", onClick);
      host.addEventListener("pointerover", onOver);
      host.addEventListener("pointerout", onOut);
      host.addEventListener("focusin", e => { const c = closest<HTMLElement>(e, ".cchip"); if (c) wire(c); });
      host.addEventListener("focusout", e => { if (closest(e, ".cchip")) unwire(); });
      host.addEventListener("change", onTodo);
      host.addEventListener("pointerdown", swDown);
      host.addEventListener("pointermove", swMove);
      host.addEventListener("pointerup", swEnd);
      host.addEventListener("pointercancel", swEnd);
      host.addEventListener("pointerenter", e => { if (e.target instanceof HTMLElement && e.target.id === "d-hero") beat(e.target); }, true);
      life.on(document, "keydown", onKey);
      life.on(window, "resize", () => { if (S.roomOpen) drawWires(false); });
    },
    show(_sub, first) {
      if (app.live()) { lv.show(); return; }
      if (!first && S.pendingResume) { resume(); return; }
      if (!first) { render(); anim($("#d-today", host), [{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: "none" }); }
    },
    hide() { if (app.live()) lv.hide(); },
    change(vm, c, mine) {
      if (!host) return;
      if (vm.source === "live") {
        if (app.view === "today" && c.scopes.some(s => ["run", "inbox", "calendar", "board", "materials", "notes", "study", "agent"].includes(s))) lv.paint();
        return;
      }
      const phaseChanged = vm.run.handoff.phase !== S.phase;
      const prev = S.phase;
      S.phase = vm.run.handoff.phase;
      if (app.view !== "today") { if (phaseChanged && vm.run.handoff.phase === "resumed" && !must("#d-sheet").hidden) S.pendingResume = true; return; }
      if (c.scopes.includes("review")) { S.filter = null; render(); return; }
      if (phaseChanged && vm.run.handoff.phase === "resumed" && prev === "verifying") {
        if (!must("#d-sheet").hidden) return; // the sheet closes first, then app.today.resume() plays
        resume(); return;
      }
      if (c.scopes.some(s => s === "run" || s === "calendar")) { refreshChips(true); renderNeeds(true); renderHead(); renderMissing(); if (S.roomOpen) { must("#d-room-wrap", host).innerHTML = roomHTML(vm); bindRoom(); requestAnimationFrame(() => drawWires(false)); } }
      if (c.scopes.includes("run") && vm.run.counts.collecting === 0 && !mine) app.think("에이전트 · 대기", false);
      if (c.scopes.includes("inbox")) { renderHead(); if (!(mine && S.removing)) renderRows(!mine); renderNeeds(false); }
      else if (c.scopes.includes("calendar")) renderRows(false);
      if (c.scopes.includes("study")) renderNeeds(true);
      if (c.scopes.includes("materials") || c.scopes.includes("board") || c.scopes.includes("notes")) renderRail(false);
      else if (c.scopes.includes("todos") && !mine) renderRail(false);
      else if (c.scopes.some(s => s === "run" || s === "calendar")) renderRail(false);
      const nav = $("#d-nav-count"); if (nav && c.scopes.includes("inbox") && mine) anim(nav, [{ transform: "scale(1.25)" }, { transform: "none" }], { duration: 300, easing: E.snap });
    },
  };
}
