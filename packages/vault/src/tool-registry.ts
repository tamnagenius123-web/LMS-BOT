import type { Capability } from "../../contracts/src/plugin.js";
import {
  parseSkillBundle, parseToolManifest, skillBundleSchema, type SkillBundle, type ToolManifest,
} from "../../contracts/src/tool-artifact.js";
import type { ObjectStorePort } from "./object-store.js";

// ToolPackageRegistry — immutable tool/skill bundles in the tenant vault
// (PK04.1). Design source: LMS_BOT_PRIME_FOUNDRY_FEEDBACK_RESEARCH §3
// (vault tools/<id>/<revision>/ and skills/<id>/<revision>/ bundles,
// dependencies locked at trusted image build, "a runtime-authored package
// starts in quarantine even if it imports successfully") and §8 PK04.1
// ("digest/ABI mismatch and self-activation rejected").
//
// One bundle is one object, written once with putIfMatch(null): readers see
// a whole bundle or none, and a version can never be rewritten. Every load
// recomputes the digest from the stored bytes, so a pin, a stored record and
// the bytes handed to the kernel must all agree. Registration only ever
// records "proposed"; moving a bundle along the lifecycle belongs to the
// evaluator and activation pointer (TR02/TR03), never to the bundle itself.

// Relative path → file bytes. Paths are POSIX, inside the bundle root.
export type BundleFiles = Readonly<Record<string, Uint8Array>>;
export interface RunningImage { bundleHash: string; imageAbi: string }
export interface RegistryTrust {
  // The trusted gateway action registry (id → declared capabilities).
  actions: ReadonlyMap<string, readonly Capability[]>;
  // ABIs of images built and pinned by the release, never by a bundle.
  imageAbis: ReadonlySet<string>;
}
export interface Registration { status: "registered" | "already-registered" }
export interface LoadedTool { manifest: ToolManifest; files: BundleFiles }
export interface LoadedSkill { skill: SkillBundle; files: BundleFiles; tool: LoadedTool }

const MAX_FILES = 256;
const MAX_BUNDLE_BYTES = 8 * 1024 * 1024;
// A segment cannot start with "." — that refuses ".", ".." and hidden files.
const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
const decode = (body: Uint8Array): string => new TextDecoder().decode(body);
const hex = (bytes: ArrayBuffer): string =>
  [...new Uint8Array(bytes)].map(v => v.toString(16).padStart(2, "0")).join("");
const sha256 = async (bytes: Uint8Array): Promise<string> =>
  hex(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)));
const toBase64 = (bytes: Uint8Array): string => btoa(Array.from(bytes, b => String.fromCharCode(b)).join(""));
const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), c => c.charCodeAt(0));
const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const part = (component: string): string => {
  if (component === "") throw new Error("empty key component");
  return encodeURIComponent(component);
};
const bundleKey = (kind: "tools" | "skills", tenantId: string, id: string, version: string): string =>
  `${kind}/${part(tenantId)}/${part(id)}/${part(version)}/bundle.json`;

function assertFiles(files: BundleFiles): string[] {
  const paths = Object.keys(files).sort();
  if (paths.length === 0 || paths.length > MAX_FILES) throw new Error("bundle file count out of range");
  let total = 0;
  for (const path of paths) {
    if (!path.split("/").every(s => SEGMENT.test(s)))
      throw new Error(`invalid bundle path: ${JSON.stringify(path)}`);
    const bytes = files[path];
    if (!(bytes instanceof Uint8Array)) throw new Error(`bundle file is not bytes: ${path}`);
    total += bytes.length;
  }
  if (total > MAX_BUNDLE_BYTES) throw new Error("bundle too large");
  return paths;
}

// The bundle digest: SHA-256 over the sorted [path, sha256(bytes)] list.
// Path and content both count, so renaming a file changes the digest.
export async function bundleDigest(files: BundleFiles): Promise<string> {
  const paths = assertFiles(files);
  const entries: [string, string][] = [];
  for (const path of paths) entries.push([path, await sha256(files[path]!)]);
  return sha256(encode(JSON.stringify(entries)));
}

function assertProposed(lifecycle: string): void {
  if (lifecycle !== "proposed") throw new Error(`self-activation refused: a bundle registers as proposed, not ${lifecycle}`);
}
function assertLocation(ref: { artifactId: string; revisionId: string }, kind: string, id: string, version: string): void {
  if (ref.artifactId !== `${kind}/${id}` || ref.revisionId !== version)
    throw new Error("bundle location does not match its id and version");
}

interface StoredBundle { kind: "tools" | "skills"; record: unknown; files: Record<string, string> }

export class ToolPackageRegistry {
  constructor(private readonly objects: ObjectStorePort, private readonly trust: RegistryTrust) {}

  async registerTool(input: { manifest: unknown; files: BundleFiles }): Promise<Registration> {
    const manifest = await this.verifyTool(input.manifest, input.files);
    assertProposed(manifest.lifecycle);
    const module = manifest.module.replaceAll(".", "/");
    if (!input.files[`${module}.py`] && !input.files[`${module}/__init__.py`])
      throw new Error(`entry module ${manifest.module} is not in the bundle`);
    return this.writeOnce(bundleKey("tools", manifest.bundle.tenantId, manifest.toolId, manifest.version),
      "tools", manifest, input.files);
  }

