// U59 projection, shared from packages/core since U91. Only the DOM rendering lives in the web app.
import type { HtmlText } from "../../../../packages/core/src/html-text.js";
export { displayQuote, displayRange, hasReadableText, htmlText, isHtmlBody, unreadableBodyKind, type HtmlText, type TextLink } from "../../../../packages/core/src/html-text.js";

/** The projected text of `view` as text nodes and safe links (new tab, no referrer or opener) inside `host`. A
 *  `mark` range (display offsets) is wrapped in <mark class="lms-mark">; the first mark element is returned. */
export function renderHtmlText(doc: Document, host: HTMLElement, view: HtmlText,
  mark: { start: number; end: number } | null = null): HTMLElement | null {
  const cuts = new Set([0, view.text.length]);
  for (const link of view.links) { cuts.add(link.start); cuts.add(link.end); }
  if (mark) { cuts.add(mark.start); cuts.add(mark.end); }
  const points = [...cuts].filter(n => n >= 0 && n <= view.text.length).sort((a, b) => a - b);
  let first: HTMLElement | null = null;
  const nodes: Node[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const from = points[i]!, to = points[i + 1]!;
    let node: Node = doc.createTextNode(view.text.slice(from, to));
    if (mark && from >= mark.start && to <= mark.end) {
      const marked = doc.createElement("mark");
      marked.className = "lms-mark";
      marked.append(node);
      first ??= marked;
      node = marked;
    }
    const link = view.links.find(l => from >= l.start && to <= l.end);
    if (link) {
      const anchor = doc.createElement("a");
      anchor.href = link.href;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.append(node);
      node = anchor;
    }
    nodes.push(node);
  }
  host.replaceChildren(...nodes);
  return first;
}

