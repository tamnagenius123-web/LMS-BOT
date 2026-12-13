import type { CalendarDecisionData, CalendarEventData } from "../../contracts/src/digest.js";

// U82: the event a student's decision makes effective, for every reader that acts on a date (reminders, the Google
// export, the removed-item gate). It reads the decision head the calendar list already serves beside each event
// (DP04.34 `heads`, as U57 reads it): `decision` is null there when absent or undone, and `decisionStale` marks one
// made on an older revision. The stored event and the school's text are never rewritten; this only derives.
export interface CalendarDecisionHead { decision: CalendarDecisionData | null; decisionStale?: boolean }

/** null: the student dismissed it (no reminder, no export). A student-confirmed proposal: confirmed at the student's
 *  date and time, labelled `decidedBy` with what the school said. Anything else: the event as it is. */
export function decidedEvent<E extends CalendarEventData>(event: E, head: CalendarDecisionHead | null | undefined): E | null {
  const decision = head && !head.decisionStale ? head.decision : null;
  if (!decision || event.status !== "proposed" || decision.eventKey !== event.eventKey) return event;
  if (decision.decision === "dismissed") return null;
  if (decision.decision !== "confirmed" || decision.date === null) return event;
  return { ...event, status: "confirmed", reason: null, date: decision.date, time: decision.time,
    decidedBy: { by: "student", event: decision.event, open: decision.open,
      school: { status: event.status, reason: event.reason, date: event.date, time: event.time } } };
}
