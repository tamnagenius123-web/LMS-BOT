// Media worker (README: 영상·전사·스크린샷 파이프라인). Live entrypoint:
// /health plus POST /actions through the shared worker entrypoint,
// dispatching the composition's registrations (stitch, and the
// provider-bound download, audio, resolve and transcribe actions when
// their ports are bound) through the action gateway. Answers 503
// worker_unavailable until the composition ports are bound.
import { createWorkerFetch } from "../../../packages/core/src/worker-entrypoint.js";
import { composeMediaActions, type MediaPorts } from "./composition.js";

export default {
  fetch: createWorkerFetch<MediaPorts>({ worker: "media", compose: composeMediaActions }),
};
