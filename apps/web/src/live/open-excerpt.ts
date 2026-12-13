// The excerpt a student opened in a live calendar element (<lms-applied-calendar>, <lms-course-dates>), kept per
// document. An option may rebuild its whole view when a sibling read finishes (course dates arriving changes the view's
// reason line), which recreates these elements, and an element re-renders when its own page changes. Either way the
// element opens the same excerpt again instead of silently dropping the one the student asked for. A new document
// (navigation) starts with nothing open.
const opened = new WeakMap<Document, Map<string, string>>();
const memory = (doc: Document) => { let m = opened.get(doc); if (!m) opened.set(doc, m = new Map()); return m; };
/** The element's place in the view: its tag and placement attributes, so the same slot recreated finds its excerpt. */
const slot = (el: Element) => [el.localName, el.getAttribute("day") ?? "", el.getAttribute("month-day") ?? "", el.hasAttribute("calendar")].join("|");

export function rememberExcerpt(el: Element, rowKey: string): void { memory(el.ownerDocument).set(slot(el), rowKey); }
export function openedExcerpt(el: Element): string | undefined { return memory(el.ownerDocument).get(slot(el)); }
