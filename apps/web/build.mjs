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

const [html, demo, bundle] = await Promise.all([
  readFile(new URL("index.html", root), "utf8"),
  promisify(execFile)(process.execPath, ["--import", "tsx", "scripts/export-demo-readback.ts"], { cwd: repo, encoding: "utf8" }),
  build({
    entryPoints: [fileURLToPath(new URL("src/main.ts", root))],
    bundle: true, platform: "browser", target: "es2022", format: "iife",
    write: false, minify: true, legalComments: "inline", plugins: [cssText],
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
result = inline(result, '<script type="module" src="./src/main.ts"></script>',
  '<script>' + bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script") + '</script>');
await mkdir(new URL("dist/", root), { recursive: true });
await writeFile(new URL("dist/index.html", root), result);
