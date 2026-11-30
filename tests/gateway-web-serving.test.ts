import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import gateway from "../workers/gateway/src/index.js";
import { withStudentWeb } from "../workers/gateway/src/web-serving.js";

const sample = "<!doctype html><title>LMS-BOT synthetic demo</title>";
const origin = "https://gateway.example";
const revision = createHash("sha256").update(sample).digest("hex");
const worker = withStudentWeb(gateway, () => sample, revision);
test("gateway serves the student app on GET/HEAD root only", async () => {
  for (const path of ["/", "/?ui=b", "/index.html"]) {
    const get = await worker.fetch(new Request(origin + path));
    assert.equal(get.status, 200);
    assert.match(get.headers.get("content-type")!, /^text\/html/);
    assert.equal(await get.text(), sample);
  }
  const head = await worker.fetch(new Request(origin + "/", {method:"HEAD"}));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal((await worker.fetch(new Request(origin + "/missing"))).status, 404);
  assert.equal((await worker.fetch(new Request(origin + "/", {method:"POST"}))).status, 404);
});
test("existing API responses are not replaced with HTML", async () => {
  const health = await worker.fetch(new Request(origin + "/health"));
  assert.deepEqual(await health.json(), {worker:"gateway", status:"ok"});
  const malformed = await worker.fetch(new Request(origin + "/actions", {method:"POST", body:"not-json"}));
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).code, "bad_request");
  const noSession = await worker.fetch(new Request(origin + "/browser/tasks", {method:"POST",headers:{origin}}));
  assert.equal(noSession.status, 401);
  assert.equal((await noSession.json()).code, "unauthenticated");
});

test("the built revision appears on app GET and HEAD only", async () => {
  for (const path of ["/", "/index.html"]) {
    const get = await worker.fetch(new Request(origin + path));
    const head = await worker.fetch(new Request(origin + path, {method:"HEAD"}));
    assert.equal(get.headers.get("x-lms-web-revision"), revision);
    assert.equal(head.headers.get("x-lms-web-revision"), revision);
    assert.equal(createHash("sha256").update(await get.text()).digest("hex"), revision);
    assert.equal(await head.text(), "");
  }
  for (const path of ["/health", "/api/__be03_missing__", "/__be03_missing__"]) {
    const response = await worker.fetch(new Request(origin + path));
    assert.equal(response.headers.get("x-lms-web-revision"), null);
  }
  const post = await worker.fetch(new Request(origin + "/", {method:"POST"}));
  assert.equal(post.headers.get("x-lms-web-revision"), null);
});
