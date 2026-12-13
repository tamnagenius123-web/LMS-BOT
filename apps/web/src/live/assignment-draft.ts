import { assignmentDraftSchema, matchesAssignmentBody, type AssignmentDraft } from "../../../../packages/contracts/src/student-assignment-draft.js";
import { courseNoteSchema } from "../../../../packages/contracts/src/student-course-notes.js";

interface AssignmentPin { courseKey: string; artifactId: string; revisionId: string }
export interface SavedAssignmentNote { courseId: string; noteId: string; revisionId: string }

// Reopening an exact original in this document reuses its generation admission after a lost reply.
const admissions = new WeakMap<Document, Map<string, string>>();

export function mountAssignmentDraft(parent: HTMLElement, ref: AssignmentPin, originalBody: string,
  isCurrent: () => boolean, openSavedNote: (ref: SavedAssignmentNote) => void, fetcher: typeof fetch = fetch): () => void {
  const doc = parent.ownerDocument, section = doc.createElement("section"), preview = doc.createElement("div");
  const generate = doc.createElement("button"), save = doc.createElement("button"), open = doc.createElement("button");
  const status = doc.createElement("p");
  section.setAttribute("aria-label", "과제 초안");
  status.setAttribute("role", "status");
  generate.type = save.type = open.type = "button";
  generate.textContent = "과제 원문을 내 모델에 보내 초안 만들기";
  save.textContent = "내 강의 노트로 저장"; open.textContent = "저장한 강의 노트 열기";
  save.hidden = open.hidden = true;
  section.append(generate, status, preview, save, open); parent.append(section);
  const assignment = { artifactId: ref.artifactId, revisionId: ref.revisionId }, courseId = ref.courseKey;
  const key = JSON.stringify([courseId, assignment.artifactId, assignment.revisionId]);
  let ids = admissions.get(doc);
  if (!ids) { ids = new Map(); admissions.set(doc, ids); }
  const requests = ids, lifetime = new AbortController();
  let draft: AssignmentDraft | null = null, saved: SavedAssignmentNote | null = null, saveId = "";
  const current = () => !lifetime.signal.aborted && !doc.hidden && isCurrent();
  const dialog = parent.closest("dialog");
  function dispose() {
    lifetime.abort(); draft = saved = null; section.replaceChildren(); section.remove();
    doc.removeEventListener("visibilitychange", visibility);
    doc.defaultView?.removeEventListener("pagehide", dispose);
    dialog?.removeEventListener("close", dispose);
  }
  function visibility() { if (doc.hidden) dispose(); }
  doc.addEventListener("visibilitychange", visibility);
  doc.defaultView?.addEventListener("pagehide", dispose);
  dialog?.addEventListener("close", dispose);
  async function post(suffix: string, input: object) {
    const response = await fetcher("/api/student/assignment-drafts" + suffix, { method: "POST", credentials: "same-origin",
      cache: "no-store", redirect: "error", headers: { "content-type": "application/json" },
      signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(120_000)]), body: JSON.stringify({ courseId, assignment, ...input }) });
    if (!response.ok) {
      if ([401, 403, 404, 409].includes(response.status)) dispose();
      throw new Error("draft unavailable");
    }
    return response.json();
  }
  generate.addEventListener("click", async () => {
    if (!current() || generate.disabled) return;
    generate.disabled = true; status.textContent = "과제 초안을 만들고 있어요.";
    const requestId = requests.get(key) ?? crypto.randomUUID();
    requests.set(key, requestId);
    try {
      const data = await post("", { requestId });
      if (!current()) return;
      const parsed = assignmentDraftSchema.parse(data);
      if (parsed.draft.artifactId !== "assignment-draft/" + parsed.draftHash || !/^[a-f0-9]{64}$/.test(parsed.draft.revisionId)
        || parsed.evidence.some(span => span.sourceRef.artifactId !== assignment.artifactId
          || span.sourceRef.revisionId !== assignment.revisionId || !matchesAssignmentBody(originalBody, span))) throw new Error("draft mismatch");
      draft = parsed;
      const title = doc.createElement("h3"), body = doc.createElement("p"), label = doc.createElement("h4"), evidence = doc.createElement("ul");
      title.textContent = parsed.title; body.textContent = parsed.body; body.style.whiteSpace = "pre-wrap";
      label.textContent = "과제 원문의 근거";
      for (const span of parsed.evidence) { const li = doc.createElement("li"); li.textContent = span.text; evidence.append(li); }
      preview.replaceChildren(title, body, label, evidence); save.hidden = false;
      status.textContent = "초안과 원문 근거를 검토한 뒤 노트로 저장할 수 있어요.";
    } catch {
      if (!current()) return;
      status.textContent = "초안을 확인할 수 없어요. 모델 연결과 사용 한도를 확인한 뒤 같은 요청으로 다시 시도해 주세요.";
      generate.disabled = false;
    }
  });
  save.addEventListener("click", async () => {
    if (!current() || !draft || save.disabled) return;
    save.disabled = true; saveId ||= crypto.randomUUID();
    try {
      const data = await post("/confirm", { requestId: saveId, draftHash: draft.draftHash, draft: draft.draft });
      if (!current()) return;
      const note = courseNoteSchema.parse(data?.note);
      if (note.courseId !== courseId || note.title !== draft.title || note.body !== draft.body) throw new Error("note mismatch");
      saved = { courseId, noteId: note.noteId, revisionId: note.revisionId };
      open.hidden = false; status.textContent = "내 강의 노트에 저장했어요.";
    } catch {
      if (current()) { save.disabled = false; status.textContent = "저장 결과를 확인할 수 없어요. 같은 초안으로 다시 저장할 수 있어요."; }
    }
  });
  open.addEventListener("click", () => { if (current() && saved) openSavedNote(saved); });
  return dispose;
}
