import { expiredBlock, isSessionExpired } from "../live/session-expired.js";
import type { ArtifactRef } from "../../../../packages/contracts/src/artifacts.js";
import { bounded, RECORDING_LIMITS } from "./bounded-request.js";

// U40 (F4-R11): the student says which course and class meeting an uploaded
// recording belongs to. Courses and meeting days come from the student's own
// timetable readback; the server checks the selection again and refuses a
// date with no meeting. Nothing is chosen for the student.

type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
interface Course { id: string; name: string; meetings?: { dayOfWeek: Weekday; periodText: string }[] }
const dayName: Record<Weekday, string> = { mon: "월", tue: "화", wed: "수", thu: "목", fri: "금", sat: "토", sun: "일" };
const refusal: Record<string, string> = {
  selection_required: "과목과 수업 날짜를 골라 주세요.",
  occurrence_not_in_timetable: "그 날짜에는 이 과목 수업이 없어요.",
  timetable_unavailable: "시간표를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.",
  attribution_conflict: "이 녹음은 이미 다른 수업으로 지정돼 있어요.",
  recording_unavailable: "저장된 녹음을 찾지 못했어요.",
};

interface Reply {
  reason?: string; replayed?: boolean;
  occurrence?: { courseKey?: string; date?: string; dayOfWeek?: Weekday; meetings?: { periodText: string }[] };
}

