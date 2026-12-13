import { readDraftPage, publishStudentDraft, type DraftPage } from "./study-drafts.js";
// DP03.2 live data source: the normal URL's snapshot of the student's real reads, fenced so nothing from an earlier
// account or an earlier page life reaches the screen.
// - overview: never fetched here. student-live's timetable reads GET /api/student/overview once per load and hands each
//   accepted result over (student-live.ts onOverview, fenced there to the latest read).
// - connection: GET /api/student/connection through student-connect's own loader and strict parser.
// An account change ('changing') clears both at once and bumps the epoch, so a late answer from before it is dropped;
// 'changed' reads the connection again (the timetable re-reads the overview itself). pagehide does the same (bfcache).
import { loadStudentConnection, type ConnectionRead } from "../student-connect.js";
import type { StudentInboxRead } from "../student-inbox.js";
import { livePhase } from "../core/live-model.js";
import { appliedCalendar } from "./applied-calendar.js";
import { loadCourseDates, type CourseDates } from "./course-dates.js";
import { readProposalProgress, type ProposalProgress } from "./proposal-progress.js";
import type { ConnectionHandle, LiveConnection, LiveSnapshot, LiveSource, StudentConnectionView, StudentOverview } from "../core/types.js";

import { loadStudentUsage, type UsageRead } from "./usage.js";
import { loadWorkspaceProof, WORKSPACE_CHANGED, type WorkspaceRead } from "./workspace.js";

export interface LiveController extends LiveSource {
  loadMoreInbox(kind?: "comparisons"): Promise<void>;
  refreshLectureComparisons(): Promise<void>;
  /** student-live's onOverview. */
  overview(overview: StudentOverview): void;
  /** student-live's onAccount. */
  account(phase: "changing" | "changed"): void;
  /** Reads the connection; a result that arrives after a newer change is dropped. */
  load(): Promise<void>;
  loadProposalProgress(): Promise<void>;
  /** pagehide: clear and fence until resume. */
  suspend(): void;
  /** pageshow from the back-forward cache: read the connection again. */
  resume(): void;
  /** DP03.3: the connection section's handle, once student-live has mounted (live/boot.ts; the source is made first), and
   *  student-live's timetable re-read (refresh() calls it; repair R15). */
  attach(connection: ConnectionHandle, rereadTimetable?: () => void): void;
}

/** Anything but a parsed view is 'unavailable': the screen says the state could not be read, never 'unconnected'. */
export function toLiveConnection(read: ConnectionRead): StudentConnectionView | "unavailable" {
  return read.kind === "view" ? read.view : "unavailable";
}

