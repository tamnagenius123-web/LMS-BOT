import test from "node:test";
import assert from "node:assert/strict";
import { usableSpeechProfile } from "../packages/contracts/src/speech.js";
import type { SpeechChunk, SpeechPort, SpeechProfile, SpeechResult } from "../packages/contracts/src/speech.js";
import { ModelFault } from "../packages/contracts/src/model.js";
import { guardedSpeechPort } from "../packages/providers/src/speech-gate.js";

// Synthetic fixtures only — the profile model string is a fixture label, not a
// claim that any real STT profile has been evaluated (that decision is open).
const usableProfile: SpeechProfile = {
  id: "synthetic-profile", provider: "openai", model: "synthetic-profile-model",
  evaluated: true, diarization: true, wordTimestamps: true, cleanedText: true,
  pricingRevision: "synthetic-2026-11-29",
};
const chunk: SpeechChunk = {
  tenantId: "tenant-a",
  recording: { tenantId: "tenant-a", artifactId: "rec-1", revisionId: "rev-1" },
  index: 0, offsetSeconds: 0, durationSeconds: 30,
  audio: { tenantId: "tenant-a", artifactId: "chunk-1", revisionId: "rev-1" },
};
function countingPort(): { port: SpeechPort; calls: () => number } {
  let calls = 0;
  const port: SpeechPort = {
    async transcribe(c: SpeechChunk): Promise<SpeechResult> {
      calls += 1;
      return { chunk: c, text: "fixture transcript", words: [], accountedUSD: 0, providerRequestId: "fixture-req" };
    },
  };
  return { port, calls: () => calls };
}

test("usableSpeechProfile requires evaluation, model, pricing revision and all text features", () => {
  assert.equal(usableSpeechProfile(usableProfile), true);
  assert.equal(usableSpeechProfile({ ...usableProfile, evaluated: false }), false);
  assert.equal(usableSpeechProfile({ ...usableProfile, model: "" }), false);
  assert.equal(usableSpeechProfile({ ...usableProfile, pricingRevision: "" }), false);
  assert.equal(usableSpeechProfile({ ...usableProfile, diarization: false }), false);
  assert.equal(usableSpeechProfile({ ...usableProfile, wordTimestamps: false }), false);
  assert.equal(usableSpeechProfile({ ...usableProfile, cleanedText: false }), false);
});

test("guarded speech port fails before sending when the profile is unavailable", async () => {
  const inner = countingPort();
  const guarded = guardedSpeechPort(inner.port);
  await assert.rejects(
    guarded.transcribe(chunk, { ...usableProfile, evaluated: false }),
    (error: unknown) => error instanceof ModelFault && error.code === "speech_provider_required",
  );
  assert.equal(inner.calls(), 0);
});

test("guarded speech port delegates when the profile is usable", async () => {
  const inner = countingPort();
  const guarded = guardedSpeechPort(inner.port);
  const result = await guarded.transcribe(chunk, usableProfile);
  assert.equal(result.text, "fixture transcript");
  assert.equal(inner.calls(), 1);
});
