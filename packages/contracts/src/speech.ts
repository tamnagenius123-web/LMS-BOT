import type { ArtifactRef } from "./artifacts.js";
import type { ProviderId } from "./model.js";
export interface SpeechProfile {
  id: string; provider: ProviderId;
  model: string; evaluated: boolean; diarization: boolean; wordTimestamps: boolean;
  cleanedText: boolean; pricingRevision: string;
}
// A profile the service itself evaluated, with the conservative rate used to bound a chunk's charge.
export interface VerifiedSpeechProfile { profile: SpeechProfile; upperUSDPerSecond: number }
export interface SpeechChunk {
  tenantId: string; recording: ArtifactRef; index: number;
  offsetSeconds: number; durationSeconds: number; audio: ArtifactRef;
}
export interface SpeechResult {
  chunk: SpeechChunk; text: string;
  words: readonly { text: string; start: number; end: number; speaker?: string }[];
  accountedUSD: number; providerRequestId: string;
}
export interface SpeechPort { transcribe(chunk: SpeechChunk, profile: SpeechProfile): Promise<SpeechResult> }
export function usableSpeechProfile(p: SpeechProfile): boolean {
  return p.evaluated && !!p.model && !!p.pricingRevision && p.diarization && p.wordTimestamps && p.cleanedText;
}
