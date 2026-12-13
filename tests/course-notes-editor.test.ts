import assert from "node:assert/strict";
import test from "node:test";
import { mountCourseNotes } from "../apps/web/src/course-notes.js";

const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const context = "c".repeat(64), noteId = "a".repeat(64), revisionId = "b".repeat(64);
const note = { courseId: "course-a", noteId, revisionId, title: "Saved note", body: "Saved body" };
const rows = ["a", "b"].map(id => ({ id: `course-${id}`, name: id, schedule: null, room: null }));

class Element extends EventTarget {
  children: Element[] = [];
  value = ""; textContent = ""; hidden = false; disabled = false; className = "";
  dataset: Record<string, string> = {};
  attrs = new Map<string, string>();
  constructor(readonly tag: string, readonly ownerDocument: DocumentDouble) { super(); }
  setAttribute(name: string, value: string) { this.attrs.set(name, value); }
  append(...children: Element[]) { this.children.push(...children); }
  add(child: Element) { this.append(child); }
  replaceChildren(...children: Element[]) { this.children = children; if (this.tag === "select") this.value = ""; }
  focus() { this.ownerDocument.focused = this; }
  scrollIntoView() {}
  click() { if (!this.disabled) this.dispatchEvent(new Event("click")); }
  querySelector(selector: string): Element | null { return this.querySelectorAll(selector)[0] ?? null; }
  querySelectorAll(selector: string): Element[] {
    const matches = (node: Element) => selector === node.tag ||
      (selector.startsWith("[data-") && selector.slice(6, -1).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()) in node.dataset) ||
      (selector === '[role="status"]' && node.attrs.get("role") === "status");
    return this.children.flatMap(child => [...(matches(child) ? [child] : []), ...child.querySelectorAll(selector)]);
  }
  set innerHTML(html: string) {
    const make = (tag: string, key?: string) => {
      const element = this.ownerDocument.createElement(tag);
      if (key) element.dataset[key] = "";
      return element;
    };
    const form = make("form"), title = make("input"), body = make("textarea"), save = make("button");
    save.textContent = "노트 저장"; form.hidden = true; form.append(title, body, save);
    const status = make("p"); status.setAttribute("role", "status");
    this.children = [make("select"), make("ul"), make("button", "more"), make("button", "new"), form, status];
    if (html.includes("data-draft-guard")) {
      const guard = make("div", "draftGuard"); guard.hidden = true;
      guard.append(make("p"), make("button", "continue"), make("button", "discard"));
      this.children.push(guard);
    }
  }
}
class DocumentDouble extends EventTarget {
  hidden = false; focused?: Element; defaultView = new EventTarget();
  createElement(tag: string) { return new Element(tag, this); }
}
function fixture(t: test.TestContext) {
  const doc = new DocumentDouble(), root = new Element("section", doc);
  const oldOption = Object.getOwnPropertyDescriptor(globalThis, "Option");
  Object.defineProperty(globalThis, "Option", { configurable: true, value: class extends Element {
    constructor(text: string, value: string) { super("option", doc); this.textContent = text; this.value = value; }
  } });
  t.after(() => { if (oldOption) Object.defineProperty(globalThis, "Option", oldOption); else Reflect.deleteProperty(globalThis, "Option"); });
  const calls: Record<string, unknown>[] = [];
  const replies: Array<(response: Response) => void> = [];
  const fetcher: typeof fetch = async (_url, init) => {
    calls.push(JSON.parse(init!.body as string) as Record<string, unknown>);
    return new Promise(resolve => replies.push(resolve));
  };
  const setCourses = mountCourseNotes(root as unknown as HTMLElement, fetcher);
  const get = (selector: string) => root.querySelector(selector)!;
  const course = get("select"), form = get("form"), title = get("input"), body = get("textarea"), save = form.querySelector("button")!;
  const reply = async (value: unknown, status = 200) => { replies.shift()!(Response.json(value, { status })); await flush(); };
  const page = () => ({ context, cursor: null, notes: [{ noteId, revisionId, title: note.title }] });
  const choose = async () => {
    setCourses(rows); course.value = "course-a"; course.dispatchEvent(new Event("change")); await reply(page());
  };
  const edit = () => { title.value = "Draft title"; body.value = "Draft body\n  preserve spaces"; form.dispatchEvent(new Event("input")); };
  const submit = () => form.dispatchEvent(new Event("submit", { cancelable: true }));
  return { root, doc, get, setCourses, course, form, title, body, save, calls, reply, page, choose, edit, submit };
}

