import { mkdtemp, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { artifactRef, sameTenantRef } from "../../../packages/contracts/src/artifacts.js";
import type { Artifact, ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type {
  AudioChunkData, AudioCommandPort, AudioProbePort, AudioRunOutcome, ExtractAudioInput,
  ExtractAudioOutput, MediaAudio, MediaAudioChunkRef, MediaAudioSettings, MediaBundleData,
} from "../../../packages/contracts/src/media.js";
import type { CommandSandbox } from "../../../packages/contracts/src/runtime.js";
import { dispatchCommand } from "../../../packages/runtime/src/dispatcher.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import { objectStoreBytes, type MediaBytesPort } from "./media-bytes.js";
import { publishRevision } from "../../../packages/vault/src/publish-revision.js";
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


// Production command port: the runtime's fixed `ffmpeg` command and
// nothing else — argument arrays through the dispatcher, never a shell.
// Limits are chosen per job, not left at the dispatcher's 60 s default: a
// full-length lecture extraction gets 30 minutes, one 600 s chunk cut 5.
// Both are bounded, and a run killed at its limit is reported as timed_out.
export const EXTRACT_TIMEOUT_MS = 30 * 60_000;
export const CHUNK_TIMEOUT_MS = 5 * 60_000;
export const ffmpegAudioCommands = (sandbox: CommandSandbox,
  limits: { extractMs: number; chunkMs: number } = { extractMs: EXTRACT_TIMEOUT_MS, chunkMs: CHUNK_TIMEOUT_MS },
): AudioCommandPort => {
  const run = async (args: string[], timeoutMs: number): Promise<AudioRunOutcome> => {
    const result = await dispatchCommand({ sandbox, command: "ffmpeg", args, timeoutMs });
    if (!result.ok) {
      if (result.code === "timed_out") return { status: "timed_out", tool: "ffmpeg", timeoutMs: result.timeoutMs };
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
    extract: (inputPath, outputPath) => run(["-y", "-i", inputPath, ...settings, outputPath], limits.extractMs),
    extractChunk: (inputPath, outputPath, startSeconds, durationSeconds) =>
      run(["-y", "-ss", String(startSeconds), "-i", inputPath,
        "-t", String(durationSeconds), ...settings, outputPath], limits.chunkMs),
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
  // How bytes reach storage; defaults to whole-buffer writes through `objects` (LV03).
  bytes?: MediaBytesPort;
  commands: AudioCommandPort; probe: AudioProbePort;
  workdir: string; now(): string; release: string;
  chunkSeconds?: number;
}

const chunkArtifactId = (d: MediaBundleData, index: number): string =>
  `audio-chunk/${d.courseKey}/${d.itemId}/${index}`;

export class MediaAudioStore {
  private readonly bytes: MediaBytesPort;
  constructor(private readonly deps: MediaAudioDeps) { this.bytes = deps.bytes ?? objectStoreBytes(deps.objects); }

  async extract(input: ExtractAudioInput): Promise<ExtractAudioOutput> {
    const stored = await this.deps.vault.readRevision(input.bundle) as Artifact<MediaBundleData> | null;
    if (!stored) throw new Error(`referenced bundle artifact not found: ${input.bundle.artifactId}/${input.bundle.revisionId}`);
    if (stored.tenantId !== input.tenantId) throw new Error("referenced bundle artifact belongs to another tenant");
    const detail = stored.data;
    if (!detail.original)
      return { status: "refused",
        reason: `bundle has no verified original${detail.failure ? `: ${detail.failure}` : ""} — only a completed U36 bundle can be extracted` };
    // Resume (ORIGINALS_FIELDS §4): finished audio — measured and chunked —
    // is returned as it is, from the named revision or from a later head
    // carrying the audio for this exact original; the re-run extracts nothing.
    if (detail.audio?.probe === "ok") return { status: "extracted", bundle: artifactRef(stored), detail };
    const head = await this.deps.vault.readHeadEntry(input.tenantId, input.bundle.artifactId);
    const headData = head?.artifact.data as MediaBundleData | undefined;
    const headAudio = headData?.original?.sha256 === detail.original.sha256 ? headData.audio : null;
    if (head && headData && headAudio?.probe === "ok")
      return { status: "extracted", bundle: artifactRef(head.artifact), detail: headData };
    const fail = async (failure: string, capabilityTool?: string): Promise<ExtractAudioOutput> => {
      const data: MediaBundleData = { ...detail, audio: null, failure };
      const ref = await this.publishBundle(input, stored, data, "failed");
      return capabilityTool
        ? { status: "capability_absent", bundle: ref, detail: data, tool: capabilityTool }
        : { status: "failed", bundle: ref, detail: data, reason: failure };
    };
    // A run that could not finish stops the stage under its own name:
    // timed_out is not folded into a generic exit code.
    const stop = (ran: Exclude<AudioRunOutcome, { status: "ok" }>, what: string): Promise<ExtractAudioOutput> =>
      ran.status === "capability_absent"
        ? fail(`capability_absent: ${ran.tool} is not installed in this runtime — ${what} cannot run`, ran.tool)
        : ran.status === "timed_out"
          ? fail(`timed_out: ${ran.tool} was killed at its ${ran.timeoutMs / 1000} s limit — ${what} did not finish`)
          : fail(`${what} failed: ${ran.reason}`);
    // Audio stored while the probe was absent has no chunks yet. It is not
    // finished: its stored bytes are probed and cut now, without extracting again.
    const unchunked = detail.audio ?? headAudio ?? null;
    const original = detail.original;
    const scratch = await mkdtemp(join(this.deps.workdir, "u37-extract-"));
    try {
      const audioPath = join(scratch, "audio.mp3");
      const kept = unchunked ? await this.bytes.fetchTo(unchunked.objectKey, audioPath) : null;
      if (!kept || kept.sha256 !== unchunked!.sha256) {
        const inputPath = join(scratch, "original.bin");
        const staged = await this.bytes.fetchTo(original.objectKey, inputPath);
        if (!staged) return fail(`original object missing: ${original.objectKey}`);
        if (staged.sha256 !== original.sha256 || staged.byteSize !== original.byteSize)
          return fail(`original object integrity mismatch at ${original.objectKey}: bundle recorded `
            + `sha256 ${original.sha256} (${original.byteSize} bytes), object hashes to ${staged.sha256}`);
        await rm(audioPath, { force: true });
        const ran = await this.deps.commands.extract(inputPath, audioPath);
        if (ran.status !== "ok") return stop(ran, "audio extraction");
        const written = await stat(audioPath).catch(() => null);
        if (!written) return fail("audio extraction produced no output file");
        if (written.size === 0) return fail("audio extraction produced an empty file");
      }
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
      const { objectKey: audioKey, sha256: audioSha, byteSize: audioSize } = await this.bytes.stage(input.tenantId, audioPath);
      // Chunk boundaries need a measured duration; without one the audio
      // is stored chunkless rather than cut at guessed offsets.
      const chunks: MediaAudioChunkRef[] = [];
      if (durationSeconds !== null) {
        const chunkSeconds = this.deps.chunkSeconds ?? DEFAULT_CHUNK_SECONDS;
        // Boundaries come from the source's measured duration: the MP3
        // encoder pads the stream (4.000 s in, 4.104 s out), and planning
        // from the padded length cuts a padding-only tail chunk. The audio's
        // own length still caps the plan, so no cut starts past its end.
        const planSeconds = Math.min(durationSeconds, detail.original.durationSeconds ?? durationSeconds);
        const count = Math.max(1, Math.ceil(planSeconds / chunkSeconds));
        for (let index = 0; index < count; index++) {
          const start = index * chunkSeconds;
          const end = Math.min(planSeconds, start + chunkSeconds);
          const chunkPath = join(scratch, `chunk-${index}.mp3`);
          const cut = await this.deps.commands.extractChunk(audioPath, chunkPath, start, end - start);
          if (cut.status !== "ok") return stop(cut, `audio chunk ${index} cut`);
          // An empty chunk fails the stage (ORIGINALS_FIELDS §4), and "empty"
          // is what the probe reads, not the byte count: a cut past the end
          // exits 0 and leaves a header-only file with no audio in it.
          const chunkFile = await stat(chunkPath).catch(() => null);
          const cutProbe = chunkFile?.size ? await this.deps.probe.probeAudio(chunkPath) : null;
          if (cutProbe?.status === "capability_absent")
            return fail(`capability_absent: ${cutProbe.tool} is not installed in this runtime — audio chunk ${index} cannot be verified`, cutProbe.tool);
          const empty = !chunkFile ? "the cut wrote no output file" : !cutProbe ? "the cut wrote 0 bytes"
            : cutProbe.status === "unreadable" ? cutProbe.reason : null;
          if (!chunkFile || empty !== null) return fail(`audio chunk ${index} [${start}, ${end}] s is empty: ${empty}`);
          const { objectKey: chunkKey, sha256: chunkSha, byteSize: chunkSize } = await this.bytes.stage(input.tenantId, chunkPath);
          const chunkData: AudioChunkData = { itemId: detail.itemId, courseKey: detail.courseKey,
            contentId: detail.contentId, index, startSeconds: start, endSeconds: end,
            objectKey: chunkKey, sha256: chunkSha, byteSize: chunkSize };
          const chunkRef = await this.publish({ tenantId: input.tenantId,
            artifactId: chunkArtifactId(detail, index), kind: "AudioChunk",
            courseKey: detail.courseKey, weekKey: stored.weekKey, state: "complete",
            method: "audio chunk cut (F3-R5)", data: chunkData,
            inputRefs: [artifactRef(input.bundle)], runId: input.runId });
          chunks.push({ index, startSeconds: start, endSeconds: end, chunk: chunkRef,
            objectKey: chunkKey, sha256: chunkSha, byteSize: chunkSize });
        }
      }
      const audio: MediaAudio = { objectKey: audioKey, sha256: audioSha, byteSize: audioSize,
        durationSeconds, formatName, probe: probeState, settings: AUDIO_SETTINGS, chunks };
      const data: MediaBundleData = { ...detail, audio, failure: null };
      const ref = await this.publishBundle(input, stored, data, "partial");
      return { status: "extracted", bundle: ref, detail: data };
    } finally { await rm(scratch, { recursive: true, force: true }); }
  }

  private async publishBundle(input: ExtractAudioInput, stored: Artifact<MediaBundleData>,
    data: MediaBundleData, state: Artifact<unknown>["state"]): Promise<ArtifactRef> {
    return this.publish({ tenantId: input.tenantId, artifactId: stored.artifactId, kind: "MediaBundle",
      courseKey: data.courseKey, weekKey: stored.weekKey, state,
      method: "audio extraction (F3-R4)", data, inputRefs: [artifactRef(input.bundle)], runId: input.runId });
  }

  // Same publication rules as U35/U36, through publishRevision: re-running
  // an unchanged step is a no-op returning the committed ref, and a changed
  // outcome advances the head as a new revision on the same chain.
  private async publish(args: { tenantId: string; artifactId: string; kind: string; courseKey: string;
    weekKey?: string; state: Artifact<unknown>["state"]; method: string; data: unknown;
    inputRefs: readonly ArtifactRef[]; runId: string }): Promise<ArtifactRef> {
    return (await publishRevision(this.deps.vault, { schemaVersion: "1", tenantId: args.tenantId,
      artifactId: args.artifactId, kind: args.kind,
      courseKey: args.courseKey, ...(args.weekKey ? { weekKey: args.weekKey } : {}),
      provenance: { state: "derived", method: args.method }, state: args.state,
      producer: { pluginId: "media-audio", version: "0.1.0", runId: args.runId, release: this.deps.release },
      inputRefs: args.inputRefs, evidenceRefs: [], data: args.data }, () => this.deps.now())).ref;
  }
}

const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const hasShape = (value: unknown, keys: ReadonlySet<string>): Record<string, unknown> | null => {
  const input = fields(value);
  return input && Object.keys(input).every(key => keys.has(key)) ? input : null;
};
export function isExtractAudioInput(value: unknown): value is ExtractAudioInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "runId", "bundle"]));
  return !!input && text(input.tenantId) && text(input.userId) && text(input.runId)
    && sameTenantRef(input.bundle, input.tenantId);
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
