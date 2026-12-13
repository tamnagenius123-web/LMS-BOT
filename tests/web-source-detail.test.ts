import assert from "node:assert/strict";
import test from "node:test";
import type { StudentSourceDetail } from "../packages/contracts/src/student-source-detail.js";
import { mountCourseSearch } from "../apps/web/src/memory/course-search.js";
import { NOTEBOOK_SELECTION_EVENT } from "../apps/web/src/memory/notebooks.js";
import { mountSourceDetail } from "../apps/web/src/memory/source-detail.js";

class Element extends EventTarget {
  children: Element[] = [];
  parent: Element | null = null;
  attributes = new Map<string, string>();
  style: Record<string, string> = {};
  text = "";
  hidden = false;
  disabled = false;
  checked = false;
  value = "";
  type = "";
  href = "";
  tabIndex = 0;
  constructor(readonly ownerDocument: FixtureDocument, readonly tagName: string) { super(); }
  get isConnected(): boolean { return this === this.ownerDocument.root || !!this.parent?.isConnected; }
  get textContent(): string { return this.text + this.children.map(child => child.textContent).join(""); }
  set textContent(value: string) { this.text = value; this.replaceChildren(); }
  set innerHTML(_value: string) { throw new Error("Originals must render as text"); }
  append(...items: (Element | string)[]) {
    for (const item of items) {
      const child = typeof item === "string" ? Object.assign(new Element(this.ownerDocument, "#text"), { text: item }) : item;
      child.parent = this; this.children.push(child);
    }
  }
  prepend(child: Element) { child.parent = this; this.children.unshift(child); }
  replaceChildren(...children: Element[]) {
    for (const child of this.children) child.parent = null;
    this.children = []; this.append(...children);
  }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  focus() { this.ownerDocument.activeElement = this; }
  click() { this.dispatchEvent(new Event("click")); }
  all(predicate: (e: Element) => boolean): Element[] {
    return [...(predicate(this) ? [this] : []), ...this.children.flatMap(child => child.all(predicate))];
  }
}
class FixtureDocument extends EventTarget {
  hidden = false;
  defaultView = new EventTarget();
  activeElement: Element | null = null;
  root = new Element(this, "section");
  createElement(tag: string) { return new Element(this, tag); }
}
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
const pin = { notebookId: "notebook", sourceSetRevisionId: "selection-v1" };
const source = { artifactId: "raw/course/notice", revisionId: "notice-v1" };
const body = "<img src=x onerror=alert(1)>\r\n" + "전체 본문입니다. ".repeat(80) + "\n다음 시간에 발표합니다.";
const title = "<b>합성 공지</b>";
const detail = (): StudentSourceDetail => ({ ...pin, source: { ...source }, title, body, kind: "notice",
  sourceUrl: "https://lms.fixture.invalid/notices/1", observedAt: "2026-11-30T10:00:00Z",
  dates: [{ text: "다음 시간", span: { start: body.indexOf("다음 시간"), end: body.indexOf("다음 시간") + 5 },
    status: "unresolved", basis: null, date: null, endDate: null, time: null, weekday: null,
    reason: "the year is not stated and no reference instant is available", flags: [], segmentIndex: null }] });

function fixture() {
  const doc = new FixtureDocument(), section = doc.root;
  const requests: { url: string; options: RequestInit; input: Record<string, unknown> }[] = [];
  const replies: ((reply: Response) => void)[] = [];
  const reset = mountCourseSearch(section as unknown as HTMLElement, async (url, options) => {
    requests.push({ url: String(url), options: options!, input: JSON.parse(String(options?.body)) });
    if (url === "/api/student/course-search") return Response.json({ mode: "lexical", matches: [{
      ref: { ...source, tenantId: "synthetic-owner", anchor: { kind: "span", start: 0, end: 10 } }, title, excerpt: "짧은 검색 발췌",
    }] });
    assert.equal(url, "/api/student/source-detail");
    return new Promise<Response>(resolve => replies.push(resolve));
  });
  const select = (value: unknown = pin) => section.dispatchEvent(new CustomEvent(NOTEBOOK_SELECTION_EVENT, { detail: value }));
  const find = (tag: string, text?: string) => {
    const item = section.all(e => e.tagName === tag && (text === undefined || e.text === text))[0];
    assert.ok(item, `missing ${tag}: ${text ?? ""}`); return item;
  };
  const search = async () => {
    select(); find("input").value = "공지";
    find("form").dispatchEvent(new Event("submit", { cancelable: true })); await tick();
  };
  const open = () => { const button = find("button", title); button.click(); return button; };
  const respond = async (index = 0, value: unknown = detail()) => { replies[index]!(Response.json(value)); await tick(); };
  return { doc, section, requests, replies, reset, select, find, search, open, respond };
}

