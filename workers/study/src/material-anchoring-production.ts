import type { MaterialDownloadPort } from "../../../packages/contracts/src/course-materials.js";
import { KordocDocumentParser } from "../../../packages/providers/src/document-parse.js";
import type { ObjectStorePort } from "../../../packages/vault/src/object-store.js";
import { VaultStore } from "../../../packages/vault/src/vault-store.js";
import type { MaterialAnchoringDeps } from "./material-anchoring.js";

// U46.1 production composition. Canvas file downloads need the school session, and no production composition holds
// one yet (LMS_VERIFY, BA07.2 and BA08 wait on the owner), so the download port is fail-closed: every attachment is
// recorded as awaiting-school-session and tried again on a later run. Replacing this port is the only change needed
// once a school session can be composed.
export const awaitingSchoolSession: MaterialDownloadPort = { async download() { return { status: "awaiting-school-session" }; } };

export function productionMaterialAnchoring(objects: ObjectStorePort, now: () => string = () => new Date().toISOString()): MaterialAnchoringDeps {
  return { objects, vault: new VaultStore(objects), parser: new KordocDocumentParser(), download: awaitingSchoolSession, now };
}
