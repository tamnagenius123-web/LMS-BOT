import { ModelFault } from "../../contracts/src/model.js";
import type { PaidMeter } from "../../contracts/src/model.js";
import type { SpeechChunk, SpeechPort, SpeechProfile, SpeechResult, VerifiedSpeechProfile } from "../../contracts/src/speech.js";
import { usableSpeechProfile } from "../../contracts/src/speech.js";

const FIELDS = ["id", "provider", "model", "evaluated", "diarization", "wordTimestamps", "cleanedText", "pricingRevision"] as const;

// The caller's profile is a request, not evidence: it must equal a profile in the
// server-held `verified` list, field for field, and that list entry must be usable
// and priced. Otherwise the call fails before any audio is sent. A verified call is
// dispatched only through the shared paid meter, bounded by duration × upper rate.
// No STT profile is currently evaluated, so composition passes an empty list.
export function guardedSpeechPort(inner: SpeechPort, meter: PaidMeter, verified: readonly VerifiedSpeechProfile[]): SpeechPort {
  return {
    async transcribe(chunk: SpeechChunk, profile: SpeechProfile): Promise<SpeechResult> {
      const match = verified.find(v => FIELDS.every(field => v.profile[field] === profile[field]));
      if (!match || !usableSpeechProfile(match.profile) || !(match.upperUSDPerSecond > 0) || !Number.isFinite(match.upperUSDPerSecond))
        throw new ModelFault("speech_provider_required", "no evaluated speech profile is configured");
      if (!(chunk.durationSeconds > 0) || !Number.isFinite(chunk.durationSeconds))
        throw new ModelFault("invalid_input", "invalid chunk duration");
      return meter.run(chunk.durationSeconds * match.upperUSDPerSecond, async () => {
        const value = await inner.transcribe(chunk, match.profile);
        return { value, accountedUSD: value.accountedUSD };
      });
    },
  };
}
