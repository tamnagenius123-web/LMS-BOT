import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  mediaBytesKey, partBroker, PartRefused, R2_MIN_PART_BYTES,
  type R2MultipartBucketLike, type R2MultipartUploadLike, type R2UploadedPart,
} from "../packages/vault/src/object-parts.js";
import { uploadFileInParts } from "../packages/runtime/src/part-upload.js";

// LV03 — bounded-part media writes. The fake follows R2's multipart rules that matter here:
// parts other than the last share one size, and complete() assembles parts 1..n in order.
class FakeMultipartBucket implements R2MultipartBucketLike {
  objects = new Map<string, Uint8Array>();
  uploads = new Map<string, { key: string; parts: Map<number, Uint8Array>; aborted: boolean }>();
  largestPart = 0;
  async head(key: string) { const o = this.objects.get(key); return o ? { size: o.length } : null; }
  async delete(key: string) { this.objects.delete(key); }
  async createMultipartUpload(key: string) {
    const uploadId = `upload-${this.uploads.size + 1}`;
    this.uploads.set(uploadId, { key, parts: new Map(), aborted: false });
    return this.resumeMultipartUpload(key, uploadId);
  }
  resumeMultipartUpload(key: string, uploadId: string): R2MultipartUploadLike {
    const upload = () => {
      const u = this.uploads.get(uploadId);
      if (!u || u.key !== key || u.aborted) throw new Error("no such upload");
      return u;
    };
    return {
      key, uploadId,
      uploadPart: async (partNumber, value) => {
        upload().parts.set(partNumber, value.slice());
        this.largestPart = Math.max(this.largestPart, value.length);
        return { partNumber, etag: createHash("md5").update(value).digest("hex") };
      },
      complete: async (parts: readonly R2UploadedPart[]) => {
        const chunks = parts.map(p => upload().parts.get(p.partNumber)!);
        if (chunks.slice(0, -1).some(c => c.length !== chunks[0]!.length)) throw new Error("parts must share one size");
        const body = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
        let at = 0;
        for (const c of chunks) { body.set(c, at); at += c.length; }
        this.objects.set(key, body);
        return { size: body.length };
      },
      abort: async () => { upload().aborted = true; },
    };
  }
}

const config = { partBytes: R2_MIN_PART_BYTES, requestBodyLimitBytes: 8 * 1024 * 1024 };
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function withFile(bytes: Uint8Array, run: (path: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "lv03-"));
  try { const path = join(dir, "original.mp4"); await writeFile(path, bytes); await run(path); }
  finally { await rm(dir, { recursive: true, force: true }); }
}

test("a file larger than one part round-trips in bounded parts under its content key", async () => {
  const bytes = randomBytes(2 * R2_MIN_PART_BYTES + 7);
  const bucket = new FakeMultipartBucket();
  await withFile(bytes, async path => {
    const result = await uploadFileInParts(path, "tenant-a", partBroker(bucket, config)("tenant-a"), config.partBytes);
    assert.deepEqual(result, { key: mediaBytesKey("tenant-a", sha(bytes)), sha256: sha(bytes), byteSize: bytes.length, status: "stored" });
    assert.equal(sha(bucket.objects.get(result.key)!), sha(bytes), "stored bytes match the original");
    assert.ok(bucket.largestPart <= config.partBytes, "no part exceeds the configured part size");
    const again = await uploadFileInParts(path, "tenant-a", partBroker(bucket, config)("tenant-a"), config.partBytes);
    assert.equal(again.status, "exists", "a replay of the same bytes starts no second upload");
    assert.equal(bucket.uploads.size, 1);
  });
});

test("a tenant cannot write another tenant's key or a non-media key", async () => {
  const bucket = new FakeMultipartBucket();
  const broker = partBroker(bucket, config);
  const foreign = mediaBytesKey("tenant-a", "a".repeat(64));
  await assert.rejects(broker("tenant-b").begin(foreign), PartRefused);
  await assert.rejects(broker("tenant-b").part(foreign, "upload-1", 1, new Uint8Array(1)), PartRefused);
  await assert.rejects(broker("tenant-b").complete(foreign, "upload-1", [{ partNumber: 1, etag: "e" }], 1), PartRefused);
  await assert.rejects(broker("tenant-a").begin("vault/tenant-a/head"), PartRefused);
  await assert.rejects(broker("tenant-a").begin(mediaBytesKey("tenant-a", "not-a-hash")), PartRefused);
  assert.equal(bucket.uploads.size, 0);
});

test("part sizes come from configuration and must fit the request-body limit", () => {
  const bucket = new FakeMultipartBucket();
  assert.throws(() => partBroker(bucket, { partBytes: R2_MIN_PART_BYTES, requestBodyLimitBytes: 0 }), /request-body limit/);
  assert.throws(() => partBroker(bucket, { partBytes: 9 * 1024 * 1024, requestBodyLimitBytes: 8 * 1024 * 1024 }), /fit under/);
  assert.throws(() => partBroker(bucket, { partBytes: 1024, requestBodyLimitBytes: 8 * 1024 * 1024 }), /minimum part size/);
});

test("completion refuses a gapped layout or a size the parts cannot hold, and removes a mismatched object", async () => {
  const bucket = new FakeMultipartBucket();
  const port = partBroker(bucket, config)("tenant-a");
  const body = randomBytes(10);
  const key = mediaBytesKey("tenant-a", sha(body));
  const begun = await port.begin(key);
  assert.equal(begun.status, "upload");
  const uploadId = begun.status === "upload" ? begun.uploadId : "";
  await assert.rejects(port.part(key, uploadId, 1, new Uint8Array(config.partBytes + 1)), /part size/);
  const part = await port.part(key, uploadId, 1, body);
  await assert.rejects(port.complete(key, uploadId, [{ ...part, partNumber: 2 }], 10), /without gaps/);
  await assert.rejects(port.complete(key, uploadId, [part], config.partBytes + 1), /part layout/);
  await assert.rejects(port.complete(key, uploadId, [part], 9), /declared byte size/);
  assert.equal(bucket.objects.has(key), false, "an object whose size disagrees is deleted");
});

test("a failed part aborts the upload instead of leaving it open", async () => {
  const bucket = new FakeMultipartBucket();
  const inner = partBroker(bucket, config)("tenant-a");
  let aborted = 0;
  const failing = { ...inner, part: async () => { throw new Error("transport reset"); },
    abort: async (key: string, id: string) => { aborted++; await inner.abort(key, id); } };
  await withFile(randomBytes(R2_MIN_PART_BYTES + 1), async path => {
    await assert.rejects(uploadFileInParts(path, "tenant-a", failing, config.partBytes), /transport reset/);
  });
  assert.equal(aborted, 1);
  assert.equal([...bucket.uploads.values()][0]!.aborted, true);
  assert.equal(bucket.objects.size, 0);
});
