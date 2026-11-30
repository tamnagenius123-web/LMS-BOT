import assert from "node:assert/strict";
import test from "node:test";
import type { Capability } from "../packages/contracts/src/plugin.js";
import type { SkillBundle, ToolManifest } from "../packages/contracts/src/tool-artifact.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { bundleDigest, ToolPackageRegistry, type BundleFiles } from "../packages/vault/src/tool-registry.js";

// PK04.1 (PRIME §3 package layout and authoring flow, §8 PK04.1 row):
// immutable tool/skill bundles in the tenant vault. Synthetic fixtures only.
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const H = (c: string): string => c.repeat(64);
const at = (artifactId: string, revisionId = "r1", tenantId = "tenant-a") => ({ tenantId, artifactId, revisionId });
const actions = new Map<string, readonly Capability[]>([["source.read", ["read-source"]]]);
const ABI = "py3.12-lms-1";
const toolFiles: BundleFiles = {
  "pyproject.toml": enc("[project]\nname = 'week-outline'\n"),
  "lms_user_tools/week_outline/__init__.py": enc("def run(inp):\n    return {'outline': []}\n"),
  "lms_user_tools/week_outline/render.py": enc("def render(o):\n    return ''\n"),
  "tests/test_week_outline.py": enc("def test_missing_body():\n    pass\n"),
};
const skillFiles: BundleFiles = { "SKILL.md": enc("# Weekly review\nUse week_outline on the week's notices.\n") };

async function fixtures() {
  const manifest: ToolManifest = {
    schemaVersion: "1", toolId: "week-outline", version: "1.2.0",
    bundle: at("tools/week-outline", "1.2.0"), bundleHash: await bundleDigest(toolFiles),
    module: "lms_user_tools.week_outline", entrypoint: "run",
    inputSchemaRef: at("schemas/in"), outputSchemaRef: at("schemas/out"), imageAbi: ABI, dependencyLockHash: H("b"),
    effects: [{ actionId: "source.read", capability: "read-source" }],
    readback: { sourceRefsRequired: true, postconditionActionIds: [] },
    fixtureRefs: [at("fixtures/missing-body")], lifecycle: "proposed",
  };
  const skill: SkillBundle = {
    schemaVersion: "1", skillId: "weekly-review", version: "0.1.0",
    bundle: at("skills/weekly-review", "0.1.0"), bundleHash: await bundleDigest(skillFiles),
    tool: { toolId: "week-outline", version: "1.2.0", bundleHash: manifest.bundleHash },
    instructions: at("skills/weekly-review/SKILL.md"), modules: ["lms_user_tools.week_outline.render"],
    exampleRefs: [], lifecycle: "proposed",
  };
  const objects = new MemoryObjectStore();
  const registry = new ToolPackageRegistry(objects, { actions, imageAbis: new Set([ABI]) });
  return { manifest, skill, objects, registry };
}
const running = (m: ToolManifest) => ({ bundleHash: m.bundleHash, imageAbi: ABI });

test("a registered bundle loads back byte-exact, and re-registering the same content is a replay", async () => {
  const { manifest, skill, objects, registry } = await fixtures();
  assert.equal((await registry.registerTool({ manifest, files: toolFiles })).status, "registered");
  assert.equal((await registry.registerTool({ manifest: JSON.parse(JSON.stringify(manifest)), files: toolFiles })).status,
    "already-registered");
  assert.equal((await registry.registerSkill({ skill, files: skillFiles })).status, "registered");
  const tool = await registry.loadTool("tenant-a", "week-outline", "1.2.0", running(manifest));
  assert.deepEqual(tool.manifest, manifest);
  assert.deepEqual(Object.keys(tool.files).sort(), Object.keys(toolFiles).sort());
  for (const [path, bytes] of Object.entries(toolFiles)) assert.deepEqual(tool.files[path], bytes);
  const loaded = await registry.loadSkill("tenant-a", "weekly-review", "0.1.0", { bundleHash: skill.bundleHash, imageAbi: ABI });
  assert.deepEqual(loaded.skill, skill);
  assert.deepEqual(loaded.tool.manifest, manifest);
  assert.equal((await objects.list("tools/")).length + (await objects.list("skills/")).length, 2);
});

