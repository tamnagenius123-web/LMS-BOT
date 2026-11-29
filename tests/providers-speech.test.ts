import test from "node:test";
import assert from "node:assert/strict";
import { usableSpeechProfile } from "../packages/contracts/src/speech.js";
import type { SpeechChunk, SpeechPort, SpeechProfile, SpeechResult, VerifiedSpeechProfile } from "../packages/contracts/src/speech.js";
import { ModelFault } from "../packages/contracts/src/model.js";
import type { PaidMeter } from "../packages/contracts/src/model.js";
import { guardedSpeechPort } from "../packages/providers/src/speech-gate.js";

// Synthetic fixtures only — the profile model string is a fixture label, not a
// claim about the evaluated live profile (ORIGINALS_FIELDS §8; the live
// adapter is covered in tests/providers-openrouter-speech.test.ts).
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
// The server-side record of evaluated profiles; the rate is a fixture, not a real price.
const verified: readonly VerifiedSpeechProfile[] = [{ profile: usableProfile, upperUSDPerSecond: 0.01 }];
function countingPort(): { port: SpeechPort; calls: () => number } {
  let calls = 0;
  const port: SpeechPort = {
    async transcribe(c: SpeechChunk): Promise<SpeechResult> {
      calls += 1;
      return { chunk: c, text: "fixture transcript", words: [], accountedUSD: 0.2, providerRequestId: "fixture-req" };
    },
  };
  return { port, calls: () => calls };
}
function recordingMeter(refuse = false) {
  const bounds: number[] = [], settled: number[] = [];
  const meter: PaidMeter = {
    async run(boundUSD, call) {
      bounds.push(boundUSD);
      if (refuse) throw new ModelFault("budget_wait", "fixture cap reached");
      const { value, accountedUSD } = await call();
      settled.push(accountedUSD);
      return value;
    },
  };
  return { meter, bounds, settled };
}
const speechRequired = (error: unknown) => error instanceof ModelFault && error.code === "speech_provider_required";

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
  const inner = countingPort(), metered = recordingMeter();
  const guarded = guardedSpeechPort(inner.port, metered.meter, verified);
  await assert.rejects(guarded.transcribe(chunk, { ...usableProfile, evaluated: false }), speechRequired);
  assert.equal(inner.calls(), 0);
  assert.deepEqual(metered.bounds, []);
});

test("a caller-supplied profile claiming evaluation is refused unless the server verified exactly that profile", async () => {
  const inner = countingPort(), metered = recordingMeter();
  await assert.rejects(guardedSpeechPort(inner.port, metered.meter, []).transcribe(chunk, usableProfile), speechRequired);
  const guarded = guardedSpeechPort(inner.port, metered.meter, verified);
  await assert.rejects(guarded.transcribe(chunk, { ...usableProfile, id: "self-declared" }), speechRequired);
  await assert.rejects(guarded.transcribe(chunk, { ...usableProfile, model: "another-model" }), speechRequired);
  assert.equal(inner.calls(), 0);
  assert.deepEqual(metered.bounds, []);
});

test("a verified profile is dispatched through the paid meter with a duration bound and settles the actual charge", async () => {
  const inner = countingPort(), metered = recordingMeter();
  const result = await guardedSpeechPort(inner.port, metered.meter, verified).transcribe(chunk, { ...usableProfile });
  assert.equal(result.text, "fixture transcript");
  assert.equal(inner.calls(), 1);
  assert.deepEqual(metered.bounds, [30 * 0.01]);
  assert.deepEqual(metered.settled, [0.2]);
});

test("speech is not sent when the meter refuses or the bound cannot be computed", async () => {
  const inner = countingPort();
  await assert.rejects(guardedSpeechPort(inner.port, recordingMeter(true).meter, verified).transcribe(chunk, usableProfile),
    (error: unknown) => error instanceof ModelFault && error.code === "budget_wait");
  const unpriced = recordingMeter();
  await assert.rejects(guardedSpeechPort(inner.port, unpriced.meter, [{ profile: usableProfile, upperUSDPerSecond: 0 }])
    .transcribe(chunk, usableProfile), speechRequired);
  await assert.rejects(guardedSpeechPort(inner.port, unpriced.meter, verified)
    .transcribe({ ...chunk, durationSeconds: Number.NaN }, usableProfile), (error: unknown) => error instanceof ModelFault);
  assert.equal(inner.calls(), 0);
  assert.deepEqual(unpriced.bounds, []);
});
