import { createCaptureAcquisition } from "./acquire-capture.js";
import { RECORDING_LIMITS } from "./bounded-request.js";

export interface MicrophoneHandlers {
  ready(): void;
  frame(samples: Float32Array, sampleRate: number): void;
  failure(error: unknown): void;
  /** U107: the input stopped delivering sound without ending (the audio graph was interrupted, or the track muted).
   *  Frames that arrive meanwhile are silence the caller should not keep as recording. */
  stalled?(reason: "interrupted" | "muted"): void;
  /** U107: sound comes in again after stalled(). */
  resumed?(): void;
}
/** Opens the microphone; the returned function stops every track and closes the audio graph. */
export type Microphone = (handlers: MicrophoneHandlers) => () => void;

/** U107: failure(error) names: the track ended mid-capture (device removed or permission revoked), or the input stayed
 *  stalled past RECORDING_LIMITS.stallMs. */
export const TRACK_ENDED = "TrackEnded", INPUT_STALLED = "InputStalled";
const named = (name: string) => Object.assign(new Error(name), { name });

export function browserMicrophone(win: Window & typeof globalThis): Microphone {
  const acquisition = createCaptureAcquisition(() => win.navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  }));
  return handlers => {
    let closed = false, cancel: (() => void) | undefined, started = false;
    let interrupted = false, muted = false, resumeTried = false, bound: ReturnType<typeof setTimeout> | undefined;
    // Created inside the click so the browser lets the graph run.
    const context = new win.AudioContext();
    void context.resume().catch(() => {});
    const close = () => {
      if (closed) return;
      closed = true; clearTimeout(bound);
      cancel?.();
      void context.close().catch(() => {});
    };
    const fail = (error: unknown) => { if (!closed) { close(); handlers.failure(error); } };
    /** Stalled until both the graph runs and the track is unmuted; bounded, then a named failure. */
    const settle = () => {
      if (closed || !started) return;
      if (interrupted || muted) {
        if (bound === undefined) {
          handlers.stalled?.(interrupted ? "interrupted" : "muted");
          bound = setTimeout(() => fail(named(INPUT_STALLED)), RECORDING_LIMITS.stallMs);
        }
        // One resume for an interrupted graph; the OS may refuse it until its own interruption ends.
        if (interrupted && !resumeTried) { resumeTried = true; void context.resume().catch(() => {}); }
        return;
      }
      if (bound !== undefined) { clearTimeout(bound); bound = undefined; resumeTried = false; handlers.resumed?.(); }
    };
    context.addEventListener("statechange", () => { interrupted = context.state !== "running" && context.state !== "closed"; settle(); });
    cancel = acquisition.start({
      onReady(captured) {
        if (closed) return;
        const stream = captured as MediaStream;
        for (const track of stream.getAudioTracks()) {
          track.addEventListener("ended", () => fail(named(TRACK_ENDED)));
          track.addEventListener("mute", () => { muted = true; settle(); });
          track.addEventListener("unmute", () => { muted = false; settle(); });
        }
        const source = context.createMediaStreamSource(stream);
        const node = context.createScriptProcessor(4096, 1, 1), sink = context.createGain();
        sink.gain.value = 0;
        node.onaudioprocess = event => {
          if (!closed && bound === undefined) handlers.frame(new Float32Array(event.inputBuffer.getChannelData(0)), context.sampleRate);
        };
        source.connect(node); node.connect(sink); sink.connect(context.destination);
        started = true;
        handlers.ready();
      },
      onFailure: fail,
    });
    if (closed) cancel();
    return close;
  };
}
