import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const url = (path) => new URL(path, import.meta.url);

const receipt = JSON.parse(await readFile(
  url("./dist/student-web-receipt.json"), "utf8",
));

const html = await readFile(
  url("../../apps/web/dist/index.html"),
);
const worker = await readFile(url("./dist/worker.mjs"));

const evidence = (bytes) => ({
  sha256: createHash("sha256").update(bytes).digest("hex"),
  bytes: bytes.length,
});

assert.deepEqual(receipt, {
  schemaVersion: 1,
  html: evidence(html),
  worker: evidence(worker),
}, "Receipt does not match actual build artifacts");

const { default: gateway } = await import(
  url("./dist/worker.mjs").href
);

const request = (path, method = "GET") =>
  gateway.fetch(new Request(
    `https://fixture.invalid${path}`,
    { method },
  ));

for (const path of ["/", "/index.html"]) {
  const get = await request(path);
  assert.equal(get.status, 200);
  assert.deepEqual(Buffer.from(await get.arrayBuffer()), html);

  const head = await request(path, "HEAD");
  assert.equal(head.status, 200);
  assert.equal((await head.arrayBuffer()).byteLength, 0);
}

const health = await request("/health");
assert.equal(health.status, 200);
assert.match(
  health.headers.get("content-type") ?? "",
  /application\/json/i,
);
assert.deepEqual(await health.json(), {
  worker: "gateway",
  status: "ok",
});

const missing = await request("/__synthetic_missing__");
assert.equal(missing.status, 404);

console.log("PASS: receipt hashes, bytes and built Worker responses");
