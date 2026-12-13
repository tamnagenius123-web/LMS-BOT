import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { verifyFormalBuild } from "../../formal/ci/formal-receipt.mjs";

const workerDir = new URL("./", import.meta.url);
verifyFormalBuild(fileURLToPath(new URL("../../", workerDir)), process.env);
const appDir = new URL("../../apps/web/", workerDir);
const receiptUrl = new URL("dist/student-web-receipt.json", workerDir);
await rm(receiptUrl, { force: true });
const require = createRequire(new URL("package.json", appDir));
const { build } = require("esbuild");
execFileSync(process.execPath, [fileURLToPath(new URL("build.mjs", appDir))], { stdio: "inherit" });
const evidence = (bytes) => ({
  sha256: createHash("sha256").update(bytes).digest("hex"),
  bytes: bytes.length,
});
const html = await readFile(new URL("dist/index.html", appDir));
const htmlEvidence = evidence(html);
const payload = gzipSync(html, { level: 9 }).toString("base64");
await mkdir(new URL("dist/", workerDir), { recursive: true });
await build({
  absWorkingDir: fileURLToPath(workerDir),
  stdin: {
    contents: `
      import gateway from "./src/index.ts";
      import { withStudentWeb } from "./src/web-serving.ts";
      export { UserRuntimeDORuntime as UserRuntimeDO } from "./src/durable/user-runtime-object.ts";
      export { UserIdentityDORuntime as UserIdentityDO } from "./src/durable/user-identity-object.ts";
      export { UserSecretDORuntime as UserSecretDO } from "./src/durable/user-secret-object.ts";
      export { UserKnowledgeDORuntime as UserKnowledgeDO } from "./src/durable/user-knowledge-object.ts";
      export { PythonKernelDO } from "./src/durable/python-kernel-object.ts";
      export { StudentCollectionAuthorityEntrypoint } from "./src/student-collection-authority-entrypoint.ts";
      export { DomainModelEntrypoint, DomainSpeechEntrypoint } from "./src/domain-paid-entrypoint.ts";
      const compressed = Uint8Array.from(atob(${JSON.stringify(payload)}), c => c.charCodeAt(0));
      export default withStudentWeb(
        gateway,
        () => new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip")),
        ${JSON.stringify(htmlEvidence.sha256)},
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
  // "cloudflare:workers" is provided by the Workers runtime (the deployed
  // Durable Object class imports DurableObject from it); esbuild must leave
  // the specifier in the bundle instead of trying to resolve it.
  // "node:crypto" stays external for the same reason: the env-provider
  // port (BE04) seals credentials with the vault's node:crypto envelope
  // code inside the Durable Object, and the runtime provides the builtin
  // under the nodejs_compat flag declared in wrangler.toml.
  external: ["cloudflare:workers", "node:crypto"],
});

const bundle = await readFile(new URL("dist/worker.mjs", workerDir));
await writeFile(receiptUrl, JSON.stringify({
  schemaVersion: 1,
  html: htmlEvidence,
  worker: evidence(bundle),
}, null, 2) + "\n");
