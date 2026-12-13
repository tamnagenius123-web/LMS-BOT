import { createHash } from "node:crypto";
import type { R2MultipartBucketLike, R2MultipartUploadLike, R2UploadedPart } from "../packages/vault/src/object-parts.js";
import type { R2BucketLike } from "../packages/vault/src/r2-object-store.js";

// The fake follows R2's multipart rules that matter here:
// parts other than the last share one size, and complete() assembles parts 1..n in order.
// A real R2 binding has both surfaces; the plain one is backed by the same map.
export class FakeMultipartBucket implements R2MultipartBucketLike, R2BucketLike {
  objects = new Map<string, Uint8Array>();
  uploads = new Map<string, { key: string; parts: Map<number, Uint8Array>; aborted: boolean }>();
  largestPart = 0;
  async head(key: string) { const o = this.objects.get(key); return o ? { size: o.length, etag: String(o.length) } : null; }
  reads: { offset: number; length: number }[] = [];
  async get(key: string, options?: { range?: { offset: number; length: number } }) {
    const o = this.objects.get(key);
    if (!o) return null;
    const range = options?.range;
    if (range) this.reads.push(range);
    const body = new Uint8Array(range ? o.subarray(range.offset, range.offset + range.length) : o); // a copy: Buffer.slice is a view
    return { etag: String(o.length), arrayBuffer: async () => body.buffer };
  }
  async put(key: string, body: Uint8Array) { this.objects.set(key, body.slice()); return { etag: String(body.length) }; }
  async list() { return { objects: [...this.objects.keys()].map(key => ({ key })), truncated: false }; }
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
