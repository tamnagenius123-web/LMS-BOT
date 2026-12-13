// Option C 「크롬」 — DP04.13 study slides. Under the live 복습 노트 page, each study draft the student can use gets
// "슬라이드 만들기": SK03.14's route outlines a cited deck from the page's evidence-backed text (no model call), the deck
// is previewed one slide at a time in a sandboxed, script-less frame (keyboard ←/→, sources listed in text beside it),
// and SK03.7's control exports it to Google Slides with its recorded losses and readback. Nothing here invents a deck:
// with no usable draft, or a refusal, it says so. The box is appended to the notes host like the rating box and kept
// across re-renders, so a preview or an export result survives a notes repaint.
import { bindSignIn, EXPIRED_HTML, SESSION_EXPIRED } from "../../live/session-expired.js";
import type { ReportDeckSpec } from "../../../../../packages/core/src/slide-deck.js";
import { readStudyDeck, type StudyDeckResult } from "../../live/study-deck.js";
import { readDraftPage, type DraftPage, type DraftPin } from "../../live/study-drafts.js";
import { esc, statusTag } from "./kit.js";
import { mountSlidesExport } from "./slides-export.js";

type Row = DraftPage["drafts"][number];
interface Item { row: Row; el: HTMLElement; body: HTMLElement; out: HTMLElement; state: "idle" | "running" | StudyDeckResult; slide: number; fit?: ResizeObserver; said?: string }
export interface StudySlidesDeps { load: () => Promise<DraftPage | null>; deck: (draft: DraftPin) => Promise<StudyDeckResult>; fetcher?: typeof fetch }
const defaults = (): StudySlidesDeps => ({ load: () => readDraftPage(fetch), deck: draft => readStudyDeck(draft) });

let box: HTMLElement | null = null, list: HTMLElement | null = null, deps: StudySlidesDeps | null = null;
// U104 (WCAG 4.1.3, ARIA22): the box's one live region, made with the box before any result. paintItem() recreates each
// row's body, so the row's own nodes carry no live role; this region says what changed.
let live: HTMLElement | null = null;
/** Announces `text` for `it` once: a repaint with the same state says nothing again. */
function announce(it: Item, text: string) {
  if (!live || it.said === text) return;
  it.said = text; live.textContent = text;
}
let drafts: Row[] | null | undefined, loadedAt = 0, loading: Promise<void> | null = null;
const items = new Map<string, Item>();
const keyOf = (d: DraftPin) => `${d.artifactId}@${d.revisionId}`;
// Only drafts that passed review can carry evidence-backed text; a failed draft is listed nowhere here.
const usable = (r: Row) => r.state === "draft" && !r.violations.length;

/** The deck document, showing only slide `n` (1-based); a CSP blocks every fetch, and the frame runs no script. */
function frameDoc(html: string, n: number): string {
  const head = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:">`
    + `<style>html,body{background:transparent!important;overflow:hidden}.slide{display:none!important;margin:0!important}`
    + `.slide:nth-of-type(${n}){display:block!important}</style>`;
  return html.replace(/<head>/i, "<head>" + head);
}

function slideTitle(deck: ReportDeckSpec, i: number): string {
  const s = deck.slides[i] as { title?: unknown } | undefined;
  return typeof s?.title === "string" ? s.title : "";
}

function paintItem(it: Item) {
  const s = it.state, busy = s === "running";
  const make = it.el.querySelector<HTMLButtonElement>("[data-sl-make]")!;
  make.disabled = busy; make.toggleAttribute("aria-busy", busy);
  make.textContent = typeof s === "object" && s.status === "ok" ? "다시 만들기" : "슬라이드 만들기";
  if (s === "idle") { it.body.innerHTML = ""; return; }
  if (s === "running") {
    it.body.innerHTML = `<p class="t-cap set-why">${statusTag("run", "만드는 중")} 복습 노트의 근거 있는 내용으로 슬라이드를 만들고 있어요.</p>`;
    announce(it, `${it.row.title} · 슬라이드를 만들고 있어요`); return;
  }
  if (s.status === "session_expired") {
    it.body.innerHTML = EXPIRED_HTML; it.body.querySelector("[role]")?.removeAttribute("role");
    announce(it, `${it.row.title} · ${SESSION_EXPIRED.headline}`); return;
  }
  if (s.status === "failed") {
    it.body.innerHTML = `<p class="t-cap set-why c-sl-why">${statusTag("fail", "실패")} ${esc(s.reason)}</p>`;
    announce(it, `${it.row.title} · ${s.reason}`); return;
  }
  const total = s.deck.slides.length, n = Math.min(Math.max(it.slide, 0), total - 1), label = `슬라이드 ${n + 1} / ${total}`;
  const title = slideTitle(s.deck, n);
  it.body.innerHTML = `<div class="c-sl-view" role="group" aria-roledescription="슬라이드 미리보기" aria-label="${esc(label)}" tabindex="0">`
    + `<div class="c-sl-frame"><iframe sandbox="" referrerpolicy="no-referrer" title="${esc(`${label}${title ? " · " + title : ""}`)}" srcdoc="${esc(frameDoc(s.html, n + 1))}"></iframe></div>`
    + `<div class="c-sl-nav"><button class="btn btn-ghost btn-xs" type="button" data-sl-step="-1" aria-label="이전 슬라이드"${n === 0 ? " disabled" : ""}>‹ 이전</button>`
    + `<span class="t-cap">${esc(`${n + 1} / ${total}${title ? " · " + title : ""}`)}</span>`
    + `<button class="btn btn-ghost btn-xs" type="button" data-sl-step="1" aria-label="다음 슬라이드"${n === total - 1 ? " disabled" : ""}>다음 ›</button></div></div>`
    + `<details class="c-sl-src"><summary class="t-cap">출처 ${s.deck.sources.length}개 · 모든 항목에 근거가 표시돼요</summary><ul>`
    + s.deck.sources.map(src => `<li class="t-cap"><span class="t-mono">[${esc(src.key)}]</span> ${esc(src.title)} · ${esc(src.locator)}</li>`).join("")
    + "</ul></details>";
  // the first paint of a new deck says it was made; a step says which slide is shown; a plain repaint says nothing
  const made = `${it.row.title} · 슬라이드 ${total}장을 만들었어요`;
  announce(it, it.said === `${it.row.title} · 슬라이드를 만들고 있어요` || (it.said === made && n === 0) ? made
    : `${label}${title ? " · " + title : ""}`);
  const frame = it.body.querySelector<HTMLElement>(".c-sl-frame")!;
  const fit = () => frame.style.setProperty("--sl-scale", String(frame.clientWidth / 1280 || 0.25));
  fit();
  it.fit?.disconnect();
  if (typeof ResizeObserver === "function") (it.fit = new ResizeObserver(fit)).observe(frame);
}

