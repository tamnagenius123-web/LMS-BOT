import assert from "node:assert/strict";
import test from "node:test";
import { artifactRef, type Artifact, type ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type { MediaBundleData } from "../packages/contracts/src/media.js";
import { courseKeyOf } from "../workers/collector/src/timetable.js";
import { handleStudentLectures } from "../workers/gateway/src/student-lectures.js";
import { lectureCursorKey, SPEECH_KEY_REJECTED } from "../workers/gateway/src/lecture-pipeline.js";
import { fixture, NOW, CANARY } from "./student-lectures-fixture.js";
const UNSPECIFIED_PERIODS = { status: "unspecified", version: "ssu-periods/unspecified-1", source: null } as const;

test("authenticated lecture readback follows committed history and returns only safe transcript offsets", async () => {
  const f = await fixture(), seeded = await f.seed("one"), response = await f.send();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const page = await response.json();
  assert.equal(page.status, "ready"); assert.equal(page.lectures.length, 1);
  assert.deepEqual(page.lectures[0], { title: "Lecture one", sourceRef: artifactRef(seeded.source), bundleRef: artifactRef(seeded.bundle),
    transcriptRef: seeded.transcript, status: "complete", segments: [{ index: 0, startSeconds: 0, endSeconds: 30,
      text: "Synthetic lecture words.", transcriptRef: seeded.transcript }], gaps: [], highlights: [], highlightStatus: "unavailable" });
  assert.doesNotMatch(JSON.stringify(page), new RegExp(CANARY));
  assert.doesNotMatch(JSON.stringify([f.records, f.completions]), /Lecture one|Synthetic lecture words|raw\/|media-bundle\/|SYNTHETIC_PRIVATE/);
  assert.equal(f.records.length, 1); assert.equal(f.completions.length, 1);
});

test("empty, partial, processing and failed results retain their honest states", async () => {
  const f = await fixture();
  assert.deepEqual(await (await f.send()).json(), { status: "empty", lectures: [], cursor: null });
  for (const [id, options, status] of [
    ["partial", { transcript: "partial" as const }, "partial"],
    ["processing", { transcript: "none" as const }, "processing"],
    ["failed", { failure: true }, "failed"],
  ] as const) {
    const row = await f.seed(id, options), response = await f.send(), page = await response.json();
    const item = page.lectures.find((value: { title: string }) => value.title === "Lecture " + id);
    assert.equal(item.status, status); assert.equal(item.segments.length, 0);
    assert.doesNotMatch(JSON.stringify(page), new RegExp(CANARY));
    await f.vault.deleteHead(f.owner.tenantId, row.bundle.artifactId);
  }
});

test("U60: a partial transcript reads back as partial with the lecture range of each gap", async () => {
  const f = await fixture();
  await f.seed("gap", { transcript: "partial" });
  const lecture = (await (await f.send()).json()).lectures[0];
  assert.equal(lecture.status, "partial");
  assert.deepEqual(lecture.gaps, [{ index: 0, startSeconds: 0, endSeconds: 30 }], "the gap names its lecture range, nothing else");
  assert.deepEqual(lecture.segments, []);
  assert.doesNotMatch(JSON.stringify(lecture), new RegExp(CANARY));
});

test("U135: a replaced video keeps the earlier transcript visible, marked, while the new one processes or after it fails", async () => {
  const f = await fixture(), row = await f.seed("one");
  const before = (await (await f.send()).json()).lectures[0];
  assert.equal(before.status, "complete");
  // The professor replaced the video: a new download lands on the same bundle chain with a different original.
  const prior = row.bundle.data as MediaBundleData;
  const replaced: MediaBundleData = { ...prior, audio: null, original: { ...prior.original!, sha256: "fixture-sha-v2" } };
  await f.publish("MediaBundle", row.bundle.artifactId, replaced, [artifactRef(row.bundle)], { state: "partial" });
  let lecture = (await (await f.send()).json()).lectures[0];
  assert.deepEqual([lecture.status, lecture.replacing, lecture.transcriptRef], ["complete", "processing", before.transcriptRef]);
  assert.deepEqual(lecture.segments, before.segments, "the earlier transcript is shown unchanged");
  // The new video fails: the earlier transcript stays, beside the failure.
  await f.publish("MediaBundle", row.bundle.artifactId, { ...replaced, failure: "new video unreadable" }, [artifactRef(row.bundle)], { state: "failed" });
  lecture = (await (await f.send()).json()).lectures[0];
  assert.deepEqual([lecture.status, lecture.replacing], ["complete", "failed"]);
  assert.equal(lecture.segments.length, before.segments.length);
});

test("U99: a passing media fault reads as retrying, and a lecture that gave up keeps its step and says it tried", async () => {
  const f = await fixture(), row = await f.seed("flaky", { transcript: "none" });
  const key = await lectureCursorKey(f.owner, artifactRef(row.source));
  const put = async (cursor: object) => {
    const stored = await f.objects.get(key);
    await f.objects.putIfMatch(key, new TextEncoder().encode(JSON.stringify({ tenantId: f.owner.tenantId, ...cursor })), stored?.etag ?? null);
  };
  const read = async () => (await (await f.send()).json()).lectures[0];
  await put({ step: "download.prepare", state: "waiting_dependency", reason: "retry 1/3 after media-download.prepare: execution_failed", attempts: 1 });
  let lecture = await read();
  assert.deepEqual([lecture.status, lecture.waiting, lecture.stoppedAt, lecture.gaveUp], ["processing", "media_retrying", undefined, undefined]);
  await put({ step: "download.prepare", state: "failed", reason: "gave up after 3 attempts: media-download.prepare: execution_failed" });
  lecture = await read();
  assert.deepEqual([lecture.status, lecture.stoppedAt, lecture.gaveUp, lecture.waiting], ["failed", "download.prepare", true, undefined]);
  assert.doesNotMatch(JSON.stringify(lecture), /execution_failed|media-download/, "the internal fault stays on the server");
  await put({ step: "download.prepare", state: "failed", reason: "media-download.prepare: permission_denied" });
  lecture = await read();
  assert.deepEqual([lecture.status, lecture.stoppedAt, lecture.gaveUp], ["failed", "download.prepare", undefined]);
});

test("U62: a lecture whose pipeline stopped says why: a failed step reads as failed with that step, a refused key as its own wait", async () => {
  const f = await fixture(), row = await f.seed("stopped", { transcript: "none" });
  const key = await lectureCursorKey(f.owner, artifactRef(row.source));
  const put = async (cursor: object) => {
    const stored = await f.objects.get(key);
    await f.objects.putIfMatch(key, new TextEncoder().encode(JSON.stringify({ tenantId: f.owner.tenantId, ...cursor })), stored?.etag ?? null);
  };
  const read = async () => (await (await f.send()).json()).lectures[0];
  await put({ step: "audio.extract", state: "failed", reason: "media-audio.extract: http_500" });
  let lecture = await read();
  assert.deepEqual([lecture.status, lecture.stoppedAt, lecture.waiting], ["failed", "audio.extract", undefined]);
  assert.doesNotMatch(JSON.stringify(lecture), /http_500|media-audio/, "the internal failure detail stays on the server");
  await put({ step: "transcribe", state: "blocked_source", reason: SPEECH_KEY_REJECTED });
  lecture = await read();
  assert.deepEqual([lecture.status, lecture.stoppedAt, lecture.waiting], ["processing", undefined, "speech_key_rejected"]);
  await put({ step: "transcribe", state: "running", reason: null });
  lecture = await read();
  assert.deepEqual([lecture.status, lecture.stoppedAt, lecture.waiting], ["processing", undefined, undefined]);
});

test("GET admission rejects cross origin, ambiguous query, missing permission and nonpersonal tenants", async () => {
  const f = await fixture();
  assert.equal((await f.send({}, { origin: "https://other.invalid" })).status, 403);
  assert.equal((await f.send({}, { "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await f.send({}, { cookie: "" })).status, 401);
  assert.equal((await f.send({ owner: "peer" })).status, 400);
  assert.equal((await f.send({ courseId: "invalid" })).status, 400);
  f.state.read = false; assert.equal((await f.send()).status, 403); f.state.read = true;
  f.state.verified = false; assert.equal((await f.send()).status, 403); f.state.verified = true;
  f.state.actor = { ...f.owner, tenantId: "ssu" }; assert.equal((await f.send()).status, 403);
  f.state.actor = f.owner; f.state.valid = false; assert.equal((await f.send()).status, 401);
});

test("a shared tenant peer grant, another section, wrong source and orphan cannot disclose a lecture", async () => {
  const f = await fixture();
  await f.seed("a-peer", { peer: true }); await f.seed("b-wrong-source", { sourceId: "other" });
  await f.seed("c-section", { courseKey: courseKeyOf("2099-1", "SYN-101", "02") });
  await f.seed("d-orphan", { orphan: true });
  let cursor: string | null = null, seen = 0;
  do { const response = await f.send(cursor ? { cursor } : {}); assert.equal(response.status, 200);
    const page = await response.json(); seen += page.lectures.length; cursor = page.cursor;
  } while (cursor);
  assert.equal(seen, 0);
});

test("superseded raw heads and stale transcripts are not treated as current content", async () => {
  const f = await fixture(), row = await f.seed("one");
  await f.publish("MediaBundle", row.bundle.artifactId, row.bundle.data, [artifactRef(row.bundle)], { state: "partial" });
  const page = await (await f.send()).json();
  assert.equal(page.lectures[0].status, "processing"); assert.equal(page.lectures[0].transcriptRef, null);
  await f.publish("RawItem", row.source.artifactId, row.source.data, [], { provenance: row.source.provenance });
  assert.equal((await (await f.send()).json()).lectures.length, 0);
});

test("account, enrollment and observed grant changes during a read withhold all lecture content", async () => {
  for (const change of ["account", "enrollment", "grant"] as const) {
    const f = await fixture(); await f.seed("one");
    const overview = f.env.STUDENT_OVERVIEW.readOverview; let reads = 0;
    f.env.STUDENT_OVERVIEW.readOverview = async (...args) => {
      if (++reads === 2) {
        if (change === "account") f.state.actor = f.peer;
        if (change === "enrollment") await f.enroll([]);
        if (change === "grant") for (const key of await f.objects.list("memory/")) await f.objects.delete(key);
      }
      return overview(...args);
    };
    const response = await f.send(), text = await response.text();
    assert.ok(response.status >= 400, change); assert.doesNotMatch(text, /Synthetic lecture|Lecture one/);
  }
});

test("pagination is bounded, hides storage cursors and rejects tampering or a different principal", async () => {
  const f = await fixture(); for (const id of ["a", "b", "c", "d", "e"]) await f.seed(id);
  const first = await (await f.send()).json(); assert.equal(first.lectures.length, 1); assert.ok(first.cursor);
  assert.doesNotMatch(Buffer.from(first.cursor, "base64url").toString(), /head\/|media-bundle|student/);
  const second = await (await f.send({ cursor: first.cursor })).json();
  assert.deepEqual(second.lectures.map((row: { title: string }) => row.title), ["Lecture b"]);
  assert.equal((await f.send({ cursor: first.cursor.slice(0, -4) + "AAAA" })).status, 409);
  f.state.actor = f.peer; assert.ok((await f.send({ cursor: first.cursor })).status >= 400);
});

test("unavailable audit and storage errors fail closed with fixed public status", async () => {
  const f = await fixture(); await f.seed("one");
  f.audit.record = async () => { throw Error(CANARY); };
  assert.deepEqual(await (await f.send()).json(), { status: "unavailable" });
  f.audit.record = async () => null;
  f.bucket.get = async () => { throw Error(CANARY); };
  const response = await f.send(); assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: "unavailable" });
});

test("foreign and overlong lineage cannot turn an unrelated media artifact into a lecture", async () => {
  for (const foreign of [true, false]) {
    const f = await fixture(), row = await f.seed("one");
    let parent: ArtifactRef = artifactRef(row.prepare);
    if (foreign) parent = { ...parent, tenantId: "app:" + "b".repeat(32) };
    else for (let index = 0; index < 17; index++) parent = artifactRef(await f.publish("DownloadPrepare", "synthetic-chain/" + index,
      { itemId: "one", courseKey: f.courseId, contentId: "SYNone" }, [parent]));
    await f.publish("MediaBundle", row.bundle.artifactId, row.bundle.data, [parent], { state: "partial" });
    const response = await f.send(); assert.equal(response.status, 200);
    assert.equal((await response.json()).lectures.length, 0);
  }
});

test("history traversal has a fixed read budget and publishes no partial private result on exhaustion", async () => {
  const f = await fixture(), row = await f.seed("one");
  for (let index = 0; index < 780; index++) await f.publish("DownloadPrepare", "synthetic-history", {
    itemId: "one", courseKey: f.courseId, contentId: "SYNone" });
  await f.publish("MediaBundle", row.bundle.artifactId, row.bundle.data, [{ tenantId: f.owner.tenantId,
    artifactId: "synthetic-history", revisionId: "not-published" }], { state: "partial" });
  let reads = 0; const get = f.bucket.get;
  f.bucket.get = async key => { reads++; return get(key); };
  const response = await f.send(); assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: "unavailable" });
  assert.ok(reads <= 800, "bounded history reads include overview's separate timetable reads");
});

test("transcripts with stale chunk results or invented range offsets fall back to processing", async () => {
  for (const corrupt of ["stale", "offset"] as const) {
    const f = await fixture(), row = await f.seed("one");
    const stored = await f.vault.readRevision(row.transcript!);
    assert.ok(stored);
    const data = stored.data as { segments: { result: ArtifactRef; startSeconds: number }[] };
    if (corrupt === "stale") {
      const result = await f.vault.readRevision(data.segments[0]!.result); assert.ok(result);
      await f.publish("ChunkTranscript", result.artifactId, result.data, [...result.inputRefs]);
    } else {
      data.segments[0]!.startSeconds = 5;
      await f.publish("Transcript", stored.artifactId, data, [...stored.inputRefs], { producer: stored.producer });
    }
    const response = await f.send(); assert.equal(response.status, 200);
    const lecture = (await response.json()).lectures[0];
    assert.equal(lecture.status, "processing"); assert.deepEqual(lecture.segments, []);
  }
});

test("audit completion cannot restore access after an account switch and duplicate GET keys are rejected", async () => {
  const f = await fixture(); await f.seed("one");
  const duplicate = new Request("https://fixture.invalid/api/student/lectures?" + new URLSearchParams([
    ["courseId", f.courseId], ["courseId", f.courseId],
  ]), { headers: { cookie: "__Host-lms-session=" + "q".repeat(43) } });
  assert.equal((await handleStudentLectures(duplicate, f.env, f.audit)).status, 400);
  f.audit.complete = async () => { f.state.actor = f.peer; };
  const response = await f.send(); assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { status: "forbidden" });
});

