import { z } from "zod";
import { browserRefSchema as id } from "../../../../packages/contracts/src/browser.js";
import { studentNotebookPinSchema } from "../../../../packages/contracts/src/student-notebooks.js";
import { NOTEBOOK_SELECTION_EVENT } from "./notebooks.js";

const selection = z.object({ notebookId: id, sourceSetRevisionId: id });
const ref = studentNotebookPinSchema.extend({ tenantId: id,
  anchor: z.object({ kind: z.literal("span"), start: z.int().min(0), end: z.int().positive() })
    .refine(a => a.start < a.end) });
const response = z.object({ mode: z.literal("lexical"), matches: z.array(z.object({
  ref, title: z.string().max(160), excerpt: z.string().max(240),
})).max(10) });

export function mountCourseSearch(section: HTMLElement, fetcher: typeof fetch = fetch): () => void {
  const doc = section.ownerDocument;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "") => {
    const node = doc.createElement(tag);
    node.textContent = text;
    return node;
  };
  const panel = el("section"), form = el("form"), label = el("label", "공지·과제 검색");
  const input = el("input"), submit = el("button", "검색"), status = el("p"), list = el("ol");
  input.type = "search";
  input.maxLength = 512;
  input.required = true;
  input.autocomplete = "off";
  label.append(input);
  form.append(label, submit);
  status.setAttribute("role", "status");
  panel.setAttribute("aria-label", "선택한 노트북의 공지·과제 검색");
  panel.hidden = true;
  panel.append(form, status, list);
  section.append(panel);

  let selected: z.infer<typeof selection> | null = null;
  let pending: AbortController | null = null;
  function clearResults() {
    pending?.abort();
    pending = null;
    list.replaceChildren();
    status.textContent = "";
    submit.disabled = false;
  }
  function reset() {
    clearResults();
    selected = null;
    input.value = "";
    panel.hidden = true;
  }
  section.addEventListener(NOTEBOOK_SELECTION_EVENT, event => {
    reset();
    const next = selection.safeParse((event as CustomEvent<unknown>).detail);
    if (!next.success || doc.hidden) return;
    selected = next.data;
    input.disabled = false;
    panel.hidden = false;
  });
  input.addEventListener("input", clearResults);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    clearResults();
    const query = input.value.trim();
    if (!query || !selected || doc.hidden) return;
    const controller = new AbortController();
    pending = controller;
    status.textContent = "검색 중…";
    submit.disabled = true;
    try {
      const res = await fetcher("/api/student/course-search", { method: "POST", credentials: "same-origin",
        cache: "no-store", redirect: "error", headers: { "content-type": "application/json" },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
        body: JSON.stringify({ ...selected, query, requestId: crypto.randomUUID(), limit: 10, includeExcerpts: true }) });
      if (pending !== controller) return;
      if (!res.ok) {
        if ([401, 403, 404, 409].includes(res.status)) {
          input.value = "";
          selected = null;
          input.disabled = true;
          status.textContent = res.status === 401 || res.status === 403
            ? "계정 연결을 확인한 뒤 노트북을 다시 열어 주세요." : "자료 선택이 바뀌었어요. 노트북을 다시 열어 주세요.";
        } else status.textContent = "검색 결과를 가져오지 못했어요. 다시 시도해 주세요.";
        return;
      }
      const page = response.parse(await res.json());
      if (pending !== controller || doc.hidden) return;
      for (const hit of page.matches) {
        const li = el("li");
        li.append(el("strong", hit.title || "제목 없는 자료"), el("p", hit.excerpt));
        list.append(li);
      }
      status.textContent = page.matches.length ? `검색 결과 ${page.matches.length}건` : "일치하는 공지나 과제가 없어요.";
    } catch {
      if (pending === controller) status.textContent = "검색 결과를 가져오지 못했어요. 다시 시도해 주세요.";
    } finally {
      if (pending === controller) { pending = null; submit.disabled = !selected; }
    }
  });
  doc.addEventListener("visibilitychange", () => { if (doc.hidden) reset(); });
  doc.defaultView?.addEventListener("pagehide", reset);
  return reset;
}
