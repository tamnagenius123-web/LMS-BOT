import { ACCOUNT_CHANGED_EVENT } from "./account-signal.js";
import { dailyCapNodes, dailyCapStop, expiredBlock, isSessionExpired, ownKeyRefusedNodes, ownKeyStop, type DailyCapStop,
  type OwnKeyStop } from "./session-expired.js";
import { assignmentDraftSchema, matchesAssignmentBody, type AssignmentDraft } from "../../../../packages/contracts/src/student-assignment-draft.js";
import { courseNoteSchema } from "../../../../packages/contracts/src/student-course-notes.js";
import { sendRating, type RatingReason, type SendResult } from "./feedback.js";
import { paidActionFinished } from "./usage.js";
import { displayQuote, htmlText } from "../core/html-text.js";

/** A non-OK draft response; the status decides whether the dialog is withdrawn or only one step stops. */
class DraftRequestError extends Error {
  constructor(readonly status: number, readonly stop: OwnKeyStop | null = null, readonly cap: DailyCapStop | null = null) {
    super("draft unavailable");
  }
}

interface AssignmentPin { courseKey: string; artifactId: string; revisionId: string }
export interface SavedAssignmentNote { courseId: string; noteId: string; revisionId: string }

// Reopening an exact original in this document reuses its generation admission after a lost reply.
const admissions = new WeakMap<Document, Map<string, string>>();

