import { ACCOUNT_CHANGED_EVENT } from "./live/account-signal.js";
import { expiredBlock, isSessionExpired, ownKeyRefusedNodes, ownKeyStop, type OwnKeyStop } from "./live/session-expired.js";
import { z } from "zod";
import { courseNotePageSchema } from "../../../packages/contracts/src/student-course-notes.js";
import { encodeStudentProposalSource } from "../../../packages/contracts/src/student-proposal-source.js";
import type { AppContext } from "./core/types.js";
import { dialogHistory } from "./core/back.js";
import { openerPlace, standIn } from "./core/dialogs.js";

// SK05.3: a quiz card carries its stored item's answer-free attempt view (id, revisions, prompt, choices, topic).
const attemptItem = z.object({ id: z.string().min(1), revision: z.string().min(1), sourceRevision: z.string().min(1),
  prompt: z.string().min(1), choices: z.array(z.string().min(1)).min(2).max(8), topic: z.string() });
const quiz = z.object({ proposal: z.object({ kind: z.literal("board-quiz"), title: z.string().max(320),
  steps: z.array(z.object({ kind: z.literal("add-card"), sourceId: z.string(), title: z.string().min(1), text: z.string().min(1),
    quizId: z.string().min(1).optional(), item: attemptItem.optional() })).min(1).max(8) }) });
const revealSchema = z.object({ status: z.enum(["admitted", "repeat"]), reveal: z.object({
  outcome: z.enum(["correct", "incorrect", "skipped"]), correctChoice: z.int().nullable(), answer: z.string(),
  acceptedAnswers: z.array(z.string()), anchors: z.array(z.object({ anchor: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("body") }), z.object({ kind: z.literal("page"), page: z.number() }),
    z.object({ kind: z.literal("time"), startSeconds: z.number(), endSeconds: z.number() }),
    z.object({ kind: z.literal("span"), start: z.number(), end: z.number() })]) }).passthrough()) }) });
const OUTCOME = { correct: "맞았어요", incorrect: "틀렸어요", skipped: "건너뛰었어요" } as const;
const whereOf = (a: z.infer<typeof revealSchema>["reveal"]["anchors"][number]["anchor"]) => a.kind === "span"
  ? `노트의 ${a.start + 1}–${a.end}번째 글자` : a.kind === "page" ? `${a.page}쪽` : a.kind === "time" ? `${a.startSeconds}–${a.endSeconds}초` : "노트 본문";
// The owner-scoped note context also isolates attempts when options switch within one tab.
const attempts = new Map<string, { requestId?: string; retryOf?: string }>();
const invalidQuiz = "모델 응답으로 퀴즈를 만들 수 없었어요. 다시 요청하면 새 모델 호출 비용이 발생할 수 있어요.";
// U63: the quiz a request id delivered, kept per (context, note) for this page, so asking again shows the same cards
// instead of re-sending the admitted request id (the gateway answers that with 409). A generation keeps running after
// its dialog closes; a failed ask is not kept.
type Quiz = z.infer<typeof quiz>["proposal"];
const delivered = new Map<string, Promise<Quiz>>();
// U63: each card's attempt key and recorded answer, by quiz item revision, so a reopened card shows what was recorded
// and a retry still reuses its key (nothing new is stored).
const answers = new Map<string, { attemptKey: string; hintShown: boolean; choice: number | null; lines: string[] | null }>();

