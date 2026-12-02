import { z } from "zod";
import { dateCandidateSchema } from "../../../../packages/contracts/src/student-source-detail.js";

const ref = z.object({ artifactId: z.string().min(1), revisionId: z.string().min(1) });
const event = z.object({
  eventKey: z.string().min(1), courseKey: z.string().min(1), status: z.enum(["confirmed", "proposed", "cancelled"]),
  date: z.string().nullable(), time: z.string().nullable(), periodStart: z.string().nullable(), reason: z.string().nullable(),
  source: ref, candidate: dateCandidateSchema,
});
const pageSchema = z.object({ events: z.array(event), pending: z.boolean(), cursor: z.string().min(1).nullable() });
export type AppliedEvent = z.infer<typeof event>;
export interface CalendarPage {
  state: "loading" | "ready" | "unavailable";
  events: readonly AppliedEvent[];
  cursor: string | null;
  pending: boolean;
}
export function appliedCalendar(emit: () => void, send: typeof fetch = fetch) {
  let page: CalendarPage | undefined;
  let read: AbortController | undefined;
  const cursors = new Set<string>();
  function clear() {
    read?.abort(); read = undefined; cursors.clear(); page = undefined;
  }
  async function load(append = false) {
    if (read || (append && !page?.cursor)) return;
    const cursor = append ? page?.cursor : undefined;
    const before = append ? page?.events ?? [] : [];
    if (!append) cursors.clear();
    const request = read = new AbortController();
    page = { state: "loading", events: before, pending: append && !!page?.pending, cursor: null };
    emit();
    try {
      const response = await send("/api/student/calendar", { method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "content-type": "application/json" }, signal: request.signal,
        body: JSON.stringify({ action: "list", requestId: crypto.randomUUID(), ...(cursor ? { cursor } : {}) }) });
      if (!response.ok) throw Error("Calendar unavailable");
      const next = pageSchema.parse(await response.json());
      if (request.signal.aborted) return;
      if (next.cursor && cursors.has(next.cursor)) throw Error("Calendar cursor repeated");
      if (next.cursor) cursors.add(next.cursor);
      const rows = new Map(before.map(row => [row.eventKey, row]));
      for (const row of next.events) rows.set(row.eventKey, row);
      page = { state: "ready", events: [...rows.values()], pending: next.pending, cursor: next.cursor };
    } catch {
      if (!request.signal.aborted) page = { state: "unavailable", events: [], cursor: null, pending: false };
    } finally {
      if (read === request) { read = undefined; emit(); }
    }
  }
  return { get page() { return page; }, clear, load };
}
