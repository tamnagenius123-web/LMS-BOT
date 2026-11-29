import type { ArtifactRef } from "./artifacts.js";
export interface SpeechProfile {
  id: string; provider: "openai" | "anthropic" | "openrouter";
  model: string; evaluated: boolean; diarization: boolean; wordTimestamps: boolean;
  cleanedText: boolean; pricingRevision: string;
}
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
