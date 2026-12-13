// U59: a display projection of a stored notice or assignment body. U91: shared from packages/ because the digest
// also needs it, to judge and extract dates only from text the student can read. Canvas sends announcement `message` and
// assignment `description` as HTML (tests/session-fetch.test.ts fixture; the BA11 register lists the fields only).
// The stored original and its hash stay verbatim, and body-first judgments still read it. This module only decides
// what the student reads: block tags become paragraph and line breaks, entities are decoded, links keep their text
// (and a safe http(s) or mailto target), and script, style and every attribute other than a link target are dropped.
// `source[i]` is the offset in the stored body that display character i came from, so a span judged on the stored
// body (원문 근거) can be highlighted on the projected text.

export interface TextLink { readonly start: number; readonly end: number; readonly href: string }
export interface HtmlText {
  readonly text: string;
  readonly links: readonly TextLink[];
  readonly source: readonly number[];
}

const HIDDEN = new Set(["script", "style", "template", "noscript", "head", "title", "iframe", "object", "svg", "math"]);
const PARAGRAPH = new Set(["p", "div", "section", "article", "header", "footer", "blockquote", "pre", "table",
  "ul", "ol", "dl", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "figure", "address"]);
const LINE = new Set(["br", "li", "tr", "dt", "dd", "caption"]);
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", middot: "·",
  hellip: "…", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•", copy: "©" };
const markup = /<\/?[a-zA-Z][^>]*>|&(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+);/;

/** True when the stored body carries markup; a plain-text body is shown exactly as stored. */
export function isHtmlBody(body: string): boolean { return markup.test(body); }

function safeHref(raw: string): string | null {
  const value = decodeEntities(raw).trim();
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" || url.protocol === "mailto:" ? url.href : null;
  } catch { return null; }
}

function decodeEntity(entity: string): string | null {
  const name = entity.slice(1, -1);
  if (name[0] === "#") {
    const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return Number.isInteger(code) && code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
      ? String.fromCodePoint(code) : null;
  }
  return NAMED[name.toLowerCase()] ?? null;
}

function decodeEntities(value: string): string {
  return value.replace(/&(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+);/g, entity => decodeEntity(entity) ?? entity);
}

/** U108: an image's alt text, decoded and with its whitespace collapsed; null when there is none. */
function altOf(tag: string): string | null {
  const match = /\salt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(tag);
  const alt = match ? decodeEntities(match[1] ?? match[2] ?? match[3] ?? "").replace(/\s+/g, " ").trim() : "";
  return alt || null;
}

function hrefOf(tag: string): string | null {
  const match = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(tag);
  return match ? safeHref(match[1] ?? match[2] ?? match[3] ?? "") : null;
}

