import { z } from "zod";
import { artifactRef, refKey, type Artifact, type ArtifactRef, type EvidenceRef } from "../../../packages/contracts/src/artifacts.js";
import type { CollectionSnapshot, CourseResult, CourseTarget, RawItem } from "../../../packages/contracts/src/collection.js";
import type { DateCandidate, NoticeDateDigestData } from "../../../packages/contracts/src/digest.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { CompareLectureNoticesInput, CompareLectureNoticesOutput, LectureComparisonData,
  LectureComparisonEntry, LectureComparisonPendingReason, UnresolvedNoticeDate } from "../../../packages/contracts/src/lecture-notice-action.js";
import { compareLectureNotices, type NoticeDateCandidate } from "../../../packages/contracts/src/lecture-notice-comparison.js";
import type { TranscriptData } from "../../../packages/contracts/src/speech.js";
import { timetableCourseKeySchema } from "../../../packages/contracts/src/timetable.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { collectionNamespace } from "../../../packages/vault/src/collection-store.js";
import { readCurrentCollection } from "../../../packages/vault/src/current-collection.js";
import { ObservedNotebookOriginals } from "../../../packages/vault/src/learner-memory/notebook-originals.js";
import type { ObjectStorePort, StoredObject } from "../../../packages/vault/src/object-store.js";
import { RevisionStoredError, VaultStore } from "../../../packages/vault/src/vault-store.js";
import { NoticeDigestStore } from "./notice-digest.js";

type Owner = { tenantId: string; userId: string };
interface Deps { objects: ObjectStorePort; vault: VaultStore; now(): string; release: string; authorize?(): Promise<void> }
const reference = z.strictObject({ tenantId: z.string().min(1).max(256), artifactId: z.string().min(1).max(2048), revisionId: z.string().min(1).max(256) });
const inputSchema = z.strictObject({ tenantId: z.string().min(1).max(256), userId: z.string().min(1).max(256),
  runId: z.string().min(1).max(256), courseKey: timetableCourseKeySchema, snapshot: reference, transcript: reference })
  .refine(value => value.snapshot.tenantId === value.tenantId && value.transcript.tenantId === value.tenantId);
const identity = z.object({ itemId: z.string().min(1), courseKey: timetableCourseKeySchema, contentId: z.string().min(1) });
const position = z.number().int().nonnegative(), range = z.object({ index: position, startSeconds: z.number().finite().nonnegative(), endSeconds: z.number().finite().positive() });
const segment = range.extend({ chunk: reference, result: reference, text: z.string().min(1).max(200_000),
  words: z.array(z.object({ text: z.string(), start: z.number().finite(), end: z.number().finite(), span: z.object({ start: position, end: position }).optional() })).max(30_000) });
const transcriptSchema = identity.extend({ status: z.enum(["complete", "partial"]), text: z.string().max(200_000),
  segments: z.array(segment).max(128), gaps: z.array(range.extend({ chunk: reference })).max(128),
  completeness: z.object({ expected: position.max(128), present: z.array(position).max(128), missing: z.array(position).max(128) }) });
const bundleSchema = identity.extend({ failure: z.null(), original: z.object({ durationSeconds: z.number().finite().positive(), probe: z.literal("ok") }),
  audio: z.object({ durationSeconds: z.number().finite().positive(), chunks: z.array(range.extend({ chunk: reference })).min(1).max(128) }) });
const candidateSchema = z.object({ text: z.string().min(1), span: z.object({ start: position, end: position }), status: z.enum(["resolved", "unresolved"]),
  basis: z.enum(["absolute", "inferred", "relative"]).nullable(), date: z.string().nullable(), endDate: z.string().nullable(),
  time: z.string().nullable(), weekday: z.string().nullable(), reason: z.string().nullable(),
  flags: z.array(z.enum(["midnight-day-ambiguous", "time-unresolved"])), segmentIndex: position.nullable() });
const same = (a: ArtifactRef, b: ArtifactRef): boolean => refKey(a) === refKey(b);
const targetKey = (target: CourseTarget): string => JSON.stringify([target.tenantId, target.courseKey, target.sourceId, target.service]);
const unique = (refs: readonly ArtifactRef[]) => [...new Map(refs.map(ref => [refKey(ref), artifactRef(ref)])).values()];
const encode = (data: unknown) => new TextEncoder().encode(JSON.stringify(data));
const manifest = { id: "lecture-notice", version: "1", contractVersion: "1", inputs: ["Transcript", "CollectionSnapshot"],
  outputs: ["LectureNoticeComparison"], capabilities: ["read-source", "write-internal"], stages: { compare: { kind: "code" } } } as const;
