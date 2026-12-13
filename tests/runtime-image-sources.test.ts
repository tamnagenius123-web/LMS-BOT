import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

// The runtime image copies source files one by one, so a new import silently breaks the image (BA04.2 added
// lifecycle.ts and server.ts without updating it). Every file the runtime entry points import must be copied.
test("the runtime Dockerfile copies every source file the runtime entry points import", async () => {
  const require = createRequire(new URL("../apps/web/package.json", import.meta.url));
  type Build = (options: object) => Promise<{ metafile: { inputs: Record<string, unknown> } }>;
  const { build } = require("esbuild") as { build: Build };
  // media-host.ts (LV04) is served by the runtime once composed; its stores must be in the image too.
  const result = await build({ entryPoints: ["packages/runtime/src/main.ts", "packages/runtime/src/browser-driver.ts", "packages/runtime/src/media-host.ts"],
    bundle: true, platform: "node", format: "esm", write: false, metafile: true, packages: "external", outdir: "unused" });
  const dockerfile = readFileSync(new URL("../packages/runtime/Dockerfile", import.meta.url), "utf8");
  const copied = new Set(dockerfile.replace(/\\\n/g, " ").split("\n").filter(line => line.startsWith("COPY "))
    .flatMap(line => line.split(/\s+/).slice(1, -1)));
  const missing = Object.keys(result.metafile.inputs).filter(path => !copied.has(path));
  assert.deepEqual(missing, []);
});
