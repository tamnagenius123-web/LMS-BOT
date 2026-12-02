import { WorkerEntrypoint } from "cloudflare:workers";
import type { StudyPorts } from "./composition.js";
import { studyService } from "./index.js";

export { default } from "./index.js";

/** The platform selects this entrypoint only through a named service binding. */
export class StudyServiceEntrypoint extends WorkerEntrypoint<StudyPorts> {
  fetch(request: Request): Promise<Response> {
    return studyService.fetch(request, this.env);
  }
}
