import { z } from "zod";
import type { Artifact, ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { RawItem } from "../../../packages/contracts/src/collection.js";
import { browserRefSchema as id } from "../../../packages/contracts/src/browser.js";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import { studentNotebookPinSchema as pin } from "../../../packages/contracts/src/student-notebooks.js";
import { studentCourseIdSchema, timetableCourseKeySchema, timetableTermFromKey } from "../../../packages/contracts/src/timetable.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { collectionNamespace } from "../../../packages/vault/src/collection-store.js";
import { ObservedNotebookOriginals } from "../../../packages/vault/src/learner-memory/notebook-originals.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { r2ObjectStore, type R2BucketLike } from "../../collector/src/r2-object-store.js";
import { TimetableStore } from "../../collector/src/timetable.js";
import { readStoredNoticeClassification } from "../../digest/src/notice-classification.js";
import type { NoticeBodyEvidence } from "../../../packages/contracts/src/notice-classification.js";
import { readableDateCandidates } from "../../digest/src/notice-digest.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";
import { mayManageOwnStudentMemory, type StudentConnectionEnv } from "./student-connection.js";
import { parseStudentCollectionResult } from "../../../packages/contracts/src/student-collection-result.js";
import type { StudentCollectionResult } from "../../../packages/contracts/src/student-collection.js";
import { readInboxSnapshot } from "./student-inbox-snapshot.js";
import { sourceLink } from "./student-source-detail.js";
import type { GatewayEnv as StudentOverviewEnv } from "./student-overview.js";

const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.enum(["list", "dates"]), requestId: id, courseKey: timetableCourseKeySchema, cursor: z.string().min(1).max(2048).optional() }),
  pin.extend({ action: z.enum(["read", "date-source"]), requestId: id, courseKey: timetableCourseKeySchema }),
]);
const enrollment = z.object({ tenantId: id, userId: id, status: z.enum(["ready", "disconnected", "reauth_required"]),
  courses: z.array(z.object({ id: studentCourseIdSchema })).max(200) });

const reply = (data: unknown, status: number) => Response.json(data, { status, headers: { "cache-control": "private, no-store" } });
class UnavailableNotice extends Error {
  constructor(readonly status: number) { super(); }
}

const pageCursor = z.strictObject({ version: z.literal(2), scope: z.string().regex(/^[a-f0-9]{64}$/),
  phase: z.enum(["owner", "legacy"]), cursor: z.string().min(1).nullable() });
type PagePosition = Pick<z.infer<typeof pageCursor>, "phase" | "cursor">;
function readCursor(value: string | undefined, scope: string): PagePosition {
  if (value === undefined) return { phase: "owner", cursor: null };
  let decoded: z.infer<typeof pageCursor>;
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error();
    const bytes = Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), char => char.charCodeAt(0));
    decoded = pageCursor.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  } catch { throw new UnavailableNotice(400); }
  if (decoded.scope !== scope) throw new UnavailableNotice(409);
  return { phase: decoded.phase, cursor: decoded.cursor };
}
function writeCursor(position: PagePosition | null, scope: string): string | null {
  if (position === null) return null;
  const value = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify({ version: 2, scope, ...position }))))
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  if (value.length > 2048) throw new Error("course cursor too long");
  return value;
}

// U54: an assignment's LMS deadline (its stored Canvas due_at) as one 'LMS 마감' candidate: the KST day and time of the
// exact served instant, which stays on the candidate as evidence. A candidate only; the student confirms calendar entries.
const DUE_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
// U125: bodyCancellation is the assignment's own body span saying it is cancelled; the candidate stays, marked.
function lmsDeadline(data: RawItem, bodyCancellation: NoticeBodyEvidence | null): { lmsDeadline?: { label: "LMS 마감"; dueAt: string;
  date: string; time: string; bodyCancellation?: NoticeBodyEvidence } } {
  const at = data.kind === "assignment" && typeof data.dueAt === "string" && DUE_AT.test(data.dueAt) ? Date.parse(data.dueAt) : NaN;
  if (Number.isNaN(at)) return {};
  const kst = new Date(at + 9 * 3_600_000).toISOString();
  return { lmsDeadline: { label: "LMS 마감", dueAt: data.dueAt!, date: kst.slice(0, 10), time: kst.slice(11, 16),
    ...bodyCancellation ? { bodyCancellation } : {} } };
}

type Connections = StudentConnectionEnv["STUDENT_CONNECTION"];
const MAX_SCAN_LOOKBACK = 8;
/** U57: item IDs the school no longer lists for this exact course source, from the latest complete from-start scan.
 *  A round that could not list the course (partial, re-auth, failure) proves nothing, so earlier rounds are read back
 *  until one has a complete scan. Without one, nothing is treated as removed. The stored revisions are never touched. */
