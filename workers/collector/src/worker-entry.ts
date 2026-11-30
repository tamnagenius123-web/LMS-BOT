import { WorkerEntrypoint } from "cloudflare:workers";
import { collectorService, type CollectorEnv } from "./index.js";

export { default } from "./index.js";

/** Only a named platform service binding selects this dispatch surface. */
export class CollectorServiceEntrypoint extends WorkerEntrypoint<CollectorEnv> {
  fetch(request: Request): Promise<Response> {
    return collectorService.fetch(request, this.env);
  }
}
