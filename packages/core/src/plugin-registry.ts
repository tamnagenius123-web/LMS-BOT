import { CAPABILITIES } from "../../contracts/src/plugin.js";
import type { Capability, PluginManifest } from "../../contracts/src/plugin.js";
import type { ActionRegistration } from "../../contracts/src/gateway.js";

// Contract names a bundled manifest may reference (DESIGN §3: the registry rejects
// unknown schemas and capabilities). A new contract type joins this set in the same
// unit that adds it to packages/contracts.
export const KNOWN_CONTRACTS: ReadonlySet<string> = new Set(["CollectionRound", "RawItem", "CollectionSnapshot"]);

export function validateManifest(manifest: PluginManifest): void {
  if (!manifest.id || !manifest.version || manifest.contractVersion !== "1")
    throw new Error("invalid plugin manifest");
  if ([...manifest.inputs, ...manifest.outputs].some(name => !KNOWN_CONTRACTS.has(name)))
    throw new Error("unknown contract in manifest");
  if (manifest.capabilities.some(c => !(CAPABILITIES as readonly string[]).includes(c)))
    throw new Error("unknown capability in manifest");
}

// A registration must require exactly what its manifest declares, and declare something:
// a registration that drops a declared capability would otherwise dispatch for a user
// who never enabled it. Design does not settle capability-less actions; refused (fail closed).
export function exactCapabilities(declared: readonly Capability[], registered: readonly Capability[]): boolean {
  return declared.length > 0 && declared.length === registered.length && new Set(declared).size === declared.length
    && declared.every(c => CAPABILITIES.includes(c) && registered.includes(c));
}

// Static bundled registry: no runtime fetching or evaluation of third-party plugin
// code. B02.3.3 seam — an MCP transport lists exactly these registered actions as
// its tools and dispatches them through the same gateway; it adds no second
// registry and no second audit path.
export class StaticPluginRegistry {
  private readonly actions = new Map<string, ActionRegistration<unknown, unknown>>();
  constructor(registrations: readonly ActionRegistration<unknown, unknown>[]) {
    for (const registration of registrations) {
      validateManifest(registration.manifest);
      if (!exactCapabilities(registration.manifest.capabilities, registration.capabilities))
        throw new Error("registration capabilities must equal its manifest's non-empty capability set");
      if (this.actions.has(registration.id)) throw new Error("duplicate action registration");
      this.actions.set(registration.id, registration);
    }
  }
  // Input is `unknown` on purpose: the registry cannot know a caller's types, and the
  // gateway proves the shape with the registration's own validateInput before dispatch.
  resolveAction(actionId: string): ActionRegistration<unknown, unknown> {
    const registration = this.actions.get(actionId);
    if (!registration) throw new Error("unregistered action");
    return registration;
  }
  manifests(): readonly PluginManifest[] {
    return [...this.actions.values()].map(r => r.manifest);
  }
}
