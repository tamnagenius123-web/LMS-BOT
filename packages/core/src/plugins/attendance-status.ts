import { ATTENDANCE_SOURCE_LOCATOR, type AttendanceEvidence, type AttendanceStatus, type AttendanceUnconfirmedReason } from "../../../contracts/src/attendance.js";

// U33 read-only attendance reader (F3-R9, F3-R13). Card path plugins/attendance/status.ts;
// housed in core/plugins like lms-watch until it earns its own package.
// Input is the observed 출결현황 HTML (BA11 selectors); output is one status per row.
// It holds no ports and performs no interaction: a string in, plain data out.
// Judgement uses the status cell only; a progress figure in any cell is never read.

const ROOT = "xnlaltas-table";
const STATUS_CELL = "xnlaltas-table-column-attendance_status";
const STATUS_SPAN = "xnlaltas-table-column-attendance_status-inner";
const CELL_SELECTOR = `td.${STATUS_CELL}`;
const MARKERS = {
  attendance: { state: "attended", word: "출석", selector: `${CELL_SELECTOR} > span.${STATUS_SPAN}.attendance` },
  absent: { state: "not-attended", word: "결석", selector: `${CELL_SELECTOR} > span.${STATUS_SPAN}.absent` },
} as const;
// Status words seen only in the summary header, never as a row form: not judged.
const UNOBSERVED_WORDS: ReadonlySet<string> = new Set(["지각", "유고결석"]);

interface Node { tag: string; classes: ReadonlySet<string>; children: Array<Node | string> }

const VOID = new Set(["area", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "wbr"]);
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
const codePoint = (ref: string): string => String.fromCodePoint(/^#x/i.test(ref) ? Number.parseInt(ref.slice(2), 16) : Number(ref.slice(1)));
const decode = (text: string): string => text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) =>
  ref.startsWith("#") ? codePoint(ref) : ENTITIES[ref.toLowerCase()] ?? whole);

// Minimal tree builder: enough for the 출결현황 table, including omitted </td> and </tr>.
function parse(html: string): Node {
  const root: Node = { tag: "#root", classes: new Set(), children: [] };
  const stack: Node[] = [root];
  const closeTo = (tags: readonly string[], stopAt: readonly string[]): void => {
    for (let i = stack.length - 1; i > 0; i -= 1) {
      const tag = stack[i]!.tag;
      if (stopAt.includes(tag)) return;
      if (tags.includes(tag)) { stack.length = i; return; }
    }
  };
  const token = /<!--[\s\S]*?-->|<!\w[^>]*>|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+|<)/g;
  for (const [, close, open, attrs = "", text] of html.matchAll(token)) {
    const top = stack[stack.length - 1]!;
    if (text !== undefined) { top.children.push(decode(text)); continue; }
    if (close) { closeTo([close.toLowerCase()], []); continue; }
    if (!open) continue;
    const tag = open.toLowerCase();
    if (tag === "td" || tag === "th") closeTo(["td", "th"], ["tr", "table"]);
    if (tag === "tr") closeTo(["tr"], ["table"]);
    const classAttr = /(?:^|\s)class\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(attrs);
    const classes = new Set((classAttr?.[1] ?? classAttr?.[2] ?? classAttr?.[3] ?? "").split(/\s+/).filter(Boolean));
    const node: Node = { tag, classes, children: [] };
    stack[stack.length - 1]!.children.push(node);
    if (!VOID.has(tag) && !attrs.trimEnd().endsWith("/")) stack.push(node);
  }
  return root;
}

const elements = (node: Node): Node[] => node.children.filter((child): child is Node => typeof child !== "string");
function descendants(node: Node, keep: (node: Node) => boolean, into: Node[] = [], skip?: (node: Node) => boolean): Node[] {
  for (const child of elements(node)) {
    if (skip?.(child)) continue;
    if (keep(child)) into.push(child);
    descendants(child, keep, into, skip);
  }
  return into;
}
const textOf = (node: Node): string => node.children.map(child => typeof child === "string" ? child : textOf(child)).join("");
const cellText = (row: Node, cls: string): string | null => {
  const cell = elements(row).find(child => child.tag === "td" && child.classes.has(cls));
  return cell ? textOf(cell).trim() : null;
};

export function readAttendanceTable(html: string, observedAt: string): AttendanceStatus[] {
  const tables = descendants(parse(html), node => node.tag === "table" && node.classes.has(ROOT));
  const rows = tables.flatMap(table => descendants(table, node => node.tag === "tr", [], node => node.tag === "thead" || node.tag === "table"));
  return rows.filter(row => elements(row).some(cell => cell.tag === "td")).map(row => {
    const week = cellText(row, "xnlaltas-table-column-week_position");
    const lesson = cellText(row, "xnlaltas-table-column-lesson_position");
    const unconfirmed = (reason: AttendanceUnconfirmedReason, marker: string | null): AttendanceStatus => ({ state: "unconfirmed", marker, reason,
      observedAt, evidence: { sourceLocator: ATTENDANCE_SOURCE_LOCATOR, selector: CELL_SELECTOR, week, lesson } });
    const cell = elements(row).find(child => child.tag === "td" && child.classes.has(STATUS_CELL));
    if (!cell) return unconfirmed("status-cell-missing", null);
    const cellWords = textOf(cell).trim();
    const spans = elements(cell).filter(child => child.tag === "span" && child.classes.has(STATUS_SPAN));
    if (spans.length === 0) return elements(cell).length === 0 && cellWords === ""
      ? unconfirmed("status-cell-empty", null) : unconfirmed("marker-span-missing", cellWords || null);
    if (spans.length > 1) return unconfirmed("marker-ambiguous", cellWords || null);
    const span = spans[0]!;
    const word = textOf(span).trim();
    if (UNOBSERVED_WORDS.has(word)) return unconfirmed("form-unobserved", word);
    const known = (["attendance", "absent"] as const).filter(cls => span.classes.has(cls));
    if (known.length !== 1) return unconfirmed("marker-unknown-class", word || null);
    const marker = MARKERS[known[0]!];
    if (word !== marker.word) return unconfirmed("marker-text-mismatch", word || null);
    const evidence: AttendanceEvidence = { sourceLocator: ATTENDANCE_SOURCE_LOCATOR, selector: marker.selector, week, lesson };
    return marker.state === "attended"
      ? { state: "attended", marker: "출석", observedAt, evidence }
      : { state: "not-attended", marker: "결석", observedAt, evidence };
  });
}
