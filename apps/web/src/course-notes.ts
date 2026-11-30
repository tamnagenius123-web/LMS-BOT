import { z } from "zod";
import { courseNotePageSchema, courseNoteSchema, type CourseNote } from "../../../packages/contracts/src/student-course-notes.js";
import type { StudentCourse } from "./student-live.js";

type Summary = Pick<CourseNote, "noteId" | "title" | "revisionId">;
export type CourseListState = "ready" | "loading" | "hidden" | "account";
const entry = z.object({ note: courseNoteSchema });

export function mountCourseNotes(section: HTMLElement, fetcher: typeof fetch = fetch) {
  const doc = section.ownerDocument;
  section.setAttribute("aria-label", "강의 노트");
  section.className = "live-memory course-notes";
  section.innerHTML = `<h2>강의 노트</h2>
    <label>과목 <select></select></label>
    <ul aria-label="저장된 노트"></ul><button type="button" data-more hidden>더 보기</button>
    <button type="button" data-new hidden>새 노트</button>
    <form hidden><label>노트 제목 <input required maxlength="160" autocomplete="off"></label>
    <label>노트 본문 <textarea maxlength="32000"></textarea></label><button>노트 저장</button></form>
    <p role="status"></p>`;
  const courses = section.querySelector("select")!, list = section.querySelector("ul")!;
  const more = section.querySelector<HTMLButtonElement>("[data-more]")!, fresh = section.querySelector<HTMLButtonElement>("[data-new]")!;
  const form = section.querySelector("form")!, title = form.querySelector("input")!, body = form.querySelector("textarea")!;
  const save = form.querySelector("button")!, status = section.querySelector<HTMLElement>('[role="status"]')!;
  let generation = 0, context = "", cursor: string | null = null;
  let opened: Summary | null = null;
  let retry: { content: string; requestId: string } | null = null;
  let dirty = false;
  const capture = () => ({ course: courses.value, context, opened, retry, title: title.value,
    body: body.value, button: save.textContent });
  let parked: ReturnType<typeof capture> | null = null;

  function clearEditor() {
    opened = retry = null;
    dirty = false;
    title.value = body.value = "";
    save.textContent = "노트 저장";
    form.hidden = true;
  }
  function clear() {
    generation++;
    context = "";
    cursor = null;
    clearEditor();
    list.replaceChildren();
    more.hidden = fresh.hidden = true;
    status.textContent = "";
  }
  function setCourses(rows: readonly StudentCourse[], state: CourseListState = "ready") {
    if ((state === "hidden" || state === "loading") && dirty && context) parked = capture();
    if (state === "account" || (state === "ready" && !rows.some(row => row.id === parked?.course))) parked = null;
    clear();
    courses.replaceChildren(new Option("과목 선택", ""));
    for (const row of rows) courses.add(new Option(row.name, row.id));
    section.hidden = !rows.length;
    if (state === "ready" && parked) {
      courses.value = parked.course;
      context = parked.context;
      load();
    }
  }
  function busy(value: boolean) {
    fresh.disabled = more.disabled = title.disabled = body.disabled = save.disabled = value;
    for (const button of list.querySelectorAll("button")) button.disabled = value;
  }
  async function request(intent: Record<string, unknown>, render: (value: unknown) => void) {
    const current = ++generation;
    busy(true);
    try {
      const result = await fetcher("/api/student/course-notes", { method: "POST", credentials: "same-origin",
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000),
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ requestId: crypto.randomUUID(), courseId: courses.value, ...(context && { context }), ...intent }) });
      if (current !== generation || doc.hidden) return;
      if (intent.action === "save" && result.status === 409) {
        const conflict = await result.json().catch(() => null);
        if (current !== generation || doc.hidden) return;
        if (conflict?.code === "revision_conflict") {
          opened = retry = null;
          save.textContent = "새 노트로 저장";
          status.textContent = "다른 곳에서 노트를 수정했어요. 작성한 내용을 새 노트로 저장하거나 목록에서 원본을 다시 열어 주세요.";
          return;
        }
      }
      if ([401, 403, 404, 409].includes(result.status)) {
        setCourses([]);
        section.hidden = false;
        status.textContent = "계정이나 자료가 변경됐어요. 시간표에서 다시 확인을 눌러 주세요.";
        return;
      }
      if (!result.ok) throw new Error("course notes unavailable");
      const value: unknown = await result.json();
      if (current === generation && !doc.hidden) render(value);
    } catch {
      if (current === generation && !doc.hidden) status.textContent = "노트를 불러오거나 저장하지 못했어요. 다시 시도해 주세요.";
    } finally {
      if (current === generation) busy(false);
    }
  }
  function show(value: unknown, expectedId?: string) {
    const { note } = entry.parse(value);
    if (note.courseId !== courses.value || (expectedId && expectedId !== note.noteId)) throw new Error("unexpected note");
    opened = note;
    retry = null;
    dirty = false;
    title.value = note.title;
    body.value = note.body;
    save.textContent = "노트 저장";
    form.hidden = false;
    return note;
  }
  function addRow(note: Summary) {
    let button = Array.from(list.querySelectorAll("button")).find(row => row.dataset.noteId === note.noteId);
    if (!button) {
      button = doc.createElement("button");
      button.type = "button";
      button.dataset.noteId = note.noteId;
      const noteId = note.noteId;
      button.addEventListener("click", () => {
        clearEditor();
        status.textContent = "노트를 여는 중이에요.";
        void request({ action: "read", noteId }, value => { show(value, noteId); status.textContent = ""; });
      });
      const li = doc.createElement("li"); li.append(button); list.append(li);
    }
    button.textContent = note.title;
  }
  function load() {
    status.textContent = "노트 목록을 불러오는 중이에요.";
    void request({ action: "list", ...(cursor && { cursor }) }, value => {
      const result = courseNotePageSchema.parse(value);
      if (context && context !== result.context) {
        setCourses([]);
        return;
      }
      context = result.context;
      cursor = result.cursor;
      result.notes.forEach(addRow);
      more.hidden = !cursor;
      fresh.hidden = false;
      status.textContent = list.children.length ? "" : "아직 이 과목에 저장한 노트가 없어요.";
      if (parked && parked.context === result.context && parked.course === courses.value) {
        ({ opened, retry } = parked);
        title.value = parked.title;
        body.value = parked.body;
        save.textContent = parked.button;
        parked = null;
        form.hidden = false;
        dirty = true;
        status.textContent = "저장하지 않은 초안을 다시 열었어요.";
      }
    });
  }
  courses.addEventListener("change", () => { parked = null; clear(); if (courses.value) load(); });
  more.addEventListener("click", load);
  fresh.addEventListener("click", () => {
    clearEditor();
    form.hidden = false;
    status.textContent = "";
    title.focus();
  });
  form.addEventListener("input", () => {
    dirty = true;
    status.textContent = "저장하지 않은 변경사항이 있어요.";
  });
  doc.defaultView?.addEventListener("beforeunload", event => {
    if (dirty || parked) event.preventDefault();
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (save.disabled || !context || !title.value.trim()) return;
    const fields = { title: title.value.trim(), body: body.value };
    const intent = opened ? { action: "save", noteId: opened.noteId, expectedRevisionId: opened.revisionId } : { action: "create" };
    const content = JSON.stringify([intent, fields]);
    if (retry?.content !== content) retry = { content, requestId: crypto.randomUUID() };
    status.textContent = "노트를 저장하는 중이에요.";
    void request({ ...intent, ...fields, requestId: retry.requestId }, value => {
      const note = show(value, intent.noteId);
      addRow(note);
      status.textContent = "노트를 저장했어요.";
    });
  });
  setCourses([]);
  return setCourses;
}
