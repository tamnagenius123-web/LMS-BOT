import { z } from "zod";
import { artifactRef, refKey } from "../../../packages/contracts/src/artifacts.js";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import { ModelFault } from "../../../packages/contracts/src/model.js";
import type { MeteredSpeechResult, SpeechChunk } from "../../../packages/contracts/src/speech.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { MAI_TRANSCRIBE_PROFILE, maiSpeechDurationFundable } from "../../../packages/providers/src/openrouter-speech.js";
import { planRollingWindows, transcribeRollingRecording } from "../../../packages/providers/src/rolling-transcription.js";
import { boundDomainSpeech } from "../../../packages/providers/src/speech-gate.js";
import { r2ObjectStore, type R2BucketLike } from "../../../packages/vault/src/r2-object-store.js";
import { RevisionStoredError, VaultStore } from "../../../packages/vault/src/vault-store.js";
import { readAppSession, sessionCookie } from "./browser-auth.js";
import { requestCollectorAuthority } from "./collector-overview.js";
import { domainPaidGateway, domainPaidReady } from "./domain-paid.js";
import { isAppTenant } from "./durable/authority-scope.js";
import { studentCollectionAuthority, type StudentCollectionAuthorityEnv } from "./student-collection-authority.js";
import { stitchRollingFragments } from "../../media/src/stitch.js";
import { MAX_RECORDING_SECONDS, recordingChunk, recordingOwnedBy } from "./student-recording-wav.js";
import { commitRecordingTranscript, mapAttributedRecording, type StudyBinding } from "./recording-offline-mapping.js";

export interface RecordingSpeechEnv extends StudentCollectionAuthorityEnv { VAULT?: R2BucketLike; AUDIT?: AuditPort; STUDY?: StudyBinding }
const action = "media-transcribe.transcribe";
const input = z.strictObject({ recording: z.strictObject({ tenantId: z.string().max(256), artifactId: z.string().max(512),
  revisionId: z.string().regex(/^[a-f0-9]{64}$/) }), totalSeconds: z.number().positive().max(MAX_RECORDING_SECONDS) });
const reply = (status: number, payload: unknown = {}) => Response.json(payload, { status,
  headers: { "cache-control": "private, no-store", vary: "Cookie", "x-content-type-options": "nosniff" } });

