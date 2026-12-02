import { createWorkerFetch, healthOnlyHttp, resolveDomainPorts } from "../../../packages/core/src/worker-entrypoint.js";
import { composeMediaActions, type MediaPorts } from "./composition.js";

const actionsFetch = createWorkerFetch<MediaPorts>({ worker: "media", compose: composeMediaActions });

export const mediaService = {
  fetch(request: Request, env: MediaPorts = {}): Promise<Response> {
    return actionsFetch(request, resolveDomainPorts(env));
  },
};

export default healthOnlyHttp("media");
