import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ArtifactRef } from "../packages/contracts/src/artifacts.js";
import type { AuditCompletion, AuditRecord } from "../packages/contracts/src/gateway.js";
import type { MediaBundleData } from "../packages/contracts/src/media.js";
import type { CaptureFramesInput, FrameCommandPort } from "../packages/contracts/src/media-highlights.js";
import type { TranscriptData } from "../packages/contracts/src/speech.js";
import { dispatchAction } from "../packages/core/src/action-gateway.js";
import { probeTools } from "../packages/runtime/src/dispatcher.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { publishRevision } from "../packages/vault/src/publish-revision.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { captureFramesAction, ffmpegFrameCommands, isCaptureFramesInput, MediaFrameStore }
  from "../workers/media/src/capture-frames.js";

const NOW = "2026-12-02T00:00:00Z";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=", "base64");
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const ORIGINAL = new TextEncoder().encode("synthetic original video bytes");
const CANARY = "SYNTHETIC_PRIVATE_FAULT_CANARY";

async function fixture(t: { after(fn: () => Promise<void>): void }, options: {
  original?: Uint8Array; commands?: FrameCommandPort;
  bundle?: (data: MediaBundleData) => void; transcript?: (data: TranscriptData) => void;
  transcriptInputs?: readonly ArtifactRef[];
} = {}) {
  const workdir = await mkdtemp(join(tmpdir(), "lms-u42-"));
  t.after(() => rm(workdir, { recursive: true, force: true }));
  const objects = new MemoryObjectStore(), vault = new VaultStore(objects);
  const original = options.original ?? ORIGINAL;
  const originalKey = `media-bytes/tenant-a/${sha(original)}`;
  await objects.put(originalKey, original);
  const base = { schemaVersion: "1" as const, tenantId: "tenant-a", courseKey: "synthetic-course",
    provenance: { state: "derived" as const, method: "synthetic fixture" }, state: "complete" as const,
    producer: { pluginId: "fixture", version: "1", runId: "fixture", release: "test" }, evidenceRefs: [] };
  const bundleData: MediaBundleData = { itemId: "synthetic-item", courseKey: "synthetic-course", contentId: "synthetic-content",
    original: { objectKey: originalKey, sha256: sha(original), byteSize: original.length,
      durationSeconds: 3, formatName: "mp4", probe: "ok" }, audio: null, failure: null };
  options.bundle?.(bundleData);
  const bundle = (await publishRevision(vault, { ...base, artifactId: "media-bundle/synthetic-course/synthetic-item",
    kind: "MediaBundle", inputRefs: [], data: bundleData }, () => NOW)).ref;
  const transcriptData: TranscriptData = { itemId: "synthetic-item", courseKey: "synthetic-course", contentId: "synthetic-content",
    status: "complete", text: "synthetic transcript", segments: [{ index: 0, chunk: bundle, result: bundle,
      startSeconds: 0, endSeconds: 3, text: "synthetic transcript", words: [], accountedUSD: 0 }],
    gaps: [], accountedUSD: 0, completeness: { expected: 1, present: [0], missing: [] }, occurrence: null, wordTimeFlags: [] };
  options.transcript?.(transcriptData);
  const transcript = (await publishRevision(vault, { ...base, artifactId: "transcript/synthetic-course/synthetic-item",
    kind: "Transcript", inputRefs: options.transcriptInputs ?? [bundle], data: transcriptData }, () => NOW)).ref;
  const calls: number[] = [];
  const commands: FrameCommandPort = options.commands ?? { capture: async (inputPath, outputPath, seconds) => {
    assert.deepEqual(await readFile(inputPath), Buffer.from(original));
    calls.push(seconds); await writeFile(outputPath, PNG); return { status: "ok" };
  } };
  const store = new MediaFrameStore({ vault, objects, commands, workdir, now: () => NOW, release: "test" });
  const input: CaptureFramesInput = { tenantId: "tenant-a", userId: "student-a", runId: "capture-1", bundle, transcript,
    selected: [{ candidate: { id: "selected-1", startSeconds: 0.5, endSeconds: 2,
      transcriptRef: { ...transcript, anchor: { kind: "time", startSeconds: 0.5, endSeconds: 2 } }, signals: [] },
      playbackSeconds: 1, selectionReason: "explicit synthetic selection" }] };
  return { objects, vault, workdir, calls, store, input, originalKey };
}

