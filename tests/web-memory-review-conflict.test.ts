// DP04.33 slice 2: a memory edit that races another tab or device (apps/web/src/memory/review.ts). The gateway already
// refuses a stale edit (409 on revisionId/contentHash, memory-broker.ts). The student's typed statement must survive the
// refusal: the current memory is shown, the typed text is kept beside it, and the student chooses to save it over the
// current version (an edit from that version) or to discard it. A memory deleted elsewhere is named, and the typed text is
// kept so it can be copied, with nothing to save it onto.
import assert from "node:assert/strict";
import test from "node:test";
import { mountMemoryReview } from "../apps/web/src/memory/review.js";

class El extends EventTarget {
  children: El[] = []; text = ""; value = ""; hidden = false; open = false; disabled = false; type = ""; maxLength = 0;
  constructor(readonly ownerDocument: Doc, readonly tag: string) { super(); }
  get textContent(): string { return this.text + this.children.map(c => c.textContent).join(""); }
  set textContent(t: string) { this.text = t; this.children = []; }
  append(...c: El[]) { this.children.push(...c); }
  prepend(...c: El[]) { this.children.unshift(...c); }
  replaceChildren(...c: El[]) { this.text = ""; this.children = c; }
  setAttribute() {}
  focus() { this.ownerDocument.focused = this; }
  all(): El[] { return this.children.flatMap(c => [c, ...c.all()]); }
  button(label: string) { return this.all().find(e => e.tag === "button" && e.text === label); }
  click(label: string) { const b = this.button(label); assert.ok(b, "button " + label); b.dispatchEvent(new Event("click")); }
}
class Doc extends EventTarget { hidden = false; focused?: El; defaultView = new EventTarget(); createElement(tag: string) { return new El(this, tag); } }
const tick = async () => { for (let i = 0; i < 5; i++) await new Promise<void>(r => setImmediate(r)); };

const base = { operationId: "op-1", artifactId: "memory/1", contentHash: "h1", scope: { kind: "user" }, reason: null,
  expiresAt: null, evidence: [], state: "confirmed" };
const v1 = { ...base, revisionId: "r1", statement: "원래 문구" };
const v2 = { ...base, revisionId: "r2", contentHash: "h2", statement: "다른 기기에서 고친 문구" };
const page = (...items: object[]) => Response.json({ items, next: null, canManage: true, decisionPath: "/api/student/memory/decisions" });

function mount(reviews: Response[], decisions: Response[]) {
  const doc = new Doc(), section = new El(doc, "section"), sent: Record<string, unknown>[] = [];
  mountMemoryReview(section as unknown as HTMLElement, async (url, init) => {
    if (url === "/memory/review") return reviews.shift()!;
    if (url === "/api/student/memory/decisions") { sent.push(JSON.parse(String(init?.body))); return decisions.shift()!; }
    return Response.json({}, { status: 404 });
  });
  const panel = section.children[0]!;
  return { section, sent, open: async () => { panel.open = true; panel.dispatchEvent(new Event("toggle")); await tick(); } };
}
async function editTo(section: El, typed: string) {
  const area = section.all().find(e => e.tag === "textarea")!;
  area.value = typed;
  section.click("수정한 문구 저장"); await tick();
}
const typedArea = (section: El) => section.all().find(e => e.tag === "textarea" && e.value === "내가 고친 문구");

test("an edit refused because the memory changed elsewhere keeps the typed text beside the current memory", async () => {
  const { section, sent, open } = mount([page(v1), page(v2), page({ ...v2, revisionId: "r3", statement: "내가 고친 문구" })],
    [Response.json({ ok: false }, { status: 409 }), Response.json({ state: "edit-confirmed" })]);
  await open();
  await editTo(section, "내가 고친 문구");
  assert.match(section.textContent, /다른 곳에서 바뀌었어요/);
  assert.match(section.textContent, /다른 기기에서 고친 문구/, "the current memory is shown");
  assert.ok(typedArea(section), "the typed statement is kept");
  section.click("내 문구로 현재 기억 바꾸기"); await tick();
  assert.equal(sent.length, 2);
  assert.deepEqual({ revisionId: sent[1]!.revisionId, contentHash: sent[1]!.contentHash, statement: sent[1]!.statement, action: sent[1]!.action },
    { revisionId: "r2", contentHash: "h2", statement: "내가 고친 문구", action: "edit-confirmed" }, "an edit from the current version");
});

