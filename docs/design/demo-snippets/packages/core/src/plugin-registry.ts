import { CAPABILITIES } from "../../contracts/src/plugin.js";
import type { CollectionPorts } from "../../contracts/src/collection.js";
import { lmsWatch, lmsWatchAction } from "../../../plugins/lms-watch/src/index.js";

// Bundled allowlist; no runtime fetching or evaluation of third-party plugin code.
export const pluginRegistry = Object.freeze({ "lms-watch": lmsWatch });
export function validateRegistry(): void {
  const contracts = new Set(["CourseBinding", "RawItem", "CollectionSnapshot"]);
  for (const [id, module] of Object.entries(pluginRegistry)) {
    const m = module.manifest;
    if (m.id !== id || m.contractVersion !== "1" || !m.version
      || [...m.inputs, ...m.outputs].some(name => !contracts.has(name))
      || m.capabilities.some(c => !CAPABILITIES.includes(c))) throw new Error("invalid bundled manifest");
  }
}
export function resolveCollectionAction(actionId: string, ports: CollectionPorts) {
  validateRegistry();
  if (actionId !== "lms-watch.collect") throw new Error("unregistered action");
  return lmsWatchAction(ports);
}
