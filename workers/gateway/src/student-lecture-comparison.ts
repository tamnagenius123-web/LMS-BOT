import { z } from "zod";
import { refKey } from "../../../packages/contracts/src/artifacts.js";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import type { StudentCollectionResult } from "../../../packages/contracts/src/student-collection.js";
import type { StudentLecturesPage } from "../../../packages/contracts/src/student-lectures.js";
import { timetableCourseKeySchema, timetableTermFromKey } from "../../../packages/contracts/src/timetable.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { LectureNoticeStore } from "../../digest/src/lecture-notice.js";
import { TimetableStore } from "../../collector/src/timetable.js";
import { readAppSession, sessionCookie } from "./browser-auth.js";
import { isAppTenant } from "./durable/authority-scope.js";
import { boundedLectureObjects } from "./lecture-object-store.js";
import { handleStudentLectures, type StudentLecturesEnv } from "./student-lectures.js";

type Owner = { tenantId: string; userId: string };
export type LectureReceiptPort = (owner: Owner) => Promise<StudentCollectionResult | null>;
const ref = z.strictObject({ tenantId: z.string().min(1).max(256), artifactId: z.string().min(1).max(2048),
  revisionId: z.string().min(1).max(256) });
const intent = z.strictObject({ courseId: timetableCourseKeySchema, transcript: ref,
  cursor: z.string().min(1).max(4096).optional() });
class Refused extends Error { constructor(readonly status: number) { super(); } }
const reply = (status: number, state = "unavailable") => Response.json({ status: state }, { status, headers: {
  "cache-control": "private, no-store", vary: "Cookie", "x-content-type-options": "nosniff",
} });

async function body(request: Request): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") throw new Refused(400);
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > 8192)) throw new Refused(400);
  const reader = request.body?.getReader(); if (!reader) throw new Refused(400);
  const chunks: Uint8Array[] = []; let bytes = 0, pulls = 0;
  try {
    for (;;) {
      if (++pulls > 64) throw new Refused(400);
      const part = await reader.read(); if (part.done) break;
      bytes += part.value.byteLength; if (bytes > 8192) throw new Refused(400);
      chunks.push(part.value);
    }
  } catch (error) { await reader.cancel().catch(() => {}); throw error; }
  finally { reader.releaseLock(); }
  const value = new Uint8Array(bytes); let at = 0;
  for (const chunk of chunks) { value.set(chunk, at); at += chunk.length; }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(value));
}

/** Explicit student command over already stored evidence; no upstream/model request. */
export async function handleStudentLectureComparison(request: Request, env: StudentLecturesEnv,
  audit: AuditPort | undefined, receipt: LectureReceiptPort | undefined): Promise<Response> {
  const url = new URL(request.url), site = request.headers.get("sec-fetch-site");
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin
    || (site !== null && site !== "same-origin" && site !== "none")) return reply(403, "forbidden");
  let parsed: z.infer<typeof intent>;
  try { if (request.method !== "POST") throw Error(); parsed = intent.parse(await body(request)); }
  catch { return reply(400, "bad_request"); }
  const token = sessionCookie(request); if (!token) return reply(401, "sign_in_required");
  const { APP_SESSIONS: sessions, VAULT: bucket } = env;
  if (!sessions || !bucket || !audit || !receipt) return reply(503);
  try {
    const auth = await readAppSession(token, sessions); if (!auth) return reply(401, "sign_in_required");
    if (!isAppTenant(auth.tenantId) || auth.studentMemoryVerified !== true || !auth.enabledCapabilities.includes("read-source"))
      return reply(403, "forbidden");
    const owner = { tenantId: auth.tenantId, userId: auth.userId };
    if (parsed.transcript.tenantId !== owner.tenantId) return reply(403, "forbidden");
    const authorize = async () => {
      const current = await readAppSession(token, sessions);
      if (!current || current.tenantId !== owner.tenantId || current.userId !== owner.userId
        || current.studentMemoryVerified !== true || !current.enabledCapabilities.includes("read-source")) throw new AuthorityChanged();
    };
    const current = await receipt(owner);
    if (!current || !Number.isSafeInteger(current.sequence) || current.sequence! <= 0
      || current.snapshotRef.tenantId !== owner.tenantId || !current.courses.some(c => c.courseKey === parsed.courseId)) throw new Refused(409);
    const objects = boundedLectureObjects(bucket), vault = new VaultStore(objects);
    const timetable = new TimetableStore(vault, { now: () => new Date().toISOString(), release: "student-lecture-comparison" });
    const scopeInput = { ...owner, term: timetableTermFromKey(parsed.courseId)! };
    const binding = await timetable.collectionScope(scopeInput);
    if (!binding || !binding.targets.some(target => target.courseKey === parsed.courseId)) throw new Refused(409);
    const fence = async () => {
      await authorize(); const next = await receipt(owner);
      if (!next || next.sequence !== current.sequence || next.roundId !== current.roundId
        || refKey(next.snapshotRef) !== refKey(current.snapshotRef)) throw new Refused(409);
      const bound = await timetable.collectionScope(scopeInput);
      if (!bound || refKey(bound.timetableRef) !== refKey(binding.timetableRef)
        || refKey(bound.bindingsRef) !== refKey(binding.bindingsRef)) throw new Refused(409);
    };
    // Reuse the normal enrollment, source grant, lineage and page-cursor checks.
    const proofUrl = new URL("/api/student/lectures", url); proofUrl.searchParams.set("courseId", parsed.courseId);
    if (parsed.cursor) proofUrl.searchParams.set("cursor", parsed.cursor);
    const headers = new Headers(request.headers); headers.delete("content-length"); headers.delete("content-type");
    const proof = await handleStudentLectures(new Request(proofUrl, { headers }), env, audit);
    if (!proof.ok) return reply(proof.status);
    const page = await proof.json() as StudentLecturesPage;
    if (!page.lectures.some(row => row.transcriptRef && refKey(row.transcriptRef) === refKey(parsed.transcript))) throw new Refused(409);
    await fence();
    const store = new LectureNoticeStore({ objects, vault, authorize: fence,
      now: () => new Date().toISOString(), release: "student-lecture-comparison" });
    const actionId = "student.lecture-notices.compare", runId = crypto.randomUUID();
    const input = { scope: await hashValue([owner, parsed.courseId, parsed.transcript, current.snapshotRef]) };
    const result = await dispatchAction(auth, { actionId, pluginId: "student-lecture-notices", tenantId: owner.tenantId,
      requestId: "lecture-notices:" + runId, resourceRefs: [], input }, {
      id: actionId, manifest: { id: "student-lecture-notices", version: "1", contractVersion: "1", capabilities: ["read-source"],
        inputs: ["StoredLectureComparisonIntent"], outputs: ["ComparisonStatus"], stages: {} },
      capabilities: ["read-source"], nonReplayable: true, validateInput: (value): value is typeof input => value === input,
      inputTenant: () => owner.tenantId, inputUser: () => owner.userId,
      execute: async () => {
        await fence(); const outcome = await store.compare({ ...owner, runId, courseKey: parsed.courseId,
          snapshot: current.snapshotRef, transcript: parsed.transcript });
        await fence(); return { status: outcome.status };
      },
    }, audit, () => new Date().toISOString());
    if (!result.ok) return reply(result.code === "permission_denied" ? 403 : 503);
    await fence();
    return result.value.status === "compared" ? reply(200, "compared") : reply(result.value.status === "refused" ? 409 : 503);
  } catch (error) { return reply(error instanceof AuthorityChanged ? 403 : error instanceof Refused ? error.status : 503); }
}
