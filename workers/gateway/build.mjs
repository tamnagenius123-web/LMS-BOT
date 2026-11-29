import { execFileSync } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const workerDir = new URL("./", import.meta.url);
const appDir = new URL("../../apps/web/", workerDir);
const require = createRequire(new URL("package.json", appDir));
const { build } = require("esbuild");
execFileSync(process.execPath, [fileURLToPath(new URL("build.mjs", appDir))], { stdio: "inherit" });
const html = await readFile(new URL("dist/index.html", appDir));
const payload = gzipSync(html, { level: 9 }).toString("base64");
await mkdir(new URL("dist/", workerDir), { recursive: true });
await build({
  absWorkingDir: fileURLToPath(workerDir),
  stdin: {
    contents: `
      import gateway from "./src/index.ts";
      import { withStudentWeb } from "./src/web-serving.ts";
      export { UserRuntimeDO } from "./src/durable/user-runtime-do.ts";
      const compressed = Uint8Array.from(atob(${JSON.stringify(payload)}), c => c.charCodeAt(0));
      export default withStudentWeb(gateway, () =>
        new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"))
      );
    `,
    resolveDir: fileURLToPath(workerDir),
    loader: "js",
    sourcefile: "web-worker-entry.js",
  },
  outfile: fileURLToPath(new URL("dist/worker.mjs", workerDir)),
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
});
