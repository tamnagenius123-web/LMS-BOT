import { z } from "zod";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import type { OfflineAttributionRefusal } from "../../../packages/contracts/src/offline-recording.js";
import { timetableCourseKeySchema } from "../../../packages/contracts/src/timetable.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { r2ObjectStore, type R2BucketLike } from "../../../packages/vault/src/r2-object-store.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { OfflineUploadStore } from "../../media/src/offline-upload.js";
import { mapAttributedRecording, type StudyBinding } from "./recording-offline-mapping.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";
import { mayManageOwnStudentMemory } from "./student-connection.js";

// U40: attribute the student's committed upload to the course and meeting
// they selected. The selection is required, checked against the stored U29
// timetable, and never inferred from the recording.
const body = z.strictObject({
  recording: z.strictObject({ tenantId: z.string().max(256), artifactId: z.string().max(512),
    revisionId: z.string().regex(/^[a-f0-9]{64}$/) }),
  selection: z.strictObject({ courseKey: timetableCourseKeySchema, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).nullable(),
});
const reply = (status: number, payload: unknown = {}) => Response.json(payload, { status, headers: {
  "cache-control": "private, no-store", vary: "Cookie", "x-content-type-options": "nosniff",
} });
const refusalStatus: Record<OfflineAttributionRefusal, number> = {
  selection_required: 422, occurrence_not_in_timetable: 422, timetable_unavailable: 409,
  recording_unavailable: 404, attribution_conflict: 409,
};

export async function handleStudentRecordingAttribution(
  request: Request, sessions?: BrowserAuthEnv["APP_SESSIONS"], bucket?: R2BucketLike, audit?: AuditPort, study?: StudyBinding,
): Promise<Response> {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin) return reply(403);
  if (url.search) return reply(400);
  if (request.headers.get("content-type")?.toLowerCase() !== "application/json") return reply(415);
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
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return reply(400);
    const { recording, selection } = parsed.data;
    if (recording.tenantId !== auth.tenantId) return reply(404);
    const objects = r2ObjectStore(bucket);
    const store = new OfflineUploadStore({ vault: new VaultStore(objects), objects, now: () => new Date().toISOString(), release: "1" });
    const owner = await hashValue(["student-recording-owner", auth.tenantId, auth.userId]);
    const input = await hashValue([owner, recording, selection]);
    let outcome: Awaited<ReturnType<OfflineUploadStore["attribute"]>> | undefined;
    const result = await dispatchAction({ ...auth, userId: owner }, {
      actionId: "student.recording.attribute", pluginId: "student-recording", tenantId: auth.tenantId,
      requestId: "recording-attribute:" + crypto.randomUUID(), resourceRefs: [], input,
    }, {
      id: "student.recording.attribute", capabilities: ["read-source"],
      manifest: { id: "student-recording", version: "1", contractVersion: "1", inputs: ["AttributionDigest"],
        outputs: ["Status"], capabilities: ["read-source"], stages: {} },
      inputTenant: () => auth.tenantId, inputUser: () => owner,
      validateInput: (value): value is string => value === input,
      execute: async () => {
        await authorize();
        outcome = await store.attribute({ tenantId: auth.tenantId, userId: auth.userId,
          runId: "recording-attribute:" + input, recording, selection });
        return outcome.status === "attributed" ? 200 : refusalStatus[outcome.reason];
      },
    }, audit, () => new Date().toISOString());
    if (!result.ok || !outcome) return reply(!result.ok && result.code === "permission_denied" ? 403 : 503);
    await authorize();
    if (outcome.status === "refused") return reply(refusalStatus[outcome.reason], { reason: outcome.reason });
    // U48.1: a recording transcribed before it was attributed is mapped now; one transcribed later maps on transcription.
    await mapAttributedRecording({ vault: new VaultStore(objects), study, owner: { tenantId: auth.tenantId, userId: auth.userId },
      recording, now: () => new Date().toISOString() }).catch(() => null);
    return reply(200, { attributed: outcome.attributed, replayed: outcome.replayed,
      recording: outcome.detail.recording, occurrence: outcome.detail.occurrence });
  } catch (error) { return reply(error instanceof AuthorityChanged ? 403 : 503); }
}