function item(row: Row): Item {
  const key = keyOf(row.draft);
  let it = items.get(key);
  if (it) { it.row = row; return it; }
  const el = document.createElement("div"); el.className = "c-sl-row"; el.dataset.sl = key;
  el.innerHTML = `<div class="c-sl-top"><span class="grow t-cap"><b>${esc(row.title)}</b> · ${esc(row.courseKey)} · ${esc(row.weekKey)}</span>`
    + `<button class="btn btn-xs" type="button" data-sl-make>슬라이드 만들기</button></div>`;
  const body = document.createElement("div"); body.className = "c-sl-body";
  const out = document.createElement("div"); out.className = "c-sl-export";
  el.append(body, out);
  it = { row, el, body, out, state: "idle", slide: 0 };
  items.set(key, it);
  return it;
}

function paint() {
  if (!list) return;
  const shown = drafts?.filter(usable) ?? [];
  const note = drafts === undefined ? "복습 노트를 불러오는 중이에요."
    : drafts === null ? "지금은 복습 노트를 확인할 수 없어요."
    : !shown.length ? "슬라이드로 만들 수 있는 복습 노트가 아직 없어요." : "";
  list.replaceChildren(...shown.map(r => { const it = item(r); paintItem(it); return it.el; }));
  if (note) { const p = document.createElement("p"); p.className = "t-cap muted set-why"; p.textContent = note; list.append(p); }
}

async function make(it: Item) {
  if (!deps || it.state === "running") return;
  it.state = "running"; paintItem(it);
  const result = await deps.deck(it.row.draft);
  it.state = result; it.slide = 0; paintItem(it);
  it.out.replaceChildren();
  if (result.status === "ok") { const host = document.createElement("div"); it.out.append(host); mountSlidesExport(host, { deck: result.deck, fetcher: deps.fetcher }); }
  it.el.querySelector<HTMLElement>(result.status === "ok" ? ".c-sl-view" : "[data-sl-make]")?.focus();
}

function step(it: Item, by: number) {
  if (typeof it.state !== "object" || it.state.status !== "ok") return;
  const next = Math.min(Math.max(it.slide + by, 0), it.state.deck.slides.length - 1);
  if (next === it.slide) return;
  it.slide = next; paintItem(it);
  it.el.querySelector<HTMLElement>(".c-sl-view")?.focus();
}

const owner = (e: Event) => {
  const key = (e.target as Element | null)?.closest<HTMLElement>("[data-sl]")?.dataset.sl;
  return key ? items.get(key) ?? null : null;
};

/** Appends (or re-attaches) the study-slides box under the live study drafts in `host`. */
export function mountStudySlides(host: HTMLElement, options: StudySlidesDeps = defaults()): void {
  deps = options;
  if (!box) {
    box = document.createElement("section"); box.className = "c-slides"; box.setAttribute("aria-labelledby", "c-sl-h");
    box.innerHTML = `<h2 class="t-ui" id="c-sl-h">슬라이드로 만들기</h2>`
      + `<p class="t-cap muted set-why">복습 노트에서 근거가 있는 내용만 골라 발표 초안을 만들어요. AI가 새로 쓰지 않고, 출처가 함께 들어가요.</p>`;
    live = document.createElement("p"); live.className = "lms-sr";
    live.setAttribute("role", "status"); live.setAttribute("aria-live", "polite"); live.setAttribute("aria-atomic", "true");
    list = document.createElement("div"); list.className = "c-sl-list"; box.append(live, list);
    bindSignIn(box);
    box.addEventListener("click", e => {
      const it = owner(e), t = (e.target as Element).closest<HTMLButtonElement>("button");
      if (!it || !t) return;
      if (t.matches("[data-sl-make]")) void make(it);
      else if (t.dataset.slStep) step(it, Number(t.dataset.slStep));
    });
    box.addEventListener("keydown", e => {
      const it = owner(e);
      if (!it || !(e.target as Element).matches(".c-sl-view")) return;
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); step(it, e.key === "ArrowRight" ? 1 : -1); }
    });
  }
  if (box.parentElement !== host) host.append(box);
  paint();
  if (Date.now() - loadedAt < 30_000 || loading) return;
  loading = options.load().then(page => { drafts = page ? page.drafts : null; loadedAt = Date.now(); loading = null; paint(); });
}
