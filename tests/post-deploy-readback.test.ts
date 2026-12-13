import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import gateway from "../workers/gateway/src/index.js";
import { withStudentWeb } from "../workers/gateway/src/web-serving.js";
import digest from "../workers/digest/src/index.js";
import media from "../workers/media/src/index.js";
import study from "../workers/study/src/index.js";
import { readback, targetsFor } from "../scripts/live/post-deploy-readback.mjs";
import { authorityFixture } from "./gateway-authority-fixture.js";

// DEP01 slice 3: the post-deploy readback, run against the in-process Workers
// (the gateway with its authority objects, serving a synthetic web document).
// The script itself is never run against production by an agent.
const GATEWAY = "https://lms-bot-gateway.example-account.workers.dev";
const html = "<!doctype html><html><head></head><body><script>boot();</script></body></html>";

function deployment(t: { after(fn: () => void): void }, web = withStudentWeb(gateway, () => html,
  createHash("sha256").update(html).digest("hex"))) {
  const authorities = authorityFixture(); t.after(() => authorities.close());
  const sent: { url: string; method: string; headers: [string, string][] }[] = [];
  const workers: Record<string, { fetch(request: Request, env?: never): Promise<Response> | Response }> = {
    "lms-bot-gateway": { fetch: request => web.fetch(request, authorities.env as never) },
    "lms-bot-digest": digest, "lms-bot-media": media, "lms-bot-study": study,
  };
  const fetchImpl = async (url: string, init: RequestInit) => {
    sent.push({ url, method: init.method ?? "GET", headers: [...new Headers(init.headers).entries()] });
    const worker = workers[new URL(url).hostname.split(".")[0]!];
    return worker ? worker.fetch(new Request(url, init) as never) : new Response("no such host", { status: 502 });
  };
  return { fetchImpl, sent };
}

test("targets derive the public workers.dev origins and leave the collector to the gateway", () => {
  const targets = targetsFor(GATEWAY, {});
  assert.deepEqual(targets.health.map(h => [h.worker, h.origin]), [
    ["gateway", GATEWAY],
    ["collector", null],
    ["digest", "https://lms-bot-digest.example-account.workers.dev"],
    ["media", "https://lms-bot-media.example-account.workers.dev"],
    ["study", "https://lms-bot-study.example-account.workers.dev"],
  ]);
  assert.equal(targetsFor("https://app.example.org", { digest: "https://d.example.org" }).health
    .find(h => h.worker === "media")!.origin, null);
  assert.throws(() => targetsFor("http://insecure.example", {}));
});

test("a current deployment passes every row, with GET requests only and no credentials", async t => {
  const d = deployment(t);
  const rows = await readback(targetsFor(GATEWAY, {}), d.fetchImpl);
  assert.deepEqual(rows.filter(row => row.result === "fail"), []);
  assert.deepEqual(rows.map(row => [row.check, row.result]), [
    ["health gateway", "pass"], ["health collector", "skip"], ["health digest", "pass"], ["health media", "pass"],
    ["health study", "pass"], ["web index security headers", "pass"],
    ["student /api/student/overview", "pass"], ["student /api/student/usage", "pass"], ["student /api/student/tasks", "pass"],
    ["google connect", "pass"],
  ]);
  assert.ok(d.sent.length > 0);
  for (const request of d.sent) {
    assert.equal(request.method, "GET");
    assert.ok(!request.headers.some(([name]) => ["cookie", "authorization"].includes(name)), request.url);
  }
  // Without a session the connect route answers sign-in first, so configuration is not observable here.
  assert.match(rows.at(-1)!.observed, /sign_in_required/);
});

test("missing security headers, a cacheable 401 or a 503 student route fail their rows", async t => {
  const bare = { fetch: async (request: Request, env?: never) => {
    const url = new URL(request.url);
    if (url.pathname === "/") return new Response(html, { headers: { "content-type": "text/html" } });
    const response = await gateway.fetch(request, env as never);
    if (url.pathname === "/api/student/usage")
      return new Response(await response.text(), { status: 401, headers: { "cache-control": "public, max-age=60" } });
    return response;
  } };
  const d = deployment(t, bare as never);
  const rows = await readback(targetsFor(GATEWAY, {}), d.fetchImpl);
  const failed = rows.filter(row => row.result === "fail").map(row => row.check);
  assert.deepEqual(failed, ["web index security headers", "student /api/student/usage"]);
  const unbound = await readback(targetsFor(GATEWAY, {}), async (url, init) =>
    url.includes("/api/student/overview") ? gateway.fetch(new Request(url, init), {} as never) : d.fetchImpl(url, init));
  assert.equal(unbound.find(row => row.check === "student /api/student/overview")!.result, "fail");
});
