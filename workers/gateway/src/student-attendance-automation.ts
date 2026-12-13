import { z } from "zod";
import type { AttendanceAutomationCourse, AttendanceAutomationList, AttendanceOptInChange }
  from "../../../packages/contracts/src/attendance.js";
import { browserRefSchema } from "../../../packages/contracts/src/browser.js";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import { timetableCourseKeySchema, timetableTermFromKey } from "../../../packages/contracts/src/timetable.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { r2ObjectStore, type R2BucketLike } from "../../collector/src/r2-object-store.js";
import { AttendanceAutomationStore, termEndOf, type AttendanceOwner } from "./attendance-automation-store.js";
import { readAppSession, sessionCookie } from "./browser-auth.js";
import { mayManageOwnStudentMemory } from "./student-connection.js";
import { readbackSchema, type GatewayEnv as OverviewEnv } from "./student-overview.js";

// U34.1: POST /api/student/attendance-automation — the student lists, grants and revokes their own attendance opt-ins
// and reads the attempt history. Same-origin, verified student session only. A grant needs the course in the current
// overview; a revoke never does, so a standing opt-in can always be withdrawn. Nothing here dispatches an attempt.
const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("list"), requestId: browserRefSchema }),
  z.strictObject({ action: z.enum(["grant", "revoke"]), requestId: browserRefSchema, courseId: timetableCourseKeySchema }),
]);
type Command = z.infer<typeof command>;
const reply = (status: number, body: unknown = {}) => Response.json(body, { status, headers: {
  "cache-control": "private, no-store", vary: "Cookie", "x-content-type-options": "nosniff",
} });
class Refused extends Error { constructor(readonly status: number) { super(); } }
const eligible = (courseId: string) => { const term = timetableTermFromKey(courseId); return term !== null && termEndOf(term) !== null; };

async function readCommand(request: Request): Promise<Command> {
  const text = await request.text();
  if (text.length > 4096) throw new Refused(413);
  try { return command.parse(JSON.parse(text)); } catch { throw new Refused(400); }
}

export async function handleAttendanceAutomation(request: Request, env: OverviewEnv, bucket?: R2BucketLike, audit?: AuditPort,
  now: () => string = () => new Date().toISOString()): Promise<Response> {
  const url = new URL(request.url);
  if (request.method !== "POST") return reply(405);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin) return reply(403);
  if (url.search) return reply(400);
  const token = sessionCookie(request);
  if (!token) return reply(401);
  const { APP_SESSIONS: sessions, STUDENT_OVERVIEW: overview } = env;
  if (!sessions) return reply(503);
  try {
    const auth = await readAppSession(token, sessions);
    if (!auth) return reply(401);
    if (!mayManageOwnStudentMemory(auth) || !auth.enabledCapabilities.includes("read-source")) return reply(403);
    const intent = await readCommand(request);
    if (!bucket || !audit || !overview) return reply(503);
    const owner: AttendanceOwner = { tenantId: auth.tenantId, userId: auth.userId };
    const store = new AttendanceAutomationStore(new VaultStore(r2ObjectStore(bucket)), now);
    // Re-read the session and the overview: the courses the student holds now, or null when none are readable.
    const authorize = async () => {
      const current = await readAppSession(token, sessions);
      if (!current || current.tenantId !== owner.tenantId || current.userId !== owner.userId
        || !mayManageOwnStudentMemory(current) || !current.enabledCapabilities.includes("read-source")) throw new AuthorityChanged();
      const raw = await overview.readOverview(owner.tenantId, owner.userId);
      if (raw === null) return null;
      const readback = readbackSchema.safeParse(raw);
      if (!readback.success || readback.data.tenantId !== owner.tenantId || readback.data.userId !== owner.userId) throw new Refused(503);
      return readback.data.status === "ready" ? readback.data.courses : null;
    };
    const actionId = "student.attendance-automation." + intent.action;
    const input = await hashValue(intent);
    const auditActor = await hashValue(["attendance-automation-actor", owner.tenantId, owner.userId]);
    let body: AttendanceAutomationList | AttendanceOptInChange | undefined;
    // Only the intent digest and the status reach the audit store; the ledger stays in the student's vault tenant.
    const result = await dispatchAction({ ...auth, userId: auditActor }, { actionId, pluginId: "attendance-automation",
      tenantId: owner.tenantId, resourceRefs: [], requestId: "attendance-automation:" + await hashValue([owner.userId, intent.requestId]), input }, {
      id: actionId, capabilities: ["read-source"], manifest: { id: "attendance-automation", version: "1", contractVersion: "1",
        inputs: ["AttendanceAutomationIntentDigest"], outputs: ["Status"], capabilities: ["read-source"], stages: {} },
      inputTenant: () => owner.tenantId, inputUser: () => auditActor, validateInput: (value): value is string => value === input,
      nonReplayable: true, execute: async () => {
        try {
          const courses = await authorize();
          if (intent.action === "list") body = { courses: await listCourses(store, owner, courses ?? []) };
          else if (intent.action === "revoke") body = await store.revoke(owner, intent.courseId);
          else {
            if (!courses?.some(course => course.id === intent.courseId)) return 404;
            if (!eligible(intent.courseId)) return 422;
            body = await store.grant(owner, intent.courseId);
          }
          return 200;
        } catch (error) {
          if (error instanceof Refused) return error.status;
          if (error instanceof Error && /term has ended|no known end/.test(error.message)) return 422;
          if (error instanceof Error && /changed concurrently/.test(error.message)) return 409;
          throw error;
        }
      },
    }, audit, now);
    if (!result.ok) return reply(result.code === "request_conflict" ? 409 : result.code === "permission_denied" ? 403 : 503);
    if (result.value !== 200 || !body) return reply(result.value);
    return reply(200, body);
  } catch (error) { return reply(error instanceof Refused ? error.status : error instanceof AuthorityChanged ? 403 : 503); }
}

// Every overview course, plus any stored opt-in whose course is no longer in the overview, in overview order.
async function listCourses(store: AttendanceAutomationStore, owner: AttendanceOwner,
  courses: readonly { id: string; name: string }[]): Promise<AttendanceAutomationCourse[]> {
  const stored = new Map((await store.listOptIns(owner)).map(optIn => [optIn.courseKey, optIn]));
  const rows: AttendanceAutomationCourse[] = [];
  const add = async (courseId: string, name: string | null) => {
    const optIn = stored.get(courseId) ?? null;
    rows.push({ courseId, name, eligible: eligible(courseId), optIn,
      attempts: optIn ? await store.listAttempts(owner, courseId) : [] });
  };
  for (const course of courses) await add(course.id, course.name);
  for (const courseId of stored.keys()) if (!courses.some(course => course.id === courseId)) await add(courseId, null);
  return rows;
}
