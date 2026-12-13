import { z } from "zod";
import { sameTenantRef, type ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import { browserRefSchema } from "../../../packages/contracts/src/browser.js";
import { CollectedSourceQueue } from "./collected-source-queue.js";
import type { ApplyCalendarOutput, CalendarEventData, ExtractDateCandidatesOutput, ListCalendarEventsOutput, NoticeDateDigestData } from "../../../packages/contracts/src/digest.js";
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
import { readBoundCourseSources } from "./course-notices.js";
import { mayManageOwnStudentMemory } from "./student-connection.js";
import type { GatewayEnv as OverviewEnv } from "./student-overview.js";
import { readStudentLectureNotices } from "./student-lecture-notices.js";

type Owner = { tenantId: string; userId: string };
type Overview = NonNullable<OverviewEnv["STUDENT_OVERVIEW"]>;
const list = z.strictObject({ action: z.literal("list"), requestId: browserRefSchema, cursor: z.string().min(1).max(4096).optional(),
  comparisonCursor: z.string().min(1).max(4096).optional() });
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

  private async action<T>(owner: Owner, id: string, fields: object): Promise<T> {
    const response = await this.digest.fetch(new Request("https://digest.internal/actions", {
      method: "POST", body: JSON.stringify({ ...owner, actionId: id, requestId: crypto.randomUUID(), input: { ...owner, ...fields } }),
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
    const visible = await Promise.all(page.events.map(async event => await this.visibleEvent(owner, event, authorize) ? event : null));
    await authorize();
    return { events: visible.filter(event => event !== null), cursor: page.cursor, pending: recovering || pending.keys.length > 0, lectureComparisons };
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
    const intent = list.safeParse(await request.json().catch(() => null));
    if (!intent.success) return reply(400);
    if (!calendar || !audit) return reply(503);
    const owner = { tenantId: session.tenantId, userId: session.userId };
    const authorize = async () => {
      const live = await readAppSession(token, sessions);
      if (!live || live.tenantId !== owner.tenantId || live.userId !== owner.userId ||
        !mayManageOwnStudentMemory(live) || !live.enabledCapabilities.includes("read-source")) throw new AuthorityChanged();
    };
    const actionId = "student.calendar.list";
    const admission = await dispatchAction(session, { actionId, pluginId: "student-calendar", tenantId: owner.tenantId,
      requestId: "calendar:" + await hashValue([owner.userId, intent.data.requestId]), resourceRefs: [], input: intent.data }, {
      id: actionId, capabilities: ["read-source"], manifest: { id: "student-calendar", version: "1", contractVersion: "1",
        capabilities: ["read-source"], inputs: ["CalendarListIntent"], outputs: ["AccessResult"], stages: {} },
      inputTenant: () => owner.tenantId, validateInput: (value): value is typeof intent.data => value === intent.data,
      nonReplayable: true, execute: authorize,
    }, audit, () => new Date().toISOString());
    if (!admission.ok) return reply(admission.code === "permission_denied" ? 403 : admission.code === "request_conflict" ? 409 : 503);
    return reply(200, await calendar.page(owner, intent.data.cursor, authorize, intent.data.comparisonCursor));
  } catch (error) { return reply(error instanceof AuthorityChanged ? 403 : 503); }
}
