import type { PaidAttemptResult } from "../../vault/src/paid-counter.js";
import type { SqlitePaidCounter } from "../../vault/src/paid-counter.js";

// Recording-chunk accounting (VX03). Each committed chunk reserves its
// duration bound on the existing paid counter under the lecture-stt
// route — the chunks are transcribed by the pinned MAI route (BK01
// lecture-stt) — and settles the known charge once. A replay of that
// revision does not transcribe again. An unknown provider result leaves
// the reservation. There is no GPT-Live session slot.

const LIVE = new Set(["liveSessionId", "turns", "turnId", "toolIntent", "gptLive", "exposureSlot"]);

export interface RecordingChunkAccount {
  tenantId: string;
  chunkRevision: string;
  index: number;
  durationSeconds: number;
  upperUSDPerSecond: number;
  connectionId: string;
}

function rejectLive(value: object): void {
  for (const key of Object.keys(value)) {
    if (LIVE.has(key)) throw new Error("retired live session exposure");
  }
}

function readChunk(value: unknown, boundTenant: string): RecordingChunkAccount & { boundUSD: number } {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("recording chunk is missing");
  rejectLive(value);
  const chunk = value as RecordingChunkAccount;
  if (chunk.tenantId !== boundTenant) throw new Error("chunk belongs to another tenant");
  if (typeof chunk.chunkRevision !== "string" || !chunk.chunkRevision.trim()) throw new Error("recording chunk is missing");
  if (!Number.isSafeInteger(chunk.index) || chunk.index < 0) throw new Error("recording chunk is missing");
  if (!(chunk.durationSeconds > 0) || !Number.isFinite(chunk.durationSeconds)) throw new Error("invalid chunk duration");
  if (!(chunk.upperUSDPerSecond > 0) || !Number.isFinite(chunk.upperUSDPerSecond)) throw new Error("invalid chunk rate");
  if (typeof chunk.connectionId !== "string" || !chunk.connectionId.trim()) throw new Error("recording chunk is missing");
  return { ...chunk, boundUSD: chunk.durationSeconds * chunk.upperUSDPerSecond };
}

export async function accountRecordingChunk<T>(
  counter: SqlitePaidCounter,
  boundTenant: string,
  input: unknown,
  transcribe: () => Promise<{ value: T; accountedUSD: number }>,
): Promise<PaidAttemptResult<T>> {
  const chunk = readChunk(input, boundTenant);
  const attemptId = `${boundTenant}:${chunk.chunkRevision}:${chunk.index}`;
  const requestDigest = JSON.stringify([
    chunk.chunkRevision, chunk.index, chunk.durationSeconds, chunk.upperUSDPerSecond, chunk.connectionId,
  ]);
  return counter.runRoutedAttempt({
    route: "lecture-stt",
    connectionId: chunk.connectionId,
    credentialVersion: 1,
    attemptId,
    requestDigest,
  }, chunk.boundUSD, transcribe);
}