test("summary proposal pins the saved revision and only edits the draft after acceptance", async t => {
  const f = fixture(t);
  await f.choose();
  f.get("ul").querySelector("button")!.click();
  await f.reply({ note });
  f.get("[data-propose-note]").click();
  const sourceId = `note:${noteId}:${revisionId}`;
  assert.equal(f.calls.at(-1)?.sourceId, sourceId);
  assert.equal(f.calls.at(-1)?.kind, "note-summary");
  assert.equal(f.calls.at(-1)?.body, undefined);
  await f.reply({ proposal: { kind: "note-summary", steps: [{ kind: "add-block", sourceId, text: "검토할 요약" }] } });
  assert.equal(f.body.value, note.body);
  f.get("[data-apply-summary]").click();
  assert.equal(f.body.value, note.body + "\n\n검토할 요약");
  assert.equal(f.calls.length, 3);
});

const openSaved = (f: ReturnType<typeof fixture>, detail: unknown = { courseId: note.courseId, noteId, revisionId }) =>
  f.doc.dispatchEvent(new CustomEvent("student-open-saved-note", { detail }));

test("a saved assignment opens its exact revision using a fresh course context, including notes outside the first page", async t => {
  const f = fixture(t);
  f.setCourses(rows);
  openSaved(f);
  assert.equal(f.calls[0]?.action, "list");
  assert.equal(f.calls[0]?.context, undefined);
  await f.reply({ ...f.page(), notes: [] });
  assert.equal(f.calls[1]?.action, "read");
  assert.equal(f.calls[1]?.noteId, noteId);
  assert.equal(f.calls[1]?.context, context);
  await f.reply({ note });
  assert.equal(f.body.value, note.body);
  assert.equal(f.doc.focused, f.body);
});

test("an external note open respects dirty navigation and cannot display a newer revision", async t => {
  const f = fixture(t); await f.choose(); f.get("[data-new]").click(); f.edit();
  openSaved(f);
  assert.equal(f.get("[data-draft-guard]").hidden, false); assert.equal(f.calls.length, 1);
  f.get("[data-continue]").click(); assert.equal(f.body.value, "Draft body\n  preserve spaces");
  openSaved(f); f.get("[data-discard]").click(); await f.reply(f.page());
  await f.reply({ note: { ...note, revisionId: "f".repeat(64), body: "changed source" } });
  assert.equal(f.form.hidden, true); assert.equal(f.body.value, "");
  assert.match(f.get('[role="status"]').textContent, /버전/);
});

test("a saved-note open is fenced on account changes and ignores course IDs outside the current timetable", async t => {
  const f = fixture(t); f.setCourses(rows);
  openSaved(f, { courseId: "other", noteId, revisionId });
  assert.equal(f.calls.length, 0);
  assert.match(f.get('[role="status"]').textContent, /과목/);
  openSaved(f); await f.reply(f.page()); f.setCourses([], "account");
  await f.reply({ note });
  assert.equal(f.form.hidden, true); assert.equal(f.body.value, "");
});

test("a late proposal cannot return to the editor after an account change", async t => {
  const f = fixture(t);
  await f.choose();
  f.get("ul").querySelector("button")!.click();
  await f.reply({ note });
  f.get("[data-propose-note]").click();
  f.setCourses([], "account");
  await f.reply({ proposal: { kind: "note-summary", steps: [{ kind: "add-block", sourceId: f.calls.at(-1)?.sourceId, text: "old" }] } });
  f.get("[data-apply-summary]").click();
  assert.equal(f.body.value, "");
  assert.equal(f.get("[data-apply-summary]").hidden, true);
});

for (const destination of ["new", "read", "course"] as const) test(`dirty ${destination} navigation preserves the editor until explicit discard`, async t => {
  const f = fixture(t); await f.choose(); f.get("[data-new]").click(); f.edit();
  const move = () => {
    if (destination === "new") f.get("[data-new]").click();
    else if (destination === "read") f.get("ul").querySelector("button")!.click();
    else { f.course.value = "course-b"; f.course.dispatchEvent(new Event("change")); }
  };
  move();
  assert.equal(f.title.value, "Draft title");
  assert.equal(f.body.value, "Draft body\n  preserve spaces");
  assert.equal(f.course.value, "course-a");
  assert.equal(f.calls.length, 1);
  assert.equal(f.save.disabled, false);
  assert.equal(f.get("[data-draft-guard]").hidden, false);
  f.get("[data-continue]").click();
  assert.equal(f.get("[data-draft-guard]").hidden, true);
  assert.equal(f.body.value, "Draft body\n  preserve spaces");
  move(); f.get("[data-discard]").click(); f.get("[data-discard]").click();
  if (destination === "new") { assert.equal(f.title.value, ""); assert.equal(f.form.hidden, false); }
  else {
    assert.equal(f.calls.length, 2);
    assert.equal(f.course.disabled, true);
    if (destination === "read") { await f.reply({ note }); assert.equal(f.body.value, note.body); }
    else { assert.equal(f.calls[1]!.courseId, "course-b"); await f.reply(f.page()); assert.equal(f.body.value, ""); }
  }
});

