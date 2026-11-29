import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { artifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { Artifact, ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type {
  AudioChunkData, AudioCommandPort, AudioProbePort, AudioRunOutcome, ExtractAudioInput,
  ExtractAudioOutput, MediaAudio, MediaAudioChunkRef, MediaAudioSettings, MediaBundleData,
} from "../../../packages/contracts/src/media.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import type { CommandSandbox } from "../../../packages/contracts/src/runtime.js";
import { dispatchCommand } from "../../../packages/runtime/src/dispatcher.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";

// Audio extraction (F3, unit U37): the media chain's third unit. The
// bundle's verified original is extracted through the runtime's fixed
// ffmpeg command at the measured settings (F3-R4: `-vn -ac 1 -ar 16000
// -b:a 64k` → mono 16 kHz 64 kbps MP3), the result is probed back against
// those settings, and the audio is cut into the F3-R5 transcription chunks
// (600-second hard cuts, 0-second overlap, offsets preserved) — each chunk
// a stored artifact pointing back at the bundle revision it was cut from,
// so U38 dispatches stored chunks instead of re-cutting. A stage that
// cannot run (ffmpeg absent) or cannot verify (no audio stream, settings
// mismatch) stops visibly: the bundle head advances to a record naming the
// failure, never to a fabricated audio part.

export const AUDIO_SETTINGS: MediaAudioSettings =
  { channels: 1, sampleRateHz: 16000, bitrateKbps: 64, format: "mp3" };
// F3-R5's measured cut. The chunk length is policy, injected like every
// other measured value's test override; the default is the measured one.
const DEFAULT_CHUNK_SECONDS = 600;

const sha256Hex = (body: Uint8Array): string => createHash("sha256").update(body).digest("hex");
const mediaObjectKey = (tenantId: string, sha256: string): string =>
  `media-bytes/${encodeURIComponent(tenantId)}/${sha256}`;

// Production command port: the runtime's fixed `ffmpeg` command and
// nothing else — argument arrays through the dispatcher, never a shell.
export const ffmpegAudioCommands = (sandbox: CommandSandbox): AudioCommandPort => {
  const run = async (args: string[]): Promise<AudioRunOutcome> => {
    const result = await dispatchCommand({ sandbox, command: "ffmpeg", args });
    if (!result.ok) {
      if (result.code === "capability_absent") return { status: "capability_absent", tool: "ffmpeg" };
      return { status: "failed", reason: `ffmpeg dispatch refused (${result.code}): ${result.reason}` };
    }
    if (result.exitCode !== 0)
      return { status: "failed",
        reason: `ffmpeg exited ${result.exitCode}: ${result.stderr.trim().slice(-200)}` };
    return { status: "ok" };
  };
  const settings = ["-vn", "-ac", "1", "-ar", "16000", "-b:a", "64k"];
  return {
    extract: (inputPath, outputPath) => run(["-y", "-i", inputPath, ...settings, outputPath]),
    extractChunk: (inputPath, outputPath, startSeconds, durationSeconds) =>
      run(["-y", "-ss", String(startSeconds), "-i", inputPath,
        "-t", String(durationSeconds), ...settings, outputPath]),
  };
};

// Production probe port: the runtime's fixed ffprobe command. An absent
// ffprobe is capability_absent — reported, never replaced by a guess.
export const ffprobeAudioProbe = (sandbox: CommandSandbox): AudioProbePort => ({
  async probeAudio(path: string) {
    const result = await dispatchCommand({ sandbox, command: "ffprobe",
      args: ["-v", "error", "-show_entries",
        "stream=codec_type,channels,sample_rate:format=duration,format_name", "-of", "json", path] });
    if (!result.ok) {
      if (result.code === "capability_absent") return { status: "capability_absent", tool: "ffprobe" };
      return { status: "unreadable", reason: `ffprobe dispatch refused (${result.code}): ${result.reason}` };
    }
    if (result.exitCode !== 0)
      return { status: "unreadable", reason: `ffprobe exited ${result.exitCode}: ${result.stderr.trim().slice(0, 200)}` };
    let parsed: { streams?: { codec_type?: string; channels?: number; sample_rate?: string }[];
      format?: { duration?: string; format_name?: string } };
    try { parsed = JSON.parse(result.stdout) as typeof parsed; }
    catch { return { status: "unreadable", reason: "ffprobe output was not JSON" }; }
    const stream = parsed.streams?.find(s => s.codec_type === "audio");
    if (!stream) return { status: "unreadable", reason: "no audio stream in probe output" };
    const duration = Number(parsed.format?.duration);
    if (!Number.isFinite(duration) || duration <= 0)
      return { status: "unreadable", reason: "no readable duration in probe output" };
    return { status: "ok", durationSeconds: duration, channels: stream.channels ?? 0,
      sampleRateHz: Number(stream.sample_rate) || 0, formatName: parsed.format?.format_name ?? null };
  },
});

export interface MediaAudioDeps {
  vault: VaultStore; objects: ObjectStorePort;
  commands: AudioCommandPort; probe: AudioProbePort;
  workdir: string; now(): string; release: string;
  chunkSeconds?: number;
}

const chunkArtifactId = (d: MediaBundleData, index: number): string =>
  `audio-chunk/${d.courseKey}/${d.itemId}/${index}`;

export class MediaAudioStore {
  constructor(private readonly deps: MediaAudioDeps) {}

  async extract(input: ExtractAudioInput): Promise<ExtractAudioOutput> {
    const stored = await this.deps.vault.readRevision(input.bundle) as Artifact<MediaBundleData> | null;
    if (!stored) throw new Error(`referenced bundle artifact not found: ${input.bundle.artifactId}/${input.bundle.revisionId}`);
    if (stored.tenantId !== input.tenantId) throw new Error("referenced bundle artifact belongs to another tenant");
    const detail = stored.data;
    if (!detail.original)
      return { status: "refused",
        reason: `bundle has no verified original${detail.failure ? `: ${detail.failure}` : ""} — only a completed U36 bundle can be extracted` };
    if (detail.audio) return { status: "extracted", bundle: artifactRef(stored), detail };
    // A later revision of the same bundle may already carry the audio for
    // this exact original (an earlier run named an older revision): reuse
    // it — the re-run extracts nothing.
    const head = await this.deps.vault.readHeadEntry(input.tenantId, input.bundle.artifactId);
    if (head) {
      const headData = head.artifact.data as MediaBundleData;
      if (headData.audio && headData.original?.sha256 === detail.original.sha256)
        return { status: "extracted", bundle: artifactRef(head.artifact), detail: headData };
    }
    const fail = async (failure: string, capabilityTool?: string): Promise<ExtractAudioOutput> => {
      const data: MediaBundleData = { ...detail, audio: null, failure };
      const ref = await this.publishBundle(input, stored, data, "failed");
      return capabilityTool
        ? { status: "capability_absent", bundle: ref, detail: data, tool: capabilityTool }
        : { status: "failed", bundle: ref, detail: data, reason: failure };
    };
    const staged = await this.deps.objects.get(detail.original.objectKey);
    if (!staged) return fail(`original object missing: ${detail.original.objectKey}`);
    if (sha256Hex(staged.body) !== detail.original.sha256 || staged.body.length !== detail.original.byteSize)
      return fail(`original object integrity mismatch at ${detail.original.objectKey}: bundle recorded `
        + `sha256 ${detail.original.sha256} (${detail.original.byteSize} bytes), object hashes to ${sha256Hex(staged.body)}`);
    const scratch = await mkdtemp(join(this.deps.workdir, "u37-extract-"));
    try {
      const inputPath = join(scratch, "original.bin");
      const audioPath = join(scratch, "audio.mp3");
      await writeFile(inputPath, staged.body);
      const ran = await this.deps.commands.extract(inputPath, audioPath);
      if (ran.status === "capability_absent")
        return fail(`capability_absent: ${ran.tool} is not installed in this runtime — audio extraction cannot run`, ran.tool);
      if (ran.status === "failed") return fail(`audio extraction failed: ${ran.reason}`);
      let audioBytes: Uint8Array;
      try { audioBytes = await readFile(audioPath); }
      catch { return fail("audio extraction produced no output file"); }
      if (audioBytes.length === 0) return fail("audio extraction produced an empty file");
      const probe = await this.deps.probe.probeAudio(audioPath);
      if (probe.status === "unreadable") return fail(`extracted audio probe failed: ${probe.reason}`);
      let durationSeconds: number | null = null;
      let formatName: string | null = null;
      let probeState: MediaAudio["probe"] = "capability_absent";
      if (probe.status === "ok") {
        if (probe.channels !== AUDIO_SETTINGS.channels || probe.sampleRateHz !== AUDIO_SETTINGS.sampleRateHz)
          return fail(`extracted audio does not match the measured settings (F3-R4): probe read `
            + `${probe.channels} channel(s) at ${probe.sampleRateHz} Hz, expected mono at 16000 Hz`);
        durationSeconds = probe.durationSeconds;
        formatName = probe.formatName;
        probeState = "ok";
      }
      const audioSha = sha256Hex(audioBytes);
      const audioKey = mediaObjectKey(input.tenantId, audioSha);
      await this.putObject(audioKey, audioBytes, audioSha);
      // Chunk boundaries need a measured duration; without one the audio
      // is stored chunkless rather than cut at guessed offsets.
      const chunks: MediaAudioChunkRef[] = [];
      if (durationSeconds !== null) {
        const chunkSeconds = this.deps.chunkSeconds ?? DEFAULT_CHUNK_SECONDS;
        const count = Math.max(1, Math.ceil(durationSeconds / chunkSeconds));
        for (let index = 0; index < count; index++) {
          const start = index * chunkSeconds;
          const end = Math.min(durationSeconds, start + chunkSeconds);
          const chunkPath = join(scratch, `chunk-${index}.mp3`);
          const cut = await this.deps.commands.extractChunk(audioPath, chunkPath, start, end - start);
          if (cut.status === "capability_absent")
            return fail(`capability_absent: ${cut.tool} is not installed in this runtime — audio chunking cannot run`, cut.tool);
          if (cut.status === "failed") return fail(`audio chunk ${index} cut failed: ${cut.reason}`);
          const chunkBytes = await readFile(chunkPath);
          const chunkSha = sha256Hex(chunkBytes);
          const chunkKey = mediaObjectKey(input.tenantId, chunkSha);
          await this.putObject(chunkKey, chunkBytes, chunkSha);
          const chunkData: AudioChunkData = { itemId: detail.itemId, courseKey: detail.courseKey,
            contentId: detail.contentId, index, startSeconds: start, endSeconds: end,
            objectKey: chunkKey, sha256: chunkSha, byteSize: chunkBytes.length };
          const chunkRef = await this.publish({ tenantId: input.tenantId,
            artifactId: chunkArtifactId(detail, index), kind: "AudioChunk",
            courseKey: detail.courseKey, weekKey: stored.weekKey, state: "complete",
            method: "audio chunk cut (F3-R5)", data: chunkData,
            inputRefs: [artifactRef(input.bundle)], runId: input.runId });
          chunks.push({ index, startSeconds: start, endSeconds: end, chunk: chunkRef,
            objectKey: chunkKey, sha256: chunkSha, byteSize: chunkBytes.length });
        }
      }
      const audio: MediaAudio = { objectKey: audioKey, sha256: audioSha, byteSize: audioBytes.length,
        durationSeconds, formatName, probe: probeState, settings: AUDIO_SETTINGS, chunks };
      const data: MediaBundleData = { ...detail, audio, failure: null };
      const ref = await this.publishBundle(input, stored, data, "partial");
      return { status: "extracted", bundle: ref, detail: data };
    } finally { await rm(scratch, { recursive: true, force: true }); }
  }

  private async putObject(key: string, bytes: Uint8Array, sha256: string): Promise<void> {
    if (!(await this.deps.objects.putIfMatch(key, bytes, null))) {
      const existing = await this.deps.objects.get(key);
      if (!existing || existing.etag !== sha256) throw new Error(`object integrity mismatch at ${key}`);
    }
  }

  private async publishBundle(input: ExtractAudioInput, stored: Artifact<MediaBundleData>,
    data: MediaBundleData, state: Artifact<unknown>["state"]): Promise<ArtifactRef> {
    return this.publish({ tenantId: input.tenantId, artifactId: stored.artifactId, kind: "MediaBundle",
      courseKey: data.courseKey, weekKey: stored.weekKey, state,
      method: "audio extraction (F3-R4)", data, inputRefs: [artifactRef(input.bundle)], runId: input.runId });
  }

  // Same publication rules as U35/U36: revisionId is the content hash, so
  // re-running an unchanged step is a no-op returning the committed ref,
  // and a changed outcome advances the head on the same chain.
  private async publish(args: { tenantId: string; artifactId: string; kind: string; courseKey: string;
    weekKey?: string; state: Artifact<unknown>["state"]; method: string; data: unknown;
    inputRefs: readonly ArtifactRef[]; runId: string }): Promise<ArtifactRef> {
    const contentHash = await hashValue(args.data);
    const ref: ArtifactRef = { tenantId: args.tenantId, artifactId: args.artifactId, revisionId: contentHash };
    const head = await this.deps.vault.readHeadEntry(args.tenantId, args.artifactId);
    if (head?.artifact.revisionId === contentHash) return ref;
    const artifact: Artifact<unknown> = { schemaVersion: "1", ...ref, kind: args.kind,
      courseKey: args.courseKey, ...(args.weekKey ? { weekKey: args.weekKey } : {}),
      observedAt: this.deps.now(), contentHash,
      provenance: { state: "derived", method: args.method }, state: args.state,
      producer: { pluginId: "media-audio", version: "0.1.0", runId: args.runId, release: this.deps.release },
      inputRefs: args.inputRefs, evidenceRefs: [], data: args.data };
    try { await this.deps.vault.putArtifact(artifact); }
    catch { /* the revision is already stored (an earlier attempt stopped after the write); commitHead decides */ }
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await this.deps.vault.readHeadEntry(args.tenantId, args.artifactId);
      if (current?.artifact.revisionId === contentHash) return ref;
      const result = await this.deps.vault.commitHead(ref, current?.artifact.revisionId ?? null);
      if (result.status !== "conflict") return result.ref;
    }
    throw new Error(`media audio publish conflict: ${args.artifactId}`);
  }
}

const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const hasShape = (value: unknown, keys: ReadonlySet<string>): Record<string, unknown> | null => {
  const input = fields(value);
  return input && Object.keys(input).every(key => keys.has(key)) ? input : null;
};
// Exact shape only, like every registration: an unknown key is a refusal.
// The named ref must belong to the input's own tenant — a ref naming
// another tenant is a shape failure here, before any read.
const isOwnRef = (value: unknown, tenantId: unknown): value is ArtifactRef => {
  const ref = hasShape(value, new Set(["tenantId", "artifactId", "revisionId"]));
  return !!ref && text(ref.artifactId) && text(ref.revisionId) && ref.tenantId === tenantId;
};
export function isExtractAudioInput(value: unknown): value is ExtractAudioInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "runId", "bundle"]));
  return !!input && text(input.tenantId) && text(input.userId) && text(input.runId)
    && isOwnRef(input.bundle, input.tenantId);
}

const manifest: PluginManifest = {
  id: "media-audio", version: "0.1.0", contractVersion: "1",
  inputs: ["MediaBundle"], outputs: ["MediaBundle", "AudioChunk"],
  capabilities: ["read-source", "write-internal"],
  stages: { extract: { kind: "code" } },
};
export function extractAudioAction(store: MediaAudioStore): ActionRegistration<ExtractAudioInput, ExtractAudioOutput> {
  return { id: "media-audio.extract", manifest, capabilities: manifest.capabilities,
    validateInput: isExtractAudioInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    execute: input => store.extract(input) };
}
