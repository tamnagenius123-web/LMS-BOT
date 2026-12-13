import { courseNoteCommand } from "../../../packages/contracts/src/student-course-notes.js";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import { dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { CourseNotes, NoteConflict } from "../../../packages/vault/src/course-notes.js";
import { r2ObjectStore, type R2BucketLike } from "../../collector/src/r2-object-store.js";
import { readAppSession, sessionCookie, sessionDigest } from "./browser-auth.js";
import { mayManageOwnStudentMemory } from "./student-connection.js";
import { readbackSchema, type GatewayEnv as OverviewEnv } from "./student-overview.js";

const reply = (status: number, body: unknown = {}) => Response.json(body, { status, headers: {
  "cache-control": "private, no-store", vary: "Cookie", "x-content-type-options": "nosniff",
} });
class Unavailable extends Error { constructor(readonly status: number) { super(); } }

async function readCommand(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Unavailable(400);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      // Even fully JSON-escaped UTF-16 input fits this wire bound.
      if (bytes > 220_000) { void reader.cancel().catch(() => {}); throw new Unavailable(413); }
      text += decoder.decode(value, { stream: true });
    }
    return courseNoteCommand.parse(JSON.parse(text + decoder.decode()));
  } catch (error) {
    if (error instanceof Unavailable) throw error;
    throw new Unavailable(400);
  } finally { reader.releaseLock(); }
}

export async function handleCourseNotes(request: Request, env: OverviewEnv, bucket?: R2BucketLike, audit?: AuditPort) {
  const url = new URL(request.url);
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
    const { tenantId, userId } = auth;
    const context = await hashValue(["course-note-context", await sessionDigest(token), tenantId, userId, intent.courseId]);
    if (intent.context !== undefined && intent.context !== context) return reply(409);
    const authorize = async () => {
      const raw = await overview.readOverview(tenantId, userId);
      const current = await readAppSession(token, sessions);
      if (!current || current.tenantId !== tenantId || current.userId !== userId ||
        !mayManageOwnStudentMemory(current) || !current.enabledCapabilities.includes("read-source")) throw new Unavailable(403);
      if (raw === null) throw new Unavailable(404);
      const readback = readbackSchema.safeParse(raw);
      if (!readback.success || readback.data.tenantId !== tenantId || readback.data.userId !== userId) throw new Unavailable(503);
      if (readback.data.status !== "ready" || !readback.data.courses.some(c => c.id === intent.courseId)) throw new Unavailable(404);
    };
    const notes = await CourseNotes.forCourse(r2ObjectStore(bucket), tenantId, userId, intent.courseId);
    const actionId = "student.course-notes." + intent.action;
    const input = await hashValue(intent);
    const auditActor = await hashValue(["course-note-actor", tenantId, userId]);
    let body: unknown;
    // A replay rechecks current membership. Only the intent digest and the
    // result status reach the audit store; the body stays in the course vault.
    const result = await dispatchAction({ ...auth, userId: auditActor }, { actionId, pluginId: "course-notes", tenantId, resourceRefs: [],
      requestId: "course-notes:" + await hashValue([userId, intent.requestId]), input }, {
      id: actionId, capabilities: ["read-source"], manifest: { id: "course-notes", version: "1", contractVersion: "1",
        inputs: ["CourseNoteIntentDigest"], outputs: ["Status"], capabilities: ["read-source"], stages: {} },
      inputTenant: () => tenantId, inputUser: () => auditActor, validateInput: (value): value is string => value === input,
      nonReplayable: true, execute: async () => {
        try {
          await authorize();
          if (intent.action === "list") body = { ...await notes.list(intent.cursor), context };
          else {
            const note = intent.action === "read" ? await notes.read(intent.noteId) : await notes.write(intent, authorize);
            if (!note) return 404;
            body = { note };
          }
          return 200;
        } catch (error) {
          if (error instanceof Unavailable) return error.status;
          if (error instanceof NoteConflict) {
            if (intent.action === "save") body = { code: "revision_conflict" };
            return 409;
          }
          throw error;
        }
      },
    }, audit, () => new Date().toISOString());
    if (!result.ok) return reply(result.code === "request_conflict" ? 409 : result.code === "permission_denied" ? 403 : 503);
    if (result.value === 409 && body) {
      await authorize();
      return reply(409, body);
    }
    if (result.value !== 200) return reply(result.value);
    await authorize();
    return reply(200, body);
  } catch (error) { return reply(error instanceof Unavailable ? error.status : 503); }
}
