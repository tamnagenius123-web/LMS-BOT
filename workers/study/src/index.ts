import { createWorkerFetch, healthOnlyHttp, resolveDomainPorts } from "../../../packages/core/src/worker-entrypoint.js";
import { composeStudyActions, type StudyPorts } from "./composition.js";

const actionsFetch = createWorkerFetch<StudyPorts>({ worker: "study", compose: composeStudyActions });

export const studyService = {
  fetch(request: Request, env: StudyPorts = {}): Promise<Response> {
    return actionsFetch(request, resolveDomainPorts(env));
  },
};

export default healthOnlyHttp("study");
