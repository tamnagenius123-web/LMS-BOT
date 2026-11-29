import { z } from "zod";
import type { ArtifactRef } from "./artifacts.js";
import { browserRefSchema } from "./browser.js";
import { CAPABILITIES, type Capability } from "./plugin.js";

// Tool manifest and skill bundle contracts (PK01).
// Design source: LMS_BOT_PRIME_FOUNDRY_FEEDBACK_RESEARCH §3 (ToolManifest,
// SkillBundle) and §4 (lifecycle); ROUND2_SUPPLEMENT §9 (only per-user tool
// artifacts and their coupled skill documents are refinable).
//
// A manifest is data about an immutable bundle, never authority. Its effects
// name existing gateway actions and the capability each one is asked to use;
// they are requests for a subset of a grant the gateway already holds. The
// bridge (PK03) and registry (PK04.1) still decide the grant and activation.

const ref = browserRefSchema;
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const semver = z.string().regex(/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/);
const pyIdentifier = z.string().max(64).regex(/^[A-Za-z_][A-Za-z0-9_]*$/);
const pyModule = z.string().max(256).regex(/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/);

// The zod form of the shared ArtifactRef (artifacts.ts), for refs arriving as JSON.
export const artifactRefSchema = z.strictObject({ tenantId: ref, artifactId: ref, revisionId: ref }) satisfies
  z.ZodType<ArtifactRef>;
const refList = (max: number) => z.array(artifactRefSchema).max(max);

// PRIME §4: proposed → isolated probe → eligible → provisional → active,
// with reject / suspend / supersede. Rollback is a pointer change, not a state.
export const TOOL_LIFECYCLE = ["proposed", "probing", "eligible", "provisional", "active",
  "rejected", "suspended", "superseded"] as const;
export type ToolLifecycle = typeof TOOL_LIFECYCLE[number];

export const toolEffectSchema = z.strictObject({ actionId: ref, capability: z.enum(CAPABILITIES) });
export type ToolEffect = z.infer<typeof toolEffectSchema>;

export const toolManifestSchema = z.strictObject({
  schemaVersion: z.literal("1"),
  toolId: ref, version: semver,
  // The vault bundle tools/<id>/<revision>/ and the digest of its exact bytes.
  bundle: artifactRefSchema, bundleHash: sha256,
  module: pyModule, entrypoint: pyIdentifier,
  inputSchemaRef: artifactRefSchema, outputSchemaRef: artifactRefSchema,
  // Dependencies are locked at trusted image build, never installed at runtime.
  imageAbi: ref, dependencyLockHash: sha256,
  // Empty for a pure source-processing tool.
  effects: z.array(toolEffectSchema).max(32),
  readback: z.strictObject({
    sourceRefsRequired: z.boolean(),
    // Declared actions whose result must be independently read back.
    postconditionActionIds: z.array(ref).max(32),
  }),
  // At least the source-backed failing example the authoring flow starts from.
  fixtureRefs: refList(64).min(1),
  lifecycle: z.enum(TOOL_LIFECYCLE),
});
export type ToolManifest = z.infer<typeof toolManifestSchema>;

export const skillBundleSchema = z.strictObject({
  schemaVersion: z.literal("1"),
  skillId: ref, version: semver,
  bundle: artifactRefSchema, bundleHash: sha256,
  // The exact manifest this skill was written and evaluated against.
  tool: z.strictObject({ toolId: ref, version: semver, bundleHash: sha256 }),
  instructions: artifactRefSchema, // SKILL.md
  modules: z.array(pyModule).min(1).max(32),
  exampleRefs: refList(64),
  lifecycle: z.enum(TOOL_LIFECYCLE),
});
export type SkillBundle = z.infer<typeof skillBundleSchema>;

const refKey = (r: ArtifactRef): string => JSON.stringify([r.tenantId, r.artifactId, r.revisionId]);
function assertOneTenant(refs: readonly ArtifactRef[], tenantId: string): void {
  if (refs.some(r => r.tenantId !== tenantId)) throw new Error("ref belongs to another tenant");
}
function assertUnique(refs: readonly ArtifactRef[]): void {
  if (new Set(refs.map(refKey)).size !== refs.length) throw new Error("duplicate ref");
}

// `actions` is the trusted gateway registry: action id → the capabilities
// that registration declares. Anything a manifest names outside it is refused.
export function parseToolManifest(value: unknown,
  actions: ReadonlyMap<string, readonly Capability[]>): ToolManifest {
  const manifest = toolManifestSchema.parse(value);
  const tenantId = manifest.bundle.tenantId;
  assertOneTenant([manifest.inputSchemaRef, manifest.outputSchemaRef, ...manifest.fixtureRefs], tenantId);
  assertUnique(manifest.fixtureRefs);
  const declared = new Set<string>();
  for (const effect of manifest.effects) {
    const registered = actions.get(effect.actionId);
    if (!registered) throw new Error(`unregistered action: ${effect.actionId}`);
    if (!registered.includes(effect.capability))
      throw new Error(`action ${effect.actionId} does not register ${effect.capability}`);
    if (declared.has(effect.actionId)) throw new Error(`duplicate effect: ${effect.actionId}`);
    declared.add(effect.actionId);
  }
  for (const actionId of manifest.readback.postconditionActionIds)
    if (!declared.has(actionId)) throw new Error(`readback names an undeclared action: ${actionId}`);
  if (new Set(manifest.readback.postconditionActionIds).size !== manifest.readback.postconditionActionIds.length)
    throw new Error("duplicate readback action");
  return manifest;
}

// A skill couples instructions and modules to one exact, already parsed manifest.
export function parseSkillBundle(value: unknown, manifest: ToolManifest): SkillBundle {
  const skill = skillBundleSchema.parse(value);
  if (skill.tool.toolId !== manifest.toolId || skill.tool.version !== manifest.version
    || skill.tool.bundleHash !== manifest.bundleHash)
    throw new Error("skill is not bound to the exact manifest");
  assertOneTenant([skill.bundle, skill.instructions, ...skill.exampleRefs], manifest.bundle.tenantId);
  assertUnique(skill.exampleRefs);
  for (const module of skill.modules)
    if (module !== manifest.module && !module.startsWith(`${manifest.module}.`))
      throw new Error(`module outside the tool package: ${module}`);
  return skill;
}
