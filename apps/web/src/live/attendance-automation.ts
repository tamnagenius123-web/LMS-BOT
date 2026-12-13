// U34.1: the student's attendance opt-ins and attempt history over POST /api/student/attendance-automation. Reads and
// changes only the student's own record; nothing here starts an attempt (the browser runtime does, once connected).
// A 401 on a grant or revoke the student pressed is DP04.27's expired state; the caller keeps the request id so the
// retry after signing in is the same request, never a second one.
import { z } from "zod";
import type { AttendanceAutomationCourse, AttendanceOptIn } from "../../../../packages/contracts/src/attendance.js";

const text = z.string().max(512);
const optIn = z.object({ courseKey: text, term: text, action: z.literal("online-attendance"), version: z.number().int().positive(),
  grantedAt: text, expiresAt: text, revokedAt: text.nullable() });
const status = z.object({ state: z.enum(["attended", "not-attended", "unconfirmed"]), marker: text.nullable(), observedAt: text,
  evidence: z.object({ week: text.nullable(), lesson: text.nullable() }) });
const attempt = z.object({ attemptKey: text, item: z.object({ week: text, lesson: text }), optInVersion: z.number().int().positive(),
  state: z.enum(["planned", "dispatched", "unknown", "reconciled"]), postAction: status.nullable(), createdAt: text, updatedAt: text });
const list = z.object({ courses: z.array(z.object({ courseId: text, name: text.nullable(), eligible: z.boolean(), optIn: optIn.nullable(),
  attempts: z.array(attempt).max(200) })).max(200) });
const change = z.object({ optIn: optIn.nullable(), changed: z.boolean() });

export type AttendanceRead = { status: "ready"; courses: AttendanceAutomationCourse[] }
  | { status: "signed-out" | "forbidden" | "unavailable" };
export type AttendanceChange = { status: "ready"; optIn: AttendanceOptIn | null }
  | { status: "expired" | "forbidden" | "not-allowed" | "unavailable" };

async function post(body: object, fetcher: typeof fetch): Promise<Response> {
  return fetcher("/api/student/attendance-automation", {
    method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: { accept: "application/json", "content-type": "application/json" }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
}

export async function loadAttendance(fetcher: typeof fetch = fetch): Promise<AttendanceRead> {
  try {
    const response = await post({ action: "list", requestId: crypto.randomUUID() }, fetcher);
    if (response.status === 401) return { status: "signed-out" };
    if (response.status === 403) return { status: "forbidden" };
    const parsed = response.ok ? list.safeParse(await response.json()) : null;
    return parsed?.success ? { status: "ready", courses: parsed.data.courses as AttendanceAutomationCourse[] } : { status: "unavailable" };
  } catch { return { status: "unavailable" }; }
}

export async function changeOptIn(action: "grant" | "revoke", courseId: string, requestId: string,
  fetcher: typeof fetch = fetch): Promise<AttendanceChange> {
  try {
    const response = await post({ action, courseId, requestId }, fetcher);
    if (response.status === 401) return { status: "expired" };
    if (response.status === 403) return { status: "forbidden" };
    if (response.status === 404 || response.status === 422) return { status: "not-allowed" };
    const parsed = response.ok ? change.safeParse(await response.json()) : null;
    return parsed?.success ? { status: "ready", optIn: parsed.data.optIn as AttendanceOptIn | null } : { status: "unavailable" };
  } catch { return { status: "unavailable" }; }
}

/** An opt-in in force at `now`: granted, not revoked, not past its term end. */
export const standing = (value: AttendanceOptIn | null, now = Date.now()): boolean =>
  !!value && value.revokedAt === null && Date.parse(value.grantedAt) <= now && now < Date.parse(value.expiresAt);
