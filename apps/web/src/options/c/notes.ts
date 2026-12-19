// Option C 「크롬」 — 노트, ported from trial C js/notes.js onto core's note docs: Notion-like block pages (slash
// menu, Enter/Backspace, ⋮⋮ drag reorder with FLIP, todo/toggle), evidence blocks that keep their 원문 (LMS clip,
// transcript segment with timecode, textbook location), the AI block (thinking pill → 22ms word stream → source
// chips → 수락 ↵ / 거절 Esc through core proposals, one undo per turn), the 복습 note with read checks and the
// hold-to-confirm (M9) bound to the draft hash, and the student's own materials as reading pages.
// Every edit is a ctx.actions.notes / study / materials / agent call.
import { mountStudySlides } from "./study-slides.js";
import { mountRatings } from "./rating.js";
import { studyCourseName } from "../../live/study-words.js";
import { openAlignmentReview } from "./alignment-review.js";
import { studyPageLink } from "../../live/study-view.js";
import type { Block, BlockView, BlockType, Change, MaterialView, NoteOp, NotePageView, ProposalKind, Source, ViewModel } from "../../core/types.js";
import type { AppC, ViewMod } from "./app.js";
import { HOLD_HINT, noteAgentHtml } from "./live-state.js";
import { $, $$, anim, closest, done, E, esc, flip, h, I, keepFocus, must, reduced, reel, replaceAddress, srcLine, viewTransition, wait } from "./kit.js";

const SLASH: [BlockType, string, string][] = [["p", "텍스트", "T"], ["h2", "제목 2", "H2"], ["h3", "제목 3", "H3"], ["todo", "할 일", "☐"], ["toggle", "토글", "▸"], ["callout", "콜아웃", "!"], ["quote", "인용", "❝"], ["divider", "구분선", "—"], ["ai", "AI 블록 · 에이전트에게", "AI"]];
const EDITABLE: BlockType[] = ["p", "h1", "h2", "h3", "todo", "toggle", "callout", "quote"];
const AI_KINDS: [Extract<ProposalKind, `note-${string}`>, string][] = [["note-summary", "요약해 줘"], ["note-quiz", "퀴즈로 만들어 줘"], ["note-continue", "이어 써 줘"]];
const bid = () => "b" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

