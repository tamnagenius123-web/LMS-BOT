// Option B 「스튜디오」 — 과목. Ported from trial B js/courses.js: course cards (one .status component, mini
// pipeline, 새 항목 never 0 when unread — 모름), and the hub: belt pipeline, lecture player with ★ key segments
// and a transcript synced to the real 전사 lines, segment cards that go to the board or the note with their
// 원문, the course's notices, and the run Gantt. Attendance is deliberately absent (owner decision).
import type { Change, CourseView, Source, ViewModel } from "../../core/types.js";
import { mountCourseLectures } from "../../course-lectures.js";
import { cname, isLive, liveRound, liveWhy, pipeHTML, statusHTML, sw, TONE_ORDER, unavailHTML, type AppB, type ViewMod } from "./app.js";
import { renderRunGantt } from "./today.js";
import { $, $$, anim, closest, esc, evidenceHTML, ICON, must, reduced, toast } from "./kit.js";

const secs = (tc: string) => { const [a, b] = tc.split(":").map(Number); return (a ?? 0) * 60 + (b ?? 0); };
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function initCourses(app: AppB): ViewMod {
  const { ctx, life } = app, m = () => app.m();
  const host = must("#v-courses");
  host.innerHTML = `<div class="courses" id="crsRoot"></div>`;
  const rootEl = must("#crsRoot"), live = isLive(m());
  const lectures = live ? mountCourseLectures(document) : null;
  if (lectures) life.add(lectures.dispose);
  let sel = live ? "" : "ec", t = 0, playing = 0;

  const videoOf = (vm: ViewModel, id: string): Source | undefined => Object.values(vm.sources).find(s => s.courseId === id && s.kind === "video");
  const lines = (s: Source) => s.body.split("\n").map(l => l.match(/^\[(\d+:\d+)\]\s*(.*)$/)).filter((x): x is RegExpMatchArray => !!x).map(x => ({ s: secs(x[1]!), tc: x[1]!, text: x[2]! }));
  function duration(vm: ViewModel, v: Source) { const d = vm.study.integrity.match(/전사 (\d+:\d+)/); return d && vm.study.units.some(u => u.quote?.sourceId === v.id) ? secs(d[1]!) : Math.max(...lines(v).map(l => l.s)) + 90; }

  const matsHTML = (vm: ViewModel) => vm.materials.length ? `<section class="crs-mats"><header class="sec-head"><h2 class="sec">내 자료</h2><span class="mono dim">${vm.materials.length}</span><span class="grow"></span><button class="btn quiet sm" type="button" data-act="mat-add">${ICON("plus")}자료 추가</button></header>
        <div class="crs-grid">${vm.materials.map(x => `<button class="crs-card mat" type="button" data-mat="${esc(x.id)}"><span class="cc-name"><i class="sw" style="--c:var(--lime)"></i><span>${esc(x.material.title)}</span></span><span class="crs-meta"><span>${esc(x.material.course)}</span><span>날짜 <b class="num">${x.analysis.dates.length}</b> · 읽음 <b class="num">${x.read.length}/${x.analysis.units.length}</b></span></span></button>`).join("")}</div></section>` : "";
  const cardHTML = (k: CourseView) => { const why = live ? liveWhy(k) : ""; return `<button class="crs-card${k.id === sel ? " on" : ""}${k.tone === "need" ? " need" : ""}" type="button" data-crs="${k.id}">
          <span class="cc-name">${sw(app, k.id)}<span>${esc(k.name)}</span></span>${statusHTML(k)}
          <span class="crs-meta">${why ? `<span class="crs-why">${esc(why)}</span>` : ""}<span>새 <b class="num">${k.newCount === null ? "모름" : k.newCount}</b></span><span>${live ? "가까운 수업" : "다음 수업"} <b>${esc(k.next || (live ? "모름" : ""))}</b></span><span>${esc(k.due)}</span></span>${pipeHTML(k)}</button>`; };
  /** Live: where this course's recovery happens (core: every live need targets 설정) — never a per-course retry here. */
  const liveFix = (c: CourseView) => c.status === "failed" ? `<button class="btn quiet sm" type="button" data-go="settings">${ICON("retry")}설정에서 다시 수집</button>`
    : c.status === "awaiting-auth" ? `<button class="btn plate sm" type="button" data-go="settings">설정에서 로그인 확인 ${ICON("arrow")}</button>` : "";
  /** Live: the timetable is the one real source — cards and a hub that show its weekday·period and room, and say in
   *  core's words what is not connected yet (notices, videos, the run record). No course list → the reason, no throw.
   *  A stored round (collection.result) adds each course's last result: its status, the fault, and where to fix it. */
  function liveRender(vm: ViewModel) {
    const av = vm.availability, c = vm.courses.find(x => x.id === sel) ?? vm.courses[0], round = liveRound(vm.run);
    sel = c?.id ?? "";
    const count = av.courses.state === "ok" ? String(vm.courses.length) : av.courses.state === "empty" ? "없음" : "모름";
    const why = c ? liveWhy(c) : "";
    rootEl.innerHTML = `
      <header class="crs-top"><div><p class="kicker"><span>과목 ${count}</span><span class="mono">학생 계정 시간표 · ${esc(vm.run.verdict)}${round ? ` · ${esc(vm.run.ratio)}` : ""}</span></p><h1 class="pg-title">과목</h1></div></header>
      ${c ? `<div class="crs-grid">${vm.courses.map(cardHTML).join("")}</div>
      <section class="hub">
        <header class="hub-h"><div><p class="kicker">${sw(app, c.id)}<span>${esc(c.name)}</span><span class="mono">${esc(c.room || "강의실 정보 없음")}</span></p><h2 class="hub-t">${esc(c.name)}</h2></div><span class="grow"></span>${statusHTML(c)}${liveFix(c)}</header>
        <div class="crs-meet"><span class="sec-s">시간표</span>${c.meetings.length ? `<ul>${c.meetings.map(x => `<li><b>${esc(x.dow)}</b><span class="mono">${esc(x.period)}</span></li>`).join("")}</ul>` : `<p class="dim">${esc(c.schedule || "요일·교시 정보가 없어요")}</p>`}
          ${unavailHTML(av.classes.state === "ok" ? av.calendar.reason : av.classes.reason)}</div>
        <div class="crs-live-miss">${c.status === "queued" ? unavailHTML(c.caption)
          : `<p class="crs-round"><span class="sec-s">수집 결과</span>${statusHTML(c)}${why ? `<span>${esc(why)}</span>` : ""}<span class="dim">새 항목 모름</span></p>`}${unavailHTML(av.inbox.reason)}${unavailHTML(av.run.reason || av.courses.reason)}</div>
      </section>` : unavailHTML(av.courses.reason, "crs-unavail")}
      ${matsHTML(vm)}`;
    if (lectures) { lectures.setCourses(vm.courses, c?.id); rootEl.append(lectures.panel); }
  }
  function render() {
    const vm = m();
    if (live) { liveRender(vm); return; }
    const c = vm.courses.find(x => x.id === sel) ?? vm.courses[0];
    if (!c) { rootEl.innerHTML = `<header class="crs-top"><h1 class="pg-title">과목</h1></header>${matsHTML(vm)}`; return; }
    sel = c.id;
    const v = videoOf(vm, c.id), tr = v ? lines(v) : [], segs = vm.segments.filter(s => s.sourceId === v?.id), D = v ? duration(vm, v) : 0;
    if (v && (!t || t > D)) t = secs(v.timecode ?? tr[0]?.tc ?? "0:00");
    const notices = Object.values(vm.sources).filter(s => s.courseId === c.id && s.kind === "notice");
    const collected = c.status === "collected";
    rootEl.innerHTML = `
      <header class="crs-top"><div><p class="kicker"><span>과목 ${vm.courses.length}</span><span class="mono">2026-2학기 · ${esc(vm.run.label)}</span></p><h1 class="pg-title">과목</h1></div></header>
      <div class="crs-grid">${[...vm.courses].sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]).map(cardHTML).join("")}</div>
      <section class="hub">
        <header class="hub-h"><div><p class="kicker">${sw(app, c.id)}<span>${esc(c.name)}</span><span class="mono">${esc(c.schedule)} · ${esc(c.room)}</span></p><h2 class="hub-t">${esc(v?.title.replace(/^.*· /, "") ?? c.name)}</h2></div><span class="grow"></span>
          ${statusHTML(c)}<span class="mono dim">${esc(c.collectedAt)}</span>${c.status === "failed" ? `<button class="btn quiet sm" type="button" data-retry="${c.id}">${ICON("retry")}이 과목만 다시</button>` : c.status === "awaiting-auth" ? `<button class="btn plate sm" type="button" data-act="takeover">로그인 이어받기 ${ICON("arrow")}</button>` : ""}</header>
        <nav class="tabs hub-tabs" aria-label="이 과목 안에서 이동">${([["hub", "개요"], [v ? "lec" : "", "강의 영상"], [notices.length ? "notices" : "", `공지 ${notices.length}`], ["log", "수집 기록"]] as const).filter(([k]) => k).map(([k, label], i) => `<button type="button" data-hub="${k}" aria-pressed="${i === 0}">${esc(label)}</button>`).join("")}</nav>
        <div class="pipeline belt-row">${(v ? ["영상 확보", "음성", `전사 ${tr.length}줄`, `핵심 구간 ${segs.length}`, "공지 대조"] : ["로그인", "목록", "본문", "요약"]).map((p, i, a) => `<div class="pipe-card">${collected ? `<span class="status done">${ICON("check")}</span>` : `<span class="status ${c.tone === "fail" && i >= 2 ? "fail" : "auth"}">${c.tone === "fail" && i >= 2 ? ICON("x") : ICON("lock")}</span>`}<b>${esc(p)}</b></div>${i < a.length - 1 ? `<span class="belt${collected && i === a.length - 2 ? " live" : ""}" aria-hidden="true"></span>` : ""}`).join("")}</div>
        ${v ? `<div class="lec">
          <div class="player" id="player"><div class="slide" aria-hidden="true"><span class="sl-k mono">W${esc(v.title.match(/(\d+)주차/)?.[1] ?? "")} · ${esc(v.chip)}</span><span class="sl-t">${esc(segs[0]?.title.replace(/[‘’]/g, "") ?? v.title)}</span><span class="sl-f">${c.id === "ec" ? "ε = (ΔQ / Q̄) ÷ (ΔP / P̄)" : esc(tr[0]?.text.slice(0, 18) ?? "")}</span></div>
            <div class="pl-ctrl"><button class="pl-play" type="button" id="plPlay" aria-label="재생">${ICON(playing ? "pause-f" : "play")}</button><span class="mono pl-t" id="plT"></span>
              <div class="scrub" id="scrub"><span class="sc-fill" id="scFill"></span>${segs.map(s => `<button class="mk" type="button" style="left:${secs(s.timecode) / D * 100}%" data-seek="${secs(s.timecode)}" title="★ ${esc(s.timecode)} ${esc(s.title)}">★</button>`).join("")}</div><span class="mono pl-sp">1.25×</span></div></div>
          <div class="transcript" id="tr"><div class="tr-h"><span class="sec-s">전사 · 동기화</span><button class="mono dim src-l" type="button" data-src="${v.id}">원문 그대로 · ${esc(v.label)}</button></div>
            ${tr.map(l => `<button class="tr-l${segs.some(s => s.timecode === l.tc) || (v.highlight && v.body.indexOf(l.text) <= v.highlight.start && v.highlight.end <= v.body.indexOf(l.text) + l.text.length) ? " key" : ""}" type="button" data-seek="${l.s}"><span class="mono">${l.tc}</span><span>${esc(l.text)}</span></button>`).join("")}</div></div>
        <div class="segs">${segs.map((s, i) => `<article class="seg-card${i === 0 ? " hot" : ""}"><button class="seg-tc mono" type="button" data-seek="${secs(s.timecode)}">${ICON("play")}${esc(s.timecode)}</button><b>${esc(s.title)}</b><p><span class="derived">${ICON("agent")}파생</span> 고른 이유: ${esc(s.why)}</p>
            <div class="seg-act"><button class="btn quiet sm" type="button" data-to="board" data-i="${i}">${ICON("board")}보드에</button><button class="btn quiet sm" type="button" data-to="note" data-i="${i}">${ICON("notes")}노트에</button><button class="btn quiet sm" type="button" data-src="${s.sourceId}">원문</button></div></article>`).join("")}</div>`
        : `<p class="hub-empty dim">${collected ? "이 과목은 이번 주 강의 영상이 없어요." : `${esc(c.caption)} — 영상과 전사는 아직 몰라요.`}</p>`}
        ${notices.length ? `<div class="crs-notices"><span class="sec-s">공지 · 본문에서 판정</span>${notices.map(s => `<div class="b-clip"><div class="clip-h"><span class="orig">원문</span><span class="dim mono">${esc(s.chip)}</span><b>${esc(s.title)}</b></div><p>${evidenceHTML(s)}</p><div class="src"><button class="src-l" type="button" data-src="${s.id}">원문 · ${esc(s.label)}</button></div></div>`).join("")}</div>` : ""}
        <div id="crsGantt"></div>
      </section>
      ${matsHTML(vm)}`;
    renderRunGantt(app, must("#crsGantt"));
    sync();
  }
  function sync() {
    const vm = m(), v = videoOf(vm, sel);
    if (!v) return;
    const D = duration(vm, v), tr = lines(v), pt = $("#plT"), fill = $("#scFill");
    if (pt) pt.textContent = `${fmt(t)} / ${fmt(D)}`;
    if (fill) fill.style.width = Math.min(100, t / D * 100) + "%";
    let cur = 0; tr.forEach((l, i) => { if (t >= l.s) cur = i; });
    $$(".tr-l", rootEl).forEach((l, i) => l.classList.toggle("now", i === cur));
  }
  const stop = () => { if (playing) { clearInterval(playing); playing = 0; const b = $("#plPlay"); if (b) b.innerHTML = ICON("play"); } };
  life.add(stop);
  life.on(rootEl, "click", e => {
    const crs = closest<HTMLElement>(e, "[data-crs]");
    if (crs) { stop(); t = 0; app.go("courses", crs.dataset.crs ?? null); return; }
    const hub = closest<HTMLElement>(e, "[data-hub]");
    if (hub) {
      const target = ({ hub: ".hub", lec: ".lec", notices: ".crs-notices", log: "#crsGantt" } as Record<string, string>)[hub.dataset.hub ?? ""];
      $$<HTMLElement>("[data-hub]", rootEl).forEach(b => b.setAttribute("aria-pressed", String(b === hub)));
      if (target) $(target, rootEl)?.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" });
      return;
    }
    const sk = closest<HTMLElement>(e, "[data-seek]");
    if (sk) { t = Number(sk.dataset.seek); sync(); const sl = $(".slide"); if (sl && !reduced()) anim(sl, [{ opacity: .5 }, { opacity: 1 }], { dur: 180 }); return; }
    const s = closest<HTMLElement>(e, "[data-src]");
    if (s?.dataset.src) { ctx.actions.openSource({ sourceId: s.dataset.src }); return; }
    const rt = closest<HTMLElement>(e, "[data-retry]");
    if (rt) { app.retry(rt.dataset.retry ?? ""); return; }
    const mt = closest<HTMLElement>(e, "[data-mat]");
    if (mt) { app.go("notes", "mat-" + mt.dataset.mat); return; }
    if (closest(e, "#plPlay")) {
      if (playing) { stop(); return; }
      must("#plPlay").innerHTML = ICON("pause-f");
      playing = life.interval(() => { t += 1; sync(); }, 800) as unknown as number;
      return;
    }
    const to = closest<HTMLElement>(e, "[data-to]");
    if (to) {
      const vm = m(), seg = vm.segments[Number(to.dataset.i)], v = seg ? vm.sources[seg.sourceId] : undefined;
      if (!seg || !v) return;
      const line = lines(v).find(l => l.tc === seg.timecode)?.text ?? seg.title;
      if (to.dataset.to === "board") {
        const loose = vm.board.items.filter(i => i.x >= 1220).length, id = "seg-" + seg.timecode.replace(":", "") + "-" + Date.now().toString(36);
        ctx.actions.board.apply({ op: "add-item", item: { id, type: "card", x: 1240, y: 80 + loose * 176, kind: "강의", courseId: sel, title: seg.title, body: line, sourceId: v.id, sourceLabel: `원문 · ${v.label.replace(/▶ \d+:\d+/, "▶ " + seg.timecode)}`, timecode: seg.timecode, from: null, by: "student" } });
        app.fly(to.closest<HTMLElement>(".seg-card") ?? to, "board");
        toast(`<span>보드 ‘${esc(vm.board.title)}’에 구간을 올렸어요 · 원문 연결 유지</span><a class="btn quiet sm" href="#board">보기</a>`);
      } else {
        const note = Object.values(vm.notes.pages).find(n => n.courseId === sel && n.kind === "강의 노트") ?? vm.notes.pages[vm.notes.defaultId];
        if (!note) return;
        ctx.actions.notes.apply({ op: "insert", noteId: note.id, afterId: note.blocks.at(-2)?.id ?? null, block: { id: "seg-" + Date.now().toString(36), type: "segment", text: line, sourceIds: [v.id], caption: `${v.title} · ${seg.timecode} · 전사`, by: "student", provenance: "user-confirmed" } });
        app.fly(to.closest<HTMLElement>(".seg-card") ?? to, "notes");
        toast(`<span>노트 ‘${esc(note.title)}’에 붙였어요 · ${esc(cname(app, sel))}</span><a class="btn quiet sm" href="#notes/${note.id}">보기</a>`);
      }
    }
  });
  life.on(rootEl, "pointerdown", e => {
    const sc = closest<HTMLElement>(e, "#scrub");
    if (!sc || (e.target as Element).closest(".mk")) return;
    const v = videoOf(m(), sel); if (!v) return;
    const D = duration(m(), v), r = sc.getBoundingClientRect();
    const set = (x: number) => { t = Math.round(Math.max(0, Math.min(1, (x - r.left) / r.width)) * D); sync(); };
    set(e.clientX);
    const mv = (ev: PointerEvent) => set(ev.clientX), up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
    life.add(up);
  });
  return {
    enter(sub) { if (sub && m().courses.some(c => c.id === sub) && sub !== sel) { sel = sub; t = 0; stop(); } render(); },
    leave() { stop(); lectures?.clear(); },
    onChange(_vm: ViewModel, c: Change) {
      if (app.quiet || app.view !== "courses") return;
      if (c.scopes.some(s => ["run", "review", "materials", "inbox"].includes(s))) render();
    },
  };
}
