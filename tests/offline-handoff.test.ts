import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Artifact } from "../packages/contracts/src/artifacts.js";
import type { AudioChunkData, MediaBundleData, MediaProbePort } from "../packages/contracts/src/media.js";
import { probeTools } from "../packages/runtime/src/dispatcher.js";
import { ffprobeMediaProbe } from "../workers/media/src/download.js";
import { MediaAudioStore, ffmpegAudioCommands, ffprobeAudioProbe } from "../workers/media/src/extract-audio.js";
import { OfflineHandoffStore, offlineItemId } from "../workers/media/src/offline-handoff.js";
import { courseKey, fixture, monday, tenantId, wav } from "./offline-upload-fixture.js";

const SCRATCH = mkdtempSync(join(tmpdir(), "lms-u40-"));
const SANDBOX = { scratchDir: SCRATCH, allowedHosts: [] };
const TOOLS = probeTools(), present = (tool: string) => TOOLS.find(t => t.tool === tool)?.present ?? false;
const REAL = present("ffmpeg") && present("ffprobe");
const fakeProbe: MediaProbePort = { probeFile: async () => ({ status: "ok", durationSeconds: 1, formatName: "wav" }) };

async function attributed(probe: MediaProbePort, seconds = 1) {
  const f = await fixture(), recording = await f.upload(wav(5, seconds));
  const store = new OfflineHandoffStore({ vault: f.vault, objects: f.objects, now: f.now, release: "test", probe, workdir: SCRATCH });
  const result = await f.attribute(recording, { courseKey, date: monday });
  assert.equal(result.status, "attributed");
  if (result.status !== "attributed") throw new Error("unreachable");
  const handoff = (ref = result.attributed, runId = "handoff-1") =>
    store.handoff({ tenantId, userId: tenantId, runId, attributed: ref });
  return { ...f, recording, attributed: result.attributed, handoff };
}

test("U40 red: transcription cannot start from a recording that has no current attribution", async () => {
  const f = await attributed(fakeProbe);
  // The bare upload is not an attribution, and neither is a made-up revision of one.
  assert.deepEqual(await f.handoff(f.recording), { status: "refused", reason: "attribution_required" });
  assert.deepEqual(await f.handoff({ ...f.attributed, revisionId: "0".repeat(64) }), { status: "refused", reason: "attribution_required" });
  const kinds = (await Promise.all((await f.vault.listHeads(tenantId)).map(ref => f.vault.readRevision(ref)))).map(a => a!.kind);
  assert.equal(kinds.includes("MediaBundle"), false);
});

test("U40 green: an attributed upload enters U37 as a local file — real ffprobe, then extraction, no video session", async t => {
  if (!REAL) { t.skip("ffmpeg/ffprobe are not installed here: the real handoff did not run"); return; }
  const f = await attributed(ffprobeMediaProbe(SANDBOX), 3);
  const handed = await f.handoff();
  assert.equal(handed.status, "handed_off");
  if (handed.status !== "handed_off") return;
  const stored = await f.vault.readRevision(f.attributed) as Artifact<{ original: { objectKey: string; sha256: string } }>;
  assert.deepEqual({ ...handed.detail, original: { ...handed.detail.original!, durationSeconds: Math.round(handed.detail.original!.durationSeconds!) } },
    { itemId: offlineItemId(stored.data.original.sha256), courseKey, contentId: stored.data.original.sha256, audio: null, failure: null,
      original: { objectKey: stored.data.original.objectKey, sha256: stored.data.original.sha256, byteSize: 44 + 48000,
        durationSeconds: 3, formatName: "wav", probe: "ok" } });
  const bundle = await f.vault.readRevision(handed.bundle) as Artifact<MediaBundleData>;
  assert.deepEqual(bundle.inputRefs, [f.attributed]);

  const audio = new MediaAudioStore({ vault: f.vault, objects: f.objects, commands: ffmpegAudioCommands(SANDBOX),
    probe: ffprobeAudioProbe(SANDBOX), workdir: SCRATCH, now: f.now, release: "test" });
  const extracted = await audio.extract({ tenantId, userId: tenantId, runId: "u37", bundle: handed.bundle });
  assert.equal(extracted.status, "extracted");
  if (extracted.status !== "extracted") return;
  assert.equal(extracted.detail.audio?.chunks.length, 1);
  const chunk = await f.vault.readRevision(extracted.detail.audio!.chunks[0]!.chunk) as Artifact<AudioChunkData>;
  assert.equal(chunk.data.courseKey, courseKey);
  // No online-video session: nothing was resolved or downloaded on the way.
  const kinds = new Set((await Promise.all((await f.vault.listHeads(tenantId)).map(ref => f.vault.readRevision(ref)))).map(a => a!.kind));
  assert.deepEqual([...kinds].filter(kind => ["VideoResolution", "DownloadPrepare"].includes(kind)), []);
  // A replayed handoff keeps the extracted head instead of regressing it.
  const replay = await f.handoff(f.attributed, "handoff-2");
  assert.equal(replay.status, "handed_off");
  if (replay.status === "handed_off") assert.deepEqual(replay.bundle, extracted.bundle);
  // The original upload is untouched.
  assert.equal((await f.objects.get(stored.data.original.objectKey))?.etag, stored.data.original.sha256);
});

test("U40: an unreadable original is recorded as a failed bundle, not handed to extraction", async () => {
  const f = await attributed({ probeFile: async () => ({ status: "unreadable", reason: "no audio stream" }) });
  const handed = await f.handoff();
  assert.equal(handed.status, "failed");
  if (handed.status === "failed") assert.equal(handed.detail.original, null);
});
