import assert from "node:assert/strict";
import test from "node:test";
import type { R2BucketLike } from "../packages/vault/src/r2-object-store.js";
import { boundedLectureObjects } from "../workers/gateway/src/lecture-object-store.js";

const bytes = (value: string) => new TextEncoder().encode(value);
const hash = async (body: Uint8Array) => Buffer.from(await crypto.subtle.digest("SHA-256", new Uint8Array(body))).toString("hex");

function fixture() {
  const rows = new Map<string, { body: Uint8Array; etag: string }>(); let serial = 0;
  const calls = { head: 0, get: 0, put: 0, arrayBuffer: 0, canceled: 0 };
  const control = { metadataSize: true, bodySize: true, beforeGet: async () => {}, beforePut: async () => {} };
  const seed = (key: string, body: Uint8Array) => { rows.set(key, { body: new Uint8Array(body), etag: `native-${++serial}` }); };
  const bucket: R2BucketLike = {
    async head(key) { calls.head++; const row = rows.get(key);
      return row ? { etag: row.etag, ...(control.metadataSize ? { size: row.body.length } : {}) } : null; },
    async get(key) {
      calls.get++; await control.beforeGet(); const row = rows.get(key); if (!row) return null;
      const value = new Uint8Array(row.body); let offset = 0;
      return { etag: row.etag, ...(control.bodySize ? { size: value.length } : {}),
        async arrayBuffer() { calls.arrayBuffer++; throw Error("unbounded read attempted"); },
        body: new ReadableStream<Uint8Array>({
          pull(controller) {
            if (offset === value.length) { controller.close(); return; }
            const end = Math.min(offset + 65_536, value.length);
            controller.enqueue(value.slice(offset, end)); offset = end;
          }, cancel() { calls.canceled++; },
        }),
      };
    },
    async put(key, body, options) {
      calls.put++; await control.beforePut(); const current = rows.get(key);
      if (options?.onlyIf?.etagDoesNotMatch === "*" && current) return null;
      if (options?.onlyIf?.etagMatches !== undefined && options.onlyIf.etagMatches !== current?.etag) return null;
      seed(key, body); return { etag: rows.get(key)!.etag };
    },
    async delete(key) { rows.delete(key); },
    async list() { return { objects: [], truncated: false }; },
  };
  return { bucket, calls, control, seed, read: (key: string) => rows.get(key) };
}

test("conditional updates use bounded streams, content hashes and the native etag of the bytes read", async () => {
  const f = fixture(), before = bytes("before"), after = bytes("after"); f.seed("pointer", before);
  const objects = boundedLectureObjects(f.bucket);
  assert.deepEqual(await objects.get("pointer"), { body: before, etag: await hash(before) });
  assert.deepEqual(await objects.putIfMatch("pointer", after, await hash(before)), { etag: await hash(after) });
  assert.deepEqual(f.read("pointer")!.body, after);
  assert.equal(f.calls.arrayBuffer, 0);
  assert.equal(await objects.putIfMatch("pointer", before, await hash(before)), null);
  assert.equal(f.calls.put, 1);
});

test("an oversized known object is refused before a CAS download or write", async () => {
  const f = fixture(); f.seed("pointer", new Uint8Array(2_000_001));
  await assert.rejects(() => boundedLectureObjects(f.bucket).putIfMatch("pointer", bytes("next"), "synthetic-expected"), /lecture storage budget unavailable/);
  assert.equal(f.calls.get, 0); assert.equal(f.calls.put, 0); assert.equal(f.calls.arrayBuffer, 0);
});

test("an oversized CAS body without size metadata cancels the bounded stream without arrayBuffer", async () => {
  const f = fixture(); f.seed("pointer", new Uint8Array(2_100_000));
  f.control.metadataSize = false; f.control.bodySize = false;
  await assert.rejects(() => boundedLectureObjects(f.bucket).putIfMatch("pointer", bytes("next"), "synthetic-expected"), /lecture storage budget unavailable/);
  assert.equal(f.calls.canceled, 1); assert.equal(f.calls.put, 0); assert.equal(f.calls.arrayBuffer, 0);
});

