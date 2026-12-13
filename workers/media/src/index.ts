import { createWorkerFetch, healthOnlyHttp, resolveDomainPorts } from "../../../packages/core/src/worker-entrypoint.js";
import { composeMediaActions, type MediaPorts } from "./composition.js";
import { handlePartRequest } from "./part-route.js";

const actionsFetch = createWorkerFetch<MediaPorts>({ worker: "media", compose: composeMediaActions });

export const mediaService = {
  async fetch(request: Request, env: MediaPorts = {}): Promise<Response> {
    return await handlePartRequest(request, env) ?? actionsFetch(request, resolveDomainPorts(env));
  },
};

export default healthOnlyHttp("media");
