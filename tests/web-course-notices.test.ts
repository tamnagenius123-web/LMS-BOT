import assert from "node:assert/strict";
import test from "node:test";
import { mountCourseNotices } from "../apps/web/src/course-notices.js";

class Element extends EventTarget {
  children: Element[] = [];
  text = "";
  hidden = false;
  style: Record<string, string> = {};
  constructor(readonly ownerDocument: FixtureDocument) { super(); }
  get textContent(): string { return this.text + this.children.map(child => child.textContent).join(""); }
  set textContent(value: string) { this.text = value; this.children = []; }
  append(...children: Element[]) { this.children.push(...children); }
  replaceChildren(...children: Element[]) { this.text = ""; this.children = children; }
  setAttribute() {}
  focus() { this.ownerDocument.activeElement = this; }
  find(text: string): Element | undefined {
    if (this.text === text) return this;
    // The deepest match wins; an element built from text nodes (U59) matches by its whole text.
    return this.children.map(child => child.find(text)).find(Boolean)
      ?? (this.children.length > 0 && this.textContent === text ? this : undefined);
  }
}
class FixtureDocument {
  hidden = false;
  activeElement: Element | null = null;
  createElement() { return new Element(this); }
  createTextNode(text: string) { const node = new Element(this); node.text = text; return node; }
}
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
const notice = { artifactId: "raw/course/notice", revisionId: "current", title: "합성 공지" };

test("filtered continuation is explicit and never fetches automatically; list history survives opening the complete body", async () => {
  const doc = new FixtureDocument(), trigger = new Element(doc);
  const inputs: Record<string, unknown>[] = [], replies: ((r: Response) => void)[] = [];
  const view = mountCourseNotices(doc as unknown as Document, async (_url, init) => {
    const { requestId, ...intent } = JSON.parse(String(init?.body)); assert.ok(requestId); inputs.push(intent);
    return new Promise<Response>(resolve => replies.push(resolve));
  });
  const panel = view.panel as unknown as Element;
  const click = (text: string) => { const button = panel.find(text); assert.ok(button, text); button.dispatchEvent(new Event("click")); };
  const reply = async (index: number, value: unknown) => { replies[index]!(Response.json(value)); await tick(); };
  view.open("course", "합성 과목", trigger as unknown as HTMLButtonElement);
  await reply(0, { notices: [], cursor: "scan-next" });
  assert.match(panel.textContent, /이 과목의 공지를 더 찾을 수 있어요/);
  assert.equal(inputs.length, 1, "continuation waits for the student's click");
  assert.equal(panel.find("다음 페이지"), undefined);
  click("계속 찾기"); await reply(1, { notices: [notice], cursor: "page-next" });
  click("다음 페이지"); await reply(2, { notices: [notice], cursor: null });
  click(notice.title); await reply(3, { title: notice.title, body: "<b>전체 원문</b>\n마지막 문장" });
  // U59: the stored HTML body reads as its text projection.
  assert.ok(panel.find("전체 원문 마지막 문장"));
  assert.doesNotMatch(panel.textContent, /<b>/);
  click("목록으로"); await reply(4, { notices: [notice], cursor: null });
  click("이전 페이지"); await reply(5, { notices: [notice], cursor: "page-next" });
  click("이전 페이지"); await reply(6, { notices: [], cursor: "scan-next" });
  assert.match(panel.textContent, /이 과목의 공지를 더 찾을 수 있어요/);
  assert.deepEqual(inputs.map(input => [input.action, input.cursor ?? null]),
    [["list", null], ["list", "scan-next"], ["list", "page-next"], ["read", null],
      ["list", "page-next"], ["list", "scan-next"], ["list", null]]);
  click("닫기"); assert.equal(panel.textContent, ""); assert.equal(doc.activeElement, trigger);
});

