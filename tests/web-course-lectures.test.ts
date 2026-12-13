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
  assert.match(f.panel.textContent, /영상 재생.*연결되지/); assert.match(f.panel.textContent, /이 전사에 저장된 하이라이트가 없어요/);
  assert.doesNotMatch(f.panel.textContent, /하이라이트는 아직 연결되지/);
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

test("a lecture parked for the student's own speech route says which key to connect", async () => {
  const f = fixture(); f.choose("course-b"); f.find("button", "강의 조회").click();
  await f.respond(0, page({ status: "in_progress", lectures: [lecture({ status: "processing", transcriptRef: null, segments: [], gaps: [],
    waiting: "speech_route_required" })] }));
  assert.match(f.panel.textContent, /전사 처리 중/);
  assert.match(f.panel.textContent, /연결 설정에서 내 OpenRouter 키를 '강의 전사'에 연결해 주세요/);
  f.find("button", "강의 조회").click();
  await f.respond(1, page({ status: "in_progress", lectures: [lecture({ status: "processing", transcriptRef: null, segments: [], gaps: [] })] }));
  assert.doesNotMatch(f.panel.textContent, /OpenRouter/, "only a parked lecture names the key");
  f.view.dispose();
});

test("U135: an earlier transcript shown while a replaced video is processed, or after it failed, says so", async () => {
  const f = fixture(); f.choose("course-b"); f.find("button", "강의 조회").click();
  await f.respond(0, page({ lectures: [lecture({ status: "complete", gaps: [], replacing: "processing" })] }));
  assert.match(f.panel.textContent, /새 영상 처리 중 · 이전 영상의 전사를 보여 드려요\./);
  assert.ok(f.panel.textContent.includes(lecture().segments[0]!.text), "the earlier transcript is still shown");
  f.find("button", "강의 조회").click();
  await f.respond(1, page({ lectures: [lecture({ status: "complete", gaps: [], replacing: "failed" })] }));
  assert.match(f.panel.textContent, /새 영상을 처리하지 못했어요 · 이전 영상의 전사를 보여 드려요\./);
  f.view.dispose();
});

test("U99: a lecture being retried and one that gave up say so", async () => {
  const f = fixture(); f.choose("course-b"); f.find("button", "강의 조회").click();
  await f.respond(0, page({ status: "in_progress", lectures: [lecture({ status: "processing", transcriptRef: null, segments: [], gaps: [],
    waiting: "media_retrying" })] }));
  assert.match(f.panel.textContent, /영상을 가져오는 중 일시적인 문제가 있어 다음 수집 때 다시 시도해요\./);
  f.find("button", "강의 조회").click();
  await f.respond(1, page({ lectures: [lecture({ status: "failed", transcriptRef: null, segments: [], gaps: [], stoppedAt: "download.prepare", gaveUp: true })] }));
  assert.match(f.panel.textContent, /다운로드 준비 단계에서 여러 번 시도했지만 멈췄어요\./);
  assert.doesNotMatch(f.panel.textContent, /준비 단계에서 멈췄어요\./, "the gave-up line replaces the plain one");
  f.view.dispose();
});

test("U62: a stopped lecture says why: the failed step, or a refused key with the way to 설정", async () => {
  const f = fixture(); f.choose("course-b"); f.find("button", "강의 조회").click();
  await f.respond(0, page({ lectures: [lecture({ status: "failed", transcriptRef: null, segments: [], gaps: [], stoppedAt: "audio.extract" })] }));
  assert.match(f.panel.textContent, /전사 처리 실패/);
  assert.match(f.panel.textContent, /오디오 추출 단계에서 멈췄어요/);
  f.find("button", "강의 조회").click();
  await f.respond(1, page({ status: "in_progress", lectures: [lecture({ status: "processing", transcriptRef: null, segments: [], gaps: [],
    waiting: "speech_key_rejected" })] }));
  assert.match(f.panel.textContent, /강의 전사에 연결한 OpenRouter 키가 거절됐어요/);
  assert.match(f.panel.textContent, /설정/);
  f.view.dispose();
});

