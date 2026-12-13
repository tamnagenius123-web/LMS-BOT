import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { downloadFileInParts, uploadFileInParts } from "../../../packages/runtime/src/part-upload.js";
import { mediaBytesKey, type PartUploadPort } from "../../../packages/vault/src/object-parts.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";

// LV03 slice 3: how a media store moves bytes between its local workdir and
// object storage. Every media object is content-addressed
// (media-bytes/<tenant>/<sha256>), so the store asks for three things only:
// stage a local file, read a stored size, and copy a stored object back to a
// local file with its hash. The object-store implementation keeps the original
// whole-buffer behaviour (tests, small files); the part implementation never
// holds a file whole and needs no R2 credential on the host.
export interface MediaBytesPort {
  stage(tenantId: string, path: string): Promise<{ objectKey: string; sha256: string; byteSize: number }>;
  size(objectKey: string): Promise<number | null>;
  fetchTo(objectKey: string, path: string): Promise<{ sha256: string; byteSize: number } | null>;
}

const sha256Hex = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const keySha = (objectKey: string): string => objectKey.slice(objectKey.lastIndexOf("/") + 1);

export function objectStoreBytes(objects: ObjectStorePort): MediaBytesPort {
  return {
    async stage(tenantId, path) {
      const bytes = await readFile(path);
      const sha256 = sha256Hex(bytes), objectKey = mediaBytesKey(tenantId, sha256);
      if (!(await objects.putIfMatch(objectKey, bytes, null))) {
        const existing = await objects.get(objectKey);
        if (!existing || existing.etag !== sha256) throw new Error(`staged object integrity mismatch at ${objectKey}`);
      }
      return { objectKey, sha256, byteSize: bytes.length };
    },
    async size(objectKey) {
      const stored = await objects.get(objectKey);
      return stored && stored.etag === keySha(objectKey) ? stored.body.length : null;
    },
    async fetchTo(objectKey, path) {
      const stored = await objects.get(objectKey);
      if (!stored) return null;
      await writeFile(path, stored.body);
      return { sha256: sha256Hex(stored.body), byteSize: stored.body.length };
    },
  };
}

export function partedBytes(port: PartUploadPort, partBytes: number): MediaBytesPort {
  return {
    async stage(tenantId, path) {
      const { key, sha256, byteSize } = await uploadFileInParts(path, tenantId, port, partBytes);
      return { objectKey: key, sha256, byteSize };
    },
    async size(objectKey) { return (await port.stat(objectKey))?.byteSize ?? null; },
    fetchTo: (objectKey, path) => downloadFileInParts(objectKey, path, port, partBytes),
  };
}