export function htmlText(body: string): HtmlText {
  // DP04.49: one source offset per UTF-16 unit (spans are UTF-16 offsets), not per code point.
  if (!isHtmlBody(body)) return { text: body, links: [], source: Array.from({ length: body.length }, (_, i) => i) };
  const out: string[] = [], source: number[] = [], links: TextLink[] = [];
  let hidden: string | null = null, pre = 0, link: { start: number; href: string } | null = null, pendingBreak = 0, at = 0;
  // U108: open lists (an ordered one counts its items) and the cells seen in the current table row.
  const lists: ({ next: number } | null)[] = [];
  let cells = 0;
  const trailing = () => {
    let n = 0;
    for (let i = out.length - 1; i >= 0 && out[i] === "\n"; i--) n++;
    return n;
  };
  const push = (char: string, from: number) => { out.push(char); source.push(from); };
  function emit(char: string, from: number) {
    if (pendingBreak && out.length) {
      while (out.length && out[out.length - 1] === " ") { out.pop(); source.pop(); }
      for (let n = trailing(); n < pendingBreak; n++) push("\n", from);
    }
    pendingBreak = 0;
    if (!pre && /\s/.test(char)) {
      if (!out.length || out[out.length - 1] === " " || out[out.length - 1] === "\n") return;
      char = " ";
    }
    push(char, from);
    if (link && link.start < 0) link.start = out.length - 1;
  }
  const lineBreak = (count: number) => { pendingBreak = Math.max(pendingBreak, count); };
  // U108: text the projection makes up for a tag. Every unit points at the tag's "<", so it never counts as body text.
  const generate = (text: string, from: number) => { for (let k = 0; k < text.length; k++) emit(text[k]!, from); };
  while (at < body.length) {
    if (body.startsWith("<!--", at)) {
      const close = body.indexOf("-->", at + 4);
      at = close < 0 ? body.length : close + 3;
      continue;
    }
    const tag = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*>/.exec(body.slice(at, at + 2048));
    if (tag) {
      const closing = tag[1] === "/", name = tag[2]!.toLowerCase();
      if (hidden) { if (closing && name === hidden) hidden = null; }
      else if (HIDDEN.has(name)) { if (!closing && !/\/>$/.test(tag[0])) hidden = name; }
      else {
        if (name === "pre") pre += closing ? (pre ? -1 : 0) : 1;
        if (name === "a") {
          if (!closing) { link = null; const href = hrefOf(tag[0]); if (href) link = { start: -1, href }; }
          else if (link) {
            if (link.start >= 0 && out.length > link.start) links.push({ start: link.start, end: out.length, href: link.href });
            link = null;
          }
        }
        // A list inside a list item starts on the next line, not after a paragraph gap.
        const nested = (name === "ol" || name === "ul") && lists.length > (closing ? 1 : 0);
        if (name === "ol" || name === "ul") {
          if (closing) lists.pop();
          else lists.push(name === "ol" ? { next: Number(/\sstart\s*=\s*["']?(-?\d+)/i.exec(tag[0])?.[1] ?? 1) } : null);
        }
        if (name === "tr") cells = 0;
        if (nested) lineBreak(1);
        else if (PARAGRAPH.has(name)) lineBreak(2);
        else if (LINE.has(name) && !(closing && name === "br")) {
          lineBreak(1);
          if (name === "li" && !closing) {
            const list = lists[lists.length - 1];
            generate(list ? `${list.next++}.` : "•", at); emit(" ", at); pendingBreak = 0;
          }
        }
        if ((name === "td" || name === "th") && !closing && cells++ > 0) generate(" · ", at);
        if (name === "img") { const alt = altOf(tag[0]); if (alt) generate(`[그림: ${alt}]`, at); }
      }
      at += tag[0].length;
      continue;
    }
    if (hidden) { at++; continue; }
    const entity = body[at] === "&" ? /^&(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+);/.exec(body.slice(at, at + 40)) : null;
    const decoded = entity && decodeEntity(entity[0]);
    if (decoded !== null && entity) {
      // One emit per UTF-16 unit, so an astral character keeps text and source offsets aligned.
      for (let k = 0; k < decoded.length; k++) emit(decoded[k] === "\u00a0" ? " " : decoded[k]!, at);
      at += entity[0].length;
    } else { emit(body[at]!, at); at++; }
  }
  while (out.length && /\s/.test(out[out.length - 1]!)) { out.pop(); source.pop(); }
  const length = out.length;
  return { text: out.join(""), source, links: links.filter(l => l.start < length).map(l => ({ ...l, end: Math.min(l.end, length) })) };
}

/** The display range for a span of the stored body: the projected characters that came from [start, end). */
export function displayRange(view: HtmlText, start: number, end: number): { start: number; end: number } | null {
  let from = -1, to = -1;
  for (let i = 0; i < view.source.length; i++) {
    const at = view.source[i]!;
    if (at >= start && at < end) { if (from < 0) from = i; to = i + 1; }
  }
  return from < 0 ? null : { start: from, end: to };
}

/** The words a stored-body span shows as on screen; the stored text when the span covers no projected text. */
export function displayQuote(view: HtmlText, span: { start: number; end: number; text: string }): string {
  const range = displayRange(view, span.start, span.end);
  return range ? view.text.slice(range.start, range.end) : span.text;
}

/** U91: true when the stored body has text a student can read. A body of markup alone (an image, an embed) has none. */
export function hasReadableText(body: string): boolean {
  const view = htmlText(body);
  return view.source.some((from, i) => fromBodyText(body, from) && view.text[i]!.trim().length > 0);
}
/** A display character came from body text, not from a tag (a generated bullet, number, cell separator or U108's
 *  [그림: alt] placeholder points at its tag). */
const fromBodyText = (body: string, from: number) => !/^<\/?[a-zA-Z]/.test(body.slice(from, from + 2));

const IMAGE = /<img\b/i, MEDIA = /<(?:video|audio|iframe|embed|object|picture|source)\b/i;
/** U91: what an unreadable HTML body carries instead of text: an image, other embedded media, or nothing. */
export function unreadableBodyKind(body: string): "image" | "media" | null {
  if (!isHtmlBody(body) || hasReadableText(body)) return null;
  return IMAGE.test(body) ? "image" : MEDIA.test(body) ? "media" : null;
}

/** U91: whether every character of the stored-body span [start, end) is shown to the student. A span inside a tag,
 *  an attribute (an image's alt text) or a hidden element is not: nothing may be judged or proposed from it. */
export function readableSpan(body: string): (start: number, end: number) => boolean {
  if (!isHtmlBody(body)) return (start, end) => start >= 0 && end <= body.length;
  const shown = new Uint8Array(body.length);
  for (const from of htmlText(body).source) {
    if (!fromBodyText(body, from)) continue;
    shown[from] = 1;
    // An entity is one display character; the rest of its stored characters are shown with it.
    const entity = body[from] === "&" ? /^&(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+);/.exec(body.slice(from, from + 40)) : null;
    if (entity) shown.fill(1, from, from + entity[0].length);
  }
  return (start, end) => {
    if (start < 0 || end > body.length || start >= end) return false;
    for (let k = start; k < end; k++) if (!shown[k]) return false;
    return true;
  };
}
