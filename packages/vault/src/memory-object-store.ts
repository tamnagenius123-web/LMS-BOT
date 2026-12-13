import { createHash } from "node:crypto";
import type { ObjectStorePort, StoredObject } from "./object-store.js";

// In-memory ObjectStorePort double enforcing the same semantics as the R2
// adapter will: content-derived etags and conditional writes. The check-and-set
// inside putIfMatch runs synchronously (no await between compare and store),
// so two racing writers cannot both win — exactly one observes its expected
// etag. Bodies are copied in and out so callers cannot mutate stored bytes.
const etagOf = (body: Uint8Array): string => createHash("sha256").update(body).digest("hex");

export class MemoryObjectStore implements ObjectStorePort {
  private readonly objects = new Map<string, StoredObject>();

  async put(key: string, body: Uint8Array): Promise<{ etag: string }> {
    const etag = etagOf(body);
    this.objects.set(key, { body: new Uint8Array(body), etag });
    return { etag };
  }

  async get(key: string): Promise<StoredObject | null> {
    const found = this.objects.get(key);
    return found ? { body: new Uint8Array(found.body), etag: found.etag } : null;
  }

  async putIfMatch(key: string, body: Uint8Array, expectedEtag: string | null): Promise<{ etag: string } | null> {
    const current = this.objects.get(key)?.etag ?? null;
    if (current !== expectedEtag) return null;
    const etag = etagOf(body);
    this.objects.set(key, { body: new Uint8Array(body), etag });
    return { etag };
  }

  async list(prefix: string): Promise<string[]> {
    return [...this.objects.keys()].filter(k => k.startsWith(prefix)).sort();
  }

  async listPage(prefix: string, cursor: string | undefined, limit: number) {
    const remaining = (await this.list(prefix)).filter(key => !cursor || key > cursor);
    const keys = remaining.slice(0, limit);
    return { keys, cursor: remaining.length > limit ? keys[keys.length - 1]! : null };
  }

  async delete(key: string): Promise<boolean> {
    return this.objects.delete(key);
  }
}