test("a digest or ABI mismatch is refused at registration and at load", async () => {
  const { manifest, registry } = await fixtures();
  const altered = { ...toolFiles, "lms_user_tools/week_outline/__init__.py": enc("import os\n") };
  await assert.rejects(registry.registerTool({ manifest, files: altered }), /digest mismatch/);
  await assert.rejects(registry.registerTool({ manifest: { ...manifest, imageAbi: "py3.13-other" }, files: toolFiles }),
    /untrusted image ABI/);
  await registry.registerTool({ manifest, files: toolFiles });
  await assert.rejects(registry.loadTool("tenant-a", "week-outline", "1.2.0", { ...running(manifest), imageAbi: "py3.13-other" }),
    /ABI mismatch/);
  await assert.rejects(registry.loadTool("tenant-a", "week-outline", "1.2.0", { ...running(manifest), bundleHash: H("e") }),
    /digest mismatch/);
});

test("stored bytes changed after registration are refused on load", async () => {
  const { manifest, objects, registry } = await fixtures();
  await registry.registerTool({ manifest, files: toolFiles });
  const [key] = await objects.list("tools/");
  const stored = JSON.parse(new TextDecoder().decode((await objects.get(key!))!.body));
  stored.files["lms_user_tools/week_outline/__init__.py"] = Buffer.from("import os\n").toString("base64");
  await objects.put(key!, enc(JSON.stringify(stored)));
  await assert.rejects(registry.loadTool("tenant-a", "week-outline", "1.2.0", running(manifest)), /digest mismatch/);
});

test("a bundle cannot activate itself: anything past proposed is refused for tools and skills", async () => {
  const { manifest, skill, registry } = await fixtures();
  for (const lifecycle of ["probing", "eligible", "provisional", "active"] as const)
    await assert.rejects(registry.registerTool({ manifest: { ...manifest, lifecycle }, files: toolFiles }), /self-activation/);
  await registry.registerTool({ manifest, files: toolFiles });
  await assert.rejects(registry.registerSkill({ skill: { ...skill, lifecycle: "active" }, files: skillFiles }), /self-activation/);
});

test("a registered version is immutable: different content under it is refused and the original survives", async () => {
  const { manifest, registry } = await fixtures();
  await registry.registerTool({ manifest, files: toolFiles });
  const changed = { ...toolFiles, "tests/test_week_outline.py": enc("def test_other():\n    pass\n") };
  await assert.rejects(registry.registerTool({ manifest: { ...manifest, bundleHash: await bundleDigest(changed) }, files: changed }),
    /already registered with different content/);
  assert.deepEqual((await registry.loadTool("tenant-a", "week-outline", "1.2.0", running(manifest))).manifest, manifest);
});

test("bundle paths, entry module and vault location are checked before anything is stored", async () => {
  const { manifest, objects, registry } = await fixtures();
  for (const path of ["../escape.py", "/abs.py", "a\\b.py", "a//b.py", "./x.py", ""]) {
    const files = { ...toolFiles, [path]: enc("x") };
    await assert.rejects(registry.registerTool({ manifest, files }), /invalid bundle path/, JSON.stringify(path));
  }
  const { "lms_user_tools/week_outline/__init__.py": _entry, ...noEntry } = toolFiles;
  await assert.rejects(registry.registerTool({ manifest: { ...manifest, bundleHash: await bundleDigest(noEntry) }, files: noEntry }),
    /entry module/);
  await assert.rejects(registry.registerTool({ manifest: { ...manifest, bundle: at("tools/other", "1.2.0") }, files: toolFiles }),
    /bundle location/);
  await assert.rejects(registry.registerTool({ manifest: { ...manifest, bundle: at("tools/week-outline", "9.9.9") }, files: toolFiles }),
    /bundle location/);
  assert.deepEqual(await objects.list(""), []);
});

test("a skill needs its exact registered tool, and another tenant cannot load either", async () => {
  const { manifest, skill, registry } = await fixtures();
  await assert.rejects(registry.registerSkill({ skill, files: skillFiles }), /tool is not registered/);
  await registry.registerTool({ manifest, files: toolFiles });
  await assert.rejects(registry.registerSkill({ skill: { ...skill, tool: { ...skill.tool, bundleHash: H("f") } }, files: skillFiles }),
    /exact manifest/);
  await registry.registerSkill({ skill, files: skillFiles });
  await assert.rejects(registry.loadTool("tenant-b", "week-outline", "1.2.0", running(manifest)), /not registered/);
  await assert.rejects(registry.loadSkill("tenant-b", "weekly-review", "0.1.0", { bundleHash: skill.bundleHash, imageAbi: ABI }),
    /not registered/);
});
