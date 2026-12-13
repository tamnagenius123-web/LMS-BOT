import { z } from "zod";

// MY07.3: the generated notebook answer. It is labelled as generated and kept apart from the source quotes; every
// sentence carries chips that open the exact cited span of the pinned original (the MY07.2 span landing).
const span = z.object({ kind: z.literal("span"), start: z.int().min(0), end: z.int().positive() }).refine(a => a.start < a.end);
const citation = z.object({
  evidence: z.object({ tenantId: z.string().max(256), artifactId: z.string().max(256), revisionId: z.string().max(256), anchor: span }),
  quote: z.string().min(1).max(2000), stale: z.boolean(),
}).refine(c => c.quote.length === c.evidence.anchor.end - c.evidence.anchor.start);
export type AnswerCitation = z.infer<typeof citation>;
const sentences = z.array(z.object({ text: z.string().min(1).max(600), citations: z.array(citation).min(1).max(3) })).min(1).max(12);
const reasons = ["no_route", "budget_wait", "reauth_required", "provider_failed", "invalid_output", "no_verified_sentence"] as const;
export const askResponseSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("generated"), passages: z.array(citation).min(1).max(10),
    answer: z.object({ sentences, dropped: z.int().nonnegative(), model: z.string().min(1).max(200) }) }),
  z.object({ status: z.literal("passages_only"), reason: z.enum(reasons), passages: z.array(citation).min(1).max(10) }),
]);
export const savedAnswerSchema = z.object({ model: z.string().min(1).max(200), sentences });
export type GeneratedSentences = z.infer<typeof sentences>;

const FALLBACK: Record<(typeof reasons)[number], string> = {
  no_route: "답변을 생성할 모델 연결이 없어요.",
  budget_wait: "오늘 쓸 수 있는 사용 한도에 닿아 답변을 생성하지 않았어요.",
  reauth_required: "내 게이트웨이 키가 거부되었거나 취소돼 답변을 생성하지 않았어요.",
  provider_failed: "모델이 응답하지 않아 답변을 생성하지 못했어요.",
  invalid_output: "모델 답변의 형식이 맞지 않아 표시하지 않았어요.",
  no_verified_sentence: "원문으로 확인되는 문장이 없어 생성된 답변을 표시하지 않았어요.",
};
export function fallbackMessage(reason: (typeof reasons)[number]): string {
  return FALLBACK[reason] + " 확인된 원문 인용만 보여 드려요.";
}

/** Renders the generated sentences with chips; `open` lands on the cited span. */
export function renderGeneratedAnswer(doc: Document, answer: { sentences: GeneratedSentences; dropped?: number },
  open: (cited: AnswerCitation, chip: HTMLButtonElement) => void): HTMLElement {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "") => {
    const node = doc.createElement(tag); node.textContent = text; return node;
  };
  const section = el("section");
  section.setAttribute("aria-label", "생성된 답변");
  section.append(el("h4", "생성된 답변"),
    el("p", "AI가 선택한 원문만으로 쓴 답변이에요. 각 문장의 근거를 눌러 원문을 확인해 주세요."));
  const list = el("ol");
  let n = 0;
  for (const sentence of answer.sentences) {
    const item = el("li"), text = el("span", sentence.text);
    item.append(text);
    for (const cited of sentence.citations) {
      const chip = el("button", `근거 ${++n}`);
      chip.type = "button";
      chip.title = cited.quote;
      chip.setAttribute("aria-label", `근거 ${n} 원문 열기${cited.stale ? " (저장 당시 버전)" : ""}`);
      chip.addEventListener("click", () => open(cited, chip));
      item.append(" ", chip);
      if (cited.stale) item.append(el("small", " 더 최신 원문이 있어요."));
    }
    list.append(item);
  }
  section.append(list);
  if (answer.dropped) section.append(el("p", `원문으로 확인되지 않은 문장 ${answer.dropped}개는 뺐어요.`));
  return section;
}