test("a replacement between metadata and download uses the downloaded object's native etag", async () => {
  const f = fixture(), current = bytes("current"), replacement = bytes("replacement"); f.seed("pointer", current);
  f.control.beforeGet = async () => { f.control.beforeGet = async () => {}; f.seed("pointer", replacement); };
  assert.deepEqual(await boundedLectureObjects(f.bucket).putIfMatch("pointer", bytes("next"), await hash(replacement)), { etag: await hash(bytes("next")) });
  assert.equal(f.calls.arrayBuffer, 0);
});

test("a competing write after download wins and CAS returns null without overwriting it", async () => {
  const f = fixture(), before = bytes("before"), competing = bytes("competing"); f.seed("pointer", before);
  f.control.beforePut = async () => { f.control.beforePut = async () => {}; f.seed("pointer", competing); };
  assert.equal(await boundedLectureObjects(f.bucket).putIfMatch("pointer", bytes("next"), await hash(before)), null);
  assert.deepEqual(f.read("pointer")!.body, competing); assert.equal(f.calls.arrayBuffer, 0);
});

test("simultaneous writers have exactly one winner under the same expected content hash", async () => {
  const f = fixture(), before = bytes("before"); f.seed("pointer", before);
  let arrivals = 0, release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  f.control.beforePut = async () => { if (++arrivals === 2) release(); await gate; };
  const expected = await hash(before), objects = boundedLectureObjects(f.bucket);
  const results = await Promise.all([objects.putIfMatch("pointer", bytes("one"), expected), objects.putIfMatch("pointer", bytes("two"), expected)]);
  assert.equal(results.filter(Boolean).length, 1); assert.equal(f.calls.arrayBuffer, 0);
});

test("create-only writes preserve absence semantics and reject oversized output before remote I/O", async () => {
  const f = fixture(), objects = boundedLectureObjects(f.bucket), value = bytes("new");
  assert.deepEqual(await objects.putIfMatch("new", value, null), { etag: await hash(value) });
  assert.equal(await objects.putIfMatch("new", bytes("other"), null), null);
  assert.deepEqual(f.read("new")!.body, value);
  const calls = f.calls.put;
  await assert.rejects(() => objects.putIfMatch("large", new Uint8Array(2_000_001), null), /lecture storage budget unavailable/);
  await assert.rejects(() => objects.put("large", new Uint8Array(2_000_001)), /lecture storage budget unavailable/);
  assert.equal(f.calls.put, calls); assert.equal(f.calls.arrayBuffer, 0);
});

test("reads and writes share the eight megabyte total and write calls share the remote call limit", async () => {
  const f = fixture(), objects = boundedLectureObjects(f.bucket), million = new Uint8Array(1_000_000);
  f.seed("read", million); await objects.get("read");
  for (let index = 0; index < 7; index++) await objects.putIfMatch(`new-${index}`, million, null);
  await assert.rejects(() => objects.putIfMatch("exhausted", bytes("x"), null), /lecture storage budget unavailable/);
  assert.equal(f.calls.put, 7);
  const g = fixture(), limited = boundedLectureObjects(g.bucket);
  for (let index = 0; index < 768; index++) await limited.putIfMatch(`empty-${index}`, new Uint8Array(), null);
  await assert.rejects(() => limited.putIfMatch("exhausted", new Uint8Array(), null), /lecture storage budget unavailable/);
  assert.equal(g.calls.put, 768);
});

test("caller mutations while awaiting remote reads do not alter stored bytes or their returned hash", async () => {
  const f = fixture(), original = bytes("before"), outgoing = bytes("after"); f.seed("pointer", original);
  const expected = await hash(original), outputHash = await hash(outgoing), objects = boundedLectureObjects(f.bucket);
  f.control.beforeGet = async () => { outgoing.fill(0); };
  assert.deepEqual(await objects.putIfMatch("pointer", outgoing, expected), { etag: outputHash });
  assert.deepEqual(f.read("pointer")!.body, bytes("after")); assert.equal(f.calls.arrayBuffer, 0);
});
