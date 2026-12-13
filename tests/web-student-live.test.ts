import assert from "node:assert/strict";
import test from "node:test";
import { isPreview, loadStudentOverview, mountStudentTimetable, type StudentOverview } from "../apps/web/src/student-live.js";

test("ordinary site URLs do not opt into demo fixtures", () => {
  for (const path of ["/", "/?ui=a", "/?state=auth"]) assert.equal(isPreview(new URL(path, "https://fixture.test")), false);
  assert.equal(isPreview(new URL("https://fixture.test/?mode=preview&ui=c")), true);
});

test("readback is same-origin, uncached, and explicit about disconnected status", async () => {
  const fetcher: typeof fetch = async (path, options) => {
    assert.equal(path, "/api/student/overview");
    assert.equal(options?.credentials, "same-origin");
    assert.equal(options?.cache, "no-store");
    return Response.json({ status: "disconnected", courses: [], updatedAt: null });
  };
  assert.deepEqual(await loadStudentOverview(fetcher), { status: "disconnected" });
});

test("a ready response comes from the service, not a fallback", async () => {
  const course = { id: "fixture", name: "합성 시간표", schedule: "월 09:00", room: null };
  const fetcher: typeof fetch = async () => Response.json({ status: "ready", courses: [course], updatedAt: null });
  assert.deepEqual(await loadStudentOverview(fetcher), { status: "ready", courses: [course], updatedAt: null });
  const malformed: typeof fetch = async () => Response.json({ status: "ready", courses: [{ id: "fixture" }] });
  assert.deepEqual(await loadStudentOverview(malformed), { status: "unavailable" });
});

test("authorization and network failures never fall back to demo data", async () => {
  for (const [code, status] of [[401, "sign_in_required"], [403, "forbidden"], [503, "unavailable"]] as const) {
    const fetcher: typeof fetch = async () => Response.json({ status }, { status: code });
    assert.deepEqual(await loadStudentOverview(fetcher), { status });
  }
  const offline: typeof fetch = async () => { throw new Error("fixture down"); };
  assert.deepEqual(await loadStudentOverview(offline), { status: "unavailable" });
});

function timetableFixture(fetcher?: typeof fetch) {
  class Element extends EventTarget {
    private text = "";
    children: Element[] = [];
    hidden = false;
    style: Record<string, string> = {};
    setAttribute() {}
    focus() { doc.activeElement = this; }
    find(text: string): Element | undefined {
      if (this.hidden) return;
      if (this.text === text) return this;
      for (const child of this.children) { const found = child.find(text); if (found) return found; }
      // U59: an element built from text nodes matches by its whole text.
      if (this.children.length > 0 && this.textContent === text) return this;
    }
    get textContent(): string { return this.text + this.children.map(c => c.textContent).join(""); }
    set textContent(value: string) { this.text = value; this.children = []; }
    append(...children: Element[]) { this.children.push(...children); }
    replaceChildren(...children: Element[]) { this.text = ""; this.children = children; }
  }
  const doc = Object.assign(new EventTarget(), { defaultView: new EventTarget(), hidden: false,
    activeElement: null as Element | null, createElement: () => new Element(),
    createTextNode: (text: string) => { const node = new Element(); node.textContent = text; return node; } });
  const status = Object.assign(new Element(), { ownerDocument: doc });
  const retry = { disabled: false };
  const reads: ((v: StudentOverview) => void)[] = [];
  let noteCourses: readonly string[] = [];
  const noteStates: string[] = [];
  const timetable = mountStudentTimetable(status as unknown as HTMLElement, retry as HTMLButtonElement,
    () => new Promise(resolve => { reads.push(resolve); }), (rows, state) => {
      noteCourses = rows.map(row => row.id);
      noteStates.push(state);
    }, fetcher);
  const ready = (name: string): StudentOverview => ({ status: "ready", courses: [{ id: name, name, room: null, schedule: null }], updatedAt: null });
  return { doc, status, retry, reads, ...timetable, ready, noteStates, noteCourses: () => noteCourses };
}

test("the live timetable directs a verified student awaiting first collection to 수집 시작", async () => {
  const f = timetableFixture();
  const pending = f.refresh();
  const decoded = await loadStudentOverview(async () =>
    Response.json({ status: "awaiting_collection", courses: [], updatedAt: null }));
  f.reads[0]!(decoded);
  await pending;
  assert.match(f.status.textContent, /수집 시작/);
  assert.deepEqual(f.noteCourses(), []);
});

test("the student panel labels the stored timetable time even for a saved empty timetable and clears it on account change", async () => {
  const f = timetableFixture();
  for (const courses of [[], [{ id: "fixture", name: "합성 시간표", schedule: null, room: null }]]) {
    const pending = f.refresh();
    f.reads.at(-1)!({ status: "ready", courses, updatedAt: "2026-09-13T16:45:00Z" });
    await pending;
    assert.match(f.status.textContent, /시간표 기준 2026-09-14 01:45 KST/);
    assert.doesNotMatch(f.status.textContent, /마지막 수집/);
  }
  f.changing();
  assert.equal(f.status.textContent, "");
});

