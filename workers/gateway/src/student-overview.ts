import { z } from "zod";
import { browserRefSchema } from "../../../packages/contracts/src/browser.js";
import { academicTermSchema, clockTimeSchema as clockTime, periodTableRefSchema, studentCourseIdSchema } from "../../../packages/contracts/src/timetable.js";
import { AuthorityChanged } from "../../../packages/core/src/action-gateway.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";

const courseSchema = z.strictObject({
  id: studentCourseIdSchema,
  name: z.string().trim().min(1).max(300),
  schedule: z.string().trim().min(1).max(300).nullable(),
  room: z.string().trim().min(1).max(160).nullable(),
  meetings: z.array(z.strictObject({
    dayOfWeek: z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]),
    periodText: z.string().min(1).max(300),
    room: z.string().min(1).max(160).nullable(),
    // Clock times exist only together, from a published period table (see readySchema).
    start: clockTime.nullable(), end: clockTime.nullable(),
  }).refine(m => (m.start === null) === (m.end === null) && (m.start === null || m.start < m.end!)))
    .max(300).optional(),
});
const ownerFields = { tenantId: browserRefSchema, userId: browserRefSchema };
const readySchema = z.strictObject({
  ...ownerFields,
  status: z.literal("ready"),
  courses: z.array(courseSchema).max(200),
  updatedAt: z.iso.datetime({ offset: true }).nullable(),
  // Overviews stored before the period table existed carry no reference; they stay valid with unknown times.
  periodTable: periodTableRefSchema.optional(),
  // DP04.29: the term this timetable is for (the collector's ACTIVE_TERM); absent from a collector deployed before it.
  term: academicTermSchema.optional(),
}).refine(overview => overview.periodTable?.status === "published"
  || overview.courses.every(course => (course.meetings ?? []).every(m => m.start === null)),
"a clock time needs a published period table");
const disconnectedSchema = z.strictObject({
  ...ownerFields,
  // "reauth_required" is reserved (#820): nothing produces it here; school-session
  // expiry travels as the collection fault, so the stored timetable stays visible.
  status: z.enum(["disconnected", "reauth_required"]),
  courses: z.tuple([]),
  updatedAt: z.null(),
});
export const readbackSchema = z.union([readySchema, disconnectedSchema]);

export type StudentOverview = Omit<z.infer<typeof readySchema>, "tenantId" | "userId">
  | Omit<z.infer<typeof disconnectedSchema>, "tenantId" | "userId">
  | { status: "awaiting_collection"; courses: []; updatedAt: null };
export type ScopedStudentOverview = z.infer<typeof readbackSchema>;
export interface GatewayEnv extends BrowserAuthEnv {
  /** Private, server-owned scoped projection. Null indicates no LMS connection or readback yet. */
  STUDENT_OVERVIEW?: { readOverview(tenantId: string, userId: string): Promise<unknown> };
}

function json(body: { status: string }, httpStatus = 200): Response {
  return Response.json(body, { status: httpStatus, headers: {
    "cache-control": "private, no-store",
    "vary": "Cookie",
    "x-content-type-options": "nosniff",
  } });
}
export async function handleStudentOverview(request: Request, env: GatewayEnv): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  // Same-origin GET clients need not send an Origin header.
  if (url.protocol !== "https:" || (origin !== null && origin !== url.origin)
    || (site !== null && site !== "same-origin" && site !== "none"))
    return json({ status: "forbidden" }, 403);
  if (url.search !== "" || request.body !== null) return json({ status: "bad_request" }, 400);
  const { APP_SESSIONS, STUDENT_OVERVIEW } = env;
  if (!APP_SESSIONS) return json({ status: "unavailable" }, 503);
  const token = sessionCookie(request);
  if (!token) return json({ status: "sign_in_required" }, 401);
  try {
    const session = await readAppSession(token, APP_SESSIONS);
    if (!session) return json({ status: "sign_in_required" }, 401);
    if (!session.enabledCapabilities.includes("read-source")) return json({ status: "forbidden" }, 403);
    // The read-model source is bound separately from the session store;
    // a verified session still gets the truthful unavailable state,
    // never fixture data dressed as a timetable.
    if (!STUDENT_OVERVIEW) return json({ status: "unavailable" }, 503);
    const raw = await STUDENT_OVERVIEW.readOverview(session.tenantId, session.userId);
    const current = await readAppSession(token, APP_SESSIONS);
    if (!current || current.tenantId !== session.tenantId || current.userId !== session.userId
      || !current.enabledCapabilities.includes("read-source") || current.studentMemoryVerified !== session.studentMemoryVerified)
      return json({ status: "forbidden" }, 403);
    if (raw === null) {
      const absent: StudentOverview = {
        status: session.studentMemoryVerified ? "awaiting_collection" : "disconnected",
        courses: [], updatedAt: null,
      };
      return json(absent);
    }
    const parsed = readbackSchema.safeParse(raw);
    if (!parsed.success || parsed.data.tenantId !== session.tenantId || parsed.data.userId !== session.userId)
      return json({ status: "unavailable" }, 503);
    const { status, courses, updatedAt } = parsed.data;
    const periodTable = parsed.data.status === "ready" ? parsed.data.periodTable : undefined;
    const term = parsed.data.status === "ready" ? parsed.data.term : undefined;
    const overview = { status, courses, updatedAt, ...(periodTable ? { periodTable } : {}), ...(term ? { term } : {}) };
    return json(overview);
  } catch (error) {
    return error instanceof AuthorityChanged ? json({ status: "forbidden" }, 403) : json({ status: "unavailable" }, 503);
  }
}
