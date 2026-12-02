import { WorkerEntrypoint } from "cloudflare:workers";
import type { MediaPorts } from "./composition.js";
import { mediaService } from "./index.js";

export { default } from "./index.js";

/** The platform selects this entrypoint only through a named service binding. */
export class MediaServiceEntrypoint extends WorkerEntrypoint<MediaPorts> {
  fetch(request: Request): Promise<Response> {
    return mediaService.fetch(request, this.env);
  }
}
