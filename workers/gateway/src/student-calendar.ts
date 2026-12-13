import { z } from "zod";
import { sameTenantRef, type ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import { browserRefSchema } from "../../../packages/contracts/src/browser.js";
import { CollectedSourceQueue } from "./collected-source-queue.js";
import type { ApplyCalendarOutput, CalendarEventData, DecideCalendarEventOutput, ExtractDateCandidatesOutput, ListCalendarEventsOutput,
  NoticeDateDigestData, ReadCalendarEventOutput } from "../../../packages/contracts/src/digest.js";
import type { AuditPort, GatewayResult } from "../../../packages/contracts/src/gateway.js";
import type { StudentCollectionResult } from "../../../packages/contracts/src/student-collection.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { collectionNamespace } from "../../../packages/vault/src/collection-store.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { ObservedNotebookOriginals } from "../../../packages/vault/src/learner-memory/notebook-originals.js";
import { r2ObjectStore, type R2BucketLike } from "../../collector/src/r2-object-store.js";
import type { BrowserAuthEnv } from "./browser-auth.js";
import { readAppSession, sessionCookie } from "./browser-auth.js";
import type { CollectorBindingLike } from "./collector-overview.js";
import { decidedEvent } from "../../../packages/core/src/calendar-decided.js";
import { lmsDueDisagreement, lmsDueOf } from "../../../packages/core/src/lms-due.js";
import { removedItemIds, readBoundCourseSources } from "./course-notices.js";
import { mayManageOwnStudentMemory } from "./student-connection.js";
import { readbackSchema, type GatewayEnv as OverviewEnv } from "./student-overview.js";
import type { CalendarEventDisplay } from "../../../packages/contracts/src/workspace-calendar.js";
import { readStudentLectureNotices } from "./student-lecture-notices.js";

type Owner = { tenantId: string; userId: string };
type Overview = NonNullable<OverviewEnv["STUDENT_OVERVIEW"]>;
const list = z.strictObject({ action: z.literal("list"), requestId: browserRefSchema, cursor: z.string().min(1).max(4096).optional(),
  comparisonCursor: z.string().min(1).max(4096).optional() });
// DP04.34: the student's confirm, dismiss and undo on a proposed event, naming the exact revision they were shown.
const eventRef = z.strictObject({ artifactId: z.string().min(1).max(1024), revisionId: z.string().min(1).max(128) });
const decide = z.strictObject({ action: z.enum(["confirm", "dismiss", "undo"]), requestId: browserRefSchema, event: eventRef,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });
const intentSchema = z.union([list, decide]);
type DecideIntent = z.infer<typeof decide>;
const reply = (status: number, value: unknown = {}) => Response.json(value, { status, headers: { "cache-control": "private, no-store" } });

export class StudentCalendar {
  private readonly objects;
  private readonly vault;
  private readonly originals;
  private readonly queue;
  constructor(private readonly bucket: R2BucketLike, private readonly digest: CollectorBindingLike, private readonly overview: Overview,
    private readonly latestReceipt: (owner: Owner) => Promise<StudentCollectionResult | null>) {
    this.objects = r2ObjectStore(bucket);
    this.vault = new VaultStore(this.objects);
    this.originals = new ObservedNotebookOriginals(this.objects, this.vault);
    this.queue = new CollectedSourceQueue("student-calendar", this.objects, this.vault, this.latestReceipt);
  }

  private async action<T>(owner: Owner, id: string, fields: object, requestId: string = crypto.randomUUID()): Promise<T> {
    const response = await this.digest.fetch(new Request("https://digest.internal/actions", {
      method: "POST", body: JSON.stringify({ ...owner, actionId: id, requestId, input: { ...owner, ...fields } }),
    }));
    const result = await response.json() as GatewayResult<T>;
    if (!response.ok || !result.ok) throw new Error("calendar service unavailable");
    return result.value;
  }

  private async visible(owner: Owner, courseKey: string, source: ArtifactRef, authorize: () => Promise<void>) {
    if (!sameTenantRef(source, owner.tenantId)) throw new Error("calendar source scope mismatch");
    const response = await readBoundCourseSources(owner, this.bucket, this.overview, {
      action: "date-source", requestId: crypto.randomUUID(), courseKey, artifactId: source.artifactId, revisionId: source.revisionId,
    }, authorize);
    if (response.status === 403) throw new AuthorityChanged();
    if (response.status === 404) return false;
    if (!response.ok) throw new Error("calendar source unavailable");
    return true;
  }

  private async visibleEvent(owner: Owner, event: CalendarEventData, authorize: () => Promise<void>) {
    if (event.status !== "cancelled") return this.visible(owner, event.courseKey, event.source, authorize);
    // A withdrawal retains the quote from the old revision. Require access to both
    // that publication and the current source explaining why it was withdrawn.
    if (!sameTenantRef(event.digest, owner.tenantId) || event.digest.artifactId !== "date-candidates/" + event.source.artifactId) return false;
    const head = await this.vault.readHead(owner.tenantId, event.digest.artifactId);
    if (head?.kind !== "NoticeDigest") return false;
    const digest = head.data as NoticeDateDigestData;
    if (digest.courseKey !== event.courseKey || digest.source.artifactId !== event.source.artifactId ||
      digest.candidates[event.candidateIndex] || !await this.visible(owner, event.courseKey, digest.source, authorize)) return false;
    const previous = await this.originals.readObserved(owner, event.source);
    return previous?.data.courseKey === event.courseKey && previous.data.itemId === event.itemId &&
      (previous.data.kind === "notice" || previous.data.kind === "assignment");
  }

  /** U86: what the student's own calendar shows for an exported event: the course's display name from the overview and the
   *  item's title from the stored original the event was read from. Either is null when it cannot be shown truthfully. */
  async describe(owner: Owner, event: CalendarEventData, authorize: () => Promise<void>): Promise<CalendarEventDisplay> {
    const [original, overview] = await Promise.all([
      sameTenantRef(event.source, owner.tenantId) ? this.originals.readObserved(owner, event.source).catch(() => null) : null,
      this.overview.readOverview(owner.tenantId, owner.userId).catch(() => null),
    ]);
    await authorize();
    const item = original?.data;
    const itemTitle = item?.courseKey === event.courseKey && item.itemId === event.itemId ? item.title.trim() || null : null;
    const parsed = readbackSchema.safeParse(overview);
    const course = parsed.success && parsed.data.tenantId === owner.tenantId && parsed.data.userId === owner.userId
      ? parsed.data.courses.find(c => c.id === event.courseKey) : undefined;
    return { courseName: course?.name.trim() || null, itemTitle };
  }

  enqueue(owner: Owner, receipt: StudentCollectionResult, authorize: () => Promise<void>) {
    return this.queue.enqueue(owner, receipt, authorize);
  }

  drain(owner: Owner, authorize: () => Promise<void>) {
    return this.queue.drain(owner, authorize, async (courseKey, source, snapshot) => {
      if (await this.visible(owner, courseKey, source, authorize)) {
        const runId = snapshot.revisionId;
        const result = await this.action<ExtractDateCandidatesOutput>(owner, "notice-digest.extract", { source, runId });
        if (result.status !== "extracted" || !sameTenantRef(result.digest, owner.tenantId) ||
          result.digest.artifactId !== "date-candidates/" + source.artifactId) throw new Error("calendar extraction refused");
        await authorize();
        const applied = await this.action<ApplyCalendarOutput>(owner, "calendar-apply.apply", { digest: result.digest, runId });
        if (applied.status !== "applied") throw new Error("calendar application refused");
      }
    });
  }

  async page(owner: Owner, cursor: string | undefined, authorize: () => Promise<void>, comparisonCursor?: string) {
    const recovering = await this.queue.recover(owner, authorize);
    await this.drain(owner, authorize);
    await authorize();
    const page = await this.action<ListCalendarEventsOutput>(owner, "calendar-apply.list", { cursor });
    const pending = await this.objects.listPage!("student-calendar/pending/" + await collectionNamespace(owner) + "/", undefined, 1);
    const comparisons = await readStudentLectureNotices({ bucket: this.bucket, owner, overview: this.overview,
      authorize, receipt: () => this.latestReceipt(owner), cursor: comparisonCursor });
    const lectureComparisons = await comparisons.fence() ? comparisons.page : { items: [], cursor: null, state: "unavailable" as const };
    const removed = this.removals(owner);
    const visible = await Promise.all(page.events.map(async (event, i) => {
      if (!await this.visibleEvent(owner, event, authorize)) return null;
      // DP04.34: the head revision the student is shown, and their decision on it (tenant stays server-side).
      const head = page.heads?.[i];
      // U57: an event of a deleted item is no longer proposed. A confirmed one stays, flagged for the student to review.
      const gone = await removed(event), effective = decidedEvent(event, head);
      if (gone && effective?.status !== "confirmed") return null;
      const lmsDue = effective && await this.lmsDue(owner, effective);
      return { ...event, ref: head ? { artifactId: head.event.artifactId, revisionId: head.event.revisionId } : null,
        decision: head?.decision ?? null, decisionStale: head?.decisionStale ?? false, ...gone ? { removed: true as const } : {},
        ...lmsDue ? { lmsDue } : {} };
    }));
    await authorize();
    return { events: visible.filter(event => event !== null), cursor: page.cursor, pending: recovering || pending.keys.length > 0, lectureComparisons };
  }

  /** U57: whether an event's item is one the school no longer lists, from the latest complete scan of its course.
   *  A withdrawal (cancelled) already says why its date went away. */
  private removals(owner: Owner) {
    let receipt: Promise<StudentCollectionResult | null> | undefined;
    const courses = new Map<string, Promise<(itemId: string) => boolean>>();
    return async (event: CalendarEventData) => {
      if (event.status === "cancelled") return false;
      receipt ??= this.latestReceipt(owner);
      let scan = courses.get(event.courseKey);
      if (!scan) courses.set(event.courseKey, scan = receipt.then(value => removedItemIds(this.vault, owner, value, { courseKey: event.courseKey })));
      return (await scan)(event.itemId);
    };
  }

  /** U127: the LMS deadline of the current stored revision of a confirmed event's assignment, when it names another day
   *  than the event. The current head is read, not the revision the event cites: an unchanged body keeps the event's
   *  revision while a moved due_at is a new revision. Only a revision this owner observed is read. */
  async lmsDue(owner: Owner, event: CalendarEventData) {
    if (event.status !== "confirmed" || event.date === null || !sameTenantRef(event.source, owner.tenantId)) return null;
    const revisionId = await this.vault.headRevision(owner.tenantId, event.source.artifactId);
    if (!revisionId) return null;
    const current = await this.originals.readObserved(owner, { tenantId: owner.tenantId, artifactId: event.source.artifactId, revisionId })
      .catch(() => null);
    const item = current?.data;
    if (!item || item.courseKey !== event.courseKey || item.itemId !== event.itemId) return null;
    return lmsDueDisagreement(event, lmsDueOf(item));
  }

  /** U33a: the student's visible calendar events, read only (no drain, no extraction), for reminder deadlines. */
  async events(owner: Owner, authorize: () => Promise<void>): Promise<CalendarEventData[]> {
    const events: CalendarEventData[] = [], removed = this.removals(owner);
    let cursor: string | undefined;
    for (let pages = 0; pages < 20; pages += 1) {
      await authorize();
      const page = await this.action<ListCalendarEventsOutput>(owner, "calendar-apply.list", { cursor });
      // U82: the student's decision decides the date (내가 확정 → their date; dismissed → no reminder).
      // U57: a proposal from a deleted item gives no reminder; a confirmed event keeps its reminder until the student acts.
      for (const [i, event] of page.events.entries()) {
        if (!await this.visibleEvent(owner, event, authorize)) continue;
        const effective = decidedEvent(event, page.heads?.[i]);
        if (!effective || (effective.status === "proposed" && await removed(event))) continue;
        const lmsDue = await this.lmsDue(owner, effective);
        events.push(lmsDue ? { ...effective, lmsDue } : effective);
      }
      if (page.cursor === null) return events;
      cursor = page.cursor;
    }
    throw new Error("calendar read did not finish");
  }

  /** DP04.34: one confirm, dismiss or undo. The event must still be readable by its owner through a visible source; the
   *  digest stores the decision beside the event, and the student's request key makes a repeated press idempotent. */
  async decide(owner: Owner, intent: DecideIntent, authorize: () => Promise<void>): Promise<{ status: number; body: unknown }> {
    const event = { tenantId: owner.tenantId, ...intent.event };
    const read = await this.action<ReadCalendarEventOutput>(owner, "calendar-apply.read", { event });
    if (read.status === "found" && !await this.visibleEvent(owner, read.detail, authorize)) return { status: 404, body: {} };
    await authorize();
    const result = await this.action<DecideCalendarEventOutput>(owner, "calendar-decision.decide",
      { runId: intent.requestId, event, decision: intent.action, ...(intent.date ? { date: intent.date } : {}) },
      "calendar-decision:" + await hashValue([owner.userId, intent.requestId]));
    if (result.status === "decided") return { status: 200, body: { status: "decided", decision: result.detail } };
    if (result.status === "moved") return { status: 409, body: { status: "moved",
      current: result.current && { artifactId: result.current.artifactId, revisionId: result.current.revisionId } } };
    return { status: 422, body: { status: "refused", reason: result.reason } };
  }
}

export async function handleStudentCalendar(request: Request, sessions: BrowserAuthEnv["APP_SESSIONS"], calendar: StudentCalendar | undefined, audit: AuditPort | undefined) {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin) return reply(403);
  const token = sessionCookie(request);
  if (!token) return reply(401);
  if (!sessions) return reply(503);
  try {
    const session = await readAppSession(token, sessions);
    if (!session) return reply(401);
    if (!mayManageOwnStudentMemory(session) || !session.enabledCapabilities.includes("read-source")) return reply(403);
    const intent = intentSchema.safeParse(await request.json().catch(() => null));
    if (!intent.success) return reply(400);
    if (!calendar || !audit) return reply(503);
    const owner = { tenantId: session.tenantId, userId: session.userId };
    const authorize = async () => {
      const live = await readAppSession(token, sessions);
      if (!live || live.tenantId !== owner.tenantId || live.userId !== owner.userId ||
        !mayManageOwnStudentMemory(live) || !live.enabledCapabilities.includes("read-source")) throw new AuthorityChanged();
    };
    const actionId = intent.data.action === "list" ? "student.calendar.list" : "student.calendar.decide";
    const admission = await dispatchAction(session, { actionId, pluginId: "student-calendar", tenantId: owner.tenantId,
      requestId: "calendar:" + await hashValue([owner.userId, intent.data.requestId]), resourceRefs: [], input: intent.data }, {
      id: actionId, capabilities: ["read-source"], manifest: { id: "student-calendar", version: "1", contractVersion: "1",
        capabilities: ["read-source"], inputs: ["CalendarListIntent"], outputs: ["AccessResult"], stages: {} },
      inputTenant: () => owner.tenantId, validateInput: (value): value is typeof intent.data => value === intent.data,
      nonReplayable: true, execute: authorize,
    }, audit, () => new Date().toISOString());
    if (!admission.ok) return reply(admission.code === "permission_denied" ? 403 : admission.code === "request_conflict" ? 409 : 503);
    if (intent.data.action !== "list") {
      const decided = await calendar.decide(owner, intent.data, authorize);
      return reply(decided.status, decided.body);
    }
    return reply(200, await calendar.page(owner, intent.data.cursor, authorize, intent.data.comparisonCursor));
  } catch (error) { return reply(error instanceof AuthorityChanged ? 403 : 503); }
}
