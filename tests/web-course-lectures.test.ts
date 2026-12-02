import assert from "node:assert/strict";
import test from "node:test";
import type { StudentLecture, StudentLecturesPage } from "../packages/contracts/src/student-lectures.js";
import { LECTURES_INVALIDATED_EVENT, mountCourseLectures } from "../apps/web/src/course-lectures.js";

class Element extends EventTarget {
  children: Element[] = [];
  attributes = new Map<string, string>();
  style: Record<string, string> = {};
  text = ""; hidden = false; disabled = false; value = ""; type = "";
  constructor(readonly ownerDocument: FixtureDocument, readonly tagName: string) { super(); }
  get textContent(): string { return this.text + this.children.map(child => child.textContent).join(""); }
  set textContent(value: string) { this.text = value; this.children = []; }
  set innerHTML(_value: string) { throw new Error("Lecture evidence must render as text"); }
  append(...children: Element[]) { this.children.push(...children); }
  replaceChildren(...children: Element[]) { this.text = ""; this.children = children; }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  focus() { this.ownerDocument.activeElement = this; }
  all(predicate: (element: Element) => boolean): Element[] {
    return [...(predicate(this) ? [this] : []), ...this.children.flatMap(child => child.all(predicate))];
  }
  click() { if (!this.disabled) this.dispatchEvent(new Event("click")); }
}
class FixtureDocument extends EventTarget {
  hidden = false;
  defaultView = new EventTarget();
  activeElement: Element | null = null;
  createElement(tag: string) { return new Element(this, tag); }
}
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
const ref = (artifactId: string) => ({ tenantId: "synthetic-student", artifactId, revisionId: "r1" });
const lecture = (overrides: Partial<StudentLecture> = {}): StudentLecture => ({ title: "<b>합성 강의</b>",
  sourceRef: ref("raw/lecture"), bundleRef: ref("bundle/lecture"), transcriptRef: ref("transcript/lecture"),
  status: "partial", segments: [{ index: 0, startSeconds: 0, endSeconds: 30,
    text: "<img src=x onerror=alert(1)>\n전사 원문 마지막 문장", transcriptRef: ref("transcript/lecture") }],
  gaps: [{ index: 1, startSeconds: 30, endSeconds: 65 }], highlights: [], highlightStatus: "unavailable", ...overrides });
const page = (overrides: Partial<StudentLecturesPage> = {}): StudentLecturesPage => ({ status: "ready", lectures: [lecture()], cursor: null, ...overrides });
function fixture() {
  const doc = new FixtureDocument();
  const requests: { url: string; options: RequestInit }[] = [], replies: ((response: Response) => void)[] = [];
  const view = mountCourseLectures(doc as unknown as Document, async (url, options) => {
    requests.push({ url: String(url), options: options! }); return new Promise<Response>(resolve => replies.push(resolve));
  });
  const panel = view.panel as unknown as Element;
  const find = (tag: string, text?: string) => {
    const element = panel.all(e => e.tagName === tag && (text === undefined || e.text === text))[0];
    assert.ok(element, `missing ${tag}: ${text ?? ""}`); return element;
  };
  const choose = (id: string) => { find("select").value = id; find("select").dispatchEvent(new Event("change")); };
  const respond = async (index = 0, value: unknown = page(), status = 200) => { replies[index]!(Response.json(value, { status })); await tick(); };
  view.setCourses([{ id: "course/a & 1", name: "합성 과목 A" }, { id: "course-b", name: "합성 과목 B" }]);
  return { doc, view, panel, requests, replies, find, choose, respond };
}

test("selected course reads exact transcript text, offsets and gaps without a connected player or highlight claim", async () => {
  const f = fixture(); assert.equal(f.requests.length, 0);
  f.choose("course/a & 1"); f.find("button", "강의 조회").click(); await f.respond();
  const url = new URL(f.requests[0]!.url, "https://fixture.invalid");
  assert.equal(url.pathname, "/api/student/lectures"); assert.equal(url.searchParams.get("courseId"), "course/a & 1");
  assert.equal(f.requests[0]!.options.method, "GET"); assert.equal(f.requests[0]!.options.credentials, "same-origin");
  assert.equal(f.requests[0]!.options.cache, "no-store"); assert.equal(f.requests[0]!.options.redirect, "error");
  const original = f.find("p", lecture().segments[0]!.text);
  assert.equal(original.children.length, 0); assert.equal(original.style.whiteSpace, "pre-wrap");
  assert.ok(f.panel.textContent.includes(lecture().title));
  assert.match(f.panel.textContent, /00:00.*00:30/); assert.match(f.panel.textContent, /00:30.*01:05/);
  assert.match(f.panel.textContent, /일부 전사/); assert.match(f.panel.textContent, /전사가 없는 구간/);
  assert.match(f.panel.textContent, /영상 재생.*연결되지/); assert.match(f.panel.textContent, /하이라이트.*연결되지/);
  assert.equal(f.panel.all(e => e.tagName === "video" || e.tagName === "iframe").length, 0);
  f.view.dispose();
});

