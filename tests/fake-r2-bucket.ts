import type { R2BucketLike } from "../workers/collector/src/r2-object-store.js";

// An R2-shaped fake bucket for the BE06 suites: native etags are opaque
// counters (never the SHA-256 of the body), put honors onlyIf
// preconditions and resolves null when one fails, and list paginates at
// two keys per page so cursor loops are exercised. Bodies are copied in
// and out, like a real bucket's serialization boundary.
export function fakeR2Bucket(): R2BucketLike {
  const objects = new Map<string, { body: Uint8Array; etag: string }>();
  let counter = 0;
  const nativeEtag = () => `native-${++counter}`;
  return {
    async get(key) {
      const found = objects.get(key);
      if (!found) return null;
      const body = new Uint8Array(found.body);
      return { etag: found.etag, arrayBuffer: async () => body.buffer as ArrayBuffer };
    },
    async head(key) {
      const found = objects.get(key);
      return found ? { etag: found.etag } : null;
    },
    async put(key, body, options) {
      const current = objects.get(key);
      const onlyIf = options?.onlyIf;
      if (onlyIf?.etagDoesNotMatch === "*" && current) return null;
      if (onlyIf?.etagMatches !== undefined && current?.etag !== onlyIf.etagMatches) return null;
      const etag = nativeEtag();
      objects.set(key, { body: new Uint8Array(body), etag });
      return { etag };
    },
    async delete(key) {
      objects.delete(key);
    },
    async list(options) {
      const prefix = options?.prefix ?? "";
      const all = [...objects.keys()].filter(k => k.startsWith(prefix)).sort();
      const start = options?.cursor ? all.indexOf(options.cursor) + 1 : 0;
      const page = all.slice(start, start + 2);
      const truncated = start + page.length < all.length;
      return {
        objects: page.map(key => ({ key })),
        truncated,
        cursor: truncated ? page[page.length - 1] : undefined,
      };
    },
  };
}
