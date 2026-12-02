import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { crc32, inflateSync } from "node:zlib";
import { artifactRef, refKey, sameTenantRef } from "../../../packages/contracts/src/artifacts.js";
import type { Artifact, ArtifactRef, EvidenceRef } from "../../../packages/contracts/src/artifacts.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { CaptureFramesInput, CaptureFramesOutput, FrameCommandPort, HighlightFrame, HighlightSetData }
  from "../../../packages/contracts/src/media-highlights.js";
import type { MediaBundleData } from "../../../packages/contracts/src/media.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type { CommandSandbox } from "../../../packages/contracts/src/runtime.js";
import type { TranscriptData } from "../../../packages/contracts/src/speech.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { dispatchCommand } from "../../../packages/runtime/src/dispatcher.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import { publishRevision } from "../../../packages/vault/src/publish-revision.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";

// Execution/read budgets refuse the whole selection; they never silently rank or truncate it.
const MAX_FRAMES = 24, MAX_SOURCE_BYTES = 512 * 1024 * 1024, MAX_FRAME_BYTES = 8 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 32 * 1024 * 1024, MAX_EVIDENCE_READS = 32;
export const FRAME_TIMEOUT_MS = 60_000;
const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const sameRef = (a: ArtifactRef, b: ArtifactRef): boolean => refKey(a) === refKey(b);
const fields = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : null;
const shape = (v: unknown, keys: readonly string[]): Record<string, unknown> | null => {
  const record = fields(v); return record && Object.keys(record).every(k => keys.includes(k)) ? record : null;
};
const text = (v: unknown, limit = 1024): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= limit;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const evidence = (v: unknown, tenant: string): v is EvidenceRef => {
  const r = shape(v, ["tenantId", "artifactId", "revisionId", "anchor"]), a = fields(r?.anchor);
  if (!r || !a || !sameTenantRef({ tenantId: r.tenantId, artifactId: r.artifactId, revisionId: r.revisionId }, tenant)) return false;
  if (a.kind === "body") return Object.keys(a).length === 1;
  if (a.kind === "time") return !!shape(a, ["kind", "startSeconds", "endSeconds"])
    && finite(a.startSeconds) && finite(a.endSeconds) && a.startSeconds >= 0 && a.endSeconds > a.startSeconds;
  if (a.kind === "span") return !!shape(a, ["kind", "start", "end"])
    && Number.isSafeInteger(a.start) && Number.isSafeInteger(a.end) && Number(a.start) >= 0 && Number(a.end) > Number(a.start);
  return a.kind === "page" && !!shape(a, ["kind", "page"]) && Number.isSafeInteger(a.page) && Number(a.page) > 0;
};

export function isCaptureFramesInput(value: unknown): value is CaptureFramesInput {
  const v = shape(value, ["tenantId", "userId", "runId", "bundle", "transcript", "selected"]);
  if (!v || !text(v.tenantId) || !text(v.userId) || !text(v.runId) || !sameTenantRef(v.bundle, v.tenantId)
    || !sameTenantRef(v.transcript, v.tenantId) || !Array.isArray(v.selected) || v.selected.length === 0 || v.selected.length > MAX_FRAMES) return false;
  return v.selected.every(raw => {
    const s = shape(raw, ["candidate", "playbackSeconds", "selectionReason"]);
    const c = shape(s?.candidate, ["id", "startSeconds", "endSeconds", "transcriptRef", "signals"]);
    return !!s && !!c && text(s.selectionReason) && finite(s.playbackSeconds) && text(c.id, 256)
      && finite(c.startSeconds) && finite(c.endSeconds) && evidence(c.transcriptRef, v.tenantId as string)
      && Array.isArray(c.signals) && c.signals.length <= 16 && c.signals.every(rawSignal => {
        const signal = shape(rawSignal, ["kind", "value", "evidence"]);
        return !!signal && text(signal.kind, 256) && finite(signal.value) && evidence(signal.evidence, v.tenantId as string);
      });
  });
}

export const ffmpegFrameCommands = (sandbox: CommandSandbox, timeoutMs = FRAME_TIMEOUT_MS): FrameCommandPort => ({
  async capture(inputPath, outputPath, playbackSeconds) {
    if (!Number.isFinite(playbackSeconds) || playbackSeconds < 0) return { status: "failed", reason: "invalid playback point" };
    const result = await dispatchCommand({ sandbox, command: "ffmpeg", timeoutMs,
      args: ["-y", "-i", inputPath, "-ss", String(playbackSeconds), "-frames:v", "1", outputPath] });
    if (!result.ok) {
      if (result.code === "capability_absent") return { status: "capability_absent", tool: "ffmpeg" };
      if (result.code === "timed_out") return { status: "timed_out", tool: "ffmpeg", timeoutMs: result.timeoutMs };
      return { status: "failed", reason: "frame command refused" };
    }
    return result.exitCode === 0 ? { status: "ok" } : { status: "failed", reason: "frame command failed" };
  },
});

