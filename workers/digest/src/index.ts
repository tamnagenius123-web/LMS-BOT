// Digest worker (README: 공지 요약·캘린더). Live entrypoint: /health plus
// POST /actions through the shared worker entrypoint, dispatching the
// composition's registrations (calendar apply/read, notice digest)
// through the action gateway. Answers 503 worker_unavailable until the
// composition ports are bound.
import { createWorkerFetch } from "../../../packages/core/src/worker-entrypoint.js";
import { composeDigestActions, type DigestPorts } from "./composition.js";

export default {
  fetch: createWorkerFetch<DigestPorts>({ worker: "digest", compose: composeDigestActions }),
};
