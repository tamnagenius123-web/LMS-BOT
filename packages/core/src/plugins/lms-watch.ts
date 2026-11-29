import type { Artifact } from "../../../contracts/src/artifacts.js";
import type { CollectionPorts, CollectionRound, CollectionSnapshot } from "../../../contracts/src/collection.js";
import type { ActionRegistration } from "../../../contracts/src/gateway.js";
import type { PluginModule } from "../../../contracts/src/plugin.js";
import { collectRound } from "../collection.js";

// Bundled lms-watch plugin (DESIGN §3.1): one course set in, body-bearing RawItem
// artifacts and a CollectionSnapshot out. Housed in core until it earns its own
// package; the registry treats it like any other bundled registration.
export const lmsWatch: PluginModule<CollectionRound, Artifact<CollectionSnapshot>, CollectionPorts> = {
  manifest: { id: "lms-watch", version: "1.0.0", contractVersion: "1", inputs: ["CourseBinding"],
    outputs: ["RawItem", "CollectionSnapshot"], capabilities: ["read-source", "write-internal"],
    stages: { collect: { kind: "code" }, reconcile: { kind: "code" } } },
  create: ports => ({ execute: input => collectRound(input, ports) }),
};
export function lmsWatchAction(ports: CollectionPorts): ActionRegistration<CollectionRound, Artifact<CollectionSnapshot>> {
  return { id: "lms-watch.collect", manifest: lmsWatch.manifest, capabilities: lmsWatch.manifest.capabilities,
    inputTenant: input => input.tenantId, execute: lmsWatch.create(ports).execute };
}
