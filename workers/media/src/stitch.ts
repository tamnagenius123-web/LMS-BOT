import { artifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { Artifact, ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { MediaBundleData } from "../../../packages/contracts/src/media.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type {
  ChunkTranscriptData, StitchTranscriptInput, StitchTranscriptOutput,
  TranscriptData, TranscriptGap, TranscriptSegment,
} from "../../../packages/contracts/src/speech.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import type { VaultStore } from "../../../packages/vault/src/vault-store.js";

// Transcript stitching and timestamp index (F3, unit U39): the media
// chain's fifth unit. The bundle's chunk transcripts (U38) are joined
// under the measured assembly rule (F3-R6): chunk texts verbatim, in
// chunk order, separated by a blank line, with relative word times
// converted to lecture offsets. Chunks are 600-second hard cuts with
// 0-second overlap (F3-R5), so there is no overlap-dedup logic here.
// The stitch transforms nothing but timestamps — no summarizing, no
// correcting, no rewriting — and the raw chunk results stay in their
// own artifacts, referenced by exact revision from the transcript.
//
// Completeness is the spec's negative case made structural: a chunk
// whose stored result does not match its exact chunk revision (never
// dispatched, failed, or superseded), or whose text is empty (an empty
// chunk aborts final assembly, F3-R6), is a gap. The transcript then
// stays `partial`, the gap's lecture range is named in the index, and
// no text is fabricated for it. Usage sums over the chunks present;
// while any chunk is missing the total is unknown — null, never zero.

export interface MediaStitchDeps {
  vault: VaultStore;
  now(): string; release: string;
}

const transcriptArtifactId = (d: MediaBundleData): string =>
  `transcript/${d.courseKey}/${d.itemId}`;
const resultArtifactId = (d: MediaBundleData, index: number): string =>
  `chunk-transcript/${d.courseKey}/${d.itemId}/${index}`;
const sameRef = (a: ArtifactRef, b: ArtifactRef): boolean =>
  a.tenantId === b.tenantId && a.artifactId === b.artifactId && a.revisionId === b.revisionId;

export class MediaStitchStore {
  constructor(private readonly deps: MediaStitchDeps) {}

  async stitch(input: StitchTranscriptInput): Promise<StitchTranscriptOutput> {
    const stored = await this.deps.vault.readRevision(input.bundle) as Artifact<MediaBundleData> | null;
    if (!stored) throw new Error(`referenced bundle artifact not found: ${input.bundle.artifactId}/${input.bundle.revisionId}`);
    if (stored.tenantId !== input.tenantId) throw new Error("referenced bundle artifact belongs to another tenant");
    const detail = stored.data;
    if (!detail.audio)
      return { status: "refused",
        reason: `bundle has no extracted audio${detail.failure ? `: ${detail.failure}` : ""} — only a U37 bundle with stored chunks has transcripts to stitch` };
    if (detail.audio.chunks.length === 0)
      return { status: "refused",
        reason: "bundle audio has no stored chunks — its duration was never measured, so there are no chunk transcripts to stitch" };
    const segments: TranscriptSegment[] = [];
    const gaps: TranscriptGap[] = [];
    const inputRefs: ArtifactRef[] = [artifactRef(input.bundle)];
    let accountedUSD = 0;
    const chunks = [...detail.audio.chunks].sort((a, b) => a.index - b.index);
    for (const chunkRef of chunks) {
      const range = { index: chunkRef.index, chunk: chunkRef.chunk,
        startSeconds: chunkRef.startSeconds, endSeconds: chunkRef.endSeconds };
      // The same resume rule as U38: a stored result counts only when it
      // is bound to this exact chunk revision. Anything else is a gap.
      const head = await this.deps.vault.readHeadEntry(input.tenantId, resultArtifactId(detail, chunkRef.index));
      if (!head || head.artifact.kind !== "ChunkTranscript"
        || !head.artifact.inputRefs.some(ref => sameRef(ref, chunkRef.chunk))) {
        gaps.push({ ...range, reason: "no stored chunk transcript for this chunk revision" });
        continue;
      }
      const data = head.artifact.data as ChunkTranscriptData;
      if (data.text.trim().length === 0) {
        gaps.push({ ...range,
          reason: "stored chunk transcript is empty — a complete transcript cannot be assembled over an empty chunk (F3-R6)" });
        continue;
      }
      const result = artifactRef(head.artifact);
      segments.push({ ...range, result, text: data.text,
        words: data.words.map(word => ({ ...word,
          start: word.start + chunkRef.startSeconds, end: word.end + chunkRef.startSeconds })),
        accountedUSD: data.accountedUSD });
      inputRefs.push(result);
      accountedUSD += data.accountedUSD;
    }
    const status = gaps.length === 0 ? "complete" : "partial";
    const data: TranscriptData = { itemId: detail.itemId, courseKey: detail.courseKey,
      contentId: detail.contentId, status,
      text: segments.map(segment => segment.text).join("\n\n"),
      segments, gaps, accountedUSD: gaps.length === 0 ? accountedUSD : null,
      completeness: { expected: chunks.length, present: segments.map(segment => segment.index),
        missing: gaps.map(gap => gap.index) },
      occurrence: null, wordTimeFlags: [] };
    const ref = await this.publish(input, stored, data, inputRefs);
    return { status, transcript: ref, detail: data };
  }

  // Same publication rules as U35–U38: revisionId is the content hash, so
  // re-stitching an unchanged chunk set is a no-op returning the
  // committed ref, and a changed outcome advances the head on the chain.
  private async publish(input: StitchTranscriptInput, bundle: Artifact<MediaBundleData>,
    data: TranscriptData, inputRefs: readonly ArtifactRef[]): Promise<ArtifactRef> {
    const contentHash = await hashValue(data);
    const ref: ArtifactRef = { tenantId: input.tenantId,
      artifactId: transcriptArtifactId(bundle.data), revisionId: contentHash };
    const head = await this.deps.vault.readHeadEntry(input.tenantId, ref.artifactId);
    if (head?.artifact.revisionId === contentHash) return ref;
    const artifact: Artifact<unknown> = { schemaVersion: "1", ...ref, kind: "Transcript",
      courseKey: bundle.data.courseKey, ...(bundle.weekKey ? { weekKey: bundle.weekKey } : {}),
      observedAt: this.deps.now(), contentHash,
      provenance: { state: "derived", method: "transcript stitching and timestamp index (F3-R6)" },
      state: data.status,
      producer: { pluginId: "media-stitch", version: "0.1.0", runId: input.runId, release: this.deps.release },
      inputRefs, evidenceRefs: [], data };
    try { await this.deps.vault.putArtifact(artifact); }
    catch { /* the revision is already stored (an earlier attempt stopped after the write); commitHead decides */ }
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await this.deps.vault.readHeadEntry(input.tenantId, ref.artifactId);
      if (current?.artifact.revisionId === contentHash) return ref;
      const result = await this.deps.vault.commitHead(ref, current?.artifact.revisionId ?? null);
      if (result.status !== "conflict") return result.ref;
    }
    throw new Error(`transcript publish conflict: ${ref.artifactId}`);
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
export function isStitchTranscriptInput(value: unknown): value is StitchTranscriptInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "runId", "bundle"]));
  return !!input && text(input.tenantId) && text(input.userId) && text(input.runId)
    && isOwnRef(input.bundle, input.tenantId);
}

const manifest: PluginManifest = {
  id: "media-stitch", version: "0.1.0", contractVersion: "1",
  inputs: ["MediaBundle", "ChunkTranscript"], outputs: ["Transcript"],
  capabilities: ["read-source", "write-internal"],
  stages: { stitch: { kind: "code" } },
};
export function stitchTranscriptAction(store: MediaStitchStore): ActionRegistration<StitchTranscriptInput, StitchTranscriptOutput> {
  return { id: "media-stitch.stitch", manifest, capabilities: manifest.capabilities,
    validateInput: isStitchTranscriptInput, inputTenant: input => input.tenantId, inputUser: input => input.userId,
    execute: input => store.stitch(input) };
}
