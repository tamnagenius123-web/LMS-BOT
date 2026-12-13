import { z } from "zod";
import { parseNoticeClassification } from "../../../packages/contracts/src/notice-classification.js";
import { categoryLabel } from "./live/classification-labels.js";
import { displayQuote, htmlText, renderHtmlText } from "./core/html-text.js";

const notice = z.object({ artifactId: z.string().min(1), revisionId: z.string().min(1), title: z.string() });
const page = z.object({ notices: z.array(notice), cursor: z.string().min(1).nullable() });
const detail = z.object({ title: z.string(), body: z.string(), classification: z.unknown().optional() });

export function mountCourseNotices(doc: Document, fetcher: typeof fetch = fetch) {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "") => {
    const node = doc.createElement(tag);
    node.textContent = text;
    return node;
  };
  const panel = el("section");
  panel.setAttribute("aria-live", "off");
  panel.hidden = true;
  let pending: AbortController | null = null;
  function clear() {
    pending?.abort();
    pending = null;
    panel.replaceChildren();
    panel.hidden = true;
  }
  function open(courseKey: string, name: string, trigger: HTMLButtonElement) {
    if (doc.hidden) return;
    const cursors: string[] = [];
    async function show(input: { action: "list"; cursor?: string } | { action: "read"; artifactId: string; revisionId: string }) {
      clear();
      const controller = new AbortController();
      pending = controller;
      const current = () => pending === controller && !doc.hidden;
      const button = (label: string, onClick: () => void) => {
        const node = el("button", label);
        node.type = "button";
        node.addEventListener("click", () => { if (current()) onClick(); });
        return node;
      };
      const list = () => {
        const cursor = cursors.at(-1);
        void show(cursor ? { action: "list", cursor } : { action: "list" });
      };
      const status = el("p", "공지를 불러오는 중이에요.");
      status.setAttribute("role", "status");
      const heading = el("h2", name + " 공지");
      heading.tabIndex = -1;
      panel.replaceChildren(heading, button("닫기", () => { clear(); trigger.focus(); }), status);
      panel.hidden = false;
      heading.focus();
      try {
        const response = await fetcher("/api/student/course-notices", { method: "POST", credentials: "same-origin",
          cache: "no-store", redirect: "error", headers: { "content-type": "application/json", accept: "application/json" },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
          body: JSON.stringify({ requestId: crypto.randomUUID(), courseKey, ...input }) });
        if (!current()) return;
        if (!response.ok) {
          status.textContent = response.status === 409 ? "과목 연결이나 공지 상태가 바뀌었어요. 수집·연결 상태를 확인한 뒤 다시 열어 주세요."
            : response.status === 401 ? "학생 계정을 다시 연결해 주세요."
            : response.status === 403 ? "이 과목의 공지를 볼 권한이 없어요."
            : response.status === 404 ? "현재 이 과목이나 공지를 찾을 수 없어요."
            : "공지를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.";
          if (input.action === "read" && response.status === 404) panel.append(button("목록으로", list));
          return;
        }
        const value: unknown = await response.json();
        if (!current()) return;
        if (input.action === "read") {
          const found = detail.parse(value);
          const title = el("h3", found.title || "제목 없는 공지");
          title.tabIndex = -1;
          // U59: the stored body may be HTML; the student reads its text projection. Judgments use the stored body.
          const view = htmlText(found.body), body = el("p");
          renderHtmlText(doc, body, view);
          body.style.whiteSpace = "pre-wrap";
          body.style.overflowWrap = "anywhere";
          status.textContent = "";
          panel.append(title, body);
          const classification = parseNoticeClassification(found.classification, found.body);
          if (classification) {
            const details = el("dl");
            for (const { kind, evidence } of classification.categories) {
              details.append(el("dt", "분류 · " + categoryLabel[kind]), el("dd", "원문 근거 “" + displayQuote(view, evidence) + "”"));
            }
            const urgent = classification.urgency.level === "explicit_urgent";
            details.append(el("dt", "긴급도 · " + (urgent ? "긴급 명시" : "명시되지 않음")));
            for (const span of classification.urgency.evidence) details.append(el("dd", "원문 근거 “" + displayQuote(view, span) + "”"));
            panel.append(details);
          } else {
            panel.append(el("p", "분류 모름"));
          }
          panel.append(button("목록으로", list));
          if (doc.activeElement === heading) title.focus();
          return;
        }
        const found = page.parse(value);
        status.textContent = found.notices.length ? "" : found.cursor
          ? "이 과목의 공지를 더 찾을 수 있어요."
          : cursors.length ? "더 이상 표시할 공지가 없어요." : "아직 수집된 공지가 없어요.";
        if (found.notices.length) {
          const titles = el("ul");
          for (const entry of found.notices) {
            const row = el("li");
            row.append(button(entry.title || "제목 없는 공지", () => {
              void show({ action: "read", artifactId: entry.artifactId, revisionId: entry.revisionId });
            }));
            titles.append(row);
          }
          panel.append(titles);
        }
        if (cursors.length) panel.append(button("이전 페이지", () => { cursors.pop(); list(); }));
        const next = found.cursor;
        if (next) panel.append(button(found.notices.length ? "다음 페이지" : "계속 찾기", () => { cursors.push(next); list(); }));
      } catch {
        if (current()) status.textContent = "공지를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.";
      }
    }
    void show({ action: "list" });
  }
  return { panel, open, clear };
}
