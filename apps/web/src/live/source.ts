// DP03.2 live data source: the normal URL's snapshot of the student's real reads, fenced so nothing from an earlier
// account or an earlier page life reaches the screen.
// - overview: never fetched here. student-live's timetable reads GET /api/student/overview once per load and hands each
//   accepted result over (student-live.ts onOverview, fenced there to the latest read).
// - connection: GET /api/student/connection through student-connect's own loader and strict parser.
// An account change ('changing') clears both at once and bumps the epoch, so a late answer from before it is dropped;
// 'changed' reads the connection again (the timetable re-reads the overview itself). pagehide does the same (bfcache).
import { loadStudentConnection, type ConnectionRead } from "../student-connect.js";
import type { StudentInboxRead } from "../student-inbox.js";
import type { ConnectionHandle, LiveConnection, LiveSnapshot, LiveSource, StudentConnectionView, StudentOverview } from "../core/types.js";

export interface LiveController extends LiveSource {
  loadMoreInbox(): Promise<void>;
  /** student-live's onOverview. */
  overview(overview: StudentOverview): void;
  /** student-live's onAccount. */
  account(phase: "changing" | "changed"): void;
  /** Reads the connection; a result that arrives after a newer change is dropped. */
  load(): Promise<void>;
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
  loadInbox?: (cursor?: string, signal?: AbortSignal) => Promise<StudentInboxRead>): LiveController {
  let overview: StudentOverview | null = null, connection: LiveConnection = null;
  let epoch = 0, changing = false, suspended = false, handle: ConnectionHandle | null = null, rereadTimetable: (() => void) | null = null;
  let connectionRequest = 0, inboxRequest = 0, pages = 0, inbox: StudentInboxRead | null = null;
  let pendingInbox: AbortController | null = null;
  const cursors = new Set<string>();
  const listeners = new Set<() => void>();
  const emit = () => { for (const l of [...listeners]) { try { l(); } catch (e) { console.error(e); } } };
  const resetInbox = () => { inboxRequest++; pendingInbox?.abort(); pendingInbox = null; inbox = null; pages = 0; cursors.clear(); };
  const clear = () => { epoch++; connectionRequest++; overview = null; connection = null; resetInbox(); emit(); };
  async function readInboxPage(cursor?: string): Promise<void> {
    if (!loadInbox || pendingInbox || changing || suspended) return;
    const mine = inboxRequest, controller = new AbortController(), previous = inbox?.kind === "ready" ? inbox : null;
    pendingInbox = controller;
    if (previous) { inbox = { ...previous, pending: true, moreError: false }; emit(); }
    const read = await loadInbox(cursor, controller.signal).catch((): StudentInboxRead => ({ kind: "unavailable" }));
    if (mine !== inboxRequest || controller.signal.aborted || changing || suspended) return;
    pendingInbox = null;
    if (read.kind !== "ready") {
      inbox = previous && read.kind === "unavailable" ? { ...previous, pending: false, moreError: true } : read;
    } else if (previous) {
      const prior = previous.value, next = read.value;
      const sameCourses = prior.courses.length === next.courses.length && prior.courses.every(course =>
        next.courses.some(other => other.courseKey === course.courseKey && other.state === course.state));
      if (prior.roundId !== next.roundId || prior.sequence !== next.sequence || prior.baseline !== next.baseline || !sameCourses
        || (next.cursor !== null && (cursors.has(next.cursor) || next.cursor === cursor))) inbox = { kind: "changed" };
      else {
        if (cursor) cursors.add(cursor);
        pages++;
        const courses = prior.courses.map(course => {
          const seen = new Set(course.items.map(item => JSON.stringify([item.artifactId, item.revisionId])));
          const added = next.courses.find(other => other.courseKey === course.courseKey)!.items
            .filter(item => !seen.has(JSON.stringify([item.artifactId, item.revisionId])));
          return { ...course, items: [...course.items, ...added] };
        });
        inbox = { kind: "ready", value: { ...next, courses }, capped: pages >= 8 && !!next.cursor };
      }
    } else { pages = 1; inbox = read; }
    emit();
  }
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
    snapshot: (): LiveSnapshot => ({ overview, connection, ...(loadInbox ? { inbox, inboxEpoch: epoch } : {}) }),
    subscribe(l) { listeners.add(l); return () => { listeners.delete(l); }; },
    overview(next) {
      if (changing || suspended) return;
      if (["sign_in_required", "forbidden", "reauth_required"].includes(next.status)) resetInbox();
      overview = next; emit();
    },
    account(phase) {
      if (phase === "changing") { changing = true; clear(); return; }
      changing = false;
      // The timetable re-reads the overview after a change; until it answers the courses are loading, not the old ones.
      clear();
      void source.load();
    },
    async load() {
      const mine = epoch, request = ++connectionRequest;
      resetInbox();
      if (loadInbox) emit();
      const read = await loadConnection();
      if (mine !== epoch || request !== connectionRequest || suspended || changing) return;
      connection = toLiveConnection(read); emit();
      if (read.kind === "view" && read.view.state === "connected" && read.view.verification.status === "verified") await readInboxPage();
    },
    async loadMoreInbox() {
      if (inbox?.kind === "ready" && inbox.value.cursor && !inbox.capped) await readInboxPage(inbox.value.cursor);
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
