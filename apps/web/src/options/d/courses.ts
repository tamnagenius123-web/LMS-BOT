// 과목 — the course grid (jersey numerals: +n new, ? 모름 — never 0 for an unread course), the per-course hub
// (lecture player with ★ key segments, synced transcript, notices with their 원문 line, assignments whose only
// action is 'LMS에서 제출하기 ↗', the collection record) and the student's own materials. Ported from trial D
// js/pages.js; attendance is deliberately absent (owner decision 5).
import type { CourseView, ViewModel } from "../../core/types.js";
import { mountCourseLectures } from "../../course-lectures.js";
import type { AppD, ViewMod } from "./app.js";
import { $, $$, anim, cc, closest, E, esc, icon, KIND, kindWord, liveCourseCount, measuredRatio, orb, quoteHtml, reduced, srcLine, srcRef, stChip, toast } from "./kit.js";

const TABS = ["개요", "강의 영상", "공지", "과제", "수집 기록"];

export function initCourses(app: AppD): ViewMod {
  const { ctx, life } = app;
  const lectures = app.live() ? mountCourseLectures(document) : null;
  if (lectures) life.add(lectures.dispose);
  let host: HTMLElement;
  let cur: string | null = null, tab = 1;
  const m = () => app.m();

  function pipe(c: CourseView) {
    const names = ["로그인", "목록", "본문", "요약"];
    return `<span class="pipe4" aria-label="수집 단계">${c.stages.map((s, i) => {
      const k = s === "done" ? "ok" : s === "fail" ? "bad" : s === "wait" ? "wait" : s === "run" ? "run" : "idle";
      return `<i class="p-${k}" title="${names[i] ?? ""} · ${s === "done" ? "완료" : s === "fail" ? "실패" : s === "wait" ? "기다림" : s === "run" ? "진행 중" : "시작 전"}">${k === "ok" ? icon("check", "s") : k === "bad" ? icon("x", "s") : k === "wait" ? icon("lock", "s") : k === "run" ? icon("spin", "s") : ""}</i>`;
    }).join("")}</span>`;
  }
  /** Live: the courses as the timetable states them, or the reason there are none (never the story's six, never a
   *  counted 0 for a timetable that is not stored yet). */
  function liveIndexHead(vm: ViewModel): string {
    const av = vm.availability.courses, ratio = measuredRatio(vm.run);
    return `<header class="pg-h"><h1 class="t-page">과목</h1><span class="t-label muted">${av.state === "ok" ? `${vm.courses.length}과목 · 학생 계정 시간표 · 수집 ${esc(vm.run.verdict)}${ratio ? ` <span class="num">${esc(ratio)}</span>` : ""}` : `학생 계정 시간표 · ${esc(liveCourseCount(vm))}`}</span></header>
      ${av.state === "ok" ? `<p class="cal-why">${icon("eye", "s")}<span>새 항목은 0이 아니라 모름이에요 · ${esc(vm.availability.inbox.reason.split(" · ")[0] ?? "")}</span></p>`
        : `<div class="td-unavail"><span class="td-q t-num-m" aria-hidden="true">?</span><div><b class="t-title">${av.state === "loading" ? "시간표를 확인하고 있어요" : av.state === "empty" ? "아직 시간표가 없어요" : "시간표를 볼 수 없어요"}</b><p class="t-label soft">${esc(av.reason)}</p>${av.state === "loading" ? "" : `<p>${needLink(vm)}</p>`}</div></div>`}`;
  }
  /** The first need's own way on: an account need opens the connection gate in place (its target is connect, like
   *  every other site of it); anything else is the settings link it has always been. */
  function needLink(vm: ViewModel): string {
    const n = vm.needs[0];
    if (n?.target.kind === "connect") return `<button type="button" class="btn sm" data-need-connect>${icon("link", "s")}${esc(n.primary)}</button>`;
    return `<a class="btn sm" href="#settings" data-go="settings">${icon("link", "s")}${esc(n?.primary ?? "설정에서 학생 계정 보기")}</a>`;
  }
  function indexHTML(vm: ViewModel) {
    const live = vm.source === "live";
    return `<div class="pg">${live ? liveIndexHead(vm) : `<header class="pg-h"><h1 class="t-page">과목</h1><span class="t-label muted">2학기 · ${vm.courses.length}과목 · ${esc(vm.run.label)} 기준 · ${esc(vm.run.verdict)} ${esc(vm.run.ratio)}</span></header>`}
      <div class="cgrid${live ? " cgrid-live" : ""}">${vm.courses.map((c, i) => {
        const n = c.newCount === null ? "?" : c.newCount ? "+" + c.newCount : "0";
        return `<button type="button" class="ccard ${cc(c)}" data-course-card="${esc(c.id)}">
        <span class="cc-num"><span class="t-num-m">${n}</span><small>${c.newCount === null ? "모름" : "새 항목"}</small></span>
        <span class="cc-body"><span class="cc-row"><b class="t-title">${esc(c.name)}</b>${stChip(c)}</span>
        <span class="cc-meta">${live ? `<span>${icon("clock", "s")}${c.next ? `다음 <b>${esc(c.next)}</b>` : "시간표에 요일 없음"}</span>${c.room ? `<span>${icon("home", "s")}${esc(c.room)}</span>` : ""}`
          : `<span>${icon("clock", "s")}다음 <b class="num">${esc(c.next)}</b></span><span>${icon("cal", "s")}${esc(c.due)}</span>`}</span>
        <span class="cc-row">${live ? `<span class="t-cap muted">${esc(c.caption)}</span>` : pipe(c)}<span class="t-cap muted">${String(i + 1).padStart(2, "0")}</span></span></span></button>`;
      }).join("")}</div>
      <header class="pg-h mat-h"><h2 class="t-section">내 자료</h2><span class="t-label muted">직접 붙여넣은 공지·강의노트 · 이 브라우저에만 저장</span><span class="sp"></span><button type="button" class="btn sm ghost" data-mat-lib>${icon("file", "s")}자료함</button><button type="button" class="btn sm" data-mat-add>${icon("plus", "s")}자료 추가</button></header>
      ${vm.materials.length ? `<div class="mat-grid">${vm.materials.map(x => `<a class="mat-card" href="#notes/mat-${esc(x.id)}" data-go="notes" data-sub="mat-${esc(x.id)}"><b class="t-title">${esc(x.material.title)}</b><span class="t-cap muted">${esc(x.material.course)} · 날짜 ${x.analysis.dates.length}${x.analysis.dates.some(d => d.needsReview) ? " · 확인 필요" : ""} · 읽음 ${x.read.length}/${x.analysis.units.length}</span></a>`).join("")}</div>`
        : `<p class="t-label muted mat-empty">아직 없어요. 공지나 강의노트를 붙여넣으면 날짜 후보와 읽기 단위를 만들어 드려요.</p>`}
    </div>`;
  }
  /** A course the stored round could not collect: the way back is the real account panel in 설정 (no per-course retry
   *  or login hand-off exists on the normal URL). */
  function liveFix(c: CourseView): string {
    const word = c.status === "awaiting-auth" ? "설정에서 로그인 다시 확인" : c.status === "failed" ? "설정에서 실패한 과목 다시 수집" : "";
    return word ? `<p class="hub-fix"><a class="btn sm" href="#settings" data-go="settings">${icon(c.status === "failed" ? "retry" : "lock", "s")}${word}</a></p>` : "";
  }
  /** Live hub: what the timetable says about this course, and an honest line for every tab without a real source. */
  function liveHubHTML(vm: ViewModel, c: CourseView) {
    const ratio = measuredRatio(vm.run);
    const tabs: [string, string][] = [
      ["개요", `<div class="hub-ov"><div class="rcard"><b class="t-title">시간표</b>
        ${c.meetings.length ? `<ul class="hub-meet">${c.meetings.map(x => `<li><b>${esc(x.dow)}</b> ${esc(x.period)}</li>`).join("")}</ul>` : `<p class="t-body soft">시간표에 요일과 교시가 없어요${c.schedule ? ` · 원문: ${esc(c.schedule)}` : ""}</p>`}
        <p class="t-label soft">${c.room ? `강의실 ${esc(c.room)}` : "강의실 정보 없음"}${c.next ? ` · 다음 수업 ${esc(c.next)}` : ""}</p>
        <p class="t-cap muted">${esc(vm.availability.classes.reason)}</p></div>
        <div class="rcard"><b class="t-title">새 항목 <span class="stk">모름</span></b><p class="t-cap muted">${esc(c.caption)}</p>${liveFix(c)}</div></div>`],
      ["공지", `<p class="t-body soft">${esc(vm.availability.inbox.reason)}</p>`],
      ["과제", `<p class="t-body soft">${esc(vm.availability.deadlines.reason)} · 제출은 LMS에서 직접 하고, 에이전트는 초안까지만 만들어요.</p>`],
      ["수집 기록", `<div class="rcard"><div class="cc-row">${stChip(c)}<span class="t-cap muted">수집 · ${esc(vm.run.verdict)}${ratio ? ` <span class="num">${esc(ratio)}</span>` : ""}</span></div><p class="t-body">${esc(c.caption)}</p><p class="t-label soft">${esc(vm.availability.run.reason || vm.run.summary)}</p>${liveFix(c)}</div>`],
    ];
    const at = Math.min(tab, tabs.length - 1);
    return `<div class="pg hub"><header class="hub-h ${cc(c)}"><button type="button" class="btn sm quiet" data-back>${icon("chev", "s flip")}과목</button>
        <div class="hub-t"><span class="hub-sw t-num-m">${esc(c.glyph)}</span><div><h1 class="t-page">${esc(c.name)}</h1><p class="t-label soft">${[c.schedule, c.room].filter(Boolean).map(esc).join(" · ")}${c.schedule || c.room ? " · " : ""}${stChip(c)}</p></div></div></header>
      <div class="tabs hub-tabs" role="tablist"><span class="tabs-ind"></span>${tabs.map(([t], i) => `<button type="button" role="tab" data-tab="${i}" aria-selected="${i === at}">${t}</button>`).join("")}</div>
      ${tabs.map(([, html], i) => `<section class="tabp" data-p="${i}" ${at === i ? "" : "hidden"}>${html}</section>`).join("")}
    </div>`;
  }
  function hubHTML(vm: ViewModel, c: CourseView) {
    if (vm.source === "live") return liveHubHTML(vm, c);
    const vids = Object.values(vm.sources).filter(s => s.kind === "video" && s.courseId === c.id);
    const segs = vm.segments.filter(s => vm.sources[s.sourceId]?.courseId === c.id);
    const v = vids[0];
    const lines = v ? v.body.split("\n").map(l => { const mm = l.match(/^\[(\d+:\d+)\]\s*(.*)$/); return mm ? { t: mm[1] ?? "", x: mm[2] ?? "" } : null; }).filter((x): x is { t: string; x: string } => !!x) : [];
    const secs = (t: string) => { const [a, b] = t.split(":"); return Number(a) * 60 + Number(b); };
    const total = 52 * 60 + 10, curT = v?.timecode ?? lines[0]?.t ?? "0:00";
    const items = vm.board.tray.map(t => t.item).filter(i => i.courseId === c.id);
    const dls = vm.deadlines.filter(d => d.courseId === c.id);
    const panel = (i: number, html: string) => `<section class="tabp" data-p="${i}" ${tab === i ? "" : "hidden"}>${html}</section>`;
    return `<div class="pg hub"><header class="hub-h ${cc(c)}"><button type="button" class="btn sm quiet" data-back>${icon("chev", "s flip")}과목</button>
        <div class="hub-t"><span class="hub-sw t-num-m">${esc(c.glyph)}</span><div><h1 class="t-page">${esc(c.name)}</h1><p class="t-label soft">${esc(c.schedule)} · ${esc(c.room)} · ${stChip(c)}</p></div></div></header>
      <div class="tabs hub-tabs" role="tablist"><span class="tabs-ind"></span>${TABS.map((t, i) => `<button type="button" role="tab" data-tab="${i}" aria-selected="${i === tab}">${t}${i === 2 ? ` <span class="num">${items.length}</span>` : ""}</button>`).join("")}</div>
      ${panel(0, `<div class="hub-ov"><div class="rcard"><b class="t-title">이번 주</b><p class="t-body soft">다음 수업 ${esc(c.next)} · ${esc(c.due)} · 새 항목 ${c.newCount === null ? "모름" : c.newCount + "건"}</p><p class="t-cap muted">${esc(c.caption)} · 비용 ${esc(c.cost)}</p></div></div>`)}
      ${panel(1, v ? `<div class="vid-pipe">${["영상 확보", "음성", "전사", `핵심 구간 ${segs.length}`, "공지 대조"].map((s, i) => `<span class="vp ok">${icon("check", "s")}${s}</span>${i < 4 ? '<i class="vp-a"></i>' : ""}`).join("")}<span class="t-cap muted">${esc(v.title)} · ${esc(c.collectedAt)} 처리</span></div>
        <div class="lec">
          <div class="player"><div class="pl-frame"><div class="slide"><b>${esc(v.title.split(" · ")[0] ?? c.name)}</b><span>${esc(lines.find(l => l.t === curT)?.x.slice(0, 26) ?? "")}</span><svg viewBox="0 0 200 110"><path d="M20 10 V100 H190"/><path d="M30 20 C70 50 110 80 180 92"/></svg></div>
            <div class="pl-ctrl"><button type="button" class="pl-pp" id="d-pl-pp" aria-label="재생">${icon("play")}</button><span class="num" id="d-pl-t">${esc(curT)}</span><div class="pl-track"><i class="pl-fill" style="width:${(secs(curT) / total) * 100}%"></i>${segs.map(s => `<button type="button" class="pl-mk ${s.why.includes("시험") ? "star" : ""}" style="left:${(secs(s.timecode) / total) * 100}%" data-seek="${esc(s.timecode)}" title="${esc(s.timecode)} ${esc(s.title)}" aria-label="${esc(s.timecode)} ${esc(s.title)}">${icon("star", "s")}</button>`).join("")}<i class="pl-head" style="left:${(secs(curT) / total) * 100}%"></i></div><span class="num muted">52:10</span></div></div></div>
          <div class="trans"><div class="tr-h"><b>전사</b><span class="t-cap muted">원문 · 고치지 않아요</span></div>${lines.map(l => `<button type="button" class="tr-l ${l.t === curT ? "cur" : ""}" data-tl="${esc(l.t)}" ${srcRef(v.id)}><span class="num">${esc(l.t)}</span><span>${esc(l.x)}</span></button>`).join("")}</div>
        </div>
        <div class="sec-h" style="margin-top:22px"><h2 class="t-section">핵심 구간</h2><span class="t-cap muted">에이전트가 고른 이유를 함께 적어요</span></div>
        <div class="segs">${segs.map((s, i) => `<article class="segc ${s.why.includes("시험") ? "star" : ""}"><button type="button" class="sg-f ${cc(c)}" data-seek="${esc(s.timecode)}"><svg viewBox="0 0 120 64"><path d="M14 10 V54 H110"/><path d="M22 16 C40 30 64 44 104 50"/></svg><span class="tcb">${icon("play", "s")}<span class="num">${esc(s.timecode)}</span></span>${s.why.includes("시험") ? '<span class="only-v">시험 언급</span>' : ""}</button>
          <b class="t-title">${esc(s.title)}</b><p class="sg-why"><span class="drv">${orb()}파생</span>${esc(s.why)}</p><div class="sg-act"><button type="button" class="btn sm ghost" data-seg-board="${i}">${icon("board", "s")}보드에</button><button type="button" class="btn sm ghost" data-seg-note="${i}">${icon("note", "s")}노트에</button></div></article>`).join("")}</div>`
        : `<p class="t-body soft">이 과목은 이번 주 강의 영상이 없거나 아직 읽지 못했어요 · ${esc(c.caption)}</p>`)}
      ${panel(2, items.length ? items.map(it => `<article class="nrow"><span class="kind k-${KIND[it.kind].k}">${esc(kindWord(it))}</span><b class="t-title">${esc(it.title)}</b><div class="quote">${quoteHtml(it.source)}</div>${srcLine(it.source.label, srcRef(it.sourceId))}</article>`).join("") : `<p class="t-body soft">${c.newCount === null ? "새 공지는 모름이에요 · 수집이 끝나면 여기에 와요" : "이번 수집에서 새 공지가 없었어요"}</p>`)}
      ${panel(3, dls.length ? dls.map(d => `<article class="nrow"><b class="t-title">${esc(d.title)} · ${esc(d.when)}</b><p class="t-label soft">${esc(d.note)} · 에이전트는 초안까지만 만들어요</p><div class="row-act"><a class="btn sm ghost" href="#notes" data-go="notes">${icon("note", "s")}노트에서 초안 쓰기</a><a class="btn sm ghost" href="#courses/${esc(c.id)}" data-lms>LMS에서 제출하기 ↗</a></div></article>`).join("") : '<p class="t-body soft">다가오는 과제가 없어요</p>')}
      ${panel(4, `<div class="rcard"><div class="cc-row">${pipe(c)}<span class="t-cap muted">${esc(c.caption)}</span></div><p class="t-body soft">수집 기록은 오늘 화면의 에이전트 룸에서 시각을 되감아 볼 수 있어요. 기록은 고칠 수 없어서 막대는 끌리지 않아요.</p><button type="button" class="btn sm ghost" data-room>에이전트 룸 열기</button></div>`)}
    </div>`;
  }
  function render() {
    const vm = m(), c = cur ? vm.courses.find(x => x.id === cur) : undefined;
    host.innerHTML = c ? hubHTML(vm, c) : indexHTML(vm);
    if (lectures) { lectures.setCourses(vm.courses, c?.id); host.append(lectures.panel); }
    if (c) requestAnimationFrame(tabInd);
  }
  function tabInd() {
    const t = $<HTMLElement>('.hub-tabs [aria-selected="true"]', host), ind = $<HTMLElement>(".tabs-ind", host);
    if (t && ind) { ind.style.width = t.offsetWidth + "px"; ind.style.transform = `translateX(${t.offsetLeft}px)`; }
  }
  function seek(tc: string) {
    $$<HTMLElement>(".tr-l", host).forEach(l => l.classList.toggle("cur", l.dataset.tl === tc));
    const t = $("#d-pl-t", host); if (t) t.textContent = tc;
    const [a, b] = tc.split(":"), p = ((Number(a) * 60 + Number(b)) / (52 * 60 + 10)) * 100;
    const fill = $<HTMLElement>(".pl-fill", host), head = $<HTMLElement>(".pl-head", host);
    if (fill) fill.style.width = p + "%"; if (head) head.style.left = p + "%";
    $(`.tr-l[data-tl="${CSS.escape(tc)}"]`, host)?.scrollIntoView({ block: "nearest", behavior: reduced() ? "auto" : "smooth" });
  }
  function onClick(e: MouseEvent) {
    const card = closest<HTMLElement>(e, "[data-course-card]");
    if (card) { app.go("courses", card.dataset.courseCard ?? ""); return; }
    const t = closest<HTMLElement>(e, "[data-tab]");
    if (t) {
      tab = Number(t.dataset.tab);
      $$<HTMLElement>("[data-tab]", host).forEach(x => x.setAttribute("aria-selected", String(x === t)));
      $$<HTMLElement>(".tabp", host).forEach(p => { p.hidden = Number(p.dataset.p) !== tab; });
      tabInd();
      anim($(`.tabp[data-p="${tab}"]`, host), [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 200, fill: "none" });
      return;
    }
    if (closest(e, "[data-back]")) { app.go("courses"); return; }
    const connect = closest<HTMLElement>(e, "[data-need-connect]");
    if (connect) { ctx.ui.openConnect(connect); return; }
    if (closest(e, "[data-room]")) { app.go("today"); life.timeout(() => app.today.toggleRoom(), 420); return; }
    const lms = closest<HTMLElement>(e, "[data-lms]");
    if (lms) { e.preventDefault(); toast(`${icon("ext", "s")} LMS 과제 페이지는 학교 사이트에서 열려요 · 제출은 거기서 직접`); return; }
    const sk = closest<HTMLElement>(e, "[data-seek]");
    if (sk) { seek(sk.dataset.seek ?? ""); return; }
    const tl = closest<HTMLElement>(e, ".tr-l");
    if (tl) { seek(tl.dataset.tl ?? ""); return; }
    if (closest(e, "#d-pl-pp")) { toast("데모라 영상은 재생하지 않아요 · 전사와 원문 구간은 그대로예요"); return; }
    const sb = closest<HTMLElement>(e, "[data-seg-board], [data-seg-note]");
    if (sb && cur) {
      const vm = m(), segs = vm.segments.filter(s => vm.sources[s.sourceId]?.courseId === cur), s = segs[Number(sb.dataset.segBoard ?? sb.dataset.segNote)], src = s ? vm.sources[s.sourceId] : undefined;
      if (!s || !src) return;
      if (sb.dataset.segBoard !== undefined) {
        const id = "seg-" + s.timecode.replace(":", "");
        const n = vm.board.items.filter(i => i.id.startsWith("seg-")).length;
        const inv = ctx.actions.board.apply({ op: "add-item", item: { id, type: "card", x: 1232, y: 96 + n * 210, kind: "강의", courseId: cur, title: s.title, body: s.why, sourceId: src.id, sourceLabel: "원문 · " + src.label.replace(/▶ \d+:\d+/, "▶ " + s.timecode), timecode: s.timecode, from: null, by: "student" } });
        toast(inv ? `${esc(vm.board.title)} 보드에 강의 구간 카드로 올렸어요 · 타임코드 포함` : "이미 보드에 있는 구간이에요", { action: "보드 열기", onAction: () => app.go("board") });
      } else {
        const note = Object.values(vm.notes.pages).find(p => p.courseId === cur && p.kind === "강의 노트");
        if (!note) { toast("이 과목에는 강의 노트가 아직 없어요"); return; }
        const line = src.body.split("\n").find(l => l.startsWith("[" + s.timecode)) ?? "";
        const inv = ctx.actions.notes.apply({ op: "insert", noteId: note.id, afterId: note.blocks.at(-2)?.id ?? null, block: { id: "seg-" + s.timecode.replace(":", ""), type: "segment", text: line.replace(/^\[\d+:\d+\]\s*/, "") || s.title, sourceIds: [src.id], caption: `${src.title} · ${s.timecode}`, by: "student", provenance: "original" } });
        toast(inv ? `「${esc(note.title)}」에 전사 구간 블록으로 넣었어요` : "이미 노트에 있는 구간이에요", { action: "노트 열기", onAction: () => app.go("notes", note.id) });
      }
    }
  }
  return {
    mount(el) { host = el; host.addEventListener("click", onClick); life.on(window, "resize", () => { if (app.view === "courses") tabInd(); }); },
    hide() { lectures?.clear(); },
    show(sub) {
      const next = sub && m().courses.some(c => c.id === sub) ? sub : null;
      if (next !== cur) tab = next === "ec" && !app.live() ? 1 : 0;
      cur = next;
      render();
      if (!reduced()) $$(".ccard", host).forEach((c, i) => anim(c, [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 280, delay: i * 40, easing: E.out, fill: "backwards" }));
    },
    change(_vm, c) {
      if (!host || app.view !== "courses" || !c.scopes.some(s => ["run", "review", "materials", "inbox", "board", "notes"].includes(s))) return;
      const y = scrollY; render(); window.scrollTo(0, y);
    },
  };
}
