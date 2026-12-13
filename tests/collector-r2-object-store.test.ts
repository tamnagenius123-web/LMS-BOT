import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

const sha256 = (body: Uint8Array): string => createHash("sha256").update(body).digest("hex");
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

test("r2 object store: put/get round-trip with content-derived etags", async () => {
  const store = r2ObjectStore(fakeR2Bucket());
  const body = bytes("committed read model");
  const put = await store.put("head/tenant/timetable", body);
  assert.equal(put.etag, sha256(body));
  const got = await store.get("head/tenant/timetable");
  assert.ok(got);
  assert.deepEqual(got.body, body);
  assert.equal(got.etag, sha256(body));
  assert.equal(await store.get("head/tenant/absent"), null);
});

test("r2 object store: stored bytes are isolated from caller mutation", async () => {
  const store = r2ObjectStore(fakeR2Bucket());
  const body = bytes("original");
  await store.put("obj/a", body);
  body[0] = 0x58;
  const got = await store.get("obj/a");
  assert.equal(new TextDecoder().decode(got?.body), "original");
});

test("r2 object store: putIfMatch creates only when absent", async () => {
  const store = r2ObjectStore(fakeR2Bucket());
  const first = await store.putIfMatch("head/t", bytes("v1"), null);
  assert.equal(first?.etag, sha256(bytes("v1")));
  assert.equal(await store.putIfMatch("head/t", bytes("v2"), null), null);
  const got = await store.get("head/t");
  assert.equal(new TextDecoder().decode(got?.body), "v1");
});

test("r2 object store: putIfMatch swaps only on the observed etag", async () => {
  const store = r2ObjectStore(fakeR2Bucket());
  await store.put("head/t", bytes("v1"));
  const observed = await store.get("head/t");
  assert.ok(observed);
  assert.equal(await store.putIfMatch("head/t", bytes("v2"), sha256(bytes("stale"))), null);
  const swapped = await store.putIfMatch("head/t", bytes("v2"), observed.etag);
  assert.equal(swapped?.etag, sha256(bytes("v2")));
  const got = await store.get("head/t");
  assert.equal(new TextDecoder().decode(got?.body), "v2");
  assert.equal(await store.putIfMatch("head/absent", bytes("v"), observed.etag), null);
});

test("r2 object store: list follows cursors and filters by prefix", async () => {
  const store = r2ObjectStore(fakeR2Bucket());
  for (const key of ["head/t/a", "head/t/b", "head/t/c", "head/t/d", "head/t/e", "obj/t/a"])
    await store.put(key, bytes(key));
  assert.deepEqual(await store.list("head/t/"), ["head/t/a", "head/t/b", "head/t/c", "head/t/d", "head/t/e"]);
  assert.deepEqual(await store.list("obj/"), ["obj/t/a"]);
  assert.deepEqual(await store.list("none/"), []);
});

test("r2 object store: delete reports whether a key was removed", async () => {
  const store = r2ObjectStore(fakeR2Bucket());
  await store.put("obj/a", bytes("x"));
  assert.equal(await store.delete("obj/a"), true);
  assert.equal(await store.get("obj/a"), null);
  assert.equal(await store.delete("obj/a"), false);
});
