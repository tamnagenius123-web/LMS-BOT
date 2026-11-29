import assert from "node:assert/strict";
import test from "node:test";
import type { PaidMeter } from "../packages/contracts/src/model.js";
import type { SpeechChunk, SpeechPort, SpeechResult } from "../packages/contracts/src/speech.js";
import {
  MAI_TRANSCRIBE_PROFILE, VERIFIED_SPEECH_PROFILES,
} from "../packages/providers/src/openrouter-speech.js";
import {
  planRollingWindows, transcribeRollingRecording, type RollingWindow,
} from "../packages/providers/src/rolling-transcription.js";
import { guardedSpeechPort } from "../packages/providers/src/speech-gate.js";

const recording = { tenantId: "tenant-a", artifactId: "recordings/lecture", revisionId: "r1" };

const meter: PaidMeter = {
  async run(_bound, call) {
    return (await call()).value;
  },
};

function chunkFor(window: RollingWindow): SpeechChunk {
  return {
    tenantId: recording.tenantId, recording, index: window.index,
    offsetSeconds: window.offsetSeconds, durationSeconds: window.durationSeconds,
    audio: { tenantId: recording.tenantId, artifactId: `recordings/lecture/audio-${window.index}`, revisionId: `c${window.index}` },
  };
}

test("a 70-second recording is 30-second windows with 2 seconds of overlap", () => {
  const windows = planRollingWindows(70);
  assert.deepEqual(windows.map(window => [window.offsetSeconds, window.durationSeconds, window.overlapSeconds]), [
    [0, 30, 2], [28, 30, 2], [56, 14, 0],
  ]);
  assert.deepEqual(planRollingWindows(30).map(window => window.overlapSeconds), [0]);
});

test("each window is transcribed through the guarded port, and the fragment is not the recording", async () => {
  const seen: number[] = [];
  const inner: SpeechPort = {
    async transcribe(chunk): Promise<SpeechResult> {
      seen.push(chunk.index);
      return { chunk, text: `frag-${chunk.index}`, words: [], accountedUSD: 0.01, providerRequestId: "req" };
    },
  };
  const port = guardedSpeechPort(inner, meter, VERIFIED_SPEECH_PROFILES);
  const result = await transcribeRollingRecording(
    { recording, totalSeconds: 70 }, port, MAI_TRANSCRIBE_PROFILE, chunkFor,
  );
  assert.deepEqual(seen, [0, 1, 2]);
  assert.deepEqual(result.recording, recording);
  assert.deepEqual(result.fragments.map(fragment => fragment.text), ["frag-0", "frag-1", "frag-2"]);
  for (const fragment of result.fragments) {
    assert.notEqual(fragment.transcript.artifactId, recording.artifactId);
    assert.equal(fragment.recording.artifactId, recording.artifactId);
  }
});

test("an unguarded port or a live session transcribes nothing", async () => {
  let calls = 0;
  const audio = (window: RollingWindow): SpeechChunk => {
    calls += 1;
    return chunkFor(window);
  };
  await assert.rejects(
    transcribeRollingRecording({ recording, totalSeconds: 30 }, { transcribe: async () => { throw new Error("no"); } } as never, MAI_TRANSCRIBE_PROFILE, audio),
    /guarded speech port/,
  );
  await assert.rejects(
    transcribeRollingRecording({ recording, totalSeconds: 30, liveSessionId: "live-1" }, guardedSpeechPort({ async transcribe() { throw new Error("no"); } }, meter, VERIFIED_SPEECH_PROFILES), MAI_TRANSCRIBE_PROFILE, audio),
    /retired live session/,
  );
  assert.equal(calls, 0);
});
