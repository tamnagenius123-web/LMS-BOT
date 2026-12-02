import type { Artifact } from "../../../packages/contracts/src/artifacts.js";
import type { AuditPort } from "../../../packages/contracts/src/gateway.js";
import { AuthorityChanged, dispatchAction } from "../../../packages/core/src/action-gateway.js";
import { hashValue } from "../../../packages/core/src/collection.js";
import { RevisionStoredError, VaultStore } from "../../../packages/vault/src/vault-store.js";
import { r2ObjectStore, type R2BucketLike } from "../../../packages/vault/src/r2-object-store.js";
import { readAppSession, sessionCookie, type BrowserAuthEnv } from "./browser-auth.js";
import { mayManageOwnStudentMemory } from "./student-connection.js";

// Ingress bounds, not a paid-call budget. Accept PCM16 WAV only: duration is
// computed from validated frames, never a client declaration or a MIME label.
const MAX_BYTES = 8 * 1024 * 1024, MAX_SECONDS = 120;
class Refused extends Error { constructor(readonly status: number) { super(); } }
const reply = (status: number, body: unknown = {}) => Response.json(body, { status, headers: {
  "cache-control": "private, no-store", vary: "Cookie", "x-content-type-options": "nosniff",
} });

async function audioBody(request: Request): Promise<Uint8Array> {
  if (request.headers.get("content-type")?.toLowerCase() !== "audio/wav") throw new Refused(415);
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_BYTES)) throw new Refused(413);
  const reader = request.body?.getReader();
  if (!reader) throw new Refused(415);
  let size = 0;
  const parts: Uint8Array[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) { void reader.cancel().catch(() => {}); throw new Refused(413); }
      parts.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { bytes.set(part, at); at += part.length; }
  return bytes;
}

function pcmDuration(bytes: Uint8Array): number {
  const invalid = () => { throw new Refused(415); };
  if (bytes.length < 44) return invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE" || view.getUint32(4, true) !== bytes.length - 8) return invalid();
  let frameSize = 0, rate = 0, dataSize = 0, formatSeen = false, dataSeen = false;
  for (let at = 12; at < bytes.length;) {
    if (at + 8 > bytes.length) return invalid();
    const kind = tag(at), size = view.getUint32(at + 4, true), start = at + 8, end = start + size;
    if (end + (size % 2) > bytes.length) return invalid();
    if (kind === "fmt ") {
      if (formatSeen || size !== 16 || view.getUint16(start, true) !== 1) return invalid();
      formatSeen = true;
      const channels = view.getUint16(start + 2, true);
      rate = view.getUint32(start + 4, true); frameSize = channels * 2;
      if (![1, 2].includes(channels) || rate < 8000 || rate > 48000
          || view.getUint16(start + 14, true) !== 16 || view.getUint16(start + 12, true) !== frameSize
          || view.getUint32(start + 8, true) !== rate * frameSize) return invalid();
    } else if (kind === "data") {
      if (dataSeen) return invalid();
      dataSeen = true; dataSize = size;
    }
    at = end + (size % 2);
  }
  if (!formatSeen || !dataSeen || !dataSize || dataSize % frameSize) return invalid();
  const seconds = dataSize / frameSize / rate;
  if (seconds > MAX_SECONDS) throw new Refused(413);
  return seconds;
}

/** Raw audio/wav -> committed original { recording: ArtifactRef, totalSeconds }.
 * No course attribution, transcript or paid dispatch is inferred from upload. */
export async function handleStudentRecordingUpload(
  request: Request, sessions?: BrowserAuthEnv["APP_SESSIONS"], bucket?: R2BucketLike, audit?: AuditPort,
): Promise<Response> {
  const url = new URL(request.url);
  if (url.protocol !== "https:" || request.headers.get("origin") !== url.origin) return reply(403);
  if (url.search) return reply(400);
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
    const bytes = await audioBody(request), totalSeconds = pcmDuration(bytes);
    const contentHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes))),
      byte => byte.toString(16).padStart(2, "0")).join("");
    const owner = await hashValue(["student-recording-owner", auth.tenantId, auth.userId]);
    const recording = { tenantId: auth.tenantId, artifactId: `recordings/${owner}/${contentHash}`, revisionId: contentHash };
    const objectKey = `student-recording-audio/${owner}/${contentHash}`;
    const objects = r2ObjectStore(bucket), vault = new VaultStore(objects);
    const input = await hashValue([owner, contentHash]);
    const result = await dispatchAction({ ...auth, userId: owner }, {
      actionId: "student.recording.upload", pluginId: "student-recording", tenantId: auth.tenantId,
      requestId: "recording-upload:" + crypto.randomUUID(), resourceRefs: [], input,
    }, {
      id: "student.recording.upload", capabilities: ["read-source"],
      manifest: { id: "student-recording", version: "1", contractVersion: "1", inputs: ["AudioDigest"],
        outputs: ["Status"], capabilities: ["read-source"], stages: {} },
      inputTenant: () => auth.tenantId, inputUser: () => owner,
      validateInput: (value): value is string => value === input,
      // Each attempt gets its own truthful audit outcome; retries converge in
      // content-addressed byte/head storage, including after an interrupted write.
      execute: async () => {
        await authorize();
        if (!await objects.putIfMatch(objectKey, bytes, null)) {
          if ((await objects.get(objectKey))?.etag !== contentHash) throw new Refused(503);
        }
        const artifact: Artifact<{ objectKey: string; byteSize: number; totalSeconds: number; mimeType: "audio/wav" }> = {
          ...recording, schemaVersion: "1", kind: "Recording", observedAt: new Date().toISOString(), contentHash,
          provenance: { state: "original", sourceLocator: "student-recording:" + contentHash }, state: "complete",
          producer: { pluginId: "student-recording", version: "1", runId: input, release: "1" }, inputRefs: [], evidenceRefs: [],
          data: { objectKey, byteSize: bytes.length, totalSeconds, mimeType: "audio/wav" },
        };
        try { await vault.putArtifact(artifact); }
        catch (error) {
          if (!(error instanceof RevisionStoredError) || error.storedContentHash !== contentHash) throw error;
        }
        await authorize();
        const committed = await vault.commitHead(recording, null);
        if (committed.status === "conflict") throw new Refused(503);
        return 200;
      },
    }, audit, () => new Date().toISOString());
    if (!result.ok) return reply(result.code === "permission_denied" ? 403 : 503);
    await authorize();
    // Read committed storage before returning the receipt, including on retries.
    const stored = await vault.readRevision(recording);
    if (!stored || stored.contentHash !== contentHash) return reply(503);
    await authorize();
    return reply(200, { recording, totalSeconds });
  } catch (error) { return reply(error instanceof AuthorityChanged ? 403 : error instanceof Refused ? error.status : 503); }
}
