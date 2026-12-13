import { artifactRef, sameTenantRef } from "../../../packages/contracts/src/artifacts.js";
import type { Artifact, ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { RawItem } from "../../../packages/contracts/src/collection.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { MediaAudioChunkRef, MediaBundleData } from "../../../packages/contracts/src/media.js";
import type { PluginManifest } from "../../../packages/contracts/src/plugin.js";
import type {
  ChunkTranscriptData, StitchTranscriptInput, StitchTranscriptOutput,
  TranscriptData, TranscriptGap, TranscriptOccurrence, TranscriptSegment, TranscriptWord, TranscriptWordTimeFlag,
} from "../../../packages/contracts/src/speech.js";
import { hashValue, revisionIdOf } from "../../../packages/core/src/collection.js";
import { RevisionStoredError, type VaultStore } from "../../../packages/vault/src/vault-store.js";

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

// The kinds a bundle's revision lineage passes through on the way back
// to the collected item (U35 resolution → U36 prepare → U36/U37 bundle).
const LINEAGE_KINDS: ReadonlySet<string> = new Set(["MediaBundle", "DownloadPrepare", "VideoResolution"]);
const MAX_LINEAGE_HOPS = 16;

// One chunk's words as index entries. Times: a provider time is trusted
// only inside its chunk's [0, length] and in start order. A word that
// straddles a chunk edge is clamped to it; a word wholly outside, with an
// unreadable or inverted time, or starting before the word ahead of it is
// left out of the index. Both are counted — nothing is rewritten without
// trace. Spans: words are matched against the chunk text in order
// (skipping whitespace, then punctuation); the first word that does not
// line up ends span assignment for the chunk rather than guessing.
function indexWords(words: ChunkTranscriptData["words"], text: string, textOffset: number,
  startSeconds: number, endSeconds: number): { words: TranscriptWord[]; clamped: number; rejected: number } {
  const length = endSeconds - startSeconds;
  const out: TranscriptWord[] = [];
  let cursor = 0, aligned = true, lastStart = 0, clamped = 0, rejected = 0;
  for (const word of words) {
    let span: TranscriptWord["span"];
    const token = word.text.trim();
    if (aligned && token.length > 0) {
      let at = cursor + (/^\s*/.exec(text.slice(cursor))?.[0].length ?? 0);
      if (!text.startsWith(token, at)) at = cursor + (/^[\s\p{P}\p{S}]*/u.exec(text.slice(cursor))?.[0].length ?? 0);
      if (text.startsWith(token, at)) {
        span = { start: textOffset + at, end: textOffset + at + token.length };
        cursor = at + token.length;
      } else aligned = false;
    } else aligned = false;
    if (!Number.isFinite(word.start) || !Number.isFinite(word.end) || word.end < word.start
      || word.start >= length || word.end < 0) { rejected++; continue; }
    const start = Math.max(0, word.start), end = Math.min(length, word.end);
    if (start < lastStart) { rejected++; continue; }
    if (start !== word.start || end !== word.end) clamped++;
    lastStart = start;
    out.push({ ...word, start: start + startSeconds, end: end + startSeconds, ...(span ? { span } : {}) });
  }
  return { words: out, clamped, rejected };
}

// Rolling recording stitch (BE05 follow-up to issue #972). A phone
// recording is transcribed in rolling windows (VX04: 30-second windows
// with a 2-second overlap), so unlike F3-R5's hard cuts the same speech
// can appear at the end of one window and the start of the next. The
// assembly is otherwise U39's: each window's verbatim text, in window
// order, joined by a blank line (F3-R6), with words placed at recording
// offsets through indexWords. The overlap is split at its midpoint and
// each window keeps only the words that start in its own share. Text is
// cut only at a word whose character span indexWords aligned, so nothing
// is rewritten, only trimmed. Where a cut cannot be proven safe (a word
// did not align, a provider time was rejected, or untimed text remains),
// the window's text is kept whole and the seam is listed in
// `untrimmedSeams`, never guessed. A missing or empty window is a gap: the
// transcript is then partial and its cost unknown (null), as in U39.

export interface RollingStitchWindow { index: number; offsetSeconds: number; durationSeconds: number; overlapSeconds: number }
export interface RollingStitchFragment {
  index: number; transcript: ArtifactRef; text: string; words: ChunkTranscriptData["words"]; accountedUSD: number;
}
export interface RollingStitchSegment {
  index: number; transcript: ArtifactRef; startSeconds: number; endSeconds: number; text: string; words: TranscriptWord[];
}
export interface RollingStitch {
  status: "complete" | "partial";
  text: string;
  segments: RollingStitchSegment[];
  gaps: { index: number; startSeconds: number; endSeconds: number; reason: string }[];
  completeness: { expected: number; present: number[]; missing: number[] };
  // Seam k lies between window k-1 and window k. A listed seam kept duplicated overlap text verbatim.
  untrimmedSeams: number[];
  wordTimeFlags: TranscriptWordTimeFlag[];
  accountedUSD: number | null;
}

export function stitchRollingFragments(windows: readonly RollingStitchWindow[],
  fragments: readonly RollingStitchFragment[]): RollingStitch {
  const ordered = [...windows].sort((a, b) => a.index - b.index);
  ordered.forEach((w, i) => {
    if (w.index !== i || !(w.durationSeconds > 0) || w.overlapSeconds < 0 || w.overlapSeconds >= w.durationSeconds
      || (i > 0 && Math.abs(w.offsetSeconds - (ordered[i - 1]!.offsetSeconds + ordered[i - 1]!.durationSeconds
        - ordered[i - 1]!.overlapSeconds)) > 1e-9)) throw new Error("rolling windows are not contiguous");
  });
  const byIndex = new Map<number, RollingStitchFragment>();
  for (const f of fragments) {
    if (byIndex.has(f.index)) throw new Error("a rolling window has two fragments");
    byIndex.set(f.index, f);
  }
  const usable = (i: number) => (byIndex.get(i)?.text.trim().length ?? 0) > 0;
  const segments: RollingStitchSegment[] = [], gaps: RollingStitch["gaps"] = [];
  const untrimmed = new Set<number>(), wordTimeFlags: TranscriptWordTimeFlag[] = [];
  let textOffset = 0, accountedUSD = 0;
  for (const [i, w] of ordered.entries()) {
    const end = w.offsetSeconds + w.durationSeconds, fragment = byIndex.get(w.index);
    if (!fragment || !usable(w.index)) {
      gaps.push({ index: w.index, startSeconds: w.offsetSeconds, endSeconds: end,
        reason: fragment ? "stored window transcript is empty" : "no stored transcript for this window" });
      continue;
    }
    const text = fragment.text;
    const indexed = indexWords(fragment.words, text, 0, w.offsetSeconds, end);
    if (indexed.clamped + indexed.rejected > 0)
      wordTimeFlags.push({ index: w.index, clamped: indexed.clamped, rejected: indexed.rejected });
    // Untimed text is only ruled out when every word aligned and nothing but punctuation follows the last one.
    const lastSpan = indexed.words.at(-1)?.span;
    const covered = indexed.rejected === 0 && indexed.words.length === fragment.words.length
      && indexed.words.every(word => word.span) && /^[\s\p{P}\p{S}]*$/u.test(text.slice(lastSpan?.end ?? 0));
    // A window shares an overlap only with a usable neighbour; next to a gap it keeps the whole range.
    const ownStart = i > 0 && usable(w.index - 1) ? w.offsetSeconds + ordered[i - 1]!.overlapSeconds / 2 : w.offsetSeconds;
    const ownEnd = i + 1 < ordered.length && usable(w.index + 1) ? end - w.overlapSeconds / 2 : end;
    const cutAt = (seconds: number): number | null => {
      const first = indexed.words.find(word => word.start >= seconds);
      if (first?.span) return first.span.start;
      return !first && covered ? text.length : null;
    };
    let from = 0, to = text.length;
    if (ownStart > w.offsetSeconds) {
      const cut = cutAt(ownStart);
      if (cut === null) untrimmed.add(w.index); else from = cut;
    }
    if (ownEnd < end) {
      const cut = cutAt(ownEnd);
      if (cut === null) untrimmed.add(w.index + 1); else to = cut;
    }
    const kept = text.slice(from, Math.max(from, to)).trim();
    const lead = text.slice(from).length - text.slice(from).trimStart().length;
    const words = indexed.words
      .filter(word => word.start >= ownStart && word.start < ownEnd)
      .map(({ span, ...word }) => span && span.start >= from + lead && span.end <= from + lead + kept.length
        ? { ...word, span: { start: span.start - from - lead + textOffset, end: span.end - from - lead + textOffset } } : word);
    segments.push({ index: w.index, transcript: fragment.transcript, startSeconds: ownStart, endSeconds: ownEnd, text: kept, words });
    if (kept.length > 0) textOffset += kept.length + 2; // the blank line between segments (F3-R6)
    accountedUSD += fragment.accountedUSD;
  }
  return { status: gaps.length === 0 ? "complete" : "partial",
    text: segments.map(segment => segment.text).filter(t => t.length > 0).join("\n\n"), segments, gaps,
    completeness: { expected: ordered.length, present: segments.map(s => s.index), missing: gaps.map(g => g.index) },
    untrimmedSeams: [...untrimmed].sort((a, b) => a - b), wordTimeFlags,
    accountedUSD: gaps.length === 0 ? accountedUSD : null };
}

export class MediaStitchStore {
  constructor(private readonly deps: MediaStitchDeps) {}

  async stitch(input: StitchTranscriptInput): Promise<StitchTranscriptOutput> {
    const stored = await this.deps.vault.readRevision(input.bundle) as Artifact<MediaBundleData> | null;
    if (!stored) throw new Error(`referenced bundle artifact not found: ${input.bundle.artifactId}/${input.bundle.revisionId}`);
    if (stored.tenantId !== input.tenantId) throw new Error("referenced bundle artifact belongs to another tenant");
    if (stored.kind !== "MediaBundle") return { status: "refused", reason: "source is not a media bundle" };
    const detail = stored.data;
    if (!detail.audio)
      return { status: "refused",
        reason: `bundle has no extracted audio${detail.failure ? `: ${detail.failure}` : ""} — only a U37 bundle with stored chunks has transcripts to stitch` };
    if (detail.audio.chunks.length === 0)
      return { status: "refused",
        reason: "bundle audio has no stored chunks — its duration was never measured, so there are no chunk transcripts to stitch" };
    const chunks = [...detail.audio.chunks].sort((a, b) => a.index - b.index);
    // The index is laid over the chunk ranges, so they must themselves be
    // readable and in order before any word is placed inside them.
    let covered = 0;
    for (const chunk of chunks) {
      if (!sameTenantRef(chunk.chunk, stored.tenantId)) return { status: "refused", reason: "invalid audio chunk reference" };
      if (!Number.isFinite(chunk.startSeconds) || !Number.isFinite(chunk.endSeconds)
        || chunk.startSeconds < covered || chunk.endSeconds <= chunk.startSeconds)
        return { status: "refused",
          reason: `bundle chunk ranges are not monotonic at chunk ${chunk.index} — no timestamp index can be built over them` };
      covered = chunk.endSeconds;
    }
    const head = await this.deps.vault.readHead(stored.tenantId, transcriptArtifactId(detail));
    const snapshot = await this.snapshot(stored, chunks);
    if (!snapshot) return { status: "refused", reason: "bundle is no longer current" };
    if (head?.kind === "Transcript" && head.producer.pluginId === manifest.id && head.state === "complete") {
      const cached = head.data as TranscriptData;
      if (cached.status === "complete" && cached.stitchCacheKey === snapshot.key
        && await this.deps.vault.headRevision(stored.tenantId, head.artifactId) === head.revisionId)
        return { status: "complete", transcript: artifactRef(head), detail: cached };
    }
    const segments: TranscriptSegment[] = [];
    const wordTimeFlags: TranscriptWordTimeFlag[] = [];
    let textOffset = 0;
    const gaps: TranscriptGap[] = [];
    const inputRefs: ArtifactRef[] = [artifactRef(input.bundle)];
    let accountedUSD = 0;
    for (const [i, chunkRef] of chunks.entries()) {
      const range = { index: chunkRef.index, chunk: chunkRef.chunk,
        startSeconds: chunkRef.startSeconds, endSeconds: chunkRef.endSeconds };
      // The same resume rule as U38: a stored result counts only when it
      // is bound to this exact chunk revision. Anything else is a gap.
      const resultRef = snapshot.results[i];
      const resultArtifact = resultRef ? await this.deps.vault.readRevision(resultRef) : null;
      if (!resultArtifact || resultArtifact.kind !== "ChunkTranscript"
        || !resultArtifact.inputRefs.some(ref => sameRef(ref, chunkRef.chunk))) {
        gaps.push({ ...range, reason: "no stored chunk transcript for this chunk revision" });
        continue;
      }
      const data = resultArtifact.data as ChunkTranscriptData;
      if (data.text.trim().length === 0) {
        gaps.push({ ...range,
          reason: "stored chunk transcript is empty — a complete transcript cannot be assembled over an empty chunk (F3-R6)" });
        continue;
      }
      const result = artifactRef(resultArtifact);
      const indexed = indexWords(data.words, data.text, textOffset, chunkRef.startSeconds, chunkRef.endSeconds);
      if (indexed.clamped + indexed.rejected > 0)
        wordTimeFlags.push({ index: chunkRef.index, clamped: indexed.clamped, rejected: indexed.rejected });
      segments.push({ ...range, result, text: data.text, words: indexed.words, accountedUSD: data.accountedUSD });
      textOffset += data.text.length + 2; // the blank line between chunks (F3-R6)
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
      occurrence: snapshot.occurrence, wordTimeFlags,
      ...(status === "complete" ? { stitchCacheKey: snapshot.key } : {}) };
    const vault = this.deps.vault;
    const parent = head?.revisionId ?? null;
    const contentHash = await hashValue(data);
    if (head?.contentHash === contentHash) {
      if ((await this.snapshot(stored, chunks))?.key !== snapshot.key)
        return { status: "refused", reason: "stitch inputs changed during assembly" };
      return { status, transcript: artifactRef(head), detail: data };
    }
    const ref = { tenantId: stored.tenantId, artifactId: transcriptArtifactId(detail),
      revisionId: await revisionIdOf(parent, contentHash) };
    await this.storeRevision(input, stored, data, inputRefs, ref, contentHash);
    if ((await this.snapshot(stored, chunks))?.key !== snapshot.key)
      return { status: "refused", reason: "stitch inputs changed during assembly" };
    const committed = await vault.commitHead(ref, parent);
    if (committed.status === "conflict") return { status: "refused", reason: "another stitch updated the transcript" };
    if ((await this.snapshot(stored, chunks))?.key !== snapshot.key) {
      // The vault cannot commit across source and transcript heads atomically. Fence this
      // exact publication with an empty partial result; a later winner keeps its head.
      const reason = "stitch inputs changed during publication";
      const pending: TranscriptData = { itemId: detail.itemId, courseKey: detail.courseKey, contentId: detail.contentId,
        status: "partial", text: "", segments: [], gaps: chunks.map(({ index, chunk, startSeconds, endSeconds }) =>
          ({ index, chunk, startSeconds, endSeconds, reason })), accountedUSD: null,
        completeness: { expected: chunks.length, present: [], missing: chunks.map(c => c.index) },
        occurrence: null, wordTimeFlags: [] };
      const hash = await hashValue(pending);
      const fence = { ...ref, revisionId: await revisionIdOf(ref.revisionId, hash) };
      await this.storeRevision(input, stored, pending, [artifactRef(stored)], fence, hash);
      await vault.commitHead(fence, ref.revisionId);
      return { status: "refused", reason };
    }
    return { status, transcript: ref, detail: data };
  }

  private async snapshot(bundle: Artifact<MediaBundleData>, chunks: readonly MediaAudioChunkRef[]) {
    const { vault } = this.deps;
    const tenant = bundle.tenantId;
    const results = await Promise.all(chunks.map(async ({ chunk, index }) => {
      const artifactId = resultArtifactId(bundle.data, index);
      const [audio, revisionId] = await Promise.all([
        vault.headRevision(tenant, chunk.artifactId), vault.headRevision(tenant, artifactId),
      ]);
      return audio === chunk.revisionId && revisionId ? { tenantId: tenant, artifactId, revisionId } : null;
    }));
    const occurrence = await this.occurrenceOf(bundle);
    if (await vault.headRevision(tenant, bundle.artifactId) !== bundle.revisionId) return null;
    const key = await hashValue([artifactRef(bundle), results, occurrence, "media-stitch.stitch",
      manifest.version, "verbatim-lecture-offsets-v1", "F3-R5-R6/v1"]);
    return { key, results, occurrence };
  }

  // When the lecture occurred: the collected item's own recorded
  // occurrence time, reached by walking the bundle's lineage (each stage
  // names its parent revision first in inputRefs) back to the RawItem.
  // Nothing else is accepted — the pipeline's other times (observedAt on
  // every stage, the item's modifiedAt) say when something was processed
  // or edited, not when the lecture was given. A broken lineage, another
  // item, or an item with no recorded occurrence yields null.
  private async occurrenceOf(bundle: Artifact<MediaBundleData>): Promise<TranscriptOccurrence | null> {
    let cursor: Artifact<unknown> = bundle;
    for (let hop = 0; hop < MAX_LINEAGE_HOPS; hop++) {
      const parent = cursor.inputRefs[0];
      if (!parent || parent.tenantId !== bundle.tenantId) return null;
      const next = await this.deps.vault.readRevision(parent);
      if (!next || next.tenantId !== bundle.tenantId) return null;
      if (next.kind === "RawItem") {
        const occurredAt = next.sourceOccurredAt;
        if ((next.data as RawItem).itemId !== bundle.data.itemId || !occurredAt
          || !Number.isFinite(Date.parse(occurredAt))) return null;
        if (await this.deps.vault.headRevision(bundle.tenantId, next.artifactId) !== next.revisionId) return null;
        return { occurredAt, basis: "item-source-occurred-at", item: artifactRef(next) };
      }
      if (!LINEAGE_KINDS.has(next.kind)) return null;
      cursor = next;
    }
    return null;
  }

  private async storeRevision(input: StitchTranscriptInput, bundle: Artifact<MediaBundleData>,
    data: TranscriptData, inputRefs: readonly ArtifactRef[], ref: ArtifactRef, contentHash: string): Promise<void> {
    const artifact: Artifact<unknown> = { schemaVersion: "1", ...ref, kind: "Transcript",
      courseKey: bundle.data.courseKey, ...(bundle.weekKey ? { weekKey: bundle.weekKey } : {}),
      observedAt: this.deps.now(),
      ...(data.occurrence ? { sourceOccurredAt: data.occurrence.occurredAt } : {}), contentHash,
      provenance: { state: "derived", method: "transcript stitching and timestamp index (F3-R6)" },
      state: data.status,
      producer: { pluginId: manifest.id, version: manifest.version, runId: input.runId, release: this.deps.release },
      inputRefs, evidenceRefs: [], data };
    try { await this.deps.vault.putArtifact(artifact); }
    catch (error) {
      if (!(error instanceof RevisionStoredError) || error.storedContentHash !== contentHash) throw error;
    }
  }
}

const fields = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const hasShape = (value: unknown, keys: ReadonlySet<string>): Record<string, unknown> | null => {
  const input = fields(value);
  return input && Object.keys(input).every(key => keys.has(key)) ? input : null;
};
export function isStitchTranscriptInput(value: unknown): value is StitchTranscriptInput {
  const input = hasShape(value, new Set(["tenantId", "userId", "runId", "bundle"]));
  return !!input && text(input.tenantId) && text(input.userId) && text(input.runId)
    && sameTenantRef(input.bundle, input.tenantId);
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
