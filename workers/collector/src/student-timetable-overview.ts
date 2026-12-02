import type { Weekday } from "../../../packages/contracts/src/timetable.js";
import type { TimetableStore } from "./timetable.js";

const weekdays: Record<Weekday, string> = {
  mon: "월", tue: "화", wed: "수", thu: "목", fri: "금", sat: "토", sun: "일",
};

/** Project the committed read model without exposing source captures or bindings.
 * The composition root supplies the active term. The gateway supplies verified identity.
 */
export function timetableOverviewPort(store: Pick<TimetableStore, "read">, term: string) {
  if (!term.trim()) throw new Error("An active academic term is required");
  return {
    async readOverview(tenantId: string, userId: string) {
      const result = await store.read({ tenantId, userId, term });
      if (result.status === "absent") return null;
      return {
        // The committed content timestamp, not the latest collection attempt.
        tenantId, userId, status: "ready" as const, updatedAt: result.observedAt,
        courses: result.timetable.courses.map(course => ({
          id: course.courseKey,
          name: course.title,
          schedule: course.meetings.map(m => weekdays[m.dayOfWeek] + " " + m.periodText).join(" · ") || null,
          room: [...new Set(course.meetings.map(m => m.room).filter(r => r.trim()))].join(" · ") || null,
          meetings: course.meetings.map(m => ({
            dayOfWeek: m.dayOfWeek, periodText: m.periodText, room: m.room.trim() ? m.room : null,
            start: null, end: null,
          })),
        })),
      };
    },
  };
}
