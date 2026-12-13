import type { ArtifactRef } from "../../../packages/contracts/src/artifacts.js";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import type { MappingRunData } from "../../../packages/contracts/src/offline-mapping.js";
import type { AttributedRecordingData } from "../../../packages/contracts/src/offline-recording.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { r2ObjectStore, type R2BucketLike } from "../../../packages/vault/src/r2-object-store.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { mappingRunSchema, type RecordingMappingSummary } from "../../../packages/contracts/src/offline-mapping-wire.js";
import type { MappingAttemptData } from "../../../packages/contracts/src/offline-mapping.js";
import { mappingAttemptArtifactId } from "../../study/src/offline-mapping.js";
import { recordingTranscriptId } from "./recording-offline-mapping.js";
import { attributedArtifactId } from "../../media/src/offline-upload.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";
import { mayManageOwnStudentMemory } from "./student-connection.js";

// U48: read back the U47 mapping runs of the student's own uploaded
// recordings (all of them, or one when ?recording=<sha256> is given), each
// with the U40 attribution its recording was uploaded under. Read only:
// nothing here edits the transcript, the material or the mapping.
const PAGE = 20, MAX_SUMMARY_PAGES = 25, MAX_SUMMARIES = 50;
const reply = (status: number, payload: unknown = {}) => Response.json(payload, { status, headers: {
  "cache-control": "private, no-store", vary: "Cookie", "x-content-type-options": "nosniff",
} });

export interface AlignmentRunReadback {
  mapping: ArtifactRef; observedAt: string; run: MappingRunData;
  // The U40 occurrence of the run's recording, or null when it has none (never guessed).
  attribution: AttributedRecordingData["occurrence"] | null;
}

