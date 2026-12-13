import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Artifact, ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { VideoResolution } from "../packages/contracts/src/media.js";
import { hashValue } from "../packages/core/src/collection.js";
import { httpPartUploadPort } from "../packages/runtime/src/part-upload.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { mediaBytesKey, partBroker, R2_MIN_PART_BYTES } from "../packages/vault/src/object-parts.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { MediaDownloadStore } from "../workers/media/src/download.js";
import { mediaService } from "../workers/media/src/index.js";
import { partedBytes } from "../workers/media/src/media-bytes.js";
import { PART_TENANT_HEADER } from "../workers/media/src/part-route.js";
import { FakeMultipartBucket } from "./fake-multipart-bucket.js";

// LV03 slice 3 — the download store moves originals through bounded parts: prepare uploads the
// downloaded file part by part, complete reads it back range by range into the workdir, hashes it
// and probes it there. Synthetic bytes; the download and probe ports are stubs.
const TENANT = "tenant-a", PART = R2_MIN_PART_BYTES;
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const SOURCE_URL = "https://ssuin-object.commonscdn.com/ssu-contents/contents99/ssu9999999/SYNVID001/contents/media_files/mobile/ssmovie.mp4";

async function storeResolution(vault: VaultStore): Promise<ArtifactRef> {
  const detail: VideoResolution = { itemId: "item-1", courseKey: "2099-1/SYN-101/01", status: "resolved", contentId: "SYNVID001",
    tenantPath: "contents99/ssu9999999", sourceUrl: SOURCE_URL, candidates: [], evidence: [], reason: null };
  const contentHash = await hashValue(detail);
  const ref: ArtifactRef = { tenantId: TENANT, artifactId: "video-resolution/2099-1/SYN-101/01/item-1", revisionId: contentHash };
  const artifact: Artifact<VideoResolution> = { schemaVersion: "1", ...ref, kind: "VideoResolution", courseKey: detail.courseKey,
    observedAt: "2026-12-14T00:00:00Z", contentHash, provenance: { state: "derived", method: "fixture" }, state: "complete",
    producer: { pluginId: "media-resolve", version: "0.1.0", runId: "fixture", release: "test" }, inputRefs: [], evidenceRefs: [], data: detail };
  await vault.putArtifact(artifact);
  await vault.commitHead(ref, null);
  return ref;
}

function setup(original: Uint8Array, bytesVia: "broker" | "route" = "broker") {
  const bucket = new FakeMultipartBucket();
  const config = { partBytes: PART, requestBodyLimitBytes: 8 * 1024 * 1024 };
  const port = bytesVia === "broker" ? partBroker(bucket, config)(TENANT) : httpPartUploadPort((path, init) => mediaService.fetch(
    new Request(`https://media.internal${path}`, { method: init.method, body: typeof init.body === "string" ? init.body : new Uint8Array(init.body),
      headers: { "content-type": init.contentType, [PART_TENANT_HEADER]: TENANT } }),
    { VAULT: bucket, MEDIA_PART_BYTES: String(PART), MEDIA_REQUEST_BODY_LIMIT_BYTES: String(config.requestBodyLimitBytes) }));
  const objects = new MemoryObjectStore(), vault = new VaultStore(objects);
  const calls = { download: 0, probed: [] as string[] };
  const store = new MediaDownloadStore({ vault, objects, bytes: partedBytes(port, PART), workdir: mkdtempSync(join(tmpdir(), "lv03-dl-")),
    now: () => "2026-12-14T00:00:00Z", release: "test",
    download: { download: async (_url, dest) => { calls.download++; writeFileSync(dest, original); } },
    probe: { probeFile: async path => { calls.probed.push(sha(readFileSync(path))); return { status: "ok", durationSeconds: 60, formatName: "mp4" }; } } });
  return { bucket, vault, objects, store, calls };
}

for (const via of ["broker", "route"] as const) {
  test(`an original larger than one part is staged and read back in bounded parts (${via})`, async () => {
    const original = randomBytes(PART + 3);
    const { bucket, vault, objects, store, calls } = setup(original, via);
    const prepared = await store.prepare({ tenantId: TENANT, userId: "u", runId: "r", resolution: await storeResolution(vault) });
    assert.equal(prepared.status, "prepared");
    if (prepared.status !== "prepared") return;
    assert.equal(prepared.detail.objectKey, mediaBytesKey(TENANT, sha(original)));
    assert.equal(sha(bucket.objects.get(prepared.detail.objectKey)!), sha(original));
    assert.ok(bucket.largestPart <= PART, "no write exceeds one part");
    assert.equal((await objects.list("media-bytes/")).length, 0, "the original never passes through the whole-buffer store");
    const completed = await store.complete({ tenantId: TENANT, userId: "u", runId: "r", prepare: prepared.prepare });
    assert.equal(completed.status, "completed");
    assert.ok(bucket.reads.length >= 2 && bucket.reads.every(r => r.length <= PART), "readback is ranged, one part at most");
    assert.deepEqual(calls.probed, [sha(original)], "the probe sees exactly the staged bytes");
    const again = await store.prepare({ tenantId: TENANT, userId: "u", runId: "r2", resolution: await storeResolution(vault) });
    assert.equal(again.status, "prepared");
    assert.equal(calls.download, 1, "a valid staging is reused without downloading again");
  });
}

test("stored bytes that no longer hash to the prepared value fail completion", async () => {
  const original = randomBytes(PART + 3);
  const { bucket, vault, store } = setup(original);
  const prepared = await store.prepare({ tenantId: TENANT, userId: "u", runId: "r", resolution: await storeResolution(vault) });
  if (prepared.status !== "prepared") return assert.fail("not prepared");
  bucket.objects.set(prepared.detail.objectKey, randomBytes(original.length));
  const completed = await store.complete({ tenantId: TENANT, userId: "u", runId: "r", prepare: prepared.prepare });
  assert.equal(completed.status, "failed");
  assert.match(completed.status === "failed" ? completed.reason : "", /staged bytes hash mismatch/);
});

test("ranged reads are bounded and scoped to the caller's tenant", async () => {
  const bucket = new FakeMultipartBucket();
  const broker = partBroker(bucket, { partBytes: PART, requestBodyLimitBytes: 8 * 1024 * 1024 });
  const key = mediaBytesKey(TENANT, "a".repeat(64));
  bucket.objects.set(key, new Uint8Array(10));
  await assert.rejects(broker(TENANT).read(key, 0, PART + 1), /read range/);
  await assert.rejects(broker("tenant-b").read(key, 0, 10), /this tenant/);
  await assert.rejects(broker("tenant-b").stat(key), /this tenant/);
  assert.deepEqual(await broker(TENANT).stat(key), { byteSize: 10 });
});
