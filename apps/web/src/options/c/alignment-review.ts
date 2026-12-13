// U48 (F4-R13): the correction/alignment review surface. It opens over the
// notes view as a modal dialog and reads the student's own offline mapping
// runs. Per span, four things are shown as different things, each under its
// own label: what the lecturer said (verbatim), a suggested STT correction,
// a suspected textbook typo, and the material text (verbatim). Proposals are
// listed beside the text and never applied to it. The primary anchor, its
// alternatives and unresolved spans stay inspectable. Read only.
import { dialogHistory } from "../../core/back.js";
import { COURSE_UNKNOWN } from "../../live/study-words.js";
import { loadAlignmentReviews, type AlignmentLoad, type ReviewedRun } from "../../live/alignment-client.js";
import type { ProposalView, ReviewSpan } from "../../live/alignment-review.js";
import { esc } from "./kit.js";

const days: Record<string, string> = { mon: "월", tue: "화", wed: "수", thu: "목", fri: "금", sat: "토", sun: "일" };
const message: Record<Exclude<AlignmentLoad["state"], "ready">, string> = {
  empty: "아직 매핑된 녹음이 없어요. 과목·수업을 지정한 녹음과 교재 자료가 모두 있어야 만들어져요.",
  offline: "오프라인이에요. 연결되면 다시 열어 주세요.",
  reauth_required: "다시 로그인해야 매핑을 볼 수 있어요.",
  unavailable: "매핑을 불러오지 못했어요. 잠시 후 다시 열어 주세요.",
};

const STYLE = `
.ar-dlg{max-width:min(760px,calc(100vw - 32px));width:100%;max-height:calc(100dvh - 32px);padding:0;border:1px solid var(--line,#d9dce3);border-radius:14px;background:var(--canvas,#fff);color:var(--ink,#0a0c12)}
.ar-dlg::backdrop{background:rgb(10 12 18 / .4)}
.ar-hd{position:sticky;top:0;display:flex;gap:8px;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid var(--line,#d9dce3);background:inherit}
.ar-hd h2{margin:0;font-size:1.05rem}
.ar-body{padding:12px 16px 20px}
.ar-run{margin:0 0 20px}
.ar-run>h3{margin:4px 0;font-size:.95rem}
.ar-sum{margin:0 0 8px;color:var(--muted,#6f7482);font-size:.85rem}
.ar-span{border:1px solid var(--line,#d9dce3);border-radius:10px;padding:10px 12px;margin:8px 0}
.ar-span[data-state=unresolved]{border-style:dashed}
.ar-top{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:.8rem;color:var(--muted,#6f7482)}
.ar-chip{border:1px solid currentColor;border-radius:999px;padding:0 8px}
.ar-part{margin:8px 0 0;padding:6px 10px;border-left:3px solid var(--line-strong,#c3c7d0)}
.ar-part>b{display:block;font-size:.75rem;color:var(--muted,#6f7482);margin-bottom:2px}
.ar-part p,.ar-part ul{margin:0}
.ar-part ul{padding-left:18px}
.ar-speech{border-left-style:solid}
.ar-stt{border-left-style:dashed}
.ar-typo{border-left-style:dotted}
.ar-material{border-left-width:6px}
.ar-part del{text-decoration:none;border-bottom:1px dashed currentColor}
.ar-alt summary{cursor:pointer;margin-top:8px;font-size:.85rem}
.ar-alt li{font-size:.85rem}
.ar-typo-note{margin:4px 0 8px;font-size:.85rem;opacity:.85}
.ar-where{font-size:.8rem;opacity:.8}
`;

const occurrenceLine = (r: ReviewedRun, courseName: (key: string) => string): string => {
  const a = r.attribution;
  if (!a) return "과목·수업 지정 없음";
  const periods = a.meetings.map(m => m.periodText).join(", ");
  return `${courseName(a.courseKey)} · ${a.date} (${days[a.dayOfWeek] ?? ""}) ${periods}`.trim();
};
const proposals = (list: readonly ProposalView[]) =>
  `<ul>${list.map(p => `<li><del>${esc(p.heard)}</del> → <ins>${esc(p.suggested)}</ins></li>`).join("")}</ul>`;