// U100: a lecture the school no longer lists says so, and its stored transcript stays readable.
test("U100: a lecture the school took down says so and keeps its stored transcript", async () => {
  const f = fixture(); f.choose("course-b"); f.find("button", "강의 조회").click();
  await f.respond(0, page({ lectures: [lecture({ removed: true })] }));
  assert.match(f.panel.textContent, /학교에서 내려간 강의예요 · 저장된 원문과 전사는 그대로 볼 수 있어요/);
  assert.match(f.panel.textContent, /전사 원문/, "its transcript is still shown");
  f.find("button", "강의 조회").click();
  await f.respond(1, page({ lectures: [lecture()] }));
  assert.doesNotMatch(f.panel.textContent, /내려간 강의/, "a listed lecture says nothing of the kind");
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

const frame = (overrides: Record<string, unknown> = {}) => ({ candidateId: "c1", playbackSeconds: 12, selectionReason: "합성 선택 이유",
  transcriptRef: { ...ref("transcript/lecture"), anchor: { kind: "time", startSeconds: 10, endSeconds: 20 } }, ...overrides });

test("ready highlight frames bound to the lecture transcript are accepted; unbound or spanless frames refuse the page", async () => {
  const ok = fixture(); ok.choose("course-b"); ok.find("button", "강의 조회").click();
  await ok.respond(0, page({ lectures: [lecture({ highlights: [frame({ selectionReason: "<b>시험 날짜</b> 언급" })] as never, highlightStatus: "ready" })] }));
  assert.ok(ok.panel.textContent.includes(lecture().title));
  const [img] = ok.panel.all(e => e.tagName === "img");
  const src = new URL(img!.attributes.get("src")!, "https://fixture.invalid");
  assert.equal(src.pathname, "/api/student/lectures");
  assert.deepEqual(Object.fromEntries(src.searchParams), { courseId: "course-b", frame: "c1", transcript: "transcript/lecture", revision: "r1" });
  assert.equal(img!.attributes.get("alt"), "00:12 장면");
  assert.ok(ok.find("figcaption", "00:12 장면 · 선택 이유: <b>시험 날짜</b> 언급"));
  assert.doesNotMatch(ok.panel.textContent, /이 전사에 저장된 하이라이트가 없어요/);
  ok.find("button", "전사 근거 00:10–00:20").click();
  assert.equal(ok.doc.activeElement, ok.find("p", lecture().segments[0]!.text));
  img!.dispatchEvent(new Event("error"));
  assert.equal(img!.hidden, true); assert.equal(ok.find("p", "장면 이미지를 불러오지 못했어요.").hidden, false);
  ok.view.dispose();
  const invalid = [
    lecture({ highlights: [frame()] as never }),
    lecture({ highlightStatus: "ready" }),
    lecture({ highlights: [frame({ transcriptRef: { ...ref("other-transcript"), anchor: { kind: "time", startSeconds: 10, endSeconds: 20 } } })] as never, highlightStatus: "ready" }),
    lecture({ highlights: [frame({ transcriptRef: { ...ref("transcript/lecture"), anchor: { kind: "body" } } })] as never, highlightStatus: "ready" }),
    lecture({ highlights: [frame({ playbackSeconds: 25 })] as never, highlightStatus: "ready" }),
    lecture({ highlights: [frame({ objectKey: "media-bytes/x" })] as never, highlightStatus: "ready" }),
  ];
  for (const value of invalid) {
    const f = fixture(); f.choose("course-b"); f.find("button", "강의 조회").click(); await f.respond(0, page({ lectures: [value] }));
    assert.ok(!f.panel.textContent.includes(lecture().title)); assert.match(f.panel.textContent, /불러오지 못/); f.view.dispose();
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

const comparison = (overrides: Record<string, unknown> = {}) => ({ status: "ready", entries: [
  { id: "utterance-1", date: "2026-12-03", quote: "<img src=x onerror=alert(2)> 12월 3일 제출",
    startSeconds: 12, endSeconds: 18, status: "video_only_as_of", asOf: "2026-12-02T01:00:00Z" },
], ...overrides });
const comparedPage = (noticeComparison: unknown = comparison()) => page({ lectures: [
  lecture({ noticeComparison } as Partial<StudentLecture>),
] });

test("comparison readback distinguishes date matching, snapshot-limited absence and pending evidence as plain text", async () => {
  const f = fixture(); f.choose("course-b"); f.find("button", "강의 조회").click();
  const video = comparison().entries[0]!;
  await f.respond(0, comparedPage(comparison({ entries: [video,
    { ...video, id: "utterance-2", status: "matched", quote: "서면과 같은 날짜", asOf: null },
    { ...video, id: "utterance-3", status: "comparison_pending", date: null, quote: "다음 시간에", startSeconds: null, endSeconds: null, asOf: null },
  ] })));
  assert.match(f.panel.textContent, /영상에서만 언급된 날짜/);
  assert.match(f.panel.textContent, /2026-12-02T01:00:00Z.*기준/);
  assert.match(f.panel.textContent, /00:12–00:18/);
  assert.match(f.panel.textContent, /서면 공지에 같은 날짜 있음/);
  assert.match(f.panel.textContent, /비교 대기/); assert.match(f.panel.textContent, /전사 시각 미확인/);
  assert.equal(f.find("p", video.quote).children.length, 0);
  assert.ok(!f.panel.textContent.includes("동일한 행사"));
  f.view.dispose();
});

test("student comparison POST uses the exact transcript and page cursor, then rereads reconciliation on that page", async () => {
  const f = fixture(); f.choose("course-b"); f.find("button", "강의 조회").click();
  await f.respond(0, { ...comparedPage(), cursor: "opaque-next" });
  f.find("button", "다음 페이지").click(); await f.respond(1, comparedPage());
  const compare = f.find("button", "서면 공지와 날짜 비교"); compare.click(); compare.click();
  assert.equal(f.requests.length, 3); assert.equal(compare.disabled, true);
  assert.equal(f.find("button", "이전 페이지").disabled, true);
  const request = f.requests[2]!;
  assert.equal(request.url, "/api/student/lecture-notice-comparison"); assert.equal(request.options.method, "POST");
  assert.equal(request.options.credentials, "same-origin"); assert.equal(request.options.cache, "no-store");
  assert.equal(request.options.redirect, "error");
  assert.deepEqual(JSON.parse(String(request.options.body)), { courseId: "course-b", transcript: ref("transcript/lecture"), cursor: "opaque-next" });
  await f.respond(2, { status: "compared" });
  assert.equal(f.requests.length, 4);
  assert.equal(new URL(f.requests[3]!.url, "https://fixture.invalid").searchParams.get("cursor"), "opaque-next");
  await f.respond(3, comparedPage(comparison({ entries: [{ ...comparison().entries[0]!, status: "matched", asOf: null }] })));
  assert.match(f.panel.textContent, /서면 공지에 같은 날짜 있음/); assert.ok(!f.panel.textContent.includes("영상에서만 언급된 날짜"));
  assert.equal(f.panel.all(e => e.text === comparison().entries[0]!.quote).length, 1);
  f.view.dispose();
});

test("missing comparison and pending dates do not fabricate exclusivity, and missing transcripts cannot start comparison", async () => {
  for (const noticeComparison of [undefined, comparison({ status: "not_compared", entries: [] }), comparison({ status: "pending", entries: [] })]) {
    const f = fixture(); f.choose("course-b"); f.find("button", "강의 조회").click(); await f.respond(0, noticeComparison === undefined ? page() : comparedPage(noticeComparison));
    assert.match(f.panel.textContent, /비교 결과를 확인하지 못|비교 대기/); assert.ok(!f.panel.textContent.includes("영상에서만 언급된 날짜"));
    assert.ok(f.find("button", "서면 공지와 날짜 비교")); f.view.dispose();
  }
  const f = fixture(); f.choose("course-b"); f.find("button", "강의 조회").click();
  await f.respond(0, page({ lectures: [lecture({ transcriptRef: null, segments: [], gaps: [] })] }));
  assert.equal(f.panel.all(e => e.text === "서면 공지와 날짜 비교").length, 0); f.view.dispose();
});

test("comparison failures and invalid success bodies permit explicit retry without leaking diagnostics", async () => {
  for (const [status, body] of [[503, { diagnostic: "private upstream detail" }], [200, { status: "compared", diagnostic: "private upstream detail" }]] as const) {
    const f = fixture(); f.choose("course-b"); f.find("button", "강의 조회").click(); await f.respond(0, comparedPage());
    f.find("button", "서면 공지와 날짜 비교").click(); await f.respond(1, body, status);
    assert.match(f.panel.textContent, /비교하지 못/); assert.ok(!f.panel.textContent.includes("private upstream"));
    assert.equal(f.requests.length, 2); f.find("button", "서면 공지와 날짜 비교").click();
    assert.deepEqual(f.requests[2]!.options.body, f.requests[1]!.options.body);
    await f.respond(2, { status: "compared" }); await f.respond(3, comparedPage()); f.view.dispose();
  }
});

test("DP04.27: an expired session on the comparison keeps the lecture and shows the shared expired state", async () => {
  const f = fixture(); f.choose("course-b"); f.find("button", "강의 조회").click(); await f.respond(0, comparedPage());
  f.find("button", "서면 공지와 날짜 비교").click(); await f.respond(1, { diagnostic: "private denial" }, 401);
  assert.ok(f.panel.textContent.includes(lecture().title));
  assert.ok(f.panel.textContent.includes("로그인이 만료되었어요"));
  assert.equal(f.panel.all(e => e.text === "다시 로그인").length, 1);
  assert.ok(!f.panel.textContent.includes("private denial")); f.view.dispose();
});

test("comparison permission or stale-resource failures erase prior evidence", async () => {
  for (const status of [403, 404, 409]) {
    const f = fixture(); f.choose("course-b"); f.find("button", "강의 조회").click(); await f.respond(0, comparedPage());
    f.find("button", "서면 공지와 날짜 비교").click(); await f.respond(1, { diagnostic: "private denial" }, status);
    assert.ok(!f.panel.textContent.includes(lecture().title)); assert.ok(!f.panel.textContent.includes(comparison().entries[0]!.quote));
    assert.equal(f.panel.all(e => e.text === "서면 공지와 날짜 비교").length, 0);
    assert.ok(!f.panel.textContent.includes("private denial")); f.view.dispose();
  }
});

test("comparison is aborted on course, account, page visibility and disposal changes, including late success", async () => {
  for (const invalidate of [
    (f: ReturnType<typeof fixture>) => f.choose("course/a & 1"),
    (f: ReturnType<typeof fixture>) => f.doc.dispatchEvent(new Event(LECTURES_INVALIDATED_EVENT)),
    (f: ReturnType<typeof fixture>) => { f.doc.hidden = true; f.doc.dispatchEvent(new Event("visibilitychange")); },
    (f: ReturnType<typeof fixture>) => f.doc.defaultView.dispatchEvent(new Event("pagehide")),
    (f: ReturnType<typeof fixture>) => f.view.dispose(),
  ]) {
    const f = fixture(); f.choose("course-b"); f.find("button", "강의 조회").click(); await f.respond(0, comparedPage());
    f.find("button", "서면 공지와 날짜 비교").click(); invalidate(f);
    assert.equal(f.requests[1]!.options.signal!.aborted, true);
    await f.respond(1, { status: "compared" }); assert.equal(f.requests.length, 2);
    assert.ok(!f.panel.textContent.includes(comparison().entries[0]!.quote)); f.view.dispose();
  }
});

test("invalid comparison data cannot assert video-only dates or unpaired transcript times", async () => {
  const entry = comparison().entries[0]!;
  for (const data of [
    comparison({ entries: [{ ...entry, date: null }] }), comparison({ entries: [{ ...entry, asOf: null }] }),
    comparison({ entries: [{ ...entry, asOf: "not-a-date" }] }), comparison({ entries: [{ ...entry, startSeconds: null }] }),
    comparison({ entries: [{ ...entry, endSeconds: -1 }] }), comparison({ entries: [{ ...entry, status: "matched", date: null }] }),
    comparison({ entries: [entry, entry] }), comparison({ extra: "unexpected" }),
  ]) {
    const f = fixture(); f.choose("course-b"); f.find("button", "강의 조회").click(); await f.respond(0, comparedPage(data));
    assert.ok(!f.panel.textContent.includes(entry.quote)); assert.match(f.panel.textContent, /불러오지 못/); f.view.dispose();
  }
});

test("#1060: a pending comparison says why, quoting the undated notice phrase, and a match is not hidden by it", async () => {
  const video = comparison().entries[0]!, noticeRef = { ...ref("notice/raw"), anchor: { kind: "span", start: 12, end: 17 } };
  const f = fixture(); f.choose("course-b"); f.find("button", "강의 조회").click();
  await f.respond(0, comparedPage(comparison({ status: "pending", pendingReason: "notice_dates_unresolved",
    unresolvedNotices: [{ quote: "이번 주", noticeRef }, { quote: "<b>다음 시간</b>", noticeRef }],
    entries: [
      { ...video, id: "u-1", status: "matched", asOf: null, pendingReason: null, quote: "같은 날짜" },
      { ...video, id: "u-2", status: "comparison_pending", asOf: null, pendingReason: "notice_dates_unresolved", quote: "다른 날짜" },
      { ...video, id: "u-3", status: "comparison_pending", asOf: null, pendingReason: "transcript_incomplete", quote: "전사 대기" },
    ] })));
  const text = f.panel.textContent;
  assert.match(text, /서면 공지의 「이번 주」, 「<b>다음 시간<\/b>」를 날짜로 확정하지 못해 비교를 기다려요/);
  assert.match(text, /서면 공지에 같은 날짜 있음/);
  assert.match(text, /전사가 아직 끝나지 않아 비교를 기다려요/);
  assert.ok(!text.includes("공지 수집 범위와 전사 근거를 확인해야 해요"));
  assert.equal(f.panel.all(e => e.children.length > 0 && e.text.includes("<b>")).length, 0, "quotes stay plain text");
  f.view.dispose();
});