class Refused extends Error {}
class BudgetExceeded extends Error {}

// Limits bound history walks as well as successful reads. No source listing or paid call occurs here.
class ReadScope {
  readonly objects: ObjectStorePort;
  readonly vault: VaultStore;
  readonly heads = new Map<string, ArtifactRef>();
  readonly inputs = new Map<string, ArtifactRef>();
  private reads = 0; private bytes = 0; private cachedBytes = 0;
  private readonly cache = new Map<string, StoredObject | null>();
  private readonly rows = new Map<string, string | null>();
  private readonly freshVault: VaultStore;
  constructor(private readonly backing: ObjectStorePort, readonly owner: Owner) {
    const objects = backing;
    this.objects = { put: async (key, body) => {
      const result = await objects.put(key, body); this.remember(key, { body: body.slice(), etag: result.etag }); return result;
    }, putIfMatch: async (key, body, expected) => {
      const result = await objects.putIfMatch(key, body, expected);
      this.forget(key); if (result) this.remember(key, { body: body.slice(), etag: result.etag }); return result;
    },
      list: (...args) => objects.list(...args), delete: (...args) => objects.delete(...args),
      ...(objects.listPage ? { listPage: (...args: Parameters<NonNullable<ObjectStorePort["listPage"]>>) => objects.listPage!(...args) } : {}),
      get: key => this.read(key) };
    this.vault = new VaultStore(this.objects);
    this.freshVault = new VaultStore({ ...this.objects, get: key => this.read(key, true) });
  }
  private forget(key: string): void {
    this.cachedBytes -= this.cache.get(key)?.body.byteLength ?? 0; this.cache.delete(key);
  }
  private remember(key: string, value: StoredObject | null): void {
    if (!/^(obj|manifest|head)\//.test(key)) return;
    this.forget(key); const size = value?.body.byteLength ?? 0;
    if (size > 2_000_000 || this.cachedBytes + size > 32_000_000) throw new BudgetExceeded();
    this.cachedBytes += size; this.cache.set(key, value);
  }
  private async read(key: string, fresh = false): Promise<StoredObject | null> {
    // Head reuse is limited to preparation. Every publication/response fence bypasses it.
    if (!fresh && this.cache.has(key)) return this.cache.get(key)!;
    if (++this.reads > 4096) throw new BudgetExceeded();
    const found = await this.backing.get(key), size = found?.body.byteLength ?? 0;
    this.bytes += size; if (size > 2_000_000 || this.bytes > 32_000_000) throw new BudgetExceeded();
    if (/^(memory|student-collection-runs|collection-state)\//.test(key)) {
      const version = found?.etag ?? null;
      if (this.rows.has(key) && this.rows.get(key) !== version) throw new Refused();
      this.rows.set(key, version);
    }
    this.remember(key, found); return found;
  }
  async head(ref: ArtifactRef, kind?: string): Promise<Artifact<unknown> | null> {
    if (!reference.safeParse(artifactRef(ref)).success || ref.tenantId !== this.owner.tenantId) return null;
    const stored = await this.vault.readHead(ref.tenantId, ref.artifactId);
    if (!stored || !same(stored, ref) || (kind && stored.kind !== kind)) return null;
    this.heads.set(ref.artifactId, artifactRef(ref)); this.inputs.set(refKey(ref), artifactRef(ref)); return stored;
  }
  async observed(ref: ArtifactRef, target: CourseTarget): Promise<Artifact<RawItem>> {
    const stored = await this.head(ref, "RawItem");
    const original = stored && await new ObservedNotebookOriginals(this.objects, this.vault).readObserved(this.owner, ref);
    if (!original || original.courseKey !== target.courseKey || original.state !== "complete" || original.provenance.state !== "original"
      || original.producer.pluginId !== "lms-watch" || original.data.tenantId !== this.owner.tenantId || original.data.courseKey !== target.courseKey
      || original.data.sourceId !== target.sourceId || original.data.bodyFetched !== true || typeof original.data.body !== "string"
      || original.data.body.length > 200_000) throw new Refused();
    return original;
  }
  async fence(expected: Awaited<ReturnType<typeof readCurrentCollection>>): Promise<void> {
    if (!expected || ![...this.rows].some(([key, version]) => key.startsWith("student-collection-runs/") && version === expected.version)) throw new Refused();
    // The validated receipt, original grants and immutable publication hashes are unchanged
    // exactly while these mutable rows and source heads stay unchanged. Do not rewalk history.
    for (const key of this.rows.keys()) await this.read(key, true);
    for (const ref of this.heads.values()) if (await this.freshVault.headRevision(ref.tenantId, ref.artifactId) !== ref.revisionId) throw new Refused();
    for (const key of this.rows.keys()) if (!key.startsWith("memory/")) await this.read(key, true);
  }
  async receiptFence(expected: NonNullable<Awaited<ReturnType<typeof readCurrentCollection>>>): Promise<void> {
    if (await this.freshVault.headRevision(expected.snapshot.tenantId, expected.snapshot.artifactId) !== expected.snapshot.revisionId) throw new Refused();
    for (const key of this.rows.keys()) if (!key.startsWith("memory/")) await this.read(key, true);
  }
}

async function transcriptEvidence(scope: ReadScope, ref: ArtifactRef, target: CourseTarget): Promise<Artifact<TranscriptData>> {
  const stored = await scope.head(ref, "Transcript"), parsed = transcriptSchema.safeParse(stored?.data);
  if (!stored || !parsed.success || stored.producer.pluginId !== "media-stitch" || stored.provenance.state !== "derived"
    || stored.state !== parsed.data.status || stored.courseKey !== target.courseKey || parsed.data.courseKey !== target.courseKey
    || stored.artifactId !== `transcript/${target.courseKey}/${parsed.data.itemId}`) throw new Refused();
  const data = parsed.data, bundleRef = stored.inputRefs[0];
  if (!bundleRef) throw new Refused();
  const bundle = await scope.head(bundleRef, "MediaBundle"), media = bundleSchema.safeParse(bundle?.data);
  if (!bundle || !media.success || bundle.state === "failed" || bundle.provenance.state !== "derived" || bundle.courseKey !== target.courseKey
    || media.data.itemId !== data.itemId || media.data.courseKey !== target.courseKey || media.data.contentId !== data.contentId) throw new Refused();
  let cursor = bundle; const seen = new Set<string>(); let original = false;
  for (let hop = 0; hop < 16; hop++) {
    const parent = cursor.inputRefs[0];
    if (!parent || parent.tenantId !== scope.owner.tenantId || !reference.safeParse(parent).success || seen.has(refKey(parent))) throw new Refused();
    seen.add(refKey(parent));
    const ancestor = await scope.vault.readRevision(parent);
    if (!ancestor || ancestor.courseKey !== target.courseKey) throw new Refused();
    scope.inputs.set(refKey(parent), artifactRef(parent));
    if (ancestor.kind === "RawItem") {
      const source = await scope.observed(parent, target);
      if (source.data.kind !== "video" || source.data.itemId !== data.itemId) throw new Refused();
      original = true; break;
    }
    const details = identity.safeParse(ancestor.data);
    if (!["MediaBundle", "DownloadPrepare", "VideoResolution"].includes(ancestor.kind) || ancestor.provenance.state !== "derived"
      || !details.success || details.data.itemId !== data.itemId || details.data.contentId !== data.contentId || details.data.courseKey !== target.courseKey) throw new Refused();
    cursor = ancestor;
  }
  if (!original || data.text !== data.segments.map(segment => segment.text).join("\n\n")) throw new Refused();
  const ranges = [...data.segments, ...data.gaps].sort((a, b) => a.index - b.index), chunks = media.data.audio.chunks;
  const duration = Math.min(media.data.original.durationSeconds, media.data.audio.durationSeconds);
  if (ranges.length !== chunks.length || ranges.length !== data.completeness.expected
    || JSON.stringify(data.completeness.present) !== JSON.stringify(data.segments.map(value => value.index))
    || JSON.stringify(data.completeness.missing) !== JSON.stringify(data.gaps.map(value => value.index))
    || (data.status === "complete" ? data.gaps.length !== 0 : data.gaps.length === 0)) throw new Refused();
  let covered = 0; const indices = new Set<number>();
  for (const value of ranges) {
    const expected = chunks.find(chunk => chunk.index === value.index), chunk = await scope.head(value.chunk, "AudioChunk");
    const detail = range.safeParse(chunk?.data), chunkIdentity = identity.safeParse(chunk?.data);
    if (!expected || !chunk || chunk.courseKey !== target.courseKey || chunk.state !== "complete" || !detail.success || !chunkIdentity.success
      || chunkIdentity.data.itemId !== data.itemId || chunkIdentity.data.contentId !== data.contentId || chunkIdentity.data.courseKey !== target.courseKey
      || indices.has(value.index) || value.startSeconds !== covered || value.endSeconds <= covered || value.endSeconds > duration
      || !same(expected.chunk, value.chunk) || expected.startSeconds !== value.startSeconds || expected.endSeconds !== value.endSeconds
      || detail.data.index !== value.index || detail.data.startSeconds !== value.startSeconds || detail.data.endSeconds !== value.endSeconds) throw new Refused();
    indices.add(value.index); covered = value.endSeconds;
  }
  if (covered !== duration) throw new Refused();
  for (const value of data.segments) {
    const result = await scope.head(value.result, "ChunkTranscript");
    const words = z.object({ chunk: reference, text: z.string(), offsetSeconds: z.number(), durationSeconds: z.number() }).safeParse(result?.data);
    if (!result || result.courseKey !== target.courseKey || result.state !== "complete" || !words.success || !same(words.data.chunk, value.chunk)
      || words.data.text !== value.text || words.data.offsetSeconds !== value.startSeconds || words.data.durationSeconds !== value.endSeconds - value.startSeconds
      || !result.inputRefs.some(ref => same(ref, value.chunk)) || !result.inputRefs.some(ref => same(ref, bundle))
      || !stored.inputRefs.some(ref => same(ref, value.result))) throw new Refused();
  }
  return stored as Artifact<TranscriptData>;
}

async function dateDigest(scope: ReadScope, source: Artifact<RawItem | TranscriptData>, deps: Deps, runId: string, extract: boolean) {
  const sourceRef = artifactRef(source), sourceKind = source.kind === "Transcript" ? "transcript" : "notice";
  if (extract) {
    const result = await new NoticeDigestStore({ vault: scope.vault, now: deps.now, release: deps.release }).extract({ ...scope.owner, runId, source: sourceRef });
    if (result.status !== "extracted") throw new Refused();
  }
  const head = await scope.vault.readHead(scope.owner.tenantId, `date-candidates/${source.artifactId}`);
  if (!head || !await scope.head(head, "NoticeDigest") || head.producer.pluginId !== "notice-digest" || head.provenance.state !== "derived"
    || head.courseKey !== source.courseKey || head.inputRefs.length !== 1 || !same(head.inputRefs[0]!, source)) throw new Refused();
  const data = head.data as NoticeDateDigestData, candidates = z.array(candidateSchema).max(256).safeParse(data.candidates);
  const text = sourceKind === "notice" ? (source.data as RawItem).body : (source.data as TranscriptData).text;
  if (!candidates.success || !reference.safeParse(data.source).success || !same(data.source, source) || data.sourceKind !== sourceKind
    || data.itemId !== source.data.itemId || data.courseKey !== source.courseKey || data.sourceStatus !== source.state || head.state !== source.state) throw new Refused();
  for (const candidate of data.candidates) {
    if (candidate.span.end <= candidate.span.start || candidate.span.end > text.length || text.slice(candidate.span.start, candidate.span.end) !== candidate.text
      || !head.evidenceRefs.some(ref => same(ref, source) && ref.anchor.kind === "span"
        && ref.anchor.start === candidate.span.start && ref.anchor.end === candidate.span.end)) throw new Refused();
  }
  return head as Artifact<NoticeDateDigestData>;
}

const resultFor = (snapshot: Artifact<CollectionSnapshot>, target: CourseTarget): CourseResult | null => {
  const found = snapshot.data.results.filter(result => targetKey(result.target) === targetKey(target));
  return found.length === 1 ? found[0]! : null;
};
const complete = (result: CourseResult): boolean => result.status === "collected" && !result.fault
  && result.snapshot.paginationComplete === true && result.snapshot.cursor === null && !result.snapshot.seenIdsUnknown
  && Array.isArray(result.snapshot.completeScanIds);
async function scanOrigin(scope: ReadScope, snapshot: Artifact<CollectionSnapshot>, target: CourseTarget): Promise<Artifact<CollectionSnapshot> | null> {
  const namespace = await collectionNamespace(scope.owner), seen = new Set<string>(); let cursor = snapshot;
  for (let hop = 0; hop < 16; hop++) {
    if (seen.has(refKey(cursor))) return null; seen.add(refKey(cursor));
    const entry = await scope.vault.readHeadEntry(scope.owner.tenantId, cursor.artifactId);
    if (!entry || entry.sequence !== 0 || !same(entry.artifact, cursor) || cursor.kind !== "CollectionSnapshot" || cursor.producer.pluginId !== "lms-watch"
      || cursor.producer.runId !== cursor.data.roundId || cursor.artifactId !== `${namespace}/collection/${encodeURIComponent(cursor.data.roundId)}`
      || cursor.revisionId !== cursor.contentHash || cursor.contentHash !== await hashValue(cursor.data) || !Number.isFinite(Date.parse(cursor.observedAt))) return null;
    scope.heads.set(cursor.artifactId, artifactRef(cursor)); scope.inputs.set(refKey(cursor), artifactRef(cursor));
    const current = resultFor(cursor, target); if (!current || !complete(current)) return null;
    if (!cursor.data.previousRoundId) return cursor;
    const previous = await scope.vault.readHead(scope.owner.tenantId, `${namespace}/collection/${encodeURIComponent(cursor.data.previousRoundId)}`) as Artifact<CollectionSnapshot> | null;
    if (!previous || previous.kind !== "CollectionSnapshot" || !Array.isArray(previous.data?.results)
      || JSON.stringify(previous.data.targetCourses) !== JSON.stringify(cursor.data.targetCourses)
      || Date.parse(previous.observedAt) > Date.parse(cursor.observedAt)) return null;
    const prior = resultFor(previous, target); if (!prior) return null;
    // The collector retries failed courses or explicitly resumes awaiting-auth. Collected courses are carried verbatim.
    if (prior.status !== "collected") {
      const proof = await scope.vault.readHeadEntry(scope.owner.tenantId, previous.artifactId);
      if (!proof || proof.sequence !== 0 || !same(proof.artifact, previous) || previous.producer.pluginId !== "lms-watch"
        || previous.revisionId !== previous.contentHash || previous.contentHash !== await hashValue(previous.data)
        || !["failed", "awaiting-auth"].includes(prior.status)) return null;
      scope.heads.set(previous.artifactId, artifactRef(previous)); scope.inputs.set(refKey(previous), artifactRef(previous)); return cursor;
    }
    // U94: a carried result is marked carriedOver; everything it observed must still equal the prior result exactly.
    const observed = (r: CourseResult) => JSON.stringify({ ...r, snapshot: { ...r.snapshot, carriedOver: undefined } });
    if (observed(prior) !== observed(current)) return null;
    cursor = previous;
  }
  return null;
}

const clearDate = (candidate: DateCandidate): candidate is DateCandidate & { date: string } => {
  if (candidate.status !== "resolved" || candidate.endDate !== null || candidate.flags.length || !candidate.date || !/^\d{4}-\d{2}-\d{2}$/.test(candidate.date)) return false;
  const date = Date.parse(candidate.date + "T00:00:00Z");
  return Number.isFinite(date) && new Date(date).toISOString().slice(0, 10) === candidate.date;
};
interface Prepared { scope: ReadScope; receipt: NonNullable<Awaited<ReturnType<typeof readCurrentCollection>>>; detail: LectureComparisonData }
async function prepare(deps: Deps, input: CompareLectureNoticesInput, extract: boolean): Promise<Prepared> {
  const owner = { tenantId: input.tenantId, userId: input.userId }, scope = new ReadScope(deps.objects, owner);
  const receipt = await readCurrentCollection(scope.objects, scope.vault, owner);
  if (!receipt || !same(receipt.snapshot, input.snapshot)) throw new Refused();
  scope.heads.set(receipt.snapshot.artifactId, artifactRef(receipt.snapshot));
  const targets = receipt.snapshot.data.targetCourses.filter(target => target.courseKey === input.courseKey);
  if (targets.length !== 1) throw new Refused(); const target = targets[0]!;
  const transcript = await transcriptEvidence(scope, input.transcript, target), digest = await dateDigest(scope, transcript, deps, input.runId, extract);
  const result = resultFor(receipt.snapshot, target); if (!result) throw new Refused();
  let pending: LectureComparisonPendingReason | null = !complete(result) ? "scan_incomplete" : null;
  const origin = pending ? null : await scanOrigin(scope, receipt.snapshot, target);
  if (!pending && !origin) pending = "scan_unverifiable";
  const noticeSources: ArtifactRef[] = [], noticeDigests: ArtifactRef[] = [], dates: NoticeDateCandidate[] = [];
  const unresolvedNotices: UnresolvedNoticeDate[] = [];
  if (origin) {
    const scanned = result.snapshot.completeScanIds!;
    if (scanned.length > 256 || new Set(scanned).size !== scanned.length || result.snapshot.seenIds.length > 10000
      || result.snapshot.artifactRefs.length > 10000) pending = "scan_unverifiable";
    else {
      const latest = new Map(result.snapshot.seenIds.map(row => [row.itemId, row.revisionId])), namespace = await collectionNamespace(owner);
      for (const itemId of scanned) {
        const sourceRef = { tenantId: owner.tenantId, artifactId: `${namespace}/raw/${encodeURIComponent(target.sourceId)}/${encodeURIComponent(itemId)}`,
          revisionId: latest.get(itemId) ?? "" };
        if (!sourceRef.revisionId || !result.snapshot.bodyFetchedIds.includes(itemId) || !result.snapshot.discoveredIds.includes(itemId)
          || !result.snapshot.artifactRefs.some(ref => same(ref, sourceRef)) || !receipt.snapshot.inputRefs.some(ref => same(ref, sourceRef))
          || !await scope.head(sourceRef, "RawItem")) { pending = "scan_unverifiable"; break; }
        const source = await scope.observed(sourceRef, target);
        if (source.data.itemId !== itemId || !["notice", "assignment", "video", "material"].includes(source.data.kind)) { pending = "scan_unverifiable"; break; }
        if (source.data.kind !== "notice") continue;
        const noticeDigest = await dateDigest(scope, source, deps, input.runId, extract);
        noticeSources.push(sourceRef); noticeDigests.push(artifactRef(noticeDigest));
        for (const candidate of noticeDigest.data.candidates) {
          if (!clearDate(candidate)) unresolvedNotices.push({ quote: candidate.text, noticeSpan: { ...sourceRef, anchor: { kind: "span", ...candidate.span } } });
          else dates.push({ date: candidate.date, sourceRef: refKey(sourceRef) });
        }
      }
    }
  }
  const entries: LectureComparisonEntry[] = [];
  for (const [candidateIndex, candidate] of digest.data.candidates.entries()) {
    let offset = 0; let playback: EvidenceRef | null = null;
    for (const segment of transcript.data.segments) {
      const end = offset + segment.text.length;
      if (candidate.segmentIndex === segment.index && candidate.span.start >= offset && candidate.span.end <= end)
        playback = { ...input.transcript, anchor: { kind: "time", startSeconds: segment.startSeconds, endSeconds: segment.endSeconds } };
      offset = end + 2;
    }
    // #1060: a resolved same-date match stands; only an absence claim waits while an undated notice phrase could cover it.
    const pendingReason = transcript.state !== "complete" ? "transcript_incomplete" : pending
      ?? (!clearDate(candidate) || !playback ? "transcript_date_unresolved" : null)
      ?? (unresolvedNotices.length && !dates.some(notice => notice.date === candidate.date) ? "notice_dates_unresolved" : null);
    const comparison = compareLectureNotices({ snapshotId: refKey(input.snapshot), complete: pendingReason === null,
      observedAt: origin?.observedAt ?? receipt.snapshot.observedAt, noticeDates: dates }, {
      transcriptRef: refKey(input.transcript), dates: clearDate(candidate) ? [{ date: candidate.date, sourceRef: refKey(input.transcript) }] : [],
    });
    entries.push({ id: await hashValue([owner, input.transcript, candidateIndex, candidate.span]), candidateIndex,
      date: clearDate(candidate) ? candidate.date : null, quote: candidate.text,
      transcriptSpan: { ...input.transcript, anchor: { kind: "span", ...candidate.span } }, playback, comparison, pendingReason });
  }
  const detail: LectureComparisonData = { userId: input.userId, courseKey: input.courseKey, snapshot: artifactRef(input.snapshot),
    originSnapshot: origin ? artifactRef(origin) : null, transcript: artifactRef(input.transcript), transcriptDigest: artifactRef(digest),
    collectionSequence: receipt.sequence, generation: receipt.generation, receiptVersion: receipt.version,
    asOf: origin?.observedAt ?? null, noticeSources, noticeDigests, unresolvedNotices, entries,
    pendingReason: transcript.state !== "complete" ? "transcript_incomplete" : pending
      ?? (entries.length === 0 ? "no_transcript_dates" : entries.find(entry => entry.pendingReason)?.pendingReason ?? null),
    evaluationKey: await hashValue([owner, input.snapshot, input.transcript]) };
  return { scope, receipt, detail };
}

const pointerKey = async (owner: Owner, transcript: ArtifactRef) => `lecture-notice-latest/${await hashValue([owner, artifactRef(transcript)])}`;
const pointerSchema = z.strictObject({ userId: z.string(), transcript: reference, snapshot: reference, comparison: reference,
  collectionSequence: position, generation: position, receiptVersion: z.string() });

export class LectureNoticeStore {
  constructor(private readonly deps: Deps) {}
  private async authorize(): Promise<void> {
    try { await this.deps.authorize?.(); } catch { throw new Refused(); }
  }
  async compare(input: CompareLectureNoticesInput): Promise<CompareLectureNoticesOutput> {
    if (!inputSchema.safeParse(input).success) return { status: "refused", reason: "invalid_comparison_input" };
    try {
      await this.authorize();
      const prepared = await prepare(this.deps, input, true), { scope, receipt, detail } = prepared;
      const id = `lecture-notice-comparison/${detail.evaluationKey}`, hash = await hashValue(detail);
      const ref = { tenantId: input.tenantId, artifactId: id, revisionId: hash };
      const existing = await this.deps.vault.readHead(input.tenantId, id);
      if (existing && (existing.kind !== "LectureNoticeComparison" || existing.contentHash !== hash || !same(existing, ref))) throw new Refused();
      await scope.fence(receipt); await this.authorize();
      if (!existing) {
        const artifact: Artifact<LectureComparisonData> = { schemaVersion: "1", ...ref, kind: "LectureNoticeComparison", courseKey: input.courseKey,
          observedAt: this.deps.now(), contentHash: hash, provenance: { state: "derived", method: "source-backed date-only lecture notice comparison" },
          state: detail.pendingReason ? "partial" : "complete", producer: { pluginId: manifest.id, version: manifest.version, runId: input.runId, release: this.deps.release },
          inputRefs: unique([...scope.inputs.values(), input.snapshot, input.transcript]),
          evidenceRefs: [...detail.entries.flatMap(entry => [entry.transcriptSpan, ...(entry.playback ? [entry.playback] : [])]),
            ...detail.unresolvedNotices.map(item => item.noticeSpan)], data: detail };
        try { await this.deps.vault.putArtifact(artifact); }
        catch (error) { if (!(error instanceof RevisionStoredError) || error.storedContentHash !== hash) throw error; }
        if ((await this.deps.vault.commitHead(ref, null)).status === "conflict") throw new Refused();
      }
      const owner = { tenantId: input.tenantId, userId: input.userId }, key = await pointerKey(owner, input.transcript);
      for (let attempt = 0; attempt < 3; attempt++) {
        await scope.receiptFence(receipt); await this.authorize();
        const previous = await scope.objects.get(key), old = previous ? pointerSchema.parse(JSON.parse(new TextDecoder().decode(previous.body))) : null;
        if (old && (old.userId !== input.userId || !same(old.transcript, input.transcript) || old.collectionSequence > receipt.sequence
          || old.generation > receipt.generation || (old.collectionSequence === receipt.sequence
            && (!same(old.comparison, ref) || old.receiptVersion !== receipt.version || !same(old.snapshot, input.snapshot))))) throw new Refused();
        if (old && same(old.comparison, ref)) { await scope.fence(receipt); await this.authorize(); return { status: "compared", artifact: ref, detail }; }
        const pointer = { userId: input.userId, transcript: artifactRef(input.transcript), snapshot: artifactRef(input.snapshot), comparison: ref,
          collectionSequence: receipt.sequence, generation: receipt.generation, receiptVersion: receipt.version };
        if (await this.deps.objects.putIfMatch(key, encode(pointer), previous?.etag ?? null)) {
          await scope.fence(receipt); await this.authorize(); return { status: "compared", artifact: ref, detail };
        }
      }
      throw new Refused();
    } catch (error) { return error instanceof Refused ? { status: "refused", reason: "comparison_evidence_changed_or_unavailable" }
      : { status: "unavailable", reason: "comparison_unavailable" }; }
  }
}

/** Read only. The artifact must remain private until fence() succeeds immediately before disclosure.
 * This reuses immutable evidence across the caller's other authority checks; every fence re-reads
 * source grants, current heads, the receipt and pointer. It never extracts or repairs storage. */
export async function readStoredLectureComparisonWithFence(objects: ObjectStorePort, vault: VaultStore, owner: Owner,
  transcript: ArtifactRef): Promise<{ artifact: Artifact<LectureComparisonData>; fence(): Promise<boolean> } | null> {
  try {
    if (transcript.tenantId !== owner.tenantId) return null;
    const key = await pointerKey(owner, transcript), stored = await objects.get(key);
    if (!stored || stored.body.length > 16_384) return null;
    const pointer = pointerSchema.parse(JSON.parse(new TextDecoder().decode(stored.body)));
    if (pointer.userId !== owner.userId || !same(pointer.transcript, transcript)) return null;
    const artifact = await vault.readHead(owner.tenantId, pointer.comparison.artifactId);
    if (!artifact || !same(artifact, pointer.comparison) || artifact.kind !== "LectureNoticeComparison" || artifact.producer.pluginId !== manifest.id) return null;
    const data = artifact.data as LectureComparisonData;
    const input = { ...owner, runId: "readback", courseKey: data.courseKey, snapshot: pointer.snapshot, transcript };
    if (!inputSchema.safeParse(input).success) return null;
    const prepared = await prepare({ objects, vault, now: () => "", release: "readback" }, input, false), expected = prepared.detail;
    if (artifact.artifactId !== `lecture-notice-comparison/${expected.evaluationKey}` || artifact.contentHash !== await hashValue(expected)
      || JSON.stringify(data) !== JSON.stringify(expected) || pointer.collectionSequence !== expected.collectionSequence
      || pointer.generation !== expected.generation || pointer.receiptVersion !== expected.receiptVersion
      || (await objects.get(key))?.etag !== stored.etag) return null;
    prepared.scope.heads.set(artifact.artifactId, artifactRef(artifact));
    return { artifact: artifact as Artifact<LectureComparisonData>, fence: async () => {
      try {
        if ((await objects.get(key))?.etag !== stored.etag) return false;
        await prepared.scope.fence(prepared.receipt);
        return (await objects.get(key))?.etag === stored.etag;
      } catch { return false; }
    } };
  } catch { return null; }
}

/** Read only: return the comparison only after its final evidence fence succeeds. */
export async function readStoredLectureComparison(objects: ObjectStorePort, vault: VaultStore, owner: Owner,
  transcript: ArtifactRef): Promise<Artifact<LectureComparisonData> | null> {
  const prepared = await readStoredLectureComparisonWithFence(objects, vault, owner, transcript);
  return prepared && await prepared.fence() ? prepared.artifact : null;
}

export function lectureNoticeCompareAction(store: LectureNoticeStore): ActionRegistration<CompareLectureNoticesInput, CompareLectureNoticesOutput> {
  return { id: "lecture-notice.compare", manifest, capabilities: manifest.capabilities,
    validateInput: (value): value is CompareLectureNoticesInput => inputSchema.safeParse(value).success,
    inputTenant: input => input.tenantId, inputUser: input => input.userId, secretResult: ["detail"], nonReplayable: true,
    execute: input => store.compare(input) };
}
