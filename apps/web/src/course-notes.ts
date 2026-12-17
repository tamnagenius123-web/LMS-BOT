import { expiredBlock, isSessionExpired, ownKeyRefusedNodes, ownKeyStop, type OwnKeyStop } from "./live/session-expired.js";
import { z } from "zod";
import { COURSE_LABEL_STYLE, COURSE_SELECT_STYLE, nameChosenCourse } from "./course-select.js";
import { courseNotePageSchema, courseNoteSchema, type CourseNote } from "../../../packages/contracts/src/student-course-notes.js";
import type { StudentCourse } from "./student-live.js";
import { encodeStudentProposalSource } from "../../../packages/contracts/src/student-proposal-source.js";

type Summary = Pick<CourseNote, "noteId" | "title" | "revisionId">;
const savedNotePin = courseNoteSchema.pick({ courseId: true, noteId: true, revisionId: true });
type SavedNote = z.infer<typeof savedNotePin>;
type Navigation = { kind: "new" } | { kind: "read"; noteId: string } | { kind: "course"; courseId: string }
  | ({ kind: "saved" } & SavedNote);
// "signed-out": the session ended and a sign-in may follow; a typed note is held, not shown, until the sign-in is
// known. "same-account": that sign-in was verified as the same account (U72), so the held note may come back under the
// new session's context. "account": a different or unknown account; everything held is discarded.
export type CourseListState = "ready" | "loading" | "hidden" | "signed-out" | "same-account" | "account";
const entry = z.object({ note: courseNoteSchema });

