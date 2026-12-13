import { z } from "zod";
import { dateCandidateSchema } from "../../../../packages/contracts/src/student-source-detail.js";
import { studentLectureNoticesPageSchema, type StudentLectureNoticesPage } from "../../../../packages/contracts/src/student-lecture-notices.js";

const ref = z.object({ artifactId: z.string().min(1), revisionId: z.string().min(1) });
// DP04.34: the student's decision on a proposed event, as the gateway reads it back beside the event.
const decision = z.object({ decision: z.enum(["confirmed", "dismissed", "none"]), date: z.string().nullable(), time: z.string().nullable(),
  open: z.array(z.string()) });
const event = z.object({
  eventKey: z.string().min(1), courseKey: z.string().min(1), status: z.enum(["confirmed", "proposed", "cancelled"]),
  date: z.string().nullable(), time: z.string().nullable(), periodStart: z.string().nullable(), reason: z.string().nullable(),
  source: ref, candidate: dateCandidateSchema,
  ref: ref.nullable().optional(), decision: decision.nullable().optional(), decisionStale: z.boolean().optional(),
  // U118: the decision revision this row shows (null for none); a press names it, so a stale tab cannot replace a newer one.
  decisionRevision: z.string().min(1).nullable().optional(),
  // U57: the school deleted this event's item. Only a confirmed event arrives so; it stays for the student to review.
  removed: z.literal(true).optional(),
});
// U118: the gateway's 409 when the decision changed since the row was shown.
const changedSchema = z.object({ status: z.literal("changed"), decision: decision.nullable(), decisionRevision: z.string().min(1).nullable() });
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
  /** DP04.34: a decision being saved, or why the last one was not, by eventKey. DP04.46: "saved" is a save whose answer
   *  never came, found stored when the event was read again. */
  deciding?: Readonly<Record<string, { state: "pending" | "failed" | "saved"; note: string }>>;
}
export type CalendarDecisionAction = "confirm" | "dismiss" | "undo";
/** DP04.46: no calendar request waits longer than this; a stalled network ends in a named state, never a spinner. */
export const CALENDAR_TIMEOUT_MS = 10_000;
const MAX_RECHECK_PAGES = 8;
const timed = (signal?: AbortSignal) => signal ? AbortSignal.any([signal, AbortSignal.timeout(CALENDAR_TIMEOUT_MS)]) : AbortSignal.timeout(CALENDAR_TIMEOUT_MS);
/** Whether the event, as read back, carries the decision the student pressed. */
function holds(row: AppliedEvent, action: CalendarDecisionAction, date?: string) {
  const mine = row.decisionStale ? undefined : row.decision ?? undefined;
  if (action === "undo") return !mine || mine.decision === "none";
  if (action === "dismiss") return mine?.decision === "dismissed";
  return mine?.decision === "confirmed" && (!date || mine.date === date);
}
export function appliedCalendar(emit: () => void, send: typeof fetch = fetch) {
  let page: CalendarPage | undefined;
  let read: AbortController | undefined;
  let epoch = 0; // DP04.46: a decision that answers after clear() (account change, sign-out) is dropped
  const cursors = new Set<string>();
  const comparisonCursors = new Set<string>();
  let comparisonPages = 0;
  function clear() {
    epoch++; read?.abort(); read = undefined; cursors.clear(); comparisonCursors.clear(); comparisonPages = 0; page = undefined;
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
        headers: { "content-type": "application/json" }, signal: timed(request.signal),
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
  /** DP04.34: one confirm, dismiss or undo on the revision the student was shown. A press while one is pending for the
   *  same event is ignored, so it is never applied twice; the request key is fixed per press. */
  async function decide(eventKey: string, action: CalendarDecisionAction, date?: string) {
    const row = page?.events.find(e => e.eventKey === eventKey);
    if (!page || !row?.ref || page.deciding?.[eventKey]?.state === "pending") return;
    const mine = epoch;
    const mark = (state: "pending" | "failed" | "saved", note: string) => {
      if (page && mine === epoch) page = { ...page, deciding: { ...page.deciding, [eventKey]: { state, note } } };
      emit();
    };
    mark("pending", "저장하는 중이에요");
    try {
      const response = await send("/api/student/calendar", { method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "content-type": "application/json" }, signal: timed(),
        body: JSON.stringify({ action, requestId: crypto.randomUUID(), event: row.ref, decisionBase: row.decisionRevision ?? null,
          ...(date ? { date } : {}) }) });
      // The event moved: nothing was stored. Read the calendar again and keep saying why on the re-read row.
      if (response.status === 409) {
        // U118: another tab or device decided this event first. Nothing was stored; show what stands now and say so.
        const changed = changedSchema.safeParse(await response.clone().json().catch(() => null));
        if (changed.success) {
          if (!page || mine !== epoch) return;
          const { decision: now, decisionRevision } = changed.data;
          page = { ...page, events: page.events.map(e => e.eventKey !== eventKey ? e
            : { ...e, decision: now && now.decision !== "none" ? now : null, decisionStale: false, decisionRevision }) };
          mark("failed", "다른 창에서 이 일정을 먼저 정했어요 · 지금 상태로 다시 보여 드려요"); return;
        }
        await load(); mark("failed", "원문이 바뀌어서 저장하지 않았어요 · 바뀐 일정을 다시 읽었어요"); return; }
      if (response.status === 422) { mark("failed", "이 일정은 그렇게 저장할 수 없어요"); return; }
      if (!response.ok) throw Error("decision not saved");
      const answer = (await response.json()) as { decision: unknown; decisionRevision?: unknown };
      const saved = decision.parse(answer.decision);
      const decisionRevision = typeof answer.decisionRevision === "string" ? answer.decisionRevision : null;
      if (!page || mine !== epoch) return;
      const { [eventKey]: _done, ...rest } = page.deciding ?? {};
      page = { ...page, deciding: rest, events: page.events.map(e => e.eventKey !== eventKey ? e
        : { ...e, decision: saved.decision === "none" ? null : saved, decisionStale: false, decisionRevision }) };
      emit();
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "TimeoutError")) { mark("failed", "저장하지 못했어요 · 다시 눌러 주세요"); return; }
      // DP04.46: no answer. The request may or may not have been stored, so read the event again and say which.
      const now = await recheck(eventKey);
      if (!page || mine !== epoch) return;
      if (!now) { mark("failed", "응답이 늦어 저장됐는지 확인하지 못했어요 · 일정 새로고침으로 확인해 주세요"); return; }
      page = { ...page, events: page.events.map(e => e.eventKey === eventKey ? now : e) };
      if (holds(now, action, date)) mark("saved", "응답이 늦어 다시 읽었어요 · 저장됐어요");
      else mark("failed", "응답이 늦어 다시 읽었어요 · 저장되지 않았어요 · 다시 눌러 주세요");
    }
  }
  /** DP04.46: the event as the gateway reads it now, from at most MAX_RECHECK_PAGES list pages, each bounded by the
   *  timeout. The calendar on screen is left as it is: a re-read that fails or stalls returns undefined. */
  async function recheck(eventKey: string): Promise<AppliedEvent | undefined> {
    const seen = new Set<string>();
    let cursor: string | null = null;
    try {
      do {
        const response = await send("/api/student/calendar", { method: "POST", credentials: "same-origin", cache: "no-store",
          headers: { "content-type": "application/json" }, signal: timed(),
          body: JSON.stringify({ action: "list", requestId: crypto.randomUUID(), ...(cursor ? { cursor } : {}) }) });
        if (!response.ok) return undefined;
        const next = pageSchema.parse(await response.json());
        const found = next.events.find(e => e.eventKey === eventKey);
        if (found) return found;
        cursor = next.cursor;
        if (cursor && seen.has(cursor)) return undefined;
        if (cursor) seen.add(cursor);
      } while (cursor && seen.size < MAX_RECHECK_PAGES);
    } catch { /* stalled or failed: unknown */ }
    return undefined;
  }
  return { get page() { return page; }, clear, load, decide };
}
