import assert from "node:assert/strict";
import test from "node:test";
import { studentCollectionFixture } from "./student-collection-fixture.js";

// The shared collection fixture must serve the routes the built app reads after a collection, without per-test
// workarounds: the calendar needs a DIGEST binding and the lecture reader needs streamed bucket bodies.
test("the collection fixture serves the calendar and lecture routes after a real collect", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect();
  const collected = await (await f.request("/api/student/collect", cookie, {})).json();
  assert.equal(collected.collection.result.status, "collected");

  const calendar = await f.request("/api/student/calendar", cookie, { action: "list", requestId: crypto.randomUUID() });
  assert.equal(calendar.status, 200);
  let page = await calendar.json();
  if (page.pending) page = await (await f.request("/api/student/calendar", cookie, { action: "list", requestId: crypto.randomUUID() })).json();
  assert.equal(page.pending, false);
  assert.ok(Array.isArray(page.events));

  const overview = await (await f.request("/api/student/overview", cookie)).json();
  assert.equal(overview.status, "ready");
  assert.ok(overview.courses.length > 0);
  for (const course of overview.courses) {
    const lectures = await f.request("/api/student/lectures?" + new URLSearchParams({ courseId: course.id }), cookie);
    assert.equal(lectures.status, 200, `lectures for ${course.id}`);
  }
});
