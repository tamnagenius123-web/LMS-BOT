import type { Artifact } from "../../../packages/contracts/src/artifacts.js";
import type { CollectionPorts, CollectionRound, CollectionSnapshot } from "../../../packages/contracts/src/collection.js";
import type { ActionRegistration } from "../../../packages/contracts/src/gateway.js";
import type { PluginModule } from "../../../packages/contracts/src/plugin.js";
import { collectRound } from "../../../packages/core/src/collection.js";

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
