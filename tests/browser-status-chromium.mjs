// Explicit browser proof (BA10): node tests/browser-status-chromium.mjs [outDir]
// Bundles tests/fixtures/ba10-browser-status with option C's stylesheet, opens it in the preinstalled Chromium at 1440 and
// 390 wide, asserts every state renders, only `completed` carries the ok tag, takeover is disabled, and the 390 layout
// has no horizontal overflow; writes one screenshot per width. Synthetic data only.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

// esbuild is a dev dependency of apps/web; Playwright is the preinstalled one (resolved the way the other Chromium tests do).
const { build } = createRequire(new URL("../apps/web/package.json", import.meta.url))("esbuild");
const { chromium } = createRequire(import.meta.url)("playwright");

const fixture = fileURLToPath(new URL("./fixtures/ba10-browser-status/", import.meta.url));
const out = process.argv[2] ?? mkdtempSync(join(tmpdir(), "ba10-"));
const cssText = { name: "css-text", setup(b) {
  b.onLoad({ filter: /\.css$/ }, async args => {
    const r = await build({ entryPoints: [args.path], bundle: true, write: false, minify: true, logLevel: "silent",
      loader: { ".woff2": "dataurl", ".woff": "dataurl", ".png": "dataurl", ".svg": "dataurl" }, external: ["https://*"], outdir: join(out, ".css") });
    return { contents: "export default " + JSON.stringify(r.outputFiles.find(f => f.path.endsWith(".css")).text) + ";", loader: "js" };
  });
} };
const bundle = await build({ entryPoints: [join(fixture, "entry.ts")], bundle: true, platform: "browser", format: "iife", write: false, plugins: [cssText] });
writeFileSync(join(out, "bundle.js"), bundle.outputFiles[0].text);
copyFileSync(join(fixture, "index.html"), join(out, "index.html"));

const browser = await chromium.launch();
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
    await page.goto("file://" + join(out, "index.html"));
    await page.waitForSelector('#live .bs-pane[data-state="waiting_auth"]');
    const states = await page.$$eval("#preview .bs-pane", els => els.map(e => e.getAttribute("data-state")));
    assert.deepEqual(states, ["running", "waiting_auth", "waiting_budget", "uncertain", "completed", "failed"]);
    const okPanes = await page.$$eval(".bs-pane", els => els.filter(e => e.querySelector(".tag.ok")).map(e => e.getAttribute("data-state")));
    assert.deepEqual(okPanes, ["completed"], "only completed carries the ok tag");
    assert.equal(await page.$eval("#live .bs-take", b => b.disabled), true, "takeover is a disabled affordance");
    assert.match(await page.textContent("#live"), /12분 남음/);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `no horizontal overflow at ${width} (got ${overflow}px)`);
    await page.screenshot({ path: join(out, `ba10-${width}.png`), fullPage: true });
    await page.close();
  }
  console.log(`PASS BA10 option C browser status at 1440 and 390: 6 states, only completed is ok, takeover disabled, live handoff countdown, no overflow; screenshots in ${out}`);
} finally { await browser.close(); }
