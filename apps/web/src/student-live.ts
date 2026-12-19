import { timetableReference } from "./core/kst.js";
import { periodTableRefSchema, type PeriodTableRef, type Weekday } from "../../../packages/contracts/src/timetable.js";

/** U29.2: one meeting as the overview projects it: the weekday, the timetable's own period wording, and clock times
 *  only from the period table the overview names (both null otherwise). */
export interface StudentMeeting { dayOfWeek: Weekday; periodText: string; room: string | null; start: string | null; end: string | null }
export interface StudentCourse { id: string; name: string; schedule: string | null; room: string | null; meetings?: StudentMeeting[] }
export type StudentOverview =
  | { status: "ready"; courses: StudentCourse[]; updatedAt: string | null; term?: AcademicTerm; periodTable?: PeriodTableRef }
  | { status: "sign_in_required" | "disconnected" | "awaiting_collection" | "reauth_required" | "forbidden" | "unavailable" };

/** DP04.29: the term the server says this timetable is for; the browser never derives one from dates. */
export interface AcademicTerm { id: string; label: string }
const isTerm = (value: unknown): value is AcademicTerm => typeof value === "object" && value !== null
  && typeof (value as AcademicTerm).id === "string" && !!(value as AcademicTerm).id.trim() && (value as AcademicTerm).id.length <= 32
  && typeof (value as AcademicTerm).label === "string" && !!(value as AcademicTerm).label.trim() && (value as AcademicTerm).label.length <= 40;

export const isPreview = (url: URL) =>
  url.protocol === "file:" || url.searchParams.get("mode") === "preview";