test("even coherent transcript offsets cannot exceed the measured video duration", async () => {
  const f = await fixture(), row = await f.seed("one"), bundleData = row.bundle.data as MediaBundleData;
  const bundle = await f.publish("MediaBundle", row.bundle.artifactId, {
    ...bundleData, original: { ...bundleData.original!, durationSeconds: 10 },
  }, [artifactRef(row.bundle)], { state: "partial" });
  const transcript = await f.vault.readRevision(row.transcript!); assert.ok(transcript);
  const data = transcript.data as { segments: { result: ArtifactRef; startSeconds: number }[] };
  const result = await f.vault.readRevision(data.segments[0]!.result); assert.ok(result);
  const replacement = await f.publish("ChunkTranscript", result.artifactId, result.data, [artifactRef(row.chunk), artifactRef(bundle)]);
  data.segments[0]!.result = artifactRef(replacement);
  await f.publish("Transcript", transcript.artifactId, data, [artifactRef(bundle), artifactRef(replacement)], { producer: transcript.producer });
  const response = await f.send(); assert.equal(response.status, 200);
  const lecture = (await response.json()).lectures[0];
  assert.equal(lecture.status, "processing"); assert.deepEqual(lecture.segments, []);
});

test("complete transcripts cannot silently omit the beginning of a lecture", async () => {
  const f = await fixture(), row = await f.seed("one"), bundleData = structuredClone(row.bundle.data as MediaBundleData);
  bundleData.audio!.chunks = bundleData.audio!.chunks.map(chunk => ({ ...chunk, startSeconds: 5 }));
  const bundle = await f.publish("MediaBundle", row.bundle.artifactId, bundleData, [artifactRef(row.bundle)], { state: "partial" });
  const transcript = await f.vault.readRevision(row.transcript!); assert.ok(transcript);
  const data = transcript.data as { segments: { result: ArtifactRef; startSeconds: number }[] };
  const result = await f.vault.readRevision(data.segments[0]!.result); assert.ok(result);
  const replacement = await f.publish("ChunkTranscript", result.artifactId, {
    ...result.data as object, offsetSeconds: 5, durationSeconds: 25,
  }, [artifactRef(row.chunk), artifactRef(bundle)]);
  data.segments[0] = { ...data.segments[0]!, startSeconds: 5, result: artifactRef(replacement) };
  await f.publish("Transcript", transcript.artifactId, data, [artifactRef(bundle), artifactRef(replacement)], { producer: transcript.producer });
  const response = await f.send(); assert.equal(response.status, 200);
  const lecture = (await response.json()).lectures[0];
  assert.equal(lecture.status, "processing"); assert.deepEqual(lecture.segments, []);
});

