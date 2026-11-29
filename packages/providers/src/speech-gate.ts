import { ModelFault } from "../../contracts/src/model.js";
import type { SpeechChunk, SpeechPort, SpeechProfile, SpeechResult } from "../../contracts/src/speech.js";
import { usableSpeechProfile } from "../../contracts/src/speech.js";

// A speech profile that has not been evaluated — or lacks diarization, word
// timestamps, cleaned text, or a pricing revision — fails before any audio is
// sent: the wrapped port is never invoked. No STT profile is currently
// evaluated, so in practice every transcription stops here until one is.
export function guardedSpeechPort(inner: SpeechPort): SpeechPort {
  return {
    async transcribe(chunk: SpeechChunk, profile: SpeechProfile): Promise<SpeechResult> {
      if (!usableSpeechProfile(profile))
        throw new ModelFault("speech_provider_required", "no evaluated speech profile is configured");
      return inner.transcribe(chunk, profile);
    },
  };
}