  async registerSkill(input: { skill: unknown; files: BundleFiles }): Promise<Registration> {
    const { skill } = await this.verifySkill(input.skill, input.files, null);
    assertProposed(skill.lifecycle);
    return this.writeOnce(bundleKey("skills", skill.bundle.tenantId, skill.skillId, skill.version),
      "skills", skill, input.files);
  }

  // `expected` is what the caller is about to run: the pinned digest and the
  // ABI of the image actually running. Either disagreeing refuses the load.
  async loadTool(tenantId: string, toolId: string, version: string, expected: RunningImage): Promise<LoadedTool> {
    const tool = await this.readTool(tenantId, toolId, version);
    if (tool.manifest.bundleHash !== expected.bundleHash) throw new Error("digest mismatch: tool pin");
    if (tool.manifest.imageAbi !== expected.imageAbi) throw new Error("ABI mismatch: tool was built for another image");
    return tool;
  }

  async loadSkill(tenantId: string, skillId: string, version: string, expected: RunningImage): Promise<LoadedSkill> {
    const stored = await this.read(bundleKey("skills", tenantId, skillId, version), "skills");
    const { skill, tool } = await this.verifySkill(stored.record, stored.files, expected.imageAbi);
    if (skill.bundle.tenantId !== tenantId || skill.skillId !== skillId || skill.version !== version)
      throw new Error("stored skill record does not match its location");
    if (skill.bundleHash !== expected.bundleHash) throw new Error("digest mismatch: skill pin");
    return { skill, files: stored.files, tool };
  }

  private async readTool(tenantId: string, toolId: string, version: string): Promise<LoadedTool> {
    const stored = await this.read(bundleKey("tools", tenantId, toolId, version), "tools");
    const manifest = await this.verifyTool(stored.record, stored.files);
    if (manifest.bundle.tenantId !== tenantId || manifest.toolId !== toolId || manifest.version !== version)
      throw new Error("stored tool record does not match its location");
    return { manifest, files: stored.files };
  }

  private async verifyTool(value: unknown, files: BundleFiles): Promise<ToolManifest> {
    const manifest = parseToolManifest(value, this.trust.actions);
    assertLocation(manifest.bundle, "tools", manifest.toolId, manifest.version);
    if (!this.trust.imageAbis.has(manifest.imageAbi)) throw new Error(`untrusted image ABI: ${manifest.imageAbi}`);
    if (await bundleDigest(files) !== manifest.bundleHash) throw new Error("digest mismatch: tool bundle bytes");
    return manifest;
  }

  // A skill is verified against its exact registered tool (id, version and
  // digest). At load, the tool must also match the running image's ABI.
  private async verifySkill(value: unknown, files: BundleFiles, imageAbi: string | null):
    Promise<{ skill: SkillBundle; tool: LoadedTool }> {
    const draft = skillBundleSchema.parse(value);
    const tool = await this.readTool(draft.bundle.tenantId, draft.tool.toolId, draft.tool.version);
    const skill = parseSkillBundle(draft, tool.manifest);
    if (imageAbi !== null && tool.manifest.imageAbi !== imageAbi)
      throw new Error("ABI mismatch: skill's tool was built for another image");
    assertLocation(skill.bundle, "skills", skill.skillId, skill.version);
    if (!files["SKILL.md"]) throw new Error("skill bundle has no SKILL.md");
    if (await bundleDigest(files) !== skill.bundleHash) throw new Error("digest mismatch: skill bundle bytes");
    return { skill, tool };
  }

  private async writeOnce(key: string, kind: StoredBundle["kind"], record: unknown, files: BundleFiles): Promise<Registration> {
    const encoded: Record<string, string> = {};
    for (const path of assertFiles(files)) encoded[path] = toBase64(files[path]!);
    const body = encode(JSON.stringify({ kind, record, files: encoded } satisfies StoredBundle));
    if (await this.objects.putIfMatch(key, body, null)) return { status: "registered" };
    const existing = await this.objects.get(key);
    if (existing && sameBytes(existing.body, body)) return { status: "already-registered" };
    throw new Error("version already registered with different content");
  }

  private async read(key: string, kind: StoredBundle["kind"]): Promise<{ record: unknown; files: BundleFiles }> {
    const raw = await this.objects.get(key);
    if (!raw) throw new Error(`${kind === "tools" ? "tool" : "skill"} is not registered`);
    return this.decodeStored(raw.body, kind);
  }

  private decodeStored(body: Uint8Array, kind: StoredBundle["kind"]): { record: unknown; files: BundleFiles } {
    const stored = JSON.parse(decode(body)) as Partial<StoredBundle>;
    if (stored.kind !== kind || typeof stored.files !== "object" || stored.files === null)
      throw new Error("stored bundle is malformed");
    const files: Record<string, Uint8Array> = {};
    for (const [path, text] of Object.entries(stored.files)) {
      if (typeof text !== "string") throw new Error("stored bundle is malformed");
      files[path] = fromBase64(text);
    }
    return { record: stored.record, files };
  }
}