test("a result title opens the complete exact original as text, with source and uncertain dates, then closes and reopens", async () => {
  const f = fixture(); await f.search();
  assert.equal(f.requests.length, 1); assert.ok(!f.section.textContent.includes(body));
  const opener = f.open();
  assert.equal(opener.attributes.get("aria-label"), title + " 원문 열기");
  const { requestId, ...intent } = f.requests[1]!.input;
  assert.ok(requestId); assert.deepEqual(intent, { ...pin, source });
  assert.equal(f.requests[1]!.options.credentials, "same-origin");
  assert.equal(f.requests[1]!.options.cache, "no-store");
  await f.respond();
  const original = f.section.all(e => e.text === body)[0]!;
  assert.ok(original); assert.equal(original.children.length, 0);
  assert.equal(original.style.whiteSpace, "pre-wrap");
  assert.equal(f.doc.activeElement?.textContent, title);
  assert.match(f.section.textContent, /확정 일정이 아닙니다/);
  assert.match(f.section.textContent, /원문만으로 날짜를 확정할 수 없어요. 출처에서 확인해 주세요./);
  assert.ok(!f.section.textContent.includes(detail().dates[0]!.reason!));
  assert.ok(!f.section.textContent.includes(source.revisionId));
  assert.ok(f.section.textContent.includes("수집 시각(한국): 2026년 11월 30일(월) 19:00 KST"));
  assert.equal(f.find("a").href, detail().sourceUrl);
  f.find("button", "원문 닫기").click();
  assert.ok(!f.section.textContent.includes(body)); assert.equal(f.doc.activeElement, opener);
  f.open(); assert.equal(f.replies.length, 2); await f.respond(1, { ...detail(), observedAt: "invalid date" });
  assert.ok(f.section.textContent.includes(body));
  assert.match(f.section.textContent, /수집 시각\(한국\): 확인할 수 없음/);
});

test("permission, missing-source and changed-selection responses clear the original and explain recovery", async () => {
  for (const [status, message] of [[401, /계정|로그인/], [403, /권한|계정/], [404, /자료|노트북/], [409, /바뀌|변경/]] as const) {
    const f = fixture(); await f.search(); f.open(); await f.respond(); f.open();
    assert.ok(!f.section.textContent.includes(body));
    f.replies[1]!(new Response(null, { status })); await tick();
    assert.ok(!f.section.textContent.includes(body)); assert.match(f.section.textContent, message);
    assert.ok(!f.section.textContent.includes(title));
    assert.ok(!f.section.textContent.includes("짧은 검색 발췌"));
    assert.equal(f.find("input").disabled, true);
    const before = f.requests.length;
    f.find("input").value = "공지"; f.find("form").dispatchEvent(new Event("submit", { cancelable: true })); await tick();
    assert.equal(f.requests.length, before, "denied detail invalidates the selected notebook");
    await f.search(); assert.equal(f.find("input").disabled, false); assert.ok(f.section.textContent.includes(title));
  }
});

test("mismatched pins and invalid body evidence cannot be displayed", async () => {
  for (const changed of [
    { notebookId: "another" }, { sourceSetRevisionId: "another" },
    { source: { ...source, artifactId: "foreign" } }, { source: { ...source, revisionId: "stale" } },
    { dates: [{ ...detail().dates[0]!, text: "fabricated evidence" }] }, { body: 42 },
  ]) {
    const f = fixture(); await f.search(); f.open(); await f.respond(0, { ...detail(), ...changed });
    assert.ok(!f.section.textContent.includes(body)); assert.match(f.section.textContent, /불러오|확인할 수/);
  }
});

