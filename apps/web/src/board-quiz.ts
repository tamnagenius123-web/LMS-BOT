import { expiredBlock, isOwnKeyRefused, isSessionExpired, ownKeyRefusedNodes } from "./live/session-expired.js";
import { z } from "zod";
import { courseNotePageSchema } from "../../../packages/contracts/src/student-course-notes.js";
import { encodeStudentProposalSource } from "../../../packages/contracts/src/student-proposal-source.js";
import type { AppContext } from "./core/types.js";

const quiz = z.object({ proposal: z.object({ kind: z.literal("board-quiz"), title: z.string().max(320),
  steps: z.array(z.object({ kind: z.literal("add-card"), sourceId: z.string(), title: z.string().min(1), text: z.string().min(1) })).min(1).max(8) }) });
// The owner-scoped note context also isolates attempts when options switch within one tab.
const attempts = new Map<string, string>();

export function bindBoardQuiz(host: HTMLElement, ctx: AppContext, fetcher: typeof fetch = fetch): () => void {
  const doc = host.ownerDocument;
  let dismiss: (() => void) | null = null;
  const open = (event: MouseEvent) => {
    if (ctx.model.source !== "live" || ctx.route.view !== "board" || !(event.target instanceof Element)
      || !event.target.closest("[data-live-quiz], [data-sa=quiz], [data-sb=quiz], [data-sel=quiz]")) return;
    event.stopImmediatePropagation();
    dismiss?.();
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
    const close = () => {
      cancel(); dialog.remove(); dialog.replaceChildren(); dismiss = null;
    };
    dismiss = close;
    dialog.addEventListener("cancel", close);
    dialog.querySelector("[data-close]")!.addEventListener("click", close);
    const start = () => { cancel(); pending = new AbortController(); return pending; };
    const post = async (path: string, body: object, ctl: AbortController) => {
      const response = await fetcher("/api/student/" + path, { method: "POST", credentials: "same-origin",
        cache: "no-store", redirect: "error", headers: { "content-type": "application/json" },
        signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(120_000)]), body: JSON.stringify(body) });
      if (!response.ok) {
        // DP04.27: the shared expired state and the own-key refusal, not a closed dialog.
        if (isSessionExpired(response)) throw new Error("expired");
        if (path === "agent/proposals" && await isOwnKeyRefused(response)) throw new Error("own-key");
        const failure = response.status === 503 && path === "agent/proposals" ? await response.json().catch(() => null) : null;
        if (failure?.code === "agent_unavailable" && failure.retryable === true) throw new Error("unfunded");
        throw new Error(String(response.status));
      }
      return response.json();
    };
    function failed(error: unknown) {
      cards.replaceChildren();
      // The course and note stay selected; the retry after sign-in reuses the same request id (attempts).
      if (error instanceof Error && error.message === "expired") { status.replaceChildren(expiredBlock(doc)); return; }
      if (error instanceof Error && error.message === "own-key") { status.replaceChildren(...ownKeyRefusedNodes(doc)); return; }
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
    notes.onchange = () => { cancel(); cards.replaceChildren(); status.textContent = ""; generate.disabled = !notes.value; };
    generate.onclick = async () => {
      if (!notes.value || !context || generate.disabled) return;
      const ctl = start(), sourceId = notes.value, courseKey = courses.value;
      const key = context + "/" + sourceId, requestId = attempts.get(key) ?? crypto.randomUUID();
      attempts.set(key, requestId); generate.disabled = true; more.disabled = true; notes.disabled = true;
      status.textContent = "선택한 노트로 퀴즈를 만들고 있어요.";
      try {
        const data = await post("agent/proposals", { kind: "board-quiz", requestId, courseKey, sourceId }, ctl);
        if (pending !== ctl) return;
        const { proposal } = quiz.parse(data);
        if (proposal.steps.some(step => step.sourceId !== sourceId)) throw new Error("409");
        const page = await post("course-notes", { action: "list", courseId: courseKey, context, requestId: crypto.randomUUID() }, ctl);
        if (pending !== ctl) return;
        if (courseNotePageSchema.parse(page).context !== context) throw new Error("409");
        for (const step of proposal.steps) {
          const card = doc.createElement("li"), title = doc.createElement("strong"), body = doc.createElement("p");
          title.textContent = step.title; body.textContent = step.text; body.style.whiteSpace = "pre-wrap";
          const accept = doc.createElement("button"); accept.type = "button"; accept.textContent = "이 화면에서 카드 수락";
          accept.onclick = () => { accept.disabled = true; accept.textContent = "수락한 카드"; };
          card.append(title, body, accept); cards.append(card);
        }
        status.textContent = proposal.title + " · 이 화면에서만 검토해요.";
      } catch (error) {
        if (error instanceof Error && error.message === "unfunded") attempts.delete(key);
        if (pending === ctl) {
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
    doc.body.append(dialog);
    dialog.showModal();
  };
  const clear = () => dismiss?.();
  const visibility = () => { if (doc.hidden) clear(); };
  const offRoute = ctx.onRoute(clear);
  const offState = ctx.subscribe(model => { if (model.availability.courses.state !== "ok") clear(); });
  host.addEventListener("click", open, true);
  doc.addEventListener("visibilitychange", visibility); doc.defaultView?.addEventListener("pagehide", clear);
  return () => {
    clear(); offRoute(); offState(); host.removeEventListener("click", open, true);
    doc.removeEventListener("visibilitychange", visibility); doc.defaultView?.removeEventListener("pagehide", clear);
  };
}