// U73: while a request is still being written (202), the same request is re-sent to read the stored record (never a new
// model call: the server admitted it once), every POLL_MS up to POLL_LIMIT times; then the button returns with that request.
const POLL_MS = 5_000, POLL_LIMIT = 24;
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export function mountAssignmentDraft(parent: HTMLElement, ref: AssignmentPin, originalBody: string,
  isCurrent: () => boolean, openSavedNote: (ref: SavedAssignmentNote) => void, fetcher: typeof fetch = fetch,
  wait: (ms: number) => Promise<void> = pause): () => void {
  const doc = parent.ownerDocument, section = doc.createElement("section"), preview = doc.createElement("div");
  const generate = doc.createElement("button"), save = doc.createElement("button"), open = doc.createElement("button");
  const status = doc.createElement("p");
  // DP04.5 (#1037): the refinement (PD01, POST /refine) — its own paid click after a first draft. The first draft stays
  // shown and savable; the refinement is a second draft that cites the same original and is never submitted from here.
  const refine = doc.createElement("button"), refinedPreview = doc.createElement("div"), saveRefined = doc.createElement("button");
  // TF02 (DP04.5): each draft whose generation recorded a run can be rated; without a runId there is no control.
  const firstRating = doc.createElement("div"), refinedRating = doc.createElement("div");
  section.setAttribute("aria-label", "과제 초안");
  status.setAttribute("role", "status");
  generate.type = save.type = open.type = refine.type = saveRefined.type = "button";
  generate.textContent = "과제 원문을 내 모델에 보내 초안 만들기";
  save.textContent = "내 강의 노트로 저장"; open.textContent = "저장한 강의 노트 열기";
  refine.textContent = "이 초안을 내 모델에 한 번 더 보내 다듬기"; saveRefined.textContent = "다듬은 초안을 내 강의 노트로 저장";
  save.hidden = open.hidden = refine.hidden = saveRefined.hidden = true;
  firstRating.hidden = refinedRating.hidden = true;
  section.append(generate, status, preview, firstRating, save, refine, refinedPreview, refinedRating, saveRefined, open); parent.append(section);
  const assignment = { artifactId: ref.artifactId, revisionId: ref.revisionId }, courseId = ref.courseKey;
  const key = JSON.stringify([courseId, assignment.artifactId, assignment.revisionId]);
  let ids = admissions.get(doc);
  if (!ids) { ids = new Map(); admissions.set(doc, ids); }
  const requests = ids, lifetime = new AbortController();
  let refined: AssignmentDraft | null = null, refineId = "", saveRefinedId = "";
  let draft: AssignmentDraft | null = null, saved: SavedAssignmentNote | null = null, saveId = "";
  // U110: a hidden tab keeps the draft (the student checks the LMS original in another tab); 원문 보기 masks it until the
  // same account is confirmed, and an account change, pagehide or closing the dialog still disposes it
  const current = () => !lifetime.signal.aborted && isCurrent();
  const dialog = parent.closest("dialog");
  function dispose() {
    lifetime.abort(); draft = refined = saved = null; section.replaceChildren(); section.remove();
    doc.removeEventListener(ACCOUNT_CHANGED_EVENT, dispose);
    doc.defaultView?.removeEventListener("pagehide", dispose);
    dialog?.removeEventListener("close", dispose);
  }
  // Lost sign-in or permission: the draft and every control are withdrawn, but one line says why (DP04.9), instead of the
  // section silently vanishing. Closing the dialog still disposes it.
  function withdraw(message: string) {
    lifetime.abort(); draft = refined = saved = null;
    status.textContent = message; section.replaceChildren(status);
  }
  /** The step stopped for the session or the key (DP04.27); true when handled. The control comes back for the retry,
   *  which reuses the same request id; a refused key does not (nothing changes until the key does). BK11.1: used-up
   *  credits do not either; a wait gives the control back once it has passed, for a new request (callers reset it). */
  function stopped(error: unknown, control: HTMLButtonElement): boolean {
    if (!(error instanceof DraftRequestError)) return false;
    if (isSessionExpired(error)) { status.replaceChildren(expiredBlock(doc)); control.disabled = false; return true; }
    if (error.stop) { status.replaceChildren(...ownKeyRefusedNodes(doc, error.stop, control)); return true; }
    // U113: the daily cap refused it before dispatch: the cap and its reset, and no new paid call is offered.
    if (error.cap) { status.replaceChildren(...dailyCapNodes(doc, error.cap, control)); return true; }
    return false;
  }
  /** DP04.33: a save answered 409. The note this draft makes already exists and was edited elsewhere (another tab or
   *  device); nothing was overwritten. The draft stays on screen and the same save, which would conflict again, is not
   *  offered; the student finds the changed note in 강의 노트. True when handled. */
  function savedElsewhere(error: unknown, control: HTMLButtonElement): boolean {
    if (!(error instanceof DraftRequestError) || error.status !== 409) return false;
    control.disabled = true;
    status.textContent = "이 초안은 이미 내 강의 노트로 저장됐고, 그 노트가 다른 곳에서 바뀌었어요. 바뀐 노트를 덮어쓰지 않았어요 · 설정의 강의 노트에서 확인해 주세요.";
    return true;
  }
  doc.defaultView?.addEventListener("pagehide", dispose);
  dialog?.addEventListener("close", dispose);
  // DP04.27: drafts are held for this account only; another account takes them away with the dialog.
  doc.addEventListener(ACCOUNT_CHANGED_EVENT, dispose, { once: true });
  async function post(suffix: string, input: object) {
    const response = await fetcher("/api/student/assignment-drafts" + suffix, { method: "POST", credentials: "same-origin",
      cache: "no-store", redirect: "error", headers: { "content-type": "application/json" },
      signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(120_000)]), body: JSON.stringify({ courseId, assignment, ...input }) })
      .finally(() => paidActionFinished(doc)); // U75: today's usage is read again, whatever the answer
    if (response.status === 202) throw new DraftRequestError(202); // U73: still being written
    if (!response.ok) {
      // A refine conflict (409: this refine request was already answered differently) changes nothing about the first
      // draft, so only the refinement stops (DP04.9). A save conflict (DP04.33) keeps the draft too: the note it makes
      // was saved before and changed elsewhere since, and the gateway refused to write over that change (savedElsewhere).
      // A gone draft still withdraws the dialog. TF01.3: a spent first request (409) does not; the generate step offers a
      // new request in the same logical run instead.
      // DP04.27: an expired session (401) withdraws nothing: the drafts stay, the step says so (see stopped()).
      const stop = await ownKeyStop(response);
      if (stop) throw new DraftRequestError(response.status, stop);
      const cap = await dailyCapStop(response);
      if (cap) throw new DraftRequestError(response.status, null, cap);
      if (response.status === 403) withdraw("이 과제로 초안을 만들 권한이 없어요. 학생 계정 연결을 확인해 주세요.");
      else if (response.status === 404) dispose();
      throw new DraftRequestError(response.status);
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
    // U59: a span judged on the stored (HTML) body is quoted as the words the student reads.
    const original = htmlText(originalBody);
    for (const span of value.evidence) { const li = doc.createElement("li"); li.textContent = displayQuote(original, span); evidence.append(li); }
    return [title, body, label, evidence];
  }
  const RATED: Partial<Record<SendResult, string>> = { stored: "보냈어요. 고마워요!", duplicate: "이미 보낸 평가예요." };
  const NOT_RATED: Partial<Record<SendResult, string>> = { refused: "이 결과는 평가할 수 없어요.",
    conflict: "이미 다른 평가를 보냈어요.", invalid: "평가를 보낼 수 없어요.", unavailable: "지금은 보낼 수 없어요. 다시 눌러 주세요." };
  const REASONS: [RatingReason, string][] = [["inaccurate", "부정확해요"], ["format", "형식이 별로예요"], ["length", "길이가 안 맞아요"], ["other", "기타"]];
  /** One rating per run (POST /api/student/feedback via sendRating): 도움이 됐어요 sends at once; 아쉬워요 asks reasons
   *  first. The request id is reused on a retry; a stored or duplicate answer ends it. */
  function mountRating(host: HTMLElement, runId: string | undefined) {
    host.replaceChildren();
    host.hidden = !runId;
    if (!runId) return;
    const requestId = crypto.randomUUID(), reasons = new Set<RatingReason>();
    const label = doc.createElement("p"), up = doc.createElement("button"), down = doc.createElement("button");
    const picker = doc.createElement("div"), send = doc.createElement("button"), note = doc.createElement("p");
    label.textContent = "이 초안 어땠나요?";
    up.type = down.type = send.type = "button";
    up.textContent = "도움이 됐어요"; down.textContent = "아쉬워요"; send.textContent = "평가 보내기";
    note.setAttribute("role", "status");
    picker.hidden = true;
    for (const [reason, text] of REASONS) {
      const chip = doc.createElement("button");
      chip.type = "button"; chip.textContent = text; chip.setAttribute("aria-pressed", "false");
      chip.addEventListener("click", () => {
        if (reasons.has(reason)) reasons.delete(reason); else reasons.add(reason);
        chip.setAttribute("aria-pressed", String(reasons.has(reason)));
      });
      picker.append(chip);
    }
    picker.append(send);
    const controls = [up, down, send];
    const submit = async (rating: "up" | "down") => {
      if (!current() || controls.some(c => c.disabled)) return;
      for (const c of controls) c.disabled = true;
      const result = await sendRating({ requestId, runId, rating, reasons: rating === "down" ? [...reasons] : [], freeText: null,
        purposeContext: "assignment", inputFormat: "none" }, fetcher);
      if (!current()) return;
      if (result === "signed-out") note.replaceChildren(expiredBlock(doc));
      else note.textContent = RATED[result] ?? NOT_RATED[result] ?? "지금은 보낼 수 없어요. 다시 눌러 주세요.";
      if (!RATED[result] && result !== "refused" && result !== "conflict") for (const c of controls) c.disabled = false;
    };
    up.addEventListener("click", () => void submit("up"));
    down.addEventListener("click", () => { if (current() && !down.disabled) picker.hidden = false; });
    send.addEventListener("click", () => void submit("down"));
    host.append(label, up, down, picker, note);
  }
  generate.addEventListener("click", async () => {
    if (!current() || generate.disabled) return;
    generate.disabled = true; status.textContent = "과제 초안을 만들고 있어요.";
    const requestId = requests.get(key) ?? crypto.randomUUID(), retryOf = requests.get("retry-of:" + key);
    requests.set(key, requestId);
    try {
      let data: unknown;
      for (let poll = 0; ; poll++) {
        try { data = await post("", { requestId, ...retryOf ? { retryOf } : {} }); break; }
        catch (error) {
          if (!(error instanceof DraftRequestError && error.status === 202) || !current()) throw error;
          // U73: the first call is still running on the server. Say so, and read the stored record again with the same
          // request until it is done; a second paid call is never offered while it is being written.
          if (poll >= POLL_LIMIT) {
            status.textContent = "아직 끝나지 않았어요. 잠시 뒤 다시 누르면 같은 요청으로 확인해요 (새 유료 호출 아님).";
            generate.disabled = false;
            return;
          }
          status.textContent = "아직 만드는 중이에요. 끝나면 여기에 보여 드려요 (같은 요청이라 새 유료 호출은 없어요).";
          await wait(POLL_MS);
          if (!current()) return;
        }
      }
      if (!current()) return;
      const parsed = checkedDraft(data);
      draft = parsed;
      preview.replaceChildren(...draftNodes(parsed)); save.hidden = false; refine.hidden = false;
      preview.setAttribute("data-lms-kept", ""); // DP04.39: the student's draft, named by the connect gate before a sign-in closes it
      mountRating(firstRating, parsed.runId);
      status.textContent = "초안과 원문 근거를 검토한 뒤 노트로 저장할 수 있어요.";
    } catch (error) {
      if (error instanceof DraftRequestError && (error.stop || error.cap)) requests.set(key, crypto.randomUUID()); // nothing was charged
      if (!current() || stopped(error, generate)) return;
      // TF01.3: 409 means this request already failed after admission and is closed; it is never sent again. The next
      // click is a new paid request in the same logical run (retryOf names the first), and only the student starts it.
      // U56: 422 is an assignment with no body text. A model call cannot fix it, so the request is not offered again.
      if (error instanceof DraftRequestError && error.status === 422) {
        status.textContent = "이 과제는 본문이 비어 있어서 초안을 만들 수 없어요. LMS에서 과제 원문과 첨부파일을 확인해 주세요.";
        return;
      }
      if (error instanceof DraftRequestError && error.status === 409) {
        requests.set("retry-of:" + key, retryOf ?? requestId); requests.set(key, crypto.randomUUID());
        status.textContent = "이전 요청은 실패한 채로 닫혔어요. 다시 누르면 새 요청으로 초안을 만들어요 (새 유료 호출).";
      } else status.textContent = "초안을 확인할 수 없어요. 모델 연결과 사용 한도를 확인한 뒤 같은 요청으로 다시 시도해 주세요.";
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
    } catch (error) {
      if (current() && !stopped(error, save) && !savedElsewhere(error, save)) { save.disabled = false; status.textContent = "저장 결과를 확인할 수 없어요. 같은 초안으로 다시 저장할 수 있어요."; }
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
      mountRating(refinedRating, next.runId);
      status.textContent = "두 초안과 원문 근거를 비교한 뒤 원하는 초안을 노트로 저장할 수 있어요.";
    } catch (error) {
      if (error instanceof DraftRequestError && (error.stop || error.cap)) refineId = "";
      if (!current() || stopped(error, refine)) return;
      if (error instanceof DraftRequestError && error.status === 409) {
        // The same request would conflict again: no retry, and the first draft stays savable.
        status.textContent = "이 초안은 더 다듬을 수 없어요. 첫 초안은 그대로 있고 저장할 수 있어요.";
        refine.hidden = true;
        return;
      }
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
    } catch (error) {
      if (current() && !stopped(error, saveRefined) && !savedElsewhere(error, saveRefined)) { saveRefined.disabled = false; status.textContent = "저장 결과를 확인할 수 없어요. 같은 초안으로 다시 저장할 수 있어요."; }
    }
  });
  open.addEventListener("click", () => { if (current() && saved) openSavedNote(saved); });
  return dispose;
}