test("oversized R2 metadata rejects before GET or whole-body allocation", async () => {
  const f = await fixture(); let gets = 0, buffers = 0;
  f.env.STUDENT_OVERVIEW.readOverview = async () => ({ ...f.owner, status: "ready", updatedAt: NOW, term: { id: "2026-2", label: "2026학년도 2학기" }, periodTable: UNSPECIFIED_PERIODS,
    courses: [{ id: f.courseId, name: "Synthetic", schedule: null, room: null, meetings: [] }] });
  f.bucket.head = async () => ({ etag: "oversize", size: 2_000_001 });
  f.bucket.get = async () => { gets++; return { etag: "oversize", arrayBuffer: async () => {
    buffers++; return new ArrayBuffer(2_000_001);
  } }; };
  const response = await f.send(); assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: "unavailable" });
  assert.equal(gets, 0); assert.equal(buffers, 0);
});

test("remote R2 streams stop at the byte cap without invoking arrayBuffer", async () => {
  const f = await fixture(); let buffers = 0, pulls = 0, cancelled = false;
  f.env.STUDENT_OVERVIEW.readOverview = async () => ({ ...f.owner, status: "ready", updatedAt: NOW, term: { id: "2026-2", label: "2026학년도 2학기" }, periodTable: UNSPECIFIED_PERIODS,
    courses: [{ id: f.courseId, name: "Synthetic", schedule: null, room: null, meetings: [] }] });
  f.bucket.head = async () => ({ etag: "stream" });
  f.bucket.get = async () => ({ etag: "stream", arrayBuffer: async () => { buffers++; throw Error(CANARY); },
    body: new ReadableStream<Uint8Array>({ pull(controller) { pulls++; controller.enqueue(new Uint8Array(1_000_000)); },
      cancel() { cancelled = true; } }, { highWaterMark: 0 }) });
  const response = await f.send(); assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: "unavailable" });
  assert.equal(buffers, 0); assert.equal(pulls, 3); assert.equal(cancelled, true);
});
