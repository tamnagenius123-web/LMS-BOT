import { ModelFault } from "../../contracts/src/model.js";
import { paidOwner, unwrapDomainReply, type DomainSpeechBinding, type PaidEnvelope } from "../../contracts/src/domain-paid.js";
import type { PaidMeter } from "../../contracts/src/model.js";
import type {
  MeteredSpeechPort, MeteredSpeechResult, SpeechChunk, SpeechPort, SpeechProfile, SpeechResult, VerifiedSpeechProfile,
} from "../../contracts/src/speech.js";
import { SpeechNotCharged, usableSpeechProfile } from "../../contracts/src/speech.js";

const FIELDS = ["id", "provider", "model", "evaluated", "diarization", "wordTimestamps", "cleanedText", "pricingRevision"] as const;
// The ports this module produced. The type brand stops an unmetered port at compile time; this stops a
// cast at run time (the dispatch store checks it on construction).
const GUARDED = new WeakSet<object>();
export const isGuardedSpeechPort = (port: unknown): port is MeteredSpeechPort =>
  typeof port === "object" && port !== null && GUARDED.has(port);

/** The named gateway meters the call; the forwarding worker keeps no second counter. */
export function boundDomainSpeech(binding: DomainSpeechBinding | undefined, envelope?: PaidEnvelope): MeteredSpeechPort | undefined {
  const owner = paidOwner(envelope);
  if (!binding || !owner || envelope?.actionId !== "media-transcribe.transcribe") return undefined;
  const port = { async transcribe(chunk: SpeechChunk, profile: SpeechProfile, attempt = 1) {
    return unwrapDomainReply(await binding.transcribe(owner, chunk, profile, attempt));
  } } as MeteredSpeechPort;
  GUARDED.add(port);
  return port;
}

// The caller's profile is a request, not evidence: it must equal a profile in the
// server-held `verified` list, field for field, and that list entry must be usable
// and priced. Otherwise the call fails before any audio is sent. A verified call is
// dispatched only through the shared paid meter, bounded by duration × upper rate.
// Settlement follows terra.ts: a definite non-charge settles at $0 (reservation
// released) and is rethrown; any other failure keeps its full bound. A result whose
// known charge exceeded the bound is still returned — it was paid for — with the
// meter's freeze reason in `budgetStop`.
export function guardedSpeechPort(inner: SpeechPort, meter: PaidMeter, verified: readonly VerifiedSpeechProfile[]): MeteredSpeechPort {
  const port = {
    async transcribe(chunk: SpeechChunk, profile: SpeechProfile): Promise<MeteredSpeechResult> {
      const match = verified.find(v => FIELDS.every(field => v.profile[field] === profile[field]));
      if (!match || !usableSpeechProfile(match.profile) || !(match.upperUSDPerSecond > 0) || !Number.isFinite(match.upperUSDPerSecond))
        throw new ModelFault("speech_provider_required", "no evaluated speech profile is configured");
      if (!(chunk.durationSeconds > 0) || !Number.isFinite(chunk.durationSeconds))
        throw new ModelFault("invalid_input", "invalid chunk duration");
      const paid: { result?: SpeechResult } = {};
      let settled: SpeechResult | SpeechNotCharged;
      try {
        settled = await meter.run<SpeechResult | SpeechNotCharged>(chunk.durationSeconds * match.upperUSDPerSecond, async () => {
          let value: SpeechResult;
          try { value = await inner.transcribe(chunk, match.profile); }
          catch (fault) {
            if (fault instanceof SpeechNotCharged) return { value: fault, accountedUSD: 0 };
            throw fault;
          }
          paid.result = value;
          return { value, accountedUSD: value.accountedUSD };
        });
      } catch (fault) {
        // The provider returned and the charge is known, so the meter's refusal is the overrun freeze.
        const result = paid.result;
        if (result && fault instanceof ModelFault && fault.code === "budget_wait"
          && Number.isFinite(result.accountedUSD) && result.accountedUSD >= 0)
          return { ...result, budgetStop: fault.message };
        throw fault;
      }
      if (settled instanceof SpeechNotCharged) throw settled;
      return { ...settled, budgetStop: null };
    },
  } as MeteredSpeechPort;
  GUARDED.add(port);
  return port;
}
