import type { ArtifactRef } from "../../contracts/src/artifacts.js";
import type { MeteredSpeechPort, SpeechChunk, SpeechProfile } from "../../contracts/src/speech.js";
import { isGuardedSpeechPort } from "./speech-gate.js";

// Rolling transcription (VX04). Audio is cut into 30-second windows with
// 2 seconds of overlap, then each window goes through the guarded speech
// port. Fragments are separate derived addresses. The recording artifact
// is not rewritten, and no GPT-Live session is created.

export const ROLLING_WINDOW_SECONDS = 30;
export const ROLLING_OVERLAP_SECONDS = 2;

const LIVE = new Set(["liveSessionId", "turns", "turnId", "toolIntent", "gptLive"]);

export interface RollingWindow {
  index: number;
  offsetSeconds: number;
  durationSeconds: number;
  overlapSeconds: number;
}

export interface RollingFragment {
  index: number;
  text: string;
  recording: ArtifactRef;
  transcript: ArtifactRef;
}

export function planRollingWindows(totalSeconds: number): RollingWindow[] {
  if (!(totalSeconds > 0) || !Number.isFinite(totalSeconds)) throw new Error("recording duration is missing");
  const windows: RollingWindow[] = [];
  let offset = 0;
  while (offset < totalSeconds) {
    const remaining = totalSeconds - offset;
    const last = remaining <= ROLLING_WINDOW_SECONDS;
    const duration = last ? remaining : ROLLING_WINDOW_SECONDS;
    const overlap = last ? 0 : ROLLING_OVERLAP_SECONDS;
    windows.push({ index: windows.length, offsetSeconds: offset, durationSeconds: duration, overlapSeconds: overlap });
    if (last) break;
    offset += duration - overlap;
  }
  return windows;
}

function rejectLive(value: object): void {
  for (const key of Object.keys(value)) {
    if (LIVE.has(key)) throw new Error("retired live session");
  }
}

export async function transcribeRollingRecording(
  request: { recording: ArtifactRef; totalSeconds: number } & Record<string, unknown>,
  port: MeteredSpeechPort,
  profile: SpeechProfile,
  audioFor: (window: RollingWindow) => SpeechChunk,
): Promise<{ recording: ArtifactRef; fragments: RollingFragment[] }> {
  rejectLive(request);
  if (!isGuardedSpeechPort(port)) throw new Error("transcription requires the guarded speech port");
  const recording = request.recording;
  const windows = planRollingWindows(request.totalSeconds);
  const fragments: RollingFragment[] = [];
  for (const window of windows) {
    const chunk = audioFor(window);
    if (chunk.tenantId !== recording.tenantId || chunk.recording.artifactId !== recording.artifactId
      || chunk.index !== window.index || chunk.offsetSeconds !== window.offsetSeconds
      || chunk.durationSeconds !== window.durationSeconds)
      throw new Error("chunk does not match the rolling window");
    const result = await port.transcribe(chunk, profile);
    const transcript: ArtifactRef = {
      tenantId: recording.tenantId,
      artifactId: `${recording.artifactId}#transcript-${window.index}`,
      revisionId: chunk.audio.revisionId,
    };
    if (transcript.artifactId === recording.artifactId) throw new Error("transcript reuses the recording address");
    fragments.push({
      index: window.index, text: result.text,
      recording: { tenantId: recording.tenantId, artifactId: recording.artifactId, revisionId: recording.revisionId },
      transcript,
    });
  }
  return {
    recording: { tenantId: recording.tenantId, artifactId: recording.artifactId, revisionId: recording.revisionId },
    fragments,
  };
}
