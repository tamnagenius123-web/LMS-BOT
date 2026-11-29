// Collector worker (README: LMS·유세인트 수집 (세션, 병렬 수집)). Live
// entrypoint: /health plus POST /actions through the shared worker
// entrypoint, dispatching the composition's registrations (timetable,
// sessions, collection fan-out) through the action gateway. Answers 503
// worker_unavailable until the composition ports are bound.
import { createWorkerFetch } from "../../../packages/core/src/worker-entrypoint.js";
import { composeCollectorActions, type CollectorPorts } from "./composition.js";

export default {
  fetch: createWorkerFetch<CollectorPorts>({ worker: "collector", compose: composeCollectorActions }),
};
