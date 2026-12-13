import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import gateway from "../workers/gateway/src/index.js";
import { withStudentWeb } from "../workers/gateway/src/web-serving.js";
import { authorityFixture } from "./gateway-authority-fixture.js";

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

// BE03 remaining scope. The web app routes by location.hash only
// (apps/web/src/core/context.ts: resolveRoute(location.hash); history
// writes touch only the query and the fragment), so every client view is
// reachable from "/" and a fragment never reaches the server. Deep paths
// therefore stay with the gateway: no HTML may shadow an API, memory,
// action, browser or health route, and an unknown path stays a JSON 404.
const methods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
const appPaths = ["/", "/index.html", "/?ui=c", "/index.html?ui=c", "/?state=empty"];
const gatewayPaths = ["/courses", "/calendar", "/settings", "/index.htm", "/index.html/", "/assets/app.js",
  "/api/student/overview", "/api/student/connection", "/api/__be03_missing__", "/memory/review", "/memory/proposals",
  "/actions", "/browser/tasks", "/health", "/HEALTH"];

test("method x route matrix: only GET/HEAD on the app document return the app", async () => {
  for (const method of methods) for (const path of [...appPaths, ...gatewayPaths]) {
    const served = await worker.fetch(new Request(origin + path, { method }));
    const direct = await gateway.fetch(new Request(origin + path, { method }));
    const isApp = (method === "GET" || method === "HEAD") && appPaths.includes(path);
    const label = `${method} ${path}`;
    assert.equal(served.headers.get("x-lms-web-revision"), isApp ? revision : null, label);
    if (isApp) {
      assert.equal(served.status, 200, label);
      assert.equal(await served.text(), method === "HEAD" ? "" : sample, label);
      continue;
    }
    // Not the app: byte-for-byte what the bare gateway answers, never HTML.
    assert.equal(served.status, direct.status, label);
    assert.doesNotMatch(served.headers.get("content-type") ?? "", /^text\/html/, label);
    assert.equal(await served.text(), await direct.text(), label);
  }
});

test("HEAD carries exactly the GET headers with no body", async () => {
  for (const path of appPaths) {
    const get = await worker.fetch(new Request(origin + path));
    const head = await worker.fetch(new Request(origin + path, { method: "HEAD" }));
    assert.deepEqual([...head.headers], [...get.headers], path);
    assert.equal((await head.arrayBuffer()).byteLength, 0, path);
  }
});

test("the revision is a strong validator: a matching If-None-Match revalidates with 304", async () => {
  const etag = `"${revision}"`;
  for (const method of ["GET", "HEAD"]) for (const path of ["/", "/index.html?ui=c"]) {
    const first = await worker.fetch(new Request(origin + path, { method }));
    assert.equal(first.headers.get("etag"), etag);
    assert.equal(first.headers.get("cache-control"), "no-cache");
    for (const match of [etag, `W/"other", ${etag}`, "*"]) {
      const again = await worker.fetch(new Request(origin + path, { method, headers: { "if-none-match": match } }));
      assert.equal(again.status, 304, `${method} ${path} ${match}`);
      assert.equal(await again.text(), "");
      assert.equal(again.headers.get("etag"), etag);
      assert.equal(again.headers.get("x-lms-web-revision"), revision);
      assert.equal(again.headers.get("cache-control"), "no-cache");
      assert.equal(again.headers.get("content-type"), null, "a 304 carries no representation metadata");
    }
    // A stale revision (a previous deploy) gets the full new document.
    const stale = await worker.fetch(new Request(origin + path, { method, headers: { "if-none-match": `"${"0".repeat(64)}"` } }));
    assert.equal(stale.status, 200);
    assert.equal(await stale.text(), method === "HEAD" ? "" : sample);
  }
  // Without a build revision there is no validator, so nothing can be revalidated.
  const unstamped = withStudentWeb(gateway, () => sample);
  const plain = await unstamped.fetch(new Request(origin + "/", { headers: { "if-none-match": "*" } }));
  assert.equal(plain.status, 200);
  assert.equal(plain.headers.get("etag"), null);
});

test("authenticated routing: the document is session-independent and the first API reads carry the session", async t => {
  const f = authorityFixture(); t.after(f.close);
  const env = { ...f.env, LMS_VERIFY: { verify: async () => ({ status: "verified" as const }) } };
  const connected = await worker.fetch(new Request(origin + "/api/student/connect", { method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ loginId: "synthetic-be03-student", password: "synthetic-be03-password" }) }), env as never);
  assert.equal(connected.status, 200);
  const cookie = connected.headers.get("set-cookie")!.split(";")[0]!;
  assert.match(cookie, /^__Host-lms-session=/);
  const read = (path: string, signedIn: boolean) =>
    worker.fetch(new Request(origin + path, { headers: signedIn ? { cookie } : {} }), env as never);

  // The app document is public and identical for both: no cookie is read, set or varied on.
  const out = await read("/", false), inn = await read("/", true);
  for (const response of [out, inn]) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("set-cookie"), null);
    assert.equal(response.headers.get("vary"), null);
  }
  assert.deepEqual([...inn.headers], [...out.headers]);
  assert.equal(await inn.text(), await out.text());

  // The app's first reads (apps/web/src/live/boot.ts, student-live.ts) are where the session decides.
  const outConnection = await read("/api/student/connection", false);
  assert.equal(outConnection.status, 200);
  assert.equal((await outConnection.json() as { state: string }).state, "unconnected");
  const inConnection = await read("/api/student/connection", true);
  assert.equal(inConnection.status, 200);
  assert.equal((await inConnection.json() as { state: string }).state, "connected");
  const outOverview = await read("/api/student/overview", false);
  assert.equal(outOverview.status, 401);
  assert.deepEqual(await outOverview.json(), { status: "sign_in_required" });
  const inOverview = await read("/api/student/overview", true);
  assert.equal(inOverview.status, 503, "a signed-in owner reaches the honest unbound read-model state, not a sign-in wall");
  for (const response of [outConnection, inConnection, outOverview, inOverview])
    assert.equal(response.headers.get("x-lms-web-revision"), null);
});
