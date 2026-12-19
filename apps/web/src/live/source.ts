import { readDraftPage, publishStudentDraft, type DraftPage } from "./study-drafts.js";
// DP03.2 live data source: the normal URL's snapshot of the student's real reads, fenced so nothing from an earlier
// account or an earlier page life reaches the screen.
// - overview: never fetched here. student-live's timetable reads GET /api/student/overview once per load and hands each
//   accepted result over (student-live.ts onOverview, fenced there to the latest read).
// - connection: GET /api/student/connection through student-connect's own loader and strict parser.
// An account change ('changing') clears both at once and bumps the epoch, so a late answer from before it is dropped;
// 'changed' reads the connection again (the timetable re-reads the overview itself). pagehide does the same (bfcache).
import { loadStudentConnection, type ConnectionRead } from "../student-connect.js";
import { accountFingerprint } from "./account-signal.js";
import type { StudentInboxRead } from "../student-inbox.js";
import { livePhase } from "../core/live-model.js";
import { appliedCalendar } from "./applied-calendar.js";
import { loadCourseDates, type CourseDates } from "./course-dates.js";
import { readProposalProgress, type ProposalProgress } from "./proposal-progress.js";
import type { ConnectionHandle, LiveConnection, LiveSnapshot, LiveSource, StudentConnectionView, StudentOverview } from "../core/types.js";

import { loadStudentUsage, type UsageRead } from "./usage.js";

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
  /** U75: reads usage again in place after a paid action finished or the KST day changed. The card is not blanked while
   *  it reads; a failed read keeps the last reading, marked stale; a sign-out or refusal replaces it. */
  refreshUsage(): Promise<void>;
  /** pagehide: clear and fence until resume. `hidden` (U110): the tab was only hidden (visibilitychange), so a reader
   *  that kept what it showed may show it again once the resume read confirms the same account (continuity). */
  suspend(hidden?: boolean): void;
  /** pageshow from the back-forward cache: read the connection again. */
  resume(): void;
  /** DP03.3: the connection section's handle, once student-live has mounted (live/boot.ts; the source is made first), and
   *  student-live's timetable re-read (refresh() calls it; repair R15). */
  attach(connection: ConnectionHandle, rereadTimetable?: () => void): void;
  /** DP04.5: the browser lost the network. Nothing stored is cleared; the snapshot says offline, every read is held, and
   *  an answer that failed for lack of network never replaces what was read before. */
  offline(): void;
  /** The network is back (bindLiveConnectivity calls it once the events settle): reads the connection, the section and
   *  the timetable once, keeping what is on screen until they answer. Nothing when it was not offline. */
  online(): Promise<void>;
  /** U110: whether what was read at `epoch` still speaks for this account. 'held': only a hide cleared since, and the
   *  resume read has not yet named the same account; 'same': it has; 'changed': anything else cleared since (an account
   *  change, a refresh, pagehide, a different or unidentifiable account on return). Readers other than one that asks
   *  keep the epoch fence as it is. */
  continuity(epoch: number): "same" | "held" | "changed";
}

/** How long the network must stay up before the reconnect read (a flapping connection sends no request storm). */
export const RECONNECT_SETTLE_MS = 1_500;

/** Anything but a parsed view is 'unavailable': the screen says the state could not be read, never 'unconnected'. */
export function toLiveConnection(read: ConnectionRead): StudentConnectionView | "unavailable" {
  return read.kind === "view" ? read.view : "unavailable";
}

