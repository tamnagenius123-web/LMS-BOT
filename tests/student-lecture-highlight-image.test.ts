import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { crc32, deflateSync } from "node:zlib";
import { artifactRef, type ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { HighlightFrame, HighlightSetData } from "../packages/contracts/src/media-highlights.js";
import { fixture } from "./student-lectures-fixture.js";

type Fixture = Awaited<ReturnType<typeof fixture>>;
const chunk = (kind: string, data: Buffer) => {
  const length = Buffer.alloc(4), crc = Buffer.alloc(4), body = Buffer.concat([Buffer.from(kind, "ascii"), data]);
  length.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(body)); return Buffer.concat([length, body, crc]);
};
/** A synthetic 2x2 grayscale PNG; `shade` varies the bytes and therefore the hash. */
const png = (shade = 128) => {
  const header = Buffer.alloc(13); header.writeUInt32BE(2, 0); header.writeUInt32BE(2, 4); header[8] = 8; header[9] = 0;
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.from([0, shade, shade, 0, shade, shade]))), chunk("IEND", Buffer.alloc(0))]));
};
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
async function seedFrame(f: Fixture, options: { bytes?: Uint8Array; stored?: Uint8Array; byteSize?: number; tenantId?: string } = {}) {
  const row = await f.seed("one"), transcript = row.transcript!, bytes = options.bytes ?? png();
  const hash = sha(bytes), objectKey = `media-bytes/${encodeURIComponent(f.owner.tenantId)}/${hash}`;
  await f.objects.put(objectKey, options.stored ?? bytes);
  const frame: HighlightFrame = { candidateId: "candidate-1", playbackSeconds: 12, selectionReason: "Synthetic reason",
    transcriptRef: { ...artifactRef(transcript), anchor: { kind: "time", startSeconds: 10, endSeconds: 20 } },
    objectKey, sha256: hash, byteSize: options.byteSize ?? bytes.length };
  const data: HighlightSetData = { itemId: "one", courseKey: f.courseId, contentId: "SYNone", bundle: artifactRef(row.bundle),
    transcript: artifactRef(transcript), originalSha256: "c".repeat(64), selectionKey: "a".repeat(64), frames: [frame] };
  await f.publish("HighlightSet", `highlight-set/${f.courseId}/one/${"a".repeat(64)}`, data, [artifactRef(row.bundle), artifactRef(transcript)], {
    producer: { pluginId: "media-highlights", version: "0.1.0", runId: "fixture", release: "synthetic" },
    evidenceRefs: [frame.transcriptRef], ...(options.tenantId ? { tenantId: options.tenantId } : {}) });
  return { row, transcript, bytes, hash, objectKey };
}
const image = (f: Fixture, transcript: ArtifactRef, overrides: Record<string, string> = {}) =>
  f.send({ frame: "candidate-1", transcript: transcript.artifactId, revision: transcript.revisionId, ...overrides });

test("the owner reads a committed frame image by candidate id without storage keys or hashes", async () => {
  const f = await fixture(), seeded = await seedFrame(f), response = await image(f, seeded.transcript);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/png");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), seeded.bytes);
  assert.doesNotMatch(JSON.stringify([...response.headers]), new RegExp(`${seeded.hash}|media-bytes`));
});

test("unknown candidates, stale transcript revisions and mixed queries are refused", async () => {
  const f = await fixture(), seeded = await seedFrame(f);
  assert.equal((await image(f, seeded.transcript, { frame: "unknown" })).status, 404);
  assert.equal((await image(f, seeded.transcript, { revision: "stale-revision" })).status, 409);
  assert.equal((await image(f, seeded.transcript, { transcript: "transcript/other-course/one" })).status, 400);
  assert.equal((await image(f, seeded.transcript, { cursor: "x" })).status, 400);
  assert.equal((await f.send({ frame: "candidate-1" })).status, 400);
});

test("frame images are refused across tenants", async () => {
  const other = "app:" + "b".repeat(32);
  const f = await fixture(), seeded = await seedFrame(f, { tenantId: other });
  const response = await image(f, seeded.transcript);
  assert.equal(response.status, 404); assert.notEqual(response.headers.get("content-type"), "image/png");

  const g = await fixture(), mine = await seedFrame(g);
  g.state.actor = { ...g.owner, tenantId: other };
  const peer = await image(g, mine.transcript);
  assert.notEqual(peer.status, 200); assert.notEqual(peer.headers.get("content-type"), "image/png");
});

test("oversized, tampered and non-PNG frame bytes are never served", async () => {
  const big = await fixture(), large = await seedFrame(big, { byteSize: 3_000_000 });
  assert.equal((await image(big, large.transcript)).status, 413);
  const tampered = await fixture(), changed = await seedFrame(tampered, { stored: png(7) });
  assert.equal((await image(tampered, changed.transcript)).status, 503);
  const text = await fixture(), notPng = await seedFrame(text, { bytes: new TextEncoder().encode("not an image".repeat(8)) });
  assert.equal((await image(text, notPng.transcript)).status, 503);
});