test("pagination is explicit, previous returns its cursor, and retry repeats the failed page", async () => {
  const f = fixture(); f.choose("course/a & 1"); f.find("button", "강의 조회").click();
  await f.respond(0, page({ cursor: "next/opaque+token" })); assert.equal(f.requests.length, 1);
  f.find("button", "다음 페이지").click(); assert.ok(!f.panel.textContent.includes(lecture().segments[0]!.text));
  await f.respond(1, {}, 503); f.find("button", "재시도").click();
  await f.respond(2, page({ lectures: [], status: "empty" }));
  f.find("button", "이전 페이지").click(); await f.respond(3);
  assert.deepEqual(f.requests.map(request => new URL(request.url, "https://fixture.invalid").searchParams.get("cursor")),
    [null, "next/opaque+token", "next/opaque+token", null]);
  f.view.dispose();
});

test("empty, processing and failed lectures say what is available without inventing evidence", async () => {
  const f = fixture(); f.choose("course-b");
  for (const [index, value, expected] of [
    [0, page({ status: "empty", lectures: [] }), /아직.*강의/],
    [1, page({ status: "in_progress", lectures: [lecture({ status: "processing", transcriptRef: null, segments: [], gaps: [] })] }), /전사 처리 중/],
    [2, page({ lectures: [lecture({ status: "failed", transcriptRef: null, segments: [], gaps: [] })] }), /전사 처리 실패/],
  ] as const) {
    f.find("button", "강의 조회").click(); await f.respond(index, value);
    assert.match(f.panel.textContent, expected); assert.ok(!f.panel.textContent.includes(lecture().segments[0]!.text));
  }
  f.view.dispose();
});

test("malformed pages, mixed tenant references and mismatched segment parents are refused as a whole", async () => {
  const invalid = [
    { ...page(), extra: "unexpected" },
    page({ lectures: [lecture({ sourceRef: { ...ref("raw"), tenantId: "peer" } })] }),
    page({ lectures: [lecture({ segments: [{ ...lecture().segments[0]!, transcriptRef: ref("other-transcript") }] })] }),
    page({ lectures: [lecture({ gaps: [{ index: 1, startSeconds: 30, endSeconds: -1 }] })] }),
    page({ lectures: [lecture({ highlights: [{ unsafe: true }] as never })] }),
  ];
  for (const value of invalid) {
    const f = fixture(); f.choose("course-b"); f.find("button", "강의 조회").click(); await f.respond(0, value);
    assert.ok(!f.panel.textContent.includes(lecture().title)); assert.match(f.panel.textContent, /불러오지 못/);
    assert.ok(f.find("button", "재시도")); f.view.dispose();
  }
});

test("course switches abort and erase the old page, and stale responses cannot replace the selected course", async () => {
  const f = fixture(); f.choose("course/a & 1"); f.find("button", "강의 조회").click(); await f.respond();
  f.find("button", "강의 조회").click(); const pending = f.requests[1]!.options.signal!;
  f.choose("course-b"); assert.equal(pending.aborted, true); assert.ok(!f.panel.textContent.includes(lecture().title));
  f.find("button", "강의 조회").click(); await f.respond(2, page({ lectures: [lecture({ title: "B 강의" })] }));
  await f.respond(1); assert.ok(f.panel.textContent.includes("B 강의")); assert.ok(!f.panel.textContent.includes(lecture().title));
  f.view.dispose();
});

test("account invalidation, hidden pages and disposal erase current evidence and fence late replies", async () => {
  for (const invalidate of [
    (f: ReturnType<typeof fixture>) => f.doc.dispatchEvent(new Event(LECTURES_INVALIDATED_EVENT)),
    (f: ReturnType<typeof fixture>) => { f.doc.hidden = true; f.doc.dispatchEvent(new Event("visibilitychange")); },
    (f: ReturnType<typeof fixture>) => f.doc.defaultView.dispatchEvent(new Event("pagehide")),
    (f: ReturnType<typeof fixture>) => f.view.dispose(),
  ]) {
    const f = fixture(); f.choose("course-b"); f.find("button", "강의 조회").click(); await f.respond();
    f.find("button", "강의 조회").click(); invalidate(f);
    assert.ok(!f.panel.textContent.includes(lecture().title)); assert.equal(f.requests[1]!.options.signal!.aborted, true);
    await f.respond(1); assert.ok(!f.panel.textContent.includes(lecture().title)); assert.equal(f.panel.hidden, true);
    f.view.dispose();
  }
});

test("permission and changed-resource responses erase stale evidence and offer honest recovery", async () => {
  for (const [status, expected] of [[401, /계정/], [403, /권한/], [404, /찾을 수/], [409, /변경|바뀌/]] as const) {
    const f = fixture(); f.choose("course-b"); f.find("button", "강의 조회").click(); await f.respond();
    f.find("button", "강의 조회").click(); await f.respond(1, { error: "private message must not render" }, status);
    assert.ok(!f.panel.textContent.includes(lecture().title)); assert.ok(!f.panel.textContent.includes("private message"));
    assert.match(f.panel.textContent, expected); f.view.dispose();
  }
});