test("an exhausted scan reports no further notices without promising more or erasing previous-page navigation", async () => {
  const doc = new FixtureDocument(), replies = [
    { notices: [notice], cursor: "tail" }, { notices: [], cursor: null }, { notices: [], cursor: null },
  ];
  const view = mountCourseNotices(doc as unknown as Document, async () => Response.json(replies.shift()));
  const panel = view.panel as unknown as Element, trigger = new Element(doc);
  view.open("course", "과목", trigger as unknown as HTMLButtonElement); await tick();
  panel.find("다음 페이지")!.dispatchEvent(new Event("click")); await tick();
  assert.match(panel.textContent, /더 이상 표시할 공지가 없어요/);
  assert.ok(panel.find("이전 페이지")); assert.equal(panel.find("계속 찾기"), undefined);
  view.open("course", "과목", trigger as unknown as HTMLButtonElement); await tick();
  assert.match(panel.textContent, /아직 수집된 공지가 없어요/);
});

test("a 409 after choosing a title explains changed course or notice state and withholds the old content", async () => {
  const doc = new FixtureDocument(), replies = [Response.json({ notices: [notice], cursor: null }), new Response(null, { status: 409 })];
  const view = mountCourseNotices(doc as unknown as Document, async () => replies.shift()!);
  const panel = view.panel as unknown as Element;
  view.open("course", "과목", new Element(doc) as unknown as HTMLButtonElement); await tick();
  panel.find(notice.title)!.dispatchEvent(new Event("click")); await tick();
  assert.match(panel.textContent, /과목 연결이나 공지 상태가 바뀌었어요/);
  assert.match(panel.textContent, /다시 열어 주세요/);
  assert.equal(panel.find(notice.title), undefined);
});

const body = "📣 시험 안내\n긴급 <b>내일까지</b>", shown = "📣 시험 안내 긴급 내일까지";
const quote = (text: string) => ({ start: body.indexOf(text), end: body.indexOf(text) + text.length, text });
const classification = { categories: [{ kind: "exam", evidence: quote("시험") }, { kind: "deadline", evidence: quote("<b>내일까지</b>") }],
  urgency: { level: "explicit_urgent", evidence: [quote("긴급")] } };

async function openDetail(extra: Record<string, unknown>) {
  const doc = new FixtureDocument(), replies = [{ notices: [notice], cursor: null }, { title: notice.title, body, ...extra }];
  const view = mountCourseNotices(doc as unknown as Document, async () => Response.json(replies.shift()));
  const panel = view.panel as unknown as Element;
  view.open("course", "과목", new Element(doc) as unknown as HTMLButtonElement); await tick();
  panel.find(notice.title)!.dispatchEvent(new Event("click")); await tick();
  return panel;
}

test("notice detail shows the stored categories and urgency next to their exact original evidence", async () => {
  const panel = await openDetail({ classification });
  assert.ok(panel.find(shown), "the complete body remains available as text");
  // U59: evidence judged on the stored body is quoted as the words the student reads, not its markup.
  for (const label of ["분류 · 시험", "분류 · 마감", "긴급도 · 긴급 명시", "원문 근거 “시험”", "원문 근거 “내일까지”", "원문 근거 “긴급”"])
    assert.ok(panel.find(label), label);
  const normal = await openDetail({ classification: { ...classification, urgency: { level: "unspecified", evidence: [] } } });
  assert.ok(normal.find("긴급도 · 명시되지 않음"));
});

test("absent, malformed and stale classification all preserve the authorized original only", async () => {
  for (const extra of [{}, { classification: null }, { classification: { ...classification, urgency: { level: "explicit_urgent", evidence: [] } } },
    { classification: { ...classification, categories: [{ kind: "exam", evidence: { ...quote("시험"), text: "다른 원문" } }] } },
    { classification: { ...classification, categories: [{ kind: "exam", evidence: { start: 0, end: 1, text: body.slice(0, 1) } }] } }]) {
    const panel = await openDetail(extra);
    assert.ok(panel.find(shown)); assert.ok(panel.find("분류 모름"));
    assert.doesNotMatch(panel.textContent, /긴급도 ·|원문 근거|다른 원문/);
  }
});
