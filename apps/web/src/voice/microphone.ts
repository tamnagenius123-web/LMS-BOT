import { createCaptureAcquisition } from "./acquire-capture.js";

export interface MicrophoneHandlers {
  ready(): void;
  frame(samples: Float32Array, sampleRate: number): void;
  failure(error: unknown): void;
}
/** Opens the microphone; the returned function stops every track and closes the audio graph. */
export type Microphone = (handlers: MicrophoneHandlers) => () => void;

export function browserMicrophone(win: Window & typeof globalThis): Microphone {
  const acquisition = createCaptureAcquisition(() => win.navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  }));
  return handlers => {
    let closed = false, cancel: (() => void) | undefined;
    // Created inside the click so the browser lets the graph run.
    const context = new win.AudioContext();
    void context.resume().catch(() => {});
    const close = () => {
      if (closed) return;
      closed = true;
      cancel?.();
      void context.close().catch(() => {});
    };
    const fail = (error: unknown) => { if (!closed) { close(); handlers.failure(error); } };
    cancel = acquisition.start({
      onReady(captured) {
        if (closed) return;
        const stream = captured as MediaStream;
        for (const track of stream.getAudioTracks()) track.addEventListener("ended", () => fail(new Error("track ended")));
        const source = context.createMediaStreamSource(stream);
        const node = context.createScriptProcessor(4096, 1, 1), mute = context.createGain();
        mute.gain.value = 0;
        node.onaudioprocess = event => {
          if (!closed) handlers.frame(new Float32Array(event.inputBuffer.getChannelData(0)), context.sampleRate);
        };
        source.connect(node); node.connect(mute); mute.connect(context.destination);
        handlers.ready();
      },
      onFailure: fail,
    });
    if (closed) cancel();
    return close;
  };
}
