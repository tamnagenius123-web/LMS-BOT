import { mountRecordingView } from "./recording-view.js";
import { createRecordingCoordinator, type RecordingPorts, type RecordingStatus } from "./recording-coordinator.js";

const messages: Record<RecordingStatus, string> = {
  idle: "녹음한 구간의 전사는 처리 완료 후 표시됩니다.",
  recording: "녹음한 구간의 전사는 처리 완료 후 표시됩니다.",
  transcribing: "전사 처리 중입니다. 결과가 도착하면 표시합니다.",
  released: "녹음을 멈췄습니다. 이미 요청한 전사의 서버 취소는 확인되지 않았습니다.",
  failed: "녹음 또는 전사에 실패했습니다. 동의 후 다시 시작해 주세요.",
  "cleanup-failed": "녹음 정리를 확인할 수 없습니다. 연결을 다시 확인해 주세요.",
};

/** The ordinary workspace mounts this even when capture/transport is unavailable. */
export function mountStudentRecording(root: HTMLElement, ports?: RecordingPorts) {
  const doc = root.ownerDocument;
  const title = doc.createElement("h2");
  title.textContent = "녹음 및 전사";
  const status = doc.createElement("p");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.setAttribute("data-recording-status", "");
  const controls = doc.createElement("div");
  root.append(title, status, controls);
  let disposed = false, invalidated = false, viewGeneration = 0;
  let disposeView = () => {};
  const coordinator = ports ? createRecordingCoordinator(ports, state => {
    if (disposed || invalidated) return;
    if (state === "cleanup-failed") {
      invalidate();
      status.textContent = messages[state];
      return;
    }
    status.textContent = messages[state];
    if (state !== "failed") return;
    const current = viewGeneration;
    // capture.start may fail before mountRecordingView has returned its disposer.
    queueMicrotask(() => {
      if (disposed || invalidated || current !== viewGeneration) return;
      disposeView();
      controls.replaceChildren();
      paint();
      status.textContent = messages.failed;
    });
  }) : undefined;

  function paint() {
    ++viewGeneration;
    disposeView = mountRecordingView(controls, {
      enabled: !!coordinator && !invalidated,
      adapter: coordinator ?? { start() { throw new Error("recording unavailable"); } },
    });
  }
  status.textContent = ports ? messages.idle : "녹음 연결을 사용할 수 없습니다.";
  paint();

  function invalidate() {
    if (disposed || invalidated) return;
    invalidated = true;
    ++viewGeneration;
    coordinator?.dispose();
    disposeView();
    controls.replaceChildren();
    paint();
    status.textContent = "녹음 연결을 다시 확인해 주세요.";
  }
  doc.defaultView?.addEventListener("pagehide", invalidate);
  return {
    invalidate,
    dispose() {
      if (disposed) return;
      disposed = true;
      ++viewGeneration;
      doc.defaultView?.removeEventListener("pagehide", invalidate);
      coordinator?.dispose();
      disposeView();
      root.replaceChildren();
    },
  };
}
