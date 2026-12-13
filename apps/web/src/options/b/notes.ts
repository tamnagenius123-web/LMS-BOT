// Option B 「스튜디오」 — 노트. Ported from trial B js/notes.js onto core note ops: block pages (slash menu,
// drag handle, Enter/Backspace, Space → AI block), AI blocks as real core proposals (streamed in, ↵ accept /
// Esc reject, 근거 chips that open the 원문), the locked 복습 page bound to its draft hash (hold 900ms), and the
// reader for materials the student added (date lines marked from analyzeMaterial offsets, read marks).
import { studyPageLink } from "../../live/study-view.js";
import type { Block, BlockView, Change, MaterialView, NoteOp, NotePageView, ViewModel } from "../../core/types.js";
import { cname, isLive, quietly, sw, unavailHTML, type AppB, type ViewMod } from "./app.js";
import { $, $$, anim, closest, E, enter, esc, evidenceHTML, flip, ICON, must, onControl, reduced, sleep, thinkPill, toast, undoToast } from "./kit.js";

type AIKind = "note-summary" | "note-quiz" | "note-continue";
const SLASH: { t: Block["type"] | "ai"; n: string; k: string; ic: string; agent?: boolean }[] = [
  { t: "p", n: "텍스트", k: "본문", ic: "text" }, { t: "h2", n: "제목 2", k: "##", ic: "text" }, { t: "h3", n: "제목 3", k: "###", ic: "text" },
  { t: "todo", n: "할 일", k: "[]", ic: "check" }, { t: "callout", n: "콜아웃", k: "", ic: "flag" }, { t: "quote", n: "인용", k: "\"", ic: "text" },
  { t: "divider", n: "구분선", k: "---", ic: "minus" }, { t: "math", n: "수식", k: "$$", ic: "plus" }, { t: "ai", n: "AI 블록", k: "Space", ic: "agent", agent: true },
];
const EDITABLE = new Set<Block["type"]>(["p", "h1", "h2", "h3", "todo", "toggle", "callout", "quote", "math"]);
let uid = 0;
const nid = () => "b" + Date.now().toString(36) + (uid++).toString(36);

