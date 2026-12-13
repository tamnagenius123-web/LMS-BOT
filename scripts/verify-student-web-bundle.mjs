// Local smoke only: node workers/gateway/build.mjs && node scripts/verify-student-web-bundle.mjs
// It invokes the built Worker in process with a synthetic origin and no live bindings.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";

const receiptPath = new URL("../workers/gateway/dist/student-web-receipt.json", import.meta.url);
const workerPath = new URL("../workers/gateway/dist/worker.mjs", import.meta.url);
const htmlPath = new URL("../apps/web/dist/index.html", import.meta.url);
const [receiptJson, workerBytes, htmlBytes] = await Promise.all([
  readFile(receiptPath, "utf8"), readFile(workerPath), readFile(htmlPath),
]);
const receipt = JSON.parse(receiptJson);
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
assert.equal(receipt.schemaVersion, 1);
assert.deepEqual(receipt.worker, { sha256: sha256(workerBytes), bytes: workerBytes.length });
assert.deepEqual(receipt.html, { sha256: sha256(htmlBytes), bytes: htmlBytes.length });

// The wrapper imports the Cloudflare base class. This smoke never instantiates
// a Durable Object; the stub is only for local import, not a deployed-runtime test.
registerHooks({
  resolve(specifier, context, next) {
    return specifier === "cloudflare:workers"
      ? { url: "data:text/javascript,export class DurableObject {}", shortCircuit: true }
      : next(specifier, context);
  },
});
const { default: worker } = await import(workerPath.href);
const origin = "https://gateway.example";
const request = (path, method = "GET") => new Request(new URL(path, origin), { method });
const header = "x-lms-web-revision";

for (const path of ["/", "/index.html"]) {
  const get = await worker.fetch(request(path));
  const head = await worker.fetch(request(path, "HEAD"));
  assert.equal(get.status, 200);
  assert.equal(head.status, 200);
  assert.match(get.headers.get("content-type") ?? "", /^text\/html/);
  assert.equal(get.headers.get("cache-control"), "no-cache");
  assert.equal(get.headers.get("x-content-type-options"), "nosniff");
  assert.equal(get.headers.get(header), receipt.html.sha256);
  assert.deepEqual(Buffer.from(await get.arrayBuffer()), htmlBytes);
  for (const name of [header, "content-type", "cache-control", "x-content-type-options"]) {
    assert.equal(head.headers.get(name), get.headers.get(name));
  }
  assert.equal((await head.arrayBuffer()).byteLength, 0);
}

const health = await worker.fetch(request("/health"));
assert.equal(health.status, 200);
assert.equal(health.headers.get(header), null);
assert.deepEqual(await health.json(), { worker: "gateway", status: "ok" });
for (const req of [request("/api/__bundle_smoke_missing__"), request("/__bundle_smoke_missing__"), request("/", "POST")]) {
  const response = await worker.fetch(req);
  assert.equal(response.status, 404);
  assert.equal(response.headers.get(header), null);
  assert.doesNotMatch(response.headers.get("content-type") ?? "", /^text\/html/);
}

console.log(JSON.stringify({
  mode: "local-bundled-worker", html: receipt.html, worker: receipt.worker, requests: 8,
}));