export function createLiveSource(accountHost: HTMLElement, loadConnection: () => Promise<ConnectionRead> = () => loadStudentConnection(),
  readDates = loadCourseDates,
  readUsage: () => Promise<UsageRead> = loadStudentUsage, fetcher: typeof fetch = fetch,
  loadInbox?: (cursor?: string, signal?: AbortSignal, fetcher?: typeof fetch, comparisonCursor?: string) => Promise<StudentInboxRead>): LiveController {
  let usage: UsageRead | undefined, usageGeneration = 0;
  let overview: StudentOverview | null = null, connection: LiveConnection = null;
  let drafts: DraftPage | null = null, draftGeneration = 0, pageCursor: string | undefined;
  let courseDates: CourseDates | undefined, dateRead: AbortController | undefined;
  // staleAfterSuspend: the page was hidden while offline. Nothing can change the session without a network, so the clear
  // that suspend() does is put off until the network is back while the page is still hidden (then nothing on screen is
  // lost), or until a resume with the network up.
  let offline = false, staleAfterSuspend = false, staleHidden = false;
  // U110: why each epoch was bumped. A clear for a hide holds the account last read; the resume read confirms it
  // (confirmedThrough) or turns the hold into a change. Only an account the read names (connected with a login id) can be
  // confirmed; anything else is a change, so nothing is shown again on a guess.
  const bumps: { epoch: number; hide: boolean }[] = [];
  let nextClearIsHide = false, heldAccount: string | null = null, lastAccount: string | null = null, confirmedThrough = 0;
  const identified = (fingerprint: string | null) => fingerprint !== null && /^connected:.+/.test(fingerprint) ? fingerprint : null;
  let epoch = 0, changing = false, suspended = false, handle: ConnectionHandle | null = null, rereadTimetable: (() => void) | null = null;
  let connectionRequest = 0, inboxRequest = 0, pages = 0, inbox: StudentInboxRead | null = null;
  let pendingInbox: AbortController | null = null;
  const cursors = new Set<string>();
  const comparisonCursors = new Set<string>();
  let comparisonPages = 0;
  const listeners = new Set<() => void>();
  let proposalProgress: ProposalProgress | "unavailable" | undefined, proposalRead = 0;
  const emit = () => { for (const l of [...listeners]) { try { l(); } catch (e) { console.error(e); } } };
  const resetInbox = () => { inboxRequest++; pendingInbox?.abort(); pendingInbox = null; inbox = null; pages = 0; cursors.clear();
    comparisonPages = 0; comparisonCursors.clear(); };
  async function readInboxPage(cursor?: string, comparisonCursor?: string): Promise<void> {
    if (!loadInbox || pendingInbox || changing || suspended || offline) return;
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
    refreshDatesFor(inbox);
    emit();
  }
  /** U52.1: an inbox read resumes admitted classification before it lists, so it can label a class-cancellation that a
   *  date read started earlier has not carried. Then the dates are read once more (once per account), so 휴강 shows
   *  without a reload; a cancellation the dates already carry asks for nothing. */
  let datesRefreshed = false;
  function refreshDatesFor(read: StudentInboxRead | null) {
    if (datesRefreshed || read?.kind !== "ready" || !dateRead) return;
    const key = (courseKey: string, artifactId: string, revisionId: string) => JSON.stringify([courseKey, artifactId, revisionId]);
    const carried = new Set(courseDates?.state === "ready" ? (courseDates.cancellations ?? []).map(c => key(c.courseKey, c.artifactId, c.revisionId)) : []);
    const missing = read.value.courses.some(c => c.items.some(item => !carried.has(key(c.courseKey, item.artifactId, item.revisionId))
      && !!item.classification?.categories.some(x => x.kind === "class-cancellation")));
    if (!missing) return;
    datesRefreshed = true;
    dateRead.abort(); dateRead = undefined; courseDates = undefined; syncDates();
  }
  const calendar = appliedCalendar(emit, fetcher);
  const clearDates = () => { calendar.clear(); dateRead?.abort(); dateRead = undefined; courseDates = undefined; };
  const clear = () => {
    epoch++; bumps.push({ epoch, hide: nextClearIsHide }); nextClearIsHide = false;
    if (bumps.length > 64) bumps.splice(0, bumps.length - 64);
    connectionRequest++; usageGeneration++; usage = undefined;
    proposalRead++; proposalProgress = undefined;
    draftGeneration++; drafts = null; pageCursor = undefined;
    overview = null; connection = null; resetInbox(); clearDates(); datesRefreshed = false; emit();
  };
  function syncDates() {
    if (overview?.status !== "ready" || livePhase({ overview, connection }) !== "verified") { clearDates(); return; }
    // a read in flight or answered stays; a failed one is read again by the next sync (retry, online, resume)
    if (dateRead && courseDates?.state !== "unavailable") return;
    const controller = new AbortController();
    dateRead = controller; courseDates = { state: "loading" };
    void readDates(overview.courses.map(c => c.id), controller.signal).then(result => {
      if (!controller.signal.aborted) { courseDates = { state: "ready", ...result }; emit(); }
    }, () => {
      if (!controller.signal.aborted) { courseDates = { state: "unavailable" }; emit(); }
    });
  }
  /** A clear for a hidden tab holds the account last read, when the read named one; a second clear while held (pagehide
   *  after the hide) or a clear with nothing to hold is a plain change. */
  const holdIfHidden = (hidden: boolean) => {
    const account = identified(lastAccount);
    nextClearIsHide = hidden && heldAccount === null && account !== null && !bumps.some(bump => bump.hide && bump.epoch > confirmedThrough);
    if (nextClearIsHide) heldAccount = account;
    else { heldAccount = null; for (const bump of bumps) bump.hide = false; }
  };
  const source: LiveController = {
    accountHost,
    // DP03.3: student-connect's handle, attached after mountStudentLive; until then the gate has no section.
    get connection() { return handle; },
    attach(connection, reread) { handle = connection; rereadTimetable = reread ?? null; },
    refresh() {
      if (offline || changing || suspended) return;
      // Cleared first (the epoch fences any answer from before), then the connection, the section and the timetable are
      // read again; the overview comes back through student-live's fence (overview()).
      clear();
      void source.load();
      handle?.reload();
      rereadTimetable?.();
    },
    retry() {
      if (offline || changing || suspended) return;
      handle?.reload();
      rereadTimetable?.();
      void source.load();
      void source.loadProposalProgress();
    },
    calendarPage(mode) {
      if (changing || suspended || offline || overview?.status !== "ready" || livePhase({ overview, connection }) !== "verified") return;
      if (mode === "first" && calendar.page) return;
      // 일정 새로고침 sits beside the date candidates' state: a failed date read is read again with it
      if (mode === "refresh") syncDates();
      void calendar.load(mode === "comparisons" ? "comparisons" : mode === "next");
    },
    calendarDecide(eventKey, action, date) {
      if (changing || suspended || offline || livePhase({ overview, connection }) !== "verified") return;
      void calendar.decide(eventKey, action, date);
    },
    snapshot: () => ({ ...(offline && { offline: true as const }), overview, connection, ...(loadInbox ? { inbox, inboxEpoch: epoch } : {}),
      ...(calendar.page && { appliedCalendar: calendar.page }),
      ...(usage && { usage }), ...(courseDates && { courseDates }), ...(drafts && { studyDrafts: drafts }),
      ...(proposalProgress && { proposalProgress }) }),
    async pageStudy(cursor) {
      if (!connection || connection === "unavailable" || connection.verification.status !== "verified" || overview?.status === "sign_in_required"
        || overview?.status === "forbidden" || overview?.status === "reauth_required" || changing || suspended || offline) return;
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
      // DP04.27: the drafts on screen stay as they are (a re-read would fail the same way); the view says so.
      if (confirmed === "session_expired") return "session_expired";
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
      // A timetable read that failed while offline says nothing about the stored timetable.
      if (offline && next.status === "unavailable" && overview) return;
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
      if (offline) return;
      const mine = epoch, request = ++connectionRequest, current = ++usageGeneration;
      resetInbox();
      usage = { status: "loading" };
      if (loadInbox) emit();
      void readUsage().then(result => {
        if (mine === epoch && current === usageGeneration && !changing && !suspended) {
          usage = result;
          emit();
        }
      });
      const read = await loadConnection();
      if (mine !== epoch || request !== connectionRequest || suspended || changing) return;
      // U110: the first read after a hide confirms the held account or ends the hold; a read that failed keeps it held
      const named = accountFingerprint(read);
      if (heldAccount !== null && read.kind !== "unavailable") {
        if (identified(named) === heldAccount) confirmedThrough = epoch;
        else for (const bump of bumps) bump.hide = false;
        heldAccount = null;
      }
      if (named !== null) lastAccount = named;
      // The network went away while the read was out: a failed answer keeps the stored connection.
      if (offline && read.kind === "unavailable" && connection !== null) return;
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
      if (changing || suspended || offline || overview?.status !== "ready" || livePhase({ overview, connection }) !== "verified") return;
      const hadCalendar = !!calendar.page;
      resetInbox(); calendar.clear(); emit();
      await Promise.all([readInboxPage(), hadCalendar ? calendar.load() : undefined]);
    },
    async refreshUsage() {
      if (changing || suspended || offline || !usage || usage.status === "signed-out" || usage.status === "forbidden") return;
      const mine = epoch, current = ++usageGeneration;
      const result = await readUsage().catch((): UsageRead => ({ status: "unavailable" }));
      if (mine !== epoch || current !== usageGeneration || changing || suspended) return;
      usage = result.status === "unavailable" && usage?.status === "ready" ? { ...usage, stale: true } : result;
      emit();
    },
    async loadProposalProgress() {
      const mine = ++proposalRead;
      if (offline) return;
      if (changing || suspended || connection === null || connection === "unavailable" || connection.verification.status !== "verified"
        || overview?.status === "sign_in_required" || overview?.status === "forbidden") { proposalProgress = undefined; return; }
      const result = await readProposalProgress();
      // DP04.5: a read that failed is recorded as such, so the screen can tell it from one not made yet.
      if (mine === proposalRead && !changing && !suspended) { proposalProgress = result ?? "unavailable"; emit(); }
    },
    offline() {
      if (offline) return;
      offline = true;
      emit();
    },
    async online() {
      if (!offline) return;
      offline = false;
      if (suspended && staleAfterSuspend) { staleAfterSuspend = false; holdIfHidden(staleHidden); clear(); return; }
      staleAfterSuspend = false; // shown again while still offline: the network was down the whole time
      emit();
      if (changing || suspended) return;
      // Read again without clearing first: the stored reads stay on screen until the fresh answers replace them.
      handle?.reload();
      rereadTimetable?.();
      await source.load();
    },
    suspend(hidden = false) {
      suspended = true;
      if (offline) { staleAfterSuspend = true; staleHidden = hidden; } else { holdIfHidden(hidden); clear(); }
    },
    resume() {
      if (!suspended) return;
      suspended = false;
      if (offline) return;
      if (staleAfterSuspend) { staleAfterSuspend = false; holdIfHidden(staleHidden); clear(); }
      void source.load();
    },
    continuity(since) {
      const after = bumps.filter(bump => bump.epoch > since);
      if (since < (bumps[0]?.epoch ?? 1) - 1 || after.some(bump => !bump.hide)) return "changed";
      return after.some(bump => bump.epoch > confirmedThrough) ? "held" : "same";
    },
  };
  return source;
}