export function initNotes(app: AppB): ViewMod {
  const { ctx, life } = app, m = () => app.m(), live = isLive(m());
  /** Live: no agent yet — every AI entry says so (core's reason) instead of streaming a scripted block. */
  const agentOff = () => toast(esc(m().availability.agent.reason));
  const host = must("#v-notes");
  host.innerHTML = `<div class="notes"><aside class="tree notes-tree" aria-label="노트 목록" id="noteTree"></aside><div class="note-scroll" id="noteScroll"></div></div>`;
  const scroll = must("#noteScroll");
  let current = m().notes.defaultId, idleAI: { blockId: string; prompt: string } | null = null, streaming: string | null = null, query = "";
  const undo: NoteOp[][] = [], timers = new Map<string, number>(), firstText = new Map<string, string>();
  const page = (): NotePageView | undefined => m().notes.pages[current];
  const applyOp = (op: NoteOp, o: { quiet?: boolean; record?: boolean } = {}) => {
    const inv = o.quiet ? quietly(app, () => ctx.actions.notes.apply(op)) : ctx.actions.notes.apply(op);
    if (inv && o.record !== false) undo.push([inv]);
    const s = $("#noteSaved"), p = page();
    if (s && p) { s.textContent = `저장됨 · 방금 · 버전 ${p.version}`; anim(s, [{ opacity: .3 }, { opacity: 1 }], { dur: 280 }); }
    return inv;
  };

  // ---------- tree ----------
  function renderTree(vm: ViewModel) {
    const p = (id: string) => vm.notes.pages[id];
    const match = (t: string) => !query || t.includes(query);
    const pin = (id: string, label: string, small: string, cls = "") => p(id) && match(p(id)!.title) ? `<button type="button" data-note="${id}" class="${current === id ? "active" : ""}"><span>${sw(app, p(id)!.courseId)}${esc(p(id)!.title)}</span><small class="${cls}">${small}</small></button>` : "";
    const groups = vm.notes.tree.map(g => {
      const notes = g.notes.filter(n => match(n.title));
      if (!notes.length && query) return "";
      return `<button type="button" class="fold" data-fold="${g.course.id}" aria-expanded="${g.open || notes.some(n => n.id === current)}"><span>${ICON(g.open || notes.some(n => n.id === current) ? "chevd" : "chev")}${esc(g.course.name)}</span><small>${g.notes.length}</small></button>
        <div class="sub" ${g.open || notes.some(n => n.id === current) || query ? "" : "hidden"}>${notes.map(n => `<button type="button" data-note="${n.id}" class="${current === n.id ? "active" : ""}"><span>${esc(n.kind)} · ${esc(n.title)}</span><small>${esc(n.progress ?? "")}</small></button>`).join("")}</div>`;
    }).join("");
    const mats = vm.materials.filter(x => match(x.material.title));
    must("#noteTree").innerHTML = `<input type="search" placeholder="노트 찾기" aria-label="노트 찾기" value="${esc(query)}" id="noteFind">
      <div class="tree-h">고정</div>${studyPageLink(vm)}${pin(vm.notes.defaultId, "", "노트")}${vm.study.state === "none" ? pin(vm.study.noteId, "", "초안 없음") : pin(vm.study.noteId, "", vm.study.confirmed ? "확정" : "확인", vm.study.confirmed ? "" : "need-s")}
      <div class="tree-h">과목</div>${groups || (live ? `<p class="tree-empty dim">${esc(vm.availability.notes.reason)}</p>` : "")}
      <div class="tree-h">내 자료 <span class="mono">${vm.materials.length}</span></div>
      ${mats.map(x => `<button type="button" data-note="mat-${esc(x.id)}" class="${current === "mat-" + x.id ? "active" : ""}"><span><i class="sw" style="--c:var(--lime)"></i>${esc(x.material.title)}</span><small>${x.read.length}/${x.analysis.units.length}</small></button>`).join("")}
      <button type="button" data-act="mat-add"><span>${ICON("plus")}자료 추가</span><small>붙여넣기</small></button>`;
  }
  life.on(host, "input", e => { const t = e.target as HTMLInputElement; if (t.id === "noteFind") { query = t.value.trim(); renderTree(m()); const f = $<HTMLInputElement>("#noteFind"); if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); } } });

  // ---------- blocks ----------
  const src = (id: string | undefined) => (id ? m().sources[id] : undefined);
  function clipBody(b: BlockView) {
    const s = src(b.sourceIds?.[0]);
    if (!s?.highlight) return esc(b.text);
    const mark = s.body.slice(s.highlight.start, s.highlight.end), i = b.text.indexOf(mark);
    return i < 0 ? esc(b.text) : esc(b.text.slice(0, i)) + `<mark>${esc(mark)}</mark>` + esc(b.text.slice(i + mark.length));
  }
  const chips = (ids: string[] | undefined) => (ids ?? []).map(id => { const s = src(id); return s ? `<button class="srcchip" type="button" data-src="${s.id}" data-hl="${s.id}">${esc(s.chip)}</button>` : ""; }).join("");
  function aiHTML(b: BlockView) {
    if (idleAI?.blockId === b.id) return `<div class="b-ai idle"><div class="ai-h"><span class="ai-orb">${ICON("agent")}</span><span class="sec-s">AI 블록</span><span class="ci-chip"><span class="ci-dots"><b></b><b></b></span><span>읽는 것: 이 노트 · 퀴즈 3 공지 · ▶ 31:05</span><span class="mono">제안으로만</span></span></div>
      <div class="ai-in"><input value="${esc(idleAI.prompt)}" aria-label="에이전트에게" data-ai-in><button class="btn lime sm" type="button" data-ai="run">실행 <kbd>↵</kbd></button></div></div>`;
    const pend = !!b.pending, run = streaming === b.id;
    return `<div class="b-ai ${run ? "running" : pend ? "proposed" : "accepted"}"><div class="ai-h"><span class="ai-orb">${ICON("agent")}</span><span class="derived${pend ? " ghost" : ""}">${ICON("agent")}파생 · 근거 ${b.sourceIds?.length ?? 0}</span>${!pend ? `<span class="okc">${ICON("check")}확정</span>` : ""}<span class="grow"></span><span class="ai-slot"></span></div>
      <div class="ai-out">${run ? "" : esc(b.text)}</div>
      ${run ? "" : `<div class="ai-src">${chips(b.sourceIds)}</div>`}
      ${pend && !run ? `<div class="ai-f"><span class="dim">에이전트 제안 · 내 블록은 바꾸지 않았어요</span><span class="grow"></span><button class="btn quiet sm" type="button" data-ai="reject">거절 <kbd>Esc</kbd></button><button class="btn lime sm" type="button" data-ai="accept">수락 <kbd>↵</kbd></button></div>` : ""}</div>`;
  }
  function blockHTML(b: BlockView): string {
    const ce = (cls: string, tag = "p", ph = "") => `<${tag} class="${cls}" contenteditable="true" spellcheck="false"${ph ? ` data-ph="${ph}"` : ""}>${esc(b.text)}</${tag}>`;
    let inner = "";
    if (idleAI?.blockId === b.id) inner = aiHTML(b);
    else switch (b.type) {
      case "h1": case "h2": inner = ce("b-h2", "h2", "제목"); break;
      case "h3": inner = ce("b-h3", "h3", "소제목"); break;
      case "p": inner = ce("b-p", "p", "'/'로 블록 추가 · 빈 줄에서 Space로 에이전트"); break;
      case "quote": inner = ce("b-q", "blockquote"); break;
      case "divider": inner = `<hr class="b-hr">`; break;
      case "math": inner = ce("b-math", "div"); break;
      case "todo": inner = `<label class="b-todo${b.checked ? " done" : ""}"><input type="checkbox" ${b.checked ? "checked" : ""}><span class="box">${ICON("check")}</span><span class="tt" contenteditable="true" spellcheck="false">${esc(b.text)}</span></label>`; break;
      case "toggle": inner = `<div class="b-toggle${b.open ? " open" : ""}"><button class="tg" type="button" data-toggle aria-expanded="${!!b.open}">${ICON("chev")}</button>${ce("b-p", "span")}</div>`; break;
      case "callout": inner = `<div class="b-callout"><span class="co-ic">${ICON("flag")}</span><div>${b.emphasis ? `<span class="kind due">${esc(b.emphasis)}</span>` : ""}${ce("", "p")}</div></div>`; break;
      case "clip": case "textbook": {
        const s = src(b.sourceIds?.[0]);
        inner = `<div class="b-clip${b.type === "textbook" ? " textbook" : ""}"><div class="clip-h"><span class="orig">${b.type === "textbook" ? "교재" : "원문"}</span>${s?.courseId ? `<span class="ci-course">${sw(app, s.courseId)}${esc(cname(app, s.courseId))}</span>` : ""}<span class="dim mono">${esc(s?.chip ?? "")}</span></div>
          <p>${clipBody(b)}</p><div class="src">${s ? `<button class="src-l" type="button" data-src="${s.id}">원문 · ${esc(b.caption ?? s.label)}</button>` : `<span>${esc(b.caption ?? "")}</span>`}${s ? `<span class="ok">${ICON("check")}${s.kind === "textbook" ? "교재 위치" : "본문 확인"}</span>` : ""}</div></div>`;
        break;
      }
      case "segment": {
        const s = src(b.sourceIds?.[0]);
        inner = `<div class="b-seg"><button class="seg-play" type="button" aria-label="${esc(s?.timecode ?? "")}부터 재생">${ICON("play")}</button><div class="seg-m"><div class="seg-h"><span class="mono tc">▶ ${esc(s?.timecode ?? "")}</span><span class="dim">${esc(s?.title ?? "강의 영상")}</span></div>
          <p>“${clipBody(b)}”</p><div class="seg-bar"><span></span></div><div class="src">${s ? `<button class="src-l" type="button" data-src="${s.id}">원문 · ${esc(b.caption ?? s.label)}</button>` : ""}</div></div><div class="seg-frame" aria-hidden="true"><span>${esc(page()?.week ?? "")}주차</span><b>${live ? esc(page()?.course.glyph ?? "") : "ε"}</b></div></div>`;
        break;
      }
      case "ai": inner = aiHTML(b); break;
      case "embed": { const bd = m().board; inner = `<a class="b-board" href="#board"><div class="mini-board big" aria-hidden="true"><i></i><i></i><i></i><b></b><span></span></div><div><span class="sec-s">보드 임베드</span><b>${esc(bd.title)}</b><small>카드 ${bd.items.length} · 화살표 ${bd.arrows.length} · 열기 ↗</small></div></a>`; break; }
    }
    return `<div class="blk${b.pending ? " pend" : ""}" data-id="${b.id}" data-t="${b.type}" data-srcs="${esc((b.sourceIds ?? []).join(" "))}"><span class="blk-g"><button class="b-plus" type="button" aria-label="블록 추가" tabindex="-1">${ICON("plus")}</button><button class="b-grip" type="button" aria-label="끌어서 순서 바꾸기" tabindex="-1">${ICON("grip")}</button></span><div class="bc">${inner}</div></div>`;
  }

  // ---------- pages ----------
  function memoHTML(p: NotePageView, vm: ViewModel) {
    const sources = [...new Set(p.blocks.flatMap(b => b.sourceIds ?? []))];
    const prop = vm.proposals.find(x => x.pending && x.steps.some(s => "noteId" in s.op && s.op.noteId === p.id));
    const dl = vm.deadlines.find(d => d.courseId === p.courseId && !d.far);
    return `<article class="page memo" id="page">
      <div class="cover" aria-hidden="true"><span class="cover-n">${String(p.week).padStart(2, "0")}</span><span class="cover-k mono">${esc(p.kind === "강의 노트" ? "LECTURE" : p.kind === "복습" ? "REVIEW" : "MEMO")} · W${p.week}</span></div>
      <div class="page-in"><div class="pg-ico" aria-hidden="true">${ICON("notes")}</div>
        <h1 class="pg-title" contenteditable="true" spellcheck="false" data-title>${esc(p.title)}</h1>
        <div class="props"><span class="prop"><span class="pk">과목</span><span class="pv">${sw(app, p.courseId)}${esc(p.course.name)}</span></span><span class="prop"><span class="pk">주차</span><span class="pv mono">${p.week}</span></span>
          <span class="prop"><span class="pk">유형</span><span class="pv">${esc(p.kind)}</span></span>${dl ? `<span class="prop"><span class="pk">마감</span><span class="pv mono">${esc(dl.when)}</span></span>` : ""}
          <span class="prop"><span class="pk">근거</span><span class="pv">${p.sourceCount}</span></span><span class="grow"></span><span class="mono dim" id="noteSaved">저장됨 · ${esc(p.savedAt)} · 버전 ${p.version}</span></div>
        <div class="blocks" id="blocks">${p.blocks.map(blockHTML).join("")}</div>
        <div class="page-foot">${live ? `<span class="dim">${esc(vm.availability.agent.reason)}</span>` : `<button class="btn quiet sm" type="button" data-ai-run="note-summary">${ICON("agent")}요약 제안</button><button class="btn quiet sm" type="button" data-ai-run="note-quiz">${ICON("agent")}퀴즈로</button><button class="btn quiet sm" type="button" data-ai-run="note-continue">${ICON("agent")}이어 쓰기</button><span class="grow"></span><button class="btn quiet sm" type="button" data-reset-note>${ICON("undo")}처음대로</button>`}</div>
      </div></article>
      <aside class="margin">
        <div class="mg-card agent"><div class="mg-h"><span class="ai-orb sm">${ICON("agent")}</span><b>에이전트</b><span class="mono dim">${esc(prop?.created ?? (vm.study.state === "none" ? "" : vm.study.drafted))}</span></div>
          <p>${prop ? `${esc(prop.title)} 제안이 기다려요 · ${esc(prop.summary)}. 수락하기 전엔 내 블록에 섞이지 않아요.` : "제안은 AI 블록으로만 들어와요. 학생이 쓴 블록은 덮어쓰지 않아요."}</p>${chips(prop?.steps[0] && "noteId" in prop.steps[0].op && prop.steps[0].op.op === "insert" ? prop.steps[0].op.block.sourceIds : sources.slice(0, 2))}</div>
        <div class="mg-card"><div class="mg-h"><b>근거</b><span class="mono dim">${sources.length}</span></div>${sources.length ? `<ul class="mg-src">${sources.map(id => { const s = src(id); return s ? `<li><button class="srcchip" type="button" data-src="${s.id}" data-hl="${s.id}">${esc(s.chip)}</button><span>${esc(s.title)}</span></li>` : ""; }).join("")}</ul>` : `<p class="dim">원문에서 온 블록이 아직 없어요.</p>`}</div>
        <div class="mg-card ver"><div class="mg-h"><b>버전 기록</b></div><ul><li><span class="mono">${esc(p.savedAt)}</span> 버전 ${p.version}</li><li><span class="mono">AI</span> 확정 블록 ${p.blocks.filter(b => b.type === "ai" && !b.pending).length}</li></ul></div>
      </aside>`;
  }
  /** V-13: no draft this run (preview: the course was not collected; live: no draft service) — an honest empty page,
   *  never units to read or a draft to confirm. */
  function studyNoneHTML(p: NotePageView, vm: ViewModel) {
    const why = live ? vm.availability.study.reason : `${p.course.name} 수업을 이번 수집에서 아직 읽지 못해 복습 노트 초안이 없어요 · ${p.course.statusWord}`;
    return `<article class="page study study-none" id="page">
      <div class="study-head"><div class="sh-l">
        <p class="kicker"><a class="back-link" href="#notes/${esc(vm.notes.defaultId)}">${ICON("chev")}노트</a><span class="kind">${ICON("flag")}복습 노트</span><span class="ci-course">${sw(app, p.courseId)}${esc(p.course.name)} · ${p.week}주차</span></p>
        <h1 class="pg-title">${esc(p.title)}</h1>
        <div class="props"><span class="prop"><span class="pk">상태</span><span class="pv" id="studyState"><span class="status wait">${ICON("unk")}초안 없음</span></span></span></div></div></div>
      <div class="study-empty">${unavailHTML(why)}<p class="dim">초안이 생기면 여기서 읽고 꾹 눌러 확정해요. 확정하기 전에는 아무것도 저장하지 않아요.</p></div></article>`;
  }
  function studyHTML(p: NotePageView, vm: ViewModel) {
    if (vm.study.state === "none") return studyNoneHTML(p, vm);
    const st = vm.study, reads = st.read.length, n = st.units.length;
    return `<article class="page study${st.confirmed ? " confirmed" : ""}" id="page">
      <div class="study-head"><div class="sh-l">
        <p class="kicker"><a class="back-link" href="#notes/${esc(vm.notes.defaultId)}">${ICON("chev")}노트</a><span class="kind">${ICON("flag")}복습 노트</span><span class="ci-course">${sw(app, p.courseId)}${esc(p.course.name)} · ${p.week}주차</span></p>
        <h1 class="pg-title">${esc(p.title)}</h1>
        <div class="props"><span class="prop"><span class="pk">상태</span><span class="pv" id="studyState">${st.confirmed ? `<span class="status done">${ICON("check")}확정 · 초안 ${esc(st.draftHash)}</span>` : `<span class="needs-chip">확인 필요</span><span class="mono dim">초안 ${esc(st.draftHash)}</span>`}</span></span>
          <span class="prop"><span class="pk">작성</span><span class="pv"><span class="derived">${ICON("agent")}파생 · 에이전트 ${esc(st.drafted)}</span></span></span>
          <span class="prop"><span class="pk">진도</span><span class="pv"><span class="mono" id="readN">${esc(st.label)}</span></span></span></div>
        <div class="progress" aria-label="읽음 진도 ${st.percent}%"><span style="width:${st.percent}%"></span></div></div></div>
      <div class="study-grid">
        <nav class="toc" aria-label="목차">${st.units.map((u, i) => `<a href="#notes/study" data-unit="${i}" class="${st.read.includes(i) ? "read" : ""}"><span class="mono">${i + 1}</span>${esc(u.title)}<i>${ICON("check")}</i></a>`).join("")}
          <details class="integ"><summary>무결성 세부</summary><p class="mono">${esc(st.integrity)} · 초안 ${esc(st.draftHash)}</p></details></nav>
        <div class="units">${st.units.map((u, i) => `<section class="unit" id="unit-${i}">
            <h2><span class="mono">${i + 1}</span>${esc(u.title)}</h2><p class="preq"><b>읽기 전 질문</b>${esc(u.question)}</p><p class="ub">${esc(u.body)}</p>
            ${u.quote ? `<blockquote class="pq">“${esc(u.quote.text)}”<cite class="mono"><button class="src-l" type="button" data-quote="${i}">▶ ${esc(u.quote.timecode)} · 교수 발언 · 전사</button></cite></blockquote>` : ""}
            <div class="ufoot"><span class="src"><span>원문 · ${esc(u.locator)}</span></span><label class="todo rc"><input type="checkbox" data-read="${i}" ${st.read.includes(i) ? "checked" : ""}><span class="box">${ICON("check")}</span><span class="tt">읽었어요</span></label></div></section>`).join("")}
          <section class="unit selfq"><h2><span class="mono">?</span>자기 점검</h2>${st.questions.map((q, i) => `<details class="qd"><summary><label class="todo rc"><input type="checkbox" data-check="${i}" ${st.checked.includes(i) ? "checked" : ""}><span class="box">${ICON("check")}</span></label>${esc(q.q)}</summary><p class="dim">${esc(q.a)}</p></details>`).join("")}</section>
          <footer class="confirm-bar" id="confirmBar">${st.confirmed ? `<span class="status done">${ICON("check")}확정됨</span><span class="dim">확정 · 초안 ${esc(st.draftHash)} · 이후 고친 건 내 수정으로 남아요</span><span class="grow"></span><a class="btn quiet sm" href="#board">보드로 가기</a>`
            : `<div><b>이 초안을 확인했나요?</b><span class="dim">지금 보고 있는 초안 ${esc(st.draftHash)}에만 유효해요 · 꾹 눌러 확정</span></div><span class="grow"></span><button class="btn plate hold-btn" type="button" id="holdBtn"><span class="fill"></span><span class="hl">확인하고 저장</span></button>`}</footer>
        </div>
        <aside class="smargin">${vm.segments.slice(0, 2).map((s, i) => `<div class="mg-card${i === 0 ? " agent" : ""}"><div class="mg-h">${i === 0 ? `<span class="ai-orb sm">${ICON("agent")}</span>` : ""}<b>${i === 0 ? "시험 포인트" : "교수 설명"}</b><span class="mono dim">▶ ${esc(s.timecode)}</span></div><p>${esc(s.title)} — ${esc(s.why)}</p><button class="srcchip" type="button" data-src="${s.sourceId}">${ICON("play")}${esc(s.timecode)}</button></div>`).join("")}
          <div class="mg-card"><div class="mg-h"><b>제출</b></div><p class="dim">과제·시험은 초안까지만 만들어요. 제출은 LMS에서 직접 해요.</p></div></aside>
      </div></article>`;
  }
  function matLine(mv: MaterialView, start: number, end: number) {
    const b = mv.material.body, ls = b.lastIndexOf("\n", start - 1) + 1, nl = b.indexOf("\n", end), le = nl < 0 ? b.length : nl;
    return `${esc(b.slice(ls, start))}<mark>${esc(b.slice(start, end))}</mark>${esc(b.slice(end, le))}`;
  }
  function materialHTML(mv: MaterialView) {
    const a = mv.analysis, read = mv.read.length, n = a.units.length, pct = n ? Math.round(read / n * 100) : 0;
    return `<article class="page memo mat-page" id="page"><div class="page-in">
      <p class="kicker"><span class="kind">${mv.material.kind === "notice" ? "공지" : "강의노트·전사"}</span><span class="ci-course"><i class="sw" style="--c:var(--lime)"></i>${esc(mv.material.course)}</span><span class="mono dim">내 자료 · 이 브라우저에만 저장</span></p>
      <h1 class="pg-title">${esc(mv.material.title)}</h1>
      <div class="props"><span class="prop"><span class="pk">원문 작성일</span><span class="pv mono">${esc(mv.material.sourceDate ?? "없음")}</span></span><span class="prop"><span class="pk">날짜</span><span class="pv">${a.dates.length}</span></span>
        <span class="prop"><span class="pk">읽음</span><span class="pv mono">${read}/${n}</span></span>${mv.unsaved ? `<span class="prop"><span class="warn-s">저장 안 됨 · 이 탭에만 있어요</span></span>` : ""}<span class="grow"></span>
        <button class="btn quiet sm" type="button" data-mat-src="${esc(mv.id)}">${ICON("eye")}원문 보기</button><button class="btn quiet sm" type="button" data-open-mat="${esc(mv.id)}">자료함</button>${mv.published ? `<span class="status done">${ICON("check")}게시됨</span>` : `<button class="btn quiet sm" type="button" data-publish="${esc(mv.id)}">게시</button>`}</div>
      <div class="progress" aria-label="읽음 ${pct}%"><span style="width:${pct}%"></span></div>
      <h2 class="b-h2">날짜 후보</h2>
      ${a.dates.length ? a.dates.map(d => `<div class="b-clip"><div class="clip-h"><button class="orig" type="button" data-mat-src="${esc(mv.id)}" data-start="${d.start}" data-end="${d.end}">원문</button><b class="mono">${esc(d.date ?? "날짜 미정")}${d.time ? " " + esc(d.time) : ""}</b>${d.needsReview ? `<span class="lms-badge lms-badge--review">확인 필요</span>` : `<span class="ok">${ICON("check")}원문에서 읽음</span>`}</div>
        <p>${matLine(mv, d.start, d.end)}</p>${d.reason ? `<div class="src"><span>${esc(d.reason)}</span></div>` : ""}</div>`).join("") : `<p class="dim">원문에서 날짜를 찾지 못했어요.</p>`}
      <h2 class="b-h2">읽기 단위 <span class="mono dim">${read}/${n}</span></h2>
      ${a.units.map(u => `<div class="mat-unit${mv.read.includes(u.id) ? " read" : ""}"><p>${esc(u.text)}</p><div class="ufoot"><button class="src-l" type="button" data-mat-src="${esc(mv.id)}" data-start="${u.start}" data-end="${u.end}">원문 줄</button><label class="todo rc"><input type="checkbox" data-unit-read="${esc(u.id)}" ${mv.read.includes(u.id) ? "checked" : ""}><span class="box">${ICON("check")}</span><span class="tt">읽었어요</span></label></div></div>`).join("")}
      </div></article><aside class="margin"><div class="mg-card"><div class="mg-h"><b>원문 그대로</b></div><p class="dim">날짜는 원문 위치(오프셋) 그대로 표시해요. 모호한 날짜는 ‘확인 필요’로 남겨요.</p></div></aside>`;
  }
  /** Live with no note pages: what is missing (core's reason) and where the real course notes are written. */
  function emptyHTML(vm: ViewModel) {
    return `<article class="page memo" id="page"><div class="page-in"><p class="kicker"><span class="kind">${ICON("notes")}노트</span><span class="mono dim">${esc(vm.demoLabel)}</span></p>
        <h1 class="pg-title">노트</h1>${unavailHTML(vm.availability.notes.reason)}
        <div class="page-foot"><a class="btn plate sm" href="#settings">${ICON("gear")}설정에서 강의 노트 쓰기</a><button class="btn quiet sm" type="button" data-act="mat-add">${ICON("plus")}자료 추가</button></div></div></article>
      <aside class="margin"><div class="mg-card"><div class="mg-h"><b>여기 있는 것</b><span class="mono dim">${vm.materials.length}</span></div><p class="dim">붙여넣은 내 자료는 이 브라우저에만 저장돼요 · 왼쪽 목록에서 열어 날짜와 읽기 단위를 봐요.</p></div></aside>`;
  }
  function render(animate = false) {
    const vm = m();
    renderTree(vm);
    if (ctx.ui.renderStudyDrafts?.(scroll)) return;
    if (current.startsWith("mat-")) {
      const mv = vm.materials.find(x => "mat-" + x.id === current);
      scroll.dataset.note = "mat";
      scroll.innerHTML = mv ? materialHTML(mv) : `<div class="page memo"><div class="page-in"><p class="lms-empty">이 자료는 지워졌어요.</p></div></div>`;
    } else {
      const p = page() ?? vm.notes.pages[vm.notes.defaultId];
      if (!p) { scroll.dataset.note = "empty"; scroll.innerHTML = emptyHTML(vm); host.querySelector(".notes")?.classList.remove("study-mode"); return; }
      current = p.id;
      scroll.dataset.note = p.id === vm.study.noteId ? "study" : "memo";
      scroll.innerHTML = p.id === vm.study.noteId ? studyHTML(p, vm) : memoHTML(p, vm);
      if (p.id === vm.study.noteId) bindHold();
    }
    host.querySelector(".notes")?.classList.toggle("study-mode", scroll.dataset.note === "study");
    if (animate) enter(scroll.firstElementChild, { y: 8, dur: 280 });
  }

  // ---------- editing ----------
  const blockOf = (el: Element | null) => el?.closest<HTMLElement>(".blk") ?? null;
  const bv = (id: string) => page()?.blocks.find(b => b.id === id);
  function flush(id: string) {
    const t = timers.get(id); if (t) { clearTimeout(t); timers.delete(id); }
    const el = $(`.blk[data-id="${CSS.escape(id)}"] [contenteditable]`, scroll), b = bv(id);
    if (!el || !b || !page()) return;
    const text = el.innerText.replace(/\n$/, "");
    if (text === b.text) return;
    const inv = applyOp({ op: "update", noteId: current, blockId: id, patch: { text } }, { quiet: true, record: false });
    if (inv && !firstText.has(id)) { firstText.set(id, b.text); undo.push([inv]); }
  }
  function insertAfter(afterId: string, block: Block, focus = true) {
    $$(".blk", scroll).forEach(n => flush(n.dataset.id ?? ""));
    const rest = $$(".blk", scroll);
    flip(rest, () => applyOp({ op: "insert", noteId: current, afterId, block }), { dur: 180 });
    const n = $(`.blk[data-id="${CSS.escape(block.id)}"]`, scroll);
    enter(n, { y: 4, dur: 180 });
    if (focus) focusBlock(block.id);
  }
  function focusBlock(id: string, end = false) {
    const ed = $(`.blk[data-id="${CSS.escape(id)}"] [contenteditable]`, scroll);
    if (!ed) return;
    ed.focus();
    const r = document.createRange(); r.selectNodeContents(ed); r.collapse(!end ? true : false); const s = getSelection(); s?.removeAllRanges(); s?.addRange(r);
  }
  const newBlock = (type: Block["type"] = "p"): Block => ({ id: nid(), type, text: "", by: "student", provenance: "user-authored", ...(type === "todo" ? { checked: false } : {}) });
  life.on(scroll, "input", e => {
    const t = e.target as HTMLElement;
    if (t.matches("[data-title]") || t.matches("[data-ai-in]")) return;
    const blk = blockOf(t); if (!blk) return;
    const id = blk.dataset.id ?? "";
    const old = timers.get(id); if (old) clearTimeout(old);
    timers.set(id, life.timeout(() => flush(id), 400) as unknown as number);
    slashCheck(t, blk);
  });
  life.on(scroll, "focusout", e => {
    const t = e.target as HTMLElement;
    if (t.matches("[data-title]")) { const title = t.innerText.trim(); if (title && title !== page()?.title) applyOp({ op: "rename", noteId: current, title }, { quiet: true }); return; }
    const blk = blockOf(t); if (blk && t.matches("[contenteditable]")) { flush(blk.dataset.id ?? ""); firstText.delete(blk.dataset.id ?? ""); }
  });
  life.on(scroll, "change", e => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.read !== undefined) { const i = Number(t.dataset.read); quietly(app, () => ctx.actions.study.toggleRead(i)); paintStudyProgress(); if (t.checked) anim(t.nextElementSibling, [{ transform: "scale(.82)" }, { transform: "none" }], { dur: 380, ease: E.success }); return; }
    if (t.dataset.check !== undefined) { quietly(app, () => ctx.actions.study.toggleCheck(Number(t.dataset.check))); return; }
    if (t.dataset.unitRead !== undefined) { const id = current.slice(4); ctx.actions.materials.setRead(id, t.dataset.unitRead, t.checked); return; }
    const blk = blockOf(t);
    if (blk && t.type === "checkbox") {
      applyOp({ op: "update", noteId: current, blockId: blk.dataset.id ?? "", patch: { checked: t.checked } }, { quiet: true });
      blk.querySelector(".b-todo")?.classList.toggle("done", t.checked);
      if (t.checked) anim(blk.querySelector(".box"), [{ transform: "scale(.82)" }, { transform: "none" }], { dur: 380, ease: E.success });
    }
  });
  function paintStudyProgress() {
    const st = m().study, rn = $("#readN"); if (rn) rn.textContent = st.label;
    const bar = $(".study .progress span"); if (bar) bar.style.width = st.percent + "%";
    $$(".toc a[data-unit]", scroll).forEach(a => a.classList.toggle("read", st.read.includes(Number(a.dataset.unit))));
  }
  life.on(scroll, "keydown", e => {
    const t = e.target as HTMLElement;
    if (t.matches("[data-ai-in]")) {
      if (e.key === "Enter") { e.preventDefault(); void runIdle(); }
      if (e.key === "Escape") { e.preventDefault(); const id = idleAI?.blockId; idleAI = null; render(); if (id) focusBlock(id); }
      return;
    }
    if (t.matches("[data-title]") && e.key === "Enter") { e.preventDefault(); t.blur(); return; }
    if (slash.open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); slash.i = Math.max(0, Math.min(slash.list.length - 1, slash.i + (e.key === "ArrowDown" ? 1 : -1))); paintSlash(); return; }
      if (e.key === "Enter") { e.preventDefault(); applySlash(slash.list[slash.i]); return; }
      if (e.key === "Escape") { e.preventDefault(); closeSlash(); return; }
    }
    const blk = blockOf(t), ed = t.closest<HTMLElement>("[contenteditable]");
    if (!blk || !ed) return;
    const id = blk.dataset.id ?? "", b = bv(id);
    if (!b) return;
    if (e.key === " " && !ed.innerText.trim() && b.type === "p" && !live) { e.preventDefault(); idleAI = { blockId: id, prompt: "이 노트 요약해 줘" }; render(); const inp = $<HTMLInputElement>("[data-ai-in]", scroll); inp?.focus(); inp?.select(); return; }
    if (e.key === "Enter" && !e.shiftKey && (["p", "h1", "h2", "h3", "todo", "quote"] as Block["type"][]).includes(b.type)) { e.preventDefault(); flush(id); insertAfter(id, newBlock(b.type === "todo" ? "todo" : "p")); return; }
    if (e.key === "Backspace" && !ed.innerText.trim() && (page()?.blocks.length ?? 0) > 1) {
      e.preventDefault();
      const blocks = page()!.blocks, i = blocks.findIndex(x => x.id === id), prev = blocks[i - 1];
      const rest = $$(".blk", scroll).filter(x => x !== blk);
      flip(rest, () => applyOp({ op: "remove", noteId: current, blockId: id }));
      if (prev) focusBlock(prev.id, true);
    }
  });

  // ---------- slash menu ----------
  const slash = { open: false, i: 0, list: SLASH, id: "", q: "" };
  function slashCheck(ed: HTMLElement, blk: HTMLElement) {
    const b = bv(blk.dataset.id ?? ""), mt = (ed.innerText || "").match(/(^|\s)\/([^\s/]*)$/);
    if (mt && b && ["p", "h2", "h3"].includes(b.type)) { if (!slash.open) openSlash(ed, b.id); slash.q = mt[2] ?? ""; slash.list = SLASH.filter(s => !slash.q || s.n.includes(slash.q) || s.t.includes(slash.q)); slash.i = 0; paintSlash(); }
    else if (slash.open) closeSlash();
  }
  function openSlash(ed: HTMLElement, id: string) {
    Object.assign(slash, { open: true, id, list: SLASH, i: 0, q: "" });
    let menu = $("#slashMenu");
    if (!menu) { menu = document.createElement("div"); menu.id = "slashMenu"; menu.className = "slash"; menu.setAttribute("role", "listbox"); menu.setAttribute("aria-label", "블록 넣기"); must("#b-float").append(menu); }
    const sr = getSelection()?.rangeCount ? getSelection()!.getRangeAt(0).getBoundingClientRect() : null, r = sr && sr.bottom ? sr : ed.getBoundingClientRect();
    menu.style.left = Math.max(12, Math.min(innerWidth - 272, r.left - 6)) + "px"; menu.style.top = Math.min(innerHeight - 380, r.bottom + 8) + "px"; menu.hidden = false;
    paintSlash();
    anim(menu, [{ opacity: 0, transform: "translateY(-4px) scale(.98)" }, { opacity: 1, transform: "none" }], { dur: 160 });
  }
  function paintSlash() {
    const menu = $("#slashMenu"); if (!menu) return;
    menu.innerHTML = `<div class="sl-h sec-s">블록 넣기${slash.q ? ` · “${esc(slash.q)}”` : ""}</div>` + (slash.list.map((s, i) => `<div class="sl-row${i === slash.i ? " on" : ""}${s.agent ? " agent" : ""}" data-i="${i}" role="option" aria-selected="${i === slash.i}"><span class="ck-ic">${ICON(s.ic)}</span><span>${s.n}</span>${s.k ? `<kbd>${s.k}</kbd>` : ""}</div>`).join("") || `<p class="ck-empty">없어요</p>`);
    menu.onmousedown = e => { e.preventDefault(); const r = (e.target as Element).closest<HTMLElement>(".sl-row"); if (r) applySlash(slash.list[Number(r.dataset.i)]); };
  }
  function closeSlash() { slash.open = false; const menu = $("#slashMenu"); if (menu) menu.hidden = true; }
  function applySlash(s: (typeof SLASH)[number] | undefined) {
    closeSlash();
    const b = bv(slash.id);
    if (!s || !b) return;
    const el = $(`.blk[data-id="${CSS.escape(b.id)}"] [contenteditable]`, scroll), txt = (el?.innerText ?? b.text).replace(/(^|\s)\/[^\s/]*$/, "$1").trim();
    if (s.t === "ai" && live) { agentOff(); return; }
    if (s.t === "ai") { applyOp({ op: "update", noteId: current, blockId: b.id, patch: { text: "" } }, { quiet: true }); idleAI = { blockId: b.id, prompt: txt || "이 노트 요약해 줘" }; render(); $<HTMLInputElement>("[data-ai-in]", scroll)?.focus(); return; }
    applyOp({ op: "update", noteId: current, blockId: b.id, patch: { type: s.t, text: s.t === "math" ? txt || "TR = P × Q" : s.t === "callout" ? txt || "중요한 것" : txt, ...(s.t === "todo" ? { checked: false } : {}) } });
    enter($(`.blk[data-id="${CSS.escape(b.id)}"]`, scroll), { y: 4, dur: 180 });
    focusBlock(b.id, true);
  }
  life.on(document, "pointerdown", e => { if (slash.open && !(e.target as Element).closest?.("#slashMenu")) closeSlash(); });

  // ---------- AI blocks (M9): real proposals, streamed in ----------
  const kindFor = (q: string): AIKind => /퀴즈|문제/.test(q) ? "note-quiz" : /이어/.test(q) ? "note-continue" : "note-summary";
  async function runAI(kind: AIKind, afterId: string | null) {
    if (live) { idleAI = null; agentOff(); return; }
    if (current.startsWith("mat-") || current === m().study.noteId) current = "lec13";
    const p = quietly(app, () => ctx.actions.agent.propose({ kind, noteId: current, afterBlockId: afterId }));
    if (!p) { idleAI = null; render(); toast("이 노트에 같은 제안이 이미 기다리고 있어요 · 먼저 수락하거나 거절해 주세요"); $(".blk.pend", scroll)?.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" }); return; }
    const step = p.steps[0], op = step?.op, block = op && "noteId" in op && op.op === "insert" ? op.block : null;
    idleAI = null; streaming = block?.id ?? null;
    render();
    const blk = block ? $(`.blk[data-id="${CSS.escape(block.id)}"]`, scroll) : null;
    if (!blk || !block) { streaming = null; render(); return; }
    blk.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" });
    const tp = thinkPill(must(".ai-slot", blk), "노트·공지 읽는 중"); app.setAgent(true, "노트 읽는 중");
    await sleep(reduced() ? 200 : 900);
    tp.set("쓰는 중");
    const out = must(".ai-out", blk), words = block.text.split(" ");
    if (reduced()) out.textContent = block.text;
    else for (let i = 0; i < words.length; i++) { const s = document.createElement("span"); s.textContent = words[i] + " "; out.append(s); s.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, fill: "both" }); if (i < 60) await sleep(22); }
    tp.done("제안 준비됨 · 확인 필요"); app.setAgent(false);
    await sleep(300);
    streaming = null; render();
    anim($(`.blk[data-id="${CSS.escape(block.id)}"] .ai-f`, scroll), [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { dur: 280 });
  }
  async function runIdle() {
    if (!idleAI) return;
    const inp = $<HTMLInputElement>("[data-ai-in]", scroll), q = inp?.value.trim() || idleAI.prompt, id = idleAI.blockId;
    await runAI(kindFor(q), id);
  }
  app.hooks.noteAI = kind => { void runAI(kind, page()?.blocks.at(-2)?.id ?? null); };
  function decide(blockId: string, accept: boolean) {
    const b = bv(blockId);
    if (!b?.pending) return;
    const p = m().proposals.find(x => x.id === b.pending!.proposalId);
    if (accept) {
      ctx.actions.agent.accept(b.pending.proposalId, b.pending.stepId);
      const ok = $(`.blk[data-id="${CSS.escape(blockId)}"] .okc`, scroll);
      anim(ok, [{ transform: "scale(.8)", opacity: 0 }, { transform: "none", opacity: 1 }], { dur: 380, ease: E.snap });
      if (p) undoToast(`AI 블록을 수락했어요 · 파생 · 근거 ${b.sourceIds?.length ?? 0}`, () => ctx.actions.agent.undo(p.turn), { agent: true });
    } else { ctx.actions.agent.reject(b.pending.proposalId, b.pending.stepId); toast("제안을 버렸어요 · 내 블록은 그대로예요"); }
  }

  // ---------- clicks ----------
  life.on(host, "click", e => {
    const t = e.target as Element;
    const note = closest<HTMLElement>(e, "button[data-note]");
    if (note) { app.go("notes", note.dataset.note ?? null); return; }
    const fold = closest<HTMLElement>(e, "[data-fold]");
    if (fold) { const sub = fold.nextElementSibling as HTMLElement | null; if (sub?.classList.contains("sub")) { sub.hidden = !sub.hidden; fold.setAttribute("aria-expanded", String(!sub.hidden)); } return; }
    const s = closest<HTMLElement>(e, "[data-src]");
    if (s?.dataset.src) { ctx.actions.openSource({ sourceId: s.dataset.src }); return; }
    const q = closest<HTMLElement>(e, "[data-quote]");
    if (q) { const u = m().study.units[Number(q.dataset.quote)]; if (u?.quote) ctx.actions.openSource({ sourceId: u.quote.sourceId, ...(u.quote.span ? { span: u.quote.span } : {}) }); return; }
    const ms = closest<HTMLElement>(e, "[data-mat-src]");
    if (ms) { ctx.actions.openSource({ materialId: ms.dataset.matSrc ?? "", ...(ms.dataset.start ? { start: Number(ms.dataset.start), end: Number(ms.dataset.end) } : {}) }); return; }
    const om = closest<HTMLElement>(e, "[data-open-mat]");
    if (om) { ctx.actions.materials.open(om.dataset.openMat ?? ""); return; }
    const pb = closest<HTMLElement>(e, "[data-publish]");
    if (pb) { ctx.actions.materials.publish(pb.dataset.publish ?? ""); return; }
    const ar = closest<HTMLElement>(e, "[data-ai-run]");
    if (ar) { void runAI(ar.dataset.aiRun as AIKind, page()?.blocks.at(-2)?.id ?? null); return; }
    if (closest(e, "[data-reset-note]")) { ctx.actions.notes.reset(current); undo.length = 0; toast("노트를 처음 상태로 되돌렸어요 (데모)"); return; }
    const ai = closest<HTMLElement>(e, "[data-ai]");
    if (ai) { const id = blockOf(ai)?.dataset.id ?? ""; if (ai.dataset.ai === "run") void runIdle(); else decide(id, ai.dataset.ai === "accept"); return; }
    const tg = closest<HTMLElement>(e, "[data-toggle]");
    if (tg) { const id = blockOf(tg)?.dataset.id ?? "", b = bv(id); if (b) applyOp({ op: "update", noteId: current, blockId: id, patch: { open: !b.open } }); return; }
    if (closest(e, ".b-plus")) { const id = blockOf(t)?.dataset.id ?? ""; const nb = newBlock(); insertAfter(id, nb); const ed = $(`.blk[data-id="${CSS.escape(nb.id)}"] [contenteditable]`, scroll); if (ed) openSlash(ed, nb.id); return; }
    const sp = closest<HTMLElement>(e, ".seg-play");
    if (sp) playSeg(sp.closest<HTMLElement>(".b-seg")!);
  });
  life.on(scroll, "pointerover", e => {
    const c = closest<HTMLElement>(e, "[data-hl]");
    $$(".blk.src-hl", scroll).forEach(x => x.classList.remove("src-hl"));
    if (c) $$(".blk", scroll).filter(b => (b.dataset.srcs ?? "").split(" ").includes(c.dataset.hl ?? "")).forEach(b => b.classList.add("src-hl"));
  });
  life.on(scroll, "pointerdown", e => { const g = closest<HTMLElement>(e, ".b-grip"); if (g) dragBlock(e as PointerEvent, blockOf(g)!); });
  const segAnims = new WeakMap<HTMLElement, Animation>();
  function playSeg(seg: HTMLElement) {
    const btn = must(".seg-play", seg), bar = must(".seg-bar span", seg), a = segAnims.get(seg);
    if (a) { a.cancel(); segAnims.delete(seg); btn.innerHTML = ICON("play"); return; }
    btn.innerHTML = ICON("pause-f");
    if (reduced()) { bar.style.transform = "scaleX(1)"; btn.innerHTML = ICON("play"); return; }
    const an = bar.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: 9500, easing: "linear", fill: "forwards" });
    segAnims.set(seg, an);
    an.finished.then(() => { btn.innerHTML = ICON("play"); segAnims.delete(seg); }, () => undefined);
  }
  function dragBlock(e: PointerEvent, blk: HTMLElement) {
    e.preventDefault();
    const all = $$(".blk", scroll), y0 = e.clientY, r0 = blk.getBoundingClientRect(), idx = all.indexOf(blk), blocksEl = must("#blocks", scroll);
    let target = idx;
    blk.classList.add("dragging");
    const line = document.createElement("div"); line.className = "drop-line"; blocksEl.append(line);
    const mv = (ev: PointerEvent) => {
      const dy = ev.clientY - y0; blk.style.transform = `translateY(${dy}px)`;
      const mid = r0.top + r0.height / 2 + dy; target = all.length;
      for (let i = 0; i < all.length; i++) { const r = all[i]!.getBoundingClientRect(); if (mid < r.top + r.height / 2) { target = i; break; } }
      const ref = all[Math.min(target, all.length - 1)]!.getBoundingClientRect(), hb = blocksEl.getBoundingClientRect();
      line.style.top = (target >= all.length ? ref.bottom : ref.top) - hb.top - 1 + "px";
    };
    const up = () => {
      removeEventListener("pointermove", mv); removeEventListener("pointerup", up); line.remove();
      blk.classList.remove("dragging"); blk.style.transform = "";
      const to = target > idx ? target - 1 : target;
      if (to !== idx) flip($$(".blk", scroll), () => applyOp({ op: "move", noteId: current, blockId: blk.dataset.id ?? "", index: to }));
    };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
    life.add(() => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); });
  }
  function bindHold() {
    const hb = $("#holdBtn", scroll); if (!hb) return;
    let t: number | null = null;
    const start = (e: Event) => { e.preventDefault(); hb.classList.add("holding"); t = life.timeout(confirmStudy, 900) as unknown as number; };
    const cancel = () => { if (t === null) return; clearTimeout(t); t = null; hb.classList.remove("holding"); };
    hb.addEventListener("pointerdown", start); hb.addEventListener("pointerup", cancel); hb.addEventListener("pointerleave", cancel);
    hb.addEventListener("keydown", e => { if ((e.key === " " || e.key === "Enter") && !e.repeat) start(e); });
    hb.addEventListener("keyup", e => { if (e.key === " " || e.key === "Enter") cancel(); });
  }
  function confirmStudy() {
    const st = m().study, hb = $("#holdBtn", scroll);
    const ok = quietly(app, () => ctx.actions.study.confirm(st.draftHash));
    if (!ok) { toast("초안이 바뀌어서 확정하지 않았어요 · 다시 확인해 주세요"); return; }
    if (hb) { hb.classList.remove("holding"); hb.classList.add("done"); const hl = $(".hl", hb); if (hl) hl.innerHTML = `${ICON("check")}확정됨`; }
    const ss = $("#studyState", scroll);
    if (ss) { ss.innerHTML = `<span class="status done">${ICON("check")}확정 · 초안 ${esc(st.draftHash)}</span>`; enter(ss.firstElementChild, { y: 0, s: .9, dur: 380, ease: E.snap }); }
    life.timeout(() => { render(); toast(`<span>복습 노트를 확정했어요 · 필요해요 ${m().needs.length}건 남음</span>`); }, 900);
  }

  return {
    enter(sub) {
      const vm = m(), target = sub === "study" ? vm.study.noteId : sub && (vm.notes.pages[sub] || sub.startsWith("mat-")) ? sub : current;
      const changed = target !== current; current = target; idleAI = null;
      render(changed); scroll.scrollTop = 0;
    },
    onChange(_vm: ViewModel, c: Change) {
      if (app.quiet || app.view !== "notes" || streaming) return;
      if (c.scopes.some(s => s === "notes" || s === "agent" || s === "study" || s === "materials" || s === "review" || s === "board")) {
        const focused = document.activeElement?.closest?.("#noteScroll [contenteditable], #noteFind");
        if (focused && c.source === "sync") return;
        render();
      }
    },
    key(e) {
      const p = page(), mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") {
        const inv = undo.pop();
        if (inv) { e.preventDefault(); inv.forEach(op => ctx.actions.notes.apply(op)); toast("되돌렸어요"); return true; }
        return false;
      }
      const pend = p?.blocks.find(b => b.type === "ai" && b.pending);
      if (pend && e.key === "Enter" && !onControl(e)) { e.preventDefault(); decide(pend.id, true); return true; }
      if (pend && e.key === "Escape") { e.preventDefault(); decide(pend.id, false); return true; }
      return false;
    },
  };
}
