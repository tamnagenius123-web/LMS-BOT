import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { withoutRemoteFonts } from "../apps/web/src/core/switcher.js";

// Option C keeps its type on the normal URL. The live page contacts only its own origin, so core drops every remote
// @font-face from option CSS (withoutRemoteFonts). Option C's four faces are files in its own folder that the web build
// inlines as data: URLs, so they survive that filter and the live page is drawn in option C's faces, not a fallback.
const dir = new URL("../apps/web/src/options/c/", import.meta.url);
const sheets = ["style.css", ...readdirSync(new URL("css/", dir)).filter(f => f.endsWith(".css")).map(f => `css/${f}`)];
const css = sheets.map(f => readFileSync(new URL(f, dir), "utf8")).join("\n");
const FACES = ["ClimateCrisisKRVF", "SuitVariable", "DepartureMono", "Galmuri11"];
const remote = /url\(\s*['"]?(?:[a-z][a-z0-9+.-]*:)?\/\//i;
const families = (text: string) => [...text.matchAll(/@font-face\s*\{[^}]*font-family:\s*['"]?([^'";]+)['"]?/g)].map(m => m[1]!).sort();

test("live keeps every option C face: no option C @font-face loads from another origin, so the filter drops none", () => {
  assert.deepEqual(families(css), [...FACES].sort(), "option C declares its four faces");
  assert.doesNotMatch(css, remote, "no option C stylesheet points at another origin");
  assert.deepEqual(families(withoutRemoteFonts(css)), [...FACES].sort(), "the live filter leaves all four");
});

test("each face's url() is a font file shipped in the option C folder, unmodified from the recorded source", () => {
  const fontsCss = new URL("css/fonts.css", dir);
  const urls = [...readFileSync(fontsCss, "utf8").matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)].map(m => m[1]!);
  assert.equal(urls.length, FACES.length, "one src per face");
  const readme = readFileSync(new URL("fonts/README.md", dir), "utf8");
  const recorded = new Map([...readme.matchAll(/^\| `([^`]+\.woff2)` \|[^|]*\| (\d+) \| `([0-9a-f]{64})` \|/gm)].map(m => [m[1]!, { bytes: Number(m[2]), sha256: m[3]! }]));
  for (const url of urls) {
    assert.match(url, /^\.\.\/fonts\/[A-Za-z0-9-]+\.woff2$/, `${url} is a woff2 in options/c/fonts`);
    const file = new URL(url, fontsCss);
    assert.ok(existsSync(file), `${url} exists`);
    const bytes = readFileSync(file);
    const name = url.slice("../fonts/".length);
    assert.deepEqual({ bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }, recorded.get(name),
      `${name} matches its row in fonts/README.md`);
  }
  assert.equal(recorded.size, urls.length, "README records exactly the shipped faces");
  assert.match(readFileSync(new URL("fonts/OFL.txt", dir), "utf8"), /SIL OPEN FONT LICENSE Version 1\.1/, "the licence ships with the fonts");
});
