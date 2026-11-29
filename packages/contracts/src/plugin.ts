import type { ReasoningEffort } from "./model.js";
export const CAPABILITIES = ["read-source", "write-internal", "publish-study-page", "execute-attendance"] as const;
export type Capability = typeof CAPABILITIES[number];
export interface PluginManifest {
  id: string; version: string; contractVersion: "1";
  inputs: readonly string[]; outputs: readonly string[];
  capabilities: readonly Capability[];
  stages: Readonly<Record<string, { kind: "code" } | { kind: "llm"; effort: ReasoningEffort } | { kind: "stt"; profile: string }>>;
}
export interface PluginModule<I, O, P> {
  manifest: PluginManifest;
  create(ports: P): { execute(input: I): Promise<O> };
}
