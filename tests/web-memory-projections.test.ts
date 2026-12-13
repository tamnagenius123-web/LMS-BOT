import assert from "node:assert/strict";
import test from "node:test";
import { mountMemoryReview } from "../apps/web/src/memory/review.js";
import { mountMemoryProjections } from "../apps/web/src/memory/projections.js";

class Element extends EventTarget {
  children: Element[] = [];
  private value = "";
  hidden = false;
  open = false;
  disabled = false;
  constructor(readonly ownerDocument: FixtureDocument) { super(); }
  get textContent() { return this.value + this.children.map(child => child.textContent).join(""); }
  set textContent(text: string) { this.value = text; this.children = []; }
  append(...children: Element[]) { this.children.push(...children); }
  replaceChildren(...children: Element[]) { this.value = ""; this.children = children; }
  setAttribute() {}
  find(text: string): Element | undefined {
    if (this.value === text) return this;
    for (const child of this.children) { const found = child.find(text); if (found) return found; }
  }
}
class FixtureDocument extends EventTarget {
  hidden = false;
  defaultView = new EventTarget();
  createElement() { return new Element(this); }
}
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
const generated = (kind: string, body: string) => Response.json({ projection: {
  status: "generated", result: { body, projection: { kind } },
} });
test("the personal files request only the selected projection and distinguish empty, overflow and inaccessible reads", async () => {
  const doc = new FixtureDocument(), section = new Element(doc), requests: { kind: string; action: string }[] = [];
  const responses = [generated("user", "합성 선호"), generated("memory", ""), Response.json({
    projection: { status: "compression_proposed", proposal: { kind: "user", currentCodePoints: 1800, maximumCodePoints: 1500 } },
  }), Response.json({}, { status: 403 })];
  mountMemoryProjections(section as unknown as HTMLElement, async (url, init) => {
    assert.equal(url, "/memory/projections"); assert.equal(init?.method, "POST");
    const payload = JSON.parse(String(init?.body));
    assert.deepEqual(Object.keys(payload).sort(), ["action", "kind", "requestId"]);
    requests.push(payload);
    return responses.shift()!;
  });
  assert.equal(requests.length, 0);
  async function open(label: string) { section.find(label)!.dispatchEvent(new Event("click")); await tick(); }
  await open("나에 대해"); assert.match(section.textContent, /합성 선호/);
  await open("확정한 기억"); assert.match(section.textContent, /아직/); assert.doesNotMatch(section.textContent, /합성 선호/);
  await open("나에 대해"); assert.match(section.textContent, /한도/);
  await open("나에 대해"); assert.match(section.textContent, /권한/);
  assert.deepEqual(requests.map(r => [r.action, r.kind]), [["read-projection","user"],["read-projection","memory"],["read-projection","user"],["read-projection","user"]]);
});
test("switching accounts and hiding the document invalidate late personal file bodies", async () => {
  const doc = new FixtureDocument(), section = new Element(doc), replies: ((r: Response) => void)[] = [];
  const controller = mountMemoryProjections(section as unknown as HTMLElement, () => new Promise(resolve => replies.push(resolve)));
  const open = () => section.find("나에 대해")!.dispatchEvent(new Event("click"));
  open(); controller.changing(); open(); assert.equal(replies.length, 1);
  replies[0]!(generated("user", "previous owner")); await tick();
  assert.doesNotMatch(section.textContent, /previous owner/);
  controller.changed(); open(); assert.equal(replies.length, 2);
  doc.hidden = true; doc.dispatchEvent(new Event("visibilitychange"));
  replies[1]!(generated("user", "hidden result")); await tick();
  assert.doesNotMatch(section.textContent, /hidden result/);
  doc.hidden = false; doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(replies.length, 2);
});

test("the mounted review renders the update date only for a confirmed card with a recorded timestamp", async () => {
  const doc = new FixtureDocument(), section = new Element(doc);
  const card = { operationId: "example", artifactId: "memory", revisionId: "r1", contentHash: "hash",
    scope: { kind: "user" }, reason: null, expiresAt: null, evidence: [] };
  const date = "2026-11-21T12:00:00Z";
  let requests = 0;
  const controller = mountMemoryReview(section as unknown as HTMLElement, async url => {
    requests++;
    assert.equal(url, "/memory/review");
    return Response.json({ next: null, canManage: false, decisionPath: null, items: [
      { ...card, state: "confirmed", statement: "dated example", updatedAt: date },
      { ...card, state: "confirmed", statement: "historical example" },
      { ...card, state: "proposed", statement: "unconfirmed example", updatedAt: date },
    ] });
  });
  assert.equal(requests, 0);
  const panel = section.children[0]!;
  panel.open = true; panel.dispatchEvent(new Event("toggle")); await tick();
  assert.equal(requests, 1);
  assert.equal((section.textContent.match(/갱신일/g) ?? []).length, 1);
  assert.ok(section.textContent.includes("갱신일 · 2026년 11월 21일(토)")); // DP04.23: the KST day, not the test runner's zone
  controller.changing(); assert.doesNotMatch(section.textContent, /dated example|갱신일/);
});