test("an unavailable timetable leaves the editor parked until a definitive account or course read", async () => {
  const f = timetableFixture();
  const refreshWith = async (result: StudentOverview) => {
    const pending = f.refresh();
    f.reads.at(-1)!(result);
    await pending;
  };
  await refreshWith(f.ready("course-a"));
  await refreshWith({ status: "unavailable" });
  await refreshWith({ status: "unavailable" });
  assert.deepEqual(f.noteStates, ["loading", "ready", "loading", "loading"]);
  assert.deepEqual(f.noteCourses(), []);
  // U72: an expired session holds a typed note until a sign-in says whose it is; every other definitive answer drops it.
  for (const status of ["sign_in_required", "forbidden", "disconnected", "reauth_required"] as const) {
    await refreshWith({ status });
    assert.equal(f.noteStates.at(-1), status === "sign_in_required" ? "signed-out" : "account", status);
  }
  await refreshWith({ status: "ready", courses: [], updatedAt: null });
  assert.equal(f.noteStates.at(-1), "ready");
  assert.deepEqual(f.noteCourses(), []);
});

test("course notes clear with account changes, empty timetables and failed reads", async () => {
  const f = timetableFixture();
  const first = f.refresh(); f.reads[0]!(f.ready("course-a")); await first;
  assert.deepEqual(f.noteCourses(), ["course-a"]);
  const stale = f.refresh();
  f.changing();
  f.reads[1]!(f.ready("old-course")); await stale;
  assert.deepEqual(f.noteCourses(), []);
  const empty = f.changed();
  f.reads[2]!({ status: "ready", courses: [], updatedAt: null }); await empty;
  assert.deepEqual(f.noteCourses(), []);
  const disconnected = f.refresh(); f.reads[3]!({ status: "disconnected" }); await disconnected;
  assert.deepEqual(f.noteCourses(), []);
});

test("account changes suppress visible and restored reads until the session is rechecked", async () => {
  const f = timetableFixture();
  const first = f.refresh(); f.reads[0]!(f.ready("old course")); await first;
  f.changing();
  assert.equal(f.status.textContent, "");
  f.doc.defaultView.dispatchEvent(new Event("pagehide"));
  f.doc.defaultView.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  await f.refresh();
  assert.equal(f.reads.length, 1);
  assert.equal(f.retry.disabled, true);
  const current = f.changed(); f.reads[1]!(f.ready("new course")); await current;
  assert.match(f.status.textContent, /new course/);
  assert.doesNotMatch(f.status.textContent, /old course/);
});