export interface MediaFrameDeps {
  vault: VaultStore; objects: ObjectStorePort; commands: FrameCommandPort;
  workdir: string; now(): string; release: string;
}
const validPng = (bytes: Uint8Array): boolean => {
  const b = Buffer.from(bytes);
  if (b.length < 57 || b.length > MAX_FRAME_BYTES || !b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return false;
  let rowBytes = 0, height = 0, expected = 0, paletteRequired = false, palette = false, ended = false;
  const data: Uint8Array[] = [];
  for (let at = 8; at < b.length;) {
    if (at + 12 > b.length) return false;
    const length = b.readUInt32BE(at), end = at + 8 + length, kind = b.toString("ascii", at + 4, at + 8);
    if (end + 4 > b.length || crc32(b.subarray(at + 4, end)) !== b.readUInt32BE(end)) return false;
    if (at === 8 && kind !== "IHDR") return false;
    if (kind === "IHDR") {
      if (at !== 8 || length !== 13) return false;
      const width = b.readUInt32BE(at + 8), depth = b[at + 16]!, colour = b[at + 17]!;
      height = b.readUInt32BE(at + 12);
      const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[colour];
      if (!width || !height || !channels || !(colour === 0 || colour === 3 ? [1,2,4,8,16] : [8,16]).includes(depth)
        || (colour === 3 && depth === 16) || b[at + 18] !== 0 || b[at + 19] !== 0 || b[at + 20] !== 0) return false;
      // ffmpeg's fixed capture emits noninterlaced PNG. Bound inflate independently of compressed bytes.
      rowBytes = Math.ceil(width * channels * depth / 8) + 1; expected = rowBytes * height;
      if (!Number.isSafeInteger(expected) || expected > MAX_OUTPUT_BYTES) return false;
      paletteRequired = colour === 3;
    } else if (kind === "PLTE") {
      if (data.length || palette || length === 0 || length % 3 || length > 768) return false;
      palette = true;
    } else if (kind === "IDAT") {
      if (ended || (paletteRequired && !palette)) return false;
      data.push(b.subarray(at + 8, end));
    } else if (kind === "IEND") {
      if (length !== 0 || end + 4 !== b.length || !data.length) return false;
      try {
        const decoded = inflateSync(Buffer.concat(data), { maxOutputLength: expected });
        if (decoded.length !== expected) return false;
        for (let row = 0; row < height; row++) if (decoded[row * rowBytes]! > 4) return false;
        return true;
      } catch { return false; }
    } else {
      if (!/^[a-z][A-Za-z]{3}$/.test(kind)) return false;
      if (data.length) ended = true;
    }
    at = end + 4;
  }
  return false;
};
const covers = (data: TranscriptData, start: number, end: number): boolean => {
  if (!Array.isArray(data.segments) || data.segments.length > 10000) return false;
  let covered = start;
  for (const segment of [...data.segments].sort((a, b) => a.startSeconds - b.startSeconds)) {
    if (!finite(segment.startSeconds) || !finite(segment.endSeconds) || segment.endSeconds <= segment.startSeconds || !text(segment.text, 10_000_000)) return false;
    if (segment.endSeconds <= covered) continue;
    if (segment.startSeconds > covered) break;
    covered = segment.endSeconds; if (covered >= end) return true;
  }
  return false;
};

export class MediaFrameStore {
  constructor(private readonly deps: MediaFrameDeps) {}

  async capture(input: CaptureFramesInput): Promise<CaptureFramesOutput> {
    if (!isCaptureFramesInput(input)) return { status: "refused", reason: "invalid frame selection" };
    try { return await this.captureChecked(input); }
    catch { return { status: "failed", reason: "frame capture or storage unavailable" }; }
  }

  private async captureChecked(input: CaptureFramesInput): Promise<CaptureFramesOutput> {
    const { vault, objects } = this.deps;
    // Current heads have a fixed three-object read cost. Never walk an attacker-selected history.
    const bundle = await vault.readHead(input.tenantId, input.bundle.artifactId) as Artifact<MediaBundleData> | null;
    const transcript = await vault.readHead(input.tenantId, input.transcript.artifactId) as Artifact<TranscriptData> | null;
    const d = bundle?.data, td = transcript?.data, original = d?.original;
    const current = async () => await vault.headRevision(input.tenantId, input.bundle.artifactId) === input.bundle.revisionId
      && await vault.headRevision(input.tenantId, input.transcript.artifactId) === input.transcript.revisionId;
    const refuse = (): CaptureFramesOutput => ({ status: "refused", reason: "frame source or transcript evidence is unavailable or invalid" });
    if (!bundle || !sameRef(bundle, input.bundle) || bundle.kind !== "MediaBundle" || bundle.state === "failed" || !d || d.failure || !original
      || original.probe !== "ok" || !finite(original.durationSeconds) || original.durationSeconds <= 0
      || !Number.isSafeInteger(original.byteSize) || original.byteSize <= 0 || original.byteSize > MAX_SOURCE_BYTES
      || !/^[a-f0-9]{64}$/.test(original.sha256)
      || original.objectKey !== `media-bytes/${encodeURIComponent(input.tenantId)}/${original.sha256}`
      || !transcript || !sameRef(transcript, input.transcript) || transcript.kind !== "Transcript" || transcript.state !== "complete" || !td || td.status !== "complete"
      || td.gaps.length !== 0 || td.completeness.missing.length !== 0 || !text(td.text, 10_000_000)
      || d.courseKey !== td.courseKey || d.itemId !== td.itemId || d.contentId !== td.contentId
      || !transcript.inputRefs.some(ref => sameRef(ref, input.bundle)) || !await current()) return refuse();
    const ids = new Set<string>(), referenced = new Map<string, Artifact<unknown>>([
      [refKey(input.bundle), bundle], [refKey(input.transcript), transcript],
    ]);
    for (const selected of input.selected) {
      const c = selected.candidate, anchor = c.transcriptRef.anchor;
      if (ids.has(c.id) || c.startSeconds < 0 || c.endSeconds <= c.startSeconds || c.endSeconds > original.durationSeconds
        || selected.playbackSeconds < c.startSeconds || selected.playbackSeconds >= c.endSeconds
        || !sameRef(c.transcriptRef, input.transcript) || anchor.kind !== "time" || anchor.startSeconds > c.startSeconds
        || anchor.endSeconds < c.endSeconds || anchor.endSeconds > original.durationSeconds || !covers(td, anchor.startSeconds, anchor.endSeconds)) return refuse();
      ids.add(c.id);
      for (const signal of c.signals) {
        const ref = signal.evidence, key = refKey(ref);
        let artifact = referenced.get(key);
        if (!artifact) {
          if (referenced.size >= MAX_EVIDENCE_READS) return refuse();
          artifact = await vault.readHead(input.tenantId, ref.artifactId) ?? undefined;
          if (!artifact || !sameRef(artifact, ref) || artifact.courseKey !== d.courseKey) return refuse();
          referenced.set(key, artifact);
        }
        const a = ref.anchor, signalData = fields(artifact.data);
        if (a.kind === "time" && !(artifact.kind === "Transcript" ? covers(artifact.data as TranscriptData, a.startSeconds, a.endSeconds)
          : artifact.kind === "MediaBundle" && finite((artifact.data as MediaBundleData).original?.durationSeconds)
            && a.endSeconds <= (artifact.data as MediaBundleData).original!.durationSeconds!)) return refuse();
        if (a.kind === "span" && (typeof signalData?.text !== "string" || a.end > signalData.text.length)) return refuse();
        if (a.kind === "page") return refuse(); // No page-count contract is available in this video stage.
      }
    }
    // Verify source bytes before considering a cache hit; a saved result cannot revive a lost source.
    const source = await objects.get(original.objectKey);
    if (!source || source.body.length !== original.byteSize || sha(source.body) !== original.sha256) return refuse();
    const selectionKey = await hashValue([input.bundle, input.transcript, input.selected, "media-highlights.capture/v1"]);
    const artifactId = `highlight-set/${d.courseKey}/${d.itemId}/${selectionKey}`;
    const cached = await vault.readHead(input.tenantId, artifactId);
    if (cached?.kind === "HighlightSet" && cached.state === "complete") {
      const data = cached.data as HighlightSetData;
      if (data.selectionKey !== selectionKey || data.originalSha256 !== original.sha256 || data.frames.length !== input.selected.length
        || !sameRef(data.bundle, input.bundle) || !sameRef(data.transcript, input.transcript)
        || data.itemId !== d.itemId || data.courseKey !== d.courseKey || data.contentId !== d.contentId) return refuse();
      let bytes = 0;
      for (const [index, frame] of data.frames.entries()) {
        const selected = input.selected[index]!;
        if (frame.candidateId !== selected.candidate.id || frame.playbackSeconds !== selected.playbackSeconds
          || JSON.stringify(frame.transcriptRef) !== JSON.stringify(selected.candidate.transcriptRef)
          || frame.selectionReason !== selected.selectionReason || !/^[a-f0-9]{64}$/.test(frame.sha256)
          || frame.objectKey !== `media-bytes/${encodeURIComponent(input.tenantId)}/${frame.sha256}`
          || !Number.isSafeInteger(frame.byteSize) || frame.byteSize <= 0 || frame.byteSize > MAX_FRAME_BYTES) return refuse();
        bytes += frame.byteSize; if (bytes > MAX_OUTPUT_BYTES) return refuse();
        const image = await objects.get(frame.objectKey);
        if (!image || image.body.length !== frame.byteSize || sha(image.body) !== frame.sha256 || !validPng(image.body)) return refuse();
      }
      return await current() ? { status: "captured", highlights: artifactRef(cached), detail: data } : refuse();
    }
    const scratch = await mkdtemp(join(this.deps.workdir, "u42-capture-"));
    try {
      const inputPath = join(scratch, "original.bin"); await writeFile(inputPath, source.body);
      const frames: HighlightFrame[] = []; let outputBytes = 0;
      for (const [index, selected] of input.selected.entries()) {
        const outputPath = join(scratch, `frame-${index}.png`);
        const result = await this.deps.commands.capture(inputPath, outputPath, selected.playbackSeconds);
        if (result.status === "capability_absent") return { status: "capability_absent", tool: "ffmpeg" };
        if (result.status === "timed_out") return { status: "timed_out", tool: "ffmpeg", timeoutMs: result.timeoutMs };
        if (result.status !== "ok") return { status: "failed", reason: "frame command failed" };
        const size = (await stat(outputPath).catch(() => null))?.size ?? 0;
        outputBytes += size;
        if (size <= 0 || size > MAX_FRAME_BYTES || outputBytes > MAX_OUTPUT_BYTES) return { status: "failed", reason: "frame output exceeds capture budget or is missing" };
        const bytes = await readFile(outputPath);
        if (!validPng(bytes)) return { status: "failed", reason: "frame output is not a PNG image" };
        const hash = sha(bytes), objectKey = `media-bytes/${encodeURIComponent(input.tenantId)}/${hash}`;
        if (!await objects.putIfMatch(objectKey, bytes, null)) {
          const existing = await objects.get(objectKey);
          if (!existing || sha(existing.body) !== hash) return { status: "failed", reason: "stored frame integrity mismatch" };
        }
        frames.push({ candidateId: selected.candidate.id, playbackSeconds: selected.playbackSeconds,
          transcriptRef: selected.candidate.transcriptRef, selectionReason: selected.selectionReason,
          objectKey, sha256: hash, byteSize: bytes.length });
      }
      if (!await current()) return refuse();
      const detail: HighlightSetData = { itemId: d.itemId, courseKey: d.courseKey, contentId: d.contentId,
        bundle: artifactRef(input.bundle), transcript: artifactRef(input.transcript), originalSha256: original.sha256, selectionKey, frames };
      const published = await publishRevision(vault, { schemaVersion: "1", tenantId: input.tenantId, artifactId,
        kind: "HighlightSet", courseKey: d.courseKey, ...(bundle.weekKey ? { weekKey: bundle.weekKey } : {}),
        provenance: { state: "derived", method: "fixed-command selected playback frame capture (F3-R7)" }, state: "complete",
        producer: { pluginId: manifest.id, version: manifest.version, runId: input.runId, release: this.deps.release },
        inputRefs: [artifactRef(input.bundle), artifactRef(input.transcript)], evidenceRefs: frames.map(f => f.transcriptRef), data: detail }, this.deps.now);
      return await current() ? { status: "captured", highlights: published.ref, detail } : refuse();
    } finally { await rm(scratch, { recursive: true, force: true }); }
  }
}

const manifest: PluginManifest = { id: "media-highlights", version: "0.1.0", contractVersion: "1",
  inputs: ["MediaBundle", "Transcript"], outputs: ["HighlightSet"], capabilities: ["read-source", "write-internal"],
  stages: { capture: { kind: "code" } } };
export function captureFramesAction(store: MediaFrameStore): ActionRegistration<CaptureFramesInput, CaptureFramesOutput> {
  return { id: "media-highlights.capture", manifest, capabilities: manifest.capabilities, validateInput: isCaptureFramesInput,
    inputTenant: input => input.tenantId, inputUser: input => input.userId, execute: input => store.capture(input) };
}
