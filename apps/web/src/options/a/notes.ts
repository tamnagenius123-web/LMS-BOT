// 노트: block pages (heading, text, to-do, toggle, callout, quote, divider, math, LMS clip with 원문, transcript
// segment, textbook location, AI block written in place, board embed), slash menu, ⋮⋮ reorder, autosave; and
// 복습 노트 as a note type with progress + hold-to-confirm (M9). Ported from trial A js/notes.js. Blocks are
// edited through NoteOps; the AI block is an agent proposal accepted or rejected in core.
// V-13: while model.study.state is 'none' the study page is an honest empty state (no draft, nothing to confirm).
// Live (DP03.2): only the student's own notes; no LMS clip, transcript or AI blocks (no real source yet), no story margin.
import { studyPageLink } from "../../live/study-view.js";
import type { Block, BlockType, BlockView, Change, NoteOp, ProposalKind, ViewModel } from "../../core/types.js";
import type { AppA } from "./app.js";
import { $, $$, anim, closest, done, E, esc, flip, holdButton, icon, kindClass, M, must, reduced, sleep, thinkPill, toast } from "./kit.js";

const uid = () => "k" + Math.random().toString(36).slice(2, 8);
const SLASH: [string, [BlockType, string, string, string][]][] = [
  ["기본", [["p", "텍스트", "T", "그냥 쓰기"], ["h1", "제목 1", "H1", "큰 제목"], ["h2", "제목 2", "H2", "중간 제목"], ["h3", "제목 3", "H3", "작은 제목"], ["todo", "할 일", "☐", "체크박스"], ["toggle", "토글", "▸", "접고 펴기"], ["callout", "콜아웃", "!", "강조 상자"], ["quote", "인용", "“", "인용문"], ["divider", "구분선", "—", "줄"], ["math", "수식", "∑", "공식"]]],
  ["LMS", [["clip", "LMS 클립", "공", "원문 줄과 함께"], ["segment", "전사 구간", "▶", "타임코드 + 재생"], ["embed", "보드 임베드", "보", "보드 미리보기"]]],
  ["에이전트", [["ai", "AI 블록", "", "에이전트가 이 자리에 씀"]]],
];

