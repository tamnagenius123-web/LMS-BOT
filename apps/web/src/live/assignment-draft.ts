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
  // DP04.5 (#1037): the refinement (PD01, POST /refine) — its own paid click after a first draft. The first draft stays
  // shown and savable; the refinement is a second draft that cites the same original and is never submitted from here.
  const refine = doc.createElement("button"), refinedPreview = doc.createElement("div"), saveRefined = doc.createElement("button");
  section.setAttribute("aria-label", "과제 초안");
  status.setAttribute("role", "status");
  generate.type = save.type = open.type = refine.type = saveRefined.type = "button";
  generate.textContent = "과제 원문을 내 모델에 보내 초안 만들기";
  save.textContent = "내 강의 노트로 저장"; open.textContent = "저장한 강의 노트 열기";
  refine.textContent = "이 초안을 내 모델에 한 번 더 보내 다듬기"; saveRefined.textContent = "다듬은 초안을 내 강의 노트로 저장";
  save.hidden = open.hidden = refine.hidden = saveRefined.hidden = true;
  section.append(generate, status, preview, save, refine, refinedPreview, saveRefined, open); parent.append(section);
  const assignment = { artifactId: ref.artifactId, revisionId: ref.revisionId }, courseId = ref.courseKey;
  const key = JSON.stringify([courseId, assignment.artifactId, assignment.revisionId]);
  let ids = admissions.get(doc);
  if (!ids) { ids = new Map(); admissions.set(doc, ids); }
  const requests = ids, lifetime = new AbortController();
  let refined: AssignmentDraft | null = null, refineId = "", saveRefinedId = "";
  let draft: AssignmentDraft | null = null, saved: SavedAssignmentNote | null = null, saveId = "";
  const current = () => !lifetime.signal.aborted && !doc.hidden && isCurrent();
  const dialog = parent.closest("dialog");
  function dispose() {
    lifetime.abort(); draft = refined = saved = null; section.replaceChildren(); section.remove();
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
  /** A draft is shown only when its pin is its own hash and every cited span is an exact span of this original. */
  function checkedDraft(data: unknown): AssignmentDraft {
    const parsed = assignmentDraftSchema.parse(data);
    if (parsed.draft.artifactId !== "assignment-draft/" + parsed.draftHash || !/^[a-f0-9]{64}$/.test(parsed.draft.revisionId)
      || parsed.evidence.some(span => span.sourceRef.artifactId !== assignment.artifactId
        || span.sourceRef.revisionId !== assignment.revisionId || !matchesAssignmentBody(originalBody, span))) throw new Error("draft mismatch");
    return parsed;
  }
  function draftNodes(value: AssignmentDraft): HTMLElement[] {
    const title = doc.createElement("h3"), body = doc.createElement("p"), label = doc.createElement("h4"), evidence = doc.createElement("ul");
    title.textContent = value.title; body.textContent = value.body; body.style.whiteSpace = "pre-wrap";
    label.textContent = "과제 원문의 근거";
    for (const span of value.evidence) { const li = doc.createElement("li"); li.textContent = span.text; evidence.append(li); }
    return [title, body, label, evidence];
  }
  generate.addEventListener("click", async () => {
    if (!current() || generate.disabled) return;
    generate.disabled = true; status.textContent = "과제 초안을 만들고 있어요.";
    const requestId = requests.get(key) ?? crypto.randomUUID();
    requests.set(key, requestId);
    try {
      const data = await post("", { requestId });
      if (!current()) return;
      const parsed = checkedDraft(data);
      draft = parsed;
      preview.replaceChildren(...draftNodes(parsed)); save.hidden = false; refine.hidden = false;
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
  refine.addEventListener("click", async () => {
    if (!current() || !draft || refine.disabled) return;
    const first = draft;
    refine.disabled = true; status.textContent = "초안을 다듬고 있어요. 첫 초안은 그대로 남아요.";
    refineId ||= crypto.randomUUID();
    try {
      const data = await post("/refine", { requestId: refineId, draftHash: first.draftHash });
      if (!current()) return;
      const reply = data as { first?: unknown; refined?: unknown; delivery?: { accepted?: unknown; failedGates?: unknown } };
      const baseline = checkedDraft(reply.first), next = checkedDraft(reply.refined);
      // The refinement belongs to this first draft and is still the student's to review (never accepted on its own).
      if (baseline.draftHash !== first.draftHash || reply.delivery?.accepted !== false
        || !Array.isArray(reply.delivery.failedGates) || !reply.delivery.failedGates.includes("human-approval")) throw new Error("refinement mismatch");
      refined = next;
      const mark = doc.createElement("h4");
      mark.textContent = "다듬은 초안 · 검토 전 · 제출은 직접 해요";
      refinedPreview.replaceChildren(mark, ...draftNodes(next)); saveRefined.hidden = false; refine.hidden = true;
      status.textContent = "두 초안과 원문 근거를 비교한 뒤 원하는 초안을 노트로 저장할 수 있어요.";
    } catch {
      if (!current()) return;
      status.textContent = "초안을 다듬을 수 없어요. 모델 연결과 사용 한도를 확인한 뒤 같은 요청으로 다시 시도해 주세요.";
      refine.disabled = false;
    }
  });
  saveRefined.addEventListener("click", async () => {
    if (!current() || !draft || !refined || saveRefined.disabled) return;
    const next = refined;
    saveRefined.disabled = true; saveRefinedId ||= crypto.randomUUID();
    try {
      const data = await post("/confirm", { requestId: saveRefinedId, draftHash: next.draftHash, draft: next.draft, refines: draft.draftHash });
      if (!current()) return;
      const note = courseNoteSchema.parse(data?.note);
      if (note.courseId !== courseId || note.title !== next.title || note.body !== next.body) throw new Error("note mismatch");
      saved = { courseId, noteId: note.noteId, revisionId: note.revisionId };
      open.hidden = false; status.textContent = "다듬은 초안을 내 강의 노트에 저장했어요.";
    } catch {
      if (current()) { saveRefined.disabled = false; status.textContent = "저장 결과를 확인할 수 없어요. 같은 초안으로 다시 저장할 수 있어요."; }
    }
  });
  open.addEventListener("click", () => { if (current() && saved) openSavedNote(saved); });
  return dispose;
}