export function initNotes(app: AppC): ViewMod {
  const { ctx, life } = app;
  const m = () => app.m();
  let cur = "", self = false, dirty = true, holdDone = false, wantFocus: { id: string; end: boolean } | null = null;
  /** The route asked for #notes/study (live has no study page, so the empty page names the draft). */
  let askedStudy = false;
  // U117: a note the settled data does not have. `wanted` is an id asked for while the data is still loading (it waits);
  // `gone` is the line shown with the default page until the student navigates again; keepGone carries it across the
  // hashchange that our own location.replace fires; focusGone moves focus to the line on the next render.
  let wanted: string | null = null, gone = "", keepGone = false, focusGone = false;
  let slash: { blockId: string; menu: HTMLElement; i: number; list: typeof SLASH } | null = null;
  let ask: { afterId: string | null; replaceId: string | null } | null = null;
  const seenAI = new Set<string>(), streaming = new Set<string>();
  for (const p of ctx.model.proposals) for (const s of p.steps) if (s.op.op === "insert" && "block" in s.op) seenAI.add(s.op.block.id);
  const timers = new Map<string, number>();
  let nextStudyOff: (() => void) | undefined;

  /** Like the trial, the notes view opens on the study draft while it still waits for the student's hold-to-confirm
   *  (V-13: only while a draft exists; with none it opens the default note). */
  const defaultPage = () => m().study.state === "draft" && m().notes.pages[m().study.noteId] ? m().study.noteId : m().notes.defaultId;
  const pageId = () => cur || defaultPage();
  const known = (id: string) => !!(m().notes.pages[id] || (id.startsWith("mat-") && m().materials.some(x => "mat-" + x.id === id)));
  /** Live note pages exist only for courses in a ready timetable, and the study page waits for the drafts read. */
  const settled = () => !app.live() || (m().availability.courses.state === "ok" && m().availability.study.state !== "loading");
  /** Says the note is not there and replaces the stale address (no new history entry; Back goes to where the student
   *  was). Focus moves to the line only when it was in this view or nowhere, never out of the palette or a dialog. */
  function declareGone() {
    const active = document.activeElement;
    focusGone = !active || active === document.body || !!active.closest("#v-notes");
    gone = "이 노트는 없어요 · 기본 노트를 보여 드려요";
    ctx.ui.announce(gone);
    replaceAddress("#notes", () => app.view === "notes" && !!gone && (keepGone = true));
  }
  const page = (): NotePageView | undefined => m().notes.pages[pageId()];
  /** Live has no study note (noteId ''), so an empty page id is never the study page. */
  const isStudy = () => !!m().study.noteId && pageId() === m().study.noteId;
  const mat = (): MaterialView | undefined => pageId().startsWith("mat-") ? m().materials.find(x => x.id === pageId().slice(4)) : undefined;
  /** A note op the student made; the immediate re-render is skipped so typing keeps its caret. */
  function apply(op: NoteOp, rerender = false) { self = !rerender; const inv = ctx.actions.notes.apply(op); self = false; return inv; }

  // ---------- tree ----------
  function treeHTML(vm: ViewModel): string {
    const id = pageId(), st = vm.study, sp = vm.notes.pages[st.noteId], live = vm.source === "live";
    const link = (pid: string, icon: string, title: string, sw: string, badge = "") => `<a href="#notes/${esc(pid)}" class="${pid === id ? "on" : ""} c-${sw}"><span class="pi">${esc(icon)}</span><span class="grow">${esc(title)}</span>${badge}</a>`;
    // V-13: with no draft this run the badge says so; never 초안 for a draft that does not exist
    const stBadge = st.state === "none" ? '<span class="st">초안 없음</span>' : st.confirmed ? '<span class="st st-ok">확정</span>' : '<span class="st">초안</span>';
    return `<button class="find" type="button" data-cmdk>${I.search}페이지 찾기<kbd>⌘K</kbd></button>
      <div class="grp"><div class="gh">복습 <span class="num">${sp ? 1 : live ? "—" : 0}</span></div>${sp ? link(sp.id, sp.icon, sp.title, sp.course.swatch, stBadge) : live ? studyPageLink(vm) || `<span class="empty-leaf">${esc(vm.availability.study.reason)}</span>` : ""}</div>
      <div class="grp"><div class="gh">과목</div>
        ${live && !vm.notes.tree.length ? `<span class="empty-leaf">${esc(vm.availability.notes.reason)}</span><a href="#settings" class="add-leaf"><span class="pi">→</span><span class="grow">설정에서 강의 노트 쓰기</span></a>` : ""}
        ${vm.notes.tree.map(g => {
          const open = g.open || g.notes.some(n => n.id === id);
          return `<button class="f" type="button" aria-expanded="${open}" data-fold="${g.course.id}"><svg class="chev" viewBox="0 0 12 12">${I.down.replace(/<\/?svg[^>]*>/g, "")}</svg><span class="sw c-${g.course.swatch}"></span><span class="grow">${esc(g.course.name)}</span></button>
          <div class="sub" ${open ? "" : "hidden"}>${g.notes.length ? g.notes.map(n => { const p = vm.notes.pages[n.id]; return link(n.id, p?.icon ?? "·", n.title, g.course.swatch, n.id === st.noteId ? stBadge : n.progress ? `<span class="st">${esc(n.progress)}</span>` : ""); }).join("") : `<span class="empty-leaf">노트 없음</span>`}</div>`;
        }).join("")}</div>
      <div class="grp"><div class="gh">내 자료 <span class="num">${vm.materials.length}</span></div>
        ${vm.materials.map(x => link("mat-" + x.id, "자", x.material.title, "lilac", x.published ? `<span class="st">${x.read.length}/${x.analysis.units.length}</span>` : '<span class="st">초안</span>')).join("")}
        <a href="#notes" data-mat-add class="add-leaf"><span class="pi">+</span><span class="grow">자료 추가</span></a></div>`;
  }

  // ---------- blocks ----------
  const hdl = `<div class="hdl"><button class="plus" type="button" aria-label="아래에 블록 추가" data-plus><svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M7 2.5v9M2.5 7h9" stroke-linecap="round"/></svg></button><button class="grip" type="button" aria-label="끌어서 순서 바꾸기" data-grip><svg viewBox="0 0 14 14" fill="currentColor"><circle cx="5" cy="3.5" r="1.1"/><circle cx="9" cy="3.5" r="1.1"/><circle cx="5" cy="7" r="1.1"/><circle cx="9" cy="7" r="1.1"/><circle cx="5" cy="10.5" r="1.1"/><circle cx="9" cy="10.5" r="1.1"/></svg></button></div>`;
  const ed = (b: { text: string }, ph: string) => `<div class="ed" contenteditable="true" data-ph="${esc(ph)}" spellcheck="false">${esc(b.text)}</div>`;
  /** Source text with its evidence span marked, when the block quotes the highlighted line. */
  function marked(text: string, s: Source | undefined): string {
    const hl = s?.highlight ? s.body.slice(s.highlight.start, s.highlight.end) : "";
    const i = hl ? text.indexOf(hl) : -1;
    return i < 0 ? esc(text) : esc(text.slice(0, i)) + "<mark>" + esc(hl) + "</mark>" + esc(text.slice(i + hl.length));
  }
  const wave = (n: number, on: number) => `<div class="wave">${Array.from({ length: n }, (_, i) => `<i class="${i < on ? "on" : ""}" style="height:${3 + Math.round(Math.abs(Math.sin(i * 1.3)) * 12 + (i % 4))}px"></i>`).join("")}</div>`;
  function segHTML(text: string, s: Source | undefined, caption: string, tc: string) {
    return `<div class="sg"><div class="frame"><div class="slide"><b>${esc(s?.title.split(" · ")[1] ?? "강의 영상")}</b><span class="fx">ε = %ΔQ / %ΔP</span></div><div class="ctl"><button type="button" data-play="${esc(tc)}" aria-label="${esc(tc)}부터 재생">${I.play}</button><span class="scrub"><i></i><b></b></span><span class="t-mono fr-tc">${esc(tc)}</span></div></div>
      <div><div class="meta"><span class="tag line">${I.play}전사 구간</span><span class="t-mono">▶ ${esc(tc)}</span><span class="t-cap muted">교수 발화 · 그대로</span></div><p class="verb-t">“${marked(text, s)}”</p>${wave(48, 20)}${s ? srcLine(s) : `<div class="src"><b>원문</b><span>${esc(caption)}</span></div>`}</div></div>`;
  }
  function aiHTML(b: BlockView): string {
    const srcs = (b.sourceIds ?? []).map(id => m().sources[id]).filter((s): s is Source => !!s);
    const chips = srcs.map(s => `<button type="button" class="tag line" data-src="${esc(s.id)}" data-src-hl="${esc(s.id)}">원문 · ${esc(s.chip)}</button>`).join("");
    if (!b.pending) return `<div class="aib"><div class="ah"><span class="agent-chip ok">${I.ok}파생 · 근거 ${srcs.length} · 확정</span></div><div class="stream">${esc(b.text)}</div><div class="srcs">${chips}</div></div>`;
    return `<div class="aib"><div class="ah"><span class="ai-pill"><span class="think think-in-note"><span class="orb"></span><span>초안 준비됨 · 확인 필요</span></span></span><span class="grow"></span></div><div class="stream">${esc(b.text)}</div><div class="srcs">${chips}<span class="agent-chip"><span class="orb"></span>파생 · 근거 ${srcs.length}</span></div>
      <div class="acts"><button class="btn btn-acc btn-sm" type="button" data-ai-yes="${esc(b.pending.proposalId)}">수락 <kbd class="kbd-acc">↵</kbd></button><button class="btn btn-ghost btn-sm" type="button" data-ai-no="${esc(b.pending.proposalId)}">거절 <kbd>Esc</kbd></button><span class="t-cap">학생 블록은 덮어쓰지 않아요 · 한 번에 되돌릴 수 있어요</span></div></div>`;
  }
  function askHTML(): string {
    return `<div class="blk ai ask-blk" data-ask><div class="aib"><div class="ah"><span class="agent-chip"><span class="orb"></span>AI 블록</span><span class="t-cap muted grow">이 노트와 원문만 근거로 써요</span></div>
      <div class="ask"><input type="text" value="이 노트 요약해 줘" aria-label="에이전트에게 부탁" id="c-ai-in"><button class="btn btn-acc btn-sm" type="button" data-ai-go>만들기 <kbd class="kbd-acc">↵</kbd></button></div>
      <div class="ai-kinds">${AI_KINDS.map(([k, l]) => `<button type="button" class="tag line" data-ai-kind="${k}">${l}</button>`).join("")}</div>
      <div class="srcs"><span class="ci-chip"><span class="ci-dots"><b></b><b></b><b class="off"></b></span>건드리는 것 <span class="num">이 블록만</span> · 예상 <span class="num">US$0.01</span> · 근거 <span class="num">노트 · 전사 · 공지</span></span></div></div></div>`;
  }
  function blockHTML(b: BlockView): string {
    const src = b.sourceIds?.[0] ? m().sources[b.sourceIds[0]] : undefined;
    const prov = b.by === "agent" && b.provenance === "derived" && b.pending ? '<span class="prov" title="파생 · 에이전트 초안"><span class="orb orb-mini"></span></span>' : "";
    let inner = "", cls: string = b.type;
    switch (b.type) {
      case "p": inner = ed(b, "‘/’로 블록, 스페이스로 AI"); break;
      case "h1": case "h2": case "h3": inner = ed(b, "제목"); cls = b.type === "h1" ? "h2" : b.type; break;
      case "quote": inner = ed(b, "인용"); break;
      case "divider": inner = "<hr>"; cls = "div"; break;
      case "todo": inner = `<span class="cbox" role="checkbox" aria-checked="${!!b.checked}" tabindex="0"><svg viewBox="0 0 12 12"><path d="M2.5 6.2 5 8.5 9.5 3.5"/></svg></span>${ed(b, "할 일")}`; break;
      case "callout": inner = `<span class="ci">${b.emphasis ? "!" : "?"}</span><div class="grow-1">${b.emphasis ? `<span class="t-tag">${esc(b.emphasis)}</span>` : '<span class="t-tag">메모</span>'}${ed(b, "콜아웃")}</div>`; break;
      case "toggle": inner = `<div class="tg"><button class="tgb" type="button" aria-expanded="${!!b.open}" aria-label="펼치기">${I.down}</button>${ed(b, "토글")}</div><div class="tbody">${b.caption ? esc(b.caption) : "비어 있어요 · 펼쳐서 적어 두세요"}</div>`; break;
      case "math": inner = `<div class="mx" role="math" aria-label="${esc(b.text)}">${esc(b.text)}</div>`; break;
      case "clip": inner = `<div class="cl"><div class="meta cl-meta"><span class="tag line">LMS 클립</span><span class="t-cap muted">본문 그대로 · 잠김</span></div><p>${marked(b.text, src)}</p>${src ? srcLine(src) : ""}</div>`; break;
      case "segment": cls = "seg"; inner = segHTML(b.text, src, b.caption ?? "", src?.timecode ?? (/(\d+:\d+)/.exec(b.caption ?? "")?.[1] ?? "")); break;
      case "textbook": cls = "book"; inner = `<div class="bk"><span class="pg">${esc(src?.chip.replace(/^교재\s*/, "") ?? "교재")}</span><div><b class="bk-t">교재 위치 · ${esc(b.caption ?? "")}</b><div class="bk-x">${marked(b.text, src)}</div><div class="mk"><span class="tag line">자료 · ${esc(src?.chip ?? "")}</span>${src ? `<button type="button" class="tag line" data-src="${esc(src.id)}">원문 열기</button>` : ""}</div></div></div>`; break;
      case "embed": inner = embedHTML(b); break;
      case "ai": cls = b.pending ? "ai" : "ai ok"; inner = aiHTML(b); break;
    }
    const open = b.type === "toggle" && b.open ? " open" : "";
    return `<div class="blk ${cls}${b.type === "todo" && b.checked ? " done" : ""}${open}" data-b="${esc(b.id)}">${hdl}${inner}${prov}</div>`;
  }
  function embedHTML(b: Block): string {
    const cards = m().board.items.filter(i => i.type === "card" || i.type === "sticky").slice(0, 3);
    const label = (i: (typeof cards)[number]) => i.type === "card" ? i.title : i.type === "sticky" ? i.text : "";
    return `<div class="em" role="link" tabindex="0" data-goboard aria-label="보드 ${esc(m().board.title)} 열기"><svg viewBox="0 0 600 150" preserveAspectRatio="none"><path d="M140 44 C 200 44, 200 96, 250 98" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M380 46 C 330 46, 300 40, 262 44" fill="none" stroke="currentColor" stroke-opacity=".5" stroke-width="1.5" stroke-dasharray="5 4"/></svg>
      ${cards.map((c, i) => `<span class="${c.type === "sticky" ? "ms" : "mc"}" style="left:${[24, 252, 380][i]}px;top:${[22, 70, 24][i]}px">${esc(label(c).slice(0, 18))}</span>`).join("")}<span class="tag ink lbl">${esc(b.text || "보드")} 열기 ↗</span></div>`;
  }

  // ---------- 복습 page from core's study model (draft until the student holds to confirm) ----------
  function studyBlocks(vm: ViewModel): string {
    const s = vm.study;
    const out: string[] = [];
    s.units.forEach((u, i) => {
      out.push(`<div class="blk callout" data-b="u${i}-q"><span class="ci">?</span><div class="grow-1"><span class="t-tag">먼저 생각해 보기</span><div class="ed ro">${esc(u.question)}</div></div></div>`);
      out.push(`<div class="blk h2" data-b="u${i}" id="c-u${i}"><div class="ed ro">${i + 1}. ${esc(u.title)}</div></div>`);
      out.push(`<div class="blk p" data-b="u${i}-p"><div class="ed ro">${esc(u.body)}</div>${s.confirmed ? "" : '<span class="prov" title="파생 · 에이전트 초안"><span class="orb orb-mini"></span></span>'}</div>`);
      if (i === 0) out.push(`<div class="blk math" data-b="u0-m"><div class="mx" role="math" aria-label="엡실론 = 수요량 변화율 나누기 가격 변화율"><i>ε</i><span class="op">=</span><span class="frac"><span>Δ<i>Q</i> / <i>Q</i></span><span>Δ<i>P</i> / <i>P</i></span></span><span class="op">,</span><span class="t-mono mx-r">|ε| &gt; 1 → 탄력적</span></div><div class="mx-cap">${esc(u.locator)}</div></div>`);
      if (u.quote) out.push(`<div class="blk seg" data-b="u${i}-s" data-src-of="${esc(u.quote.sourceId)}">${segHTML(u.quote.text, vm.sources[u.quote.sourceId], "", u.quote.timecode)}</div>`);
      else out.push(`<div class="blk book" data-b="u${i}-b"><div class="bk"><span class="pg">${esc(/p\.\d+/.exec(u.locator)?.[0] ?? "교재")}</span><div><b class="bk-t">교재 위치 · 오프라인 매핑</b><div class="bk-x">${esc(u.locator)}</div><div class="mk"><button type="button" class="tag line" data-align-review>매핑 검토</button></div></div></div></div>`);
      const read = s.read.includes(i);
      out.push(`<div class="blk read" data-b="u${i}-r"><div class="readchk ${read ? "done" : ""}" role="checkbox" aria-checked="${read}" tabindex="0" data-read="${i}"><span class="cbox"><svg viewBox="0 0 12 12"><path d="M2.5 6.2 5 8.5 9.5 3.5"/></svg></span>읽음 확인 · ${i + 1}. ${esc(u.title)}<span class="t-cap muted rc-note">진도는 읽음 확인으로만 세요</span></div></div>`);
    });
    out.push(`<div class="blk h2" data-b="qh" id="c-uq"><div class="ed ro">확인 문제</div></div>`);
    s.questions.forEach((q, i) => {
      const ok = s.checked.includes(i);
      out.push(`<div class="blk toggle" data-b="q${i}"><div class="tg"><button class="tgb" type="button" aria-expanded="false" aria-label="답 펼치기">${I.down}</button><div class="ed ro">${esc(q.q)}</div></div><div class="tbody">${esc(q.a)}</div></div>`);
      out.push(`<div class="blk read" data-b="q${i}-r"><div class="readchk ${ok ? "done" : ""}" role="checkbox" aria-checked="${ok}" tabindex="0" data-check="${i}"><span class="cbox"><svg viewBox="0 0 12 12"><path d="M2.5 6.2 5 8.5 9.5 3.5"/></svg></span>풀어 봤어요 · 문제 ${i + 1}</div></div>`);
    });
    return out.join("");
  }

  // ---------- material page (the student's own paste) ----------
  function matBlocks(x: MaterialView): string {
    const d = x.analysis.dates, units = x.analysis.units;
    const dates = d.length ? d.map(c => {
      const u = units.find(un => un.start <= c.start && un.end >= c.end);
      return `<div class="blk clip" data-b="d${c.start}"><div class="cl"><div class="meta cl-meta"><span class="t-mono">${esc(c.date ? c.date + (c.endDate ? " ~ " + c.endDate : "") : "날짜 미정")}${c.time ? " " + esc(c.time) : ""}</span>${c.needsReview ? '<span class="tag need-line">확인 필요</span>' : '<span class="tag line">원문에서 찾음</span>'}</div><p>${esc(u?.text ?? c.text)}</p>${c.reason ? `<p class="t-cap muted">${esc(c.reason)}</p>` : ""}<div class="src"><b>원문</b><span>직접 추가</span><span class="sep">·</span><span>${esc(x.material.course)}</span><span class="sep">·</span><button type="button" data-mat-src="${esc(x.id)}" data-s="${c.start}" data-e="${c.end}">날짜 근거</button></div></div></div>`;
    }).join("") : '<div class="blk p"><div class="ed ro t-cap">이 원문에서 날짜 표현을 찾지 못했어요.</div></div>';
    const pub = x.published ? "" : `<div class="blk callout" data-b="pub"><span class="ci">!</span><div class="grow-1"><span class="t-tag">복습 초안</span><div class="ed ro">원문을 확인한 뒤 개인 자료함에 게시하면 읽음 진도를 기록할 수 있어요.</div><button class="btn btn-sm pub-btn" type="button" data-publish="${esc(x.id)}">이 버전 게시</button></div></div>`;
    const read = units.map((u, i) => `<div class="blk p mat-unit" data-b="${esc(u.id)}"><div class="ed ro">${esc(u.text)}</div>${x.published ? `<div class="readchk ${x.read.includes(u.id) ? "done" : ""}" role="checkbox" aria-checked="${x.read.includes(u.id)}" tabindex="0" data-unit="${esc(u.id)}"><span class="cbox"><svg viewBox="0 0 12 12"><path d="M2.5 6.2 5 8.5 9.5 3.5"/></svg></span>문단 ${String(i + 1).padStart(2, "0")} 읽음<button type="button" class="btn-link rc-src" data-mat-src="${esc(x.id)}" data-s="${u.start}" data-e="${u.end}">원문 위치</button></div>` : ""}</div>`).join("");
    return `<div class="blk h2" data-b="md"><div class="ed ro">일정 ${d.length}건</div></div>${dates}<div class="blk h2" data-b="mu"><div class="ed ro">원문 복습</div></div>${pub}${read}`;
  }

  // ---------- page ----------
  function render() {
    closeSlash();
    const vm = m(), x = mat(), study = isStudy(), pg = page();
    if (!x && !pg) { if (cur && cur !== vm.notes.defaultId && !askedStudy && settled()) declareGone(); cur = vm.notes.defaultId; }
    const p = mat() ? null : page();
    const course = p?.course;
    const sw = x ? "lilac" : course?.swatch ?? "mint";
    let props = "", body = "", bar = "", confirm = "", title = "", icon = "", big = "";
    if (x) {
      const units = x.analysis.units.length;
      title = x.material.title; icon = "자"; big = "MY";
      props = `<span class="pk">과목 <b>${esc(x.material.course)}</b></span><span class="pk">종류 <b>${x.material.kind === "notice" ? "공지" : "강의노트·전사"}</b></span>${x.material.sourceDate ? `<span class="pk">작성일 <b class="num">${esc(x.material.sourceDate)}</b></span>` : ""}<span class="state ${x.published ? "ok" : ""}">${x.published ? I.ok + "게시됨" : "복습 초안"}</span><button class="pk btn-link" type="button" data-mat-open="${esc(x.id)}">자료 창에서 열기</button><button class="pk btn-link" type="button" data-mat-del="${esc(x.id)}">삭제</button><span class="saved t-mono ks">${x.unsaved ? "이 탭에만 있어요" : "이 브라우저에 저장됨"}</span>`;
      bar = x.published ? `<div class="studybar"><span class="lcd-num" id="c-n-prog">${x.read.length}/${units}</span><span class="segs">${Array.from({ length: 8 }, (_, i) => `<i class="${i < Math.round(x.read.length / Math.max(1, units) * 8) ? "on" : ""}"></i>`).join("")}</span><span class="cap">문단 읽음</span></div>` : "";
      body = matBlocks(x);
    } else if (p && study && vm.study.state === "none") {
      // V-13: no draft this run → an empty state where the draft would be, never units to read or a hold to confirm
      title = p.title; icon = p.icon; big = "W" + p.week;
      props = `<span class="pk">과목 <b>${esc(p.course.name)}</b></span><span class="pk">주차 <b class="num">${p.week}</b></span><span class="pk">종류 <b>복습 노트</b></span><span class="state">초안 아직 없음</span>`;
      body = emptyBlock("복습 노트 초안이 아직 없어요", `${p.course.name} 수집이 이번에 끝나지 않아 초안을 만들지 않았어요. 수집이 끝나면 에이전트가 원문 근거와 함께 초안을 만들고, 꾹 눌러 확인해야 확정돼요.`, "");
    } else if (p && study) {
      const s = vm.study;
      title = p.title; icon = p.icon; big = "W" + p.week;
      props = `<span class="pk">과목 <b>${esc(p.course.name)}</b></span><span class="pk">주차 <b class="num">${p.week}</b></span><span class="pk">종류 <b>복습 노트</b></span><span class="state ${s.confirmed ? "ok" : ""}" id="c-n-state">${s.confirmed ? I.ok + "확정" : "초안 #" + esc(s.draftHash)}</span><button class="pk btn-link" type="button" data-ev>근거 <b class="num">${p.sourceCount}</b></button><span class="saved t-mono ks">작성 ${esc(s.drafted)} · ${esc(s.integrity.split(" · ").slice(0, 2).join(" · "))}</span>`;
      bar = `<div class="studybar"><span class="lcd-num" id="c-n-prog">${esc(s.label)}</span><span class="segs">${Array.from({ length: 8 }, (_, i) => `<i class="${i < Math.round(s.read.length / s.units.length * 8) ? "on" : ""}"></i>`).join("")}</span><span class="cap">읽음 확인 · 확인 문제 ${s.checked.length}/${s.questions.length}</span></div>`;
      body = studyBlocks(vm);
      confirm = s.confirmed ? `<div class="confirm" id="c-confirm"><div class="tx"><b>확정했어요 · 초안 #${esc(s.draftHash)}</b>이제부터 고치는 건 내 수정으로 남아요.</div></div>`
        : `<div class="confirm" id="c-confirm"><div class="tx"><b>에이전트 초안 · 확인하면 확정</b>초안 <span class="num">#${esc(s.draftHash)}</span><span class="long"> 기준 · 근거 ${p.sourceCount} · 이후 고친 건 내 수정으로 남아요</span></div>
          <button class="hold-btn" type="button" id="c-hold" aria-label="꾹 눌러 확인하고 저장"><span class="fill"></span><span class="ring"><svg viewBox="0 0 22 22"><circle class="bg" cx="11" cy="11" r="9"/><circle class="fg" cx="11" cy="11" r="9"/></svg><span class="ck"><svg viewBox="0 0 12 12"><path d="M2.5 6.2 5 8.5 9.5 3.5"/></svg></span></span><span class="hl" id="c-hold-l">꾹 눌러 확인하고 저장</span></button></div>`;
    } else if (p) {
      title = p.title; icon = p.icon; big = "W" + p.week;
      const pend = p.blocks.some(b => b.pending);
      props = `<span class="pk">과목 <b>${esc(p.course.name)}</b></span><span class="pk">주차 <b class="num">${p.week}</b></span><span class="pk">종류 <b>${esc(p.kind)}</b></span>${pend ? '<span class="state">에이전트 제안 대기</span>' : ""}${p.sourceCount ? `<button class="pk btn-link" type="button" data-ev>근거 <b class="num">${p.sourceCount}</b></button>` : ""}<span class="saved t-mono ks" id="c-n-saved">저장됨 · ${esc(p.savedAt)} · 버전 ${p.version}</span>${vm.source === "live" ? noteAgentHtml(vm) : ""}`;
      // live: no AI block in the page; the real note-summary proposal is linked from the props row (live-state.ts)
      body = p.blocks.map(blockHTML).join("") + (pend || ask || vm.source === "live" ? "" : askHTML());
      if (ask) body = p.blocks.map(b => b.id === ask?.replaceId ? askHTML() : blockHTML(b) + (b.id === ask?.afterId && !ask.replaceId ? askHTML() : "")).join("");
    } else if (vm.source === "live") {
      // live, no page yet: say what is missing and where the real course notes are
      const wantStudy = askedStudy;
      title = "노트"; icon = "노"; big = "MY";
      props = `<span class="state">${vm.notes.tree.length ? "페이지를 골라 주세요" : "아직 노트 없음"}</span>`;
      body = emptyBlock(wantStudy ? "복습 노트 초안이 아직 없어요" : "아직 만든 노트가 없어요", wantStudy ? vm.availability.study.reason : vm.availability.notes.reason,
        '<a class="btn btn-sm" href="#settings">설정에서 강의 노트 쓰기</a><button class="btn btn-ghost btn-sm" type="button" data-mat-add>자료 추가</button>');
    }
    must("#v-notes").innerHTML = `<div class="nt">
      <nav class="ntree" aria-label="노트 목록">${treeHTML(vm)}</nav>
      <div class="npage-wrap"><div class="cover c-${sw}"><span class="big" aria-hidden="true">${esc(big)}</span></div>
        ${gone ? `<p class="t-cap live-gone" tabindex="-1">${esc(gone)}</p>` : ""}<div class="c-next-study" id="c-next-study"></div>
        <article class="npage" id="c-npage">
          <div class="pico c-${sw}">${esc(icon)}</div>
          <h1 class="t-page ptitle" ${p && !study ? 'contenteditable="true"' : ""} spellcheck="false" id="c-n-title">${esc(title)}</h1>
          <div class="props">${props}</div>${bar}
          <div class="blocks" id="c-blocks">${body}</div>${confirm}
        </article></div>
      <aside class="nmargin" aria-label="여백">${marginHTML(vm)}</aside></div>`;
    if (focusGone) { focusGone = false; $<HTMLElement>("#v-notes .live-gone")?.focus(); }
    // SK06.1: what to study next (live only); re-mounted with every render of the notes view.
    nextStudyOff?.(); const nextStudy = ctx.ui.renderNextStudy?.(must("#c-next-study")); nextStudyOff = nextStudy || undefined;
    if (ctx.ui.renderStudyDrafts?.(must("#c-npage"))) { holdKeys(must("#c-npage")); mountRatings(must("#c-npage")); mountStudySlides(must("#c-npage")); dirty = false; return; }
    const hold = $("#c-hold"); if (hold) bindHold(hold);
    startStreams();
    if (ask) life.timeout(() => $<HTMLInputElement>("#c-ai-in")?.focus(), 30);
    dirty = false;
  }
  /** Core's study drafts confirm on a 900ms hold: each hold key gets its spoken and shown hint and a visible fill
   *  while held (pointer or Space/Enter), so the long press is discoverable and keyboard-operable. */
  function holdKeys(host: HTMLElement) {
    $$<HTMLButtonElement>(".lms-study-drafts button", host).filter(b => b.textContent === "길게 눌러 확정").forEach((b, i) => {
      const hint = h("p", { class: "c-hold-hint", id: `c-hold-hint-${i}` }, HOLD_HINT);
      b.dataset.cHold = ""; b.setAttribute("aria-describedby", hint.id); b.after(hint);
      const on = () => b.classList.add("holding"), off = () => b.classList.remove("holding");
      b.addEventListener("pointerdown", e => { if (e.button === 0) on(); });
      b.addEventListener("keydown", e => { if (!e.repeat && (e.key === " " || e.key === "Enter")) on(); });
      for (const n of ["pointerup", "pointercancel", "pointerleave", "blur", "keyup"]) b.addEventListener(n, off);
    });
  }
  /** One honest empty-state block in c's callout style (title, what is missing, optional actions). */
  function emptyBlock(head: string, why: string, acts: string): string {
    return `<div class="blk callout note-empty" data-b="empty"><span class="ci">?</span><div class="grow-1"><span class="t-tag">${esc(head)}</span><div class="ed ro">${esc(why)}</div>${acts ? `<div class="empty-acts">${acts}</div>` : ""}</div></div>`;
  }
  function marginHTML(vm: ViewModel): string {
    const x = mat();
    if (x) return `<h4>자료</h4><div class="ev-list"><button type="button" data-mat-src="${esc(x.id)}"><span class="tag line">원문</span><span>${esc(x.material.title)}</span></button></div><h4 class="mg-h">날짜 후보</h4><div class="toc">${x.analysis.dates.map(d => `<a href="#calendar">${esc(d.date ?? "날짜 미정")}${d.needsReview ? " · 확인 필요" : ""}</a>`).join("") || '<span class="t-cap muted">없어요</span>'}</div>`;
    if (isStudy() && vm.study.state === "none") return `<h4>목차</h4><span class="t-cap muted">초안이 생기면 여기에 단원이 나와요</span>`;
    if (isStudy()) {
      const s = vm.study, seg = vm.segments[0];
      return `<h4>목차</h4><div class="toc">${s.units.map((u, i) => `<a href="#notes/study" data-jump="c-u${i}">${i + 1}. ${esc(u.title)}</a>`).join("")}<a href="#notes/study" data-jump="c-uq">확인 문제</a></div>
        <h4 class="mg-h">근거 · 올리면 본문에 표시</h4><div class="ev-list">${[...new Set(s.units.flatMap(u => u.quote ? [u.quote.sourceId] : []))].map(id => vm.sources[id]).filter((x2): x2 is Source => !!x2).map(src => `<button type="button" data-hl="${esc(src.id)}" data-src="${esc(src.id)}"><span class="tag line">원문</span><span>${esc(src.label.split(" · ")[0] ?? "")} · <span class="num">${esc(src.chip)}</span></span></button>`).join("")}</div>
        ${seg ? `<h4 class="mg-h">여백 메모</h4><div class="mnote"><span class="t-sticky">교수님 강조</span>${esc(seg.timecode)} ${esc(seg.title)} — ${esc(seg.why)}</div>` : ""}`;
    }
    const p = page(); if (!p) return "";
    const heads = p.blocks.filter(b => b.type === "h2" || b.type === "h3");
    const evid = p.blocks.filter(b => b.sourceIds?.length && !b.pending);
    return `${heads.length ? `<h4>목차</h4><div class="toc">${heads.map(b => `<a href="#notes/${esc(p.id)}" data-jump-b="${esc(b.id)}">${esc(b.text)}</a>`).join("")}</div>` : ""}
      <h4 class="mg-h">근거 · 올리면 본문에 표시</h4><div class="ev-list">${evid.length ? evid.map(b => { const s = vm.sources[b.sourceIds?.[0] ?? ""]; return s ? `<button type="button" data-hl-b="${esc(b.id)}" data-src="${esc(s.id)}"><span class="tag line">원문</span><span>${esc(s.label.split(" · ")[0] ?? "")} · <span class="num">${esc(s.chip)}</span></span></button>` : ""; }).join("") : '<span class="t-cap muted">아직 근거 블록이 없어요</span>'}</div>`;
  }

  // ---------- AI stream (only for proposals that arrive while mounted) ----------
  function startStreams() {
    $$(".blk.ai[data-b]", must("#v-notes")).forEach(el => {
      const id = el.dataset.b ?? "", b = page()?.blocks.find(x => x.id === id);
      if (!b?.pending || seenAI.has(id) || streaming.has(id)) return;
      seenAI.add(id); void stream(el, b);
    });
  }
  async function stream(el: HTMLElement, b: BlockView) {
    if (reduced()) return;
    streaming.add(b.id);
    const pill = $(".ai-pill", el), st = $(".stream", el), srcs = $(".srcs", el), acts = $(".acts", el);
    if (!pill || !st || !srcs || !acts) { streaming.delete(b.id); return; }
    srcs.hidden = true; acts.hidden = true;
    const steps = ["노트·전사 읽는 중", `${b.text.includes("Q1") ? "확인 문제" : "요약"} 쓰는 중`];
    pill.innerHTML = `<span class="think think-in-note"><span class="orb working"></span><span class="pl">${steps[0]}</span><span class="t-mono pt">0:00</span></span>`;
    anim($(".think", pill), [{ clipPath: "inset(0 100% 0 0 round 15px)" }, { clipPath: "inset(0 0 0 0 round 15px)" }], { dur: 320 });
    const t0 = performance.now(), iv = life.interval(() => { const t = $(".pt", pill); if (t) t.textContent = `0:0${Math.floor((performance.now() - t0) / 1000)}`; }, 250);
    await wait(900);
    const pl = $(".pl", pill); if (pl) { pl.textContent = steps[1] ?? ""; anim(pl, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { dur: 180 }); }
    // words stream in place: 22ms per word, each fades in over 160ms
    const words = b.text.split(/(\s+)/);
    st.textContent = "";
    for (const w of words) {
      if (!el.isConnected) break;
      if (/^\s+$/.test(w)) { st.append(w); continue; }
      const s = h("span", { class: "w" }, w); st.append(s);
      anim(s, [{ opacity: 0 }, { opacity: 1 }], { dur: 160, ease: E.linear });
      await new Promise(r => setTimeout(r, 22));
    }
    clearInterval(iv);
    pill.innerHTML = '<span class="think think-in-note"><span class="orb"></span><span>초안 준비됨 · 확인 필요</span></span>';
    srcs.hidden = false; acts.hidden = false;
    $$(".tag, .agent-chip", srcs).forEach((t, i) => anim(t, [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { dur: 200, delay: i * 60, fill: "backwards" }));
    anim(acts, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { dur: 280, ease: E.sheet });
    streaming.delete(b.id);
  }
  function proposeAI(kind: Extract<ProposalKind, `note-${string}`>) {
    const p = page(); if (!p) return;
    if (app.live()) { ask = null; app.toast(m().availability.agent.reason, { mono: "에이전트" }); render(); return; }
    const afterId = ask?.replaceId ? (p.blocks[p.blocks.findIndex(b => b.id === ask?.replaceId) - 1]?.id ?? null) : ask?.afterId ?? p.blocks.at(-2)?.id ?? null;
    const replace = ask?.replaceId;
    ask = null;
    if (replace) apply({ op: "remove", noteId: p.id, blockId: replace }, true);
    const prop = ctx.actions.agent.propose({ kind, noteId: p.id, afterBlockId: afterId });
    if (!prop) { app.toast("이 노트에 같은 제안이 이미 있어요 · 먼저 수락하거나 거절해 주세요"); render(); return; }
    app.log(`노트 ‘${p.title}’ · AI 블록 제안 (${prop.summary})`);
  }
  function acceptAI(pid: string) {
    const p = m().proposals.find(x => x.id === pid); if (!p) return;
    ctx.actions.agent.accept(pid);
    life.timeout(() => anim($(".blk.ai.ok .agent-chip.ok"), [{ transform: "scale(.8)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], { dur: 490, ease: E.snap }), 0);
    app.log(`노트 ‘${page()?.title ?? ""}’ · AI 블록 수락 (${p.summary})`);
    app.toast("수락했어요 · 파생 블록으로 남아요", { mono: `턴 ${p.turn}`, undo: () => { ctx.actions.agent.undo(p.turn); } });
  }
  function rejectAI(pid: string) { ctx.actions.agent.reject(pid); app.toast("거절했어요 · 노트는 그대로예요"); }

  // ---------- hold-to-confirm (M9): ring fills linearly over 900ms; early release rewinds in 220ms ----------
  function bindHold(btn: HTMLElement) {
    const fg = $<SVGCircleElement>(".fg", btn), ck = $<SVGPathElement>(".ck path", btn), fill = $(".fill", btn);
    if (!fg || !ck || !fill) return;
    let a1: Animation | null = null, a2: Animation | null = null;
    holdDone = false;
    const start = (e: Event) => {
      if (holdDone || (e instanceof PointerEvent && e.button !== 0)) return;
      e.preventDefault(); btn.classList.add("holding");
      const dur = reduced() ? 600 : 900; // the hold itself is the student's decision: it keeps its length
      a1 = fg.animate([{ strokeDashoffset: getComputedStyle(fg).strokeDashoffset }, { strokeDashoffset: 0 }], { duration: dur, easing: "linear", fill: "forwards" });
      a2 = fill.animate([{ width: getComputedStyle(fill).width }, { width: "100%" }], { duration: dur, easing: "linear", fill: "forwards" });
      void done(a1).then(() => { if (btn.classList.contains("holding") && a1?.playState === "finished") complete(); });
    };
    const cancel = () => {
      if (holdDone || !btn.classList.contains("holding")) return;
      btn.classList.remove("holding");
      const c1 = getComputedStyle(fg).strokeDashoffset, cw = getComputedStyle(fill).width;
      a1?.cancel(); a2?.cancel();
      fg.animate([{ strokeDashoffset: c1 }, { strokeDashoffset: 56.55 }], { duration: 220, easing: E.out });
      fill.animate([{ width: cw }, { width: "0px" }], { duration: 220, easing: E.out });
    };
    const complete = () => {
      holdDone = true; btn.classList.remove("holding"); btn.classList.add("done");
      ck.animate([{ strokeDashoffset: 16 }, { strokeDashoffset: 0 }], { duration: 220, easing: E.out, fill: "forwards" });
      const hash = m().study.draftHash, ok = ctx.actions.study.confirm(hash);
      if (!ok) { app.toast("초안이 바뀌어서 확정하지 않았어요 · 다시 확인해 주세요"); return; }
      app.log(`노트 ‘${page()?.title ?? ""}’ · 학생이 확정 (초안 #${hash})`);
      app.toast("확인하고 저장했어요 · 확정", { mono: "#" + hash });
      const s = $("#c-n-state"); anim(s, [{ transform: "scale(.85)" }, { transform: "scale(1)" }], { dur: 490, ease: E.snap });
    };
    btn.addEventListener("pointerdown", start); btn.addEventListener("pointerup", cancel); btn.addEventListener("pointerleave", cancel); btn.addEventListener("pointercancel", cancel);
    btn.addEventListener("keydown", e => { if ((e.key === " " || e.key === "Enter") && !e.repeat) start(e); });
    btn.addEventListener("keyup", e => { if (e.key === " " || e.key === "Enter") cancel(); });
    btn.addEventListener("contextmenu", e => e.preventDefault());
  }

  // ---------- slash menu ----------
  /** Live has no in-page AI block (its proposal lives in 설정 · 강의 노트), so the slash menu does not offer one. */
  const slashKinds = () => app.live() ? SLASH.filter(([t]) => t !== "ai") : SLASH;
  function openSlash(edEl: HTMLElement, blockId: string) {
    closeSlash();
    const host = $("#c-npage"); if (!host) return;
    const r = edEl.getBoundingClientRect(), hr = host.getBoundingClientRect();
    const menu = h("div", { class: "slash pane", role: "listbox", "aria-label": "블록 종류" });
    menu.style.left = r.left - hr.left + "px"; menu.style.top = r.bottom - hr.top + 6 + "px";
    host.append(menu); slash = { blockId, menu, i: 0, list: slashKinds() };
    drawSlash();
    anim(menu, [{ opacity: 0, transform: "translateY(-4px) scale(.98)" }, { opacity: 1, transform: "none" }], { dur: 150, ease: E.sheet });
  }
  function drawSlash() {
    const s = slash; if (!s) return;
    s.menu.innerHTML = `<div class="sh">블록 · ↑↓ ↵</div>` + s.list.map(([t, l, k], i) => `<button type="button" role="option" class="${i === s.i ? "on" : ""}" data-t="${t}"><span class="ic">${esc(k)}</span>${esc(l)}${i < 9 ? `<kbd>${i + 1}</kbd>` : ""}</button>`).join("") + (s.list.length ? "" : '<div class="sh">맞는 블록이 없어요 · Esc</div>');
    $$("button", s.menu).forEach((bt, i) => { bt.addEventListener("pointerdown", e => { e.preventDefault(); s.i = i; pickSlash(); }); });
  }
  function closeSlash() { slash?.menu.remove(); slash = null; }
  function pickSlash() {
    const s = slash, p = page(); if (!s || !p) return;
    const pick = s.list[s.i]; closeSlash(); if (!pick) return;
    const [t] = pick;
    if (t === "ai") { ask = { afterId: null, replaceId: s.blockId }; render(); return; }
    apply({ op: "update", noteId: p.id, blockId: s.blockId, patch: { type: t, text: "", ...(t === "todo" ? { checked: false } : {}), ...(t === "toggle" ? { open: false } : {}) } }, true);
    life.timeout(() => focusBlock(s.blockId), 0);
  }
  function focusBlock(id: string, end = false) {
    const e2 = $<HTMLElement>(`#c-blocks .blk[data-b="${CSS.escape(id)}"] .ed:not(.ro)`); if (!e2) return;
    e2.focus();
    if (end) { const sel = document.getSelection(); sel?.selectAllChildren(e2); sel?.collapseToEnd(); }
  }

  // ---------- block behaviour (delegated on the persistent section) ----------
  const sec = must("#v-notes");
  const blockOf = (el: Element | null) => { const b = el?.closest<HTMLElement>(".blk[data-b]"); return b ? { el: b, id: b.dataset.b ?? "", block: page()?.blocks.find(x => x.id === b.dataset.b) } : null; };
  sec.addEventListener("input", e => {
    const t = e.target as HTMLElement, p = page();
    if (t.id === "c-n-title" && p) { schedule("title", () => apply({ op: "rename", noteId: p.id, title: t.textContent ?? "" })); return; }
    if (!t.classList.contains("ed") || t.classList.contains("ro") || !p) return;
    const bk = blockOf(t); if (!bk?.block) return;
    const text = t.textContent ?? "";
    if (slash && slash.blockId === bk.id) {
      if (!text.includes("/")) closeSlash();
      else { const q = text.replace(/^.*\//, "").trim(); slash.list = slashKinds().filter(x => !q || x[1].includes(q) || x[0].includes(q)); slash.i = 0; drawSlash(); }
    }
    schedule(bk.id, () => apply({ op: "update", noteId: p.id, blockId: bk.id, patch: { text } }));
  });
  function schedule(key: string, fn: () => void) { clearTimeout(timers.get(key)); timers.set(key, window.setTimeout(() => { timers.delete(key); fn(); flashSaved(); }, 350)); }
  function flushTimers() { for (const [k, t] of timers) { clearTimeout(t); timers.delete(k); } }
  function flashSaved() { const s = $("#c-n-saved"), p = page(); if (s && p) { s.textContent = `저장됨 · ${m().clock.time} · 버전 ${p.version}`; anim(s, [{ opacity: 0.3 }, { opacity: 1 }], { dur: 180 }); } }
  sec.addEventListener("keydown", e => {
    const t = e.target as HTMLElement, p = page();
    if (t.id === "c-ai-in") {
      if (e.key === "Enter") { e.preventDefault(); const v = (t as HTMLInputElement).value; proposeAI(/퀴즈|문제/.test(v) ? "note-quiz" : /이어/.test(v) ? "note-continue" : "note-summary"); }
      if (e.key === "Escape") { ask = null; render(); }
      return;
    }
    const rc = closest(e, ".readchk"); if (rc && (e.key === " " || e.key === "Enter")) { e.preventDefault(); rc.click(); return; }
    if (!t.classList.contains("ed") || t.classList.contains("ro") || !p) return;
    const bk = blockOf(t); if (!bk?.block) return;
    if (slash && slash.blockId === bk.id) {
      if (e.key === "ArrowDown") { e.preventDefault(); slash.i = (slash.i + 1) % Math.max(1, slash.list.length); drawSlash(); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); slash.i = (slash.i - 1 + slash.list.length) % Math.max(1, slash.list.length); drawSlash(); return; }
      if (e.key === "Enter") { e.preventDefault(); pickSlash(); return; }
      if (e.key === "Escape") { e.preventDefault(); closeSlash(); return; }
    }
    const text = t.textContent ?? "";
    if (e.key === "/" && !text.trim()) { life.timeout(() => openSlash(t, bk.id), 0); return; }
    if (e.key === " " && !text && bk.block.type === "p" && !app.live()) { e.preventDefault(); ask = { afterId: null, replaceId: bk.id }; render(); return; }
    if (e.key === "Enter" && !e.shiftKey && EDITABLE.includes(bk.block.type)) {
      e.preventDefault(); flushTimers();
      apply({ op: "update", noteId: p.id, blockId: bk.id, patch: { text } });
      const nb: Block = { id: bid(), type: bk.block.type === "todo" ? "todo" : "p", text: "", by: "student", provenance: "user-authored", ...(bk.block.type === "todo" ? { checked: false } : {}) };
      wantFocus = { id: nb.id, end: false };
      apply({ op: "insert", noteId: p.id, afterId: bk.id, block: nb }, true);
      focusBlock(nb.id); wantFocus = null; // focus now, in this keystroke: the next key must land in the new block
      anim($(`#c-blocks .blk[data-b="${nb.id}"]`), [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { dur: 180 });
      return;
    }
    if (e.key === "Backspace" && !text && p.blocks.length > 1 && EDITABLE.includes(bk.block.type) && bk.block.by === "student") {
      e.preventDefault(); flushTimers();
      const i = p.blocks.findIndex(b => b.id === bk.id), prev = p.blocks.slice(0, i).reverse().find(b => EDITABLE.includes(b.type));
      wantFocus = prev ? { id: prev.id, end: true } : null;
      apply({ op: "remove", noteId: p.id, blockId: bk.id }, true);
      if (prev) focusBlock(prev.id, true);
      wantFocus = null;
    }
  });
  sec.addEventListener("focusout", e => {
    const t = e.target as HTMLElement; if (!t.classList?.contains("ed")) return;
    for (const [k, tm] of timers) { clearTimeout(tm); timers.delete(k); const p = page(), bk = p?.blocks.find(b => b.id === k); if (p && bk && bk.text !== (t.textContent ?? "") && blockOf(t)?.id === k) apply({ op: "update", noteId: p.id, blockId: k, patch: { text: t.textContent ?? "" } }); }
  });
  sec.addEventListener("click", e => {
    const p = page(), vm = m();
    if (closest(e, "[data-cmdk]")) { app.overlays.cmdk.open({ from: closest(e, "[data-cmdk]") }); return; }
    // U48: span-by-span review of the offline mapping (read only).
    const review = closest(e, "[data-align-review]");
    // U123: vm.courses is the ready overview's list ('ok' or 'empty'); otherwise the course names are unknown.
    if (review) { const listed = vm.availability.courses.state === "ok" || vm.availability.courses.state === "empty" ? vm.courses : null;
      openAlignmentReview(review, { courseName: key => studyCourseName(key, listed) }); return; }
    const fold = closest(e, "[data-fold]");
    if (fold) { const s = fold.nextElementSibling as HTMLElement | null, o = fold.getAttribute("aria-expanded") === "true"; fold.setAttribute("aria-expanded", String(!o)); if (s) { s.hidden = o; if (!o) anim(s, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { dur: 180 }); } return; }
    const jump = closest(e, "[data-jump], [data-jump-b]");
    if (jump) { e.preventDefault(); const el = jump.dataset.jump ? document.getElementById(jump.dataset.jump) : $(`#c-blocks .blk[data-b="${CSS.escape(jump.dataset.jumpB ?? "")}"]`); el?.scrollIntoView({ block: "start", behavior: reduced() ? "auto" : "smooth" }); flash(el); return; }
    if (closest(e, "[data-ev]")) { const first = $("#c-blocks .blk.seg, #c-blocks .blk.clip, #c-blocks .blk.book"); first?.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" }); flash(first); return; }
    const pub = closest(e, "[data-publish]"); if (pub) { ctx.actions.materials.publish(pub.dataset.publish ?? ""); return; }
    const del = closest(e, "[data-mat-del]"); if (del) { const id = del.dataset.matDel ?? ""; ctx.actions.materials.remove(id); if (!m().materials.some(x => x.id === id)) ctx.go("notes"); return; }
    const unit = closest(e, "[data-unit]");
    if (unit && !closest(e, "button")) { const x = mat(); if (x) { const on = !x.read.includes(unit.dataset.unit ?? ""); ctx.actions.materials.setRead(x.id, unit.dataset.unit ?? "", on); if (on) pop(unit); } return; }
    const rd = closest(e, "[data-read]"); if (rd) { const i = Number(rd.dataset.read); const on = !vm.study.read.includes(i); ctx.actions.study.toggleRead(i); if (on) pop(rd); return; }
    const ck = closest(e, "[data-check]"); if (ck) { const i = Number(ck.dataset.check); const on = !vm.study.checked.includes(i); ctx.actions.study.toggleCheck(i); if (on) pop(ck); return; }
    const kind = closest(e, "[data-ai-kind]"); if (kind) { proposeAI((kind.dataset.aiKind ?? "note-summary") as Extract<ProposalKind, `note-${string}`>); return; }
    if (closest(e, "[data-ai-go]")) { const v = $<HTMLInputElement>("#c-ai-in")?.value ?? ""; proposeAI(/퀴즈|문제/.test(v) ? "note-quiz" : /이어/.test(v) ? "note-continue" : "note-summary"); return; }
    const yes = closest(e, "[data-ai-yes]"); if (yes) { acceptAI(yes.dataset.aiYes ?? ""); return; }
    const no = closest(e, "[data-ai-no]"); if (no) { rejectAI(no.dataset.aiNo ?? ""); return; }
    if (closest(e, "[data-goboard]")) { ctx.go("board"); return; }
    const play = closest(e, "[data-play]"); if (play) { const i = $(".scrub i", play.closest(".frame") ?? sec); anim(i, [{ width: "59%" }, { width: "66%" }], { dur: 1600, ease: E.linear, fill: "forwards" }); app.toast(`${play.dataset.play}부터 재생 · 전사와 같이 움직여요`, { mono: "데모" }); return; }
    const tgb = closest(e, ".tgb");
    if (tgb) {
      const bk = blockOf(tgb); if (!bk) return;
      const open = !bk.el.classList.contains("open");
      bk.el.classList.toggle("open", open); tgb.setAttribute("aria-expanded", String(open));
      if (open) anim($(".tbody", bk.el), [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { dur: 180 });
      if (bk.block && p) apply({ op: "update", noteId: p.id, blockId: bk.id, patch: { open } });
      return;
    }
    const cb = closest(e, ".blk.todo .cbox");
    if (cb && p) {
      const bk = blockOf(cb); if (!bk?.block) return;
      const on = !bk.block.checked;
      bk.el.classList.toggle("done", on); cb.setAttribute("aria-checked", String(on));
      if (on) anim(cb, [{ transform: "scale(.82)" }, { transform: "scale(1)" }], { dur: 510, ease: E.success });
      apply({ op: "update", noteId: p.id, blockId: bk.id, patch: { checked: on } });
      return;
    }
    const plus = closest(e, "[data-plus]");
    if (plus && p) {
      const bk = blockOf(plus); if (!bk) return;
      const nb: Block = { id: bid(), type: "p", text: "", by: "student", provenance: "user-authored" };
      apply({ op: "insert", noteId: p.id, afterId: bk.id, block: nb }, true);
      life.timeout(() => { const e2 = $<HTMLElement>(`#c-blocks .blk[data-b="${nb.id}"] .ed`); if (e2) { e2.focus(); openSlash(e2, nb.id); } }, 0);
    }
  });
  sec.addEventListener("pointerover", e => {
    const hl = closest(e, "[data-hl], [data-hl-b], [data-src-hl]"); if (!hl) return;
    const targets = hl.dataset.hlB ? $$(`#c-blocks .blk[data-b="${CSS.escape(hl.dataset.hlB)}"]`) : $$(`#c-blocks .blk[data-src-of="${CSS.escape(hl.dataset.hl ?? hl.dataset.srcHl ?? "")}"], #c-blocks .blk:has([data-src="${CSS.escape(hl.dataset.hl ?? hl.dataset.srcHl ?? "")}"])`);
    targets.forEach(t => t.classList.add("hl-src"));
    hl.addEventListener("pointerout", () => targets.forEach(t => t.classList.remove("hl-src")), { once: true });
  });
  // ⋮⋮ drag reorder (FLIP)
  sec.addEventListener("pointerdown", e => {
    const grip = closest(e, "[data-grip]"), p = page(); if (!grip || !p) return;
    const bk = blockOf(grip); if (!bk?.block) return;
    e.preventDefault(); grip.setPointerCapture(e.pointerId); bk.el.classList.add("dragging");
    let target: HTMLElement | null = null;
    const mv = (ev: PointerEvent) => {
      $$("#c-blocks .blk").forEach(x => x.classList.remove("drop-before"));
      target = $$("#c-blocks .blk[data-b]").filter(x => x !== bk.el).find(x => { const r = x.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; }) ?? null;
      target?.classList.add("drop-before");
    };
    const up = () => {
      grip.removeEventListener("pointermove", mv); grip.removeEventListener("pointerup", up);
      bk.el.classList.remove("dragging"); $$("#c-blocks .blk").forEach(x => x.classList.remove("drop-before"));
      const blocks = $$("#c-blocks .blk"), box = must("#c-blocks");
      void flip(blocks, () => { if (target) target.before(bk.el); else box.append(bk.el); });
      const rest = p.blocks.filter(b => b.id !== bk.id), ti = target ? rest.findIndex(b => b.id === target?.dataset.b) : rest.length;
      apply({ op: "move", noteId: p.id, blockId: bk.id, index: ti < 0 ? rest.length : ti });
    };
    grip.addEventListener("pointermove", mv); grip.addEventListener("pointerup", up);
  });
  life.on(document, "pointerdown", e => { if (slash && !slash.menu.contains(e.target as Node)) closeSlash(); });
  life.on(window, "keydown", e => {
    if (app.view !== "notes" || closest(e, "[contenteditable='true'], input, textarea") || document.querySelector("dialog[open]") || app.overlays.cmdk.isOpen()) return;
    const pend = page()?.blocks.find(b => b.pending && b.type === "ai")?.pending; if (!pend || streaming.size) return;
    // on a focused control (the AI block's 거절, a link) ↵/Esc belong to that control, never to accept/reject-all
    if (closest(e, "button, a[href], summary, [role='button'], [tabindex]")) return;
    if (e.key === "Enter") { e.preventDefault(); acceptAI(pend.proposalId); }
    if (e.key === "Escape") { e.preventDefault(); rejectAI(pend.proposalId); }
  });
  const flash = (el: Element | null | undefined) => anim(el, [{ background: "color-mix(in srgb, var(--acc) 40%, transparent)" }, { background: "transparent" }], { dur: 900 });
  function pop(el: HTMLElement) { anim($(".cbox", el), [{ transform: "scale(.82)" }, { transform: "scale(1)" }], { dur: 510, ease: E.success }); }

  function show(sub: string | null) {
    if (keepGone && !sub) keepGone = false; else gone = "";
    wanted = null;
    if (sub && sub !== "study" && !known(sub)) { if (settled()) { declareGone(); sub = null; } else wanted = sub; }
    const next = sub && (m().notes.pages[sub] || (sub.startsWith("mat-") && m().materials.some(x => "mat-" + x.id === sub))) ? sub : sub === "study" ? m().study.noteId : defaultPage(); // pinned at open, so confirming the draft does not swap the page underneath
    const changed = next !== cur || (app.live() && askedStudy !== (sub === "study"));
    cur = next; ask = changed ? null : ask; askedStudy = sub === "study";
    const go = () => { render(); $(".npage-wrap")?.scrollIntoView?.({ block: "start" }); };
    if (changed && !dirty && $("#c-npage")) viewTransition(go); else go();
  }
  return {
    show(sub) { show(sub); },
    onChange(vm: ViewModel, c: Change) {
      if (!c.scopes.some(s => ["notes", "agent", "study", "materials", "board", "review", "run"].includes(s))) return;
      if (self) return; // the student's own typing: the DOM already shows it
      if (app.view !== "notes") { dirty = true; return; }
      // U117: an id asked for while loading opens once it is there, or is declared gone once the data settles without it
      if (wanted) {
        const w: string = wanted;
        if (known(w)) { show(w); return; }
        if (settled()) { wanted = null; declareGone(); keepFocus(sec, render); return; }
      }
      if (c.scopes.includes("study") && isStudy()) {
        const prog = $("#c-n-prog"); const before = prog?.textContent;
        keepFocus(sec, render); const p2 = $("#c-n-prog"); if (p2 && before && before !== vm.study.label) { p2.textContent = before; reel(p2, vm.study.label); }
        return;
      }
      if (c.scopes.includes("materials") && mat()) {
        const prog = $("#c-n-prog"), before = prog?.textContent, x = mat();
        keepFocus(sec, render); const p2 = $("#c-n-prog"); if (p2 && before && x) { const to = `${x.read.length}/${x.analysis.units.length}`; if (to !== before) { p2.textContent = before; reel(p2, to); } }
        return;
      }
      if (pageId().startsWith("mat-") && !mat()) { cur = ""; declareGone(); }
      const focused = document.activeElement?.closest<HTMLElement>(".blk[data-b]")?.dataset.b;
      const before = new Map($$("#c-blocks .blk[data-b]").map(b => [b.dataset.b ?? "", b.getBoundingClientRect()]));
      keepFocus(sec, render);
      if (wantFocus) focusBlock(wantFocus.id, wantFocus.end); else if (focused) focusBlock(focused, true);
      if (!reduced()) $$("#c-blocks .blk[data-b]").forEach(b => {
        const a = before.get(b.dataset.b ?? ""), r = b.getBoundingClientRect();
        if (!a) { if (before.size) anim(b, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { dur: 220 }); return; }
        const dy = a.top - r.top; if (Math.abs(dy) > 1) anim(b, [{ transform: `translateY(${dy}px)` }, { transform: "none" }], { dur: 280, ease: E.io });
      });
    },
    dispose() { flushTimers(); closeSlash(); },
  };
}
