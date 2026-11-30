// Public HTTP exposes liveness only. Collection, actions and overview reads
// are reachable through the platform's named service-binding entrypoint.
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

export const collectorService = {
  async fetch(request: Request, env: CollectorEnv = {}): Promise<Response> {
    const resolved = resolveCollectorEnv(env);
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/internal/student-collection")
      return handleStudentCollection(request, resolved);
    if (request.method === "POST" && url.pathname === "/internal/student-overview")
      return handleStudentOverviewRead(request, {
        OBJECTS: resolved.OBJECTS,
        ACTIVE_TERM: resolved.ACTIVE_TERM,
        STUDENT_COLLECTION_AUTHORITY: resolved.STUDENT_COLLECTION_AUTHORITY,
      });
    return actionsFetch(request, resolved);
  },
};

export default {
  async fetch(request: Request, _env: CollectorEnv = {}): Promise<Response> {
    const healthy = request.method === "GET" && new URL(request.url).pathname === "/health";
    return Response.json({ worker: "collector", status: healthy ? "ok" : "not_found" }, {
      status: healthy ? 200 : 404, headers: { "cache-control": "private, no-store" },
    });
  },
};
