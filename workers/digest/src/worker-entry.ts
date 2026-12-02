import { WorkerEntrypoint } from "cloudflare:workers";
import type { DigestPorts } from "./composition.js";
import { digestService } from "./index.js";

export { default } from "./index.js";

/** The platform selects this entrypoint only through a named service binding. */
export class DigestServiceEntrypoint extends WorkerEntrypoint<DigestPorts> {
  fetch(request: Request): Promise<Response> {
    return digestService.fetch(request, this.env);
  }
}