export async function removedItemIds(vault: VaultStore, owner: { tenantId: string; userId: string },
  receipt: StudentCollectionResult | null, target: { courseKey: string; sourceId?: string }): Promise<(itemId: string) => boolean> {
  if (!receipt) return () => false;
  const namespace = await collectionNamespace(owner);
  const roundArtifact = (roundId: string) => `${namespace}/collection/${encodeURIComponent(roundId)}`;
  if (receipt.snapshotRef.tenantId !== owner.tenantId || receipt.snapshotRef.artifactId !== roundArtifact(receipt.roundId))
    throw new UnavailableNotice(409);
  let ref: ArtifactRef | null = receipt.snapshotRef;
  for (let step = 0; ref && step < MAX_SCAN_LOOKBACK; step++) {
    const snapshot = await readInboxSnapshot(vault, owner, ref);
    if (!snapshot) throw new UnavailableNotice(409);
    const scan = snapshot.data.results.find(result => result.target.courseKey === target.courseKey &&
      (target.sourceId === undefined || result.target.sourceId === target.sourceId))?.snapshot.completeScanIds;
    if (scan) { const listed = new Set(scan); return itemId => !listed.has(itemId); }
    // The receipt names the round this one was compared with; older snapshots may name their own predecessor.
    const previous = step === 0 ? receipt.baselineRoundId ?? snapshot.data.previousRoundId : snapshot.data.previousRoundId;
    ref = previous ? await vault.readHead(owner.tenantId, roundArtifact(previous)) : null;
  }
  return () => false;
}

export async function handleCourseNotices(request: Request, bucket: R2BucketLike | undefined,
  sessions: BrowserAuthEnv["APP_SESSIONS"], audit: AuditPort | undefined,
  overview: StudentOverviewEnv["STUDENT_OVERVIEW"], connections?: Connections): Promise<Response> {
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

    if (intent.action === "dates" && !connections) return reply({}, 503);
    return await readBoundCourseSources(owner, bucket, overview, intent, authorize, undefined, undefined, connections);
  } catch (error) {
    return reply({}, error instanceof AuthorityChanged ? 403 : error instanceof UnavailableNotice ? error.status : 503);
  }
}