export async function handleStudentRecordingAlignment(
  request: Request, sessions?: BrowserAuthEnv["APP_SESSIONS"], bucket?: R2BucketLike, audit?: AuditPort,
): Promise<Response> {
  const url = new URL(request.url), site = request.headers.get("sec-fetch-site"), origin = request.headers.get("origin");
  if (url.protocol !== "https:" || (origin !== null && origin !== url.origin)
    || (site !== null && site !== "same-origin" && site !== "none")) return reply(403);
  const params = [...url.searchParams.keys()], recordingHash = url.searchParams.get("recording"), cursor = url.searchParams.get("cursor");
  if ((recordingHash !== null && !/^[a-f0-9]{64}$/.test(recordingHash)) || params.some(key => key !== "recording" && key !== "cursor")
    || new Set(params).size !== params.length || (cursor !== null && (!cursor || cursor.length > 1024))) return reply(400);
  const token = sessionCookie(request);
  if (!token) return reply(401);
  if (!sessions || !bucket || !audit) return reply(503);
  try {
    const auth = await readAppSession(token, sessions);
    if (!auth) return reply(401);
    if (!mayManageOwnStudentMemory(auth) || !auth.enabledCapabilities.includes("read-source")) return reply(403);
    const authorize = async () => {
      const current = await readAppSession(token, sessions);
      if (!current || current.tenantId !== auth.tenantId || current.userId !== auth.userId
          || !mayManageOwnStudentMemory(current) || !current.enabledCapabilities.includes("read-source")) throw new AuthorityChanged();
    };
    const owner = await hashValue(["student-recording-owner", auth.tenantId, auth.userId]);
    const mine = `recordings/${owner}/`, input = await hashValue([owner, recordingHash, cursor]);
    const admitted = await dispatchAction({ ...auth, userId: owner }, {
      actionId: "student.recording.alignment.read", pluginId: "student-recording", tenantId: auth.tenantId,
      requestId: "recording-alignment:" + crypto.randomUUID(), resourceRefs: [], input,
    }, {
      id: "student.recording.alignment.read", capabilities: ["read-source"],
      manifest: { id: "student-recording", version: "1", contractVersion: "1", inputs: ["AlignmentReadIntent"],
        outputs: ["AccessResult"], capabilities: ["read-source"], stages: {} },
      inputTenant: () => auth.tenantId, inputUser: () => owner, nonReplayable: true,
      validateInput: (value): value is string => value === input,
      execute: async () => { await authorize(); return { status: "allowed" }; },
    }, audit, () => new Date().toISOString());
    if (!admitted.ok) return reply(admitted.code === "permission_denied" ? 403 : 503);
    const vault = new VaultStore(r2ObjectStore(bucket));
    const attributions = new Map<string, AlignmentRunReadback["attribution"]>();
    const attributionOf = async (hash: string) => {
      if (!attributions.has(hash)) {
        const head = await vault.readHead(auth.tenantId, attributedArtifactId(owner, hash));
        attributions.set(hash, head?.kind === "AttributedRecording" ? (head.data as AttributedRecordingData).occurrence : null);
      }
      return attributions.get(hash)!;
    };
    const page = await vault.listHeadRefsPage(auth.tenantId, "offline-mapping:", cursor ?? undefined, PAGE);
    const runs: AlignmentRunReadback[] = [];
    for (const ref of page.refs) {
      const head = await vault.readRevision(ref);
      if (head?.kind !== "MappingResult" || head.tenantId !== auth.tenantId) continue;
      const parsed = mappingRunSchema.safeParse(head.data);
      if (!parsed.success) continue;
      // U48.2: a run stored before the typo stage existed never ran it, so it reads as not enabled.
      const run = { ...parsed.data, typoReview: parsed.data.typoReview ?? "not-enabled" as const }, of = run.recording.recording;
      // Only the caller's own uploads: recordings/<owner>/<sha256>, whose revision is that hash.
      const hash = of.artifactId.startsWith(mine) ? of.artifactId.slice(mine.length) : "";
      if (of.tenantId !== auth.tenantId || !/^[a-f0-9]{64}$/.test(hash) || of.revisionId !== hash
        || (recordingHash !== null && hash !== recordingHash)) continue;
      runs.push({ mapping: ref, observedAt: head.observedAt, run, attribution: await attributionOf(hash) });
    }
    // U48.1: on the first page, one summary per attributed upload for the live study block (bounded).
    const recordings: RecordingMappingSummary[] = [];
    if (cursor === null) {
      const attributed: ArtifactRef[] = [];
      let next: string | undefined, pages = 0;
      do {
        const listed = await vault.listHeadRefsPage(auth.tenantId, `offline-recording/${owner}/`, next, PAGE);
        attributed.push(...listed.refs); next = listed.cursor ?? undefined;
      } while (next && ++pages < MAX_SUMMARY_PAGES && attributed.length < MAX_SUMMARIES);
      for (const ref of attributed.slice(0, MAX_SUMMARIES)) {
        const hash = ref.artifactId.slice(`offline-recording/${owner}/`.length);
        if (!/^[a-f0-9]{64}$/.test(hash) || (recordingHash !== null && hash !== recordingHash)) continue;
        const head = await vault.readRevision(ref);
        if (head?.kind !== "AttributedRecording") continue;
        const { occurrence } = head.data as AttributedRecordingData, base = { recording: hash, courseKey: occurrence.courseKey, date: occurrence.date };
        const recording = { tenantId: auth.tenantId, artifactId: `recordings/${owner}/${hash}`, revisionId: hash };
        const attempt = (await vault.readHead(auth.tenantId, await mappingAttemptArtifactId(recording)))?.data as MappingAttemptData | undefined;
        if (!attempt) {
          const transcribed = await vault.headRevision(auth.tenantId, recordingTranscriptId(recording)) !== null;
          recordings.push({ ...base, state: transcribed ? "pending" : "awaiting-transcript" }); continue;
        }
        if (attempt.status !== "mapped" || !attempt.mapping) { recordings.push({ ...base, state: attempt.status === "no-material" ? "no-material" : "failed" }); continue; }
        const run = mappingRunSchema.safeParse((await vault.readRevision(attempt.mapping))?.data);
        if (!run.success) { recordings.push({ ...base, state: "pending" }); continue; }
        const results = run.data.results;
        const first = results.find(r => r.state === "mapped")?.primary ?? null;
        // U46.2: the section is the material's own heading over that span, citing its page; none is ever invented.
        recordings.push({ ...base, state: "mapped", page: first?.page ?? null,
          section: first?.section ? { heading: first.section.heading, page: first.section.page } : null,
          unresolved: results.filter(r => r.state !== "mapped").length });
      }
    }
    await authorize();
    return reply(200, { runs, cursor: page.cursor, recordings });
  } catch (error) { return reply(error instanceof AuthorityChanged ? 403 : 503); }
}
