import { z } from "zod";
import { artifactRef, refKey, sameTenantRef, type Artifact, type ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import type { StudentLecture, StudentLectureHighlight, StudentLecturesPage } from "../../../packages/contracts/src/student-lectures.js";
import { timetableCourseKeySchema, timetableTermFromKey } from "../../../packages/contracts/src/timetable.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { ObservedNotebookOriginals } from "../../../packages/vault/src/learner-memory/notebook-originals.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import type { R2BucketLike } from "../../../packages/vault/src/r2-object-store.js";
import { boundedLectureObjects } from "./lecture-object-store.js";
import { TimetableStore } from "../../collector/src/timetable.js";
import { readAppSession, sessionCookie } from "./browser-auth.js";
import { isAppTenant } from "./durable/authority-scope.js";
import { readbackSchema, type GatewayEnv } from "./student-overview.js";
import { readStoredLectureComparisonWithFence } from "../../digest/src/lecture-notice.js";
import { lectureCursorKey, SPEECH_KEY_REJECTED, SPEECH_ROUTE_REQUIRED } from "./lecture-pipeline.js";
import { LECTURE_STEPS } from "../../../packages/contracts/src/lecture-pipeline.js";
import { parseStudentCollectionResult } from "../../../packages/contracts/src/student-collection-result.js";
import { removedItemIds } from "./course-notices.js";
import { authorityStudentConnectionEnv } from "./durable/authority-env.js";
import type { StudentConnectionPorts } from "./durable/user-runtime-do.js";

/** U100: the item ids the school no longer lists for this course source, by U57's latest-complete-scan rule over the
 *  student's verified collection receipt. Without a readable receipt nothing is claimed removed. */
async function removedLectures(env: StudentLecturesEnv, vault: VaultStore, owner: { tenantId: string; userId: string },
  courseKey: string, sourceId: string): Promise<(itemId: string) => boolean> {
  const connection = env.STUDENT_CONNECTION ?? authorityStudentConnectionEnv(env);
  if (!connection) return () => false;
  try {
    const state = await connection.connectionStatus(owner.tenantId, owner.userId);
    const receipt = state.sealed && state.record?.verificationStatus === "verified"
      ? parseStudentCollectionResult(state.record.collectionResult) : null;
    return await removedItemIds(vault, owner, receipt, { courseKey, sourceId });
  } catch { return () => false; }
}

export interface StudentLecturesEnv extends GatewayEnv { VAULT?: R2BucketLike;
  // U100: the verified collection receipt, for which lectures the school no longer lists.
  STUDENT_CONNECTION?: Pick<StudentConnectionPorts, "connectionStatus"> }
const parkedCursor = z.object({ tenantId: z.string(), step: z.enum(LECTURE_STEPS).optional(), state: z.string(), reason: z.string().nullable() });
const query = z.strictObject({ courseId: timetableCourseKeySchema, cursor: z.string().min(1).max(4096).optional() });
// One committed frame image, addressed by what the readback already returned: the transcript ref and candidate id.
const imageQuery = z.strictObject({ courseId: timetableCourseKeySchema, frame: z.string().min(1).max(256),
  transcript: z.string().min(1).max(2048), revision: z.string().min(1).max(256) });
const ref = z.strictObject({ tenantId: z.string().min(1).max(256), artifactId: z.string().min(1).max(2048), revisionId: z.string().min(1).max(256) });
const identity = z.object({ itemId: z.string().min(1).max(512), courseKey: timetableCourseKeySchema, contentId: z.string().min(1).max(512) });
const range = z.object({ index: z.number().int().min(0), startSeconds: z.number().finite().min(0), endSeconds: z.number().finite().positive() })
  .refine(value => value.endSeconds > value.startSeconds);
const chunk = range.extend({ chunk: ref });
// U135: the original's sha256 tells a replaced video from a re-run over the same one; it is compared, never returned.
const bundleData = identity.extend({ original: z.object({ durationSeconds: z.number().finite().positive().nullable(),
  sha256: z.string().min(1).max(128).optional() }).nullable(),
  audio: z.object({ durationSeconds: z.number().finite().positive().nullable(), chunks: z.array(chunk).max(128) }).nullable(), failure: z.string().nullable() });
const segment = chunk.extend({ result: ref, text: z.string().min(1).max(200_000) });
const transcriptData = identity.extend({ status: z.enum(["complete", "partial"]), segments: z.array(segment).max(128),
  gaps: z.array(chunk).max(128), completeness: z.object({ expected: z.number().int().min(0).max(128),
    present: z.array(z.number().int().min(0)).max(128), missing: z.array(z.number().int().min(0)).max(128) }) });
// U42 HighlightSet detail; image keys and hashes are checked for shape only and never returned.
const timeAnchor = z.strictObject({ kind: z.literal("time"), startSeconds: z.number().finite().min(0), endSeconds: z.number().finite().positive() })
  .refine(value => value.endSeconds > value.startSeconds);
const highlightFrame = z.object({ candidateId: z.string().min(1).max(256), playbackSeconds: z.number().finite().min(0),
  selectionReason: z.string().max(1024), transcriptRef: z.object({ tenantId: z.string(), artifactId: z.string(), revisionId: z.string(), anchor: z.unknown() }) });
const highlightSet = identity.extend({ bundle: ref, transcript: ref, selectionKey: z.string().regex(/^[a-f0-9]{64}$/),
  frames: z.array(z.unknown()).min(1).max(24) });
const MAX_HIGHLIGHT_SETS = 8, MAX_HIGHLIGHT_PAGES = 3, MAX_FRAME_IMAGE_BYTES = 1_500_000;
type FrameImage = { objectKey: string; sha256: string; byteSize: number };
const frameImage = z.object({ objectKey: z.string().min(1).max(2048), sha256: z.string().regex(/^[a-f0-9]{64}$/),
  byteSize: z.number().int().positive() });
const PNG = [137, 80, 78, 71, 13, 10, 26, 10];
const hex = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes))),
  byte => byte.toString(16).padStart(2, "0")).join("");
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: {
  "cache-control": "private, no-store", vary: "Cookie", "x-content-type-options": "nosniff",
} });
class ReadFailure extends Error { constructor(readonly status: number) { super(); } }
const failure = (status: number) => reply({ status: ({ 400: "bad_request", 401: "sign_in_required", 403: "forbidden",
  404: "not_found", 409: "changed" } as Record<number, string>)[status] ?? "unavailable" }, status);
