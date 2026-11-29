import type { ObjectStorePort } from "../packages/vault/src/object-store.js";

// Test double: an ObjectStorePort that parks the first operation matching
// `blocks` until release() is called, so a test can interleave another writer
// at an exact point. `reached` resolves once the operation is parked.
export function gatedStore(
  inner: ObjectStorePort, blocks: (op: "get" | "write", key: string) => boolean,
): { port: ObjectStorePort; reached: Promise<void>; release(): void } {
  let release!: () => void;
  let arrive!: () => void;
  const open = new Promise<void>(resolve => { release = resolve; });
  const reached = new Promise<void>(resolve => { arrive = resolve; });
  const gate = async (op: "get" | "write", key: string): Promise<void> => {
    if (blocks(op, key)) { arrive(); await open; }
  };
  const port: ObjectStorePort = {
    get: async key => { await gate("get", key); return inner.get(key); },
    put: async (key, body) => { await gate("write", key); return inner.put(key, body); },
    putIfMatch: async (key, body, expected) => { await gate("write", key); return inner.putIfMatch(key, body, expected); },
    list: prefix => inner.list(prefix),
    delete: key => inner.delete(key),
  };
  return { port, reached, release };
}
