import { build } from "esbuild";
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

// One document can be opened from disk or served as a gateway static asset.
const root = new URL("./", import.meta.url);
const [html, css, picture, demo, bundle] = await Promise.all([
  readFile(new URL("index.html", root), "utf8"),
  readFile(new URL("src/edition.css", root), "utf8"),
  readFile(new URL("assets/press-quiet.png", root)),
  promisify(execFile)(process.execPath, ["--import", "tsx", "scripts/export-demo-readback.ts"], {
    cwd: fileURLToPath(new URL("../../", root)), encoding: "utf8",
  }),
  build({
    entryPoints: [fileURLToPath(new URL("src/main.ts", root))],
    bundle: true, platform: "browser", target: "es2022", format: "iife",
    write: false, minify: true, legalComments: "inline",
  }),
]);
function inline(document, marker, replacement) {
  if (!document.includes(marker)) throw new Error("Missing web entry: " + marker);
  return document.replace(marker, () => replacement);
}
let result = inline(html, '<link rel="stylesheet" href="./src/edition.css">', '<style>' + css + '</style>');
result = inline(result, './assets/press-quiet.png', 'data:image/png;base64,' + picture.toString("base64"));
const demoSlot = '<script type="application/json" id="demo-readback">';
const publicTrace = JSON.stringify(JSON.parse(demo.stdout)).replace(/</g, "\\u003c");
result = inline(result, demoSlot + "null</script>", demoSlot + publicTrace + "</script>");
result = inline(result, '<script type="module" src="./src/main.ts"></script>',
  '<script>' + bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script") + '</script>');
await mkdir(new URL("dist/", root), { recursive: true });
await writeFile(new URL("dist/index.html", root), result);