const same = (a: ArtifactRef, b: ArtifactRef) => refKey(a) === refKey(b);
const text = (value: string) => new TextEncoder().encode(value);

// Bind continuation to this authenticated cookie and course snapshot without exposing R2's cursor/key.
async function cursorKey(token: string) {
  return crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", text("student-lectures-v1:" + token)),
    "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function openCursor(value: string | undefined, token: string, scope: string): Promise<string | undefined> {
  if (!value) return undefined;
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) throw Error();
    const bytes = Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), char => char.charCodeAt(0));
    const clear = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: text(scope) },
      await cursorKey(token), bytes.slice(12));
    return z.string().min(1).max(2048).parse(JSON.parse(new TextDecoder().decode(clear)));
  } catch { throw new ReadFailure(409); }
}
async function sealCursor(value: string | null, token: string, scope: string): Promise<string | null> {
  if (value === null) return null;
  if (value.length > 2048) throw new ReadFailure(503);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: text(scope) },
    await cursorKey(token), text(JSON.stringify(value))));
  return btoa(String.fromCharCode(...iv, ...encrypted)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export async function handleStudentLectures(request: Request, env: StudentLecturesEnv, audit: AuditPort | undefined): Promise<Response> {
  const url = new URL(request.url), origin = request.headers.get("origin"), site = request.headers.get("sec-fetch-site");
  if (url.protocol !== "https:" || (origin !== null && origin !== url.origin)
    || (site !== null && site !== "same-origin" && site !== "none")) return failure(403);
  if (request.method !== "GET" || request.body !== null || [...url.searchParams.keys()].some(key => url.searchParams.getAll(key).length !== 1)) return failure(400);
  const params = Object.fromEntries(url.searchParams), wanted = imageQuery.safeParse(params);
  const parsed = wanted.success ? { success: true as const, data: { courseId: wanted.data.courseId, cursor: undefined } } : query.safeParse(params);
  if (!parsed.success) return failure(400);
  const imageItem = wanted.success && wanted.data.transcript.startsWith(`transcript/${wanted.data.courseId}/`)
    ? wanted.data.transcript.slice(`transcript/${wanted.data.courseId}/`.length) : null;
  if (wanted.success && (!imageItem || imageItem.includes("/"))) return failure(400);
  const token = sessionCookie(request);
  if (!token) return failure(401);
  const { APP_SESSIONS: sessions, STUDENT_OVERVIEW: overview, VAULT: bucket } = env;
  if (!sessions) return failure(503);
  try {
    const session = await readAppSession(token, sessions);
    if (!session) return failure(401);
    if (!isAppTenant(session.tenantId) || session.studentMemoryVerified !== true || !session.enabledCapabilities.includes("read-source")) return failure(403);
    if (!overview || !bucket || !audit) return failure(503);
    const owner = { tenantId: session.tenantId, userId: session.userId }, { courseId } = parsed.data;
    const authorize = async () => {
      const current = await readAppSession(token, sessions);
      if (!current || current.tenantId !== owner.tenantId || current.userId !== owner.userId || current.studentMemoryVerified !== true
        || !current.enabledCapabilities.includes("read-source")) throw new AuthorityChanged();
    };
    const actionId = "student.lectures.read", input = { scope: await hashValue([owner, courseId]) };
    const admission = await dispatchAction(session, { actionId, pluginId: "student-lectures", tenantId: owner.tenantId,
      requestId: "lectures:" + crypto.randomUUID(), resourceRefs: [], input }, {
      id: actionId, capabilities: ["read-source"], manifest: { id: "student-lectures", version: "1", contractVersion: "1",
        capabilities: ["read-source"], inputs: ["LectureReadIntent"], outputs: ["AccessResult"], stages: {} },
      validateInput: (value): value is typeof input => value === input, inputTenant: () => owner.tenantId,
      inputUser: () => owner.userId, nonReplayable: true, execute: async () => { await authorize(); return { status: "allowed" }; },
    }, audit, () => new Date().toISOString());
    if (!admission.ok) return failure(admission.code === "permission_denied" ? 403 : 503);
    await authorize();
    const objects = boundedLectureObjects(bucket);
    const vault = new VaultStore(objects), originals = new ObservedNotebookOriginals(objects, vault);
    const timetable = new TimetableStore(vault, { now: () => new Date().toISOString(), release: "student-lectures" });
    const currentBinding = async () => {
      await authorize();
      const raw = await overview.readOverview(owner.tenantId, owner.userId);
      if (raw === null) throw new ReadFailure(409);
      const view = readbackSchema.parse(raw);
      if (view.tenantId !== owner.tenantId || view.userId !== owner.userId) throw new AuthorityChanged();
      if (view.status !== "ready") throw new ReadFailure(409);
      if (!view.courses.some(course => course.id === courseId)) throw new ReadFailure(404);
      const read = { ...owner, term: timetableTermFromKey(courseId)! };
      const stored = await timetable.read(read), scope = await timetable.collectionScope(read);
      if (stored.status !== "found" || !scope) throw new ReadFailure(409);
      const row = stored.timetable.courses.find(course => course.courseKey === courseId);
      const binding = stored.bindings.find(binding => binding.status === "bound" && binding.target.courseKey === courseId);
      if (!row) throw new ReadFailure(404);
      if (binding?.status !== "bound" || binding.term !== read.term || binding.section !== row.section
        || binding.target.tenantId !== owner.tenantId || !scope.targets.some(target => JSON.stringify(target) === JSON.stringify(binding.target))) throw new ReadFailure(409);
      return { target: binding.target, key: await hashValue([owner, courseId, scope.timetableRef, scope.bindingsRef, binding.target]) };
    };
    const binding = await currentBinding(), headRefs = new Map<string, ArtifactRef>();
    const removed = await removedLectures(env, vault, owner, courseId, binding.target.sourceId);
    const fence = async (value: ArtifactRef) => {
      if (value.tenantId !== owner.tenantId || !ref.safeParse(artifactRef(value)).success
        || await vault.headRevision(value.tenantId, value.artifactId) !== value.revisionId) return false;
      headRefs.set(value.artifactId, artifactRef(value)); return true;
    };
    const valid = (value: Artifact<unknown> | null, expected: ArtifactRef, kind: string) => value && same(value, expected)
      && value.tenantId === owner.tenantId && value.kind === kind && value.courseKey === courseId;
    const lineage = async (bundle: Artifact<unknown>, detail: z.infer<typeof bundleData>) => {
      let cursor = bundle; const seen = new Set<string>();
      for (let hop = 0; hop < 16; hop++) {
        if (seen.has(refKey(cursor))) return null;
        seen.add(refKey(cursor));
        const parent = cursor.inputRefs[0];
        if (!sameTenantRef(parent, owner.tenantId) || !ref.safeParse(parent).success) return null;
        const next = await vault.readRevision(parent);
        if (!next || !same(next, parent) || next.tenantId !== owner.tenantId || next.courseKey !== courseId) return null;
        if (next.kind === "RawItem") {
          if (!await fence(next)) return null;
          const source = await originals.readObserved(owner, next);
          if (!source || source.state !== "complete" || source.provenance.state !== "original" || source.producer.pluginId !== "lms-watch"
            || source.data.tenantId !== owner.tenantId || source.data.kind !== "video" || source.data.bodyFetched !== true
            || source.data.itemId !== detail.itemId || source.data.courseKey !== courseId || source.data.sourceId !== binding.target.sourceId
            || typeof source.data.title !== "string" || source.data.title.length > 1000 || !await fence(source)) return null;
          return { source, item: artifactRef(next) };
        }
        if (!["MediaBundle", "DownloadPrepare", "VideoResolution"].includes(next.kind) || next.provenance.state !== "derived") return null;
        const meta = identity.safeParse(next.data);
        if (!meta.success || meta.data.itemId !== detail.itemId || meta.data.courseKey !== courseId || meta.data.contentId !== detail.contentId) return null;
        cursor = next;
      }
      return null;
    };
    // Frames are shown only from a committed set bound to this exact bundle and transcript revision.
    // Each frame must cite a time span of that revision which the transcript text covers and which contains its playback point.
    const committedHighlights = async (transcript: ArtifactRef, bundle: ArtifactRef, itemId: string, contentId: string,
      spoken: (start: number, end: number) => boolean): Promise<{ frames: StudentLectureHighlight[]; images: Map<string, FrameImage> }> => {
      const none = { frames: [], images: new Map<string, FrameImage>() };
      const refs: ArtifactRef[] = []; let next: string | undefined;
      for (let pages = 0; pages < MAX_HIGHLIGHT_PAGES; pages++) {
        const listed = await vault.listHeadRefsPage(owner.tenantId, `highlight-set/${courseId}/${itemId}/`, next, MAX_HIGHLIGHT_SETS);
        refs.push(...listed.refs); next = listed.cursor ?? undefined;
        if (!next) break;
      }
      // More sets than this bounded read can see: the newest one cannot be known, so none is shown.
      if (next) return none;
      const sets: { observedAt: string; artifactId: string; frames: StudentLectureHighlight[]; images: Map<string, FrameImage> }[] = [];
      for (const candidate of refs) {
        const stored = await vault.readRevision(candidate);
        if (!valid(stored, candidate, "HighlightSet") || !stored || stored.state !== "complete" || stored.producer.pluginId !== "media-highlights"
          || stored.provenance.state !== "derived") continue;
        const set = highlightSet.safeParse(stored.data);
        if (!set.success || set.data.itemId !== itemId || set.data.courseKey !== courseId || set.data.contentId !== contentId
          || candidate.artifactId !== `highlight-set/${courseId}/${itemId}/${set.data.selectionKey}`
          || !same(set.data.transcript, transcript) || !same(set.data.bundle, bundle)
          || !stored.inputRefs.some(value => same(value, transcript)) || !stored.inputRefs.some(value => same(value, bundle))) continue;
        const frames: StudentLectureHighlight[] = [], images = new Map<string, FrameImage>();
        for (const raw of set.data.frames) {
          const frame = highlightFrame.safeParse(raw), anchor = timeAnchor.safeParse(frame.data?.transcriptRef.anchor);
          if (!frame.success || !anchor.success || !same(frame.data.transcriptRef, transcript) || !frame.data.selectionReason.trim()
            || !spoken(anchor.data.startSeconds, anchor.data.endSeconds) || frame.data.playbackSeconds < anchor.data.startSeconds
            || frame.data.playbackSeconds >= anchor.data.endSeconds) continue;
          frames.push({ candidateId: frame.data.candidateId, playbackSeconds: frame.data.playbackSeconds,
            selectionReason: frame.data.selectionReason, transcriptRef: { ...artifactRef(transcript), anchor: anchor.data } });
          const bytes = frameImage.safeParse(raw);
          if (bytes.success && bytes.data.objectKey === `media-bytes/${encodeURIComponent(owner.tenantId)}/${bytes.data.sha256}`)
            images.set(frame.data.candidateId, bytes.data);
        }
        if (frames.length && await fence(stored)) sets.push({ observedAt: stored.observedAt, artifactId: stored.artifactId, frames, images });
      }
      // Several selections may exist for one revision; the most recently committed one is shown.
      sets.sort((a, b) => a.observedAt === b.observedAt ? (a.artifactId < b.artifactId ? 1 : -1) : a.observedAt < b.observedAt ? 1 : -1);
      return sets[0] ?? none;
    };
    // A saved comparison may validate many written notices; carry one lecture per bounded request.
    const imageHead = imageItem ? await vault.headRevision(owner.tenantId, `media-bundle/${courseId}/${imageItem}`) : null;
    const page = imageItem ? { refs: imageHead ? [{ tenantId: owner.tenantId, artifactId: `media-bundle/${courseId}/${imageItem}`, revisionId: imageHead }] : [], cursor: null }
      : await vault.listHeadRefsPage(owner.tenantId, `media-bundle/${courseId}/`, await openCursor(parsed.data.cursor, token, binding.key), 1);
    let image: FrameImage | undefined;
    const lectures: StudentLecture[] = [], sources: ArtifactRef[] = [], comparisonFences: (() => Promise<boolean>)[] = [];
    for (const candidate of page.refs) {
      await authorize();
      const bundle = await vault.readRevision(candidate);
      if (!valid(bundle, candidate, "MediaBundle") || !bundle || bundle.provenance.state !== "derived" || !await fence(bundle)) continue;
      const parsedBundle = bundleData.safeParse(bundle.data);
      if (!parsedBundle.success || parsedBundle.data.courseKey !== courseId || candidate.artifactId !== `media-bundle/${courseId}/${parsedBundle.data.itemId}`) continue;
      const detail = parsedBundle.data, chain = await lineage(bundle, detail);
      if (!chain) continue;
      const { source } = chain;
      sources.push(artifactRef(source));
      const result: StudentLecture = { title: source.data.title, sourceRef: artifactRef(source), bundleRef: artifactRef(bundle),
        transcriptRef: null, status: detail.failure !== null || bundle.state === "failed" ? "failed" : "processing",
        segments: [], gaps: [], highlights: [], highlightStatus: "unavailable", ...(removed(detail.itemId) ? { removed: true } : {}) };
      const transcript = await vault.readHead(owner.tenantId, `transcript/${courseId}/${detail.itemId}`);
      // U135: the transcript is bound to the current bundle, or, when the professor replaced the video (an earlier revision
      // of this bundle chain with a different original), to that earlier revision: it stays readable, marked `replacing`,
      // while the new video is processed or after it failed. Its parts are then checked on the chain, not at the heads.
      const newFailed = result.status === "failed";
      let bound: Artifact<unknown> | null = null, boundDetail: typeof detail | null = null;
      const at = transcript?.inputRefs[0];
      if (at && same(at, bundle)) { bound = bundle; boundDetail = detail; }
      else if (at && at.artifactId === bundle.artifactId && at.tenantId === owner.tenantId) {
        const earlier = await vault.readRevision(at), parsed = bundleData.safeParse(earlier?.data);
        if (valid(earlier, at, "MediaBundle") && earlier!.provenance.state === "derived" && parsed.success
          && parsed.data.itemId === detail.itemId && parsed.data.original?.sha256 && parsed.data.original.sha256 !== detail.original?.sha256) {
          bound = earlier; boundDetail = parsed.data;
        }
      }
      const replacing = bound !== null && bound !== bundle;
      const current = async (value: ArtifactRef) => replacing
        ? value.tenantId === owner.tenantId && ref.safeParse(artifactRef(value)).success && await vault.readRevision(value) !== null
        : fence(value);
      if ((!newFailed || replacing) && bound && boundDetail && transcript && valid(transcript, transcript, "Transcript") && transcript.producer.pluginId === "media-stitch"
        && transcript.provenance.state === "derived" && await fence(transcript)) {
        const detail = boundDetail, bundle = bound;
        const checked = transcriptData.safeParse(transcript.data);
        if (checked.success && checked.data.itemId === detail.itemId && checked.data.contentId === detail.contentId
          && checked.data.courseKey === courseId && transcript.state === checked.data.status && detail.audio) {
          const data = checked.data, ranges = [...data.segments, ...data.gaps].sort((a, b) => a.index - b.index);
          const duration = Math.min(detail.original?.durationSeconds ?? Infinity, detail.audio.durationSeconds ?? Infinity);
          let coherent = ranges.length > 0 && Number.isFinite(duration) && ranges.length === detail.audio.chunks.length && data.completeness.expected === ranges.length
            && (data.status === "partial" ? data.gaps.length > 0 : data.gaps.length === 0)
            && JSON.stringify(data.completeness.present) === JSON.stringify(data.segments.map(value => value.index))
            && JSON.stringify(data.completeness.missing) === JSON.stringify(data.gaps.map(value => value.index));
          const indices = new Set<number>(); let covered = 0;
          for (const value of ranges) {
            const expected = detail.audio.chunks.find(chunk => chunk.index === value.index);
            if (!expected || indices.has(value.index) || value.startSeconds !== covered || value.endSeconds > duration
              || !same(expected.chunk, value.chunk) || expected.startSeconds !== value.startSeconds
              || expected.endSeconds !== value.endSeconds || !await current(value.chunk)) { coherent = false; break; }
            indices.add(value.index);
            covered = value.endSeconds;
          }
          if (covered !== duration) coherent = false;
          for (const value of coherent ? data.segments : []) {
            if (!sameTenantRef(value.result, owner.tenantId) || !transcript.inputRefs.some(ref => same(ref, value.result)) || !await current(value.result)) { coherent = false; break; }
            const stored = await vault.readRevision(value.result);
            const words = z.object({ chunk: ref, text: z.string(), offsetSeconds: z.number(), durationSeconds: z.number() }).safeParse(stored?.data);
            if (!valid(stored, value.result, "ChunkTranscript") || !stored || stored.state !== "complete" || !words.success
              || !same(words.data.chunk, value.chunk) || words.data.text !== value.text || words.data.offsetSeconds !== value.startSeconds
              || words.data.durationSeconds !== value.endSeconds - value.startSeconds || !stored.inputRefs.some(ref => same(ref, value.chunk))
              || !stored.inputRefs.some(ref => same(ref, bundle))) { coherent = false; break; }
          }
          if (coherent) {
            result.transcriptRef = artifactRef(transcript); result.status = data.status;
            if (replacing) result.replacing = newFailed ? "failed" : "processing";
            result.segments = data.segments.map(({ index, startSeconds, endSeconds, text }) =>
              ({ index, startSeconds, endSeconds, text, transcriptRef: artifactRef(transcript) }));
            result.gaps = data.gaps.map(({ index, startSeconds, endSeconds }) => ({ index, startSeconds, endSeconds }));
            const comparison = await readStoredLectureComparisonWithFence(objects, vault, owner, artifactRef(transcript));
            if (comparison && comparison.artifact.data.courseKey === courseId) {
              const detail = comparison.artifact.data;
              comparisonFences.push(comparison.fence);
              result.noticeComparison = {
                status: detail.pendingReason !== null || detail.entries.some(entry => entry.comparison.status === "comparison_pending") ? "pending" : "ready",
                pendingReason: detail.pendingReason,
                unresolvedNotices: detail.unresolvedNotices.map(item => ({ quote: item.quote, noticeRef: item.noticeSpan })),
                entries: detail.entries.map(entry => {
                  const time = entry.playback?.anchor.kind === "time" ? entry.playback.anchor : null;
                  return { id: entry.id, date: entry.date, quote: entry.quote, startSeconds: time?.startSeconds ?? null,
                    endSeconds: time?.endSeconds ?? null, status: entry.comparison.status,
                    asOf: entry.comparison.status === "video_only_as_of" ? entry.comparison.asOf : detail.asOf,
                    pendingReason: entry.pendingReason };
                }),
              };
            }
            const highlights = await committedHighlights(transcript, bundle, detail.itemId, detail.contentId,
              (start, end) => end <= covered && data.gaps.every(gap => gap.endSeconds <= start || gap.startSeconds >= end));
            if (highlights.frames.length) { result.highlights = highlights.frames; result.highlightStatus = "ready"; }
            if (wanted.success) image = highlights.images.get(wanted.data.frame);
          }
        }
      }
      // A lecture still processing says why it waits (LV02.1: no speech route; U62: the key was refused), or that its
      // pipeline step failed (U62), from the item's cursor.
      if (result.status === "processing" || result.replacing === "processing") {
        const row = await objects.get(await lectureCursorKey(owner, chain.item));
        const parsed = row ? parkedCursor.safeParse(JSON.parse(new TextDecoder().decode(row.body))) : null;
        const cursor = parsed?.success && parsed.data.tenantId === owner.tenantId ? parsed.data : null;
        // U135: while an earlier transcript is shown, the new video's cursor only says whether that processing failed.
        if (result.replacing) { if (cursor?.state === "failed") result.replacing = "failed"; }
        else if (cursor?.state === "failed" && cursor.step) {
          result.status = "failed"; result.stoppedAt = cursor.step;
          if (cursor.reason?.startsWith("gave up after ")) result.gaveUp = true; // U99
        }
        else if (cursor?.state === "waiting_dependency") result.waiting = "media_retrying"; // U99
        else if (cursor?.state === "blocked_source" && cursor.reason === SPEECH_ROUTE_REQUIRED) result.waiting = "speech_route_required";
        else if (cursor?.state === "blocked_source" && cursor.reason === SPEECH_KEY_REJECTED) result.waiting = "speech_key_rejected";
      }
      lectures.push(result);
    }
    let picture: Uint8Array | null = null;
    if (wanted.success) {
      const shown = lectures[0];
      if (!shown) throw new ReadFailure(404);
      if (shown.transcriptRef?.artifactId !== wanted.data.transcript || shown.transcriptRef.revisionId !== wanted.data.revision) throw new ReadFailure(409);
      if (!image || !shown.highlights.some(frame => frame.candidateId === wanted.data.frame)) throw new ReadFailure(404);
      if (image.byteSize > MAX_FRAME_IMAGE_BYTES) throw new ReadFailure(413);
      const stored = await objects.get(image.objectKey);
      if (!stored || stored.body.length !== image.byteSize || await hex(stored.body) !== image.sha256
        || !PNG.every((byte, index) => stored.body[index] === byte)) throw new ReadFailure(503);
      picture = stored.body;
    }
    if ((await currentBinding()).key !== binding.key) throw new ReadFailure(409);
    for (const source of sources) if (!await originals.readObserved(owner, source)) throw new ReadFailure(409);
    for (const value of headRefs.values()) if (!await fence(value)) throw new ReadFailure(409);
    for (const current of comparisonFences) if (!await current()) throw new ReadFailure(409);
    await authorize();
    if (picture) return new Response(new Uint8Array(picture), { headers: { "content-type": "image/png", "content-length": String(picture.length),
      "cache-control": "private, no-store", vary: "Cookie", "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox", "cross-origin-resource-policy": "same-origin" } });
    const cursor = await sealCursor(page.cursor, token, binding.key);
    const body: StudentLecturesPage = { status: lectures.length === 0 ? cursor ? "in_progress" : "empty"
      : lectures.every(row => row.status === "complete") ? "ready" : "in_progress", lectures, cursor };
    return reply(body);
  } catch (error) { return failure(error instanceof AuthorityChanged ? 403 : error instanceof ReadFailure ? error.status : 503); }
}
