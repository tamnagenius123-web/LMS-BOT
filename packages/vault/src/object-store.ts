// ObjectStorePort — the R2-shaped object boundary for the vault (DESIGN §4.1).
// Keys are opaque strings; bodies are immutable bytes. An object's etag is the
// SHA-256 of its body, so an etag match is a content match. putIfMatch mirrors
// R2 conditional writes: it stores only when the current etag equals
// expectedEtag (null means "must not exist") and resolves null when the
// precondition fails — that null is the compare-and-swap signal the vault head
// protocol is built on. Cloudflare adapters implement this same port against
// real R2 bindings at deployment; nothing here calls a Cloudflare API.
export interface StoredObject { body: Uint8Array; etag: string }
export interface ObjectStorePort {
  put(key: string, body: Uint8Array): Promise<{ etag: string }>;
  get(key: string): Promise<StoredObject | null>;
  putIfMatch(key: string, body: Uint8Array, expectedEtag: string | null): Promise<{ etag: string } | null>;
  list(prefix: string): Promise<string[]>;
  listPage?(prefix: string, cursor: string | undefined, limit: number): Promise<{ keys: string[]; cursor: string | null }>;
  // Removes one key. Object bytes the vault published stay until this is
  // called for that key; a missing key deletes nothing.
  delete(key: string): Promise<boolean>;
}