test("captures and persists PNG bytes with exact source time/span and reuses the saved selection", async t => {
  const h = await fixture(t), result = await h.store.capture(h.input);
  assert.equal(result.status, "captured"); if (result.status !== "captured") return;
  assert.match(result.highlights.artifactId, /^highlight-set\/synthetic-course\/synthetic-item\/[a-f0-9]{64}$/);
  const saved = await h.vault.readRevision(result.highlights);
  assert.equal(saved?.kind, "HighlightSet"); assert.deepEqual(saved?.data, result.detail);
  assert.deepEqual(saved?.inputRefs, [h.input.bundle, h.input.transcript]);
  const frame = result.detail.frames[0]!;
  assert.equal(frame.playbackSeconds, 1); assert.equal(frame.sha256, sha(PNG)); assert.equal(frame.byteSize, PNG.length);
  assert.deepEqual(frame.transcriptRef, h.input.selected[0]!.candidate.transcriptRef);
  assert.equal(frame.selectionReason, "explicit synthetic selection");
  assert.equal(result.detail.originalSha256, sha(ORIGINAL));
  assert.deepEqual((await h.objects.get(frame.objectKey))?.body, new Uint8Array(PNG));
  assert.deepEqual((await h.objects.get(h.originalKey))?.body, ORIGINAL);
  const again = await h.store.capture({ ...h.input, runId: "capture-2" });
  assert.deepEqual(again, result); assert.deepEqual(h.calls, [1]);
});

test("rejects missing, foreign, malformed and out-of-range span evidence before capture", async t => {
  const h = await fixture(t);
  const invalid = [
    (i: CaptureFramesInput) => { i.transcript.revisionId = "missing"; },
    (i: CaptureFramesInput) => { i.bundle.tenantId = "foreign"; },
    (i: CaptureFramesInput) => { i.selected[0]!.candidate.transcriptRef.revisionId = "another"; },
    (i: CaptureFramesInput) => { (i.selected[0]!.candidate as unknown as { transcriptRef: unknown }).transcriptRef = null; },
    (i: CaptureFramesInput) => { (i.selected[0] as { playbackSeconds: number }).playbackSeconds = 2; },
    (i: CaptureFramesInput) => { (i.selected[0]!.candidate as { endSeconds: number }).endSeconds = 4; },
    (i: CaptureFramesInput) => { (i.selected[0] as { selectionReason: string }).selectionReason = " "; },
    (i: CaptureFramesInput) => { i.selected = Array.from({ length: 1000 }, () => i.selected[0]!); },
  ];
  for (const mutate of invalid) {
    const input = structuredClone(h.input); mutate(input);
    assert.equal((await h.store.capture(input)).status, "refused");
  }
  assert.deepEqual(h.calls, []);
  assert.equal((await h.vault.listHeads("tenant-a")).filter(r => r.artifactId.startsWith("highlight-set/")).length, 0);
});

test("rejects partial, unrelated and uncovered transcripts without dispatching", async t => {
  for (const options of [
    { transcript: (d: TranscriptData) => { d.status = "partial"; } },
    { transcript: (d: TranscriptData) => { d.itemId = "other-item"; } },
    { transcript: (d: TranscriptData) => { d.segments = [{ ...d.segments[0]!, startSeconds: 2 }]; } },
    { transcriptInputs: [] },
  ]) {
    const h = await fixture(t, options);
    assert.equal((await h.store.capture(h.input)).status, "refused"); assert.deepEqual(h.calls, []);
  }
});

test("selected signals cannot smuggle missing or foreign evidence into a capture", async t => {
  const h = await fixture(t);
  for (const ref of [{ ...h.input.transcript, revisionId: "missing" }, { ...h.input.transcript, tenantId: "foreign" }]) {
    const input = structuredClone(h.input);
    (input.selected[0]!.candidate as { signals: unknown }).signals = [
      { kind: "explicit", value: 1, evidence: { ...ref, anchor: { kind: "body" } } },
    ];
    assert.equal((await h.store.capture(input)).status, "refused");
  }
  assert.deepEqual(h.calls, []);
});

test("rejects unavailable, corrupt and over-budget originals before command", async t => {
  for (const mode of ["missing", "corrupt", "oversize"] as const) {
    const h = await fixture(t, mode === "oversize" ? { bundle: d => { d.original!.byteSize = 2 ** 40; } } : {});
    if (mode === "missing") await h.objects.delete(h.originalKey);
    if (mode === "corrupt") await h.objects.put(h.originalKey, new Uint8Array([9]));
    assert.notEqual((await h.store.capture(h.input)).status, "captured"); assert.deepEqual(h.calls, []);
  }
});

