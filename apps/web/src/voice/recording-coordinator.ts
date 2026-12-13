import { artifactRef, refKey, sameTenantRef, type ArtifactRef } from "../../../../packages/contracts/src/artifacts.js";
import { planRollingWindows, type RollingFragment } from "../../../../packages/providers/src/rolling-transcription.js";
import type { RecordingAdapter } from "./recording-view.js";

export interface CommittedRecording { recording: ArtifactRef; totalSeconds: number }
export interface RecordingPorts {
  tenantId: string;
  capture: { start(onRecording: (input: CommittedRecording) => void, onError: (error: unknown) => void): () => void };
  transcribe(input: CommittedRecording): Promise<{ recording: ArtifactRef; fragments: RollingFragment[] }>;
}
export type RecordingStatus = "idle" | "recording" | "transcribing" | "released" | "failed" | "cleanup-failed";

interface CaptureGeneration {
  epoch: number;
  onText: (text: string) => void;
  accepted: Map<string, number>;
  release?: () => void;
  cleanupRequested: boolean;
  releaseCalled: boolean;
}

export function transcriptTexts(result: Awaited<ReturnType<RecordingPorts["transcribe"]>>, input: CommittedRecording): string[] {
  const original = refKey(input.recording), tenant = input.recording.tenantId;
  if (!result || !sameTenantRef(result.recording, tenant) || refKey(result.recording) !== original
      || !Array.isArray(result.fragments)
      || result.fragments.length !== planRollingWindows(input.totalSeconds).length) throw new Error("recording result mismatch");
  const refs = new Set<string>();
  return result.fragments.map((fragment, index) => {
    if (!fragment || fragment.index !== index || typeof fragment.text !== "string"
        || !sameTenantRef(fragment.recording, tenant) || refKey(fragment.recording) !== original
        || !sameTenantRef(fragment.transcript, tenant)
        || fragment.transcript.artifactId === input.recording.artifactId
        || refs.has(refKey(fragment.transcript))) throw new Error("recording fragment mismatch");
    refs.add(refKey(fragment.transcript));
    return fragment.text;
  });
}

// Capture starts only through the consent-gated view. Released means local
// capture ended; an already-dispatched transcription may still be running.
export function createRecordingCoordinator(
  ports: RecordingPorts, onStatus: (status: RecordingStatus) => void,
): RecordingAdapter & { dispose(): void } {
  if (!ports.tenantId.trim()) throw new Error("recording tenant is missing");
  const tenantId = ports.tenantId;
  let epoch = 0, disposed = false, sending = false;
  let active: CaptureGeneration | undefined;
  let queue: Array<{ run: CaptureGeneration; input: CommittedRecording }> = [];
  // Retain dispatched identities across pause/resume, including unknown outcomes.
  const dispatched = new Map<string, number>();
  const current = (run: CaptureGeneration) => !disposed && active === run && epoch === run.epoch;

  function releaseCapture(run: CaptureGeneration): boolean {
    if (run.release && !run.releaseCalled) {
      run.releaseCalled = true;
      try { run.release(); }
      catch {
        disposed = true;
        queue = [];
        const other = active;
        active = undefined;
        epoch++;
        if (other && other !== run) {
          other.cleanupRequested = true;
          releaseCapture(other);
        }
        onStatus("cleanup-failed");
        return false;
      }
    }
    return true;
  }

  function finish(run: CaptureGeneration, status: "released" | "failed") {
    if (active !== run) return;
    active = undefined;
    epoch++;
    queue = queue.filter(item => item.run !== run);
    run.cleanupRequested = true;
    if (releaseCapture(run)) onStatus(status);
  }

  async function drain() {
    if (sending) return;
    sending = true;
    try {
      while (queue.length) {
        const { run, input } = queue.shift()!;
        if (!current(run)) continue;
        try {
          onStatus("transcribing");
          if (!current(run)) continue;
          dispatched.set(refKey(input.recording), input.totalSeconds);
          const result = await ports.transcribe(input);
          if (!current(run)) continue;
          const texts = transcriptTexts(result, input);
          for (const text of texts) {
            if (!current(run)) break;
            run.onText(text);
          }
          if (current(run)) onStatus("recording");
        } catch { finish(run, "failed"); }
      }
    } finally { sending = false; }
  }

  function receive(run: CaptureGeneration, input: CommittedRecording) {
    if (!current(run)) return;
    try {
      if (!input || !sameTenantRef(input.recording, tenantId)
          || !Number.isFinite(input.totalSeconds) || input.totalSeconds <= 0) throw new Error("invalid recording");
      const key = refKey(input.recording), prior = dispatched.get(key) ?? run.accepted.get(key);
      if (prior !== undefined) {
        if (prior !== input.totalSeconds) throw new Error("recording revision changed");
        return;
      }
      const snapshot = Object.freeze({ recording: Object.freeze(artifactRef(input.recording)), totalSeconds: input.totalSeconds });
      run.accepted.set(key, snapshot.totalSeconds);
      queue.push({ run, input: snapshot });
      // Defer until capture.start returns, so synchronous capture failure wins.
      void Promise.resolve().then(drain);
    } catch { finish(run, "failed"); }
  }

  return {
    start(onText) {
      if (disposed) throw new Error("recording coordinator is disposed");
      if (active) throw new Error("capture is already active");
      const run: CaptureGeneration = {
        epoch: ++epoch, onText, accepted: new Map(), cleanupRequested: false, releaseCalled: false,
      };
      active = run;
      onStatus("recording");
      if (current(run)) {
        try {
          run.release = ports.capture.start(input => receive(run, input), () => finish(run, "failed"));
          if (run.cleanupRequested) releaseCapture(run);
        } catch (error) {
          finish(run, "failed");
          throw error;
        }
      }
      return () => finish(run, "released");
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (active) finish(active, "released");
    },
  };
}