/** DP04.5: the browser's online/offline events. Offline is said at once (a page that loads offline says so before any
 *  read fails); online waits until the network has stayed up for RECONNECT_SETTLE_MS, so flapping sends one read. */
export function bindLiveConnectivity(win: Window, source: Pick<LiveController, "offline" | "online">) {
  let settle: ReturnType<typeof setTimeout> | undefined;
  win.addEventListener("offline", () => { clearTimeout(settle); settle = undefined; source.offline(); });
  win.addEventListener("online", () => {
    clearTimeout(settle);
    settle = setTimeout(() => { settle = undefined; void source.online(); }, RECONNECT_SETTLE_MS);
  });
  if (win.navigator.onLine === false) source.offline();
}

const KST_OFFSET_MS = 9 * 3_600_000, DAY_MS = 86_400_000, DAY_RETRY_MS = 60_000, DAY_RETRIES = 15;
/** U75: the usage counter's day is the Seoul day, so the card reads usage again just after each 00:00 KST. A hidden page
 *  skips it (refreshUsage does nothing while suspended) and reads everything again when shown (resume).
 *  U139: midnight comes from the device clock, the counter's day from the server's. A fast device clock re-reads before
 *  the server's day rolls over, so while the answer still names an earlier Seoul day than the device's, it reads again
 *  every minute, at most 15 times (a skew of up to about a quarter of an hour), then waits for the next midnight. */
