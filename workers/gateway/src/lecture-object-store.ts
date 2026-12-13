import { r2ObjectStore, type R2BucketLike } from "../../../packages/vault/src/r2-object-store.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";

// Both lecture reads and explicit comparison commands use the same remote I/O bounds.
export function boundedLectureObjects(bucket: R2BucketLike): ObjectStorePort {
  const backing = r2ObjectStore(bucket); let calls = 0, bytes = 0;
  const unavailable = () => new Error("lecture storage budget unavailable");
  const spend = () => { if (++calls > 768) throw unavailable(); };
  const checkSize = (size: unknown) => {
    if (size !== undefined && (!Number.isSafeInteger(size) || Number(size) < 0 || Number(size) > 2_000_000
      || bytes + Number(size) > 8_000_000)) throw unavailable();
  };
  const hash = async (body: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(body))),
    byte => byte.toString(16).padStart(2, "0")).join("");
  const copyBody = (body: Uint8Array) => { checkSize(body.byteLength); return new Uint8Array(body); };
  // The ordinary adapter's CAS buffers an entire remote object before hashing. Both GET and CAS
  // instead share this stream reader; the remote object's native etag stays private to the CAS.
  const read = async (key: string) => {
    spend(); const metadata = await bucket.head(key); if (!metadata) return null;
    checkSize((metadata as { size?: unknown }).size);
    spend(); const remote = await bucket.get(key); if (!remote) return null;
    const { size, body } = remote as { size?: unknown; body?: unknown };
    if (!(body instanceof ReadableStream)) throw unavailable();
    const reader = body.getReader(), chunks: Uint8Array[] = []; let length = 0, pulls = 0;
    try {
      checkSize(size);
      if (typeof remote.etag !== "string" || !remote.etag) throw unavailable();
      for (;;) {
        if (++pulls > 1024) throw unavailable();
        const part = await reader.read(); if (part.done) break;
        if (!(part.value instanceof Uint8Array)) throw unavailable();
        length += part.value.byteLength; bytes += part.value.byteLength;
        if (length > 2_000_000 || bytes > 8_000_000) throw unavailable();
        chunks.push(part.value);
      }
      if (size !== undefined && length !== size) throw unavailable();
    } catch (error) { await reader.cancel().catch(() => {}); throw error; }
    finally { reader.releaseLock(); }
    const value = new Uint8Array(length); let offset = 0;
    for (const chunk of chunks) { value.set(chunk, offset); offset += chunk.byteLength; }
    return { body: value, etag: await hash(value), nativeEtag: remote.etag };
  };
  const write = async (key: string, body: Uint8Array, options?: Parameters<R2BucketLike["put"]>[2]) => {
    checkSize(body.byteLength); spend(); bytes += body.byteLength;
    const etag = await hash(body), stored = await bucket.put(key, body, options);
    return stored ? { etag } : null;
  };
  const listPage = async (prefix: string, cursor: string | undefined, limit: number) => {
    spend(); return backing.listPage!(prefix, cursor, limit);
  };
  return {
    async get(key) { const value = await read(key); return value ? { body: value.body, etag: value.etag } : null; },
    async put(key, body) { const stored = await write(key, copyBody(body)); if (!stored) throw unavailable(); return stored; },
    async putIfMatch(key, body, expectedEtag) {
      // Copy before the first await so callers cannot change the bytes between hashing and upload.
      const value = copyBody(body);
      if (expectedEtag === null) return write(key, value, { onlyIf: { etagDoesNotMatch: "*" } });
      const current = await read(key);
      if (!current || current.etag !== expectedEtag) return null;
      return write(key, value, { onlyIf: { etagMatches: current.nativeEtag } });
    },
    listPage,
    async list(prefix) {
      const keys: string[] = [], visited = new Set<string>(); let cursor: string | undefined;
      for (;;) {
        const page = await listPage(prefix, cursor, 128); keys.push(...page.keys);
        if (page.cursor === null) return keys.sort();
        if (visited.has(page.cursor)) throw unavailable();
        visited.add(page.cursor); cursor = page.cursor;
      }
    },
    async delete(key) {
      spend(); if (!await bucket.head(key)) return false;
      spend(); await bucket.delete(key); return true;
    },
  };
}