export function mountCourseNotes(section: HTMLElement, fetcher: typeof fetch = fetch) {
  const doc = section.ownerDocument;
  section.setAttribute("aria-label", "강의 노트");
  section.className = "live-memory course-notes";
  section.innerHTML = `<h2>강의 노트</h2>
    <label style="${COURSE_LABEL_STYLE}">과목 <select style="${COURSE_SELECT_STYLE}"></select></label>
    <ul aria-label="저장된 노트"></ul><button type="button" data-more hidden>더 보기</button>
    <button type="button" data-new hidden>새 노트</button>
    <form hidden><label>노트 제목 <input required maxlength="160" autocomplete="off"></label>
    <label>노트 본문 <textarea maxlength="32000"></textarea></label><button>노트 저장</button></form>
    <div data-draft-guard role="group" aria-label="저장하지 않은 변경사항" hidden><p></p>
    <button type="button" data-continue>계속 편집</button><button type="button" data-discard>변경사항 버리기</button></div>
    <p role="status"></p>`;
  const courses = section.querySelector("select")!, nameCourse = () => nameChosenCourse(courses), list = section.querySelector("ul")!;
  const more = section.querySelector<HTMLButtonElement>("[data-more]")!, fresh = section.querySelector<HTMLButtonElement>("[data-new]")!;
  const form = section.querySelector("form")!, title = form.querySelector("input")!, body = form.querySelector("textarea")!;
  const save = form.querySelector("button")!, status = section.querySelector<HTMLElement>('[role="status"]')!;
  const guard = section.querySelector<HTMLElement>("[data-draft-guard]")!, guardText = guard.querySelector("p")!;
  const keep = guard.querySelector<HTMLButtonElement>("[data-continue]")!, discard = guard.querySelector<HTMLButtonElement>("[data-discard]")!;
  const proposal = doc.createElement("div"), propose = doc.createElement("button"), review = doc.createElement("p");
  propose.type = "button";
  propose.dataset.proposeNote = "";
  propose.textContent = "저장된 본문을 내 모델에 보내 요약 제안 받기";
  const apply = doc.createElement("button");
  apply.type = "button";
  apply.textContent = "요약을 편집 중인 노트에 추가";
  apply.dataset.applySummary = "";
  proposal.append(propose, review, apply);
  section.append(proposal);
  let generation = 0, context = "", committedCourse = "", cursor: string | null = null;
  let opened: Summary | null = null;
  let retry: { content: string; requestId: string } | null = null;
  let pending: Navigation | null = null;
  let dirty = false;
  let proposedText = "", proposalRequestId = "", proposalRetryOf = "";
  function clearProposal() {
    proposal.hidden = true;
    review.textContent = proposedText = proposalRequestId = proposalRetryOf = "";
    apply.hidden = true;
  }
  const capture = () => ({ course: committedCourse, context, opened, retry, title: title.value,
    body: body.value, button: save.textContent });
  let parked: ReturnType<typeof capture> | null = null;
  let signIn: "waiting" | "confirmed" | null = null; // a note parked across a sign-out, and whether its account came back
  let enrolled = new Set<string>();

  function clearPending() {
    pending = null;
    guard.hidden = true;
    guardText.textContent = "";
  }
  function clearEditor() {
    clearProposal();
    opened = retry = null;
    dirty = false;
    title.value = body.value = "";
    save.textContent = "노트 저장";
    form.hidden = true;
  }
  function clear() {
    generation++;
    context = committedCourse = "";
    cursor = null;
    clearPending();
    clearEditor();
    list.replaceChildren();
    more.hidden = fresh.hidden = true;
    status.textContent = "";
    busy(false);
  }
  function setCourses(rows: readonly StudentCourse[], state: CourseListState = "ready") {
    enrolled = new Set(rows.map(row => row.id));
    if ((state === "hidden" || state === "loading" || state === "signed-out") && dirty && context) { parked = capture(); signIn = null; }
    if (state === "signed-out" && parked) signIn = "waiting";
    if (state === "same-account" && signIn === "waiting") signIn = "confirmed";
    // A list no same-account sign-in confirmed (another tab, another account) never gets a note held across a sign-out.
    if (state === "account" || (state === "ready" && (signIn === "waiting" || !rows.some(row => row.id === parked?.course)))) {
      parked = null;
      signIn = null;
    }
    clear();
    courses.replaceChildren(new Option("과목 선택", ""));
    for (const row of rows) courses.add(new Option(row.name, row.id));
    nameCourse();
    section.hidden = !rows.length;
    if (state === "ready" && parked) {
      courses.value = committedCourse = parked.course;
      nameCourse();
      // The new session's course context differs, and the old one would be refused; the list hands out the new one.
      context = signIn === "confirmed" ? "" : parked.context;
      load();
    }
  }
  function busy(value: boolean) {
    propose.disabled = apply.disabled = value;
    courses.disabled = keep.disabled = discard.disabled = fresh.disabled = more.disabled = title.disabled = body.disabled = save.disabled = value;
    for (const button of list.querySelectorAll("button")) button.disabled = value;
  }
  async function request(intent: Record<string, unknown>, render: (value: unknown) => void, missingNoteMessage?: string) {
    if (!committedCourse || doc.hidden) return;
    const current = ++generation;
    courses.value = committedCourse;
    nameCourse();
    busy(true);
    try {
      const result = await fetcher("/api/student/course-notes", { method: "POST", credentials: "same-origin",
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000),
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ requestId: crypto.randomUUID(), courseId: committedCourse, ...(context && { context }), ...intent }) });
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
      // DP04.27: an expired session keeps the course, the list and the typed note; the retry reuses the request.
      if (isSessionExpired(result)) { status.replaceChildren(expiredBlock(doc)); return; }
      if ([403, 404, 409].includes(result.status)) {
        setCourses([], "account");
        section.hidden = false;
        status.textContent = result.status === 404 && missingNoteMessage ? missingNoteMessage
          : "계정이나 자료가 변경됐어요. 시간표에서 다시 확인을 눌러 주세요.";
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
    if (note.courseId !== committedCourse || (expectedId && expectedId !== note.noteId)) throw new Error("unexpected note");
    clearPending();
    opened = note;
    clearProposal();
    proposal.hidden = !note.body.trim();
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
      const noteId = note.noteId, rowCourse = committedCourse, rowContext = context;
      button.addEventListener("click", () => {
        if (rowCourse === committedCourse && rowContext === context) navigate({ kind: "read", noteId });
      });
      const li = doc.createElement("li"); li.append(button); list.append(li);
    }
    button.textContent = note.title;
  }
  function load(afterList?: () => void) {
    status.textContent = "노트 목록을 불러오는 중이에요.";
    void request({ action: "list", ...(cursor && { cursor }) }, value => {
      const result = courseNotePageSchema.parse(value);
      if (context && context !== result.context) {
        setCourses([], "account");
        return;
      }
      context = result.context;
      cursor = result.cursor;
      result.notes.forEach(addRow);
      more.hidden = !cursor;
      fresh.hidden = false;
      status.textContent = list.children.length ? "" : "아직 이 과목에 저장한 노트가 없어요.";
      if (parked && (parked.context === result.context || signIn === "confirmed") && parked.course === committedCourse) {
        ({ opened, retry } = parked);
        title.value = parked.title;
        body.value = parked.body;
        save.textContent = parked.button;
        parked = null;
        signIn = null;
        form.hidden = false;
        dirty = true;
        status.textContent = "저장하지 않은 초안을 다시 열었어요.";
      }
      afterList?.();
    });
  }
  function applyNavigation(target: Navigation) {
    clearPending();
    parked = null;
    signIn = null;
    if (target.kind === "saved") {
      clear();
      courses.value = committedCourse = target.courseId;
      nameCourse();
      load(() => {
        status.textContent = "저장한 과제 노트를 여는 중이에요.";
        void request({ action: "read", noteId: target.noteId }, value => {
          const { note } = entry.parse(value);
          if (note.revisionId !== target.revisionId) {
            status.textContent = "저장한 뒤 노트가 수정됐어요. 현재 버전은 노트 목록에서 열 수 있어요.";
            return;
          }
          show(value, target.noteId);
          status.textContent = "저장한 과제 노트를 열었어요.";
          body.focus();
          form.scrollIntoView({ block: "nearest" });
        }, "저장한 노트를 찾을 수 없어요. 시간표를 다시 확인해 주세요.");
      });
    } else if (target.kind === "course") {
      clear();
      courses.value = committedCourse = target.courseId;
      nameCourse();
      if (committedCourse) load();
    } else {
      clearEditor();
      if (target.kind === "read") {
        status.textContent = "노트를 여는 중이에요.";
        void request({ action: "read", noteId: target.noteId }, value => { show(value, target.noteId); status.textContent = ""; });
      } else {
        form.hidden = false;
        status.textContent = "";
        title.focus();
      }
    }
  }
  function navigate(target: Navigation) {
    if (doc.hidden || section.hidden || courses.disabled || (target.kind !== "course" && target.kind !== "saved" && !context)) return;
    if (!dirty && !parked) return applyNavigation(target);
    pending = target;
    const destination = target.kind === "new" ? "새 노트" : target.kind === "course" ? "다른 과목" : "다른 노트";
    guardText.textContent = `${destination}로 이동하려고 해요. 계속 편집해서 저장하거나 변경사항을 버리고 이동할 수 있어요.`;
    guard.hidden = false;
    keep.focus();
  }
  doc.addEventListener("student-open-saved-note", event => {
    if (doc.hidden) return;
    const target = savedNotePin.safeParse((event as CustomEvent<unknown>).detail);
    if (!target.success) return;
    if (!enrolled.has(target.data.courseId)) {
      section.hidden = false;
      status.textContent = "현재 시간표에서 저장한 노트의 과목을 찾을 수 없어요. 시간표를 다시 확인해 주세요.";
      return;
    }
    if (courses.disabled) {
      status.textContent = "노트 요청을 처리하고 있어요. 완료된 뒤 다시 열어 주세요.";
      return;
    }
    navigate({ kind: "saved", ...target.data });
  });
  courses.addEventListener("change", () => {
    const courseId = courses.value;
    courses.value = committedCourse;
    nameCourse();
    if (courseId !== committedCourse) navigate({ kind: "course", courseId });
  });
  more.addEventListener("click", () => load());
  fresh.addEventListener("click", () => navigate({ kind: "new" }));
  keep.addEventListener("click", () => {
    if (!pending || keep.disabled) return;
    clearPending();
    if (parked) return load();
    status.textContent = "저장하지 않은 변경사항이 있어요.";
    title.focus();
  });
  discard.addEventListener("click", () => {
    if (!pending || discard.disabled || doc.hidden || section.hidden) return;
    applyNavigation(pending);
  });
  form.addEventListener("input", () => {
    clearProposal();
    dirty = true;
    status.textContent = "저장하지 않은 변경사항이 있어요.";
  });
  propose.addEventListener("click", async () => {
    if (!opened || dirty || propose.disabled || proposal.hidden || doc.hidden) return;
    const mine = ++generation;
    const sourceId = encodeStudentProposalSource({ kind: "note", artifactId: opened.noteId, revisionId: opened.revisionId });
    let stop: OwnKeyStop | null = null;
    proposalRequestId ||= crypto.randomUUID();
    busy(true);
    review.textContent = "저장한 노트의 요약을 요청하고 있어요.";
    try {
      const response = await fetcher("/api/student/agent/proposals", { method: "POST", credentials: "same-origin",
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(60_000),
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "note-summary", courseKey: committedCourse, sourceId, requestId: proposalRequestId, retryOf: proposalRetryOf || undefined }) });
      if (!response.ok) {
        // DP04.27: an expired session keeps the note and the request (the retry is the same request); a refused own
        // key is the key's problem (no retry), with the key settings one step away.
        if (mine === generation && !doc.hidden && isSessionExpired(response)) { review.replaceChildren(expiredBlock(doc)); return; }
        // BK11.1: used-up credits keep 요약 제안 off like a refused key; a wait gives it back once it has passed. None was
        // charged, so the next try is a new request.
        stop = mine === generation && !doc.hidden ? await ownKeyStop(response) : null;
        if (stop) { proposalRequestId = ""; return; }
        const refusal = response.status === 503 ? await response.json().catch(() => null) : null;
        if (mine === generation && refusal?.code === "invalid_output" && refusal.retryOf === proposalRequestId) {
          proposalRetryOf = proposalRequestId;
          proposalRequestId = "";
          review.textContent = "모델 응답으로 요약을 만들 수 없었어요. 다시 요청하면 새 모델 호출 비용이 발생할 수 있어요.";
          return;
        }
        if (mine === generation && refusal?.retryable === true) proposalRequestId = "";
        throw new Error("proposal unavailable");
      }
      const step = z.object({ kind: z.literal("add-block"), sourceId: z.literal(sourceId), text: z.string().min(1) });
      const result = z.object({ proposal: z.object({ kind: z.literal("note-summary"), steps: z.array(step).min(1) }) }).parse(await response.json());
      if (mine !== generation || doc.hidden || dirty) return;
      proposedText = result.proposal.steps.map(s => s.text).join("\n");
      review.textContent = proposedText;
      apply.hidden = false;
    } catch {
      if (mine === generation && !doc.hidden) review.textContent = proposalRequestId
        ? "요청 결과를 확인할 수 없어요. 작업 기록에서 처리 여부를 확인해 주세요."
        : "모델 연결과 사용 한도를 확인한 뒤 다시 요청해 주세요.";
    } finally {
      if (mine === generation) {
        busy(false); propose.disabled = !!proposedText;
        if (stop) review.replaceChildren(...ownKeyRefusedNodes(doc, stop, propose));
      }
      // U81: a superseded request still spent, so it is announced too (proposal progress and usage are read again)
      doc.dispatchEvent(new Event("student-proposal-finished"));
    }
  });
  apply.addEventListener("click", () => {
    if (!opened || dirty || !proposedText || doc.hidden || apply.disabled || proposal.hidden) return;
    const value = [body.value, proposedText].join("\n\n");
    if (value.length > 32_000) { status.textContent = "요약을 추가하면 노트 본문 길이 제한을 넘어요."; return; }
    body.value = value;
    form.dispatchEvent(new Event("input"));
  });
  doc.defaultView?.addEventListener("beforeunload", event => {
    if (dirty || parked) event.preventDefault();
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (save.disabled || !context) return;
    // U106: a title of only spaces passes the browser's required check; name it instead of doing nothing.
    if (!title.value.trim()) { status.textContent = "노트 제목을 입력해 주세요."; title.focus(); return; }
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
