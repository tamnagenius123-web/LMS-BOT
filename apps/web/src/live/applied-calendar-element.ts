import type { AppContext, LiveSource } from "../core/types.js";
import type { AppliedEvent, CalendarDecisionAction } from "./applied-calendar.js";
import { readDateExcerpt } from "./course-dates.js";
import { openedExcerpt, rememberExcerpt } from "./open-excerpt.js";
import { lectureNoticeLabel, lectureNoticeTime } from "./inbox.js";

// Style hooks (DP04.5). Light DOM, no inline styles: an option restyles these classes; the defaults below sit in
// :where() (zero specificity), so any option rule wins and options that write nothing keep this look.
//   <lms-applied-calendar [day] [month-day]>  host; data-state = loading | unavailable | ready
//   .lms-ac-status         list mode only: the page status line (role=status) and the comparison status line
//   .lms-ac-action         list mode only: 일정 새로고침 · 일정 더 보기 · 영상 비교 더 보기 buttons
//   .lms-ac-event          one applied event; data-status = proposed | confirmed | cancelled; data-when = past (before today, KST);
//                          data-removed = the school deleted its item (U57), kept for the student to review
//   .lms-ac-open           the event's button (summary · 원문); opens the excerpt
//   .lms-ac-excerpt        where the original excerpt appears (aria-live); its <mark> is the matched text
//   .lms-lecture-candidate a lecture-video date candidate (◇ 후보 · 확인 전); .lms-lecture-candidate__line per line
export const APPLIED_CALENDAR_DEFAULT_CSS = `
:where(.lms-lecture-candidate) { border: 1px dashed var(--line, #64748b); padding: 12px; margin-block: 10px; overflow-wrap: anywhere; }
:where(.lms-lecture-candidate__line) { white-space: pre-wrap; }`;

/** Injects an element's default look once per document, before any option stylesheet so the cascade order also favours
 *  the option. */
export function ensureDefaultStyle(doc: Document, id: string, css: string) {
  if (doc.getElementById(id)) return;
  const style = doc.createElement("style");
  style.id = id;
  style.textContent = css;
  doc.head.prepend(style);
}

// What the source left open when the student decided, in the student's words (DP04.34).
const openText = (point: string) => point === "time-unresolved" ? "시간이 없어요" : point === "midnight-day-ambiguous" ? "자정이 어느 날인지 정하지 않았어요"
  : point === "unresolved" ? "날짜가 없어요" : point.startsWith("conflict:") ? "같은 시간에 다른 일정이 있어요" : "";
const contexts = new WeakMap<Document, { ctx: AppContext; live: LiveSource }>();
type CalendarModel = AppContext["model"];