export function bindBoardQuiz(host: HTMLElement, ctx: AppContext, fetcher: typeof fetch = fetch): () => void {
  const doc = host.ownerDocument;
  let dismiss: ((focusBack: boolean) => void) | null = null;
  const open = (event: MouseEvent) => {
    const control = ctx.model.source === "live" && ctx.route.view === "board" && event.target instanceof Element
      ? event.target.closest<HTMLElement>("[data-live-quiz], [data-sa=quiz], [data-sb=quiz], [data-sel=quiz]") : null;
    if (!control) return;
    event.stopImmediatePropagation();
    dismiss?.(false);
    const dialog = doc.createElement("dialog");
    dialog.setAttribute("aria-label", "강의 노트로 보드 퀴즈 만들기");
    dialog.style.cssText = "max-width:min(34rem,90vw);max-height:85vh;overflow:auto;overflow-wrap:anywhere";
    dialog.innerHTML = `<h2>강의 노트로 보드 퀴즈 만들기</h2><label>과목 <select aria-label="과목"></select></label>
      <label>저장된 노트 <select aria-label="저장된 노트" disabled></select></label><button type="button" data-more hidden>노트 더 보기</button>
      <button type="button" data-generate disabled>선택한 노트를 내 모델에 보내 퀴즈 제안 받기</button>
      <p role="status"></p><ol aria-label="퀴즈 카드 제안"></ol><button type="button" data-close>닫기</button>`;
    const [courses, notes] = Array.from(dialog.querySelectorAll("select")) as [HTMLSelectElement, HTMLSelectElement];
    const more = dialog.querySelector<HTMLButtonElement>("[data-more]")!, generate = dialog.querySelector<HTMLButtonElement>("[data-generate]")!;
    const status = dialog.querySelector<HTMLElement>("[role=status]")!, cards = dialog.querySelector("ol")!;
    courses.add(new Option("과목 선택", ""));
    for (const course of ctx.model.courses) courses.add(new Option(course.name, course.id));
    if (!ctx.model.courses.length) status.textContent = "시간표에서 과목을 확인한 뒤 노트를 선택할 수 있어요.";
    let context = "", cursor: string | null = null, pending: AbortController | null = null;
    const cancel = () => { pending?.abort(); pending = null; };
    // U109: the quiz takes a Back entry (core/back.ts), so Back closes it before the view changes; a generation in flight
    // keeps running (U63). 닫기, Esc and Back all end in the dialog's close event. DP04.59: that returns focus to the
    // opener, or to what stands in its place after a re-render (DP04.58); the quiet clears (a reopen, a view change,
    // pagehide, teardown) close it without moving focus.
    const history = dialogHistory(dialog), place = openerPlace(control);
    let done = false;
    // Takes the quiz off the page at once (the close event comes a task later); runs once, whichever way it closed.
    const finish = (focusBack: boolean) => {
      if (done) return; done = true;
      cancel(); dialog.remove(); dialog.replaceChildren(); if (dismiss === close) dismiss = null;
      if (focusBack) (control.isConnected ? control : standIn(doc, place))?.focus();
    };
    const close = (focusBack = true) => { history.close(); finish(focusBack); };
    dismiss = close;
    dialog.addEventListener("close", () => finish(true)); // Esc and Back
    dialog.querySelector("[data-close]")!.addEventListener("click", () => close());
    const start = () => { cancel(); pending = new AbortController(); return pending; };
    const post = async (path: string, body: object, ctl: AbortController) => {
      const response = await fetcher("/api/student/" + path, { method: "POST", credentials: "same-origin",
        cache: "no-store", redirect: "error", headers: { "content-type": "application/json" },
        signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(120_000)]), body: JSON.stringify(body) });
      if (!response.ok) {
        // DP04.27: the shared expired state and the own-key refusal, not a closed dialog.
        if (isSessionExpired(response)) throw new Error("expired");
        const stop = path === "agent/proposals" ? await ownKeyStop(response) : null;
        if (stop) throw Object.assign(new Error("own-key"), { stop });
        const failure = response.status === 503 && path === "agent/proposals" ? await response.json().catch(() => null) : null;
        if (failure?.code === "agent_unavailable" && failure.retryable === true) throw new Error("unfunded");
        if (failure?.code === "invalid_output" && "requestId" in body && failure.retryOf === body.requestId) throw new Error("invalid_output");
        if (path === "agent/proposals" && response.status === 409) throw new Error("proposal-conflict");
        throw new Error(String(response.status));
      }
      return response.json();
    };
    function failed(error: unknown) {
      cards.replaceChildren();
      // The course and note stay selected; the retry after sign-in reuses the same request id (attempts).
      if (error instanceof Error && error.message === "expired") { status.replaceChildren(expiredBlock(doc)); return; }
      // BK11.1: a wait gives 퀴즈 만들기 back once it has passed; a refused key or used-up credits keep it off.
      if (error instanceof Error && error.message === "own-key") {
        status.replaceChildren(...ownKeyRefusedNodes(doc, (error as Error & { stop: OwnKeyStop }).stop, generate)); return;
      }
      if (error instanceof Error && ["401", "403", "404", "409"].includes(error.message)) {
        close(); ctx.ui.announce("계정이나 노트 상태가 바뀌었거나 이미 처리한 요청이에요. 퀴즈를 닫았어요."); return;
      }
      status.textContent = "퀴즈 또는 저장된 노트를 읽어 오지 못했어요. 모델 연결과 사용 한도를 확인해 주세요.";
    }
    const load = async (append: boolean) => {
      const ctl = start(); cards.replaceChildren(); generate.disabled = true; more.disabled = true;
      if (!append) {
        notes.replaceChildren(new Option("노트 선택", "")); notes.disabled = true;
        more.hidden = true; cursor = null; context = "";
      }
      if (!courses.value) { status.textContent = ""; return; }
      status.textContent = "저장된 노트를 읽고 있어요.";
      try {
        const data = await post("course-notes", { action: "list", courseId: courses.value, requestId: crypto.randomUUID(),
          ...(append && { cursor, context }) }, ctl);
        if (pending !== ctl) return;
        const page = courseNotePageSchema.parse(data);
        if (append && page.context !== context) throw new Error("409");
        context = page.context; cursor = page.cursor;
        for (const note of page.notes) notes.add(new Option(note.title,
          encodeStudentProposalSource({ kind: "note", artifactId: note.noteId, revisionId: note.revisionId })));
        notes.disabled = notes.options.length < 2; more.hidden = !cursor; more.disabled = false;
        generate.disabled = !notes.value; status.textContent = notes.disabled && !cursor ? "이 과목에는 저장된 노트가 없어요." : "";
      } catch (error) { if (pending === ctl) failed(error); }
    };
    courses.onchange = () => void load(false);
    more.onclick = () => void load(true);
    notes.onchange = () => {
      cancel(); cards.replaceChildren();
      const attempt = attempts.get(context + "/" + notes.value);
      status.textContent = attempt?.retryOf && !attempt.requestId ? invalidQuiz : "";
      generate.disabled = !notes.value;
    };
    generate.onclick = async () => {
      if (!notes.value || !context || generate.disabled) return;
      const ctl = start(), sourceId = notes.value, courseKey = courses.value;
      const key = context + "/" + sourceId, attempt = attempts.get(key) ?? {};
      const requestId = attempt.requestId ??= crypto.randomUUID();
      attempts.set(key, attempt); generate.disabled = true; more.disabled = true; notes.disabled = true;
      status.textContent = "선택한 노트로 퀴즈를 만들고 있어요.";
      let asked = delivered.get(key);
      if (!asked) {
        // Not tied to this dialog: closing it or hiding the page does not abandon a paid generation.
        asked = post("agent/proposals", { kind: "board-quiz", requestId, retryOf: attempt.retryOf, courseKey, sourceId }, new AbortController())
          .then(data => quiz.parse(data).proposal);
        delivered.set(key, asked);
        // Keep only in-flight or delivered cards. The separate attempt records which request can be sent next.
        asked.catch(() => { if (delivered.get(key) === asked) delivered.delete(key); });
      }
      try {
        const proposal = await asked;
        if (pending !== ctl) return;
        if (proposal.steps.some(step => step.sourceId !== sourceId)) throw new Error("409");
        const page = await post("course-notes", { action: "list", courseId: courseKey, context, requestId: crypto.randomUUID() }, ctl);
        if (pending !== ctl) return;
        if (courseNotePageSchema.parse(page).context !== context) throw new Error("409");
        for (const step of proposal.steps) {
          if (step.quizId && step.item) { cards.append(attemptCard(step.quizId, step.item)); continue; }
          const card = doc.createElement("li"), title = doc.createElement("strong"), body = doc.createElement("p");
          title.textContent = step.title; body.textContent = step.text; body.style.whiteSpace = "pre-wrap";
          const accept = doc.createElement("button"); accept.type = "button"; accept.textContent = "이 화면에서 카드 수락";
          accept.onclick = () => { accept.disabled = true; accept.textContent = "수락한 카드"; };
          card.append(title, body, accept); cards.append(card);
        }
        status.textContent = proposal.title + " · 이 화면에서만 검토해요.";
      } catch (error) {
        // Nothing was charged: the next try is a new request (the gateway answers a reused one as already handled).
        if (error instanceof Error && attempt.requestId === requestId) {
          if (error.message === "invalid_output") {
            attempt.retryOf = requestId;
            delete attempt.requestId;
          } else if (["unfunded", "own-key"].includes(error.message)) delete attempt.requestId;
        }
        if (pending === ctl) {
          if (error instanceof Error && error.message === "invalid_output") {
            cards.replaceChildren(); status.textContent = invalidQuiz; generate.disabled = false;
            return;
          }
          failed(error);
          if (error instanceof Error && (error.message === "unfunded" || error.message === "expired")) generate.disabled = false;
          else if (error instanceof Error && error.message === "own-key") { /* nothing to retry until the key changes */ }
          else if (dialog.isConnected) status.textContent = "제안 처리 결과를 확인할 수 없어요. 추가 요청을 보내지 않았어요.";
        }
      }
      finally {
        if (pending === ctl) { notes.disabled = false; more.disabled = false; }
        doc.dispatchEvent(new Event("student-proposal-finished"));
      }
    };
    /** SK05.3: one quiz item. The answer is not here until the server scored the attempt; the attempt key is made once
     *  per card, so a retry (or a resubmit after sign-in or offline) never stores a second response. */
    function attemptCard(quizId: string, item: z.infer<typeof attemptItem>): HTMLLIElement {
      const card = doc.createElement("li"), set = doc.createElement("fieldset"), legend = doc.createElement("legend");
      const answerKey = quizId + "/" + item.id + "/" + item.revision;
      const saved = answers.get(answerKey) ?? { attemptKey: crypto.randomUUID(), hintShown: false, choice: null, lines: null };
      answers.set(answerKey, saved);
      const attemptKey = saved.attemptKey, name = "quiz-" + attemptKey;
      let hintShown = saved.hintShown;
      legend.textContent = item.prompt; set.append(legend);
      const radios = item.choices.map((choice, i) => {
        const label = doc.createElement("label"), radio = doc.createElement("input");
        radio.type = "radio"; radio.name = name; radio.value = String(i);
        label.append(radio, ` ${i + 1}. ${choice}`); label.style.display = "block"; set.append(label);
        return radio;
      });
      const hint = doc.createElement("button"), hintText = doc.createElement("p"), submit = doc.createElement("button");
      const retry = doc.createElement("button"), note = doc.createElement("p"), result = doc.createElement("div");
      hint.type = submit.type = retry.type = "button";
      hint.textContent = "힌트 보기"; submit.textContent = "답 제출"; retry.textContent = "다시 풀기"; retry.hidden = true;
      note.setAttribute("aria-live", "polite"); // the shared expired block brings its own role=status, so this one is not
      hint.onclick = () => { hintShown = saved.hintShown = true; hint.disabled = true; hintText.textContent = "주제 · " + (item.topic || "주제 없음"); };
      const lock = (locked: boolean) => { for (const r of radios) r.disabled = locked; submit.hidden = locked; retry.hidden = !locked; };
      retry.onclick = () => { result.replaceChildren(); lock(false); note.textContent = ""; };
      const show = (lines: string[]) => result.replaceChildren(...lines.map(text => { const p = doc.createElement("p"); p.textContent = text; return p; }));
      submit.onclick = async () => {
        const chosen = radios.findIndex(r => r.checked);
        submit.disabled = true; note.textContent = "답을 저장하고 있어요.";
        try {
          const data = revealSchema.parse(await post("quiz-attempts", { quizId, itemId: item.id, itemRevision: item.revision,
            sourceRevision: item.sourceRevision, choice: chosen < 0 ? null : chosen, hintShown, attemptKey }, new AbortController()));
          const { reveal } = data, lines: string[] = [OUTCOME[reveal.outcome]];
          if (data.status === "repeat") lines.push("처음 답이 기록돼 있어요");
          if (reveal.correctChoice !== null) lines.push(`정답 · ${reveal.correctChoice + 1}. ${item.choices[reveal.correctChoice] ?? reveal.answer}`);
          if (reveal.acceptedAnswers.length) lines.push("다른 정답 · " + reveal.acceptedAnswers.join(", "));
          for (const a of reveal.anchors) lines.push("근거 · " + whereOf(a.anchor));
          show(lines); Object.assign(saved, { hintShown, choice: chosen < 0 ? null : chosen, lines });
          note.textContent = ""; lock(true);
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (message === "expired") note.replaceChildren(expiredBlock(doc));
          else note.textContent = message === "409" ? "문제가 바뀌었어요. 퀴즈를 다시 만들어 주세요."
            : message === "404" ? "이 문제를 찾지 못했어요." : error instanceof TypeError ? "네트워크에 연결하지 못했어요. 답은 저장되지 않았어요."
            : "답을 저장하지 못했어요. 다시 제출해 주세요.";
        } finally { submit.disabled = false; }
      };
      set.append(hint, hintText, submit, retry, note, result); card.append(set);
      // reopened: the recorded answer, its choice and the hint as they were
      if (hintShown) { hint.disabled = true; hintText.textContent = "주제 · " + (item.topic || "주제 없음"); }
      if (saved.choice !== null && radios[saved.choice]) radios[saved.choice]!.checked = true;
      if (saved.lines) { show(saved.lines); lock(true); }
      return card;
    }
    doc.body.append(dialog);
    dialog.showModal(); history.opened();
  };
  const clear = (focusBack = false) => dismiss?.(focusBack);
  // U63: hiding the page (a phone switching apps) keeps the quiz; leaving the page (pagehide) still closes it.
  const offRoute = ctx.onRoute(() => clear());
  // A hidden page suspends the live source, which reads the timetable again on return ('loading' meanwhile): that keeps
  // the quiz. A definite loss (signed out, unavailable) closes it, and another account takes it away with what it kept.
  const offState = ctx.subscribe(model => { const state = model.availability.courses.state; if (state !== "ok" && state !== "loading") clear(true); });
  const otherAccount = () => { clear(true); delivered.clear(); answers.clear(); attempts.clear(); };
  doc.addEventListener(ACCOUNT_CHANGED_EVENT, otherAccount);
  host.addEventListener("click", open, true);
  const onPageHide = () => clear();
  doc.defaultView?.addEventListener("pagehide", onPageHide);
  return () => {
    clear(); offRoute(); offState(); host.removeEventListener("click", open, true); doc.removeEventListener(ACCOUNT_CHANGED_EVENT, otherAccount);
    doc.defaultView?.removeEventListener("pagehide", onPageHide);
  };
}
