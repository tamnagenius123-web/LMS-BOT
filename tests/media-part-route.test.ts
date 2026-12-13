import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { mediaBytesKey, R2_MIN_PART_BYTES } from "../packages/vault/src/object-parts.js";
import { httpPartUploadPort, uploadFileInParts, type PartSend } from "../packages/runtime/src/part-upload.js";
import media, { mediaService } from "../workers/media/src/index.js";
import { PART_TENANT_HEADER } from "../workers/media/src/part-route.js";
import { FakeMultipartBucket } from "./fake-multipart-bucket.js";

// LV03 slice 2 — the media Worker /parts/* route over the service-binding entrypoint, driven by the
// runtime host's HTTP port. `send` plays the trusted gateway broker: it is the only party that sets
// the tenant header. Synthetic bytes only.
const configured = (bucket: FakeMultipartBucket) => ({
  VAULT: bucket, MEDIA_PART_BYTES: String(R2_MIN_PART_BYTES), MEDIA_REQUEST_BODY_LIMIT_BYTES: String(8 * 1024 * 1024),
});
const via = (env: object, tenantId: string | null): PartSend => (path, init) => mediaService.fetch(
  new Request(`https://media.internal${path}`, { method: init.method,
    body: typeof init.body === "string" ? init.body : new Uint8Array(init.body),
    headers: { "content-type": init.contentType, ...(tenantId ? { [PART_TENANT_HEADER]: tenantId } : {}) } }), env);
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function withFile(bytes: Uint8Array, run: (path: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "lv03-route-"));
  try { const path = join(dir, "original.mp4"); await writeFile(path, bytes); await run(path); }
  finally { await rm(dir, { recursive: true, force: true }); }
}

test("the host uploads a multi-part original through the media Worker route", async () => {
  const bucket = new FakeMultipartBucket(), bytes = randomBytes(R2_MIN_PART_BYTES + 11);
  await withFile(bytes, async path => {
    const result = await uploadFileInParts(path, "tenant-a", httpPartUploadPort(via(configured(bucket), "tenant-a")), R2_MIN_PART_BYTES);
    assert.equal(result.status, "stored");
    assert.equal(result.key, mediaBytesKey("tenant-a", sha(bytes)));
    assert.equal(sha(bucket.objects.get(result.key)!), sha(bytes));
  });
});

test("the broker's tenant, not the host, decides which keys may be written", async () => {
  const bucket = new FakeMultipartBucket(), bytes = randomBytes(32);
  await withFile(bytes, async path => {
    await assert.rejects(uploadFileInParts(path, "tenant-a", httpPartUploadPort(via(configured(bucket), "tenant-b")), R2_MIN_PART_BYTES),
      /403 scope/);
    await assert.rejects(uploadFileInParts(path, "tenant-a", httpPartUploadPort(via(configured(bucket), null)), R2_MIN_PART_BYTES),
      /400 bad_request/);
  });
  assert.equal(bucket.uploads.size, 0);
});

test("without a configured limit the route is unavailable instead of guessing one", async () => {
  const send = via({ VAULT: new FakeMultipartBucket() }, "tenant-a");
  const response = await send("/parts/begin", { method: "POST", body: JSON.stringify({ key: mediaBytesKey("tenant-a", "a".repeat(64)) }), contentType: "application/json" });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { ok: false, code: "parts_unavailable" });
});

test("a part larger than the part size is refused and never stored", async () => {
  const bucket = new FakeMultipartBucket();
  const response = await mediaService.fetch(new Request(`https://media.internal/parts/part?key=${mediaBytesKey("tenant-a", "a".repeat(64))}&uploadId=u&partNumber=1`,
    { method: "PUT", body: new Uint8Array(R2_MIN_PART_BYTES + 1), headers: { [PART_TENANT_HEADER]: "tenant-a" } }), configured(bucket));
  assert.equal(response.status, 413);
  assert.equal(bucket.largestPart, 0);
});

test("the public export does not serve the part route, and other paths still reach the action entrypoint", async () => {
  const publicResponse = await media.fetch(new Request("https://media.example/parts/begin", { method: "POST", body: "{}" }));
  assert.equal(publicResponse.status, 404);
  const health = await mediaService.fetch(new Request("https://media.internal/health"), configured(new FakeMultipartBucket()));
  assert.equal(health.status, 200);
});
