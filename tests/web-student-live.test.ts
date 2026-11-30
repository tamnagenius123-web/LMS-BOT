import assert from "node:assert/strict";
import test from "node:test";
import { isPreview, loadStudentOverview } from "../apps/web/src/student-live.js";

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