test("cancelling navigation preserves save retry identity and successful save dismisses pending navigation", async t => {
  const f = fixture(t); await f.choose(); f.get("ul").querySelector("button")!.click(); await f.reply({ note }); f.edit();
  f.submit(); const first = f.calls.at(-1)!; await f.reply({}, 503);
  f.get("[data-new]").click(); f.get("[data-continue]").click(); f.submit();
  assert.equal(f.calls.at(-1)!.requestId, first.requestId);
  assert.equal(f.calls.at(-1)!.expectedRevisionId, revisionId);
  await f.reply({}, 503);
  f.get("[data-new]").click(); f.submit();
  await f.reply({ note: { ...note, title: "Draft title", body: "Draft body\n  preserve spaces" } });
  assert.equal(f.get("[data-draft-guard]").hidden, true);
  f.get("[data-discard]").click();
  assert.equal(f.title.value, "Draft title");
});

test("transient loading parks the draft but cancels navigation until its context is rechecked", async t => {
  const f = fixture(t); await f.choose(); f.get("[data-new]").click(); f.edit(); f.get("[data-new]").click();
  f.setCourses([], "loading"); f.setCourses([], "hidden");
  assert.equal(f.title.value, ""); assert.equal(f.get("[data-draft-guard]").hidden, true);
  f.setCourses(rows, "ready");
  assert.equal(f.calls.at(-1)!.context, context);
  await f.reply(f.page());
  assert.equal(f.title.value, "Draft title"); assert.equal(f.body.value, "Draft body\n  preserve spaces");
  f.get("[data-discard]").click(); assert.equal(f.title.value, "Draft title");
});

test("account invalidation erases parked and pending drafts and fences old row handlers", async t => {
  const f = fixture(t); await f.choose();
  const oldRow = f.get("ul").querySelector("button")!;
  f.get("[data-new]").click(); f.edit(); oldRow.click();
  f.setCourses([], "hidden"); f.setCourses([], "account"); f.setCourses(rows, "ready");
  assert.equal(f.title.value, ""); assert.equal(f.body.value, "");
  assert.equal(f.get("[data-draft-guard]").hidden, true);
  assert.equal(f.calls.length, 1);
  f.course.value = "course-a"; f.course.dispatchEvent(new Event("change"));
  await f.reply({ ...f.page(), context: "d".repeat(64) });
  oldRow.click(); f.get("[data-discard]").click();
  assert.equal(f.calls.length, 2);
  assert.equal(f.title.value, "");
});

test("a failed draft recheck cannot discard the parked draft through course navigation", async t => {
  const f = fixture(t); await f.choose(); f.get("[data-new]").click(); f.edit();
  f.setCourses([], "hidden"); f.setCourses(rows, "ready"); await f.reply({}, 503);
  const before = f.calls.length;
  f.course.value = "course-b"; f.course.dispatchEvent(new Event("change"));
  assert.equal(f.calls.length, before);
  assert.equal(f.course.value, "course-a");
  assert.equal(f.get("[data-draft-guard]").hidden, false);
  assert.equal(f.form.hidden, true);
  f.get("[data-continue]").click();
  assert.equal(f.calls.length, before + 1);
  assert.equal(f.calls.at(-1)!.courseId, "course-a");
  assert.equal(f.calls.at(-1)!.context, context);
  await f.reply(f.page());
  assert.equal(f.title.value, "Draft title"); assert.equal(f.body.value, "Draft body\n  preserve spaces");
  f.setCourses([], "hidden"); f.setCourses(rows, "ready"); await f.reply({}, 503);
  f.course.value = "course-b"; f.course.dispatchEvent(new Event("change")); f.get("[data-discard]").click();
  assert.equal(f.calls.at(-1)!.courseId, "course-b"); await f.reply(f.page());
  assert.equal(f.title.value, "");
});

test("save uses the committed course even if a select value changes before its change event", async t => {
  const f = fixture(t); await f.choose(); f.get("[data-new]").click(); f.edit();
  f.course.value = "course-b"; f.submit();
  assert.equal(f.calls.at(-1)!.courseId, "course-a");
  assert.equal(f.calls.at(-1)!.context, context);
  f.setCourses([], "account");
  await f.reply({ note: { ...note, title: "Late old note" } });
  assert.equal(f.title.value, ""); assert.equal(f.body.value, "");
});

