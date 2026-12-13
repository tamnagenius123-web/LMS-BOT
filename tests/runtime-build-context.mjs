// Run explicitly with a local Docker BuildKit builder: node tests/runtime-build-context.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const allowed = [
  "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "tsconfig.json",
  ...["contracts", "core", "runtime", "vault"].map(name => `packages/${name}/package.json`),
  ...Object.entries({
    contracts: ["artifacts", "plugin", "provider-connection"],
    core: ["action-gateway", "collection", "plugin-registry", "retrieval/korean-terms"],
    runtime: ["browser", "dispatcher", "embedding-tokenizers", "korean-analysis", "main",
      "pinned-embedding-tokenizer", "stages", "tokenizer-request"],
    vault: ["memory-object-store", "node-sqlite", "sql-audit", "vault-store"],
  }).flatMap(([pkg, names]) => names.map(name => `packages/${pkg}/src/${name}.ts`)),
  ...["LICENSE", "tokenizer.json.gz", "tokenizer_config.json.gz"]
    .map(name => `packages/runtime/assets/qwen3-embedding-8b/${name}`),
].sort();

const forbidden = [
  ".env", ".npmrc", ".git/config", "private/account-note.txt", "workers/gateway/src/private.ts",
  ...Array.from(new Set(allowed.map(file => path.posix.dirname(file)))).flatMap(dir =>
    ["student-note.ts", "note.json", "notes", ".hidden", "extra.json.gz", "nested/session.json"]
      .map(file => path.posix.join(dir, file))),
];

async function listFiles(root, dir = "") {
  const files = [];
  for (const entry of await readdir(path.join(root, dir), { withFileTypes: true })) {
    const file = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await listFiles(root, file));
    else files.push(file);
  }
  return files.sort();
}

const temp = await mkdtemp(path.join(tmpdir(), "runtime-build-context-"));
try {
  const context = path.join(temp, "context");
  for (const file of [...allowed, ...forbidden]) {
    await mkdir(path.join(context, path.posix.dirname(file)), { recursive: true });
    await writeFile(path.join(context, file), `synthetic:${file}\n`);
  }
  const source = new URL("../packages/runtime/Dockerfile", import.meta.url);
  const guard = await readFile(new URL("Dockerfile.dockerignore", source));
  const recipe = await readFile(source, "utf8");
  const copySteps = recipe.replace(/\\\r?\n/g, " ").split(/\r?\n/)
    .filter(line => /^\s*(?:COPY|ADD|WORKDIR)\s/i.test(line));
  assert.ok(copySteps.some(line => /^COPY /i.test(line)));
  assert.ok(copySteps.every(line => !/^\s*ADD\s|--from[=\s]/i.test(line)),
    "the offline probe expects local COPY inputs");

  // Separate the controls: a broad COPY tests the real context filter; an
  // unfiltered context tests the image's actual copy steps independently.
  for (const mode of ["context", "image"]) {
    const recipePath = path.join(context, "packages/runtime/Dockerfile");
    const steps = mode === "context" ? "COPY . /app/" : copySteps.join("\n");
    await writeFile(recipePath, `FROM scratch\n${steps}\n`);
    await writeFile(recipePath + ".dockerignore", mode === "context" ? guard : "");
    const destination = path.join(temp, mode + "-output");
    execFileSync("docker", ["buildx", "build", "--network=none", "--pull=false", "-f", recipePath,
      "--output", `type=local,dest=${destination}`, context], { stdio: "inherit" });
    assert.deepEqual(await listFiles(destination), allowed.map(file => "app/" + file),
      `${mode} must expose precisely the runtime dependency files`);
    for (const file of allowed) {
      assert.equal(await readFile(path.join(destination, "app", file), "utf8"), `synthetic:${file}\n`);
    }
  }
  console.log("PASS: runtime context and image COPY allowlists");
} finally {
  assert.equal(path.dirname(temp), path.resolve(tmpdir()));
  await rm(temp, { recursive: true, force: true });
}
