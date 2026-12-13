import {
  grantConsent, interruptCapture, openCapture, pauseCapture, startCapture, stopCapture,
  type CaptureState,
} from "../../../../packages/core/src/capture-session.js";

/** A display seam for already-authorized capture. No microphone or network defaults. */
export interface RecordingAdapter {
  start(onText: (text: string) => void): () => void;
}

export interface RecordingViewOptions {
  enabled?: boolean;
  adapter: RecordingAdapter;
}

const statusLabel: Record<CaptureState, string> = {
  idle: "녹음 동의 대기", consented: "녹음 준비", recording: "녹음 중",
  paused: "일시 중지", stopped: "녹음 중지됨",
};

export function mountRecordingView(root: HTMLElement, options: RecordingViewOptions): () => void {
  const doc = root.ownerDocument;
  const enabled = options.enabled === true;
  let session = openCapture();
  let generation = 0;
  let release: (() => void) | undefined;
  let disposed = false;
  let error: string | undefined;
  const panel = doc.createElement("section");
  const status = doc.createElement("p");
  status.setAttribute("role", "status");
  const transcript = doc.createElement("pre");
  transcript.setAttribute("data-recording-transcript", "");
  transcript.style?.setProperty("white-space", "pre-wrap");

  function button(label: string, action: () => void) {
    const element = doc.createElement("button");
    element.type = "button";
    element.textContent = label;
    element.addEventListener("click", () => {
      if (enabled && !disposed && !element.disabled) action();
    });
    panel.append(element);
    return element;
  }

  function cleanup() {
    generation++;
    const previous = release;
    release = undefined;
    try {
      previous?.();
    } catch {
      error = "녹음 정리 실패";
    }
  }

  const consent = button("녹음에 동의합니다", () => {
    if (session.state !== "idle") return;
    session = grantConsent(session);
    render();
  });

  const start = button("녹음 시작", () => {
    if (session.state !== "consented" && session.state !== "paused") return;
    session = startCapture(session);
    error = undefined;
    const current = ++generation;
    try {
      const nextRelease = options.adapter.start(text => {
        if (disposed || current !== generation || session.state !== "recording") return;
        const existing = transcript.textContent;
        transcript.textContent = existing ? existing + "\n" + text : text;
      });
      if (disposed || current !== generation) nextRelease();
      else release = nextRelease;
    } catch {
      if (!disposed && current === generation) {
        session = interruptCapture(session);
        cleanup();
        transcript.textContent = "";
        error = "녹음을 시작할 수 없습니다";
      }
    }
    render();
  });

  const pause = button("일시 중지", () => {
    if (session.state !== "recording") return;
    session = pauseCapture(session);
    cleanup();
    render();
  });

  const stop = button("녹음 중지", () => {
    if (session.state !== "recording" && session.state !== "paused") return;
    session = stopCapture(session);
    cleanup();
    render();
  });

  const interrupt = button("녹음 중단", () => {
    if (session.state !== "recording" && session.state !== "paused") return;
    session = interruptCapture(session);
    cleanup();
    transcript.textContent = "";
    render();
  });

  function render() {
    status.textContent = !enabled ? "녹음 기능 미연결" : error ?? statusLabel[session.state];
    consent.disabled = !enabled || session.state !== "idle";
    start.disabled = !enabled || (session.state !== "consented" && session.state !== "paused");
    pause.disabled = !enabled || session.state !== "recording";
    stop.disabled = !enabled || (session.state !== "recording" && session.state !== "paused");
    interrupt.disabled = stop.disabled;
  }

  panel.append(status, transcript);
  root.append(panel);
  render();

  return () => {
    if (disposed) return;
    disposed = true;
    cleanup();
    panel.remove();
  };
}
