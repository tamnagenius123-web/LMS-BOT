import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";

// The R2 adapter for ObjectStorePort (BE06): the production sibling of
// MemoryObjectStore, over a real R2 bucket binding. The port's etag is
// the SHA-256 of the body (object-store.ts) — R2's own etags are opaque
// and are never exposed as port etags; a native etag appears only as the
// compare-and-swap guard inside putIfMatch, where etagMatches pins the
// exact object the adapter just read, so a racing writer cannot slip
// between the check and the write. The bucket surface is structural: a
// wrangler R2 binding satisfies it, and tests drive it with an
// R2-shaped fake.
export interface R2ObjectLike {
  etag: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface R2BucketLike {
  get(key: string): Promise<R2ObjectLike | null>;
  head(key: string): Promise<{ etag: string } | null>;
  put(
    key: string,
    body: Uint8Array,
    options?: { onlyIf?: { etagMatches?: string; etagDoesNotMatch?: string } },
  ): Promise<{ etag: string } | null>;
  delete(key: string): Promise<void>;
  list(options?: { prefix?: string; cursor?: string; limit?: number }): Promise<{
    objects: readonly { key: string }[];
    truncated: boolean;
    cursor?: string;
  }>;
}

const etagOf = async (body: Uint8Array): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(body)))]
    .map(byte => byte.toString(16).padStart(2, "0")).join("");

export function r2ObjectStore(bucket: R2BucketLike): ObjectStorePort {
  return {
    async put(key, body) {
      await bucket.put(key, new Uint8Array(body));
      return { etag: await etagOf(body) };
    },

    async get(key) {
      const object = await bucket.get(key);
      if (!object) return null;
      const body = new Uint8Array(await object.arrayBuffer());
      return { body, etag: await etagOf(body) };
    },

    async putIfMatch(key, body, expectedEtag) {
      if (expectedEtag === null) {
        // Create-only: R2 refuses the write when any object already
        // sits under the key, which is the port's "must not exist".
        const stored = await bucket.put(key, new Uint8Array(body), {
          onlyIf: { etagDoesNotMatch: "*" },
        });
        return stored ? { etag: await etagOf(body) } : null;
      }
      const current = await bucket.get(key);
      if (!current) return null;
      const currentBody = new Uint8Array(await current.arrayBuffer());
      if ((await etagOf(currentBody)) !== expectedEtag) return null;
      const stored = await bucket.put(key, new Uint8Array(body), {
        onlyIf: { etagMatches: current.etag },
      });
      return stored ? { etag: await etagOf(body) } : null;
    },

    async listPage(prefix, cursor, limit) {
      const page = await bucket.list({ prefix, cursor, limit });
      if (page.objects.length > limit || (page.truncated && (!page.cursor || page.cursor === cursor))) throw new Error("invalid object listing");
      return { keys: page.objects.map(object => object.key), cursor: page.truncated ? page.cursor! : null };
    },

    async list(prefix) {
      const keys: string[] = [];
      let cursor: string | undefined;
      for (;;) {
        const page = await bucket.list({ prefix, cursor });
        for (const object of page.objects) keys.push(object.key);
        if (!page.truncated) break;
        cursor = page.cursor;
      }
      return keys.sort();
    },

    async delete(key) {
      if (!(await bucket.head(key))) return false;
      await bucket.delete(key);
      return true;
    },
  };
}