export function createLiveSource(accountHost: HTMLElement, loadConnection: () => Promise<ConnectionRead> = () => loadStudentConnection(),
  readDates = loadCourseDates,
  readUsage: () => Promise<UsageRead> = loadStudentUsage, fetcher: typeof fetch = fetch,
  loadInbox?: (cursor?: string, signal?: AbortSignal, fetcher?: typeof fetch, comparisonCursor?: string) => Promise<StudentInboxRead>,
  readWorkspace: () => Promise<WorkspaceRead> = loadWorkspaceProof): LiveController {
  let usage: UsageRead | undefined, usageGeneration = 0;
  // GW06.2: the Google Workspace status, fenced like usage (an answer from before an account change is dropped).
  let workspace: WorkspaceRead | undefined, workspaceGeneration = 0;
  let overview: StudentOverview | null = null, connection: LiveConnection = null;
  let drafts: DraftPage | null = null, draftGeneration = 0, pageCursor: string | undefined;
  let courseDates: CourseDates | undefined, dateRead: AbortController | undefined;
  let epoch = 0, changing = false, suspended = false, handle: ConnectionHandle | null = null, rereadTimetable: (() => void) | null = null;
  let connectionRequest = 0, inboxRequest = 0, pages = 0, inbox: StudentInboxRead | null = null;
  let pendingInbox: AbortController | null = null;
  const cursors = new Set<string>();
  const comparisonCursors = new Set<string>();
  let comparisonPages = 0;
  const listeners = new Set<() => void>();
  let proposalProgress: ProposalProgress | undefined, proposalRead = 0;
  const emit = () => { for (const l of [...listeners]) { try { l(); } catch (e) { console.error(e); } } };
  const resetInbox = () => { inboxRequest++; pendingInbox?.abort(); pendingInbox = null; inbox = null; pages = 0; cursors.clear();
    comparisonPages = 0; comparisonCursors.clear(); };
  async function readInboxPage(cursor?: string, comparisonCursor?: string): Promise<void> {
    if (!loadInbox || pendingInbox || changing || suspended) return;
    const mine = inboxRequest, controller = new AbortController(), previous = inbox?.kind === "ready" ? inbox : null;
    pendingInbox = controller;
    if (previous) { inbox = { ...previous, ...(comparisonCursor ? { comparisonPending: true, comparisonMoreError: false }
      : { pending: true, moreError: false }) }; emit(); }
    const read = await loadInbox(cursor, controller.signal, undefined, comparisonCursor).catch((): StudentInboxRead => ({ kind: "unavailable" }));
    if (mine !== inboxRequest || controller.signal.aborted || changing || suspended) return;
    pendingInbox = null;
    if (read.kind !== "ready") {
      inbox = previous && read.kind === "unavailable" ? { ...previous, ...(comparisonCursor
        ? { comparisonPending: false, comparisonMoreError: true } : { pending: false, moreError: true }) } : read;
    } else if (previous) {
      const prior = previous.value, next = read.value;
      const sameCourses = prior.courses.length === next.courses.length && prior.courses.every(course =>
        next.courses.some(other => other.courseKey === course.courseKey && other.state === course.state));
      if (prior.roundId !== next.roundId || prior.sequence !== next.sequence || prior.baseline !== next.baseline || !sameCourses
        || (!comparisonCursor && next.cursor !== null && (cursors.has(next.cursor) || next.cursor === cursor))) inbox = { kind: "changed" };
      else if (comparisonCursor) {
        const comparisons = next.lectureComparisons;
        if (!comparisons || (comparisons.cursor && (comparisonCursors.has(comparisons.cursor) || comparisons.cursor === comparisonCursor))) {
          inbox = { ...previous, comparisonPending: false, comparisonMoreError: true };
        } else {
          comparisonCursors.add(comparisonCursor); comparisonPages++;
          const items = new Map(prior.lectureComparisons?.items.map(row => [row.id, row]) ?? []);
          for (const row of comparisons.items) items.set(row.id, row);
          inbox = { ...previous, value: { ...prior, lectureComparisons: { ...comparisons,
            items: comparisons.state === "ready" ? [...items.values()] : [] } }, comparisonPending: false,
            comparisonMoreError: false, comparisonCapped: comparisonPages >= 8 && !!comparisons.cursor };
        }
      }
      else {
        if (cursor) cursors.add(cursor);
        pages++;
        const courses = prior.courses.map(course => {
          const seen = new Set(course.items.map(item => JSON.stringify([item.artifactId, item.revisionId])));
          const added = next.courses.find(other => other.courseKey === course.courseKey)!.items
            .filter(item => !seen.has(JSON.stringify([item.artifactId, item.revisionId])));
          return { ...course, items: [...course.items, ...added] };
        });
        inbox = { ...previous, kind: "ready", value: { ...next, courses, lectureComparisons: prior.lectureComparisons },
          pending: false, moreError: false, capped: pages >= 8 && !!next.cursor };
      }
    } else { pages = 1; comparisonPages = 1; inbox = read; }
    emit();
  }
  const calendar = appliedCalendar(emit, fetcher);
  const clearDates = () => { calendar.clear(); dateRead?.abort(); dateRead = undefined; courseDates = undefined; };
  const clear = () => {
    epoch++; connectionRequest++; usageGeneration++; usage = undefined; workspaceGeneration++; workspace = undefined;
    proposalRead++; proposalProgress = undefined;
    draftGeneration++; drafts = null; pageCursor = undefined;
    overview = null; connection = null; resetInbox(); clearDates(); emit();
  };
  function syncDates() {
    if (overview?.status !== "ready" || livePhase({ overview, connection }) !== "verified") { clearDates(); return; }
    if (dateRead) return;
    const controller = new AbortController();
    dateRead = controller; courseDates = { state: "loading" };
    void readDates(overview.courses.map(c => c.id), controller.signal).then(result => {
      if (!controller.signal.aborted) { courseDates = { state: "ready", ...result }; emit(); }
    }, () => {
      if (!controller.signal.aborted) { courseDates = { state: "unavailable" }; emit(); }
    });
  }
  async function readWorkspaceNow() {
    if (changing || suspended) return;
    const mine = epoch, ticket = ++workspaceGeneration;
    workspace = { status: "loading" };
    const result = await readWorkspace();
    if (mine === epoch && ticket === workspaceGeneration && !changing && !suspended) { workspace = result; emit(); }
  }
  globalThis.addEventListener?.(WORKSPACE_CHANGED, () => { void readWorkspaceNow(); });
  const source: LiveController = {
    accountHost,
    // DP03.3: student-connect's handle, attached after mountStudentLive; until then the gate has no section.
    get connection() { return handle; },
    attach(connection, reread) { handle = connection; rereadTimetable = reread ?? null; },
    refresh() {
      if (changing || suspended) return;
      // Cleared first (the epoch fences any answer from before), then the connection, the section and the timetable are
      // read again; the overview comes back through student-live's fence (overview()).
      clear();
      void source.load();
      handle?.reload();
      rereadTimetable?.();
    },
    calendarPage(mode) {
      if (changing || suspended || overview?.status !== "ready" || livePhase({ overview, connection }) !== "verified") return;
      if (mode === "first" && calendar.page) return;
      void calendar.load(mode === "comparisons" ? "comparisons" : mode === "next");
    },
    snapshot: (): LiveSnapshot => ({ overview, connection, ...(loadInbox ? { inbox, inboxEpoch: epoch } : {}),
      ...(calendar.page && { appliedCalendar: calendar.page }),
      ...(usage && { usage }), ...(workspace && { workspace }), ...(courseDates && { courseDates }), ...(drafts && { studyDrafts: drafts }),
      ...(proposalProgress && { proposalProgress }) }),
    async pageStudy(cursor) {
      if (!connection || connection === "unavailable" || connection.verification.status !== "verified" || overview?.status === "sign_in_required"
        || overview?.status === "forbidden" || overview?.status === "reauth_required" || changing || suspended) return;
      const ticket = ++draftGeneration;
      const page = await readDraftPage(fetcher, cursor);
      if (ticket !== draftGeneration) return;
      pageCursor = cursor; drafts = page; emit();
    },
    async confirmStudy(pin) {
      const active = drafts?.drafts.find(row => row.draft.artifactId === pin.artifactId && row.draft.revisionId === pin.revisionId);
      if (!active || active.state !== "draft" || active.violations.length || active.publication || suspended || changing) return false;
      const ticket = ++draftGeneration;
      const confirmed = await publishStudentDraft(fetcher, pin);
      if (ticket !== draftGeneration) return false;
      const page = await readDraftPage(fetcher, pageCursor);
      if (ticket !== draftGeneration) return false;
      drafts = page; emit();
      return !!confirmed && !!page?.drafts.some(row => row.draft.artifactId === pin.artifactId &&
        row.draft.revisionId === pin.revisionId && row.publication?.artifactId === confirmed.artifactId &&
        row.publication.revisionId === confirmed.revisionId);
    },
    subscribe(l) { listeners.add(l); return () => { listeners.delete(l); }; },
    overview(next) {
      if (changing || suspended) return;
      if (next.status === "sign_in_required" || next.status === "reauth_required" || next.status === "forbidden") {
        resetInbox();
        draftGeneration++; drafts = null;
      }
      if (next.status === "sign_in_required" || next.status === "forbidden") {
        proposalRead++; proposalProgress = undefined;
        usageGeneration++;
        usage = { status: next.status === "forbidden" ? "forbidden" : "signed-out" };
      }
      clearDates(); overview = next; syncDates(); emit();
    },
    account(phase) {
      if (phase === "changing") { changing = true; clear(); return; }
      changing = false;
      // The timetable re-reads the overview after a change; until it answers the courses are loading, not the old ones.
      clear();
      void source.load();
    },
    async load() {
      if (suspended) return;
      const mine = epoch, request = ++connectionRequest, current = ++usageGeneration;
      resetInbox();
      usage = { status: "loading" };
      if (loadInbox) emit();
      void readWorkspaceNow();
      void readUsage().then(result => {
        if (mine === epoch && current === usageGeneration && !changing && !suspended) {
          usage = result;
          emit();
        }
      });
      const read = await loadConnection();
      if (mine !== epoch || request !== connectionRequest || suspended || changing) return;
      if (read.kind === "sign_in_required") {
        usageGeneration++;
        usage = { status: "signed-out" };
      }
      connection = toLiveConnection(read); drafts = null; draftGeneration++; syncDates(); emit();
      void source.loadProposalProgress();
      if (connection !== "unavailable" && connection.verification.status === "verified") {
        await Promise.all([source.pageStudy?.(), connection.state === "connected" ? readInboxPage() : undefined]);
      }
    },
    async loadMoreInbox(kind) {
      if (inbox?.kind !== "ready") return;
      if (kind === "comparisons") {
        if (inbox.value.lectureComparisons?.cursor && !inbox.comparisonCapped)
          await readInboxPage(undefined, inbox.value.lectureComparisons.cursor);
      } else if (inbox.value.cursor && !inbox.capped) await readInboxPage(inbox.value.cursor);
    },
    async refreshLectureComparisons() {
      if (changing || suspended || overview?.status !== "ready" || livePhase({ overview, connection }) !== "verified") return;
      const hadCalendar = !!calendar.page;
      resetInbox(); calendar.clear(); emit();
      await Promise.all([readInboxPage(), hadCalendar ? calendar.load() : undefined]);
    },
    async loadProposalProgress() {
      const mine = ++proposalRead;
      if (changing || suspended || connection === null || connection === "unavailable" || connection.verification.status !== "verified"
        || overview?.status === "sign_in_required" || overview?.status === "forbidden") { proposalProgress = undefined; return; }
      const result = await readProposalProgress();
      if (mine === proposalRead && !changing && !suspended) { proposalProgress = result; emit(); }
    },
    suspend() { suspended = true; clear(); },
    resume() {
      if (!suspended) return;
      suspended = false;
      void source.load();
    },
  };
  return source;
}

/** A tab may return to a cookie changed by a different tab, including without a page navigation. */
export function bindLiveVisibility(doc: Document, source: Pick<LiveController, "suspend" | "resume">) {
  const sync = () => { if (doc.hidden) source.suspend(); else source.resume(); };
  doc.addEventListener("visibilitychange", sync);
  doc.defaultView?.addEventListener("pagehide", () => source.suspend());
  doc.defaultView?.addEventListener("pageshow", event => { if (event.persisted) sync(); });
  if (doc.hidden) source.suspend();
}