test("discarding the kept text leaves the current memory untouched", async () => {
  const { section, sent, open } = mount([page(v1), page(v2)], [Response.json({ ok: false }, { status: 409 })]);
  await open();
  await editTo(section, "내가 고친 문구");
  section.click("내 문구 버리기"); await tick();
  assert.equal(typedArea(section), undefined);
  assert.match(section.textContent, /다른 기기에서 고친 문구/);
  assert.equal(sent.length, 1);
});

test("an edit that races a delete elsewhere names the delete and keeps the typed text, with nothing to save it onto", async () => {
  const { section, open } = mount([page(v1), page()], [Response.json({ ok: false }, { status: 404 })]);
  await open();
  await editTo(section, "내가 고친 문구");
  assert.match(section.textContent, /다른 곳에서 삭제됐어요/);
  assert.ok(typedArea(section), "the typed statement is kept for copying");
  assert.equal(section.button("내 문구로 현재 기억 바꾸기"), undefined);
});

// DP04.27: the app session ends before 수정한 문구 저장 or 이 문구 저장. The card and the typed statement stay as they were,
// the refusal is the shared expired state (live/session-expired.ts), and pressing again after sign-in sends the same edit.
test("an edit refused for an expired session keeps the card and the typed text, and the same button sends it again", async () => {
  const { section, sent, open } = mount([page(v1), page({ ...v1, revisionId: "r2", statement: "내가 고친 문구" })],
    [Response.json({ status: "sign_in_required" }, { status: 401 }), Response.json({ state: "edit-confirmed" })]);
  await open();
  await editTo(section, "내가 고친 문구");
  assert.match(section.textContent, /로그인이 만료되었어요/);
  assert.ok(section.button("다시 로그인"), "offers sign-in");
  assert.ok(typedArea(section), "the typed statement stays in its own box");
  assert.match(section.textContent, /원래 문구/, "the card stays");
  section.click("수정한 문구 저장"); await tick();
  assert.equal(sent.length, 2);
  assert.deepEqual([sent[1]!.statement, sent[1]!.revisionId, sent[1]!.action], ["내가 고친 문구", "r1", "edit-confirmed"]);
});

test("a proposal kept after the session ended keeps the card and offers sign-in", async () => {
  const proposed = { ...v1, state: "proposed" };
  const { section, sent, open } = mount([page(proposed)], [Response.json({ status: "sign_in_required" }, { status: 401 })]);
  await open();
  section.click("이 문구 저장"); await tick();
  assert.match(section.textContent, /로그인이 만료되었어요/);
  assert.ok(section.button("이 문구 저장"), "the proposal's buttons stay");
  assert.equal(sent.length, 1);
});

// U106: a statement of only spaces is never sent; the pane names it and focuses the field instead of doing nothing.
test("red: saving an edited statement of only spaces names it, focuses the field and sends nothing", async () => {
  const { section, sent, open } = mount([page(v1)], []);
  await open();
  const area = section.all().find(e => e.tag === "textarea")!;
  area.value = "   ";
  section.click("수정한 문구 저장"); await tick();
  assert.equal(sent.length, 0);
  assert.match(section.textContent, /저장할 문구를 입력해 주세요\./);
  assert.equal(section.ownerDocument.focused, area);
});

test("red: replacing the current memory with kept text of only spaces names it and sends nothing", async () => {
  const { section, sent, open } = mount([page(v1), page(v2)], [Response.json({ ok: false }, { status: 409 })]);
  await open();
  await editTo(section, "내가 고친 문구");
  const kept = typedArea(section)!;
  kept.value = "   ";
  section.click("내 문구로 현재 기억 바꾸기"); await tick();
  assert.equal(sent.length, 1, "only the refused edit was sent");
  assert.match(section.textContent, /저장할 문구를 입력해 주세요\./);
  assert.equal(section.ownerDocument.focused, kept);
});
