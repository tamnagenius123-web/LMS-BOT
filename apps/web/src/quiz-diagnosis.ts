import { z } from "zod";
import { dialogHistory } from "./core/back.js";
import { expiredBlock, isSessionExpired } from "./live/session-expired.js";

// SK07.1: the student's own provisional quiz diagnosis (GET /api/student/quiz-diagnosis), opened from the board. It is
// read only and says what it is: item-level feedback (a wrong item to review, an item left unanswered) and provisional
// topic hypotheses, each with its uncertainty label (the threshold, a calibration experiment) and its basis. Nothing is
// written to learner memory. A 401 shows the shared expired state (DP04.27); offline offers a re-read.
const observation = z.object({ quizId: z.string(), itemId: z.string(), topic: z.string(), kind: z.enum(["wrong", "correct", "skipped"]),
  hinted: z.boolean() }).passthrough();
const diagnosis = z.discriminatedUnion("status", [z.object({ status: z.literal("no_responses") }), z.object({ status: z.literal("ok"),
  excluded: z.int().nonnegative(),
  items: z.array(z.object({ topic: z.string(), feedback: z.enum(["review_item", "unanswered"]), observation })).max(500),
  hypotheses: z.array(z.object({ topic: z.string(), status: z.literal("provisional"), observations: z.array(observation),
    basis: z.object({ unhintedWrongQuizzes: z.int(), hintedWrong: z.int(), skipped: z.int(), correct: z.int() }),
    uncertainty: z.string().min(1) })).max(100) })]);

/** Opens the diagnosis dialog when a [data-quiz-diagnosis] control inside `host` is pressed. */
export function bindQuizDiagnosis(host: HTMLElement, fetcher: typeof fetch = fetch): () => void {
  const doc = host.ownerDocument;
  // U109: the open dialog takes a Back entry (core/back.ts), so Back closes it before the view changes. 닫기, Esc and Back
  // all end in the dialog's close event, which gives focus back to its opener (DP04.59); the internal clears (a reopen,
  // teardown) close it quietly, popping the entry without moving focus.
  let shown: { dialog: HTMLDialogElement; history: ReturnType<typeof dialogHistory>; restore: boolean } | null = null;
  const p = (text: string) => { const el = doc.createElement("p"); el.textContent = text; return el; };
  const close = () => { const o = shown; if (!o) return; shown = null; o.restore = false; o.history.close(); o.dialog.remove(); };
  async function load(body: HTMLElement) {
    body.replaceChildren(p("진단을 읽고 있어요."));
    let response: Response;
    try {
      response = await fetcher("/api/student/quiz-diagnosis", { credentials: "same-origin", cache: "no-store", redirect: "error",
        signal: AbortSignal.timeout(15_000) });
    } catch {
      const retry = doc.createElement("button"); retry.type = "button"; retry.textContent = "다시 읽기";
      retry.onclick = () => void load(body);
      body.replaceChildren(p("네트워크에 연결하지 못했어요. 진단을 읽지 못했어요."), retry); return;
    }
    if (isSessionExpired(response)) { body.replaceChildren(expiredBlock(doc)); return; }
    const parsed = response.ok ? diagnosis.safeParse(await response.json().catch(() => null)) : null;
    if (!parsed?.success) { body.replaceChildren(p("지금은 진단을 읽을 수 없어요.")); return; }
    const d = parsed.data;
    if (d.status === "no_responses") { body.replaceChildren(p("아직 진단할 응답이 없어요."), p("퀴즈를 풀면 문제별로 다시 볼 곳을 알려 드려요.")); return; }
    const out: HTMLElement[] = [p("응답에서 나온 잠정 판단이에요. 내 학습 기억에는 저장하지 않아요.")];
    for (const h of d.hypotheses) {
      const box = doc.createElement("section"), title = doc.createElement("h3");
      title.textContent = "잠정 판단 · " + h.topic;
      box.append(title, p(h.uncertainty), p(`근거 · 서로 다른 퀴즈에서 틀린 응답 ${h.observations.length}개`
        + (h.basis.correct ? ` · 맞힌 응답 ${h.basis.correct}개` : "") + (h.basis.hintedWrong ? ` · 힌트를 본 뒤 틀린 응답 ${h.basis.hintedWrong}개` : "")));
      out.push(box);
    }
    if (d.items.length) {
      const list = doc.createElement("ul"); list.setAttribute("aria-label", "문제별로 다시 볼 곳");
      for (const i of d.items) {
        const li = doc.createElement("li");
        li.textContent = (i.feedback === "unanswered" ? "답하지 않은 문제 · " : "다시 볼 문제 · ") + i.topic
          + (i.observation.hinted && i.feedback === "review_item" ? " (힌트를 본 뒤 틀림)" : "");
        list.append(li);
      }
      out.push(list);
    } else if (!d.hypotheses.length) out.push(p("다시 볼 문제가 없어요."));
    if (d.excluded) out.push(p(`검증되지 않았거나 바뀐 문제의 응답 ${d.excluded}개는 빼고 봤어요.`));
    body.replaceChildren(...out);
  }
  const open = (event: MouseEvent) => {
    const control = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-quiz-diagnosis]") : null;
    if (!control) return;
    close();
    const d = doc.createElement("dialog"), entry = shown = { dialog: d, history: dialogHistory(d), restore: true };
    d.addEventListener("close", () => {
      d.remove(); if (shown === entry) shown = null;
      if (entry.restore && control.isConnected) control.focus();
    });
    d.setAttribute("aria-label", "내 퀴즈 진단");
    d.style.cssText = "max-width:min(34rem,90vw);max-height:85vh;overflow:auto;overflow-wrap:anywhere";
    const heading = doc.createElement("h2"), body = doc.createElement("div"), shut = doc.createElement("button");
    heading.textContent = "내 퀴즈 진단"; body.setAttribute("aria-live", "polite"); shut.type = "button"; shut.textContent = "닫기";
    shut.onclick = () => d.close();
    d.append(heading, body, shut); doc.body.append(d); d.showModal(); entry.history.opened();
    void load(body);
  };
  host.addEventListener("click", open);
  return () => { close(); host.removeEventListener("click", open); };
}