export function mountRecordingAttribution(root: HTMLElement, send: typeof fetch) {
  const doc = root.ownerDocument;
  const group = doc.createElement("fieldset"); group.setAttribute("data-recording-attribution", "");
  const legend = doc.createElement("legend"); legend.textContent = "과목·수업 지정";
  const status = doc.createElement("p"); status.setAttribute("role", "status");
  status.setAttribute("data-attribution-status", "");
  const course = doc.createElement("select"); course.setAttribute("aria-label", "과목");
  const date = doc.createElement("input"); date.type = "date"; date.setAttribute("aria-label", "수업 날짜");
  const days = doc.createElement("p"); days.setAttribute("data-attribution-days", "");
  const submit = doc.createElement("button"); submit.type = "button"; submit.textContent = "이 수업으로 지정";
  // DP04.27: the shared expired state (live/session-expired.ts) beside the status line; every paint clears it.
  const expired = doc.createElement("div");
  group.append(legend, course, date, days, submit, status, expired);
  root.append(group);

  // One saved file, or every saved segment of one live recording: all get the same course meeting.
  let recordings: readonly ArtifactRef[] = [], courses: Course[] = [], operation: AbortController | undefined;
  const ready = () => recordings.length > 0 && !!course.value && !!date.value;
  function paint(message: string, editable: boolean) {
    status.textContent = message;
    expired.replaceChildren();
    course.disabled = date.disabled = !editable;
    submit.disabled = !editable || !ready();
    const chosen = courses.find(item => item.id === course.value);
    days.textContent = chosen?.meetings?.length
      ? "수업: " + chosen.meetings.map(m => `${dayName[m.dayOfWeek]} ${m.periodText}`).join(", ") : "";
  }
  const offline = () => doc.defaultView?.navigator?.onLine === false;
  async function load() {
    if (offline()) { paint("오프라인이에요. 연결되면 다시 열어 주세요.", false); return; }
    const op = operation = new AbortController();
    paint("과목 목록을 불러오고 있어요.", false);
    const bound = bounded(op.signal, RECORDING_LIMITS.attributeMs);
    try {
      const response = await send("/api/student/overview", { credentials: "same-origin", cache: "no-store", signal: bound.signal });
      if (op.signal.aborted) return;
      if (!response.ok) throw Error();
      const view = await response.json();
      if (op.signal.aborted) return;
      if (view?.status === "reauth_required") { paint("LMS에 다시 로그인해야 과목을 고를 수 있어요.", false); return; }
      if (view?.status !== "ready" || !Array.isArray(view.courses)) { paint("LMS 연결 후 과목을 고를 수 있어요.", false); return; }
      courses = (view.courses as Course[]).filter(item => typeof item.id === "string" && typeof item.name === "string");
      const blank = doc.createElement("option"); blank.value = ""; blank.textContent = "과목 선택";
      course.replaceChildren(blank, ...courses.map(item => {
        const option = doc.createElement("option"); option.value = item.id; option.textContent = item.name; return option;
      }));
      paint(courses.length ? "녹음한 수업의 과목과 날짜를 골라 주세요." : "시간표에 과목이 없어 수업을 지정할 수 없어요.",
        courses.length > 0);
    } catch { if (!op.signal.aborted) paint(bound.timedOut() ? "과목 목록 응답이 없어요. 녹음을 다시 열어 주세요." : "과목 목록을 불러오지 못했어요.", false); }
    finally { bound.done(); }
  }
  async function attribute() {
    if (!ready()) return;
    if (offline()) { paint("오프라인이에요. 연결되면 다시 시도해 주세요.", true); return; }
    const op = operation = new AbortController(), targets = recordings, total = targets.length;
    // A retry resends every segment: the route replays ones it already attributed.
    const partial = (done: number) => total > 1 && done > 0 ? ` (${total}개 구간 중 ${done}개 지정됨)` : "";
    paint("수업을 지정하고 있어요.", false);
    let body: Reply | null = null, replayed = true, done = 0, bound: ReturnType<typeof bounded> | undefined;
    try {
      for (const recording of targets) {
        bound?.done(); bound = bounded(op.signal, RECORDING_LIMITS.attributeMs);
        const response = await send("/api/student/recordings/attribute", { method: "POST", credentials: "same-origin",
          cache: "no-store", headers: { "content-type": "application/json" }, signal: bound.signal,
          body: JSON.stringify({ recording, selection: { courseKey: course.value, date: date.value } }) });
        if (op.signal.aborted) return;
        body = await response.json().catch(() => null);
        if (op.signal.aborted) return;
        // The course and date stay; the same choice goes again after sign-in (the route replays segments already done).
        if (isSessionExpired(response)) { paint(partial(done).trim(), true); expired.replaceChildren(expiredBlock(doc)); return; }
        if (response.status === 403) { paint("이 계정으로는 수업을 지정할 수 없어요. 학생 계정을 확인해 주세요." + partial(done), false); return; }
        if (!response.ok) { paint((refusal[body?.reason ?? ""] ?? "수업을 지정하지 못했어요.") + partial(done), true); return; }
        replayed &&= body?.replayed === true; done++;
      }
      const name = courses.find(item => item.id === body?.occurrence?.courseKey)?.name ?? "";
      const periods = (body?.occurrence?.meetings ?? []).map(m => m.periodText).join(", ");
      const when = `${body?.occurrence?.date} (${(body?.occurrence?.dayOfWeek ? dayName[body.occurrence.dayOfWeek] : "")}) ${periods}`.trim();
      paint(`${name} ${when} 수업으로 ${replayed ? "이미 지정돼 있어요." : "지정했어요."}` + (total > 1 ? ` (${total}개 구간)` : ""), false);
    } catch {
      if (!op.signal.aborted) paint((bound?.timedOut() ? "응답이 없어 지정하지 못했어요. 다시 시도해 주세요." : "수업 지정을 확인하지 못했어요.") + partial(done), true);
    } finally { bound?.done(); }
  }
  course.addEventListener("change", () => paint(status.textContent ?? "", true));
  date.addEventListener("change", () => paint(status.textContent ?? "", true));
  submit.addEventListener("click", () => { if (!submit.disabled) void attribute(); });

  function hide() {
    operation?.abort(); operation = undefined; recordings = []; courses = [];
    course.replaceChildren(); date.value = ""; group.hidden = true; paint("", false);
  }
  hide();
  return {
    show(saved: ArtifactRef | readonly ArtifactRef[]) {
      hide(); recordings = Array.isArray(saved) ? [...saved] : [saved as ArtifactRef];
      if (!recordings.length) return;
      group.hidden = false; void load();
    },
    hide,
  };
}
