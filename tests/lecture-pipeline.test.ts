import assert from "node:assert/strict";
import test from "node:test";
import { artifactRef, type Artifact, type ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { CourseTarget, ItemHeader, RawItem } from "../packages/contracts/src/collection.js";
import type { StudentCollectionResult } from "../packages/contracts/src/student-collection.js";
import { collectRound, rawContentHash, revisionIdOf } from "../packages/core/src/collection.js";
import { PersistentCollectionStore, collectionNamespace } from "../packages/vault/src/collection-store.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { createCanvasSource, type CanvasFetchPort } from "../workers/collector/src/canvas-source.js";
import { LectureMediaPipeline, MAX_STEP_RETRIES, SUPERSEDED, type MediaHostPort } from "../workers/gateway/src/lecture-pipeline.js";
import { mediaService } from "../workers/media/src/index.js";
import { RULES, json } from "./canvas-raw.js";

// LV02 — the gateway lecture pipeline driver. The collection path, the queue and media
// resolution are real; the runtime host and the paid steps are scripted fakes. Synthetic only.
const owner = { tenantId: "synthetic", userId: "student" };
const authority = { ...owner, sessionDigest: "a".repeat(64), generation: 1 };
const target: CourseTarget = { tenantId: owner.tenantId, courseKey: "2099-1/SYN-101/01", sourceId: "canvas/syn-101", service: "canvas" };
const day = "2099-03-02", now = () => day + "T00:00:00Z";
const VIDEO_BODY = `<iframe src="https://commons.ssu.ac.kr/em/SYNVID001"></iframe>
  <img src="https://commons.ssu.ac.kr/contents99/ssu9999999/SYNVID001/contents/media_files/thumbnail.jpg">`;
const authorize = async () => {};

async function collect(objects: MemoryObjectStore): Promise<{ receipt: StudentCollectionResult; video: ArtifactRef }> {
  const headers: ItemHeader[] = [{ itemId: "video-1", modifiedAt: now(), kind: "video" }, { itemId: "notice-1", modifiedAt: now(), kind: "notice" }];
  const fetch: CanvasFetchPort = {
    fetchPage: async () => json({ items: headers, nextCursor: null }),
    fetchBody: async (_t, h) => json({ ...h, title: h.itemId, body: h.kind === "video" ? VIDEO_BODY : "Synthetic notice",
      sourceLocator: `canvas:synthetic/${h.itemId}`, attachments: [] }),
  };
  const namespace = await collectionNamespace(owner);
  const snapshot = await collectRound({ tenantId: owner.tenantId, roundId: "round-1", day, targetCourses: [target] },
    { source: createCanvasSource(fetch, RULES), now, release: "synthetic", artifactNamespace: namespace,
      store: new PersistentCollectionStore(objects, owner, [target], { requestLimit: 10, current: async () => true }),
      limits: { concurrency: 1, perService: { canvas: 1, learningx: 1 }, maxPages: 2 } });
  const video = snapshot.data.results[0]!.snapshot.newRevisionRefs.find(r => r.artifactId.endsWith("/video-1"))!;
  return { video, receipt: { roundId: "round-1", sequence: 1, snapshotRef: artifactRef(snapshot), status: snapshot.data.status,
    courses: [{ courseKey: target.courseKey, status: "collected" }] } };
}

const audit = { async record() { return null; }, async complete() {} };
type Envelope = { actionId: string; input: Record<string, unknown> };
// The real media Worker for resolve; scripted outcomes for the steps a test names.
function mediaBinding(objects: MemoryObjectStore, scripted: Record<string, (e: Envelope) => object> = {}) {
  const calls: string[] = [];
  return { calls, binding: { async fetch(request: Request) {
    const envelope = await request.clone().json() as Envelope;
    calls.push(envelope.actionId);
    const script = scripted[envelope.actionId];
    if (script) return Response.json({ ok: true, value: script(envelope) });
    return mediaService.fetch(request, { OBJECTS: objects, AUDIT: audit });
  } } };
}
// LV10: the student's timetable lists the synthetic course, so its video may be advanced.
const overview = { async readOverview() { return { ...owner, status: "ready", updatedAt: null,
  courses: [{ id: target.courseKey, name: "합성 과목", schedule: null, room: null }] }; } };
const ref = (artifactId: string): ArtifactRef => ({ tenantId: owner.tenantId, artifactId, revisionId: "r-" + artifactId });

test("a collected video item resolves for real and stops at the unbound runtime host; other items start nothing", async () => {
  const objects = new MemoryObjectStore();
  const { receipt, video } = await collect(objects);
  const media = mediaBinding(objects);
  const pipeline = new LectureMediaPipeline(objects, media.binding, async () => receipt, { overview });
  await pipeline.run(authority, authorize, receipt);
  assert.deepEqual(media.calls, ["media-resolve.resolve"], "only the video item reaches media, once");
  const cursor = await pipeline.read(owner, video);
  assert.equal(cursor?.step, "download.prepare");
  assert.equal(cursor?.state, "blocked_source");
  assert.equal(cursor?.reason, "runtime host not bound");
  assert.match(cursor!.input.artifactId, /^video-resolution\//, "the next step's input is the stored resolution");
  await pipeline.run(authority, authorize, receipt);
  assert.deepEqual(media.calls, ["media-resolve.resolve"], "a replay dispatches nothing new");
});

test("with a host bound, the cursor walks every step to the stitched transcript", async () => {
  const objects = new MemoryObjectStore();
  const { receipt, video } = await collect(objects);
  const hostCalls: string[] = [];
  const outputs: Record<string, object> = {
    "media-download.prepare": { status: "prepared", prepare: ref("prepare") },
    "media-download.complete": { status: "completed", bundle: ref("bundle-1") },
    "media-audio.extract": { status: "extracted", bundle: ref("bundle-2") },
  };
  const host: MediaHostPort = { async fetch(request) {
    const { actionId } = await request.json() as Envelope;
    hostCalls.push(actionId);
    return Response.json({ ok: true, value: outputs[actionId] });
  } };
  const seen: Record<string, unknown>[] = [];
  const media = mediaBinding(objects, {
    "media-transcribe.transcribe": e => { seen.push(e.input); return { status: "completed", bundle: ref("bundle-3"), chunks: [], accountedUSD: 0 }; },
    "media-stitch.stitch": e => { seen.push(e.input); return { status: "complete", transcript: ref("transcript") }; },
  });
  const pipeline = new LectureMediaPipeline(objects, media.binding, async () => receipt,
    { host, speechProfile: async () => ({ id: "synthetic-profile" }) as never, overview });
  await pipeline.run(authority, authorize, receipt);
  assert.deepEqual(hostCalls, ["media-download.prepare", "media-download.complete", "media-audio.extract"]);
  assert.deepEqual(media.calls, ["media-resolve.resolve", "media-transcribe.transcribe", "media-stitch.stitch"]);
  assert.deepEqual(seen.map(input => (input.bundle as ArtifactRef).artifactId), ["bundle-2", "bundle-3"], "each step consumes the previous output");
  const cursor = await pipeline.read(owner, video);
  assert.deepEqual([cursor?.step, cursor?.state, cursor?.input.artifactId], ["stitch", "completed", "transcript"]);
});

test("a budget wait maps to the OR05 waiting_budget state and resumes on a later run", async () => {
  const objects = new MemoryObjectStore();
  const { receipt, video } = await collect(objects);
  let budget = false;
  const host: MediaHostPort = { async fetch(request) {
    const { actionId } = await request.json() as Envelope;
    const value = { "media-download.prepare": { status: "prepared", prepare: ref("prepare") },
      "media-download.complete": { status: "completed", bundle: ref("bundle") },
      "media-audio.extract": { status: "extracted", bundle: ref("bundle") } }[actionId];
    return Response.json({ ok: true, value });
  } };
  const media = mediaBinding(objects, {
    "media-transcribe.transcribe": () => budget ? { status: "completed", bundle: ref("bundle") }
      : { status: "waiting_budget", bundle: ref("bundle"), chunks: [], accountedUSD: 0, reason: "daily cap reached" },
    "media-stitch.stitch": () => ({ status: "complete", transcript: ref("transcript") }),
  });
  const pipeline = new LectureMediaPipeline(objects, media.binding, async () => receipt, { host, speechProfile: async () => ({ id: "p" }) as never, overview });
  await pipeline.run(authority, authorize, receipt);
  const waiting = await pipeline.read(owner, video);
  assert.deepEqual([waiting?.step, waiting?.state, waiting?.reason], ["transcribe", "waiting_budget", "waiting_budget: daily cap reached"]);
  budget = true;
  await pipeline.run(authority, authorize);
  // LV02.2: a resumed cursor walks on as far as it can in one visit, like a freshly drained one.
  assert.equal((await pipeline.read(owner, video))?.state, "completed", "the next run resumes transcription and reaches the stitched transcript");
});

test("an unbound media action blocks instead of failing, and a refused dispatch fails", async () => {
  const objects = new MemoryObjectStore();
  const { receipt, video } = await collect(objects);
  const unbound = { fetch: async () => Response.json({ ok: false, code: "worker_unavailable" }, { status: 503 }) };
  const pipeline = new LectureMediaPipeline(objects, unbound, async () => receipt, { overview });
  await pipeline.run(authority, authorize, receipt);
  assert.deepEqual([(await pipeline.read(owner, video))?.state, (await pipeline.read(owner, video))?.reason],
    ["blocked_source", "media-resolve.resolve: worker_unavailable"]);
  const objects2 = new MemoryObjectStore();
  const second = await collect(objects2);
  const refused = { fetch: async () => Response.json({ ok: false, code: "forbidden" }, { status: 403 }) };
  await new LectureMediaPipeline(objects2, refused, async () => second.receipt, { overview }).run(authority, authorize, second.receipt);
  assert.equal((await new LectureMediaPipeline(objects2, refused, async () => null).read(owner, second.video))?.state, "failed");
});

// U60: a transcribe pass whose unfinished chunks are all terminal moves on to stitch; one that can still retry keeps running.
for (const exhausted of [true, false]) test(`a partial transcribe pass ${exhausted ? "with every unfinished chunk terminal is stitched as a partial transcript" : "that can still retry keeps the step running"}`, async () => {
  const objects = new MemoryObjectStore();
  const { receipt, video } = await collect(objects);
  const host: MediaHostPort = { async fetch(request) {
    const { actionId } = await request.json() as Envelope;
    return Response.json({ ok: true, value: { "media-download.prepare": { status: "prepared", prepare: ref("prepare") },
      "media-download.complete": { status: "completed", bundle: ref("bundle") },
      "media-audio.extract": { status: "extracted", bundle: ref("bundle") } }[actionId] });
  } };
  const media = mediaBinding(objects, {
    "media-transcribe.transcribe": () => ({ status: "partial", bundle: ref("bundle"), accountedUSD: 0, ...(exhausted ? { exhausted: true } : {}),
      chunks: [{ index: 0, status: "completed", result: ref("r0"), accountedUSD: 0, reason: null },
        { index: 1, status: "failed", result: ref("r1"), accountedUSD: null, reason: "invalid_output: empty transcript retry limit reached" }] }),
    "media-stitch.stitch": () => ({ status: "partial", transcript: ref("transcript") }),
  });
  const pipeline = new LectureMediaPipeline(objects, media.binding, async () => receipt, { host, speechProfile: async () => ({ id: "p" }) as never, overview });
  await pipeline.run(authority, authorize, receipt);
  const cursor = await pipeline.read(owner, video);
  if (exhausted) {
    assert.deepEqual(media.calls, ["media-resolve.resolve", "media-transcribe.transcribe", "media-stitch.stitch"]);
    assert.deepEqual([cursor?.step, cursor?.state, cursor?.input.artifactId], ["stitch", "completed", "transcript"]);
  } else {
    assert.equal(media.calls.includes("media-stitch.stitch"), false, "nothing is stitched while a chunk can still be retried");
    assert.deepEqual([cursor?.step, cursor?.state], ["transcribe", "running"]);
  }
});

// U76: the drain and the resume walk are two visits in one run. A retryable partial transcribe pass is dispatched once
// per run (its failed or empty chunks are not re-sent at once), and the next run still reaches the cursor.
test("a run with a retryable partial transcribe pass dispatches the step once; the next run reaches it again", async () => {
  const objects = new MemoryObjectStore();
  const { receipt, video } = await collect(objects);
  const host: MediaHostPort = { async fetch(request) {
    const { actionId } = await request.json() as Envelope;
    return Response.json({ ok: true, value: { "media-download.prepare": { status: "prepared", prepare: ref("prepare") },
      "media-download.complete": { status: "completed", bundle: ref("bundle") },
      "media-audio.extract": { status: "extracted", bundle: ref("bundle") } }[actionId] });
  } };
  const media = mediaBinding(objects, {
    "media-transcribe.transcribe": () => ({ status: "partial", bundle: ref("bundle"), accountedUSD: 0,
      chunks: [{ index: 0, status: "completed", result: ref("r0"), accountedUSD: 0, reason: null },
        { index: 1, status: "failed", result: ref("r1"), accountedUSD: null, reason: "invalid_output: empty transcript" }] }),
  });
  const pipeline = new LectureMediaPipeline(objects, media.binding, async () => receipt, { host, speechProfile: async () => ({ id: "p" }) as never, overview });
  const transcribes = () => media.calls.filter(c => c === "media-transcribe.transcribe").length;
  await pipeline.run(authority, authorize, receipt);
  assert.equal(transcribes(), 1, "one run sends the paid step once");
  const cursor = await pipeline.read(owner, video);
  assert.deepEqual([cursor?.step, cursor?.state], ["transcribe", "running"]);
  await pipeline.run(authority, authorize);
  assert.equal(transcribes(), 2, "the next run's resume walk still reaches the cursor");
});

// U99: a passing fault on an unpaid step (a CDN 503, a curl exit, a transfer timeout) is retried on later runs, up to
// MAX_STEP_RETRIES consecutive faults on that step; transcribe is never re-sent through this path (U60/U79 own it).
type Sent = { actionId: string; requestId: string };
function flakyHost(faults: Record<string, (attempt: number) => Response | null>) {
  const sent: Sent[] = [], tries: Record<string, number> = {};
  const host: MediaHostPort = { async fetch(request) {
    const { actionId, requestId } = await request.json() as Sent;
    sent.push({ actionId, requestId });
    tries[actionId] = (tries[actionId] ?? 0) + 1;
    const fault = faults[actionId]?.(tries[actionId]!);
    if (fault) return fault;
    return Response.json({ ok: true, value: { "media-download.prepare": { status: "prepared", prepare: ref("prepare") },
      "media-download.complete": { status: "completed", bundle: ref("bundle") },
      "media-audio.extract": { status: "extracted", bundle: ref("bundle") } }[actionId] });
  } };
  return { host, sent };
}
const crashed = () => Response.json({ ok: false, code: "execution_failed", reason: "download failed: curl exited 22" }, { status: 500 });
const finish = { "media-transcribe.transcribe": () => ({ status: "completed", bundle: ref("bundle") }),
  "media-stitch.stitch": () => ({ status: "complete", transcript: ref("transcript") }) };

test("U99: a passing fault at download.prepare waits and is retried on the next run with a fresh request id, then finishes", async () => {
  const objects = new MemoryObjectStore();
  const { receipt, video } = await collect(objects);
  const flaky = flakyHost({ "media-download.prepare": attempt => attempt === 1 ? crashed() : null });
  const media = mediaBinding(objects, finish);
  const pipeline = new LectureMediaPipeline(objects, media.binding, async () => receipt,
    { host: flaky.host, speechProfile: async () => ({ id: "p" }) as never, overview });
  await pipeline.run(authority, authorize, receipt);
  const waiting = await pipeline.read(owner, video);
  assert.deepEqual([waiting?.step, waiting?.state, waiting?.reason, waiting?.attempts],
    ["download.prepare", "waiting_dependency", "retry 1/3 after media-download.prepare: execution_failed", 1]);
  assert.equal(flaky.sent.length, 1, "the failed step is not re-sent in the same run");
  await pipeline.run(authority, authorize);
  const done = await pipeline.read(owner, video);
  assert.deepEqual([done?.step, done?.state, done?.attempts], ["stitch", "completed", undefined]);
  const prepares = flaky.sent.filter(s => s.actionId === "media-download.prepare");
  assert.equal(prepares.length, 2);
  assert.notEqual(prepares[0]!.requestId, prepares[1]!.requestId, "a retry is a new request, not a replay of the recorded failure");
});

test("U99: three consecutive passing faults on one step give up, and a gave-up lecture sends nothing more", async () => {
  const objects = new MemoryObjectStore();
  const { receipt, video } = await collect(objects);
  const flaky = flakyHost({ "media-audio.extract": () => Response.json({ ok: true, value: { status: "timed_out", timeoutMs: 1000 } }) });
  const media = mediaBinding(objects, finish);
  const pipeline = new LectureMediaPipeline(objects, media.binding, async () => receipt,
    { host: flaky.host, speechProfile: async () => ({ id: "p" }) as never, overview });
  await pipeline.run(authority, authorize, receipt);
  for (let run = 0; run < 4; run++) await pipeline.run(authority, authorize);
  const cursor = await pipeline.read(owner, video);
  assert.deepEqual([cursor?.step, cursor?.state, cursor?.reason],
    ["audio.extract", "failed", "gave up after 3 attempts: media-audio.extract: timed_out"]);
  assert.equal(flaky.sent.filter(s => s.actionId === "media-audio.extract").length, MAX_STEP_RETRIES);
  assert.equal(media.calls.includes("media-transcribe.transcribe"), false);
});

test("U99: a non-passing refusal fails at once, and a transcribe failure is never re-sent through the retry path", async () => {
  for (const [label, faults, scripted, step] of [
    ["permission_denied at download.prepare", { "media-download.prepare": () => Response.json({ ok: false, code: "permission_denied", reason: "x" }, { status: 403 }) }, finish, "download.prepare"],
    ["execution_failed at transcribe", {}, { ...finish, "media-transcribe.transcribe": () => { throw new Error("unused"); } }, "transcribe"],
  ] as const) {
    const objects = new MemoryObjectStore();
    const { receipt, video } = await collect(objects);
    const flaky = flakyHost(faults as Record<string, (attempt: number) => Response | null>);
    const transcribes: number[] = [];
    const media = { binding: { async fetch(request: Request) {
      const envelope = await request.clone().json() as Envelope;
      if (envelope.actionId === "media-transcribe.transcribe") {
        transcribes.push(1);
        if (step === "transcribe") return Response.json({ ok: false, code: "execution_failed", reason: "speech dispatch threw" }, { status: 500 });
      }
      const script = (scripted as Record<string, (e: Envelope) => object>)[envelope.actionId];
      if (script) return Response.json({ ok: true, value: script(envelope) });
      return mediaService.fetch(request, { OBJECTS: objects, AUDIT: audit });
    } } };
    const pipeline = new LectureMediaPipeline(objects, media.binding, async () => receipt,
      { host: flaky.host, speechProfile: async () => ({ id: "p" }) as never, overview });
    await pipeline.run(authority, authorize, receipt);
    for (let run = 0; run < 3; run++) await pipeline.run(authority, authorize);
    const cursor = await pipeline.read(owner, video);
    assert.deepEqual([cursor?.step, cursor?.state], [step, "failed"], label);
    assert.equal(cursor?.attempts, undefined, label);
    if (step === "transcribe") assert.equal(transcribes.length, 1, "transcribe is sent once and never retried here");
    else assert.equal(flaky.sent.length, 1, `${label} is sent once`);
  }
});

// U135: the professor replaces the lecture's video under the same item id. The next collection commits a new
// revision of the item, chained on the old one through the same store, as collectRound does.
async function supersede(objects: MemoryObjectStore, video: ArtifactRef): Promise<ArtifactRef> {
  const old = (await new VaultStore(objects).readRevision(video))! as Artifact<RawItem>;
  const data: RawItem = { ...old.data, modifiedAt: "2099-03-09T00:00:00Z", body: old.data.body.replace("SYNVID001", "SYNVID002") };
  const contentHash = await rawContentHash(data);
  const next: Artifact<RawItem> = { ...old, data, contentHash, revisionId: await revisionIdOf(old.revisionId, contentHash),
    observedAt: "2099-03-09T00:00:00Z" };
  assert.equal(await new PersistentCollectionStore(objects, owner, [target], { requestLimit: 10, current: async () => true })
    .commitRaw(target, next), true);
  return artifactRef(next);
}

test("U135: a revision the professor replaced stops before any further step, and only the new revision runs on", async () => {
  const objects = new MemoryObjectStore();
  const { receipt, video } = await collect(objects);
  let budget = false;
  const sent: { actionId: string; runId: string }[] = [];
  const host: MediaHostPort = { async fetch(request) {
    const { actionId, input } = await request.json() as Envelope;
    sent.push({ actionId, runId: String(input.runId) });
    return Response.json({ ok: true, value: { "media-download.prepare": { status: "prepared", prepare: ref("prepare") },
      "media-download.complete": { status: "completed", bundle: ref("bundle") },
      "media-audio.extract": { status: "extracted", bundle: ref("bundle") } }[actionId] });
  } };
  const media = mediaBinding(objects, {
    "media-transcribe.transcribe": e => { sent.push({ actionId: "media-transcribe.transcribe", runId: String(e.input.runId) });
      return budget ? { status: "completed", bundle: ref("bundle") } : { status: "waiting_budget", bundle: ref("bundle"), chunks: [], accountedUSD: 0, reason: "cap" }; },
    "media-stitch.stitch": e => { sent.push({ actionId: "media-stitch.stitch", runId: String(e.input.runId) }); return { status: "complete", transcript: ref("transcript") }; },
  });
  const pipeline = new LectureMediaPipeline(objects, media.binding, async () => receipt, { host, speechProfile: async () => ({ id: "p" }) as never, overview });
  await pipeline.run(authority, authorize, receipt);
  const old = (await pipeline.read(owner, video))!;
  assert.deepEqual([old.step, old.state], ["transcribe", "waiting_budget"]);
  const replaced = await supersede(objects, video);
  budget = true;
  const before = sent.length;
  await pipeline.run(authority, authorize);
  assert.equal(sent.filter((s, i) => i >= before && s.runId === old.runId).length, 0, "the replaced revision sends nothing more");
  const parked = await pipeline.read(owner, video);
  assert.deepEqual([parked?.step, parked?.state, parked?.reason], ["transcribe", "blocked_source", SUPERSEDED]);
  for (let run = 0; run < 2; run++) await pipeline.run(authority, authorize);
  assert.equal(sent.filter((s, i) => i >= before && s.runId === old.runId).length, 0, "and stays stopped on later runs");
  // The new revision is a new cursor; it is queued by the next collection, as any new revision is.
  assert.notEqual(replaced.revisionId, video.revisionId);
});
