import type { AppContext } from "../core/types.js";
import { readDateExcerpt, type CourseDate } from "./course-dates.js";
import { openedExcerpt, rememberExcerpt } from "./open-excerpt.js";

// Style hooks (DP04.5). Light DOM, no inline styles; options restyle these classes. This element has no default look of
// its own beyond the browser's (applied-calendar-element.ts shows how a default is kept overridable).
//   <lms-course-dates [calendar] [day] [month-day]>  host; data-state = loading | unavailable | empty | ready
//   .lms-cd-note      a note in list mode (why there are no candidates, or 일부 과목의 본문을 읽지 못했어요)
//   .lms-cd-item      one date candidate (◇ 후보 · 확인 전)
//   .lms-cd-open      the candidate's button; opens the excerpt
//   .lms-cd-excerpt   where the original excerpt appears (aria-live); its <mark> is the matched text


const contexts = new WeakMap<Document, AppContext>();
/** Every live theme uses the same original read and account-change fence. */
export function registerCourseDates(ctx: AppContext) {
  contexts.set(document, ctx);
  if (customElements.get("lms-course-dates")) return;
  class CourseDateList extends HTMLElement {
    private unsubscribe?: () => void;
    private reading?: AbortController;
    private opened?: HTMLElement;
    private lastModel?: Pick<AppContext["model"], "courseDates" | "appliedCalendar"> & { date: string; reason: string };

    connectedCallback() {
      const ctx = contexts.get(this.ownerDocument)!;
      this.render();
      this.unsubscribe = ctx.subscribe(() => this.render());
    }
    disconnectedCallback() { this.unsubscribe?.(); this.reading?.abort(); this.lastModel = undefined; }
    private render() {
      const model = contexts.get(this.ownerDocument)!.model, dates = model.courseDates;
      const date = model.clock.iso.slice(0, 10), reason = model.availability.deadlines.reason;
      if (this.lastModel?.date === date && this.lastModel.courseDates === dates && this.lastModel.appliedCalendar === model.appliedCalendar && this.lastModel.reason === reason) return;
      this.lastModel = { date, courseDates: dates, appliedCalendar: model.appliedCalendar, reason };
      this.reading?.abort(); this.opened = undefined;
      this.replaceChildren();
      const day = this.getAttribute("day");
      const monthDay = this.getAttribute("month-day");
      this.dataset.state = dates?.state === "ready" ? (dates.rows.length ? "ready" : "empty") : dates?.state ?? "unavailable";
      const note = (text: string) => {
        const span = this.ownerDocument.createElement("span");
        span.className = "lms-cd-note"; span.textContent = text; this.append(span);
      };
      if (dates?.state !== "ready" || !dates.rows.length) {
        if (day === null && monthDay === null) note(model.availability.deadlines.reason);
        return;
      }
      const today = Date.parse(date + "T00:00:00Z"), reopen = new Map<string, () => void>();
      if (day === null && monthDay === null && dates.unreadCourses) note("일부 과목의 본문을 읽지 못했어요");
      for (const row of dates.rows) {
        const c = row.candidate;
        // An applied event already supplies this exact candidate in the calendar. Other views keep their source list.
        if ((this.hasAttribute("calendar") || day !== null || monthDay !== null) && model.appliedCalendar?.events.some(event =>
          event.courseKey === row.courseKey && event.source.artifactId === row.artifactId && event.source.revisionId === row.revisionId &&
          event.candidate.span.start === c.span.start && event.candidate.span.end === c.span.end)) continue;
        const offset = c.date ? (Date.parse(c.date + "T00:00:00Z") - today) / 86400000 : NaN;
        if (day !== null && (c.status !== "resolved" || offset !== Number(day) - model.clock.dayIndex)) continue;
        if (monthDay !== null && (c.status !== "resolved" ||
          c.date !== model.clock.iso.slice(0, 8) + monthDay.padStart(2, "0"))) continue;
        const box = this.ownerDocument.createElement("div");
        box.className = "lms-cd-item";
        const button = this.ownerDocument.createElement("button");
        button.type = "button"; button.className = "lms-cd-open";
        const count = Number.isFinite(offset) ? (offset === 0 ? "D-day" : offset > 0 ? "D-" + offset : "D+" + -offset) : "";
        const course = model.courses.find(x => x.id === row.courseKey)?.name;
        button.textContent = ["◇ 후보 · 확인 전", count, course, row.title, c.text].filter(Boolean).join(" · ");
        const excerpt = this.ownerDocument.createElement("div");
        excerpt.className = "lms-cd-excerpt";
        excerpt.setAttribute("aria-live", "polite");
        const key = [row.artifactId, row.revisionId, c.span.start, c.span.end].join("|");
        reopen.set(key, () => void this.open(row, excerpt));
        button.addEventListener("click", () => { rememberExcerpt(this, key); void this.open(row, excerpt); });
        box.append(button, excerpt); this.append(box);
      }
      // A re-render (or this view being rebuilt) keeps the excerpt the student opened, while its candidate is still listed.
      reopen.get(openedExcerpt(this) ?? "")?.();
    }
    private async open(row: CourseDate, host: HTMLElement) {
      this.reading?.abort();
      this.opened?.replaceChildren(); this.opened = host;
      const read = this.reading = new AbortController();
      host.textContent = "원문을 확인하고 있어요";
      try {
        const { before, match, after } = await readDateExcerpt(row, read.signal);
        if (read.signal.aborted || !host.isConnected) return;
        const mark = this.ownerDocument.createElement("mark");
        mark.textContent = match;
        host.replaceChildren(before, mark, after);
      } catch {
        if (!read.signal.aborted && host.isConnected) host.textContent = "현재 원문을 열 수 없어요";
      }
    }
  }
  customElements.define("lms-course-dates", CourseDateList);
}
