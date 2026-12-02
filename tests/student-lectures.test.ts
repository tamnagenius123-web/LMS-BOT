import assert from "node:assert/strict";
import test from "node:test";
import { artifactRef, type Artifact, type ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { RawItem } from "../packages/contracts/src/collection.js";
import type { AuditCompletion, AuditPort, AuditRecord } from "../packages/contracts/src/gateway.js";
import type { MediaBundleData } from "../packages/contracts/src/media.js";
import { hashValue } from "../packages/core/src/collection.js";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore, type R2BucketLike } from "../workers/collector/src/r2-object-store.js";
import { courseKeyOf, TimetableStore } from "../workers/collector/src/timetable.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import { handleStudentLectures } from "../workers/gateway/src/student-lectures.js";
import gateway from "../workers/gateway/src/index.js";
import { MediaStitchStore } from "../workers/media/src/stitch.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

const NOW = "2026-12-01T00:00:00Z", CANARY = "SYNTHETIC_PRIVATE_STORAGE_CANARY";
async function fixture() {
  const owner = { tenantId: "app:" + "a".repeat(32), userId: "student" };
  const peer = { ...owner, userId: "peer" }, term = "2099-1", courseId = courseKeyOf(term, "SYN-101", "01");
  const resident = fakeR2Bucket();
  const bucket: R2BucketLike = { ...resident, async get(key) {
    const object = await resident.get(key); if (!object) return null;
    const bytes = new Uint8Array(await object.arrayBuffer());
    return { ...object, size: bytes.length, body: new ReadableStream<Uint8Array>({ start(controller) {
      controller.enqueue(bytes); controller.close();
    } }) };
  } };
  const objects = r2ObjectStore(bucket), vault = new VaultStore(objects);
  const originals = new ObservedNotebookOriginals(objects, vault);
  const timetable = new TimetableStore(vault, { now: () => NOW, release: "synthetic" });
  const enroll = async (sections = ["01"], sourceId = "source01") => timetable.sync({ ...owner, term,
    syncId: crypto.randomUUID(), capture: { sourceLocator: "fixture:timetable", records: sections.map(section =>
      ({ courseCode: "SYN-101", section, title: "Synthetic course", meetings: [] })) },
    mappings: sections.map(section => ({ term, courseCode: "SYN-101", section, service: "canvas", sourceId })) });
  await enroll();
  const state = { actor: owner, verified: true, read: true, valid: true };
  const env = { VAULT: bucket, STUDENT_OVERVIEW: timetableOverviewPort(timetable, term), APP_SESSIONS: {
    async readSession() { return state.valid ? { ...state.actor, studentMemoryVerified: state.verified ? true : undefined,
      enabledCapabilities: state.read ? ["read-source"] : [], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null } : null; },
  } };
  const records: AuditRecord[] = [], completions: AuditCompletion[] = [];
  const audit: AuditPort = { async record(row) { records.push(row); return null; },
    async complete(_tenant, _request, value) { completions.push(value); } };
  let revision = 0;
  async function publish(kind: string, artifactId: string, data: unknown, inputRefs: ArtifactRef[] = [],
    extra: Partial<Artifact<unknown>> = {}) {
    const artifact: Artifact<unknown> = { schemaVersion: "1", ...owner, artifactId, revisionId: "r" + ++revision,
      courseKey: courseId, contentHash: await hashValue(data), kind, state: "complete", observedAt: NOW,
      producer: { pluginId: "synthetic", version: "1", runId: "fixture", release: "synthetic" },
      provenance: { state: "derived", method: "synthetic fixture" }, inputRefs, evidenceRefs: [], data, ...extra };
    const previous = await vault.headRevision(artifact.tenantId, artifactId);
    await vault.putArtifact(artifact); await vault.commitHead(artifact, previous);
    return artifact;
  }
  async function seed(itemId: string, options: { peer?: boolean; sourceId?: string; courseKey?: string;
    transcript?: "complete" | "partial" | "none"; failure?: boolean; orphan?: boolean } = {}) {
    const key = options.courseKey ?? courseId, sourceId = options.sourceId ?? "source01";
    const raw: RawItem = { ...owner, courseKey: key, sourceId, itemId, kind: "video", title: "Lecture " + itemId,
      body: CANARY, bodyFetched: true, sourceLocator: "https://fixture.invalid/" + CANARY, attachments: [], modifiedAt: NOW };
    const source = await publish("RawItem", `raw/${sourceId}/${itemId}`, raw, [], { courseKey: key,
      producer: { pluginId: "lms-watch", version: "1", runId: "fixture", release: "synthetic" },
      provenance: { state: "original", sourceLocator: raw.sourceLocator } });
    await originals.observe(options.peer ? peer : owner, source as Artifact<RawItem>, async () => true);
    const common = { itemId, courseKey: key, contentId: "SYN" + itemId };
    const resolution = await publish("VideoResolution", `video-resolution/${key}/${itemId}`, common, [artifactRef(source)], { courseKey: key });
    const prepare = await publish("DownloadPrepare", `download-prepare/${key}/${itemId}`, { ...common, sourceUrl: CANARY }, [artifactRef(resolution)], { courseKey: key });
    const base: MediaBundleData = { ...common, failure: options.failure ? CANARY : null, audio: null,
      original: options.failure ? null : { objectKey: CANARY, sha256: "fixture-sha", byteSize: 10,
        durationSeconds: 30, formatName: "mp4", probe: "ok" } };
    const initial = await publish("MediaBundle", `media-bundle/${key}/${itemId}`, base, [artifactRef(prepare)], { courseKey: key, state: "partial" });
    const chunk = await publish("AudioChunk", `audio-chunk/${key}/${itemId}/0`, common, [artifactRef(initial)], { courseKey: key });
    const data: MediaBundleData = { ...base, audio: { objectKey: CANARY, sha256: "fixture-sha", byteSize: 8,
      durationSeconds: 30, formatName: "mp3", probe: "ok", settings: { channels: 1, sampleRateHz: 16000, bitrateKbps: 64, format: "mp3" },
      chunks: [{ index: 0, startSeconds: 0, endSeconds: 30, chunk: artifactRef(chunk), objectKey: CANARY, sha256: "fixture-sha", byteSize: 8 }] } };
    const bundle = await publish("MediaBundle", initial.artifactId, data, [artifactRef(initial)], { courseKey: key, state: options.failure ? "failed" : "partial" });
    let transcript: ArtifactRef | null = null;
    if (options.transcript !== "none" && !options.failure) {
      if (options.transcript !== "partial") await publish("ChunkTranscript", `chunk-transcript/${key}/${itemId}/0`, {
        chunk: artifactRef(chunk), index: 0, offsetSeconds: 0, durationSeconds: 30, text: "Synthetic lecture words.",
        words: [], profileId: "synthetic", providerRequestId: CANARY, accountedUSD: 0 }, [artifactRef(chunk), artifactRef(bundle)], { courseKey: key });
      const stitched = await new MediaStitchStore({ vault, now: () => NOW, release: "synthetic" }).stitch({ ...owner,
        runId: "fixture", bundle: artifactRef(bundle) });
      assert.notEqual(stitched.status, "refused");
      if (stitched.status !== "refused") transcript = stitched.transcript;
    }
    if (options.orphan) await vault.deleteHead(owner.tenantId, bundle.artifactId);
    return { source, bundle, transcript, chunk, prepare };
  }
  const send = (query: Record<string, string> = {}, headers: Record<string, string> = {}) => gateway.fetch(
    new Request("https://fixture.invalid/api/student/lectures?" + new URLSearchParams({ courseId, ...query }),
      { headers: { cookie: "__Host-lms-session=" + "q".repeat(43), "sec-fetch-site": "same-origin", ...headers } }), { ...env, AUDIT: audit });
  return { owner, peer, state, env, vault, bucket, objects, courseId, seed, send, publish, enroll, records, completions, audit };
}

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
  const first = await (await f.send()).json(); assert.equal(first.lectures.length, 2); assert.ok(first.cursor);
  assert.doesNotMatch(Buffer.from(first.cursor, "base64url").toString(), /head\/|media-bundle|student/);
  const second = await (await f.send({ cursor: first.cursor })).json();
  assert.deepEqual(second.lectures.map((row: { title: string }) => row.title), ["Lecture c", "Lecture d"]);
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
  f.env.STUDENT_OVERVIEW.readOverview = async () => ({ ...f.owner, status: "ready", updatedAt: NOW,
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
  f.env.STUDENT_OVERVIEW.readOverview = async () => ({ ...f.owner, status: "ready", updatedAt: NOW,
    courses: [{ id: f.courseId, name: "Synthetic", schedule: null, room: null, meetings: [] }] });
  f.bucket.head = async () => ({ etag: "stream" });
  f.bucket.get = async () => ({ etag: "stream", arrayBuffer: async () => { buffers++; throw Error(CANARY); },
    body: new ReadableStream<Uint8Array>({ pull(controller) { pulls++; controller.enqueue(new Uint8Array(1_000_000)); },
      cancel() { cancelled = true; } }, { highWaterMark: 0 }) });
  const response = await f.send(); assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: "unavailable" });
  assert.equal(buffers, 0); assert.equal(pulls, 3); assert.equal(cancelled, true);
});
