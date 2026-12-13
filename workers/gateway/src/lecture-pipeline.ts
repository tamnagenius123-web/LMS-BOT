import { refKey, sameTenantRef, type ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { RawItem } from "../../../packages/contracts/src/collection.js";
import {
  LECTURE_STEP_ACTION, LECTURE_STEP_HOST, LECTURE_STEP_IO, LECTURE_STEPS, type LectureStep,
} from "../../../packages/contracts/src/lecture-pipeline.js";
import type { SpeechProfile } from "../../../packages/contracts/src/speech.js";
import type { StudentCollectionAuthority, StudentCollectionResult } from "../../../packages/contracts/src/student-collection.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import type { ProductTaskState } from "../../../packages/core/src/harness/task-graph.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { collectionNamespace } from "../../../packages/vault/src/collection-store.js";
import { AuthorityChanged } from "../../../packages/core/src/action-gateway.js";
import { CollectedSourceQueue } from "./collected-source-queue.js";
import type { CollectorBindingLike } from "./collector-overview.js";
import { readbackSchema, type GatewayEnv as OverviewEnv } from "./student-overview.js";

// LV02 — the gateway driver of the F3 lecture pipeline (docs/design/F3_LECTURE_VIDEO_PIPELINE.md §3).
// A committed video item gets one cursor per item revision. Each call advances one step by
// dispatching that step's existing media action: Worker steps through the MEDIA binding, host
// steps through a MediaHostPort when one is bound (LV04/LV05), otherwise the cursor stops as
// blocked_source. The cursor is the only durable record; outputs stay in the media stores, whose
// content keys make every replay idempotent. State uses the OR05 product vocabulary — the cursor
// type stays here because packages/contracts does not import packages/core.
export interface LecturePipelineCursor {
  tenantId: string; userId: string; runId: string;
  item: ArtifactRef;
  step: LectureStep;
  input: ArtifactRef;            // the previous step's output (the item itself for "resolve")
  state: ProductTaskState;
  reason: string | null;
  /** U99: consecutive passing faults on the current step (absent = none); reset when the step advances. */
  attempts?: number;
}

/** The trusted route to the runtime host's media actions; same envelope as the MEDIA binding. */
export type MediaHostPort = CollectorBindingLike;

type Owner = { tenantId: string; userId: string };
type Authorize = () => Promise<void>;
const ADVANCE = new Set(["resolved", "prepared", "completed", "extracted", "complete"]);
const OUTCOME: Readonly<Record<string, ProductTaskState>> = {
  partial: "running", skipped: "completed", refused: "completed",
  unresolved: "blocked_source", conflict: "blocked_source", timed_out: "blocked_source",
  capability_absent: "blocked_source", speech_provider_required: "blocked_source",
  waiting_budget: "waiting_budget", waiting_paid_call: "waiting_budget", failed: "failed", reauth_required: "blocked_source",
};
// U99: waiting_dependency is a passing fault waiting for its retry (DESIGN.md's run-level retry_wait, in the cursor's
// product vocabulary).
const RESUMABLE: readonly ProductTaskState[] = ["running", "waiting_budget", "waiting_dependency"];
/** LV10 (F2-R1): a cursor whose course the timetable no longer lists. Parked, never deleted; it runs again if the course returns. */
export const OFF_TIMETABLE = "course not on the timetable";
/** LV02.1: the transcribe step waits for the student's own speech route (their OpenRouter key on 강의 전사). Parked, and
 *  re-checked on every run, so adding the key resumes the lecture without another collection. */
export const SPEECH_ROUTE_REQUIRED = "student speech route not ready";
/** U62: the provider refused the student's speech key. U79: parked and re-checked like the route above, but it keeps
 *  its own reason until the route is ready again; the refused key is marked, so it is not ready until the student
 *  replaces it (and the funding window is re-pinned to the new key, an owner step). */
export const SPEECH_KEY_REJECTED = "student speech key refused";
/** U135: the professor replaced the lecture (a newer revision of the same item exists). Terminal: a revision chain never
 *  returns to an older revision, and the newer revision runs as its own cursor. */
export const SUPERSEDED = "item revision superseded";
/** The media worker's refusal when a transcribe or stitch input is no longer the bundle head (stitch.ts, transcribe.ts). */
const BUNDLE_NOT_CURRENT = "bundle is no longer current";
/** LV02.2: a host step with no runtime host bound. Parked too, so binding a host later resumes the lecture. */
export const HOST_NOT_BOUND = "runtime host not bound";
const PARKED = new Set([OFF_TIMETABLE, SPEECH_ROUTE_REQUIRED, HOST_NOT_BOUND, SPEECH_KEY_REJECTED]);
const parked = (cursor: LecturePipelineCursor) => cursor.state === "blocked_source" && PARKED.has(cursor.reason ?? "");
const MAX_STEPS_PER_VISIT = LECTURE_STEPS.length;
/** U99: consecutive passing faults one unpaid step may hit before the lecture gives up. */
export const MAX_STEP_RETRIES = 3;
/** LV02.2: what one run may spend resuming: cursor pages listed, and cursors advanced (each up to MAX_STEPS_PER_VISIT). */
export const RESUME_BUDGET = { pages: 4, cursors: 4 } as const;
const RESUME_PAGE = 4;
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

/** Where one item's cursor is stored; the lecture view reads it to say why a lecture is waiting. */
export async function lectureCursorKey(owner: Owner, item: ArtifactRef): Promise<string> {
  return `student-lecture-media/cursor/${await collectionNamespace(owner)}/${await hashValue(refKey(item))}`;
}

export class LectureMediaPipeline {
  private readonly vault: VaultStore;
  private readonly queue: CollectedSourceQueue;
  constructor(private readonly objects: ObjectStorePort, private readonly media: CollectorBindingLike,
    latestReceipt: (owner: Owner) => Promise<StudentCollectionResult | null>,
    private readonly options: { host?: MediaHostPort;
      /** LV02.1: the profile of this student's own speech route, or null while they have none. Without it nothing is transcribed. */
      speechProfile?: (authority: StudentCollectionAuthority) => Promise<SpeechProfile | null>;
      /** LV10: the student's timetable read model. Without it nothing is dispatched. */
      overview?: NonNullable<OverviewEnv["STUDENT_OVERVIEW"]> } = {}) {
    this.vault = new VaultStore(objects);
    this.queue = new CollectedSourceQueue("student-lecture-media", objects, this.vault, latestReceipt);
  }

  async read(owner: Owner, item: ArtifactRef): Promise<LecturePipelineCursor | null> {
    const row = await this.objects.get(await lectureCursorKey(owner, item));
    return row ? JSON.parse(new TextDecoder().decode(row.body)) as LecturePipelineCursor : null;
  }

  /** Queue the receipt's new revisions, then advance each committed video item as far as it can go. */
  async run(authority: StudentCollectionAuthority, authorize: Authorize, receipt?: StudentCollectionResult): Promise<void> {
    const owner = { tenantId: authority.tenantId, userId: authority.userId };
    if (receipt) await this.queue.enqueue(owner, receipt, authorize);
    else await this.queue.recover(owner, authorize);
    // U76: the cursors the drain visited; the resume walk skips them, so no step is sent twice in one run.
    const drained = new Set<string>();
    await this.queue.drain(owner, authorize, async (_courseKey, source) => {
      const item = await this.vault.readRevision(source);
      if (item?.kind !== "RawItem" || (item.data as RawItem).kind !== "video") return;
      drained.add(await lectureCursorKey(owner, source));
      await this.visit(authority, authorize, await this.read(owner, source) ?? await this.start(owner, source));
    });
    await this.resume(authority, authorize, drained);
  }

  /** Advance one cursor as far as it can go in this visit (a parked one is re-checked first). */
  private async visit(authority: StudentCollectionAuthority, authorize: Authorize, cursor: LecturePipelineCursor): Promise<void> {
    for (let i = 0; i < MAX_STEPS_PER_VISIT && (RESUMABLE.includes(cursor.state) || parked(cursor)); i++) {
      await authorize();
      const next = await this.advance(authority, cursor);
      // Only a step that moved on to the next running step continues; a partial pass, a wait, a park or a failure is
      // left for a later run, so the same (possibly paid) step is never sent twice in one visit.
      if (next.state !== "running" || next.step === cursor.step) break;
      cursor = next;
    }
  }

  /** LV02.2: revisit the cursors left running, waiting for budget or parked, a few pages per run. A persisted
   *  continuation carries the walk across runs and wraps at the end, so every cursor is reached however many the
   *  student has, while finished ones only cost a read. A run stops at RESUME_BUDGET; a page cut short is re-read.
   *  U76: a cursor this run's drain already visited is skipped without counting against the budget; the walk still
   *  moves past it, and a later run reaches it again. */
  private async resume(authority: StudentCollectionAuthority, authorize: Authorize, drained: ReadonlySet<string>): Promise<void> {
    const owner = { tenantId: authority.tenantId, userId: authority.userId }, namespace = await collectionNamespace(owner);
    const prefix = `student-lecture-media/cursor/${namespace}/`, markKey = `student-lecture-media/resume/${namespace}`;
    const mark = await this.objects.get(markKey);
    let etag = mark?.etag ?? null, visited = 0;
    let at = mark ? (JSON.parse(new TextDecoder().decode(mark.body)) as { after: string | null }).after : null;
    for (let pages = 0; pages < RESUME_BUDGET.pages; pages++) {
      const page = await this.objects.listPage!(prefix, at ?? undefined, RESUME_PAGE);
      let cut = false;
      for (const key of page.keys) {
        if (drained.has(key)) continue;
        const row = await this.objects.get(key);
        const cursor = row ? JSON.parse(new TextDecoder().decode(row.body)) as LecturePipelineCursor : null;
        if (!cursor || cursor.tenantId !== owner.tenantId || !(RESUMABLE.includes(cursor.state) || parked(cursor))) continue;
        if (visited === RESUME_BUDGET.cursors) { cut = true; break; }
        visited++;
        await this.visit(authority, authorize, cursor);
      }
      if (cut) break;
      at = page.cursor;
      const saved = await this.objects.putIfMatch(markKey, bytes({ after: at }), etag);
      if (!saved) return; // another run moved the walk on; leave it to that run
      etag = saved.etag;
      if (at === null) break; // wrapped: the next run starts again from the first cursor
    }
  }

  private async start(owner: Owner, item: ArtifactRef): Promise<LecturePipelineCursor> {
    if (!sameTenantRef(item, owner.tenantId)) throw new Error("item belongs to another tenant");
    const cursor: LecturePipelineCursor = { ...owner, runId: await hashValue(["lecture-media", refKey(item)]),
      item, step: "resolve", input: item, state: "running", reason: null };
    await this.objects.putIfMatch(await lectureCursorKey(owner, item), bytes(cursor), null);
    return (await this.read(owner, item))!;
  }

  /** One step: dispatch the step's action, map its outcome, persist the cursor (compare-and-swap). */
  async advance(authority: StudentCollectionAuthority, cursor: LecturePipelineCursor): Promise<LecturePipelineCursor> {
    const waiting = parked(cursor);
    if (!RESUMABLE.includes(cursor.state) && !waiting) return cursor;
    // U135: a cursor runs only for the item's current revision; a replaced lecture stops for good, sending nothing.
    const itemHead = await this.vault.headRevision(cursor.tenantId, cursor.item.artifactId);
    if (itemHead === null) return cursor; // the item head is unreadable: send nothing, try again on a later run
    if (itemHead !== cursor.item.revisionId) return this.persist(cursor, { ...cursor, state: "blocked_source", reason: SUPERSEDED });
    // LV10: the course must be on the student's timetable right before any step is sent (a paid one included).
    const listed = await this.onTimetable(cursor, cursor.item);
    if (listed === null) return cursor; // the timetable is unreadable: send nothing, try again on a later run
    if (!listed && waiting && cursor.reason === OFF_TIMETABLE) return cursor;
    const live: LecturePipelineCursor = waiting ? { ...cursor, state: "running", reason: null } : cursor;
    const target = LECTURE_STEP_HOST[live.step] === "media-worker" ? this.media : this.options.host;
    let next: LecturePipelineCursor;
    if (!listed) next = { ...cursor, state: "blocked_source", reason: OFF_TIMETABLE };
    else if (!target) next = { ...live, state: "blocked_source", reason: HOST_NOT_BOUND };
    else {
      const profile = live.step === "transcribe" ? await this.options.speechProfile?.(authority) ?? null : undefined;
      // U79: a lecture parked on a refused key keeps saying so until the route is ready again.
      next = profile === null ? { ...live, state: "blocked_source", reason: cursor.reason === SPEECH_KEY_REJECTED ? SPEECH_KEY_REJECTED : SPEECH_ROUTE_REQUIRED }
        : this.outcome(live, await this.dispatch(target, authority, live, profile));
    }
    return this.persist(cursor, next);
  }

  /** Compare-and-swap the cursor: `next` replaces `cursor` only if the stored cursor is still exactly `cursor`. */
  private async persist(cursor: LecturePipelineCursor, next: LecturePipelineCursor): Promise<LecturePipelineCursor> {
    const key = await lectureCursorKey(cursor, cursor.item);
    const stored = await this.objects.get(key);
    if (!stored || JSON.stringify(JSON.parse(new TextDecoder().decode(stored.body))) !== JSON.stringify(cursor)) return cursor;
    return await this.objects.putIfMatch(key, bytes(next), stored.etag) ? next : cursor;
  }

  /** LV10: true when the item's course is on the ready timetable, false when it is not, null when that is not known. */
  private async onTimetable(owner: Owner, item: ArtifactRef): Promise<boolean | null> {
    const overview = this.options.overview;
    if (!overview) return null;
    let raw: unknown;
    try { raw = await overview.readOverview(owner.tenantId, owner.userId); } catch (error) {
      if (error instanceof AuthorityChanged) throw error;
      return null;
    }
    const view = readbackSchema.safeParse(raw);
    if (!view.success || view.data.status !== "ready" || view.data.tenantId !== owner.tenantId || view.data.userId !== owner.userId) return null;
    const stored = await this.vault.readRevision(item);
    if (stored?.kind !== "RawItem") return null;
    const courseKey = (stored.data as RawItem).courseKey;
    return view.data.courses.some(course => course.id === courseKey);
  }

  private async dispatch(target: CollectorBindingLike, authority: StudentCollectionAuthority, cursor: LecturePipelineCursor,
    profile: SpeechProfile | undefined) {
    const { tenantId, userId, runId } = cursor;
    const io = LECTURE_STEP_IO[cursor.step];
    const input: Record<string, unknown> = { tenantId, userId, runId, [io.input]: cursor.input };
    if (profile) input.profile = profile;
    const response = await target.fetch(new Request("https://media.internal/actions", { method: "POST", body: JSON.stringify({
      tenantId, userId, actionId: LECTURE_STEP_ACTION[cursor.step], authority, resourceRefs: [cursor.input],
      // U99: a retry is a new request; the same id would replay the failure the action gateway recorded for it.
      requestId: await hashValue(cursor.attempts ? [runId, cursor.step, refKey(cursor.input), cursor.attempts] : [runId, cursor.step, refKey(cursor.input)]), input,
    }) }));
    const body = await response.json().catch(() => null) as { ok?: boolean; code?: string; value?: Record<string, unknown> } | null;
    return { status: response.status, body };
  }

  private outcome(sent: LecturePipelineCursor, result: { status: number; body: { ok?: boolean; code?: string; value?: Record<string, unknown> } | null }):
    LecturePipelineCursor {
    // The attempts counter belongs to the step it was counted on: any outcome but another retry clears it.
    const { attempts, ...cursor } = sent;
    // U99: a passing fault on an unpaid step waits for a later run, up to MAX_STEP_RETRIES in a row; transcribe's
    // retries and budget stay with the transcribe pass itself (U60, U79), so it never comes through here.
    const retry = (code: string): LecturePipelineCursor => {
      const count = (attempts ?? 0) + 1, at = `${LECTURE_STEP_ACTION[cursor.step]}: ${code}`;
      return count >= MAX_STEP_RETRIES ? { ...cursor, state: "failed", reason: `gave up after ${MAX_STEP_RETRIES} attempts: ${at}` }
        : { ...cursor, state: "waiting_dependency", reason: `retry ${count}/${MAX_STEP_RETRIES} after ${at}`, attempts: count };
    };
    const unpaid = cursor.step !== "transcribe";
    if (!result.body?.ok || !result.body.value) {
      const code = result.body?.code ?? `http_${result.status}`;
      const unbound = code === "worker_unavailable" || code === "unknown_action";
      // Passing: a thrown execution (a CDN 503, a curl exit) or a missing/garbled envelope from a failing worker.
      if (unpaid && (code === "execution_failed" || (!result.body?.code && result.status >= 500))) return retry(code);
      return { ...cursor, state: unbound ? "blocked_source" : "failed", reason: `${LECTURE_STEP_ACTION[cursor.step]}: ${code}` };
    }
    const value = result.body.value, status = String(value.status);
    if (unpaid && status === "timed_out") return retry(status);
    // U60: a transcribe pass with every unfinished chunk terminal goes on to stitch, and a partial stitch (its gaps
    // named) is the lecture's final transcript; a pass that can still retry stays running.
    const settled = status === "partial" && (cursor.step === "stitch" || (cursor.step === "transcribe" && value.exhausted === true));
    if (ADVANCE.has(status) || settled) {
      const output = value[LECTURE_STEP_IO[cursor.step].output] as ArtifactRef | undefined;
      if (!output || !sameTenantRef(output, cursor.tenantId)) return { ...cursor, state: "failed", reason: "step output reference missing" };
      const index = LECTURE_STEPS.indexOf(cursor.step);
      const step = LECTURE_STEPS[index + 1];
      return step ? { ...cursor, step, input: output, state: "running", reason: null }
        : { ...cursor, input: output, state: "completed", reason: null };
    }
    // U135: the media worker found the bundle replaced under it (transcribe or stitch): the lecture was superseded, not done.
    if (status === "refused" && typeof value.reason === "string" && value.reason.startsWith(BUNDLE_NOT_CURRENT))
      return { ...cursor, state: "blocked_source", reason: SUPERSEDED };
    const state = OUTCOME[status] ?? "failed";
    if (status === "reauth_required") return { ...cursor, state, reason: SPEECH_KEY_REJECTED };
    const detail = typeof value.reason === "string" ? `: ${value.reason}` : "";
    return { ...cursor, state, reason: state === "running" ? `retry after ${status}` : `${status}${detail}` };
  }
}
