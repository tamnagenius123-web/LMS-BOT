import assert from "node:assert/strict";
import test from "node:test";
import { artifactRef, type ArtifactRef, type EvidenceRef } from "../packages/contracts/src/artifacts.js";
import type { HighlightFrame, HighlightSetData } from "../packages/contracts/src/media-highlights.js";
import { fixture } from "./student-lectures-fixture.js";

type Fixture = Awaited<ReturnType<typeof fixture>>;
const KEY = "a".repeat(64), SHA = "b".repeat(64);
const span = (transcript: ArtifactRef, startSeconds: number, endSeconds: number): EvidenceRef =>
  ({ ...artifactRef(transcript), anchor: { kind: "time", startSeconds, endSeconds } });
const frame = (transcriptRef: EvidenceRef, overrides: Partial<HighlightFrame> = {}): HighlightFrame => ({
  candidateId: "candidate-1", playbackSeconds: 12, transcriptRef, selectionReason: "Synthetic reason: the professor names the exam date.",
  objectKey: "media-bytes/STORAGE_KEY_CANARY/" + SHA, sha256: SHA, byteSize: 64, ...overrides });
async function seedSet(f: Fixture, row: Awaited<ReturnType<Fixture["seed"]>>, frames: HighlightFrame[],
  options: { transcript?: ArtifactRef; tenantId?: string; selectionKey?: string; observedAt?: string } = {}) {
  const transcript = options.transcript ?? row.transcript!;
  const data: HighlightSetData = { itemId: "one", courseKey: f.courseId, contentId: "SYNone", bundle: artifactRef(row.bundle),
    transcript: artifactRef(transcript), originalSha256: SHA, selectionKey: options.selectionKey ?? KEY, frames };
  return f.publish("HighlightSet", `highlight-set/${f.courseId}/one/${options.selectionKey ?? KEY}`, data,
    [artifactRef(row.bundle), artifactRef(transcript)], {
      producer: { pluginId: "media-highlights", version: "0.1.0", runId: "fixture", release: "synthetic" },
      provenance: { state: "derived", method: "synthetic fixture" }, evidenceRefs: frames.map(value => value.transcriptRef),
      ...(options.tenantId ? { tenantId: options.tenantId } : {}), ...(options.observedAt ? { observedAt: options.observedAt } : {}) });
}
const read = async (f: Fixture) => {
  const response = await f.send(); assert.equal(response.status, 200);
  const page = await response.json(); assert.equal(page.lectures.length, 1); return page.lectures[0];
};

test("committed highlight frames for the current transcript revision are read back with their transcript span", async () => {
  const f = await fixture(), row = await f.seed("one");
  const first = frame(span(row.transcript!, 10, 20));
  const second = frame(span(row.transcript!, 20, 30), { candidateId: "candidate-2", playbackSeconds: 25, selectionReason: "두 번째 근거" });
  await seedSet(f, row, [first, second]);
  const lecture = await read(f);
  assert.equal(lecture.highlightStatus, "ready");
  assert.deepEqual(lecture.highlights, [
    { candidateId: "candidate-1", playbackSeconds: 12, selectionReason: first.selectionReason, transcriptRef: first.transcriptRef },
    { candidateId: "candidate-2", playbackSeconds: 25, selectionReason: "두 번째 근거", transcriptRef: second.transcriptRef },
  ]);
  assert.doesNotMatch(JSON.stringify(lecture), /STORAGE_KEY_CANARY|media-bytes|highlight-set|bbbbbbbb/);
});

test("a frame without a transcript span of the same revision is never shown", async () => {
  const f = await fixture(), row = await f.seed("one"), transcript = row.transcript!;
  const good = frame(span(transcript, 10, 20));
  await seedSet(f, row, [
    frame({ ...artifactRef(transcript), anchor: { kind: "body" } }, { candidateId: "no-span" }),
    frame({ ...artifactRef(transcript), revisionId: "other-revision", anchor: { kind: "time", startSeconds: 10, endSeconds: 20 } }, { candidateId: "other-revision" }),
    frame(span(transcript, 10, 20), { candidateId: "outside-span", playbackSeconds: 25 }),
    frame(span(transcript, 20, 45), { candidateId: "past-transcript", playbackSeconds: 21 }),
    frame(span(transcript, 10, 20), { candidateId: "no-reason", selectionReason: "" }),
    good,
  ]);
  const lecture = await read(f);
  assert.equal(lecture.highlightStatus, "ready");
  assert.deepEqual(lecture.highlights.map((value: { candidateId: string }) => value.candidateId), ["candidate-1"]);

  const empty = await fixture(), only = await empty.seed("one");
  await seedSet(empty, only, [frame({ ...artifactRef(only.transcript!), anchor: { kind: "body" } })]);
  const none = await read(empty);
  assert.equal(none.highlightStatus, "unavailable"); assert.deepEqual(none.highlights, []);
});

test("a highlight set for a stale transcript revision reads back as unavailable", async () => {
  const f = await fixture(), row = await f.seed("one");
  const stale = { ...artifactRef(row.transcript!), revisionId: "stale-revision" };
  await seedSet(f, row, [frame(span(stale, 10, 20))], { transcript: stale });
  const lecture = await read(f);
  assert.equal(lecture.status, "complete");
  assert.equal(lecture.highlightStatus, "unavailable"); assert.deepEqual(lecture.highlights, []);
});

test("owner scope is refused across tenants for highlight sets and frame evidence", async () => {
  const other = "app:" + "b".repeat(32);
  const f = await fixture(), row = await f.seed("one");
  await seedSet(f, row, [frame(span(row.transcript!, 10, 20))], { tenantId: other });
  let lecture = await read(f);
  assert.equal(lecture.highlightStatus, "unavailable"); assert.deepEqual(lecture.highlights, []);

  const g = await fixture(), seeded = await g.seed("one");
  await seedSet(g, seeded, [frame({ ...span(seeded.transcript!, 10, 20), tenantId: other })]);
  lecture = await read(g);
  assert.equal(lecture.highlightStatus, "unavailable"); assert.deepEqual(lecture.highlights, []);

  const h = await fixture(), third = await h.seed("one");
  const foreign = { ...artifactRef(third.transcript!), tenantId: other };
  await seedSet(h, third, [frame(span(foreign, 10, 20))], { transcript: foreign });
  lecture = await read(h);
  assert.equal(lecture.highlightStatus, "unavailable"); assert.deepEqual(lecture.highlights, []);
});

test("when several selections exist for one revision only the most recently committed set is shown", async () => {
  const f = await fixture(), row = await f.seed("one");
  await seedSet(f, row, [frame(span(row.transcript!, 0, 10), { candidateId: "older", playbackSeconds: 5 })],
    { selectionKey: "f".repeat(64), observedAt: "2026-11-30T00:00:00Z" });
  await seedSet(f, row, [frame(span(row.transcript!, 10, 20), { candidateId: "newer" })],
    { selectionKey: "0".repeat(64), observedAt: "2026-12-02T00:00:00Z" });
  const lecture = await read(f);
  assert.deepEqual(lecture.highlights.map((value: { candidateId: string }) => value.candidateId), ["newer"]);
});