test("unsafe source URLs are not links, and ambiguous resolved times remain candidates", async () => {
  for (const sourceUrl of ["javascript:alert(1)", "http://lms.fixture.invalid", "https://secret@example.invalid", "/relative", null]) {
    const f = fixture(); await f.search(); f.open();
    await f.respond(0, { ...detail(), sourceUrl, dates: [{ ...detail().dates[0]!, status: "resolved",
      basis: "inferred", date: "2099-12-01", time: "00:00", flags: ["midnight-day-ambiguous", "time-unresolved"] }] });
    assert.equal(f.section.all(e => e.tagName === "a").length, 0);
    assert.ok(f.section.textContent.includes(body)); assert.match(f.section.textContent, /확정 일정이 아닙니다/);
    assert.match(f.section.textContent, /자정/); assert.match(f.section.textContent, /시간.*확인/);
  }
});

test("selection, account, query and page changes erase displayed originals and suppress late requests", async () => {
  const changes: ((f: ReturnType<typeof fixture>) => void)[] = [
    f => f.select(null), f => f.select({ ...pin, notebookId: "next" }), f => f.reset(),
    f => f.find("input").dispatchEvent(new Event("input")),
    f => f.section.all(e => e.tagName === "input" && e.type === "checkbox")[0]!.dispatchEvent(new Event("change")),
    f => { f.doc.hidden = true; f.doc.dispatchEvent(new Event("visibilitychange")); },
    f => f.doc.defaultView.dispatchEvent(new Event("pagehide")),
  ];
  for (const change of changes) {
    const visible = fixture(); await visible.search(); visible.open(); await visible.respond();
    assert.ok(visible.section.textContent.includes(body)); change(visible);
    assert.ok(!visible.section.textContent.includes(body));
    const f = fixture(); await f.search(); f.open();
    const signal = f.requests[1]!.options.signal!; change(f);
    assert.equal(signal.aborted, true); await f.respond();
    assert.ok(!f.section.textContent.includes(body));
  }
});

test("closing during fetch and superseding a pending JSON read suppress both stale completions", async () => {
  const f = fixture(); await f.search(); f.open();
  f.find("button", "원문 닫기").click(); await f.respond();
  assert.ok(!f.section.textContent.includes(body));
  f.open();
  let resolveJson!: (value: unknown) => void;
  f.replies[1]!({ ok: true, json: () => new Promise(resolve => { resolveJson = resolve; }) } as Response);
  await tick(); f.open(); await f.respond(2, { ...detail(), body: "new complete original", dates: [] });
  resolveJson(detail()); await tick();
  assert.ok(!f.section.textContent.includes(body)); assert.match(f.section.textContent, /new complete original/);
});

test("a saved citation lands on its exact UTF-16 span of the pinned original, and only there", async () => {
  const lead = "도입 😀 문장. ", quote = "다음 시간에 발표합니다.", spanBody = lead + quote + " 끝.";
  const start = lead.length, end = start + quote.length;
  assert.notEqual(start, [...lead].length, "the fixture crosses a surrogate pair so offsets are UTF-16 units");
  const view = async (cited: { start: number; end: number; quote: string }) => {
    const doc = new FixtureDocument(), host = doc.root;
    const denied: number[] = [];
    const { open } = mountSourceDetail(host as unknown as HTMLElement, async () =>
      Response.json({ ...detail(), body: spanBody, dates: [] }), status => denied.push(status));
    await open({ ...pin, source }, host as unknown as HTMLElement, cited); await tick();
    assert.deepEqual(denied, []);
    return { doc, host, marks: host.all(e => e.tagName === "mark") };
  };
  const hit = await view({ start, end, quote });
  assert.equal(hit.marks.length, 1);
  assert.equal(hit.marks[0]!.textContent, quote);
  assert.equal(hit.doc.activeElement, hit.marks[0], "focus moves to the cited span");
  assert.equal(hit.marks[0]!.parent!.textContent, spanBody, "the original is shown whole, the mark adds no text");
  assert.match(hit.host.textContent, /인용한 부분을 표시했어요\./);
  for (const cited of [{ start, end, quote: "다른 문장" }, { start: start + 1, end: end + 1, quote },
    { start, end: spanBody.length + 5, quote }, { start: end, end: start, quote }]) {
    const miss = await view(cited);
    assert.equal(miss.marks.length, 0, JSON.stringify(cited));
    assert.ok(miss.host.textContent.includes(spanBody), "the original stays readable without a mark");
    assert.match(miss.host.textContent, /원문에서 인용 위치를 확인할 수 없어요\./);
  }
  const plain = await view(undefined as never);
  assert.equal(plain.marks.length, 0); assert.match(plain.host.textContent, /원문을 불러왔어요\./);
});

