// Collector worker (README: LMS·유세인트 수집 (세션, 병렬 수집)). Live
// entrypoint: /health plus POST /actions through the shared worker
// entrypoint, dispatching the composition's registrations (timetable,
// sessions, collection fan-out) through the action gateway, and — since
// BE06 — POST /internal/student-overview, the read-model surface the
// gateway's STUDENT_OVERVIEW port resolves over the COLLECTOR service
// binding. Answers 503 worker_unavailable until the composition ports
// are bound.
import { createWorkerFetch } from "../../../packages/core/src/worker-entrypoint.js";
import { composeCollectorActions, type CollectorPorts } from "./composition.js";
import { r2ObjectStore, type R2BucketLike } from "./r2-object-store.js";
import { handleStudentOverviewRead } from "./student-overview-endpoint.js";
import { handleStudentCollection, type StudentCollectionEnv } from "./student-collection.js";

// The deployment env: the composition ports, plus the raw bindings the
// entrypoint translates into ports (DP01 declares the gateway-side
// bindings; this worker's own are in its wrangler.toml).
export interface CollectorEnv extends StudentCollectionEnv {
  VAULT?: R2BucketLike;
  ACTIVE_TERM?: string;
}

// Injected ports win; otherwise OBJECTS resolves from the VAULT bucket
// binding through the R2 adapter (BE06); with neither, the env passes
// through untouched and the composition stays unbound.
export function resolveCollectorEnv(env: CollectorEnv): CollectorEnv {
  if (env.OBJECTS || !env.VAULT) return env;
  return { ...env, OBJECTS: r2ObjectStore(env.VAULT) };
}

const actionsFetch = createWorkerFetch<CollectorPorts>({
  worker: "collector",
  compose: composeCollectorActions,
});

export default {
  async fetch(request: Request, env: CollectorEnv = {}): Promise<Response> {
    const resolved = resolveCollectorEnv(env);
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/internal/student-collection")
      return handleStudentCollection(request, resolved);
    if (request.method === "POST" && url.pathname === "/internal/student-overview")
      return handleStudentOverviewRead(request, {
        OBJECTS: resolved.OBJECTS,
        ACTIVE_TERM: env.ACTIVE_TERM,
      });
    return actionsFetch(request, resolved);
  },
};
