import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// One document can be opened from disk or served as a gateway static asset.
const root = new URL("./", import.meta.url);
const [html, css, picture, bundle] = await Promise.all([
  readFile(new URL("index.html", root), "utf8"),
  readFile(new URL("src/edition.css", root), "utf8"),
  readFile(new URL("assets/press-quiet.png", root)),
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
result = inline(result, '<script type="module" src="./src/main.ts"></script>',
  '<script>' + bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script") + '</script>');
await mkdir(new URL("dist/", root), { recursive: true });
await writeFile(new URL("dist/index.html", root), result);