// DP04.27: 이 결과로 답변 생성 after the session ended, or with the student's own key refused (passages_only
// reauth_required). The query and results stay; the expiry is the shared state; the key refusal names the key.
function askFixture(answer: () => Response) {
  const doc = new FixtureDocument(), section = doc.root;
  const asks: Record<string, unknown>[] = [];
  mountCourseSearch(section as unknown as HTMLElement, async (url, options) => {
    const input = JSON.parse(String(options?.body)) as Record<string, unknown>;
    if (url === "/api/student/course-search") return Response.json({ mode: "lexical", matches: [{
      ref: { ...source, tenantId: "synthetic-owner", anchor: { kind: "span", start: 0, end: 10 } }, title, excerpt: "짧은 검색 발췌",
    }] });
    assert.equal(url, "/api/student/notebooks"); asks.push(input);
    return answer();
  });
  const find = (tag: string, text?: string) => {
    const item = section.all(e => e.tagName === tag && (text === undefined || e.text === text))[0];
    assert.ok(item, `missing ${tag}: ${text ?? ""}`); return item;
  };
  const ask = async () => {
    section.dispatchEvent(new CustomEvent(NOTEBOOK_SELECTION_EVENT, { detail: pin })); find("input").value = "공지";
    find("form").dispatchEvent(new Event("submit", { cancelable: true })); await tick();
    find("button", "이 결과로 답변 생성").click(); await tick(); await tick();
  };
  return { section, asks, find, ask };
}
const quote = "전체 본문입니다.";
const passage = { evidence: { tenantId: "synthetic-owner", ...source, anchor: { kind: "span", start: 0, end: quote.length } }, quote, stale: false };

test("DP04.27: an expired session on 답변 생성 keeps the query and results and shows the shared expired state", async () => {
  const f = askFixture(() => new Response(null, { status: 401 }));
  await f.ask();
  assert.equal(f.asks.length, 1);
  assert.match(f.section.textContent, /로그인이 만료되었어요/);
  assert.ok(f.find("button", "다시 로그인"));
  assert.equal(f.find("input").value, "공지"); assert.equal(f.find("input").disabled, false);
  assert.ok(f.section.textContent.includes(title), "the results stay on screen");
});

test("DP04.27: an own-key refusal on 답변 생성 names the key and links to its settings, keeping the cited passages", async () => {
  const f = askFixture(() => Response.json({ status: "passages_only", reason: "reauth_required", passages: [passage] }));
  await f.ask();
  assert.match(f.section.textContent, /게이트웨이 키가 거부되었거나 취소/);
  assert.equal(f.find("a", "키 설정 열기").href, "#settings");
  assert.ok(f.section.textContent.includes(quote));
  assert.equal(f.asks.length, 1, "no retry loop");
});

test("U70: a refused original clears its own pane, names the refused source and gives focus back to its opener", async () => {
  for (const status of [401, 403, 404, 409]) {
    const doc = new FixtureDocument(), host = doc.root, opener = doc.createElement("button");
    host.append(opener);
    const denied: [number, unknown][] = [];
    const pane = mountSourceDetail(host as unknown as HTMLElement, (async () => new Response(null, { status })) as typeof fetch,
      (code, refused) => denied.push([code, refused]));
    await pane.open({ ...pin, source }, opener as unknown as HTMLElement); await tick();
    const panel = host.all(e => e.tagName === "section" && e !== host)[0]!;
    assert.equal(panel.hidden, true, `${status}: the pane is closed, not left loading`);
    assert.doesNotMatch(host.textContent, /불러오고 있어요/);
    assert.deepEqual(denied, [[status, source]]);
    assert.equal(doc.activeElement, opener);
  }
});