export function initNotes(app: AppA) {
  const { ctx } = app;
  must("#v-notes").innerHTML = `<div class="nview"><nav class="ntree" id="ntree" aria-label="노트 목록"></nav><div class="npage-wrap" id="npage-wrap"></div></div>`;
  const N = { cur: "lec13", streamed: new Set<string>(), saveT: 0, slash: null as null | { m: HTMLElement; blk: HTMLElement; i: number } };
  const live = () => app.live();
  const unavail = (tag: string, reason: string, extra = "") => `<div class="a-unavail"><span class="tag line">${esc(tag)}</span><p>${esc(reason)}</p>${extra}</div>`;
  /** V-13 wording for a study note without a draft this run. */
  const noDraftWhy = () => live() ? app.reason("study")
    : `이번 수집에서 ${app.page(app.m().study.noteId)?.course.name ?? "이 과목"} 본문을 아직 못 읽어 복습 노트 초안이 없어요 · 다 읽으면 초안을 만들어요`;
  const page = () => app.page(N.cur);
  const blockOf = (id: string) => page()?.blocks.find(b => b.id === id);
  const edit = (op: NoteOp) => app.act("notes", () => ctx.actions.notes.apply(op));
  function saved(state: "saving" | "saved") {
    const sv = $("#n-saved"); if (!sv) return;
    sv.innerHTML = state === "saving" ? "저장 중…" : `저장됨 · <span class="t-num">${esc(app.m().clock.time)}</span> · 버전 ${page()?.version ?? 1}`;
  }
  function debounced(op: NoteOp) {
    saved("saving"); clearTimeout(N.saveT);
    N.saveT = window.setTimeout(() => { edit(op); saved("saved"); }, 400);
  }

  // ---------- tree ----------
  function renderTree() {
    const m = app.m(), t = must("#ntree");
    const noDraft = m.study.state === "none";
    t.innerHTML = `<div class="nh">노트<span class="sp"></span><button class="ibtn" type="button" style="width:24px;height:24px" aria-label="새 노트" id="n-new">${icon("plus")}</button></div>
      ${live() ? studyPageLink(m) : `<button class="nleaf" type="button" data-note="${m.study.noteId}">${icon("check")}복습 노트만 <span class="pr ${noDraft ? "" : "t-num"}">${noDraft ? "초안 없음" : "1"}</span></button>`}
      <div class="nh" style="margin-top:14px">과목</div>
      ${live() && !m.notes.tree.length ? `<p class="a-note" style="padding:4px 8px">${esc(app.reason("notes"))}</p><button class="nleaf" type="button" data-go-settings>${icon("gear")}설정에서 강의 노트</button>` : ""}
      ${m.notes.tree.map(g => `<div class="nfold ${g.open || g.notes.some(n => n.id === N.cur) ? "open" : ""}"><button type="button"><svg class="ico car"><use href="#i-car"/></svg><span class="sw sw-${g.course.swatch}"></span>${esc(g.course.name)}</button>
        <div class="kids">${g.notes.length ? g.notes.map(n => `<button class="nleaf ${n.id === N.cur ? "on" : ""}" type="button" data-note="${n.id}"><span class="ic sw-${g.course.swatch}">${n.kind === "복습" ? "복" : n.kind === "강의 노트" ? "강" : "메"}</span>${esc(n.title)}${n.progress ? `<span class="pr t-num" id="tree-pr">${n.progress}</span>` : ""}</button>`).join("") : `<span class="nleaf" style="color:var(--faint)">비어 있음</span>`}</div></div>`).join("")}
      <div class="nh" style="margin-top:14px">내 자료</div>
      <button class="nleaf" type="button" data-mat-lib>${icon("file")}자료함 <span class="pr t-num">${m.materials.length}</span></button>`;
    $$(".nfold > button", t).forEach(b => (b.onclick = () => b.parentElement?.classList.toggle("open")));
    $$<HTMLButtonElement>("[data-note]", t).forEach(b => (b.onclick = () => app.go("notes:" + (b.dataset.note ?? ""))));
    $$<HTMLButtonElement>("[data-go-settings]", t).forEach(b => (b.onclick = () => app.go("settings")));
    must("#n-new").onclick = () => toast(live() ? `${icon("note")}${esc(app.reason("notes") || "새 노트 만들기는 아직 연결 전이에요")}` : `${icon("note")}새 노트 · ⌘K에서 ‘새 노트’로도 만들 수 있어요`);
  }

  // ---------- page ----------
  function open(id: string, animateIn = true) {
    N.cur = app.page(id) ? id : app.m().notes.defaultId;
    renderTree(); renderPage();
    if (animateIn && !reduced()) $$(".npage-in > *").slice(0, 8).forEach((el, i) => anim(el, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { dur: 280, delay: 40 + i * 35 }));
    streamPending();
  }
  function streamPending() {
    const ai = page()?.blocks.find(b => b.type === "ai" && b.pending && !N.streamed.has(b.id));
    if (ai && N.cur !== app.m().study.noteId) setTimeout(() => void streamAI(ai.id), reduced() ? 0 : 520);
  }
  function renderPage() {
    if (ctx.ui.renderStudyDrafts?.(must("#npage-wrap"))) return;
    const p = page();
    if (!p) {
      // Live has no notes until the student writes one (course notes live on 설정 for now): say so, never a blank page.
      must("#npage-wrap").innerHTML = `<article class="npage"><div class="npage-in a-npage-empty"><h1 class="n-title">노트</h1>
        ${unavail("아직 없음", app.reason("notes") || "아직 노트가 없어요", `<button class="btn btn-ghost btn-sm" type="button" data-go-settings>${icon("gear")}설정에서 강의 노트 쓰기</button>`)}</div></article>`;
      $$<HTMLButtonElement>("#npage-wrap [data-go-settings]").forEach(b => (b.onclick = () => app.go("settings")));
      return;
    }
    const m = app.m(), study = p.id === m.study.noteId, c = p.course, noDraft = study && m.study.state === "none";
    const st = study ? (noDraft ? "초안 없음" : m.study.confirmed ? "확정" : "초안") : p.kind === "강의 노트" ? "초안" : "";
    must("#npage-wrap").innerHTML = `<article class="npage"><div class="cover sw-${c.swatch}"><span class="cmeta">${esc(c.name)} · ${esc(p.kind)}</span><span class="cnum t-num">${String(p.week).padStart(2, "0")}</span></div>
      <div class="npage-in">
        <div class="n-icon" aria-hidden="true">${esc(p.icon)}</div>
        <h1 class="n-title" contenteditable="${study ? "false" : "true"}" spellcheck="false" id="n-title">${esc(p.title)}</h1>
        <div class="props"><span>과목 <b>${esc(c.name)}</b></span><span>주차 <b class="t-num">${p.week}</b></span>${st ? `<span class="state ${st === "확정" ? "ok" : ""}" id="n-state">${st}</span>` : ""}<span>근거 <b class="t-num">${p.sourceCount}</b></span><span class="saved" id="n-saved"></span></div>
        ${noDraft ? unavail("초안 없음", noDraftWhy(), `<button class="btn btn-ghost btn-sm" type="button" data-go-today>${icon("home")}오늘로</button>`)
          : study ? studyHTML() : `<div class="blocks" id="blocks">${p.blocks.map(blockHTML).join("")}</div>`}
      </div></article>
      ${live() ? `<aside class="margin" aria-label="여백 메모"><div class="versions">버전 기록 · ${esc(p.savedAt)} 나</div></aside>` : `<aside class="margin" aria-label="여백 메모">
        <div class="mnote"><div class="who"><span class="av">하</span>나 <span class="t-cap">09:12</span></div>교수님이 31:05에서 두 번 강조함. 시험에 나온다는 말은 이 구간뿐.</div>
        <div class="mnote"><div class="who"><span class="orb" style="width:16px;height:16px"></span>에이전트 <span class="t-cap">07:32 · 파생</span></div>퀴즈 3 범위(공지 rev 1)와 이 노트의 31:05 구간이 겹쳐요. 보드 ‘${esc(m.board.title)}’에도 같은 연결을 제안해 뒀어요.</div>
        <div class="versions">버전 기록 · ${esc(p.savedAt)} 나 · 07:32 에이전트 초안 · 어제 21:40 나</div>
      </aside>`}`;
    saved("saved");
    if (noDraft) { const g = $("[data-go-today]"); if (g) g.onclick = () => app.go("today"); }
    else if (study) wireStudy(); else wireBlocks();
    const title = must("#n-title");
    title.oninput = () => debounced({ op: "rename", noteId: p.id, title: (title.textContent ?? "").trim() || "제목 없음" });
  }
  function srcLabel(id: string) { const s = app.m().sources[id]; return s ? s.chip : id; }
  function blockHTML(b: BlockView) {
    const hdl = `<div class="hdl"><button type="button" class="add" aria-label="아래에 블록 추가">${icon("plus")}</button><button type="button" class="drag" aria-label="끌어서 옮기기">${icon("grip")}</button></div>`;
    const ed = (ph = "") => `<div class="ed" contenteditable="true" spellcheck="false" data-ph="${ph}">${esc(b.text)}</div>`;
    const src = (b.sourceIds ?? [])[0], s = src ? app.m().sources[src] : undefined;
    let inner = "";
    switch (b.type) {
      case "h1": case "h2": case "h3": inner = ed("제목"); break;
      case "p": inner = ed(""); break;
      case "todo": inner = `<button class="cb" type="button" role="checkbox" aria-checked="${!!b.checked}" aria-label="할 일 완료"><svg viewBox="0 0 16 16"><path d="m3.2 8.4 3 3 6.6-6.8"/></svg></button>${ed("할 일")}`; break;
      case "callout": inner = `<span class="em">${esc(b.emphasis ?? "!")}</span>${ed("")}`; break;
      case "quote": inner = ed(""); break;
      case "textbook": inner = `${ed("")}${b.caption ? `<p class="src" style="margin:6px 0 0 17px;border:0;padding:0">${src ? `<button type="button" class="src-btn" data-src-open="${esc(src)}">${esc(b.caption)}</button>` : esc(b.caption)}</p>` : ""}`; break;
      case "divider": inner = "<hr>"; break;
      case "toggle": inner = live() ? `<details ${b.open ? "open" : ""}><summary><svg class="ico car"><use href="#i-car"/></svg>${esc(b.text)}</summary><div class="tin"></div></details>` : `<details ${b.open ? "open" : ""}><summary><svg class="ico car"><use href="#i-car"/></svg>${esc(b.text)}</summary><div class="tin"><span class="math">E<sub>d</sub> = <span class="fr"><span>ΔQ / Q</span><span>ΔP / P</span></span> · 중점: <span class="fr"><span>Q₂ − Q₁</span><span>(Q₁+Q₂)/2</span></span></span><p class="t-sm soft" style="margin:8px 0 0">중점 공식은 변화율을 두 점의 평균으로 나눠서, 오를 때와 내릴 때 값이 같아요.</p></div></details>`; break;
      case "math": inner = live() ? `<span class="math">${esc(b.text)}</span>` : `<span class="math">E<sub>d</sub> = <span class="fr"><span>ΔQ / Q</span><span>ΔP / P</span></span></span>`; break;
      case "clip": inner = `<div class="c-top"><span class="tag ${kindClass(s?.kind === "notice" ? "공지" : "복습")}">${s?.kind === "notice" ? "공지" : "자료"}</span><span class="t-cap">${esc(s?.courseId ? app.course(s.courseId).name : "")}</span><span class="lock">${icon("lock")}원문 · 잠김</span></div><div class="cbody">${esc(b.text)}</div><p class="src">원문 · <b>${esc(s?.label ?? "")}</b> · <span class="ok-mark">본문 확인</span> · <button type="button" class="src-btn" data-src-open="${esc(src ?? "")}">원문 열기 ↗</button></p>`; break;
      case "segment": inner = `<div class="player"><button class="play" type="button" aria-label="구간 재생">${icon("play")}</button><span class="tc t-num">${esc(s?.timecode ?? "")}${b.caption?.includes("–") ? " – " + esc((b.caption.split("–")[1] ?? "").split("·")[0]?.trim() ?? "") : ""}</span><span class="wave">${Array.from({ length: 42 }, (_, i) => `<i style="height:${5 + ((i * 53) % 19)}px"></i>`).join("")}</span><span class="t-cap" style="color:var(--room-muted)">핵심 구간</span></div><div class="line">${s && s.highlight && b.text.includes(s.body.slice(s.highlight.start, s.highlight.end)) ? esc(b.text).replace(esc(s.body.slice(s.highlight.start, s.highlight.end)), `<mark>${esc(s.body.slice(s.highlight.start, s.highlight.end))}</mark>`) : esc(b.text)}</div><p class="src" style="margin-top:8px">원문 · <button type="button" class="src-btn" data-src-open="${esc(src ?? "")}"><b>${esc(b.caption ?? s?.label ?? "")}</b></button></p>`; break;
      case "ai": inner = aiInner(b); break;
      case "embed": inner = `<span class="mini"><i style="left:8px;top:8px;width:34px;height:22px;background:var(--surface);box-shadow:0 0 0 1px var(--line-strong)"></i><i style="left:48px;top:12px;width:22px;height:22px;background:var(--p-lemon)"></i><i style="left:76px;top:30px;width:34px;height:22px;background:var(--surface);box-shadow:0 0 0 1px var(--line-strong)"></i><i style="left:20px;top:40px;width:22px;height:22px;background:var(--p-mint)"></i></span><div><b>보드 · ${esc(app.m().board.title)}</b><small>카드·스티키 ${app.m().board.items.length} · 연결 ${app.m().board.arrows.length} — 열면 보드로 이동</small></div><button class="btn btn-ghost btn-sm" type="button" style="margin-left:auto" data-go-board>열기 ${icon("arrow")}</button>`; break;
    }
    const cls = b.type === "textbook" ? "quote" : b.type === "segment" ? "seg" : b.type === "divider" ? "div" : b.type;
    return `<div class="blk b-${cls}${b.type === "todo" && b.checked ? " done" : ""}${b.type === "ai" && b.pending ? " proposed" : ""}" data-id="${b.id}" data-t="${b.type}">${hdl}${inner}</div>`;
  }
  function aiInner(b: BlockView) {
    const accepted = !b.pending, written = accepted || N.streamed.has(b.id);
    return `<div class="a-top"><span class="drv"><i></i>파생 · 근거 ${b.sourceIds?.length ?? 0}</span><span class="t-cap">${accepted ? "확정 · 수락함" : "에이전트 제안 · 아직 노트에 반영 안 됨"}</span><span id="ai-pill-${b.id}"></span></div>
      <div class="a-body" id="ai-body-${b.id}">${written ? esc(b.text) : ""}</div>
      <div class="a-src" ${written ? "" : 'style="opacity:0"'}>${(b.sourceIds ?? []).map(id => `<button type="button" data-src="${esc(id)}">${esc(srcLabel(id))}</button>`).join("")}</div>
      ${accepted ? "" : `<div class="a-act" ${written ? "" : 'style="opacity:0"'}><button class="btn btn-sm" type="button" data-ai="ok">수락 <kbd style="background:transparent;box-shadow:inset 0 0 0 1px rgba(255,255,255,.3);color:inherit">↵</kbd></button><button class="btn btn-ghost btn-sm" type="button" data-ai="no">거절 <kbd>Esc</kbd></button><span class="t-cap">학생 블록은 덮어쓰지 않아요</span></div>`}`;
  }
  // thinking pill → words stream (22ms/word, 160ms fade) → sources → actions
  async function streamAI(id: string) {
    const b = blockOf(id), body = $(`#ai-body-${id}`), blk = $(`.blk[data-id="${id}"]`);
    if (!b || !body || !blk || N.streamed.has(id)) return;
    N.streamed.add(id);
    const pill = thinkPill(must(`#ai-pill-${id}`), "노트·전사·공지 읽는 중");
    await sleep(reduced() ? 0 : 900);
    pill.set("쓰는 중");
    body.innerHTML = "";
    const words = b.text.split(" ");
    words.forEach((w, i) => { const s = document.createElement("span"); s.className = "w"; s.textContent = (i ? " " : "") + w; body.append(s); if (!reduced()) s.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: i * 22, fill: "both" }); });
    await sleep(reduced() ? 0 : words.length * 22 + 200);
    [$(".a-src", blk), $(".a-act", blk)].forEach((el, i) => { if (!el) return; el.style.opacity = ""; anim(el, [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { dur: 280, delay: i * 80 }); });
    pill.done("초안 준비됨 · 확인 필요");
    app.life.timeout(() => void pill.close(), 1800);
  }
  function wireBlocks() {
    const host = must("#blocks");
    host.addEventListener("input", e => {
      const blk = closest(e, ".blk"), b = blk && blockOf(blk.dataset.id ?? ""); if (!blk || !b) return;
      const text = (e.target as HTMLElement).innerText.replace(/\n$/, "");
      if (text.startsWith("/")) slash(blk, text.slice(1)); else closeSlash();
      debounced({ op: "update", noteId: N.cur, blockId: b.id, patch: { text } });
    });
    host.addEventListener("keydown", e => {
      const ed = closest(e, ".ed"); if (!ed) return;
      const blk = ed.closest<HTMLElement>(".blk"), b = blk && blockOf(blk.dataset.id ?? ""); if (!blk || !b) return;
      if (N.slash && ["ArrowDown", "ArrowUp", "Enter", "Escape"].includes(e.key)) { e.preventDefault(); slashKey(e.key); return; }
      if (e.key === " " && !ed.innerText.trim()) { e.preventDefault(); askAgent(blk); return; }
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); flushText(blk, b); insertAfter(b.id, b.type === "todo" ? "todo" : "p"); return; }
      if (e.key === "Backspace" && !ed.innerText.trim() && (page()?.blocks.length ?? 0) > 1) {
        e.preventDefault();
        const eds = $$(".blk .ed", host), prev = eds[Math.max(0, eds.indexOf(ed) - 1)];
        edit({ op: "remove", noteId: N.cur, blockId: b.id }); blk.remove(); saved("saved");
        if (prev) focusEnd(prev);
      }
    });
    host.addEventListener("focusin", e => { const blk = closest(e, ".blk"); $$(".blk.focus", host).forEach(x => x.classList.remove("focus")); blk?.classList.add("focus"); });
    host.addEventListener("click", e => {
      const cb = closest(e, ".cb");
      if (cb) {
        const blk = cb.closest<HTMLElement>(".blk"), b = blk && blockOf(blk.dataset.id ?? ""); if (!blk || !b) return;
        const checked = !b.checked; edit({ op: "update", noteId: N.cur, blockId: b.id, patch: { checked } });
        blk.classList.toggle("done", checked); cb.setAttribute("aria-checked", String(checked));
        if (checked) anim(cb, [{ transform: "scale(.82)" }, { transform: "scale(1)" }], { dur: M.snap, ease: E.success });
        saved("saved"); return;
      }
      const add = closest(e, ".hdl .add"); if (add) { const id = add.closest<HTMLElement>(".blk")?.dataset.id; if (id) insertAfter(id, "p"); return; }
      const ai = closest(e, "[data-ai]"); if (ai) { aiDecide(ai.closest<HTMLElement>(".blk")?.dataset.id ?? "", ai.dataset.ai === "ok"); return; }
      const play = closest(e, ".play"); if (play) { playSeg(play.closest<HTMLElement>(".blk")); return; }
      const so = closest(e, "[data-src-open]"); if (so?.dataset.srcOpen) { ctx.actions.openSource({ sourceId: so.dataset.srcOpen }); return; }
      const s = closest(e, "[data-src]");
      if (s?.dataset.src) {
        const local = $(`.blk[data-src-of="${s.dataset.src}"]`) ?? $$(".blk").find(x => blockOf(x.dataset.id ?? "")?.sourceIds?.includes(s.dataset.src ?? "") && x.dataset.t !== "ai");
        if (local) local.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" }); else ctx.actions.openSource({ sourceId: s.dataset.src });
        return;
      }
      if (closest(e, "[data-go-board]")) app.go("board");
    });
    host.addEventListener("toggle", e => { const blk = closest(e, ".blk"), d = e.target as HTMLDetailsElement; if (blk?.dataset.id) edit({ op: "update", noteId: N.cur, blockId: blk.dataset.id, patch: { open: d.open } }); }, true);
    host.addEventListener("pointerover", e => { const s = closest(e, "[data-src]"); if (!s) return; $$(".blk").filter(x => x.dataset.t !== "ai" && blockOf(x.dataset.id ?? "")?.sourceIds?.includes(s.dataset.src ?? "")).forEach(x => x.classList.add("src-hi")); });
    host.addEventListener("pointerout", e => { if (closest(e, "[data-src]")) $$(".src-hi").forEach(x => x.classList.remove("src-hi")); });
    host.addEventListener("pointerdown", e => { const d = closest(e, ".hdl .drag"); const blk = d?.closest<HTMLElement>(".blk"); if (blk) dragBlock(blk, e); });
  }
  function flushText(blk: HTMLElement, b: Block) {
    const ed = $(".ed", blk); if (!ed) return;
    clearTimeout(N.saveT);
    const text = ed.innerText.replace(/\n$/, "");
    if (text !== b.text) edit({ op: "update", noteId: N.cur, blockId: b.id, patch: { text } });
  }
  function focusEnd(ed: HTMLElement) { ed.focus(); const s = getSelection(); s?.selectAllChildren(ed); s?.collapseToEnd(); }
  function insertAfter(afterId: string, type: BlockType) {
    const nb: Block = { id: uid(), type, text: "", by: "student", provenance: "user-authored", ...(type === "todo" ? { checked: false } : {}) };
    edit({ op: "insert", noteId: N.cur, afterId, block: nb });
    const host = must("#blocks"), tmp = document.createElement("div"); tmp.innerHTML = blockHTML({ ...nb, pending: null });
    const el = tmp.firstElementChild as HTMLElement, ref = $(`.blk[data-id="${afterId}"]`, host);
    if (ref) ref.after(el); else host.append(el);
    anim(el, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { dur: 180 });
    const ed = $(".ed", el); ed?.focus(); saved("saved");
    return el;
  }
  function aiDecide(id: string, ok: boolean) {
    const b = blockOf(id), blk = $(`.blk[data-id="${id}"]`); if (!b?.pending || !blk) return;
    const { proposalId } = b.pending, turn = app.m().proposals.find(p => p.id === proposalId)?.turn;
    if (ok) {
      app.act("notes", () => ctx.actions.agent.accept(proposalId));
      const fresh = blockOf(id);
      if (fresh) { const hdl = $(".hdl", blk)?.outerHTML ?? ""; blk.classList.remove("proposed"); blk.innerHTML = hdl + aiInner(fresh); }
      anim(blk, [{ boxShadow: "0 0 0 3px var(--lime)" }, { boxShadow: "0 0 0 0 transparent" }], { dur: 500 });
      toast(`<span class="ok">${icon("check")}</span>에이전트 요약을 노트에 넣었어요`, { undo: () => { if (turn !== undefined) ctx.actions.agent.undo(turn); } });
      app.log("노트 AI 블록 수락 · 근거 " + (b.sourceIds?.length ?? 0));
    } else {
      void done(anim(blk, [{ opacity: 1 }, { opacity: 0, transform: "translateX(-8px)" }], { dur: 200 })).then(() => {
        const sib = $$("#blocks .blk").filter(x => x !== blk);
        void flip(sib, () => { blk.remove(); app.act("notes", () => ctx.actions.agent.reject(proposalId)); }, { dur: 280 });
      });
      toast(`${icon("x")}제안을 버렸어요 · 노트는 그대로`);
    }
    saved("saved");
  }
  function playSeg(blk: HTMLElement | null) {
    if (!blk) return;
    const bars = $$(".wave i", blk), btn = $(".play", blk); let k = 0;
    if (!btn) return;
    btn.innerHTML = `<svg class="ico" style="width:12px;height:12px"><use href="#i-x"/></svg>`;
    const iv = setInterval(() => { if (k >= bars.length) { clearInterval(iv); bars.forEach(b => b.classList.remove("p")); btn.innerHTML = icon("play"); return; } bars[k++]?.classList.add("p"); }, 60);
  }
  // Space on an empty line: a small agent ask row; choosing proposes an AI block in place
  function askAgent(blk: HTMLElement) {
    $$(".ask-row").forEach(x => x.remove());
    const row = document.createElement("div"); row.className = "ask-row";
    // Live: the agent is not connected, so only the student's own '보드로 보내기' is offered.
    const kinds: [string, ProposalKind | "board"][] = live() ? [["보드로 보내기", "board"]] : [["이 노트 요약", "note-summary"], ["퀴즈로", "note-quiz"], ["보드로 보내기", "board"], ["이어 쓰기", "note-continue"]];
    row.innerHTML = `<span class="orb" style="width:14px;height:14px"></span><span class="t-label" style="font-weight:700">${live() ? "에이전트는 아직 연결 전" : "에이전트에게"}</span>${kinds.map(([l, k]) => `<button class="chip" type="button" data-k="${k}">${l}</button>`).join("")}<span class="t-cap muted" style="margin-left:auto">Esc 닫기</span>`;
    blk.after(row);
    anim(row, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { dur: 180 });
    const onEsc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    const off = () => removeEventListener("keydown", onEsc);
    const close = () => { row.remove(); off(); };
    addEventListener("keydown", onEsc); app.life.add(off); // an unmount while the row is open must not leave this listener behind
    row.addEventListener("click", e => {
      const c = closest(e, ".chip"); if (!c) return; close();
      const k = c.dataset.k as ProposalKind | "board";
      if (k === "board") { sendNoteToBoard(); return; }
      proposeAI(k, blk.dataset.id ?? null);
    });
  }
  /** '보드로 보내기': a real note card on the board (one per note; the toast's undo removes it again). */
  function sendNoteToBoard() {
    const pg = page(), b = app.m().board, link = `<a class="lms-link" href="#board">보드에서 보기</a>`;
    if (!pg) return;
    if (b.items.some(it => it.type === "note" && it.noteId === pg.id)) { toast(`${icon("board")}이 노트 카드는 이미 보드 ‘${esc(b.title)}’에 있어요 · ${link}`); return; }
    // Beside the other note cards, on the nearest free 8px-grid spot (estimated card sizes; frames and their titles kept clear),
    // so the board does not grow sideways and its fit zoom stays readable.
    const SIZE: Record<string, [number, number]> = { card: [240, 200], note: [240, 160], sticky: [184, 160], text: [184, 64] };
    const taken = [...b.items.map(it => { const [w, h] = SIZE[it.type] ?? [240, 200]; return { x: it.x, y: it.y, w, h }; }), ...b.frames.map(f => ({ x: f.x, y: f.y - 40, w: f.w, h: f.h + 40 }))];
    const anchor = [...b.items].reverse().find(it => it.type === "note") ?? b.items[0];
    const sx = anchor ? anchor.x + 264 : 40, sy = anchor ? anchor.y : 40;
    const offs: [number, number][] = []; for (let i = -75; i <= 75; i++) for (let j = -75; j <= 75; j++) offs.push([i * 8, j * 8]);
    offs.sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
    const clear = (x: number, y: number) => taken.every(r => x + 240 + 24 <= r.x || r.x + r.w + 24 <= x || y + 160 + 24 <= r.y || r.y + r.h + 24 <= y);
    const [dx, dy] = offs.find(([ox, oy]) => clear(sx + ox, sy + oy)) ?? [0, 0];
    const lines = pg.blocks.filter(x => !x.pending && x.text.trim() && ["p", "h2", "h3", "todo", "quote", "callout"].includes(x.type))
      .slice(0, 3).map(x => { const t = x.text.trim().replace(/\s+/g, " "); return t.length > 34 ? t.slice(0, 33) + "…" : t; });
    const item = { id: "nb-" + Date.now().toString(36), type: "note" as const, x: Math.round((sx + dx) / 8) * 8, y: Math.round((sy + dy) / 8) * 8,
      noteId: pg.id, title: pg.title, lines, by: "student" as const };
    const inv = app.act("notes", () => ctx.actions.board.apply({ op: "add-item", item }));
    if (!inv) { toast(`${icon("x")}보드에 올리지 못했어요 · 노트는 그대로예요`); return; }
    toast(`<span class="ok">${icon("check")}</span>노트 카드로 보드 ‘${esc(b.title)}’에 올렸어요 · ${link}`, { undo: () => { ctx.actions.board.apply(inv); } });
    app.log("노트 → 보드 · " + pg.title);
  }
  function proposeAI(kind: ProposalKind, afterId: string | null) {
    const p = app.act("notes", () => ctx.actions.agent.propose({ kind, noteId: N.cur, afterBlockId: afterId }));
    if (!p) { toast(`${icon("check")}이미 검토를 기다리는 AI 블록이 있어요 · 먼저 수락하거나 거절해 주세요`); return; }
    renderPage();
    const step = p.steps[0], id = step && step.op.op === "insert" ? step.op.block.id : null;
    if (id) { $(`.blk[data-id="${id}"]`)?.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" }); void streamAI(id); }
  }
  // ---------- slash menu ----------
  function slash(blk: HTMLElement, q: string) {
    closeSlash();
    // Live: LMS clips, transcript segments and AI blocks need sources the normal URL does not have yet.
    const items = SLASH.filter(([g]) => !live() || g === "기본").map(([g, xs]) => [g, xs.filter(([t, l, , h]) => !q || l.includes(q) || t.includes(q) || h.includes(q))] as const).filter(([, xs]) => xs.length);
    if (!items.length) return;
    const m = document.createElement("div"); m.className = "slash"; m.setAttribute("role", "listbox");
    m.innerHTML = items.map(([g, xs]) => `<div class="sg">${g}</div>${xs.map(([t, l, tile, h]) => `<button type="button" data-t="${t}"><span class="tile ${t === "ai" ? "agent" : ""}">${t === "ai" ? '<span class="orb" style="width:14px;height:14px"></span>' : tile}</span><span><b>${l}</b><small>${h}</small></span></button>`).join("")}`).join("");
    const pin = must(".npage-in"), r = blk.getBoundingClientRect(), pr = pin.getBoundingClientRect();
    m.style.left = r.left - pr.left + "px"; m.style.top = r.bottom - pr.top + 6 + "px";
    pin.style.position = "relative"; pin.append(m);
    anim(m, [{ opacity: 0, transform: "translateY(-4px) scale(.98)" }, { opacity: 1, transform: "none" }], { dur: 160 });
    N.slash = { m, blk, i: 0 }; hl();
    m.onclick = e => { const b = closest(e, "button[data-t]"); if (b?.dataset.t) applySlash(b.dataset.t as BlockType); };
  }
  function hl() { if (!N.slash) return; const bs = $$("button[data-t]", N.slash.m); bs.forEach((b, i) => b.classList.toggle("on", i === N.slash?.i)); bs[N.slash.i]?.scrollIntoView({ block: "nearest" }); }
  function slashKey(k: string) {
    if (!N.slash) return;
    const bs = $$("button[data-t]", N.slash.m);
    if (k === "ArrowDown") { N.slash.i = (N.slash.i + 1) % bs.length; hl(); }
    else if (k === "ArrowUp") { N.slash.i = (N.slash.i - 1 + bs.length) % bs.length; hl(); }
    else if (k === "Enter") { const t = bs[N.slash.i]?.dataset.t; if (t) applySlash(t as BlockType); }
    else closeSlash();
  }
  function closeSlash() { if (N.slash) { N.slash.m.remove(); N.slash = null; } }
  function applySlash(t: BlockType) {
    if (!N.slash) return;
    const blk = N.slash.blk, id = blk.dataset.id ?? ""; closeSlash();
    clearTimeout(N.saveT);
    if (t === "ai") { edit({ op: "update", noteId: N.cur, blockId: id, patch: { text: "" } }); proposeAI("note-summary", id); return; }
    const patch: Partial<Block> = { type: t, text: "" };
    if (t === "callout") patch.emphasis = "!";
    if (t === "toggle") patch.text = "토글";
    if (t === "todo") patch.checked = false;
    if (t === "clip") Object.assign(patch, { text: "퀴즈 3은 12월 4일(금) 18시까지 응시하시기 바랍니다. 문항은 10개이며 범위는 13주차 탄력성까지입니다.", sourceIds: ["n-ec-quiz"], provenance: "original" });
    if (t === "segment") Object.assign(patch, { text: "이거 기말에 계산 문제로 하나 나갑니다. 중점 공식은 꼭 외워 오세요.", sourceIds: ["v-ec-13"], caption: "13주차 강의 영상 · 31:05 – 32:40 · 전사", provenance: "original" });
    if (t === "embed") patch.text = "보드 · " + app.m().board.title;
    edit({ op: "update", noteId: N.cur, blockId: id, patch });
    const fresh = blockOf(id); if (!fresh) return;
    const tmp = document.createElement("div"); tmp.innerHTML = blockHTML(fresh);
    const el = tmp.firstElementChild as HTMLElement; blk.replaceWith(el);
    anim(el, [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { dur: 180 });
    $(".ed", el)?.focus();
    const blocks = page()?.blocks ?? [];
    if (blocks[blocks.length - 1]?.id === id) insertAfter(id, "p");
    saved("saved");
  }
  // ---------- ⋮⋮ drag reorder ----------
  function dragBlock(blk: HTMLElement, e: PointerEvent) {
    e.preventDefault();
    const host = must("#blocks"), blocks = $$(".blk", host);
    blk.classList.add("dragging");
    const line = document.createElement("div"); line.className = "drop-line"; host.append(line);
    let target: { b: HTMLElement; after: boolean } | null = null;
    const move = (ev: PointerEvent) => {
      let best: { b: HTMLElement; d: number; after: boolean; r: DOMRect } | null = null;
      for (const b of blocks) { if (b === blk) continue; const r = b.getBoundingClientRect(), mid = r.top + r.height / 2, d = Math.abs(ev.clientY - mid); if (!best || d < best.d) best = { b, d, after: ev.clientY > mid, r }; }
      if (!best) return; target = best;
      line.style.top = (best.after ? best.r.bottom : best.r.top) - host.getBoundingClientRect().top - 1 + "px";
    };
    const up = async () => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", up); line.remove(); blk.classList.remove("dragging");
      const t = target; if (!t) return;
      await flip($$(".blk", host), () => { if (t.after) t.b.after(blk); else t.b.before(blk); }, { dur: 280, stagger: 10 });
      const index = $$(".blk", host).indexOf(blk);
      edit({ op: "move", noteId: N.cur, blockId: blk.dataset.id ?? "", index }); saved("saved");
    };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  }

  // ---------- 복습 노트 (study page type) ----------
  function studyHTML() {
    const s = app.m().study;
    return `<div class="study-head"><div class="row1"><span class="tag k-review">복습 노트</span><span class="t-cap">읽음 ${s.read.length}/${s.units.length} · 확인 문제 ${s.checked.length}/${s.questions.length} · 진도는 체크로만 세요</span><span class="sp"></span><span class="pct t-num" id="st-pct">${s.percent}%</span></div><div class="progress"><span id="st-bar" style="width:${s.percent}%"></span></div>
      <details class="t-cap muted"><summary style="cursor:pointer">무결성 · ${esc(s.integrity.split(" · ").slice(0, 3).join(" · "))}</summary><p style="margin:6px 0 0">${esc(s.integrity)} · 초안 해시 ${esc(s.draftHash)} · 공유본에는 진도가 따라가지 않아요.</p></details></div>
      <div class="draft-bar ${s.confirmed ? "ok" : ""}" id="draft-bar">${s.confirmed ? `<span class="tag ok">${icon("check")}확정</span><span class="t-sm">확인하고 저장했어요 · 해시 ${esc(s.draftHash)}에 묶임 · 이후 수정은 내 수정으로 남아요</span>` :
        `<span class="drv"><i></i>파생 · 근거 6</span><span class="t-sm">에이전트 초안 · ${esc(s.drafted)} · 확인 전에는 초안으로만 보여요</span><span class="sp"></span>
         <button class="btn hold-btn" type="button" id="st-hold" aria-label="꾹 눌러 확인하고 저장"><span class="fill"></span><svg class="hold-ring" viewBox="0 0 20 20"><circle class="bg" cx="10" cy="10" r="8"/><circle class="fg" cx="10" cy="10" r="8" pathLength="1"/></svg><span>꾹 눌러 확인하고 저장</span></button>`}</div>
      <div class="study-grid">
        <nav class="toc" aria-label="목차">${s.units.map((u, i) => `<a href="#u${i}" class="${s.read.includes(i) ? "done" : ""}" data-u="${i}"><span class="d"></span>${i + 1}. ${esc(u.title)}</a>`).join("")}<a href="#uq"><span class="d"></span>확인 문제</a></nav>
        <div>${s.units.map((u, i) => `<section class="unit" id="u${i}"><div class="u-h"><span class="t-num u-n">${String(i + 1).padStart(2, "0")}</span><b class="u-t">${esc(u.title)}</b></div>
            <div class="pre">먼저 생각해 보기 · ${esc(u.question)}</div><p class="t-body" style="margin:0">${esc(u.body)}</p>
            ${u.quote ? `<div class="b-seg" style="margin-top:10px;padding:10px 12px"><div class="line"><b class="t-num" style="margin-right:8px">▶ ${esc(u.quote.timecode)}</b>“${esc(u.quote.text)}”</div><p class="src" style="margin-top:6px"><button type="button" class="src-btn" data-quote="${i}">원문 · 13주차 강의 영상 · ${esc(u.quote.timecode)} · 교수님 말 ↗</button></p></div>` : ""}
            <p class="src" style="margin-top:10px">위치 · ${esc(u.locator)}</p>
            <button class="readchk ${s.read.includes(i) ? "on" : ""}" type="button" data-read="${i}" aria-pressed="${s.read.includes(i)}"><span class="bx"><svg viewBox="0 0 16 16"><path d="m3.2 8.4 3 3 6.6-6.8"/></svg></span>읽었어요</button></section>`).join("")}
          <section class="unit" id="uq"><div class="u-h"><b class="u-t">확인 문제</b><span class="t-cap">${s.questions.length}개</span></div>
            ${s.questions.map((q, i) => `<details class="qbox" ${s.checked.includes(i) ? "open" : ""}><summary>Q${i + 1}. ${esc(q.q)}</summary><p style="margin:8px 0">${esc(q.a)}</p><button class="readchk ${s.checked.includes(i) ? "on" : ""}" type="button" data-q="${i}" aria-pressed="${s.checked.includes(i)}" style="margin-top:0"><span class="bx"><svg viewBox="0 0 16 16"><path d="m3.2 8.4 3 3 6.6-6.8"/></svg></span>맞혔어요</button></details>`).join("")}</section>
        </div></div>`;
  }
  function paintStudy() {
    const s = app.m().study;
    const pct = $("#st-pct"), bar = $("#st-bar"); if (pct) pct.textContent = s.percent + "%"; if (bar) bar.style.width = s.percent + "%";
    $$<HTMLElement>(".toc a[data-u]").forEach(a => a.classList.toggle("done", s.read.includes(Number(a.dataset.u))));
    const tp = $("#tree-pr"); if (tp) tp.textContent = s.label;
  }
  function wireStudy() {
    const pg = must(".npage-in");
    pg.addEventListener("click", e => {
      const qb = closest(e, "[data-quote]");
      if (qb) { const u = app.m().study.units[Number(qb.dataset.quote)]; if (u?.quote) ctx.actions.openSource({ sourceId: u.quote.sourceId, span: u.quote.span ?? undefined }); return; }
      const r = closest(e, "[data-read], [data-q]"); if (!r) return;
      const isRead = r.dataset.read !== undefined, i = Number(r.dataset.read ?? r.dataset.q);
      app.act("notes", () => isRead ? ctx.actions.study.toggleRead(i) : ctx.actions.study.toggleCheck(i));
      const s = app.m().study, on = isRead ? s.read.includes(i) : s.checked.includes(i);
      r.classList.toggle("on", on); r.setAttribute("aria-pressed", String(on));
      if (on) anim($(".bx", r), [{ transform: "scale(.82)" }, { transform: "scale(1)" }], { dur: M.snap, ease: E.success });
      paintStudy();
    });
    const hb = $("#st-hold");
    if (hb) holdButton(hb, () => {
      const last = hb.querySelector("span:last-child"); if (last) last.textContent = "확정됨";
      const s = app.m().study;
      app.act("notes", () => ctx.actions.study.confirm(s.draftHash));
      const st = $("#n-state"); if (st) { st.textContent = "확정"; st.classList.add("ok"); }
      setTimeout(() => {
        const bar = $("#draft-bar"); if (!bar) return;
        bar.classList.add("ok");
        bar.innerHTML = `<span class="tag ok">${icon("check")}확정</span><span class="t-sm">확인하고 저장했어요 · 해시 ${esc(s.draftHash)}에 묶임 · 이후 수정은 내 수정으로 남아요</span>`;
        anim(bar, [{ opacity: 0.4 }, { opacity: 1 }], { dur: 220 });
        toast(`<span class="ok">${icon("check")}</span>복습 노트를 확정했어요 · 제출은 따로 없어요`);
      }, 380);
    });
  }

  app.notes = {
    onShow(sub: string | null) { open(sub ?? N.cur, true); },
    onChange(_m: ViewModel, c: Change) {
      if (app.view !== "notes") return;
      if (app.origin === "notes") { if (c.scopes.includes("notes") || c.scopes.includes("study")) renderTree(); return; }
      if (c.scopes.some(s => s === "notes" || s === "agent" || s === "study" || s === "review" || s === "materials")) {
        if (document.activeElement?.closest("#blocks")) { renderTree(); return; }
        renderTree(); renderPage(); streamPending();
      }
    },
  };
}