test("cached frames cannot revive a missing source or return altered selection links", async t => {
  const h = await fixture(t), result = await h.store.capture(h.input);
  assert.equal(result.status, "captured"); if (result.status !== "captured") return;
  const saved = (await h.vault.readRevision(result.highlights))!;
  const detail = structuredClone(result.detail);
  detail.frames[0]!.playbackSeconds = 0;
  await publishRevision(h.vault, { ...saved, data: detail }, () => NOW);
  assert.equal((await h.store.capture(h.input)).status, "refused");
  await h.objects.delete(h.originalKey);
  assert.equal((await h.store.capture(h.input)).status, "refused");
  assert.deepEqual(h.calls, [1]);
});

test("source revisions changed during capture do not return successful highlights", async t => {
  const h = await fixture(t), saved = (await h.vault.readRevision(h.input.transcript))!;
  const store = new MediaFrameStore({ vault: h.vault, objects: h.objects, workdir: h.workdir, now: () => NOW, release: "test",
    commands: { capture: async (_in, out) => {
      await writeFile(out, PNG);
      await publishRevision(h.vault, { ...saved, data: { ...(saved.data as TranscriptData), text: "changed synthetic transcript" } }, () => NOW);
      return { status: "ok" };
    } } });
  assert.equal((await store.capture(h.input)).status, "refused");
  assert.equal((await h.vault.listHeads("tenant-a")).filter(r => r.artifactId.startsWith("highlight-set/")).length, 0);
});

test("command faults remain classified and never publish partial output or private diagnostics", async t => {
  const outcomes = [
    { status: "capability_absent" as const, tool: "ffmpeg" },
    { status: "timed_out" as const, tool: "ffmpeg", timeoutMs: 60000 },
    { status: "failed" as const, reason: CANARY },
  ];
  for (const outcome of outcomes) {
    const h = await fixture(t, { commands: { capture: async () => outcome } });
    const result = await h.store.capture(h.input);
    assert.equal(result.status, outcome.status); assert.ok(!JSON.stringify(result).includes(CANARY));
    assert.equal((await h.vault.listHeads("tenant-a")).filter(r => r.artifactId.startsWith("highlight-set/")).length, 0);
  }
  for (const content of [null, new Uint8Array(), new TextEncoder().encode(CANARY)]) {
    const h = await fixture(t, { commands: { capture: async (_in, out) => {
      if (content) await writeFile(out, content); return { status: "ok" };
    } } });
    assert.equal((await h.store.capture(h.input)).status, "failed");
  }
});

test("a PNG header without decodable image data is never published as a frame", async t => {
  const skeleton = Buffer.alloc(45);
  PNG.copy(skeleton, 0, 0, 8); skeleton.write("IHDR", 12); skeleton.writeUInt32BE(1, 16); skeleton.writeUInt32BE(1, 20);
  skeleton.write("IEND", 37);
  const brokenCrc = Buffer.from(PNG); brokenCrc[29] = brokenCrc[29]! ^ 1;
  for (const bytes of [skeleton, brokenCrc]) {
    const h = await fixture(t, { commands: { capture: async (_in, out) => { await writeFile(out, bytes); return { status: "ok" }; } } });
    assert.equal((await h.store.capture(h.input)).status, "failed");
    assert.equal((await h.vault.listHeads("tenant-a")).filter(ref => ref.artifactId.startsWith("highlight-set/")).length, 0);
  }
});

test("stale source and signal references have bounded reads regardless of history length", async t => {
  for (const useSignal of [false, true]) {
    const h = await fixture(t), saved = (await h.vault.readRevision(useSignal ? h.input.transcript : h.input.bundle))!;
    const artifactId = useSignal ? "signal-source" : saved.artifactId;
    let first: ArtifactRef | null = null;
    for (let index = 0; index < 1000; index++) {
      const revision = await publishRevision(h.vault, { ...saved, artifactId, data: { ...(saved.data as object), syntheticRevision: index } }, () => NOW);
      first ??= revision.ref;
    }
    if (useSignal) (h.input.selected[0]!.candidate as { signals: unknown }).signals = [
      { kind: "explicit", value: 1, evidence: { ...first!, anchor: { kind: "body" } } },
    ];
    let reads = 0; const get = h.objects.get.bind(h.objects);
    h.objects.get = key => { reads++; return get(key); };
    assert.equal((await h.store.capture(h.input)).status, "refused");
    assert.ok(reads < 20, `stale reference used ${reads} object reads`); assert.deepEqual(h.calls, []);
  }
});

