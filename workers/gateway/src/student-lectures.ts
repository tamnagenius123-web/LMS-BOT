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

export interface StudentLecturesEnv extends GatewayEnv { VAULT?: R2BucketLike }
const query = z.strictObject({ courseId: timetableCourseKeySchema, cursor: z.string().min(1).max(4096).optional() });
const ref = z.strictObject({ tenantId: z.string().min(1).max(256), artifactId: z.string().min(1).max(2048), revisionId: z.string().min(1).max(256) });
const identity = z.object({ itemId: z.string().min(1).max(512), courseKey: timetableCourseKeySchema, contentId: z.string().min(1).max(512) });
const range = z.object({ index: z.number().int().min(0), startSeconds: z.number().finite().min(0), endSeconds: z.number().finite().positive() })
  .refine(value => value.endSeconds > value.startSeconds);
const chunk = range.extend({ chunk: ref });
const bundleData = identity.extend({ original: z.object({ durationSeconds: z.number().finite().positive().nullable() }).nullable(),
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
const MAX_HIGHLIGHT_SETS = 8, MAX_HIGHLIGHT_PAGES = 3;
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
  const parsed = query.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) return failure(400);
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
          return source;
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
      spoken: (start: number, end: number) => boolean): Promise<StudentLectureHighlight[]> => {
      const refs: ArtifactRef[] = []; let next: string | undefined;
      for (let pages = 0; pages < MAX_HIGHLIGHT_PAGES; pages++) {
        const listed = await vault.listHeadRefsPage(owner.tenantId, `highlight-set/${courseId}/${itemId}/`, next, MAX_HIGHLIGHT_SETS);
        refs.push(...listed.refs); next = listed.cursor ?? undefined;
        if (!next) break;
      }
      // More sets than this bounded read can see: the newest one cannot be known, so none is shown.
      if (next) return [];
      const sets: { observedAt: string; artifactId: string; frames: StudentLectureHighlight[] }[] = [];
      for (const candidate of refs) {
        const stored = await vault.readRevision(candidate);
        if (!valid(stored, candidate, "HighlightSet") || !stored || stored.state !== "complete" || stored.producer.pluginId !== "media-highlights"
          || stored.provenance.state !== "derived") continue;
        const set = highlightSet.safeParse(stored.data);
        if (!set.success || set.data.itemId !== itemId || set.data.courseKey !== courseId || set.data.contentId !== contentId
          || candidate.artifactId !== `highlight-set/${courseId}/${itemId}/${set.data.selectionKey}`
          || !same(set.data.transcript, transcript) || !same(set.data.bundle, bundle)
          || !stored.inputRefs.some(value => same(value, transcript)) || !stored.inputRefs.some(value => same(value, bundle))) continue;
        const frames: StudentLectureHighlight[] = [];
        for (const raw of set.data.frames) {
          const frame = highlightFrame.safeParse(raw), anchor = timeAnchor.safeParse(frame.data?.transcriptRef.anchor);
          if (!frame.success || !anchor.success || !same(frame.data.transcriptRef, transcript) || !frame.data.selectionReason.trim()
            || !spoken(anchor.data.startSeconds, anchor.data.endSeconds) || frame.data.playbackSeconds < anchor.data.startSeconds
            || frame.data.playbackSeconds >= anchor.data.endSeconds) continue;
          frames.push({ candidateId: frame.data.candidateId, playbackSeconds: frame.data.playbackSeconds,
            selectionReason: frame.data.selectionReason, transcriptRef: { ...artifactRef(transcript), anchor: anchor.data } });
        }
        if (frames.length && await fence(stored)) sets.push({ observedAt: stored.observedAt, artifactId: stored.artifactId, frames });
      }
      // Several selections may exist for one revision; the most recently committed one is shown.
      sets.sort((a, b) => a.observedAt === b.observedAt ? (a.artifactId < b.artifactId ? 1 : -1) : a.observedAt < b.observedAt ? 1 : -1);
      return sets[0]?.frames ?? [];
    };
    // A saved comparison may validate many written notices; carry one lecture per bounded request.
    const page = await vault.listHeadRefsPage(owner.tenantId, `media-bundle/${courseId}/`, await openCursor(parsed.data.cursor, token, binding.key), 1);
    const lectures: StudentLecture[] = [], sources: ArtifactRef[] = [], comparisonFences: (() => Promise<boolean>)[] = [];
    for (const candidate of page.refs) {
      await authorize();
      const bundle = await vault.readRevision(candidate);
      if (!valid(bundle, candidate, "MediaBundle") || !bundle || bundle.provenance.state !== "derived" || !await fence(bundle)) continue;
      const parsedBundle = bundleData.safeParse(bundle.data);
      if (!parsedBundle.success || parsedBundle.data.courseKey !== courseId || candidate.artifactId !== `media-bundle/${courseId}/${parsedBundle.data.itemId}`) continue;
      const detail = parsedBundle.data, source = await lineage(bundle, detail);
      if (!source) continue;
      sources.push(artifactRef(source));
      const result: StudentLecture = { title: source.data.title, sourceRef: artifactRef(source), bundleRef: artifactRef(bundle),
        transcriptRef: null, status: detail.failure !== null || bundle.state === "failed" ? "failed" : "processing",
        segments: [], gaps: [], highlights: [], highlightStatus: "unavailable" };
      const transcript = await vault.readHead(owner.tenantId, `transcript/${courseId}/${detail.itemId}`);
      if (result.status !== "failed" && transcript && valid(transcript, transcript, "Transcript") && transcript.producer.pluginId === "media-stitch"
        && transcript.provenance.state === "derived" && transcript.inputRefs[0] && same(transcript.inputRefs[0], bundle) && await fence(transcript)) {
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
              || expected.endSeconds !== value.endSeconds || !await fence(value.chunk)) { coherent = false; break; }
            indices.add(value.index);
            covered = value.endSeconds;
          }
          if (covered !== duration) coherent = false;
          for (const value of coherent ? data.segments : []) {
            if (!sameTenantRef(value.result, owner.tenantId) || !transcript.inputRefs.some(ref => same(ref, value.result)) || !await fence(value.result)) { coherent = false; break; }
            const stored = await vault.readRevision(value.result);
            const words = z.object({ chunk: ref, text: z.string(), offsetSeconds: z.number(), durationSeconds: z.number() }).safeParse(stored?.data);
            if (!valid(stored, value.result, "ChunkTranscript") || !stored || stored.state !== "complete" || !words.success
              || !same(words.data.chunk, value.chunk) || words.data.text !== value.text || words.data.offsetSeconds !== value.startSeconds
              || words.data.durationSeconds !== value.endSeconds - value.startSeconds || !stored.inputRefs.some(ref => same(ref, value.chunk))
              || !stored.inputRefs.some(ref => same(ref, bundle))) { coherent = false; break; }
          }
          if (coherent) {
            result.transcriptRef = artifactRef(transcript); result.status = data.status;
            result.segments = data.segments.map(({ index, startSeconds, endSeconds, text }) =>
              ({ index, startSeconds, endSeconds, text, transcriptRef: artifactRef(transcript) }));
            result.gaps = data.gaps.map(({ index, startSeconds, endSeconds }) => ({ index, startSeconds, endSeconds }));
            const comparison = await readStoredLectureComparisonWithFence(objects, vault, owner, artifactRef(transcript));
            if (comparison && comparison.artifact.data.courseKey === courseId) {
              const detail = comparison.artifact.data;
              comparisonFences.push(comparison.fence);
              result.noticeComparison = {
                status: detail.pendingReason !== null || detail.entries.some(entry => entry.comparison.status === "comparison_pending") ? "pending" : "ready",
                entries: detail.entries.map(entry => {
                  const time = entry.playback?.anchor.kind === "time" ? entry.playback.anchor : null;
                  return { id: entry.id, date: entry.date, quote: entry.quote, startSeconds: time?.startSeconds ?? null,
                    endSeconds: time?.endSeconds ?? null, status: entry.comparison.status,
                    asOf: entry.comparison.status === "video_only_as_of" ? entry.comparison.asOf : detail.asOf };
                }),
              };
            }
            const highlights = await committedHighlights(transcript, bundle, detail.itemId, detail.contentId,
              (start, end) => end <= covered && data.gaps.every(gap => gap.endSeconds <= start || gap.startSeconds >= end));
            if (highlights.length) { result.highlights = highlights; result.highlightStatus = "ready"; }
          }
        }
      }
      lectures.push(result);
    }
    if ((await currentBinding()).key !== binding.key) throw new ReadFailure(409);
    for (const source of sources) if (!await originals.readObserved(owner, source)) throw new ReadFailure(409);
    for (const value of headRefs.values()) if (!await fence(value)) throw new ReadFailure(409);
    for (const current of comparisonFences) if (!await current()) throw new ReadFailure(409);
    await authorize();
    const cursor = await sealCursor(page.cursor, token, binding.key);
    const body: StudentLecturesPage = { status: lectures.length === 0 ? cursor ? "in_progress" : "empty"
      : lectures.every(row => row.status === "complete") ? "ready" : "in_progress", lectures, cursor };
    return reply(body);
  } catch (error) { return failure(error instanceof AuthorityChanged ? 403 : error instanceof ReadFailure ? error.status : 503); }
}