function spanHTML(s: ReviewSpan): string {
  const state = s.state === "mapped"
    ? `<span class="ar-chip">매핑됨</span><span>${esc(s.locator)}</span>${s.repeatOfSegment !== null ? `<span>· ${s.repeatOfSegment + 1}번째 구간과 같은 곳</span>` : ""}`
    : `<span class="ar-chip">미해결</span><span>${esc(s.unresolved ?? "")}</span>`;
  const parts = [
    `<div class="ar-part ar-speech"><b>강의 원문 · 들은 그대로</b><p>${esc(s.speech)}</p></div>`,
    s.sttCorrections.length ? `<div class="ar-part ar-stt"><b>전사 교정 제안 · 원문에 적용하지 않음</b>${proposals(s.sttCorrections)}</div>` : "",
    s.textbookTypos.length ? `<div class="ar-part ar-typo"><b>교재 오타 의심 · 자료에 적용하지 않음</b><ul>${s.textbookTypos.map(t =>
      `<li><del>${esc(t.quote)}</del> → <ins>${esc(t.suggested)}</ins> <span class="ar-where">· ${esc(t.where)}</span></li>`).join("")}</ul></div>` : "",
    s.material !== null ? `<div class="ar-part ar-material"><b>자료 원문 · ${esc(s.locator)}</b><p>${esc(s.material)}</p></div>` : "",
  ].join("");
  const alts = s.alternatives.length
    ? `<details class="ar-alt"><summary>${s.state === "mapped" ? "다른 후보" : "후보"} ${s.alternatives.length}개</summary><ul>${
      s.alternatives.map(a => `<li>${esc(a.locator)} · 일치 ${Math.round(a.score * 100)}%</li>`).join("")}</ul></details>` : "";
  return `<li class="ar-span" data-state="${s.state}" aria-label="${esc(`${s.time} ${s.state === "mapped" ? "매핑됨" : "미해결"}`)}">
    <div class="ar-top"><span class="num">${esc(s.time)}</span>${state}</div>${parts}${alts}</li>`;
}

function runHTML(r: ReviewedRun, index: number, courseName: (key: string) => string): string {
  const c = r.review.counts;
  return `<section class="ar-run" aria-labelledby="ar-run-${index}"><h3 id="ar-run-${index}">${esc(occurrenceLine(r, courseName))}</h3>
    <p class="ar-sum">구간 ${r.review.spans.length}개 · 매핑 ${c.mapped} · 미해결 ${c.unresolved} · 전사 교정 제안 ${c.sttCorrections} · 교재 오타 의심 ${c.textbookTypos}</p>
    ${r.review.typoNote ? `<p class="ar-typo-note" role="note">${esc(r.review.typoNote)}</p>` : ""}
    <ol class="ar-spans">${r.review.spans.map(spanHTML).join("")}</ol></section>`;
}

/** U123: courseName names a course for the student (studyCourseName); it never returns the key. */
export interface AlignmentReviewOptions { send?: typeof fetch; courseName?: (courseKey: string) => string; online?: () => boolean }

/** Open the review over the page; focus returns to `opener` on close. */
export function openAlignmentReview(opener: HTMLElement, options: AlignmentReviewOptions = {}): HTMLDialogElement {
  const doc = opener.ownerDocument, courseName = options.courseName ?? (() => COURSE_UNKNOWN);
  doc.querySelector("dialog.ar-dlg")?.remove();
  const dialog = doc.createElement("dialog");
  dialog.className = "ar-dlg"; dialog.setAttribute("aria-labelledby", "ar-title");
  dialog.innerHTML = `<style>${STYLE}</style><header class="ar-hd"><h2 id="ar-title">교재 매핑 검토</h2>
    <button type="button" class="tag line" data-ar-close>닫기</button></header>
    <div class="ar-body"><p role="status" data-ar-status>매핑을 불러오고 있어요.</p><div data-ar-runs></div></div>`;
  const status = dialog.querySelector<HTMLElement>("[data-ar-status]")!, list = dialog.querySelector<HTMLElement>("[data-ar-runs]")!;
  const read = new AbortController();
  dialog.querySelector("[data-ar-close]")!.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => { read.abort(); dialog.remove(); if (opener.isConnected) opener.focus(); });
  doc.body.append(dialog);
  dialog.showModal();
  dialogHistory(dialog).opened(); // U109: Back closes the review (its close event above) before the view changes
  void loadAlignmentReviews(options.send ?? fetch.bind(globalThis), read.signal, options.online).then(result => {
    if (read.signal.aborted) return;
    if (result.state !== "ready") { status.textContent = message[result.state]; return; }
    const spans = result.runs.reduce((n, r) => n + r.review.spans.length, 0);
    status.textContent = `녹음 ${result.runs.length}개 · 구간 ${spans}개. 제안은 원문과 자료를 바꾸지 않아요.`;
    list.innerHTML = result.runs.map((r, i) => runHTML(r, i, courseName)).join("");
  }, () => { if (!read.signal.aborted) status.textContent = message.unavailable; });
  return dialog;
}
