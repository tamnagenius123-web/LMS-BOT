import { studentSourceDetailSchema, type StudentSourceDetailIntent } from "../../../../packages/contracts/src/student-source-detail.js";
import { kstTime } from "../core/kst.js";

/** A saved citation's exact location: UTF-16 offsets into the pinned original body, and the quote it must equal there. */
export type CitedSpan = { start: number; end: number; quote: string };

/** onDenied hears every refusal (401/403/404/409) after the pane has closed, with the source that was refused. */
export function mountSourceDetail(host: HTMLElement, fetcher: typeof fetch,
  onDenied: (status: number, source: StudentSourceDetailIntent["source"]) => void) {
  const doc = host.ownerDocument;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "") => {
    const node = doc.createElement(tag); node.textContent = text; return node;
  };
  const panel = el("section"), heading = el("h3"), status = el("p"), content = el("div");
  const close = el("button", "원문 닫기");
  panel.setAttribute("aria-label", "선택한 자료 원문");
  panel.hidden = true;
  panel.style.overflowWrap = "anywhere";
  heading.tabIndex = -1;
  close.type = "button";
  status.setAttribute("role", "status");
  panel.append(heading, close, status, content); host.append(panel);
  let pending: AbortController | null = null;
  let opener: HTMLElement | null = null;
  function clear() {
    pending?.abort(); pending = null; opener = null;
    panel.hidden = true; heading.textContent = status.textContent = ""; content.replaceChildren();
  }
  close.addEventListener("click", () => {
    const previous = opener; clear();
    if (previous?.isConnected && !doc.hidden) previous.focus();
  });
  async function open(intent: Omit<StudentSourceDetailIntent, "requestId">, button: HTMLElement, cited?: CitedSpan) {
    clear();
    if (doc.hidden) return;
    const controller = new AbortController(); pending = controller; opener = button;
    panel.hidden = false; heading.textContent = "원문"; heading.focus();
    status.textContent = "원문을 불러오고 있어요…";
    const current = () => pending === controller && !doc.hidden;
    try {
      const response = await fetcher("/api/student/source-detail", { method: "POST", credentials: "same-origin",
        cache: "no-store", redirect: "error", headers: { "content-type": "application/json" },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
        body: JSON.stringify({ requestId: crypto.randomUUID(), ...intent }) });
      if (!current()) return;
      if (!response.ok) {
        if ([401, 403, 404, 409].includes(response.status)) {
          // A refusal never leaves the loading sentence behind: the pane closes and focus goes back to what opened it.
          const previous = opener; clear();
          if (previous?.isConnected) previous.focus();
          onDenied(response.status, intent.source); return;
        }
        status.textContent = "원문을 불러오지 못했어요. 다시 열어 주세요.";
        return;
      }
      const detail = studentSourceDetailSchema.parse(await response.json());
      if (!current()) return;
      if (detail.notebookId !== intent.notebookId || detail.sourceSetRevisionId !== intent.sourceSetRevisionId ||
        detail.source.artifactId !== intent.source.artifactId || detail.source.revisionId !== intent.source.revisionId)
        throw new Error("source detail does not match the selected original");
      heading.textContent = detail.title || "제목 없는 자료";
      const observed = kstTime(detail.observedAt), observedLabel = observed === detail.observedAt ? "확인할 수 없음" : observed;
      content.append(el("p", `${detail.kind === "notice" ? "공지" : "과제"} · 수집 시각(한국): ${observedLabel}`));
      try {
        const url = new URL(detail.sourceUrl ?? "");
        if (url.protocol === "https:" && !url.username && !url.password) {
          const link = el("a", "원래 출처 열기"); link.href = url.href;
          link.target = "_blank"; link.rel = "noopener noreferrer"; content.append(link);
        }
      } catch { /* The stored original remains readable without an external link. */ }
      const original = el("p"); original.style.whiteSpace = "pre-wrap"; content.append(original);
      // Mark the citation only where the pinned body holds exactly the saved quote; never search for it elsewhere.
      let mark: HTMLElement | null = null;
      if (cited && Number.isSafeInteger(cited.start) && Number.isSafeInteger(cited.end) && cited.start >= 0 &&
          cited.end > cited.start && cited.end <= detail.body.length && detail.body.slice(cited.start, cited.end) === cited.quote) {
        mark = el("mark", cited.quote); mark.tabIndex = -1;
        original.append(detail.body.slice(0, cited.start), mark, detail.body.slice(cited.end));
      } else original.textContent = detail.body;
      content.append(el("h4", "날짜 후보 · 확정 일정이 아닙니다."));
      if (!detail.dates.length) content.append(el("p", "본문에서 확인된 날짜 후보가 없어요."));
      const dates = el("ul");
      for (const date of detail.dates) {
        const item = el("li"); item.append(el("blockquote", date.text));
        const value = date.status === "resolved" && date.date
          ? date.date + (date.endDate ? ` ~ ${date.endDate}` : "") + (date.time ? ` ${date.time}` : "")
          : "날짜 확인 필요";
        item.append(el("p", value));
        if (date.basis === "inferred" || date.basis === "relative") item.append(el("p", "원문의 기준 날짜를 바탕으로 해석한 후보입니다."));
        if (date.status === "unresolved") item.append(el("p", "원문만으로 날짜를 확정할 수 없어요. 출처에서 확인해 주세요."));
        if (date.flags.includes("midnight-day-ambiguous")) item.append(el("p", "자정이 어느 날에 해당하는지 확인이 필요해요."));
        if (date.flags.includes("time-unresolved")) item.append(el("p", "정확한 시간을 확인해 주세요."));
        dates.append(item);
      }
      content.append(dates);
      status.textContent = mark ? "인용한 부분을 표시했어요." : cited ? "원문에서 인용 위치를 확인할 수 없어요." : "원문을 불러왔어요.";
      mark?.focus();
    } catch {
      if (current()) { content.replaceChildren(); status.textContent = "원문을 불러오지 못했어요. 다시 열어 주세요."; }
    } finally { if (pending === controller) pending = null; }
  }
  return { open, clear };
}