export function registerAppliedCalendar(ctx: AppContext, live: LiveSource) {
  contexts.set(document, { ctx, live });
  ensureDefaultStyle(document, "lms-applied-calendar-style", APPLIED_CALENDAR_DEFAULT_CSS);
  if (customElements.get("lms-applied-calendar")) {
    document.querySelectorAll<HTMLElement & { bind(): void }>("lms-applied-calendar").forEach(el => el.bind());
    return;
  }
  class AppliedCalendarElement extends HTMLElement {
    private stop?: () => void;
    private stopRoute?: () => void;
    private reading?: AbortController;
    private rendered?: { active: boolean; page: CalendarModel["appliedCalendar"]; courses: string; date: string };
    connectedCallback() { this.bind(); }
    bind() {
      this.disconnectedCallback();
      const { ctx } = contexts.get(this.ownerDocument)!;
      this.stop = ctx.subscribe(() => this.render());
      this.stopRoute = ctx.onRoute(() => this.render());
      this.render();
    }
    disconnectedCallback() { this.stop?.(); this.stopRoute?.(); this.reading?.abort(); this.rendered = undefined; }
    private render() {
      const { ctx, live } = contexts.get(this.ownerDocument)!;
      const model = ctx.model, page = model.appliedCalendar, active = ctx.route.view === "calendar";
      const date = model.clock.iso.slice(0, 10);
      const courses = JSON.stringify(model.courses.map(c => [c.id, c.name]));
      if (this.rendered?.active === active && this.rendered.page === page && this.rendered.courses === courses && this.rendered.date === date) {
        // A first read can become eligible when the connection arrives after the overview.
        if (active && !page) this.ensurePage(ctx, live);
        return;
      }
      this.rendered = { active, page, courses, date };
      this.reading?.abort();
      this.replaceChildren();
      this.dataset.state = page ? page.state === "unavailable" ? "unavailable" : page.state === "loading" ? "loading" : "ready" : "loading";
      if (!active) return;
      if (!page) {
        this.ensurePage(ctx, live);
        return;
      }
      const day = this.getAttribute("day"), monthDay = this.getAttribute("month-day");
      const list = day === null && monthDay === null;
      const doc = this.ownerDocument;
      const button = (label: string, action: () => void) => {
        const node = doc.createElement("button");
        node.type = "button"; node.className = "lms-ac-action"; node.textContent = label; node.addEventListener("click", action); return node;
      };
      if (list) {
        const status = doc.createElement("p");
        status.className = "lms-ac-status";
        status.setAttribute("role", "status");
        status.textContent = page.state === "unavailable" ? "적용된 일정을 읽을 수 없어요"
          : page.state === "loading" ? "적용된 일정을 읽고 있어요"
          : page.pending ? "일정 반영 확인 대기"
          : page.events.length ? "적용된 일정" : page.cursor ? "이 페이지에 적용된 일정이 없어요" : "적용된 일정이 없어요";
        this.append(status);
        if (page.state !== "loading") this.append(button("일정 새로고침", () => live.calendarPage?.("refresh")));
        if (page.cursor) this.append(button("일정 더 보기", () => live.calendarPage?.("next")));
      }
      // DP04.34: a conflict proposal names the event holding the slot, when that event is on the page.
      const holderText = (reason: string) => {
        const key = /conflicts with confirmed event (\S+)/.exec(reason)?.[1], held = page.events.find(e => e.eventKey === key);
        return held ? `같은 시간: ${[model.courses.find(c => c.id === held.courseKey)?.name, held.date, held.time].filter(Boolean).join(" ")} 일정과 겹쳐요`
          : "같은 시간에 확정된 일정이 있어요";
      };
      const reopen = new Map<string, () => void>();
      for (const row of page.events) {
        if (day !== null && (!row.date || (Date.parse(row.date + "T00:00:00Z") - Date.parse(date + "T00:00:00Z")) / 86400000 !== Number(day) - model.clock.dayIndex)) continue;
        if (monthDay !== null && row.date !== date.slice(0, 8) + monthDay.padStart(2, "0")) continue;
        const box = doc.createElement("div"), excerpt = doc.createElement("div");
        box.className = "lms-ac-event"; box.dataset.status = row.status; excerpt.className = "lms-ac-excerpt";
        // DP04.31: "confirmed" is GW05's own resolution (one unambiguous date, no conflict). DP04.34: a proposal the student
        // decided reads as the student's; the school original (원문) stays one press away.
        const mine = row.status === "proposed" ? row.decision?.decision : undefined;
        const label = mine === "confirmed" ? "내가 확정" : mine === "dismissed" ? "내가 뺌" : { proposed: "제안", confirmed: "자동 확정", cancelled: "취소" }[row.status];
        const course = model.courses.find(c => c.id === row.courseKey)?.name;
        const reason = row.status === "cancelled" ? "원문에서 날짜가 삭제됐어요"
          : row.status !== "proposed" ? null : mine === "confirmed" ? (row.decision?.date ?? null)
          : row.reason?.startsWith("conflicts with confirmed event") ? holderText(row.reason)
          : row.candidate.flags.includes("midnight-day-ambiguous") ? "자정이 어느 날인지 확인해 주세요"
          : row.candidate.flags.includes("time-unresolved") ? "시간을 확인해 주세요" : "날짜를 확인해 주세요";
        // DP04.17: how far the date is from the student's day (Asia/Seoul, model.clock); a past date is named, never hidden.
        const offset = row.date && row.status !== "cancelled" ? Math.round((Date.parse(row.date + "T00:00:00Z") - Date.parse(date + "T00:00:00Z")) / 86400000) : null;
        const when = offset === null ? null : offset < 0 ? `지난 일정 · D+${-offset}` : offset === 0 ? "D-day" : `D-${offset}`;
        if (offset !== null && offset < 0) box.dataset.when = "past";
        // U57: kept, never removed automatically; the student decides what to do with it.
        if (row.removed) box.dataset.removed = "";
        // U127: the assignment's LMS due date now names another day. The confirmed date stays; the student looks again.
        if (row.lmsDue) box.dataset.lmsDue = row.lmsDue.date;
        const moved = row.lmsDue && `LMS 마감이 ${Number(row.lmsDue.date.slice(5, 7))}/${Number(row.lmsDue.date.slice(8, 10))} ${row.lmsDue.time}로 바뀌었어요 · 확인해 주세요`;
        const summary = [label, row.removed ? "학교에서 삭제됨 · 확인해 주세요" : null, moved, when, course, row.periodStart, row.date, row.time,
          row.candidate.text, reason].filter(Boolean).join(" · ");
        const show = async () => {
          this.reading?.abort();
          this.querySelectorAll("[data-excerpt]").forEach(el => el.replaceChildren());
          const read = this.reading = new AbortController();
          excerpt.textContent = "원문을 확인하고 있어요";
          try {
            const value = await readDateExcerpt({ courseKey: row.courseKey, ...row.source, candidate: row.candidate }, read.signal);
            if (read.signal.aborted || !excerpt.isConnected) return;
            const mark = doc.createElement("mark"); mark.textContent = value.match;
            excerpt.replaceChildren(value.before, mark, value.after);
          } catch {
            if (!read.signal.aborted && excerpt.isConnected) excerpt.textContent = "현재 열 수 있는 원문에서 이 근거를 확인하지 못했어요";
          }
        };
        reopen.set(row.eventKey, () => void show());
        const open = button(summary + " · 원문", () => { rememberExcerpt(this, row.eventKey); void show(); });
        open.className = "lms-ac-open";
        excerpt.dataset.excerpt = ""; excerpt.setAttribute("aria-live", "polite");
        box.append(open, excerpt);
        if (list && row.status === "proposed" && row.ref) box.append(this.controls(row, page, live));
        this.append(box);
      }
      // A re-render (or this view being rebuilt) keeps the excerpt the student opened, while its event is still listed.
      reopen.get(openedExcerpt(this) ?? "")?.();
      const comparisons = page.lectureComparisons;
      if (list) {
        const status = doc.createElement("p"); status.className = "lms-ac-status"; status.setAttribute("role", "status");
        status.textContent = page.comparisonLoading ? "영상 날짜 비교를 읽고 있어요"
          : comparisons?.state !== "ready" ? "영상 날짜 비교를 읽지 못했어요 · 전체 모름"
          : "영상 날짜 후보 · 확인 전" + (comparisons.cursor || page.comparisonCapped ? " · 전체 모름" : "");
        this.append(status);
        if (comparisons?.cursor && !page.comparisonCapped) {
          const more = button("영상 비교 더 보기", () => live.calendarPage?.("comparisons"));
          more.disabled = page.state === "loading"; this.append(more);
        }
      }
      if (comparisons?.state === "ready") for (const row of comparisons.items) {
        if (row.status === "matched") continue;
        if (day !== null && (!row.date || (Date.parse(row.date + "T00:00:00Z") - Date.parse(date + "T00:00:00Z")) / 86400000 !== Number(day) - model.clock.dayIndex)) continue;
        if (monthDay !== null && row.date !== date.slice(0, 8) + monthDay.padStart(2, "0")) continue;
        const box = doc.createElement("div"); box.className = "lms-lecture-candidate";
        const course = model.courses.find(c => c.id === row.courseKey)?.name;
        for (const text of ["◇ 후보 · 확인 전", [course, row.title].filter(Boolean).join(" · "), lectureNoticeLabel(row),
          [row.date ?? "날짜 미확정 · 날짜 칸에 배치하지 않았어요", lectureNoticeTime(row)].join(" · "), row.quote]) {
          const p = doc.createElement("p"); p.className = "lms-lecture-candidate__line"; p.textContent = text; box.append(p);
        }
        this.append(box);
      }
    }
    /** DP04.34: what a 제안 row offers. Undecided: one 확정 per date the candidate itself names, and 빼기. Decided: what
     *  the source left open, and 되돌리기. A pending save disables the row; a failed one says so. */
    private controls(row: AppliedEvent, page: NonNullable<CalendarModel["appliedCalendar"]>, live: LiveSource) {
      const doc = this.ownerDocument, wrap = doc.createElement("div"), saving = page.deciding?.[row.eventKey];
      wrap.className = "lms-ac-decide";
      const act = (label: string, action: CalendarDecisionAction, date?: string) => {
        const b = doc.createElement("button");
        b.type = "button"; b.className = "lms-ac-action"; b.textContent = label; b.disabled = saving?.state === "pending";
        b.dataset.decide = action; b.addEventListener("click", () => live.calendarDecide?.(row.eventKey, action, date));
        wrap.append(b);
      };
      const note = (text: string) => { const p = doc.createElement("p"); p.className = "lms-ac-note"; p.textContent = text; wrap.append(p); };
      const mine = row.decision?.decision;
      if (mine === "confirmed" || mine === "dismissed") {
        const open = row.decision?.open.map(openText).filter(Boolean) ?? [];
        note(mine === "confirmed" ? `내가 고른 날짜예요${open.length ? ` · 원문은 ${open.join(", ")}` : " · 원문 날짜 그대로"}` : "목록에서 뺐어요 · 원문은 그대로예요");
        act("되돌리기", "undo");
      } else {
        const dates = [...new Set([row.date, row.periodStart, row.candidate.date, row.candidate.endDate].filter((d): d is string => !!d))];
        for (const d of dates) act(`${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일로 확정`, "confirm", d);
        if (!dates.length) note("원문에 날짜가 없어 아직 확정할 수 없어요");
        act("빼기", "dismiss");
        if (row.decisionStale) note("원문이 바뀌어 전에 고른 내용은 적용하지 않았어요 · 다시 골라 주세요");
      }
      if (saving) { const p = doc.createElement("p"); p.className = "lms-ac-note"; p.setAttribute("role", "status"); p.textContent = saving.note; wrap.append(p); }
      return wrap;
    }
    private ensurePage(ctx: AppContext, live: LiveSource) {
      queueMicrotask(() => {
        if (this.isConnected && contexts.get(this.ownerDocument)?.ctx === ctx && ctx.route.view === "calendar")
          live.calendarPage?.("first");
      });
    }
  }
  customElements.define("lms-applied-calendar", AppliedCalendarElement);
}
