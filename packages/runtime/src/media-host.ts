import type { ActionRegistration, AuditPort, AuthContext, GatewayResult } from "../../contracts/src/gateway.js";
import type { AudioCommandPort, AudioProbePort, DownloadPort, MediaProbePort } from "../../contracts/src/media.js";
import type { FrameCommandPort } from "../../contracts/src/media-highlights.js";
import type { CommandSandbox, RuntimeSlice } from "../../contracts/src/runtime.js";
import { dispatchAction } from "../../core/src/action-gateway.js";
import type { ObjectStorePort } from "../../vault/src/object-store.js";
import { VaultStore } from "../../vault/src/vault-store.js";
import { captureFramesAction, ffmpegFrameCommands, MediaFrameStore } from "../../../workers/media/src/capture-frames.js";
import {
  completeDownloadAction, curlDownloadPort, ffprobeMediaProbe, MediaDownloadStore, prepareDownloadAction,
} from "../../../workers/media/src/download.js";
import { extractAudioAction, ffmpegAudioCommands, ffprobeAudioProbe, MediaAudioStore } from "../../../workers/media/src/extract-audio.js";
import type { MediaBytesPort } from "../../../workers/media/src/media-bytes.js";
import type { RuntimeHttpPorts } from "./server.js";

// LV04 — media host composition in the runtime (docs/design/F3_LECTURE_VIDEO_PIPELINE.md §3.2).
// The F3 host steps (download prepare/complete, audio extraction, frame capture) run here, next to
// a scratch workdir and the fixed curl/ffprobe/ffmpeg commands, from the same stores the media
// Worker composes. They are served through the BA04.1 verify/admit/status ports: a request names
// only a verified slice, and the operation itself comes from the plan the gateway issued for that
// slice (DESIGN §2: the runtime executes an issued plan; no request carries a command or input).
// The result goes back through the same plan port, as references the gateway then reads.
export const MEDIA_HOST_ACTIONS = [
  "media-download.prepare", "media-download.complete", "media-audio.extract", "media-highlights.capture",
] as const;
export type MediaHostAction = (typeof MEDIA_HOST_ACTIONS)[number];

/** A gateway-issued media operation, bound to one slice attempt. */
export interface MediaPlan { tenantId: string; userId: string; attemptId: string; actionId: MediaHostAction; input: unknown }
export interface MediaPlanPort {
  read(slice: Readonly<RuntimeSlice>): Promise<MediaPlan | null>;
  complete(slice: Readonly<RuntimeSlice>, result: GatewayResult<unknown>): Promise<void>;
}

export interface MediaHostConfig {
  sandbox: CommandSandbox;   // deployment configuration: the scratch dir and the allowed media hosts
  objects: ObjectStorePort;  // vault metadata
  bytes: MediaBytesPort;     // media bytes, in bounded parts (LV03)
  now(): string; release: string;
  // Test or alternative command ports; production uses the fixed runtime commands over `sandbox`.
  commands?: { download?: DownloadPort; probe?: MediaProbePort; audio?: AudioCommandPort; audioProbe?: AudioProbePort; frames?: FrameCommandPort };
}

export function composeMediaHostActions(config: MediaHostConfig): ReadonlyMap<MediaHostAction, ActionRegistration<unknown, unknown>> {
  const { sandbox, objects, bytes, now, release } = config, c = config.commands ?? {};
  const vault = new VaultStore(objects), workdir = sandbox.scratchDir;
  const download = new MediaDownloadStore({ vault, objects, bytes, workdir, now, release,
    download: c.download ?? curlDownloadPort(sandbox), probe: c.probe ?? ffprobeMediaProbe(sandbox) });
  const audio = new MediaAudioStore({ vault, objects, bytes, workdir, now, release,
    commands: c.audio ?? ffmpegAudioCommands(sandbox), probe: c.audioProbe ?? ffprobeAudioProbe(sandbox) });
  const frames = new MediaFrameStore({ vault, objects, bytes, workdir, now, release, commands: c.frames ?? ffmpegFrameCommands(sandbox) });
  const actions = [prepareDownloadAction(download), completeDownloadAction(download), extractAudioAction(audio), captureFramesAction(frames)];
  return new Map(actions.map(a => [a.id as MediaHostAction, a as ActionRegistration<unknown, unknown>]));
}

type Phase = "accepted" | "running" | "completed" | "failed" | "unknown";

/** The BA04.1 admit/status ports for the media host; `verify` stays the deployment's slice verifier. */
export function mediaHostPorts(deps: {
  verify: NonNullable<RuntimeHttpPorts["verify"]>;
  plans: MediaPlanPort;
  actions: ReadonlyMap<MediaHostAction, ActionRegistration<unknown, unknown>>;
  audit: AuditPort;
  now(): string;
}): RuntimeHttpPorts & { settled(attemptId: string): Promise<void> } {
  const phases = new Map<string, Phase>(), runs = new Map<string, Promise<void>>();
  const key = (slice: Readonly<RuntimeSlice>) => `${slice.tenantId}\u0000${slice.attemptId}`;
  return {
    verify: deps.verify,
    async admit(slice) {
      if (runs.has(key(slice))) return true; // a replayed admission reports the run already accepted
      const plan = await deps.plans.read(slice);
      const action = plan ? deps.actions.get(plan.actionId) : undefined;
      if (!plan || !action || plan.tenantId !== slice.tenantId || plan.userId !== slice.userId || plan.attemptId !== slice.attemptId)
        return false;
      phases.set(key(slice), "running");
      const auth: AuthContext = { tenantId: plan.tenantId, userId: plan.userId, enabledCapabilities: action.capabilities };
      const run = dispatchAction(auth, { tenantId: plan.tenantId, pluginId: action.manifest.id, actionId: action.id,
        requestId: `${slice.taskId}/${slice.attemptId}`, resourceRefs: [], input: plan.input }, action, deps.audit, deps.now)
        .then(async result => {
          await deps.plans.complete(slice, result);
          phases.set(key(slice), result.ok ? "completed" : "failed");
        }, () => { phases.set(key(slice), "unknown"); });
      runs.set(key(slice), run);
      return true;
    },
    async status(slice) { return phases.get(key(slice)) ?? null; },
    async settled(attemptId) {
      await Promise.all([...runs.entries()].filter(([k]) => k.endsWith(`\u0000${attemptId}`)).map(([, run]) => run));
    },
  };
}
