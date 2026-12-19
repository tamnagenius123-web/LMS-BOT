import type { StudyCandidate, StudyDeadline, StudyPlan, StudyPlanEntry } from "../../../../packages/contracts/src/study-plan.js";
import { feasiblePlanGate, planStudy, type PlanStudyInput } from "../../../../packages/core/src/study-plan.js";
import type { StudentOverview } from "../student-live.js";
import type { CalendarPage } from "./applied-calendar.js";
import type { DraftPage } from "./study-drafts.js";
import { weekWords } from "./study-words.js";

// SK06.1 (memo SK06.N1): what to study next, at cold start. Candidates are the student's own study pages (by course and
// week) and deadlines come from the applied calendar the web already reads; planStudy orders them (nearest confirmed
// deadline, then week) and, with no Decider and no exam responses, hands the choice to the student. Choosing writes
// nothing to learner memory and starts nothing paid: it only records the student's pick and time box on this page.

export interface NextStudyReads { overview: StudentOverview | null; drafts: DraftPage | undefined; calendar: CalendarPage | undefined }
export type NextStudyState =
  | { kind: "no-courses" }
  | { kind: "no-pages" }
  | { kind: "ready"; input: PlanStudyInput; calendar: CalendarState };
/** fresh: read whole and applied; loading: a read is out; unread: no read (e.g. not yet possible); stale: incomplete. */
export type CalendarState = "fresh" | "loading" | "unread" | "stale";

const weekOrder = (weekKey: string) => { const m = /^(\d{4})-W(\d{2})$/.exec(weekKey); return m ? Number(m[1]) * 100 + Number(m[2]) : 999999; };

/** The planner input from reads the web already makes; `today` is the student's KST date (YYYY-MM-DD). */
export function nextStudyState(reads: NextStudyReads, today: string, tenantId = "student"): NextStudyState {
  if (reads.overview?.status !== "ready" || !reads.overview.courses.length) return { kind: "no-courses" };
  const enrolled = new Set(reads.overview.courses.map(c => c.id));
  // One action per study page: the newest usable page of each course and week (failed or violating drafts are not evidence).
  const pages = (reads.drafts?.drafts ?? []).filter(d => d.state === "draft" && !d.violations.length && enrolled.has(d.courseKey));
  if (!pages.length) return { kind: "no-pages" };
  const candidates: StudyCandidate[] = pages.map(d => ({ id: d.draft.artifactId, topic: d.title, courseKey: d.courseKey,
    syllabusOrder: weekOrder(d.weekKey), evidence: { artifactId: d.draft.artifactId, revisionId: d.draft.revisionId, title: d.title, weekKey: d.weekKey } }));
  const cal = reads.calendar;
  // Fresh only when the whole calendar was read and nothing is still being applied; otherwise deadlines are unknown.
  const calendar: CalendarState = !cal ? "unread" : cal.state === "loading" ? "loading"
    : cal.state === "ready" && !cal.pending && cal.cursor === null ? "fresh" : "stale";
  const deadlines: StudyDeadline[] = calendar === "fresh" ? cal!.events.filter(e => e.status !== "cancelled" && e.date)
    .map(e => ({ courseKey: e.courseKey, eventKey: e.eventKey, status: e.status, date: e.date })) : [];
  return { kind: "ready", calendar, input: { tenantId, runId: "next-study", today, candidates, logs: [], items: [], deadlines, memory: [],
    deadlinesFresh: calendar === "fresh" } };
}

/** No Decider is connected (no production DecisionPort), so the plan always falls to the student's choice. */
export async function nextStudyPlan(input: PlanStudyInput): Promise<StudyPlan> {
  const plan = await planStudy(input, { port: null });
  const violations = feasiblePlanGate(plan, input);
  if (violations.length) throw new Error("next-study plan refused: " + violations.join("; "));
  return plan;
}

