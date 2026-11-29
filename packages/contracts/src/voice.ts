import { refKey, type ArtifactRef } from "./artifacts.js";

// Recording and transcription session contracts (VX01). Definitions only:
// a session exists for one tenant after an explicit user action, each
// committed chunk names an immutable revision and hash, and the terminal
// receipt keeps the original recording authoritative. Raw and corrected
// transcripts are separate derived addresses. Nothing here grants tool
// authority or carries a provider key. GPT-Live session/turn objects fail.

export const EXPLICIT_RECORDING_CONSENT = "explicit-user-action" as const;
export type RecordingCloseStatus = "completed" | "stopped" | "incomplete";
export type DerivedTranscriptKind = "raw" | "corrected";

export interface RecordingConsent {
  tenantId: string;
  userId: string;
  method: typeof EXPLICIT_RECORDING_CONSENT;
  grantedAt: string;
}

export interface RecordingChunk {
  index: number;
  audio: ArtifactRef;
  sha256: string;
  durationSeconds: number;
  overlapSeconds: number;
}

export interface RecordingManifest {
  sessionId: string;
  tenantId: string;
  userId: string;
  consent: RecordingConsent;
  chunks: readonly RecordingChunk[];
}

export interface DerivedTranscript {
  kind: DerivedTranscriptKind;
  transcript: ArtifactRef;
}

export interface RecordingTerminalReceipt {
  sessionId: string;
  tenantId: string;
  userId: string;
  consent: RecordingConsent;
  manifest: RecordingManifest;
  recording: ArtifactRef;
  recordingSha256: string;
  transcripts: readonly DerivedTranscript[];
  status: RecordingCloseStatus;
  toolAuthority: "none";
  closedAt: string;
}

const SHA = /^[a-f0-9]{64}$/;
const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const FORBIDDEN = new Set([
  "apiKey", "api_key", "providerKey", "provider_key", "authorization",
  "secret", "accessToken", "access_token", "turns", "turnId", "turn_id",
  "toolIntent", "tool_intent", "interruption", "liveSessionId", "gptLive",
]);

const nonEmpty = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

function rejectRetired(value: unknown, seen = new WeakSet<object>()): void {
  if (!value || typeof value !== "object") return;
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) rejectRetired(item, seen);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN.has(key)) throw new Error("retired live session or provider key");
    rejectRetired(child, seen);
  }
}

function address(value: unknown, label: string): ArtifactRef {
  if (!value || typeof value !== "object") throw new Error(`${label} address is missing`);
  const ref = value as ArtifactRef;
  if (!nonEmpty(ref.tenantId) || !nonEmpty(ref.artifactId) || !nonEmpty(ref.revisionId))
    throw new Error(`${label} address is missing`);
  return ref;
}

function assertConsent(value: unknown, tenantId: string, userId: string): void {
  if (!value || typeof value !== "object") throw new Error("recording consent must be an explicit user action");
  const consent = value as RecordingConsent;
  if (consent.method !== EXPLICIT_RECORDING_CONSENT) throw new Error("recording consent must be an explicit user action");
  if (consent.tenantId !== tenantId || consent.userId !== userId) throw new Error("consent belongs to another tenant");
  if (!STAMP.test(consent.grantedAt)) throw new Error("recording consent time is missing");
}

export function assertRecordingManifest(value: unknown): RecordingManifest {
  rejectRetired(value);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("recording manifest is missing");
  const manifest = value as RecordingManifest;
  if (!nonEmpty(manifest.sessionId) || !nonEmpty(manifest.tenantId) || !nonEmpty(manifest.userId))
    throw new Error("recording manifest is missing");
  assertConsent(manifest.consent, manifest.tenantId, manifest.userId);
  if (!Array.isArray(manifest.chunks)) throw new Error("chunk manifest is not contiguous");
  const seen = new Set<string>();
  for (const [index, chunk] of manifest.chunks.entries()) {
    if (!chunk || typeof chunk !== "object") throw new Error("chunk manifest is not contiguous");
    if (chunk.index !== index) throw new Error("chunk manifest is not contiguous");
    const audio = address(chunk.audio, "chunk");
    if (audio.tenantId !== manifest.tenantId) throw new Error("chunk belongs to another tenant");
    if (!SHA.test(chunk.sha256)) throw new Error("chunk hash is missing");
    if (!Number.isFinite(chunk.durationSeconds) || chunk.durationSeconds <= 0) throw new Error("chunk duration is invalid");
    if (!Number.isFinite(chunk.overlapSeconds) || chunk.overlapSeconds < 0 || chunk.overlapSeconds >= chunk.durationSeconds)
      throw new Error("chunk overlap is not shorter than the chunk");
    const key = refKey(audio);
    if (seen.has(key)) throw new Error("chunk revision is repeated");
    seen.add(key);
  }
  return manifest;
}

export function assertTerminalReceipt(value: unknown): RecordingTerminalReceipt {
  rejectRetired(value);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("terminal receipt has no tool authority");
  const receipt = value as RecordingTerminalReceipt;
  if (receipt.toolAuthority !== "none") throw new Error("terminal receipt has no tool authority");
  const manifest = assertRecordingManifest(receipt.manifest);
  if (receipt.sessionId !== manifest.sessionId || receipt.tenantId !== manifest.tenantId || receipt.userId !== manifest.userId)
    throw new Error("receipt belongs to another tenant");
  assertConsent(receipt.consent, receipt.tenantId, receipt.userId);
  if (receipt.consent.grantedAt !== manifest.consent.grantedAt) throw new Error("recording consent must be an explicit user action");
  const recording = address(receipt.recording, "recording");
  if (recording.tenantId !== receipt.tenantId) throw new Error("recording belongs to another tenant");
  if (!SHA.test(receipt.recordingSha256)) throw new Error("recording hash is missing");
  if (receipt.status !== "completed" && receipt.status !== "stopped" && receipt.status !== "incomplete")
    throw new Error("terminal status is missing");
  if (!STAMP.test(receipt.closedAt)) throw new Error("closed time is missing");
  if (!Array.isArray(receipt.transcripts)) throw new Error("completed recording has no raw transcript");
  let raw = 0;
  let corrected = 0;
  for (const item of receipt.transcripts) {
    if (!item || (item.kind !== "raw" && item.kind !== "corrected")) throw new Error("transcript kind is missing");
    if (item.kind === "raw") raw += 1;
    else corrected += 1;
    const transcript = address(item.transcript, "transcript");
    if (transcript.tenantId !== receipt.tenantId) throw new Error("transcript belongs to another tenant");
    if (transcript.artifactId === recording.artifactId) throw new Error("transcript reuses the recording address");
  }
  if (raw > 1 || corrected > 1) throw new Error("transcript kind is repeated");
  if (receipt.status === "completed" && raw !== 1) throw new Error("completed recording has no raw transcript");
  return receipt;
}
