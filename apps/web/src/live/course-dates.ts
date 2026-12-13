import { z } from "zod";
import { dateCandidateSchema } from "../../../../packages/contracts/src/student-source-detail.js";
import type { DateCandidate } from "../../../../packages/contracts/src/digest.js";

const detail = z.strictObject({ title: z.string(), body: z.string() });
// U52.1: a notice's stored class-cancellation span, quoted from its body (null when its classification is anything else)
const evidence = z.strictObject({ start: z.number().int().nonnegative(), end: z.number().int().positive(), text: z.string().min(1) });
const source = z.strictObject({ artifactId: z.string(), revisionId: z.string(), title: z.string(),
  kind: z.enum(["notice", "assignment"]), dates: z.array(dateCandidateSchema),
  // U54: accepted so the page still parses; the calendar list does not draw the 'LMS 마감' candidate yet.
  lmsDeadline: z.strictObject({ label: z.literal("LMS 마감"), dueAt: z.string(), date: z.string(), time: z.string() }).optional(),
  cancellation: evidence.nullable().optional() });
const page = z.strictObject({ sources: z.array(source), cursor: z.string().min(1).nullable() });
export interface CourseDate extends Omit<z.infer<typeof source>, "dates"> { courseKey: string; candidate: DateCandidate }
/** A stored notice whose body cancels a class (its class-cancellation span), whichever round stored it. */
export interface CourseCancellation { courseKey: string; artifactId: string; revisionId: string; title: string; evidence: z.infer<typeof evidence> }
interface CourseDateResult { rows: CourseDate[]; unreadCourses: number; cancellations?: CourseCancellation[] }
export type CourseDates = { state: "loading" | "unavailable" } | ({ state: "ready" } & CourseDateResult);
export function courseDateDays(dates: CourseDates | undefined, clock: string): Set<number> {
  const days = new Set<number>();
  const month = clock.slice(0, 7) + "-";
  if (dates?.state === "ready") for (const { candidate } of dates.rows) {
    if (candidate.status === "resolved" && candidate.date?.startsWith(month)) days.add(Number(candidate.date.slice(8, 10)));
  }
  return days;
}
class CourseReadError extends Error { constructor(readonly status: number) { super("Course source unavailable"); } }

async function read(command: object, signal: AbortSignal, send: typeof fetch): Promise<unknown> {
  signal.throwIfAborted();
  const response = await send("/api/student/course-notices", { method: "POST", credentials: "same-origin", cache: "no-store",
    headers: { "content-type": "application/json" }, signal, body: JSON.stringify({ ...command, requestId: crypto.randomUUID() }) });
  if (!response.ok) throw new CourseReadError(response.status);
  return response.json();
}

const MAX_COURSE_PAGES = 32, MAX_OVERVIEW_PAGES = 200;
async function readCourse(courseKey: string, signal: AbortSignal, send: typeof fetch, budget: { remaining: number }) {
  const rows: CourseDate[] = [], cancellations: CourseCancellation[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    if (seen.size >= MAX_COURSE_PAGES || budget.remaining === 0) return { rows, cancellations, complete: false };
    budget.remaining--;
    const result = page.parse(await read({ action: "dates", courseKey, cursor }, signal, send));
    for (const { dates, cancellation, lmsDeadline: _deadline, ...original } of result.sources) {
      for (const candidate of dates) rows.push({ ...original, courseKey, candidate });
      if (cancellation) cancellations.push({ courseKey, artifactId: original.artifactId, revisionId: original.revisionId, title: original.title, evidence: cancellation });
    }
    cursor = result.cursor ?? undefined;
    if (cursor && seen.has(cursor)) throw new Error("Course date pagination did not advance");
    if (cursor) seen.add(cursor);
  } while (cursor);
  return { rows, cancellations, complete: true };
}

/** DP04.25: courses are independent, so they are read concurrently, at most COURSE_READ_CONCURRENCY at once (pages within
 *  a course stay sequential: each needs the previous cursor). The result does not depend on answer order: rows keep
 *  course order, then page order. The shared page budget is taken synchronously before every read, so it is never
 *  exceeded; when it runs out, which courses are left incomplete can depend on timing, and each is counted as unread.
 *  A refused (404/409) course is counted without hiding the others; any other failure, or the caller's abort (account
 *  change, sign-out), aborts every read still in flight. */
export const COURSE_READ_CONCURRENCY = 3;
export async function loadCourseDates(courses: readonly string[], signal: AbortSignal, send: typeof fetch = fetch): Promise<CourseDateResult> {
  const budget = { remaining: MAX_OVERVIEW_PAGES };
  const local = new AbortController(), forward = () => local.abort(signal.reason);
  if (signal.aborted) forward(); else signal.addEventListener("abort", forward, { once: true });
  // One slot per course, in course order; null marks a course the gateway refused.
  const results: ({ rows: CourseDate[]; cancellations: CourseCancellation[]; complete: boolean } | null)[] = new Array(courses.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (next < courses.length) {
      const index = next++;
      try { results[index] = await readCourse(courses[index]!, local.signal, send, budget); }
      catch (error) {
        // The enrolled timetable can include an unbound section. Discard its whole scan.
        if (error instanceof CourseReadError && (error.status === 404 || error.status === 409)) { results[index] = null; continue; }
        local.abort(error);
        throw error;
      }
    }
  }
  try { await Promise.all(Array.from({ length: Math.min(COURSE_READ_CONCURRENCY, courses.length) }, worker)); }
  finally { signal.removeEventListener("abort", forward); }
  const rows: CourseDate[] = [], cancellations: CourseCancellation[] = [];
  let unreadCourses = 0;
  for (const result of results) {
    if (!result || !result.complete) unreadCourses++;
    if (result) { rows.push(...result.rows); cancellations.push(...result.cancellations); }
  }
  return { rows, unreadCourses, cancellations };
}

export async function readDateExcerpt(row: Pick<CourseDate, "courseKey" | "artifactId" | "revisionId" | "candidate">, signal: AbortSignal, send: typeof fetch = fetch) {
  const { courseKey, artifactId, revisionId, candidate } = row;
  const { body } = detail.parse(await read({ action: "date-source", courseKey, artifactId, revisionId }, signal, send));
  const { start, end } = candidate.span;
  if (start >= end || end > body.length || body.slice(start, end) !== candidate.text) throw new Error("Source span changed");
  return { before: body.slice(Math.max(0, start - 140), start), match: candidate.text, after: body.slice(end, end + 140) };
}
