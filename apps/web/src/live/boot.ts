// DP03.2 normal-URL entry: the v3 workspace over the student's real data.
// 1. The existing student surfaces (student-live: connection, timetable, course notes, memory, recording) mount once,
//    unchanged, into the persistent account panel #lms-account outside the option host, before boot() injects the v3
//    styles, so v3's later stylesheets win the cascade over student-live's global ones. Options show the panel through
//    ctx.ui.accountSlot on their settings view; it is never re-mounted, so the overview is read exactly once per load.
// 2. The live source reads GET /api/student/connection itself and receives the timetable's overview reads.
// 3. boot() runs in live mode; it waits briefly for the first connection answer so the default route (today once
//    anything answered) does not flash.
// 4. DP03.3: the connection section's handle (mountStudentLive's return) is attached to the source for the onboarding
//    gate, which borrows #live-connection and gives it back.
import { applyStoredTheme, boot } from "../core/context.js";
import type { AppContext, ConnectionHandle, OptionUI } from "../core/types.js";
import { mountStudentLive } from "../student-live.js";
import { loadStudentInbox } from "../student-inbox.js";
import { LECTURES_INVALIDATED_EVENT, LECTURE_COMPARISON_SAVED_EVENT } from "../course-lectures.js";
import { loadStudentConnection } from "../student-connect.js";
import { ACCOUNT_CHANGED_EVENT, bindAccountSignal } from "./account-signal.js";
import { SIGN_IN_EVENT } from "./session-expired.js";
import { bindLiveConnectivity, bindLiveVisibility, bindUsageDay, createLiveSource } from "./source.js";
import { PAID_ACTION_FINISHED_EVENT } from "./usage.js";

/** How long the first paint waits for the connection answer before booting anyway (then the default route follows). */
const FIRST_READ_WAIT_MS = 800;

export async function bootLive(doc: Document, input: { options: OptionUI[]; baseCss: string }): Promise<AppContext> {
  // the first read below can take up to FIRST_READ_WAIT_MS; the page shows the student's theme from the first frame
  applyStoredTheme(doc);
  const host = doc.querySelector<HTMLElement>("#lms-account");
  if (!host) throw new Error("Missing #lms-account");
  host.dataset.source = "live";
  // DP04.19: another tab (or, on focus, another browser) that changed the account makes this one drop and read again.
  const accountChanged = () => doc.dispatchEvent(new Event(ACCOUNT_CHANGED_EVENT));
  const signal = doc.defaultView ? bindAccountSignal(doc.defaultView, () => loadStudentConnection(),
    () => { accountChanged(); source.refresh(); }) : null;
  const loadConnection = signal ? signal.watch(() => loadStudentConnection()) : undefined;
  const source = createLiveSource(host, loadConnection, undefined, undefined, undefined, loadStudentInbox);
  // U75: a finished paid action (summary and quiz say 'student-proposal-finished'; draft and ask the paid event) changes
  // today's spend, so usage is read again; so is the KST day change, when the counter starts a new day.
  doc.addEventListener("student-proposal-finished", () => { void source.loadProposalProgress(); void source.refreshUsage(); });
  doc.addEventListener(PAID_ACTION_FINISHED_EVENT, () => void source.refreshUsage());
  if (doc.defaultView) bindUsageDay(doc.defaultView, source);
  doc.addEventListener(LECTURE_COMPARISON_SAVED_EVENT, () => void source.refreshLectureComparisons());
  const invalidateLectures = () => doc.dispatchEvent(new Event(LECTURES_INVALIDATED_EVENT));
  // DP04.5 (#861): the connection section names a round's courses by the timetable's names, never by their keys. An
  // overview can answer before mountStudentLive returns, so the latest names wait here for the handle.
  let names: ReadonlyMap<string, string> = new Map(), handle: ConnectionHandle | null = null, held = false;
  const nameCourses = (next: ReadonlyMap<string, string>) => { names = next; handle?.setCourseNames?.(names); };
  const { connection, refresh } = mountStudentLive(doc, { root: host,
    onOverview: o => { invalidateLectures(); source.overview(o);
      if (o.status === "ready") nameCourses(new Map(o.courses.map(course => [course.id, course.name]))); },
    onAccount: phase => {
      // DP04.39: a connect submit says 'changing' when it is sent and 'changed' when it is answered. Only an answer that
      // can have changed the session (a verified connection; an unreadable answer may carry a new cookie) is an account
      // change; a refused or unverified attempt writes no session (handleStudentConnect), so the screen, an open dialog
      // and the student's work in it stay. Every other 'changing' (연결 해제, …) is an account change as before.
      if (phase === "changing") { held = true; return; }
      if (held) {
        held = false;
        const answer = handle?.submission()?.answer;
        // The section already shows the refusal; nothing else re-reads (the source's read resets the inbox, closing 원문 보기).
        if (answer && !(answer.state === "connected" && answer.verification.status === "verified")) return;
        invalidateLectures(); source.account("changing"); nameCourses(new Map()); accountChanged();
      }
      invalidateLectures(); source.account(phase);
    },
    // DP04.17: the panel's [다시 확인] reads every other source read again too, so a read that failed heals in one press
    onRetry: () => { void source.load(); void source.loadProposalProgress(); } });
  handle = connection;
  connection.setCourseNames?.(names);
  // DP03.3: the onboarding gate borrows this section (ctx.ui.openConnect) and drives it through the handle; the
  // timetable's re-read lets the gate read everything again when 04 opens (source.refresh).
  source.attach(connection, refresh);
  bindLiveVisibility(doc, source);
  // DP04.5: offline keeps what was read and says so in every network-backed area; reconnecting reads once.
  if (doc.defaultView) bindLiveConnectivity(doc.defaultView, source);

  const app = doc.querySelector<HTMLElement>("#app");
  if (app) app.textContent = "학생 계정 상태를 확인하고 있어요…";
  await Promise.race([source.load(), new Promise(resolve => setTimeout(resolve, FIRST_READ_WAIT_MS))]);
  const ctx = await boot({ mode: "live", source, options: input.options, baseCss: input.baseCss });
  // DP04.27: every action's 다시 로그인 (live/session-expired.ts) opens the one sign-in, from the button pressed.
  doc.addEventListener(SIGN_IN_EVENT, event => {
    const from = (event as CustomEvent<{ from?: HTMLElement }>).detail?.from;
    ctx.ui.openConnect(from instanceof HTMLElement ? from : undefined);
    // DP04.39: the 401 said the session ended, so what the section shows (완료) is stale: read it again and offer the
    // password form at once. Only the section re-reads here: the source's own re-read resets the inbox, which closes an
    // open 원문 보기 (core/dialogs.ts refresh) and its kept draft with it.
    source.connection?.reload();
    source.connection?.openForm();
  });
  return ctx;
}
