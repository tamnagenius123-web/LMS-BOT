import type { ArtifactRef } from "../../../../packages/contracts/src/artifacts.js";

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
  group.append(legend, course, date, days, submit, status);
  root.append(group);

  let recording: ArtifactRef | undefined, courses: Course[] = [], operation: AbortController | undefined;
  const ready = () => !!recording && !!course.value && !!date.value;
  function paint(message: string, editable: boolean) {
    status.textContent = message;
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
    try {
      const response = await send("/api/student/overview", { credentials: "same-origin", cache: "no-store", signal: op.signal });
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
    } catch { if (!op.signal.aborted) paint("과목 목록을 불러오지 못했어요.", false); }
  }
  async function attribute() {
    if (!recording || !ready()) return;
    if (offline()) { paint("오프라인이에요. 연결되면 다시 시도해 주세요.", true); return; }
    const op = operation = new AbortController();
    paint("수업을 지정하고 있어요.", false);
    try {
      const response = await send("/api/student/recordings/attribute", { method: "POST", credentials: "same-origin",
        cache: "no-store", headers: { "content-type": "application/json" }, signal: op.signal,
        body: JSON.stringify({ recording, selection: { courseKey: course.value, date: date.value } }) });
      if (op.signal.aborted) return;
      const body = await response.json().catch(() => null);
      if (op.signal.aborted) return;
      if (response.status === 401 || response.status === 403) { paint("다시 로그인한 뒤 지정해 주세요.", false); return; }
      if (!response.ok) { paint(refusal[body?.reason] ?? "수업을 지정하지 못했어요.", true); return; }
      const name = courses.find(item => item.id === body?.occurrence?.courseKey)?.name ?? "";
      const periods = (body?.occurrence?.meetings ?? []).map((m: { periodText: string }) => m.periodText).join(", ");
      const when = `${body?.occurrence?.date} (${dayName[body?.occurrence?.dayOfWeek as Weekday] ?? ""}) ${periods}`.trim();
      paint(`${name} ${when} 수업으로 ${body?.replayed ? "이미 지정돼 있어요." : "지정했어요."}`, false);
    } catch { if (!op.signal.aborted) paint("수업 지정을 확인하지 못했어요.", true); }
  }
  course.addEventListener("change", () => paint(status.textContent ?? "", true));
  date.addEventListener("change", () => paint(status.textContent ?? "", true));
  submit.addEventListener("click", () => { if (!submit.disabled) void attribute(); });

  function hide() {
    operation?.abort(); operation = undefined; recording = undefined; courses = [];
    course.replaceChildren(); date.value = ""; group.hidden = true; paint("", false);
  }
  hide();
  return {
    show(saved: ArtifactRef) { hide(); recording = saved; group.hidden = false; void load(); },
    hide,
  };
}