/** Read through the same current enrollment, section binding, owner grant and publication checks as the timetable. */
export async function readBoundCourseSources(owner: { tenantId: string; userId: string }, bucket: R2BucketLike,
  overview: NonNullable<StudentOverviewEnv["STUDENT_OVERVIEW"]>, intent: z.infer<typeof command>,
  authorize: () => Promise<void>, confirmMemoryEvidence?: () => Promise<number>,
  projectOriginal?: (source: Artifact<RawItem>) => object | null | Promise<object | null>, connections?: Connections): Promise<Response> {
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
    const namespace = await collectionNamespace(owner), legacyPrefix = `raw/${encodeURIComponent(target.sourceId)}/`;
    const isDateSource = intent.action === "dates" || intent.action === "date-source";
    const supersededLegacy = async (ref: ArtifactRef) =>
      ref.artifactId.startsWith(legacyPrefix) && await vault.headRevision(owner.tenantId, `${namespace}/${ref.artifactId}`) !== null;
    const currentHead = async (ref: ArtifactRef) => {
      const revision = await vault.headRevision(ref.tenantId, ref.artifactId);
      if ((intent.action === "list" || intent.action === "dates") && revision !== null && revision !== ref.revisionId)
        throw new UnavailableNotice(409);
      return revision === ref.revisionId;
    };
    const readNotice = async (ref: ArtifactRef) => {
      // A current owner publication takes precedence even before its personal grant is available.
      // Never fall back to an older shared body after an owner publication loses access or changes kind.
      if (await supersededLegacy(ref)) return null;
      if (!await currentHead(ref)) return null;
      const source = await originals.readObserved(owner, ref);
      if (!await currentHead(ref)) return null;
      if (!source
        || source.courseKey !== target.courseKey || source.data.courseKey !== target.courseKey ||
        source.data.sourceId !== target.sourceId || (source.data.kind !== "notice" &&
          !(source.data.kind === "assignment" && (isDateSource || intent.action === "read")) &&
          !(projectOriginal && (source.data.kind === "video" || source.data.kind === "material"))) ||
        typeof source.data.title !== "string" || typeof source.data.body !== "string") return null;
      return source;
    };
    let candidates: Awaited<ReturnType<typeof readNotice>>[];
    let next: string | null = null;
    if ("artifactId" in intent) {
      candidates = [await readNotice({ tenantId: owner.tenantId, artifactId: intent.artifactId, revisionId: intent.revisionId })];
    } else {
      const label = intent.action === "dates" ? "course-dates-page-v1" : "course-notice-page-v2";
      const scope = await hashValue([label, owner.tenantId, owner.userId, intent.courseKey, target.sourceId, target.service]);
      let position: PagePosition | null = readCursor(intent.cursor, scope);
      candidates = [];
      // Both collector layouts share one bounded scan; no observation index or migration writes.
      for (let scanned = 0; scanned < 4; scanned++) {
        await authorize();
        const prefix = position.phase === "owner" ? `${namespace}/${legacyPrefix}` : legacyPrefix;
        const page = await vault.listHeadRefsPage(owner.tenantId, prefix, position.cursor ?? undefined, 4);
        candidates = await Promise.all(page.refs.map(readNotice));
        position = page.cursor !== null ? { phase: position.phase, cursor: page.cursor }
          : position.phase === "owner" ? { phase: "legacy", cursor: null } : null;
        next = writeCursor(position, scope);
        // Consume a whole raw page so its continuation never skips a matching notice.
        if (candidates.some(source => source !== null) || position === null) break;
      }
    }
    if (confirmMemoryEvidence) {
      const status = await confirmMemoryEvidence();
      if (status !== 200) return reply({}, status);
    }
    // An inbox projection can read stored classification evidence. Finish all derived reads
    // before checking the original's current grant, publication, binding and session again.
    const notice = candidates[0];
    const projected = projectOriginal && notice ? await projectOriginal(notice) : null;
    const classification = !projectOriginal && !confirmMemoryEvidence && intent.action === "read" && notice
      && (notice.data.kind === "notice" || notice.data.kind === "assignment")
      ? await readStoredNoticeClassification(vault, owner, notice, notice.data.body) : undefined;
    // U52.1: a date page also carries each notice's stored class-cancellation span (the stored classification of this
    // exact revision, read without a model call), so a cancellation stays visible in every later round; null otherwise.
    // U125: likewise an assignment's stored assignment-cancellation span, which marks its LMS deadline (never drops it).
    const cancellations = new Map<string, NoticeBodyEvidence | null>();
    if (intent.action === "dates") await Promise.all(candidates.map(async source => {
      const kind = source?.data.kind === "notice" ? "class-cancellation" : source?.data.kind === "assignment" ? "assignment-cancellation" : null;
      if (source && kind) cancellations.set(source.artifactId + "\n" + source.revisionId, (await readStoredNoticeClassification(vault, owner, source,
        source.data.body))?.categories.find(c => c.kind === kind)?.evidence ?? null);
    }));
    const current = await currentBinding();
    if (current.sourceId !== target.sourceId || current.service !== target.service) return reply({}, 409);
    // A changed original or withdrawn grant during the enrollment read cannot be served.
    const checked = await Promise.all(candidates.filter(source => source !== null).map(async source => {
      const observed = await originals.readObserved(owner, source);
      if (await supersededLegacy(source)) throw new UnavailableNotice(409);
      return await currentHead(source) ? observed : null;
    }));
    const finalBinding = await currentBinding();
    if (finalBinding.sourceId !== target.sourceId || finalBinding.service !== target.service) return reply({}, 409);
    await authorize();
    // The binding and authority reads above can outlive an observation or publication.
    await Promise.all(checked.filter(source => source !== null).map(async source => {
      if (!await originals.readObserved(owner, source) || await supersededLegacy(source) || !await currentHead(source))
        throw new UnavailableNotice(409);
    }));
    await authorize();
    if (intent.action === "read" || intent.action === "date-source") {
      const source = checked[0];
      if (!source) return reply({}, 404);
      if (projectOriginal) return projected === null ? reply({}, 404) : reply(projected, 200);
      const detail = { title: source.data.title, body: source.data.body };
      if (confirmMemoryEvidence) return reply({ status: 200, original: {
        artifactId: source.artifactId, revisionId: source.revisionId, ...detail,
      } }, 200);
      // U56: an attachment-only original is not blank. The count and the LMS page are served; the file
      // download locators stay server-side, and Canvas records no attachment name to show.
      if (intent.action === "date-source") return reply(detail, 200);
      return reply({ ...detail, classification, sourceUrl: sourceLink(source.data.sourceLocator),
        attachmentCount: source.data.attachments.length }, 200);
    }
    if (intent.action === "dates") {
      if (!connections) return reply({}, 503);
      const status = await connections.connectionStatus(owner.tenantId, owner.userId);
      const removed = await removedItemIds(vault, owner, parseStudentCollectionResult(status.record?.collectionResult), target);
      await authorize();
      const sources = checked.flatMap<object>(source => !source ? [] : removed(source.data.itemId)
        // U57: the school deleted it. The stored revision stays cited, but it proposes no body date and no LMS 마감.
        ? [{ artifactId: source.artifactId, revisionId: source.revisionId, kind: source.data.kind, title: source.data.title,
          dates: [], removed: true }]
        : [{ artifactId: source.artifactId, revisionId: source.revisionId,
        kind: source.data.kind, title: source.data.title,
        dates: readableDateCandidates(source.data.body, source.sourceOccurredAt || source.data.modifiedAt || source.observedAt,
          !!(source.sourceOccurredAt || source.data.modifiedAt)),
        ...lmsDeadline(source.data, source.data.kind === "assignment" ? cancellations.get(source.artifactId + "\n" + source.revisionId) ?? null : null),
        cancellation: source.data.kind === "notice" ? cancellations.get(source.artifactId + "\n" + source.revisionId) ?? null : null }]);
      return reply({ sources, cursor: next }, 200);
    }
    const notices = checked.flatMap(source => source ? [{ artifactId: source.artifactId,
      revisionId: source.revisionId, title: source.data.title }] : []);
    return reply({ notices, cursor: next }, 200);
  } catch (error) {
    return reply({}, error instanceof AuthorityChanged ? 403 : error instanceof UnavailableNotice ? error.status : 503);
  }
}