// U72: the save 401s (DP04.27 keeps the text), the student signs in again. The sign-in reads the account again
// ("signed-out" holds the note); only a verified sign-in by the same account ("same-account") brings it back.
const NEW_CONTEXT = "d".repeat(64);
async function expireDuringSave(f: ReturnType<typeof fixture>) {
  await f.choose(); f.get("[data-new]").click(); f.edit(); f.submit();
  const saved = f.calls.at(-1)!;
  await f.reply({ status: "sign_in_required" }, 401);
  assert.equal(f.title.value, "Draft title");
  return saved;
}

test("red: a note typed when the login expires comes back after the same student signs in again, and saves once", async t => {
  const f = fixture(t);
  const saved = await expireDuringSave(f);
  f.setCourses([], "signed-out"); f.setCourses([], "same-account"); f.setCourses([], "loading");
  assert.equal(f.title.value, "");
  let guarded = false;
  const unload = new Event("beforeunload", { cancelable: true });
  f.doc.defaultView.dispatchEvent(unload); guarded = unload.defaultPrevented;
  assert.ok(guarded, "the unsaved-changes guard stays while the note waits for the sign-in");
  f.setCourses(rows, "ready");
  // The new session has a new course context; the old one would be refused, so the list asks without it.
  assert.equal(f.calls.at(-1)!.action, "list"); assert.equal(f.calls.at(-1)!.context, undefined);
  await f.reply({ ...f.page(), context: NEW_CONTEXT });
  assert.equal(f.title.value, "Draft title"); assert.equal(f.body.value, "Draft body\n  preserve spaces");
  assert.equal(f.form.hidden, false);
  f.submit();
  assert.deepEqual([f.calls.at(-1)!.action, f.calls.at(-1)!.context, f.calls.at(-1)!.requestId], [saved.action, NEW_CONTEXT, saved.requestId]);
});

test("a note held across the sign-in is discarded when another account signs in", async t => {
  const f = fixture(t);
  await expireDuringSave(f);
  f.setCourses([], "signed-out"); f.setCourses([], "account"); f.setCourses([], "loading"); f.setCourses(rows, "ready");
  assert.equal(f.calls.length, 2, "nothing is loaded for the other account");
  f.course.value = "course-a"; f.course.dispatchEvent(new Event("change"));
  await f.reply({ ...f.page(), context: NEW_CONTEXT });
  assert.equal(f.title.value, ""); assert.equal(f.body.value, ""); assert.equal(f.form.hidden, true);
  const unload = new Event("beforeunload", { cancelable: true });
  f.doc.defaultView.dispatchEvent(unload);
  assert.equal(unload.defaultPrevented, false);
});

test("a held note is never restored by a list that no same-account sign-in confirmed", async t => {
  const f = fixture(t);
  await expireDuringSave(f);
  // e.g. another tab signed in: this page reads a ready timetable without having verified who signed in.
  f.setCourses([], "signed-out"); f.setCourses([], "loading"); f.setCourses(rows, "ready");
  assert.equal(f.calls.length, 2, "nothing is loaded for a held note on an unconfirmed list");
  f.course.value = "course-a"; f.course.dispatchEvent(new Event("change"));
  await f.reply({ ...f.page(), context: NEW_CONTEXT });
  assert.equal(f.title.value, ""); assert.equal(f.body.value, "");
  const unload = new Event("beforeunload", { cancelable: true });
  f.doc.defaultView.dispatchEvent(unload);
  assert.equal(unload.defaultPrevented, false);
});

test("a hidden-then-shown page still restores its parked note in the same session, as before", async t => {
  const f = fixture(t);
  await expireDuringSave(f);
  f.setCourses([], "hidden"); f.setCourses(rows, "ready");
  assert.equal(f.calls.at(-1)!.context, context);
  await f.reply(f.page());
  assert.equal(f.title.value, "Draft title");
});

test("red: a title of only spaces names the empty title, focuses it and sends nothing (U106)", async t => {
  const f = fixture(t); await f.choose(); f.get("[data-new]").click();
  f.title.value = "   "; f.body.value = "Draft body"; f.form.dispatchEvent(new Event("input"));
  const before = f.calls.length;
  f.submit();
  assert.equal(f.calls.length, before, "nothing is sent");
  assert.equal(f.get('[role="status"]').textContent, "노트 제목을 입력해 주세요.");
  assert.equal(f.doc.focused, f.title, "focus goes to the title");
  assert.equal(f.body.value, "Draft body");
});