const DAYS: readonly string[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const isClock = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
function isMeeting(value: unknown): value is StudentMeeting {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Record<string, unknown>;
  const timed = isClock(m.start) && isClock(m.end) && m.start < m.end, untimed = m.start === null && m.end === null;
  return typeof m.dayOfWeek === "string" && DAYS.includes(m.dayOfWeek) && typeof m.periodText === "string" && !!m.periodText
    && (m.room === null || typeof m.room === "string") && (timed || untimed);
}
function isCourse(value: unknown): value is StudentCourse {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.id === "string" && !!v.id.trim() && typeof v.name === "string" && !!v.name.trim()
    && (v.schedule === null || typeof v.schedule === "string") && (v.room === null || typeof v.room === "string")
    && (v.meetings === undefined || (Array.isArray(v.meetings) && v.meetings.every(isMeeting)));
}

export async function loadStudentOverview(fetcher: typeof fetch = fetch): Promise<StudentOverview> {
  try {
    const response = await fetcher("/api/student/overview", {
      method: "GET", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 401) return { status: "sign_in_required" };
    if (response.status === 403) return { status: "forbidden" };
    if (!response.ok) return { status: "unavailable" };
    const value: unknown = await response.json();
    if (typeof value !== "object" || value === null) return { status: "unavailable" };
    const x = value as Record<string, unknown>;
    if (x.status === "disconnected" || x.status === "awaiting_collection" || x.status === "reauth_required") return { status: x.status };
    if (x.status !== "ready" || !Array.isArray(x.courses) || !x.courses.every(isCourse)
      || (x.updatedAt !== null && (typeof x.updatedAt !== "string" || !Number.isFinite(Date.parse(x.updatedAt)))))
      return { status: "unavailable" };
    const term = isTerm(x.term) ? { term: { id: x.term.id, label: x.term.label } } : {};
    // The gateway already refuses a clock time without a published table; a reference it would not send is unreadable.
    const table = x.periodTable === undefined ? null : periodTableRefSchema.safeParse(x.periodTable);
    if (table && !table.success) return { status: "unavailable" };
    return { status: "ready", courses: x.courses, updatedAt: x.updatedAt, ...term, ...(table ? { periodTable: table.data } : {}) };
  } catch { return { status: "unavailable" }; }
}

const messages = {
  sign_in_required: "학생 계정 연결이 필요해요. 계정 연결 전에는 시간표를 표시하지 않습니다.",
  disconnected: "LMS가 아직 연결되지 않았어요. 연결한 뒤 다시 확인해 주세요.",
  awaiting_collection: "아직 저장된 시간표가 없어요. 계정 연결 영역에서 수집 시작 또는 재시도를 선택해 주세요.",
  reauth_required: "LMS 연결이 만료됐어요. 학교 계정에서 다시 인증한 뒤 확인해 주세요.",
  forbidden: "이 계정은 시간표를 조회할 수 없어요.",
  unavailable: "시간표를 읽지 못했어요. 서비스가 연결되지 않았거나 응답을 읽을 수 없었어요. 미리보기 데이터로 대신 표시하지 않습니다.",
} as const;

import { mountStudentConnection, type ConnectionHandle } from "./student-connect.js";
import { mountCourseNotices } from "./course-notices.js";
import { mountScheduleFeedback } from "./schedule-feedback.js";
import { mountMemoryReview } from "./memory/review.js";
import { mountEpisodeHistory } from "./memory/history.js";
import { mountCourseSearch } from "./memory/course-search.js";
import { mountNotebookSources } from "./memory/notebooks.js";
import { mountCourseNotes, type CourseListState } from "./course-notes.js";
import { mountRecordingFiles } from "./voice/recording-files.js";
import { mountStudentRecording } from "./voice/recording-mount.js";
import type { RecordingPorts } from "./voice/recording-coordinator.js";

/** Only the latest visible session read may update this student's timetable. */
export function mountStudentTimetable(status: HTMLElement, retry: HTMLButtonElement, read = loadStudentOverview,
  setNoteCourses?: (courses: readonly StudentCourse[], state: CourseListState) => void, fetcher: typeof fetch = fetch) {
  const doc = status.ownerDocument;
  const notices = mountCourseNotices(doc, fetcher);
  let generation = 0, suspended = doc.hidden, accountChanging = false;
  const refresh = async () => {
    if (suspended || accountChanging || doc.hidden) return;
    const current = ++generation;
    notices.clear();
    setNoteCourses?.([], "loading");
    retry.disabled = true;
    status.textContent = "시간표를 확인 중이에요.";
    const result = await read();
    if (current !== generation || suspended || doc.hidden) return;
    retry.disabled = false;
    if (result.status !== "ready") {
      // The editor is already hidden. A failed read cannot establish that the student lost the course. An expired session
      // holds a typed note until a sign-in says whose it is (U72); any other answer drops it.
      if (result.status !== "unavailable") setNoteCourses?.([], result.status === "sign_in_required" ? "signed-out" : "account");
      status.textContent = messages[result.status];
      return;
    }
    setNoteCourses?.(result.courses, "ready");
    const time = doc.createElement("p");
    if (result.updatedAt) time.textContent = timetableReference(result.updatedAt);
    if (!result.courses.length) {
      // DP04.29: it was collected; the school listed no course for the term (a vacation, or before courses are listed)
      status.textContent = `${result.term ? result.term.label + " " : "이번 학기 "}시간표에 과목이 없어요. 방학이거나 학교가 아직 과목을 올리지 않았을 수 있어요.`;
      if (result.updatedAt) status.append(time);
      return;
    }
    const list = doc.createElement("ul");
    for (const course of result.courses) {
      const item = doc.createElement("li");
      item.setAttribute("data-course", course.id); // a hook for an option's per-course word (option C's account-rows.ts); not shown
      item.textContent = [course.name, course.schedule, course.room].filter(Boolean).join(" · ") + " ";
      const open = doc.createElement("button");
      open.type = "button";
      open.textContent = "수집된 공지";
      open.addEventListener("click", () => {
        if (current === generation && !suspended && !accountChanging && !doc.hidden) notices.open(course.id, course.name, open);
      });
      item.append(open);
      list.append(item);
    }
    status.replaceChildren(list, time, notices.panel);
  };
  const clear = (state: "hidden" | "signed-out") => {
    ++generation;
    notices.clear();
    setNoteCourses?.([], state);
    status.replaceChildren();
    retry.disabled = true;
  };
  const hide = () => { suspended = true; clear("hidden"); };
  const resume = () => {
    if (!suspended || doc.hidden) return;
    suspended = false;
    void refresh();
  };
  doc.addEventListener("visibilitychange", () => { if (doc.hidden) hide(); else resume(); });
  doc.defaultView?.addEventListener("pagehide", hide);
  doc.defaultView?.addEventListener("pageshow", event => { if (event.persisted) resume(); });
  return {
    refresh,
    changing() { accountChanging = true; clear("signed-out"); },
    changed() { accountChanging = false; return refresh(); },
  };
}

/** DP03.2 embed hook: forwards each overview read to `onOverview` only while it is the latest read and no account
 *  change started after it; the timetable itself still receives every result and keeps its own fence. */
export function fenceOverview(read: () => Promise<StudentOverview>, onOverview: (overview: StudentOverview) => void) {
  let latest = 0;
  return {
    async read() {
      const mine = ++latest;
      const result = await read();
      if (mine === latest) onOverview(result);
      return result;
    },
    invalidate() { latest++; },
  };
}

export interface StudentLiveOptions {
  recording?: RecordingPorts;
  /** DP03.2: mount into this element instead of #app (the v3 shell's persistent account panel). */
  root?: HTMLElement;
  /** DP03.2: the timetable's own overview reads (no extra request), latest only, none from before an account change. */
  onOverview?: (overview: StudentOverview) => void;
  /** DP03.2: the connection surface's account-change callbacks. */
  onAccount?: (phase: "changing" | "changed") => void;
  /** DP04.17: [다시 확인] also re-reads what the host reads beside the timetable (inbox, tasks, usage, drafts, dates). */
  onRetry?: () => void;
}

/** What a mount hands back (DP03.3): the connection section's handle, for the onboarding gate (live/boot.ts), and the
 *  timetable's re-read — what the panel's [다시 확인] does, without its usage record (repair R15). */
export interface StudentLiveMount { connection: ConnectionHandle; refresh(): void }

export function mountStudentLive(doc: Document, options: StudentLiveOptions = {}): StudentLiveMount {
  const root = options.root ?? doc.querySelector<HTMLElement>("#app");
  if (!root) throw new Error("Missing student workspace");
  // the page's one <main> only when this owns the page (#app); a host inside an option's view is already inside its <main>
  const tag = options.root ? "div" : "main";
  root.innerHTML = '<' + tag + ' class="student-live"><p class="live-mark">LMS-BOT · 숭실대</p><h1>내 시간표</h1><p>학생 계정에서 수집한 시간표만 표시합니다.</p><section id="live-connection" aria-label="학생 계정 연결"></section><div id="live-course-list" role="status" aria-live="polite"></div><div class="live-actions"><button type="button" id="live-retry">다시 확인</button></div></' + tag + '>';
  const styles = doc.createElement("style");
  styles.textContent = `
    :root{color-scheme:light dark;font-family:system-ui,sans-serif;background:light-dark(#edf4ff,#101622);color:light-dark(#192842,#eef3fc)}
    body{margin:0}.student-live{margin:5vh auto;max-width:44rem;padding:clamp(1rem,5vw,3rem);border:1px solid light-dark(#cad8ed,#39445c);border-radius:1.25rem;background:light-dark(#fff,#1e2738);box-sizing:border-box;width:calc(100% - 2rem)}
    .student-live h1{margin:.4rem 0;font-size:clamp(1.8rem,5vw,2.8rem)}.live-mark{color:light-dark(#244d88,#a9c8ff);font-weight:650}.live-actions{display:flex;gap:1rem;align-items:center;flex-wrap:wrap;margin-top:1.5rem}
    .student-live button{border-radius:.6rem;padding:.5rem .8rem;font:inherit}.student-live ul{padding-inline-start:1.25rem}.student-live li{margin:.7rem 0;overflow-wrap:anywhere}
    #live-course-list{border-top:1px solid light-dark(#dde6f5,#39445c);margin-top:1.5rem;padding-top:1rem}
    #live-connection{border-top:1px solid light-dark(#dde6f5,#39445c);margin-top:1.5rem;padding-top:1rem}
    #live-connection p{margin:.45rem 0;overflow-wrap:anywhere}
    .live-connect-form{margin-top:1rem;display:grid;gap:.7rem}
    .live-connect-form[hidden]{display:none}
    .live-connect-form label{display:grid;gap:.3rem;font-weight:600}
    .live-connect-form input{border:1px solid light-dark(#b9cbe8,#39445c);border-radius:.6rem;padding:.55rem .7rem;font:inherit;background:light-dark(#fff,#141c2c);color:inherit}
    .live-connect-form [role="alert"]{color:light-dark(#b3261e,#ff9d97);margin:0}
    .live-connect-form [role="alert"]:empty{display:none}
    .live-memory{border-top:1px solid light-dark(#dde6f5,#39445c);margin-top:1.5rem;padding-top:1rem}
    .live-memory summary{cursor:pointer;font-weight:650}.live-memory article{border-block-start:1px solid #8886;padding-block:.7rem}
    .live-memory p{white-space:pre-wrap;overflow-wrap:anywhere}.live-memory button{margin:.25rem .35rem .25rem 0}
    .live-memory textarea{display:block;box-sizing:border-box;width:100%;min-height:5rem;font:inherit}
    .live-memory label[hidden]{display:none}.live-memory select{padding:.55rem;font:inherit}
    .course-notes form:not([hidden]){display:grid;gap:.75rem;margin-block:1rem}
    .course-notes form label{display:grid;gap:.25rem}.course-notes input{font:inherit;padding:.45rem}
    .course-notes form button{justify-self:start}
    .notebook-source-list{margin:1rem 0;min-width:0}.notebook-source-list label{display:grid;grid-template-columns:auto minmax(0,1fr);gap:.2rem .5rem;padding:.4rem;overflow-wrap:anywhere}.notebook-source-list small{grid-column:2}
  `;
  doc.head.append(styles);
  const status = root.querySelector<HTMLElement>("#live-course-list")!;
  const retry = root.querySelector<HTMLButtonElement>("#live-retry")!;
  const preferences = doc.createElement("section");
  preferences.hidden = true;
  preferences.setAttribute("aria-label", "시간표 사용 기록 설정");
  retry.parentElement!.after(preferences);
  const feedback = mountScheduleFeedback(preferences);
  const memory = doc.createElement("section");
  memory.className = "live-memory";
  memory.setAttribute("aria-label", "내 기억");
  preferences.after(memory);
  const memoryReview = mountMemoryReview(memory);
  const clearHistory = mountEpisodeHistory(memory);
  const notebooks = mountNotebookSources(memory);
  mountCourseSearch(memory);
  const notes = doc.createElement("section");
  preferences.before(notes);
  let files: ReturnType<typeof mountRecordingFiles> | undefined;
  const fence = fenceOverview(loadStudentOverview, overview => {
    if (overview.status === "sign_in_required" || overview.status === "forbidden") files?.invalidate();
    else if (overview.status === "ready") files?.verified();
    options.onOverview?.(overview);
  });
  const noteCourses = mountCourseNotes(notes);
  const timetable = mountStudentTimetable(status, retry, fence.read, noteCourses);
  const recordingSection = doc.createElement("section");
  recordingSection.className = "live-memory";
  recordingSection.setAttribute("aria-label", "녹음 및 전사");
  memory.after(recordingSection);
  files = options.recording ? undefined : mountRecordingFiles(recordingSection);
  const recording = files ?? mountStudentRecording(recordingSection, options.recording);
  retry.addEventListener("click", () => { feedback.manualRefresh(); void timetable.refresh(); options.onRetry?.(); });
  const changing = () => {
    recording.invalidate();
    memoryReview.changing();
    clearHistory();
    notebooks.changing();
    timetable.changing();
    fence.invalidate();
    options.onAccount?.("changing");
  };
  // DP04.39: a sign-in submit is an account change only once its answer can have changed the session (a verified
  // connection, or an unreadable answer that may carry a new cookie). A refused or unverified attempt writes no session
  // (handleStudentConnect), so the student's open work (a typed course note, a parked editor) is not cleared for it.
  let held = false;
  const connection: ConnectionHandle = mountStudentConnection(doc, root.querySelector<HTMLElement>("#live-connection")!, () => {
    if (held) {
      held = false;
      const answer = connection.submission()?.answer;
      if (answer && !(answer.state === "connected" && answer.verification.status === "verified")) return;
      changing();
      // U72: a course note held across the sign-in comes back only for the same account; anything else discards it.
      noteCourses([], answer?.sameAccount ? "same-account" : "account");
    }
    files?.changed();
    memoryReview.changed();
    clearHistory();
    notebooks.changed();
    void feedback.refresh();
    void timetable.changed();
    options.onAccount?.("changed");
  }, () => {
    if (connection?.submission()?.pending) { held = true; return; }
    changing();
  });
  void timetable.refresh();
  return { connection, refresh: () => { void timetable.refresh(); } };
}
