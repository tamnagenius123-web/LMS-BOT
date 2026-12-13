import { z } from "zod";
import { dateCandidateSchema } from "../../../../packages/contracts/src/student-source-detail.js";
import { studentLectureNoticesPageSchema, type StudentLectureNoticesPage } from "../../../../packages/contracts/src/student-lecture-notices.js";

const ref = z.object({ artifactId: z.string().min(1), revisionId: z.string().min(1) });
const event = z.object({
  eventKey: z.string().min(1), courseKey: z.string().min(1), status: z.enum(["confirmed", "proposed", "cancelled"]),
  date: z.string().nullable(), time: z.string().nullable(), periodStart: z.string().nullable(), reason: z.string().nullable(),
  source: ref, candidate: dateCandidateSchema,
});
const pageSchema = z.object({ events: z.array(event), pending: z.boolean(), cursor: z.string().min(1).nullable(),
  lectureComparisons: studentLectureNoticesPageSchema.optional() });
export type AppliedEvent = z.infer<typeof event>;
export interface CalendarPage {
  state: "loading" | "ready" | "unavailable";
  events: readonly AppliedEvent[];
  cursor: string | null;
  pending: boolean;
  lectureComparisons?: StudentLectureNoticesPage;
  comparisonLoading?: boolean;
  comparisonCapped?: boolean;
}
export function appliedCalendar(emit: () => void, send: typeof fetch = fetch) {
  let page: CalendarPage | undefined;
  let read: AbortController | undefined;
  const cursors = new Set<string>();
  const comparisonCursors = new Set<string>();
  let comparisonPages = 0;
  function clear() {
    read?.abort(); read = undefined; cursors.clear(); comparisonCursors.clear(); comparisonPages = 0; page = undefined;
  }
  async function load(append: boolean | "comparisons" = false) {
    const comparisonOnly = append === "comparisons", prior = page;
    if (read || (comparisonOnly ? !prior?.lectureComparisons?.cursor || prior.comparisonCapped : append && !prior?.cursor)) return;
    const cursor = append === true ? prior?.cursor : undefined;
    const comparisonCursor = comparisonOnly ? prior?.lectureComparisons?.cursor : undefined;
    const before = append ? prior?.events ?? [] : [];
    if (!append) { cursors.clear(); comparisonCursors.clear(); comparisonPages = 0; }
    const request = read = new AbortController();
    page = { state: "loading", events: before, pending: !!append && !!prior?.pending, cursor: comparisonOnly ? prior?.cursor ?? null : null,
      ...(append && { lectureComparisons: prior?.lectureComparisons }), comparisonLoading: comparisonOnly };
    emit();
    let revoked = false;
    try {
      const response = await send("/api/student/calendar", { method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "content-type": "application/json" }, signal: request.signal,
        body: JSON.stringify({ action: "list", requestId: crypto.randomUUID(), ...(cursor ? { cursor } : {}),
          ...(comparisonCursor ? { comparisonCursor } : {}) }) });
      if (!response.ok) { revoked = [401, 403, 409].includes(response.status); throw Error("Calendar unavailable"); }
      const next = pageSchema.parse(await response.json());
      if (request.signal.aborted) return;
      const comparisons = next.lectureComparisons;
      if (comparisons && new Set(comparisons.items.map(row => row.id)).size !== comparisons.items.length) throw Error("Duplicate comparison identity");
      if (comparisonOnly) {
        if (!comparisons || (comparisons.cursor && comparisonCursors.has(comparisons.cursor))) throw Error("Comparison cursor repeated");
        if (comparisons.cursor) comparisonCursors.add(comparisons.cursor);
        comparisonPages++;
        const rows = new Map(prior?.lectureComparisons?.items.map(row => [row.id, row]) ?? []);
        for (const row of comparisons.items) rows.set(row.id, row);
        page = { ...prior!, state: "ready", comparisonLoading: false,
          lectureComparisons: { ...comparisons, items: comparisons.state === "ready" ? [...rows.values()] : [] },
          comparisonCapped: comparisonPages >= 8 && !!comparisons.cursor };
      } else {
        if (next.cursor && cursors.has(next.cursor)) throw Error("Calendar cursor repeated");
        if (next.cursor) cursors.add(next.cursor);
        const rows = new Map(before.map(row => [row.eventKey, row]));
        for (const row of next.events) rows.set(row.eventKey, row);
        if (!append) { comparisonPages = 1; if (comparisons?.cursor) comparisonCursors.add(comparisons.cursor); }
        const keptComparisons = append ? prior?.lectureComparisons : comparisons;
        page = { state: "ready", events: [...rows.values()], pending: next.pending, cursor: next.cursor,
          ...(keptComparisons && { lectureComparisons: keptComparisons }), ...(append && prior?.comparisonCapped && { comparisonCapped: true }) };
      }
    } catch {
      if (!request.signal.aborted) page = comparisonOnly && !revoked && prior ? { ...prior, state: "ready", comparisonLoading: false,
        lectureComparisons: { state: "unavailable", items: [], cursor: null } }
        : { state: "unavailable", events: [], cursor: null, pending: false };
    } finally {
      if (read === request) { read = undefined; emit(); }
    }
  }
  return { get page() { return page; }, clear, load };
}
