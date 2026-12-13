import { build } from "esbuild";
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

// One document that opens from disk or as a gateway static asset: a single esbuild bundle with every
// option's CSS inside it as text (core injects only the active option's), and the demo readback inlined.
const root = new URL("./", import.meta.url);
const repo = fileURLToPath(new URL("../../", root));

/** `import css from "./style.css"` → the stylesheet bundled by esbuild (imports and fonts inlined), as a string. */
const cssText = {
  name: "css-text",
  setup(b) {
    b.onLoad({ filter: /\.css$/ }, async args => {
      const out = await build({
        entryPoints: [args.path], bundle: true, write: false, minify: true, logLevel: "silent",
        loader: { ".woff2": "dataurl", ".woff": "dataurl", ".png": "dataurl", ".svg": "dataurl" },
        external: ["https://*"], outdir: fileURLToPath(new URL("dist/.css/", root)),
      });
      const css = out.outputFiles.find(f => f.path.endsWith(".css"))?.text;
      if (css === undefined) throw new Error("CSS bundle produced no stylesheet: " + args.path);
      return { contents: "export default " + JSON.stringify(css) + ";", loader: "js", watchFiles: [args.path] };
    });
  },
};

/** zod's `z` namespace re-exports every locale (`z.locales`), so a namespace import ships all of them. The app only ever
 *  uses zod's default English messages (no z.config/z.locales call in apps/web or packages/contracts), so the browser
 *  bundle resolves zod's locale index to English alone (DP04.18: about 258 KB of minified JS never executed). */
const zodEnglishOnly = {
  name: "zod-english-only",
  setup(b) {
    b.onResolve({ filter: /^\.\.\/locales\/index\.js$/ }, args => /[\\/]zod[\\/]v4[\\/]/.test(args.importer)
      ? { path: fileURLToPath(new URL("../locales/en.js", "file://" + args.importer)), namespace: "zod-locales" } : undefined);
    b.onLoad({ filter: /.*/, namespace: "zod-locales" }, args => ({ contents: `export { default as en } from ${JSON.stringify(args.path)};`, loader: "js", resolveDir: "/" }));
  },
};

// DP04.18: options the student is not using are carried inert (<script type="text/x-lms-option" data-lms-option>) and evaluated
// only when chosen (src/options/lazy.ts). Each is its own IIFE; every module it imports from outside its folder is taken
// from the main bundle's registry (globalThis.__lmsShared), so nothing is duplicated and shared module state stays single.
const LAZY = ["a", "b", "d"], NAMES = { a: "optionA", b: "optionB", d: "optionD" };
const shared = new Set();
const sharedFromMain = dir => ({
  name: "shared-from-main",
  setup(b) {
    b.onResolve({ filter: /.*/ }, async args => {
      if (args.pluginData?.inner || args.namespace === "lazy-entry" || args.kind === "entry-point") return undefined;
      const found = await b.resolve(args.path, { resolveDir: args.resolveDir, kind: args.kind, importer: args.importer, pluginData: { inner: true } });
      if (found.errors.length || found.path.startsWith(dir) || /\.(css|woff2?|png|svg|webp)$/.test(found.path)) return undefined;
      const key = found.path.slice(repo.length);
      shared.add(key);
      return { path: key, namespace: "lms-shared" };
    });
    b.onLoad({ filter: /.*/, namespace: "lms-shared" }, args => ({ contents: `module.exports = globalThis.__lmsShared[${JSON.stringify(args.path)}];`, loader: "js" }));
  },
});
const lazyBundles = await Promise.all(LAZY.map(async id => {
  const dir = fileURLToPath(new URL(`src/options/${id}/`, root));
  const out = await build({
    stdin: { contents: `import { ${NAMES[id]} } from ${JSON.stringify(dir + "index.ts")};\n(globalThis.__lmsOptionLoaded ??= {})[${JSON.stringify(id)}] = ${NAMES[id]};`,
      resolveDir: dir, loader: "ts", sourcefile: `lazy-option-${id}.ts` },
    bundle: true, platform: "browser", target: "es2022", format: "iife",
    write: false, minify: true, legalComments: "inline", plugins: [sharedFromMain(dir), cssText, zodEnglishOnly], loader: { ".webp": "dataurl" },
  });
  return [id, out.outputFiles[0].text];
}));
// Registered before main.ts runs (an imported module evaluates first), since boot may mount a lazy option at once.
const registry = [...shared].sort();
const registryEntry = registry.map((key, i) => `import * as m${i} from ${JSON.stringify(repo + key)};`).join("\n")
  + `\nglobalThis.__lmsShared = {${registry.map((key, i) => `${JSON.stringify(key)}: m${i}`).join(",")}};`;
const withRegistry = {
  name: "lazy-option-registry",
  setup(b) {
    b.onResolve({ filter: /^lms:registry$/ }, () => ({ path: "registry", namespace: "lms-registry" }));
    b.onLoad({ filter: /.*/, namespace: "lms-registry" }, () => ({ contents: registryEntry, loader: "ts", resolveDir: repo }));
  },
};

const [html, demo, bundle] = await Promise.all([
  readFile(new URL("index.html", root), "utf8"),
  promisify(execFile)(process.execPath, ["--import", "tsx", "scripts/export-demo-readback.ts"], { cwd: repo, encoding: "utf8" }),
  build({
    // zod-jitless first (DP04.24): the registry's shared modules may parse at load, and zod must not probe eval under the CSP.
    stdin: { contents: `import ${JSON.stringify(fileURLToPath(new URL("src/zod-jitless.ts", root)))};\nimport "lms:registry";\nimport ${JSON.stringify(fileURLToPath(new URL("src/main.ts", root)))};`,
      resolveDir: fileURLToPath(root), loader: "ts", sourcefile: "entry.ts" },
    bundle: true, platform: "browser", target: "es2022", format: "iife",
    write: false, minify: true, legalComments: "inline", plugins: [withRegistry, cssText, zodEnglishOnly],
    // The mascot art (src/core/mascot/*.webp) rides in the one document as data URLs.
    loader: { ".webp": "dataurl" },
  }),
]);
function inline(document, marker, replacement) {
  if (!document.includes(marker)) throw new Error("Missing web entry: " + marker);
  return document.replace(marker, () => replacement);
}
const demoSlot = '<script type="application/json" id="demo-readback">';
const publicTrace = JSON.stringify(JSON.parse(demo.stdout)).replace(/</g, "\\u003c");
let result = inline(html, demoSlot + "null</script>", demoSlot + publicTrace + "</script>");
const scriptText = text => text.replace(/<\/script/gi, "<\\/script");
// DP04.51: the inert option payloads come before the executable script. That script can mount a chosen option before the
// parser reaches anything after it (the preview boot does, on a resolved microtask); a payload written after it was not
// yet in the document, so options A, B and D failed with "not carried in this document". Inert text runs nothing.
result = inline(result, '<script type="module" src="./src/main.ts"></script>',
  lazyBundles.map(([id, text]) => `<script type="text/x-lms-option" data-lms-option="${id}">${scriptText(text)}</script>`).join("")
  + '<script>' + scriptText(bundle.outputFiles[0].text) + '</script>');
await mkdir(new URL("dist/", root), { recursive: true });
await writeFile(new URL("dist/index.html", root), result);
