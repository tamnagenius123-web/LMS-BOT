// SK03.7 explicit browser proof: node --import tsx tests/slides-export-chromium.mjs [outDir]
// Bundles tests/fixtures/sk03-7-slides-export with option C's stylesheet and opens it in the preinstalled Chromium at
// 1440 and 390 wide. Every export request the page makes goes to the real gateway route (student-workspace.ts) and the
// owner's real secret authority on SQLite, whose Google side is a synthetic Slides port (tests/slides-fake.ts) and a
// synthetic OAuth token endpoint. Asserts: a passing export opens the Slides URL and lists the named losses; a target
// that drops text shows readback FAILED with the mismatch and never the word for exported; no Drive grant makes zero
// Slides calls and says so; an unconfigured app says so; no deck disables the button; keyboard-only works; no
// horizontal overflow at 390. Synthetic data only; nothing leaves the process.
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { WORKSPACE_SCOPE_URIS } from "../packages/contracts/src/workspace-connection.ts";
import { courseDeck } from "./slide-deck-fixture.ts";
import { fakeSlides } from "./slides-fake.ts";
import { origin, setup, tokenA } from "./workspace-gateway-fixture.ts";

const { build } = createRequire(new URL("../apps/web/package.json", import.meta.url))("esbuild");
const { chromium } = createRequire(import.meta.url)("playwright");

const fixture = fileURLToPath(new URL("./fixtures/sk03-7-slides-export/", import.meta.url));
const out = process.argv[2] ?? mkdtempSync(join(tmpdir(), "sk03-7-"));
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

const deck = await courseDeck();
async function scenario(opts) {
  const slides = fakeSlides(opts.slides);
  const s = await setup({ configured: opts.configured, granted: opts.granted, api: (url, init) => slides.fetch(url.toString(), init) });
  if (opts.connect) await s.connected();
  return { s, slides, calls: () => s.google.filter(c => c.url.startsWith("https://slides.googleapis.com/")).length };
}

const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP * ~NOTFOUND"] });
try {
  for (const width of [1440, 390]) {
    const gw = {
      passed: await scenario({ connect: true }),
      lossy: await scenario({ connect: true, slides: { dropTextFor: "e_cover_title" } }),
      nodrive: await scenario({ connect: true, granted: () => WORKSPACE_SCOPE_URIS["gmail-read"] }),
      unconfigured: await scenario({ configured: false }),
    };
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
    await page.addInitScript(d => { window.__DECK = d; }, deck);
    const asked = [];
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/" || url.pathname === "/index.html") return route.fulfill({ contentType: "text/html", body: readFileSync(join(out, "index.html")) });
      if (url.pathname === "/bundle.js") return route.fulfill({ contentType: "text/javascript", body: readFileSync(join(out, "bundle.js")) });
      const m = /^\/(\w+)(\/api\/student\/workspace\/slides-export)$/.exec(url.pathname);
      if (!m || !gw[m[1]]) return route.fulfill({ status: 404, body: "" });
      asked.push(m[1]);
      const r = route.request();
      const response = await gw[m[1]].s.call(m[2], tokenA, { method: r.method(), body: r.postData(),
        headers: { origin: r.headers().origin ?? "", "content-type": r.headers()["content-type"] ?? "" } });
      return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    });
    await page.goto(origin + "/");

    // Keyboard-only: tab to the first export button and press Enter.
    const first = page.getByRole("button", { name: "Google Slides로 내보내기" }).first();
    await first.focus();
    await page.keyboard.press("Enter");
    for (const id of ["lossy", "nodrive", "unconfigured"]) await page.locator(`#${id} [data-sx-go]`).click();
    for (const id of ["passed", "lossy"]) await page.locator(`#${id} a[href^="https://docs.google.com/presentation/d/"]`).waitFor();
    for (const id of ["nodrive", "unconfigured"]) await page.locator(`#${id} [role=alert]`).waitFor();

    const passed = await page.locator("#passed").innerText();
    assert.match(passed, /다시 읽어 모든 글자가 그대로인 것을 확인했어요/);
    assert.equal(await page.locator("#passed a").getAttribute("href"), "https://docs.google.com/presentation/d/pres-1/edit");
    assert.equal(await page.locator("#passed a").getAttribute("target"), "_blank");
    assert.match(passed, /Slides에서 달라지는 점 \d+가지 · \d+곳/);
    await page.locator("#passed .sx-loss summary").click();
    assert.match(await page.locator("#passed .sx-loss").innerText(), /글꼴은 Slides 기본 글꼴로 바뀌어요/);
    assert.equal(await page.locator("#passed .tag.ok").count(), 1);

    const lossy = await page.locator("#lossy").innerText();
    assert.match(lossy, /확인 실패/);
    assert.match(lossy, /프레젠테이션은 만들어졌지만, 다시 읽어 보니 계획과 달라요/);
    assert.match(lossy, /e_cover_title · 글자가 계획과 달라요/);
    assert.doesNotMatch(lossy, /내보냈어요|확인했어요/, "a failed readback never reads as a clean export");
    assert.equal(await page.locator("#lossy .tag.ok").count(), 0);
    assert.equal(await page.getByRole("link", { name: "Slides에서 열어 확인하기" }).count(), 1);

    assert.match(await page.locator("#nodrive").innerText(), /Drive 권한을 허용하지 않아 Slides를 만들지 않았어요/);
    assert.equal(gw.nodrive.calls(), 0, "no Drive grant: zero Slides calls");
    assert.match(await page.locator("#unconfigured").innerText(), /Google 연동 앱이 아직 설정되지 않았어요/);
    assert.equal(gw.unconfigured.calls(), 0);
    assert.equal(await page.locator("#nodeck [data-sx-go]").isDisabled(), true);
    assert.match(await page.locator("#nodeck").innerText(), /내보낼 발표 자료가 아직 없어요/);
    assert.deepEqual(asked.sort(), ["lossy", "nodrive", "passed", "unconfigured"], "one request per scenario; no deck sends nothing");
    assert.equal(gw.passed.slides.slides.length, deck.slides.length);
    assert.ok(await page.getByRole("heading", { name: "Google Slides" }).count() === 5, "each control is named");

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `no horizontal overflow at ${width} (got ${overflow}px)`);
    await page.screenshot({ path: join(out, `sk03-7-${width}.png`), fullPage: true });
    await page.close();
    for (const g of Object.values(gw)) g.s.close();
  }
  console.log(`PASS SK03.7 option C Slides export at 1440 and 390: passed readback with URL and named losses, FAILED readback with mismatch and no clean-export wording, no-Drive refusal with 0 Slides calls, unconfigured, no deck; keyboard Enter; no overflow; screenshots in ${out}`);
} finally { await browser.close(); }