test("action enforces student binding and rejects unknown command-shaped input", async t => {
  const h = await fixture(t), action = captureFramesAction(h.store);
  assert.equal(isCaptureFramesInput({ ...h.input, command: "shell" }), false);
  const result = await dispatchAction({ tenantId: "tenant-a", userId: "other-student",
    enabledCapabilities: ["read-source", "write-internal"] }, { tenantId: "tenant-a", pluginId: action.manifest.id,
    actionId: action.id, requestId: "synthetic-request", resourceRefs: [h.input.bundle, h.input.transcript], input: h.input },
    action, { record: async () => null, complete: async () => {} }, () => NOW);
  assert.equal(result.ok, false); assert.deepEqual(h.calls, []);
});

test("unexpected command diagnostics never reach the response or stored audit completion", async t => {
  const h = await fixture(t, { commands: { capture: async () => { throw new Error(CANARY); } } });
  const action = captureFramesAction(h.store), records: (AuditRecord | AuditCompletion)[] = [];
  const result = await dispatchAction({ tenantId: "tenant-a", userId: "student-a", enabledCapabilities: ["read-source", "write-internal"] },
    { tenantId: "tenant-a", pluginId: action.manifest.id, actionId: action.id, requestId: "synthetic-fault",
      resourceRefs: [h.input.bundle, h.input.transcript], input: h.input }, action,
    { record: async record => { records.push(record); return null; }, complete: async (_tenant, _request, record) => { records.push(record); } }, () => NOW);
  assert.equal(result.ok, true); if (result.ok) assert.equal(result.value.status, "failed");
  assert.equal(records.length, 2); assert.ok(!JSON.stringify([result, records]).includes(CANARY));
});

test("real fixed ffmpeg command captures a synthetic video frame and persists linked readback", async t => {
  const dir = await mkdtemp(join(tmpdir(), "lms-u42-real-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const sandbox = { scratchDir: dir, allowedHosts: [] };
  if (!probeTools().some(tool => tool.tool === "ffmpeg" && tool.present)) {
    assert.deepEqual(await ffmpegFrameCommands(sandbox).capture(join(dir, "in.mp4"), join(dir, "out.png"), 1),
      { status: "capability_absent", tool: "ffmpeg" });
    t.skip("ffmpeg absent locally; CI installs it for media changes"); return;
  }
  const path = join(dir, "synthetic.mp4");
  // Red [0,1), blue [1,3): the independently known pixel colour catches an ignored seek.
  execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "color=c=red:s=64x48:r=10:d=1",
    "-f", "lavfi", "-i", "color=c=blue:s=64x48:r=10:d=2", "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0", path], { stdio: "ignore" });
  const original = await readFile(path);
  const h = await fixture(t, { original });
  const real = ffmpegFrameCommands({ scratchDir: h.workdir, allowedHosts: [] });
  let calls = 0;
  const store = new MediaFrameStore({ vault: h.vault, objects: h.objects, workdir: h.workdir,
    commands: { capture: async (i, o, s) => { calls++; return real.capture(i, o, s); } }, now: () => NOW, release: "test" });
  const result = await store.capture(h.input);
  assert.equal(result.status, "captured"); if (result.status !== "captured") return;
  const frame = result.detail.frames[0]!, bytes = (await h.objects.get(frame.objectKey))!.body;
  assert.equal(Buffer.from(bytes).readUInt32BE(16), 64); assert.equal(Buffer.from(bytes).readUInt32BE(20), 48);
  assert.equal(sha(bytes), frame.sha256); assert.equal(bytes.length, frame.byteSize);
  const savedPng = join(dir, "readback.png"); await writeFile(savedPng, bytes);
  const pixels = execFileSync("ffmpeg", ["-v", "error", "-i", savedPng, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"]);
  assert.ok(pixels[0]! < 10 && pixels[2]! > 240, "playback at 1 second must read the blue interval");
  assert.equal(frame.playbackSeconds, 1); assert.deepEqual(frame.transcriptRef, h.input.selected[0]!.candidate.transcriptRef);
  assert.deepEqual((await h.vault.readRevision(result.highlights))?.data, result.detail);
  assert.deepEqual(await store.capture(h.input), result); assert.equal(calls, 1);
  assert.deepEqual((await h.objects.get(h.originalKey))!.body, new Uint8Array(original));
});