export async function handleStudentRecordingSpeech(request: Request, env: RecordingSpeechEnv): Promise<Response> {
  const url = new URL(request.url), status = url.pathname === "/api/student/recordings/status";
  if (!(status ? request.method === "GET" : request.method === "POST" && url.pathname === "/api/student/recordings/transcribe"))
    return reply(405);
  const origin = request.headers.get("origin"), site = request.headers.get("sec-fetch-site");
  if (url.protocol !== "https:" || (origin !== url.origin && !(status && origin === null))
    || (site !== null && site !== "same-origin" && site !== "none")) return reply(403);
  if (url.search || (status && request.body)) return reply(400);
  const token = sessionCookie(request);
  if (!token) return reply(401);
  if (!env.APP_SESSIONS || !env.AUDIT || !env.VAULT) return reply(503);
  try {
    const session = await readAppSession(token, env.APP_SESSIONS);
    if (!session) return reply(401);
    const { tenantId, userId } = session;
    if (!session.studentMemoryVerified || !session.enabledCapabilities.includes("read-source")) return reply(403);
    if (!isAppTenant(tenantId) || userId !== tenantId) return status ? reply(200, { available: false }) : reply(403);
    const authority = await requestCollectorAuthority(request, env)(tenantId, userId);
    const checkAuthority = async () => {
      if (!await studentCollectionAuthority(env).current(authority)) throw new AuthorityChanged();
    };
    if (status) {
      const available = await domainPaidReady(env, authority, action);
      await checkAuthority();
      return reply(200, available ? { available, tenantId } : { available });
    }
    const parsed = input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return reply(400);
    const { recording, totalSeconds } = parsed.data;
    if (!await recordingOwnedBy(recording, tenantId)) return reply(404);
    const vault = new VaultStore(r2ObjectStore(env.VAULT));
    const head = await vault.readHead(tenantId, recording.artifactId);
    if (head?.kind !== "Recording" || head.state !== "complete" || head.producer.pluginId !== "student-recording") return reply(404);
    if (head.revisionId !== recording.revisionId || head.contentHash !== recording.revisionId) return reply(409);
    if ((head.data as {totalSeconds: number}).totalSeconds !== totalSeconds) return reply(400);
    if (!await domainPaidReady(env, authority, action)) return reply(503);
    if (!planRollingWindows(totalSeconds).every(w => maiSpeechDurationFundable(w.durationSeconds))) return reply(422);
    const checkRequest = () => { if (request.signal.aborted) throw new Error("recording request ended"); };
    const authorize = async () => {
      if (await vault.headRevision(tenantId, recording.artifactId) !== recording.revisionId) throw new AuthorityChanged();
      await checkAuthority();
      checkRequest();
    };
    const broker = domainPaidGateway(env);
    // Each window's result as read back or paid for in this request; the final stitch (#972) is built from these.
    const results = new Map<number, MeteredSpeechResult>();
    let stopped = false;
    const port = boundDomainSpeech({ async transcribe(owner, chunk, profile, attempt) {
      await authorize();
      const ref = { ...recording, artifactId: recording.artifactId + "#transcript-" + chunk.index, revisionId: chunk.audio.revisionId };
      const saved = await vault.readRevision(ref);
      let result: MeteredSpeechResult;
      if (saved) {
        if (saved.kind !== "RecordingTranscriptFragment" || saved.inputRefs.length !== 1
          || refKey(saved.inputRefs[0]!) !== refKey(recording)) throw new Error("invalid recording fragment");
        const data = saved.data as { profileId: string; result: MeteredSpeechResult };
        if (data.profileId !== profile.id || !matches(data.result.chunk, chunk)) throw new Error("invalid recording fragment");
        result = data.result;
      } else {
        if (stopped) throw new ModelFault("budget_wait", "speech budget unavailable");
        checkRequest();
        const answer = await broker.transcribe(owner, chunk, profile, attempt);
        if (!answer.ok) return answer;
        result = answer.value;
        if (!matches(result.chunk, chunk)) throw new Error("speech chunk mismatch");
        const data = { profileId: profile.id, result }, contentHash = await hashValue(data);
        try {
          await vault.putArtifact({ ...ref, kind: "RecordingTranscriptFragment", schemaVersion: "1", state: "complete",
            observedAt: new Date().toISOString(), contentHash, inputRefs: [artifactRef(recording)], evidenceRefs: [],
            provenance: { state: "derived", method: "VX04 rolling transcription" },
            producer: { pluginId: "student-recording", version: "1", release: "1", runId: recording.revisionId }, data });
        } catch (error) {
          if (!(error instanceof RevisionStoredError) || error.storedContentHash !== contentHash) throw error;
        }
      }
      const committed = await vault.commitHead(ref, null);
      if (committed.status === "conflict") throw new Error("recording fragment changed");
      if (!saved && result.budgetStop !== null) stopped = true;
      await authorize();
      results.set(chunk.index, result);
      return { ok: true, value: result };
    } }, { ...authority, actionId: action, authority });
    if (!port) return reply(503);
    const digest = await hashValue([tenantId, recording]), auditOwner = await hashValue(["student-recording-audit", tenantId]);
    let output: Awaited<ReturnType<typeof transcribeRollingRecording>> | undefined;
    const auditId = "student.recording.transcribe";
    const audited = await dispatchAction({ ...session, userId: auditOwner }, { tenantId, pluginId: "student-recording", actionId: auditId,
      requestId: "recording-transcribe:" + crypto.randomUUID(), resourceRefs: [], input: digest }, {
      id: auditId, capabilities: ["read-source"], manifest: { id: "student-recording", version: "1", contractVersion: "1",
        inputs: ["RecordingDigest"], outputs: ["Status"], capabilities: ["read-source"], stages: {} },
      validateInput: (v): v is string => v === digest, inputTenant: () => tenantId, inputUser: () => auditOwner,
      execute: async () => {
        await authorize();
        output = await transcribeRollingRecording({ recording, totalSeconds }, port, MAI_TRANSCRIBE_PROFILE, w => recordingChunk(recording, w));
        return 200;
      },
    }, env.AUDIT, () => new Date().toISOString());
    if (!audited.ok || !output) return reply(!audited.ok && audited.code === "permission_denied" ? 403 : 503);
    await authorize();
    // The final stitch is derived from the committed fragments, so a repeated request returns the same transcript.
    const transcript = stitchRollingFragments(planRollingWindows(totalSeconds), output.fragments.map(fragment => {
      const result = results.get(fragment.index);
      if (!result) throw new Error("recording fragment missing from this request");
      return { index: fragment.index, transcript: fragment.transcript, text: result.text, words: result.words,
        accountedUSD: result.accountedUSD };
    }));
    // U48.1: commit the stitch exactly as returned, then map it if the student already attributed the recording.
    const now = () => new Date().toISOString();
    await commitRecordingTranscript(vault, recording, transcript, now);
    await authorize();
    await mapAttributedRecording({ vault, study: env.STUDY, owner: { tenantId, userId }, recording, now }).catch(() => null);
    return reply(200, { ...output, transcript });
  } catch (error) { return reply(error instanceof AuthorityChanged ? 403 : 503); }
}

function matches(a: SpeechChunk, b: SpeechChunk) {
  return a.tenantId === b.tenantId && refKey(a.recording) === refKey(b.recording) && refKey(a.audio) === refKey(b.audio)
    && a.offsetSeconds === b.offsetSeconds && a.durationSeconds === b.durationSeconds && a.index === b.index;
}
