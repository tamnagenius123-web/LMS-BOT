// Study worker (README: 스터디 페이지 생성). Live entrypoint: /health
// plus POST /actions through the shared worker entrypoint, dispatching
// the composition's registrations (publish/read/mark progress, and page
// building when the model port is bound) through the action gateway.
// Answers 503 worker_unavailable until the composition ports are bound.
import { createWorkerFetch } from "../../../packages/core/src/worker-entrypoint.js";
import { composeStudyActions, type StudyPorts } from "./composition.js";

export default {
  fetch: createWorkerFetch<StudyPorts>({ worker: "study", compose: composeStudyActions }),
};
