import { z } from "zod";
import type { ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import { browserRefSchema as id } from "../../../packages/contracts/src/browser.js";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import { studentNotebookPinSchema as pin } from "../../../packages/contracts/src/student-notebooks.js";
import { studentCourseIdSchema, timetableCourseKeySchema, timetableTermFromKey } from "../../../packages/contracts/src/timetable.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { ObservedNotebookOriginals } from "../../../packages/vault/src/learner-memory/notebook-originals.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { r2ObjectStore, type R2BucketLike } from "../../collector/src/r2-object-store.js";
import { TimetableStore } from "../../collector/src/timetable.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";
import { mayManageOwnStudentMemory } from "./student-connection.js";
import type { GatewayEnv as StudentOverviewEnv } from "./student-overview.js";

const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("list"), requestId: id, courseKey: timetableCourseKeySchema, cursor: z.string().min(1).max(2048).optional() }),
  pin.extend({ action: z.literal("read"), requestId: id, courseKey: timetableCourseKeySchema }),
]);
const enrollment = z.object({ tenantId: id, userId: id, status: z.enum(["ready", "disconnected", "reauth_required"]),
  courses: z.array(z.object({ id: studentCourseIdSchema })).max(200) });

const reply = (data: unknown, status: number) => Response.json(data, { status, headers: { "cache-control": "private, no-store" } });
class UnavailableNotice extends Error {
  constructor(readonly status: number) { super(); }
}

export async function handleCourseNotices(request: Request, bucket: R2BucketLike | undefined,
  sessions: BrowserAuthEnv["APP_SESSIONS"], audit: AuditPort | undefined,
  overview: StudentOverviewEnv["STUDENT_OVERVIEW"]): Promise<Response> {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin) return reply({}, 403);
  const token = sessionCookie(request);
  if (!token) return reply({}, 401);
  if (!sessions) return reply({}, 503);
  try {
    const auth = await readAppSession(token, sessions);
    if (!auth) return reply({}, 401);
    if (!mayManageOwnStudentMemory(auth) || !auth.enabledCapabilities.includes("read-source")) return reply({}, 403);
    const parsed = command.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return reply({}, 400);
    if (!audit || !bucket || !overview) return reply({}, 503);
    const intent = parsed.data, owner = { tenantId: auth.tenantId, userId: auth.userId };
    const authorize = async () => {
      const current = await readAppSession(token, sessions);
      if (!current || current.tenantId !== owner.tenantId || current.userId !== owner.userId ||
        !mayManageOwnStudentMemory(current) || !current.enabledCapabilities.includes("read-source")) throw new AuthorityChanged();
    };

    // Commit a content-free admission. Original titles and bodies never enter the durable audit response.
    const actionId = "student.course-notices." + intent.action;
    const admission = await dispatchAction(auth, { actionId, pluginId: "course-notices", tenantId: auth.tenantId,
      requestId: "course-notices:" + await hashValue([auth.userId, intent.requestId]), resourceRefs: [], input: intent }, {
      id: actionId, capabilities: ["read-source"], manifest: { id: "course-notices", version: "1", contractVersion: "1",
        capabilities: ["read-source"], inputs: ["CourseNoticeIntent"], outputs: ["AccessResult"], stages: {} },
      inputTenant: () => owner.tenantId, validateInput: (value): value is typeof intent => value === intent,
      nonReplayable: true, execute: authorize,
    }, audit, () => new Date().toISOString());
    if (!admission.ok) return reply({}, admission.code === "permission_denied" ? 403 : admission.code === "request_conflict" ? 409 : 503);
    await authorize();

    return await readBoundCourseSources(owner, bucket, overview, intent, authorize);
  } catch (error) {
    return reply({}, error instanceof AuthorityChanged ? 403 : error instanceof UnavailableNotice ? error.status : 503);
  }
}

