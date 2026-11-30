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

function timetableFixture() {
  class Element {
    private text = "";
    private children: Element[] = [];
    get textContent(): string { return this.text + this.children.map(c => c.textContent).join(""); }
    set textContent(value: string) { this.text = value; this.children = []; }
    append(child: Element) { this.children.push(child); }
    replaceChildren(...children: Element[]) { this.text = ""; this.children = children; }
  }
  const doc = Object.assign(new EventTarget(), { defaultView: new EventTarget(), hidden: false, createElement: () => new Element() });
  const status = Object.assign(new Element(), { ownerDocument: doc });
  const retry = { disabled: false };
  const reads: ((v: StudentOverview) => void)[] = [];
  let noteCourses: readonly string[] = [];
  const timetable = mountStudentTimetable(status as unknown as HTMLElement, retry as HTMLButtonElement,
    () => new Promise(resolve => { reads.push(resolve); }), rows => { noteCourses = rows.map(row => row.id); });
  const ready = (name: string): StudentOverview => ({ status: "ready", courses: [{ id: name, name, room: null, schedule: null }], updatedAt: null });
  return { doc, status, retry, reads, ...timetable, ready, noteCourses: () => noteCourses };
}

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
  assert.equal(f.status.textContent, "new course");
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
  assert.equal(f.status.textContent, "new student's class");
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
  assert.equal(f.status.textContent, "current student's class");
});
