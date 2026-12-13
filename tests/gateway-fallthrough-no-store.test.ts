// DP04.37 finding T2: the gateway's not-found fallthrough (workers/gateway/src/index.ts) answers any path or method no
// route takes. Under /api/ the answer must never be cached (Cache-Control: no-store, like every personal route) and must
// carry no data beyond its fixed status; outside /api/ the fallthrough keeps its existing headers.
import assert from "node:assert/strict";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";

const origin = "https://gateway.fixture.invalid";

test("an unknown /api/student path or method answers a fixed 404 that is never cached", async () => {
  for (const [method, path] of [["GET", "/api/student/no-such-route"], ["POST", "/api/student/no-such-route"],
    ["GET", "/api/student/feedback"], ["PUT", "/api/student/course-notes"], ["GET", "/api/no-such-area"]] as const) {
    const response = await gateway.fetch(new Request(origin + path, { method, headers: { origin, cookie: "__Host-lms-session=" + "a".repeat(43) } }), {});
    assert.equal(response.status, 404, `${method} ${path}`);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/, `${method} ${path}: never cached`);
    assert.deepEqual(await response.json(), { worker: "gateway", status: "not_found" }, `${method} ${path}: no data`);
  }
});

test("outside /api/ the fallthrough keeps its headers", async () => {
  const response = await gateway.fetch(new Request(origin + "/no-such-page.txt"), {});
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("cache-control"), null);
});
