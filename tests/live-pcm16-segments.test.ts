import assert from "node:assert/strict";
import test from "node:test";
import { createPcm16Segmenter, encodePcm16Wav, LIVE_SAMPLE_RATE } from "../apps/web/src/voice/pcm16-segments.js";
import { recordingLayout } from "../workers/gateway/src/student-recording-wav.js";
import { planRollingWindows } from "../packages/providers/src/rolling-transcription.js";
import { maiSpeechDurationFundable } from "../packages/providers/src/openrouter-speech.js";

const frames = (rate: number, seconds: number, size = 4096, value = (i: number) => Math.sin(i / 10) * 0.5) => {
  const out: Float32Array[] = [];
  let i = 0;
  for (let left = Math.round(rate * seconds); left > 0; left -= size) {
    const frame = new Float32Array(Math.min(size, left));
    for (let j = 0; j < frame.length; j++) frame[j] = value(i++);
    out.push(frame);
  }
  return out;
};

test("encoded WAV is accepted by the gateway's PCM16 validator with its exact duration", () => {
  const wav = encodePcm16Wav(new Int16Array(LIVE_SAMPLE_RATE * 3));
  assert.deepEqual(recordingLayout(wav), { seconds: 3, channels: 1, rate: 16000, frameSize: 2, dataStart: 44, dataSize: 96000 });
});

test("48 kHz microphone audio becomes 30-second, one-window segments and a trailing partial", () => {
  const segmenter = createPcm16Segmenter(48000);
  const segments = frames(48000, 65).flatMap(frame => segmenter.push(frame));
  const tail = segmenter.flush();
  assert.ok(tail);
  const all = [...segments, tail];
  assert.deepEqual(all.map(s => [s.index, s.offsetSeconds]), [[0, 0], [1, 30], [2, 60]]);
  for (const segment of all) {
    const layout = recordingLayout(segment.wav);
    assert.ok(layout, "gateway accepts segment " + segment.index);
    assert.equal(layout.seconds, segment.seconds);
    assert.equal(planRollingWindows(layout.seconds).length, 1);
  }
  assert.deepEqual(segments.map(s => s.seconds), [30, 30]);
  assert.ok(Math.abs(tail.seconds - 5) < 0.01, String(tail.seconds));
});

test("capture stops accepting audio at 120 seconds", () => {
  const segmenter = createPcm16Segmenter(44100);
  const segments = frames(44100, 130).flatMap(frame => segmenter.push(frame));
  assert.equal(segmenter.capped, true);
  assert.equal(segmenter.seconds, 120);
  assert.deepEqual(segments.map(s => s.seconds), [30, 30, 30, 30]);
  assert.equal(segmenter.flush(), undefined);
  assert.deepEqual(segmenter.push(new Float32Array(4096).fill(0.1)), []);
});

test("samples are clamped to int16 and NaN becomes silence", () => {
  const segmenter = createPcm16Segmenter(16000);
  const values = [2, -2, Number.NaN, 0.5];
  for (const frame of frames(16000, 2, 4096, i => values[i % 4]!)) segmenter.push(frame);
  const tail = segmenter.flush()!;
  const view = new DataView(tail.wav.buffer, 44);
  assert.deepEqual([0, 1, 2, 3].map(i => view.getInt16(i * 2, true)), [32767, -32768, 0, 16384]);
});

test("a short trailing tail and discarded audio are never uploaded", () => {
  const segmenter = createPcm16Segmenter(16000);
  for (const frame of frames(16000, 0.5)) segmenter.push(frame);
  assert.equal(segmenter.flush(), undefined);
  for (const frame of frames(16000, 3)) segmenter.push(frame);
  segmenter.discard();
  assert.equal(segmenter.flush(), undefined);
  assert.throws(() => createPcm16Segmenter(0), /sample rate/);
});

test("a trailing segment is padded with silence to a whole second so the speech route can fund it", () => {
  const segmenter = createPcm16Segmenter(16000);
  for (const frame of frames(16000, 4.3, 4096, () => 0.25)) segmenter.push(frame);
  const tail = segmenter.flush()!;
  assert.equal(tail.seconds, 5);
  assert.equal(recordingLayout(tail.wav)?.seconds, 5);
  assert.ok(maiSpeechDurationFundable(tail.seconds));
  const view = new DataView(tail.wav.buffer, 44);
  assert.equal(view.getInt16(2 * 16000 * 4, true), 8192);
  assert.equal(view.getInt16(2 * (16000 * 5 - 1), true), 0);
});