const esc = (v: string) => v.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const DAY = ["일", "월", "화", "수", "목", "금", "토"];
const md = (iso: string) => { const d = new Date(iso + "T00:00:00Z"); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${DAY[d.getUTCDay()]})`; };
/** U124: a row's line — topic · course · week, the week named as the 복습 노트 page names it (its dates for an ISO week
 *  key, never the ISO week number as N주차; 주 모름 when the key cannot be read). */
const entryParts = (e: StudyPlanEntry, courseName: (key: string) => string) =>
  [e.topic, courseName(e.courseKey), weekWords(e.evidence?.weekKey ?? "")] as const;
export const entryLine = (e: StudyPlanEntry, courseName: (key: string) => string): string => entryParts(e, courseName).join(" · ");

export function deadlineLabel(entry: StudyPlanEntry, calendar: CalendarState): string {
  if (calendar === "loading") return "마감 · 캘린더 읽는 중";
  if (calendar !== "fresh") return "마감 모름";
  if (!entry.deadline) return "다가오는 마감 없음";
  return entry.deadline.status === "confirmed" ? `마감 ${md(entry.deadline.date)} · 확정` : `마감 후보 ${md(entry.deadline.date)} · 확인 전`;
}

const NOTICE = ["아직 푼 문제 결과가 없어 개인 진단은 할 수 없어요.", "추천기는 연결되어 있지 않아요. 무엇을 할지는 직접 골라 주세요."];
const ORDER = "정렬: 확정 마감이 가까운 순, 같으면 이른 주 순 · 고정된 순서이고 개인 진단이 아니에요";
const BOXES = [25, 50, 90];

// Scoped here so option C's own stylesheets (other lanes) stay untouched; colours come from the option's text and lines.
const CSS = ".next-study{box-sizing:border-box;max-width:760px;margin:0 auto 16px;padding:16px 16px 8px;overflow-wrap:anywhere;word-break:keep-all}"
  + ".next-study h2{font-size:1.15rem;margin:0 0 8px}.next-study p{margin:4px 0}.next-study ol{margin:8px 0;padding-left:1.4em}"
  + ".next-study li{margin:12px 0}.next-study li p{margin:2px 0}.next-study [role=group]{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}"
  + ".next-study button{min-height:44px}";

/** Renders the next-study section into `host`. `courseName` maps a course key to its timetable name. Returns a disposer. */
export function mountNextStudy(host: HTMLElement, state: NextStudyState, courseName: (key: string) => string): () => void {
  const doc = host.ownerDocument;
  const section = doc.createElement("section");
  section.className = "next-study"; section.setAttribute("aria-labelledby", "next-study-title"); section.dataset.nextStudy = state.kind;
  const head = `<h2 id="next-study-title">다음에 공부할 것</h2>`;
  const style = doc.createElement("style"); style.textContent = CSS;
  host.replaceChildren(style, section);
  let live = true;
  if (state.kind === "no-courses") { section.innerHTML = head + `<p>시간표에 과목이 없어 다음 공부를 고를 수 없어요.</p>`; return () => { live = false; }; }
  if (state.kind === "no-pages") {
    section.innerHTML = head + `<p>아직 복습 노트가 없어 다음 공부 후보가 없어요. 복습 노트가 생기면 여기에 보여요.</p>`;
    return () => { live = false; };
  }
  section.innerHTML = head + `<p role="status">다음 공부 후보를 정리하고 있어요.</p>`;
  void nextStudyPlan(state.input).then(plan => {
    if (!live) return;
    const stale = state.calendar === "stale" ? `<p data-next-study-calendar>캘린더를 다 읽지 못해 마감은 모름으로 표시해요.</p>`
      : state.calendar === "loading" ? `<p data-next-study-calendar>캘린더를 읽는 중이라 마감은 아직 모름이에요.</p>`
      : state.calendar === "unread" ? `<p data-next-study-calendar>캘린더를 아직 읽지 않아 마감은 모름이에요.</p>` : "";
    section.innerHTML = head + NOTICE.map(t => `<p>${t}</p>`).join("") + stale + `<p data-next-study-order>${ORDER}</p>`
      + `<ol class="next-study-list">${plan.remaining.map((e, i) => `<li data-entry="${esc(e.id)}" data-week-key="${esc(e.evidence?.weekKey ?? "")}">`
        + `<p class="next-study-title">${((([topic, course, wk]) => `<b>${esc(topic)}</b> · ${esc(course)} · ${esc(wk)}`)(entryParts(e, courseName)))}</p>`
        + `<p data-deadline="${e.deadline?.status ?? (state.calendar === "fresh" ? "none" : "unknown")}">${esc(deadlineLabel(e, state.calendar))}</p>`
        + `<p class="next-study-evidence">근거: 복습 노트 「${esc(e.evidence?.title ?? "")}」${e.deadline && state.calendar === "fresh" ? ` · 캘린더 일정 ${esc(md(e.deadline.date))}` : ""}</p>`
        + `<button type="button" class="btn btn-sm" data-choose="${i}">이걸로 할래요</button></li>`).join("")}</ol>`
      + `<div class="next-study-choice" data-next-study-choice hidden></div>`;
    const choice = section.querySelector<HTMLElement>("[data-next-study-choice]")!;
    section.querySelectorAll<HTMLButtonElement>("[data-choose]").forEach(button => button.addEventListener("click", () => {
      const e = plan.remaining[Number(button.dataset.choose)]!;
      // Choosing is local to this page: nothing is written to learner memory and nothing paid starts (SK05.3 generates).
      choice.hidden = false;
      choice.innerHTML = `<p role="status">고른 것: <b>${esc(e.topic)}</b>. 시간은 직접 정해 주세요.</p>`
        + `<div role="group" aria-label="공부 시간">${BOXES.map(m => `<button type="button" class="btn btn-ghost btn-sm" data-box="${m}">${m}분</button>`).join("")}</div>`;
      choice.querySelectorAll<HTMLButtonElement>("[data-box]").forEach(b => b.addEventListener("click", () => {
        choice.querySelector("[role=status]")!.innerHTML = `고른 것: <b>${esc(e.topic)}</b> · ${b.dataset.box}분. 시작은 직접 해 주세요. 아무것도 저장하지 않았어요.`;
      }));
      choice.querySelector<HTMLButtonElement>("[data-box]")?.focus();
    }));
  }, () => { if (live) section.innerHTML = head + `<p>다음 공부 후보를 정리하지 못했어요. 복습 노트에서 직접 골라 주세요.</p>`; });
  return () => { live = false; };
}