export function bindUsageDay(win: Pick<Window, "setTimeout" | "clearTimeout">, source: Pick<LiveController, "refreshUsage" | "snapshot">,
  now: () => number = () => Date.now()): () => void {
  let timer: number | undefined, stopped = false;
  const seoulDay = () => new Date(now() + KST_OFFSET_MS).toISOString().slice(0, 10);
  const reread = (left: number) => {
    const want = seoulDay();
    void source.refreshUsage().then(() => {
      if (stopped) return;
      const usage = source.snapshot().usage;
      if (left > 0 && usage?.status === "ready" && usage.value.day < want) timer = win.setTimeout(() => reread(left - 1), DAY_RETRY_MS);
      else schedule();
    });
  };
  const schedule = () => {
    const wait = DAY_MS - ((now() + KST_OFFSET_MS) % DAY_MS) + 1_000;
    timer = win.setTimeout(() => reread(DAY_RETRIES), wait);
  };
  schedule();
  return () => { stopped = true; win.clearTimeout(timer); };
}

/** A tab may return to a cookie changed by a different tab, including without a page navigation. */
export function bindLiveVisibility(doc: Document, source: Pick<LiveController, "suspend" | "resume">) {
  // U110: a hidden tab may be shown again to the same account; pagehide always clears as a change
  const sync = () => { if (doc.hidden) source.suspend(true); else source.resume(); };
  doc.addEventListener("visibilitychange", sync);
  doc.defaultView?.addEventListener("pagehide", () => source.suspend());
  doc.defaultView?.addEventListener("pageshow", event => { if (event.persisted) sync(); });
  if (doc.hidden) source.suspend();
}
