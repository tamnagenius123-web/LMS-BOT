import { z } from "zod";
import { dateCandidateSchema } from "../../../../packages/contracts/src/student-source-detail.js";
import type { DateCandidate } from "../../../../packages/contracts/src/digest.js";

const detail = z.strictObject({ title: z.string(), body: z.string() });
const source = z.strictObject({ artifactId: z.string(), revisionId: z.string(), title: z.string(),
  kind: z.enum(["notice", "assignment"]), dates: z.array(dateCandidateSchema) });
const page = z.strictObject({ sources: z.array(source), cursor: z.string().min(1).nullable() });
export interface CourseDate extends Omit<z.infer<typeof source>, "dates"> { courseKey: string; candidate: DateCandidate }
interface CourseDateResult { rows: CourseDate[]; unreadCourses: number }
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
  const rows: CourseDate[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    if (seen.size >= MAX_COURSE_PAGES || budget.remaining === 0) return { rows, complete: false };
    budget.remaining--;
    const result = page.parse(await read({ action: "dates", courseKey, cursor }, signal, send));
    for (const { dates, ...original } of result.sources) {
      for (const candidate of dates) rows.push({ ...original, courseKey, candidate });
    }
    cursor = result.cursor ?? undefined;
    if (cursor && seen.has(cursor)) throw new Error("Course date pagination did not advance");
    if (cursor) seen.add(cursor);
  } while (cursor);
  return { rows, complete: true };
}

export async function loadCourseDates(courses: readonly string[], signal: AbortSignal, send: typeof fetch = fetch): Promise<CourseDateResult> {
  const rows: CourseDate[] = [];
  const budget = { remaining: MAX_OVERVIEW_PAGES };
  let unreadCourses = 0;
  for (const courseKey of courses) {
    try {
      const result = await readCourse(courseKey, signal, send, budget);
      for (const row of result.rows) rows.push(row);
      if (!result.complete) unreadCourses++;
    }
    catch (error) {
      // The enrolled timetable can include an unbound section. Discard its whole scan.
      if (!(error instanceof CourseReadError) || (error.status !== 404 && error.status !== 409)) throw error;
      unreadCourses++;
    }
  }
  return { rows, unreadCourses };
}

export async function readDateExcerpt(row: Pick<CourseDate, "courseKey" | "artifactId" | "revisionId" | "candidate">, signal: AbortSignal, send: typeof fetch = fetch) {
  const { courseKey, artifactId, revisionId, candidate } = row;
  const { body } = detail.parse(await read({ action: "date-source", courseKey, artifactId, revisionId }, signal, send));
  const { start, end } = candidate.span;
  if (start >= end || end > body.length || body.slice(start, end) !== candidate.text) throw new Error("Source span changed");
  return { before: body.slice(Math.max(0, start - 140), start), match: candidate.text, after: body.slice(end, end + 140) };
}
