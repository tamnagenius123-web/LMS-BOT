import { ROLLING_WINDOW_SECONDS } from "../../../../packages/providers/src/rolling-transcription.js";

// Live microphone audio -> PCM16 mono WAV segments for the #902 upload path
// (POST /api/student/recordings). Segments match the 30-second rolling window,
// so each uploaded original is transcribed as exactly one window.

export const LIVE_SAMPLE_RATE = 16000;
export const LIVE_SEGMENT_SECONDS = ROLLING_WINDOW_SECONDS;
export const LIVE_CAP_SECONDS = 120;
/** A trailing segment shorter than this is dropped rather than uploaded. */
export const LIVE_MIN_TAIL_SECONDS = 1;

export interface Pcm16Segment {
  index: number;
  offsetSeconds: number;
  seconds: number;
  wav: Uint8Array;
}

export function encodePcm16Wav(samples: Int16Array, rate = LIVE_SAMPLE_RATE): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const tag = (at: number, text: string) => { for (let i = 0; i < 4; i++) bytes[at + i] = text.charCodeAt(i); };
  tag(0, "RIFF"); view.setUint32(4, bytes.length - 8, true); tag(8, "WAVE");
  tag(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  tag(36, "data"); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, samples[i]!, true);
  return bytes;
}

const clean = (value: number) => !(value === value) ? 0 : value < -1 ? -1 : value > 1 ? 1 : value;
const toInt16 = (s: number) => Math.round(s < 0 ? s * 0x8000 : s * 0x7fff);

/** Resamples (linear) to 16 kHz mono, cuts 30-second segments, and stops accepting audio at 120 seconds. */
export function createPcm16Segmenter(inputRate: number) {
  if (!Number.isFinite(inputRate) || inputRate < 8000 || inputRate > 192000) throw new Error("unsupported sample rate");
  const step = inputRate / LIVE_SAMPLE_RATE;
  const segmentSamples = LIVE_SEGMENT_SECONDS * LIVE_SAMPLE_RATE, capSamples = LIVE_CAP_SECONDS * LIVE_SAMPLE_RATE;
  let buffer = new Int16Array(segmentSamples), filled = 0, total = 0, index = 0;
  let position = 0, previous = 0, started = false;

  function cut(): Pcm16Segment {
    const seconds = filled / LIVE_SAMPLE_RATE;
    const segment = { index, offsetSeconds: index * LIVE_SEGMENT_SECONDS, seconds, wav: encodePcm16Wav(buffer.subarray(0, filled)) };
    index++; filled = 0; buffer = new Int16Array(segmentSamples);
    return segment;
  }

  return {
    get seconds() { return total / LIVE_SAMPLE_RATE; },
    get capped() { return total >= capSamples; },
    /** Returns the segments completed by this frame. */
    push(frame: Float32Array): Pcm16Segment[] {
      const done: Pcm16Segment[] = [];
      if (!frame.length || total >= capSamples) return done;
      if (!started) { started = true; previous = clean(frame[0]!); }
      while (position < frame.length - 1 && total < capSamples) {
        const at = Math.floor(position), fraction = position - at;
        const a = at < 0 ? previous : clean(frame[at]!), b = clean(frame[at + 1]!);
        buffer[filled++] = toInt16(a + (b - a) * fraction);
        total++;
        position += step;
        if (filled === segmentSamples) done.push(cut());
      }
      position -= frame.length;
      previous = clean(frame[frame.length - 1]!);
      return done;
    },
    /** The trailing partial segment, if long enough, padded with silence to a whole second:
     * MAI bills whole seconds, and the speech route only funds a window it can bound. */
    flush(): Pcm16Segment | undefined {
      if (filled < LIVE_MIN_TAIL_SECONDS * LIVE_SAMPLE_RATE) { filled = 0; return undefined; }
      filled = Math.ceil(filled / LIVE_SAMPLE_RATE) * LIVE_SAMPLE_RATE;
      return cut();
    },
    discard() { filled = 0; },
  };
}
