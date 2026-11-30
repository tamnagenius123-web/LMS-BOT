import { mountStudentLive } from "../apps/web/src/student-live.js";
import type { CommittedRecording, RecordingPorts } from "../apps/web/src/voice/recording-coordinator.js";

// Synthetic capture enters the same callback as an authorized media adapter;
// transcription crosses a real fetch boundary to the harness's loopback server.
let capture: ((input: CommittedRecording) => void) | undefined;
const state = { starts: 0, releases: 0, finished: 0 };
const ports: RecordingPorts = {
  tenantId: "recording-browser-fixture",
  capture: {
    start(onRecording) {
      capture = onRecording;
      state.starts++;
      return () => { capture = undefined; state.releases++; };
    },
  },
  async transcribe(input) {
    try {
      const response = await fetch("/fixture/recording", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
      });
      if (!response.ok) throw new Error("Synthetic transport failed");
      return await response.json();
    } finally { state.finished++; }
  },
};
mountStudentLive(document, { recording: ports });
Object.assign(window, {
  recordingFixture: {
    state,
    emit(artifactId: string, totalSeconds: number) {
      if (!capture) throw new Error("Synthetic capture is not active");
      capture({ recording: { tenantId: ports.tenantId, artifactId, revisionId: "synthetic-r1" }, totalSeconds });
    },
  },
});
