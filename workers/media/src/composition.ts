import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type {
  AudioCommandPort, AudioProbePort, DownloadPort, ItemSourcePort, MediaProbePort, VideoResolverPort,
} from "../../../packages/contracts/src/media.js";
import type { MeteredSpeechPort } from "../../../packages/contracts/src/speech.js";
import type { DomainSpeechBinding, PaidEnvelope } from "../../../packages/contracts/src/domain-paid.js";
import { boundDomainSpeech } from "../../../packages/providers/src/speech-gate.js";
import type { FrameCommandPort } from "../../../packages/contracts/src/media-highlights.js";
import type { DomainWorkerPorts } from "../../../packages/core/src/worker-entrypoint.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import { MediaDownloadStore, completeDownloadAction, prepareDownloadAction } from "./download.js";
import { MediaAudioStore, extractAudioAction } from "./extract-audio.js";
import { VideoResolutionStore, commonsVideoResolver, resolveVideoAction, vaultItemSource } from "./resolve-video.js";
import { MediaStitchStore, stitchTranscriptAction } from "./stitch.js";
import { MediaTranscribeStore, transcribeChunksAction } from "./transcribe.js";
import { MediaFrameStore, captureFramesAction } from "./capture-frames.js";
import { OfflineHandoffStore, handoffOfflineRecordingAction } from "./offline-handoff.js";
import { OfflineUploadStore, attributeOfflineRecordingAction } from "./offline-upload.js";

// The media worker's composition ports. Stitching and video resolution run
// over the vault alone; every other registration is built only when the provider and
// host ports it needs are bound (download and audio extraction also
// need a local workdir, which a deployment unit supplies).
export interface MediaPorts extends DomainWorkerPorts {
  SPEECH?: MeteredSpeechPort;
  DOMAIN_SPEECH?: DomainSpeechBinding;
  DOWNLOAD?: DownloadPort;
  DOWNLOAD_PROBE?: MediaProbePort;
  AUDIO_COMMANDS?: AudioCommandPort;
  AUDIO_PROBE?: AudioProbePort;
  FRAME_COMMANDS?: FrameCommandPort;
  ITEM_SOURCE?: ItemSourcePort;
  VIDEO_RESOLVER?: VideoResolverPort;
  WORKDIR?: string;
  RELEASE?: string;
  MEDIA_PART_BYTES?: string;               // LV03 part route (part-route.ts)
  MEDIA_REQUEST_BODY_LIMIT_BYTES?: string;
}

export function composeMediaActions(
  env: MediaPorts,
  envelope?: PaidEnvelope,
): ReadonlyMap<string, ActionRegistration<unknown, unknown>> | null {
  if (!env.OBJECTS) return null;
  const now = (): string => new Date().toISOString();
  const release = env.RELEASE ?? "local";
  const vault = new VaultStore(env.OBJECTS);
  const registrations: ActionRegistration<unknown, unknown>[] = [
    stitchTranscriptAction(new MediaStitchStore({ vault, now, release })),
    attributeOfflineRecordingAction(new OfflineUploadStore({ vault, objects: env.OBJECTS, now, release })),
  ];
  // The offline handoff probes the uploaded original locally, like U36's completion.
  if (env.DOWNLOAD_PROBE && env.WORKDIR) registrations.push(handoffOfflineRecordingAction(new OfflineHandoffStore({
    vault, objects: env.OBJECTS, now, release, probe: env.DOWNLOAD_PROBE, workdir: env.WORKDIR })));
  if (env.DOWNLOAD && env.DOWNLOAD_PROBE && env.WORKDIR) {
    const store = new MediaDownloadStore({
      vault, objects: env.OBJECTS, download: env.DOWNLOAD, probe: env.DOWNLOAD_PROBE,
      workdir: env.WORKDIR, now, release,
    });
    registrations.push(prepareDownloadAction(store), completeDownloadAction(store));
  }
  if (env.AUDIO_COMMANDS && env.AUDIO_PROBE && env.WORKDIR) {
    const store = new MediaAudioStore({
      vault, objects: env.OBJECTS, commands: env.AUDIO_COMMANDS, probe: env.AUDIO_PROBE,
      workdir: env.WORKDIR, now, release,
    });
    registrations.push(extractAudioAction(store));
  }
  // Resolution needs no host: by default it reads committed vault revisions and applies the
  // measured Commons rule (LV01). An injected port replaces either default.
  registrations.push(resolveVideoAction(new VideoResolutionStore({
    vault, items: env.ITEM_SOURCE ?? vaultItemSource(vault), resolver: env.VIDEO_RESOLVER ?? commonsVideoResolver,
    now, release,
  })));
  const speech = env.SPEECH ?? boundDomainSpeech(env.DOMAIN_SPEECH, envelope);
  if (speech) {
    const store = new MediaTranscribeStore({ vault, speech, now, release });
    registrations.push(transcribeChunksAction(store));
  }
  if (env.FRAME_COMMANDS && env.WORKDIR) {
    registrations.push(captureFramesAction(new MediaFrameStore({ vault, objects: env.OBJECTS,
      commands: env.FRAME_COMMANDS, workdir: env.WORKDIR, now, release })));
  }
  return new Map(registrations.map((action) => [action.id, action]));
}