/** Read through the same current enrollment, section binding, owner grant and publication checks as the timetable. */
export async function readBoundCourseSources(owner: { tenantId: string; userId: string }, bucket: R2BucketLike,
  overview: NonNullable<StudentOverviewEnv["STUDENT_OVERVIEW"]>, intent: z.infer<typeof command>,
  authorize: () => Promise<void>, confirmMemoryEvidence?: () => Promise<number>): Promise<Response> {
  try {
    if (!command.safeParse(intent).success) return reply({}, 404);
    const objects = r2ObjectStore(bucket), vault = new VaultStore(objects), originals = new ObservedNotebookOriginals(objects, vault);
    const timetable = new TimetableStore(vault, { now: () => new Date().toISOString(), release: "course-notice-read" });
    const term = timetableTermFromKey(intent.courseKey)!;
    const currentBinding = async () => {
      const raw = await overview.readOverview(owner.tenantId, owner.userId);
      if (raw === null) throw new UnavailableNotice(409);
      const view = enrollment.parse(raw);
      if (view.tenantId !== owner.tenantId || view.userId !== owner.userId) throw new AuthorityChanged();
      if (view.status !== "ready") throw new UnavailableNotice(409);
      if (!view.courses.some(row => row.id === intent.courseKey)) throw new UnavailableNotice(404);
      const stored = await timetable.read({ ...owner, term });
      if (stored.status !== "found") throw new UnavailableNotice(409);
      const row = stored.timetable.courses.find(row => row.courseKey === intent.courseKey);
      if (!row) throw new UnavailableNotice(404);
      const bound = stored.bindings.find(b => b.status === "bound" && b.target.courseKey === intent.courseKey);
      if (bound?.status !== "bound" || bound.term !== term || bound.section !== row.section ||
        bound.target.tenantId !== owner.tenantId) throw new UnavailableNotice(409);
      return bound.target;
    };

    const target = await currentBinding();
    const page = intent.action === "list" ? await originals.listRefs(owner, intent.cursor, 4)
      : { refs: [{ tenantId: owner.tenantId, artifactId: intent.artifactId, revisionId: intent.revisionId }], cursor: null };
    const readNotice = async (ref: ArtifactRef) => {
      const source = await originals.readObserved(owner, ref);
      if (!source || source.courseKey !== target.courseKey || source.data.courseKey !== target.courseKey ||
        source.data.sourceId !== target.sourceId || (source.data.kind !== "notice" && !(confirmMemoryEvidence && intent.action === "read" && source.data.kind === "assignment")) ||
        typeof source.data.title !== "string" || typeof source.data.body !== "string") return null;
      return await vault.headRevision(ref.tenantId, ref.artifactId) === ref.revisionId ? source : null;
    };
    const candidates = await Promise.all(page.refs.map(readNotice));
    if (confirmMemoryEvidence) {
      const status = await confirmMemoryEvidence();
      if (status !== 200) return reply({}, status);
    }
    const current = await currentBinding();
    if (current.sourceId !== target.sourceId || current.service !== target.service) return reply({}, 409);
    // A changed original or withdrawn grant during the enrollment read cannot be served.
    const checked = await Promise.all(candidates.filter(source => source !== null).map(async source => {
      const observed = await originals.readObserved(owner, source);
      return observed && await vault.headRevision(owner.tenantId, source.artifactId) === source.revisionId ? observed : null;
    }));
    await authorize();
    if (intent.action === "read") {
      const source = checked[0];
      if (!source) return reply({}, 404);
      const detail = { title: source.data.title, body: source.data.body };
      return reply(confirmMemoryEvidence ? { status: 200, original: {
        artifactId: source.artifactId, revisionId: source.revisionId, ...detail,
      } } : detail, 200);
    }
    const notices = checked.flatMap(source => source ? [{ artifactId: source.artifactId,
      revisionId: source.revisionId, title: source.data.title }] : []);
    return reply({ notices, cursor: page.cursor }, 200);
  } catch (error) {
    return reply({}, error instanceof AuthorityChanged ? 403 : error instanceof UnavailableNotice ? error.status : 503);
  }
}
