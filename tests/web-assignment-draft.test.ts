import assert from "node:assert/strict";
import test from "node:test";
import { mountAssignmentDraft, type SavedAssignmentNote } from "../apps/web/src/live/assignment-draft.js";

class Node extends EventTarget {
  children: Node[] = [];
  parent: Node | null = null;
  disabled = false; hidden = false; textContent = ""; style: Record<string, string> = {};
  constructor(readonly ownerDocument: Doc, readonly tag: string) { super(); }
  append(...nodes: Node[]) { for (const n of nodes) { n.parent = this; this.children.push(n); } }
  replaceChildren(...nodes: Node[]) { this.children = []; this.append(...nodes); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(n => n !== this); }
  setAttribute() {}
  closest(tag: string): Node | null { return this.tag === tag ? this : this.parent?.closest(tag) ?? null; }
  find(text: string): Node | undefined { return this.textContent === text ? this : this.children.map(n => n.find(text)).find(Boolean); }
}
class Doc extends EventTarget {
  hidden = false;
  createElement(tag: string) { return new Node(this, tag); }
}
const tick = () => new Promise<void>(r => setImmediate(r));
const pin = { artifactId: "raw/task", revisionId: "r1" }, courseId = "course-a", body = "📚 이 자료를 비교하세요.";
const draftHash = "a".repeat(64), draft = { artifactId: "assignment-draft/" + draftHash, revisionId: "b".repeat(64) };
const quote = { sourceRef: pin, start: 3, end: 7, text: body.slice(3, 7) };
const answer = { draftHash, draft, title: "과제 초안", body: "<img>과제 본문", evidence: [quote] };
const note = { courseId, noteId: "c".repeat(64), revisionId: "d".repeat(64), title: answer.title, body: answer.body };
function fixture() {
  const doc = new Doc(), dialog = doc.createElement("dialog");
  const calls: { path: string; data: Record<string, unknown>; resolve: (r: Response) => void }[] = [];
  let opened: SavedAssignmentNote | null = null, current = true;
  const mount = () => mountAssignmentDraft(dialog as unknown as HTMLElement, { courseKey: courseId, ...pin }, body, () => current,
    ref => { opened = ref; }, (path, init) => new Promise(resolve => calls.push({ path: String(path), data: JSON.parse(String(init?.body)), resolve })));
  const dispose = mount();
  const click = (text: string) => { const button = dialog.find(text); assert.ok(button && !button.hidden && !button.disabled);
    button.dispatchEvent(new Event("click")); };
  return { dialog, doc, calls, mount, dispose, click, change: () => { current = false; }, opened: () => opened };
}
const generate = "과제 원문을 내 모델에 보내 초안 만들기", save = "내 강의 노트로 저장", open = "저장한 강의 노트 열기";

test("paid generation and saving need separate clicks; only an exact confirmed note reference opens", async () => {
  const f = fixture(); assert.equal(f.calls.length, 0);
  f.click(generate); assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0]!.path, "/api/student/assignment-drafts"); assert.deepEqual(f.calls[0]!.data.assignment, pin);
  f.calls[0]!.resolve(Response.json(answer)); await tick();
  assert.ok(f.dialog.find(answer.body)); assert.ok(f.dialog.find(quote.text)); assert.equal(f.calls.length, 1);
  f.click(save); const confirm = f.calls[1]!;
  assert.equal(confirm.path, "/api/student/assignment-drafts/confirm");
  assert.deepEqual(confirm.data, { courseId, assignment: pin, requestId: confirm.data.requestId, draftHash, draft });
  confirm.resolve(new Response(null, { status: 503 })); await tick(); f.click(save);
  assert.deepEqual(f.calls[2]!.data, confirm.data);
  f.calls[2]!.resolve(Response.json({ note })); await tick(); assert.equal(f.opened(), null);
  f.click(open); assert.deepEqual(f.opened(), { courseId, noteId: note.noteId, revisionId: note.revisionId });
});

test("foreign source, mismatched content, split surrogate and invalid draft pin never expose a preview or enable saving", async () => {
  for (const invalid of [
    { ...answer, evidence: [{ ...quote, sourceRef: { ...pin, revisionId: "other" } }] },
    { ...answer, evidence: [{ ...quote, text: "other" }] },
    { ...answer, evidence: [{ ...quote, start: 0, end: 1, text: body.slice(0, 1) }] },
    { ...answer, draft: { ...draft, artifactId: "foreign" } },
  ]) {
    const f = fixture(); f.click(generate); f.calls[0]!.resolve(Response.json(invalid)); await tick();
    assert.equal(f.dialog.find(answer.body), undefined); assert.equal(f.dialog.find(save)?.hidden, true);
  }
});

test("a conflicting save withdraws the preview and a different note never gets an open control", async () => {
  for (const response of [new Response(null, { status: 409 }), Response.json({ note: { ...note, courseId: "another" } })]) {
    const f = fixture(); f.click(generate); f.calls[0]!.resolve(Response.json(answer)); await tick();
    f.click(save); f.calls[1]!.resolve(response); await tick();
    if (response.status === 409) assert.equal(f.dialog.children.length, 0);
    assert.notEqual(f.dialog.find(open)?.hidden, false); assert.equal(f.opened(), null);
  }
});

test("an ambiguous request reuses its paid admission on reopening; closing, hiding and stale epochs suppress late replies", async () => {
  const f = fixture(); f.click(generate);
  f.calls[0]!.resolve(new Response(null, { status: 503 })); await tick();
  f.dialog.dispatchEvent(new Event("close")); f.mount(); f.click(generate);
  assert.equal(f.calls[0]!.data.requestId, f.calls[1]!.data.requestId);
  f.doc.hidden = true; f.doc.dispatchEvent(new Event("visibilitychange"));
  f.calls[1]!.resolve(Response.json(answer)); await tick();
  assert.equal(f.dialog.children.length, 0);
  f.doc.hidden = false; f.mount(); f.click(generate); f.change();
  f.calls[2]!.resolve(Response.json(answer)); await tick();
  assert.equal(f.dialog.find(answer.body), undefined);
});