test("a late overview cannot replace the signed-out state or re-enable refresh during a newer read", async () => {
  const f = timetableFixture();
  const old = f.refresh(), next = f.refresh();
  f.reads[0]!(f.ready("earlier student's class")); await old;
  assert.equal(f.retry.disabled, true);
  assert.doesNotMatch(f.status.textContent, /earlier/);
  f.reads[1]!({ status: "sign_in_required" }); await next;
  assert.match(f.status.textContent, /학생 계정 연결/);
  assert.equal(f.retry.disabled, false);
  const stale = f.refresh(), current = f.refresh();
  f.reads[3]!(f.ready("new student's class")); await current;
  f.reads[2]!(f.ready("old student's class")); await stale;
  assert.match(f.status.textContent, /new student's class/);
  assert.doesNotMatch(f.status.textContent, /old student's class/);
});

test("a hidden timetable clears immediately, ignores late reads and refreshes once when restored", async () => {
  const f = timetableFixture();
  const first = f.refresh(); f.reads[0]!(f.ready("previous student's class")); await first;
  f.doc.defaultView.dispatchEvent(new Event("pagehide"));
  assert.equal(f.status.textContent, "");
  await f.refresh();
  assert.equal(f.reads.length, 1);
  f.doc.defaultView.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  const pending = f.reads[1]!;
  f.doc.hidden = true; f.doc.dispatchEvent(new Event("visibilitychange"));
  pending(f.ready("hidden student's class")); await Promise.resolve();
  assert.equal(f.status.textContent, "");
  f.doc.hidden = false; f.doc.dispatchEvent(new Event("visibilitychange"));
  f.doc.defaultView.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  assert.equal(f.reads.length, 3);
  f.reads[2]!(f.ready("current student's class")); await Promise.resolve();
  assert.match(f.status.textContent, /current student's class/);
  assert.doesNotMatch(f.status.textContent, /previous student's class|hidden student's class/);
});

const tick = () => new Promise<void>(resolve => setImmediate(resolve));
const click = (node: EventTarget | undefined) => { assert.ok(node); node.dispatchEvent(new Event("click")); };
const notice = { artifactId: "notice", revisionId: "r1", title: "<b>합성 공지</b>" };
function noticeFixture() {
  const posts: Record<string, unknown>[] = [], replies: ((r: Response) => void)[] = [];
  return { ...timetableFixture(async (url, init) => {
    assert.equal(url, "/api/student/course-notices"); assert.equal(init?.method, "POST");
    assert.equal(init?.cache, "no-store"); assert.equal(init?.credentials, "same-origin");
    const { requestId, ...input } = JSON.parse(String(init?.body)); assert.ok(requestId);
    posts.push(input); return new Promise(resolve => replies.push(resolve));
  }), posts, replies };
}

test("the timetable opens one course's collected notices, follows exact titles and pages, and closes", async () => {
  const f = noticeFixture(), load = f.refresh();
  f.reads[0]!({ status: "ready", updatedAt: null, courses: [
    { id: "fixture-course", name: "표시용 과목명", schedule: null, room: null }] });
  await load; assert.equal(f.posts.length, 0);
  const trigger = f.status.find("수집된 공지"); click(trigger);
  assert.equal(f.doc.activeElement?.textContent, "표시용 과목명 공지");
  const first = { notices: [notice], cursor: "next" };
  f.replies[0]!(Response.json(first)); await tick();
  click(f.status.find(notice.title));
  f.replies[1]!(Response.json({ title: notice.title, body: "<em>원문</em>\n두 번째 줄" })); await tick();
  // U59: the stored HTML body reads as its text projection, without the markup.
  assert.ok(f.status.find("원문 두 번째 줄"));
  assert.doesNotMatch(f.status.textContent, /<em>/);
  assert.equal(f.doc.activeElement?.textContent, notice.title);
  click(f.status.find("목록으로")); f.replies[2]!(Response.json(first)); await tick();
  click(f.status.find("다음 페이지")); f.replies[3]!(Response.json({ notices: [], cursor: null })); await tick();
  click(f.status.find("이전 페이지")); f.replies[4]!(Response.json(first)); await tick();
  click(f.status.find("닫기")); assert.doesNotMatch(f.status.textContent, /합성 공지|원문/);
  assert.equal(f.doc.activeElement, trigger);
  const list = { action: "list", courseKey: "fixture-course" };
  assert.deepEqual(f.posts, [list, { action: "read", courseKey: "fixture-course", artifactId: notice.artifactId, revisionId: notice.revisionId },
    list, { ...list, cursor: "next" }, list]);
});

test("hiding the timetable, rotating the account or closing the panel invalidates pending notice reads and detached controls", async () => {
  for (const reason of ["close", "account", "hidden"] as const) {
    const f = noticeFixture(), load = f.refresh();
    f.reads[0]!(f.ready("original course")); await load;
    const row = f.status.find("수집된 공지"); click(row);
    f.replies[0]!(Response.json({ notices: [notice], cursor: null })); await tick();
    const title = f.status.find(notice.title); click(title);
    if (reason === "account") f.changing();
    else if (reason === "hidden") { f.doc.hidden = true; f.doc.dispatchEvent(new Event("visibilitychange")); }
    else click(f.status.find("닫기"));
    click(title);
    if (reason !== "close") click(row);
    f.replies[1]!(Response.json({ title: notice.title, body: "이전 계정 본문" })); await tick();
    assert.doesNotMatch(f.status.textContent, /이전 계정 본문|합성 공지/);
    assert.equal(f.posts.length, 2);
  }
});

test("empty, unconnected collection, access loss and service errors have distinct student messages", async () => {
  const f = noticeFixture(), load = f.refresh(); f.reads[0]!(f.ready("course")); await load;
  for (const [index, [code, message]] of ([[200, /아직 수집된 공지가 없/], [409, /수집.*연결/],
    [403, /권한/], [401, /계정/], [503, /불러오지 못/]] as const).entries()) {
    click(f.status.find("수집된 공지"));
    f.replies[index]!(Response.json(code === 200 ? { notices: [], cursor: null } : { error: "internal_source_unavailable" }, { status: code })); await tick();
    assert.match(f.status.textContent, message); assert.doesNotMatch(f.status.textContent, /internal_source/);
  }
});

test("a timed out notice request can be retried from the same course", async () => {
  let calls = 0;
  const f = timetableFixture(async () => {
    if (++calls === 1) throw new DOMException("private fixture error", "TimeoutError");
    return Response.json({ notices: [notice], cursor: null });
  });
  const load = f.refresh(); f.reads[0]!(f.ready("course")); await load;
  const trigger = f.status.find("수집된 공지");
  click(trigger); await tick();
  assert.match(f.status.textContent, /불러오지 못/);
  assert.doesNotMatch(f.status.textContent, /private fixture/);
  click(trigger); await tick(); assert.ok(f.status.find(notice.title)); assert.equal(calls, 2);
});
