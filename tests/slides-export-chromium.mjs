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
copyFileSync(join(fixture, "u102.html"), join(out, "u102.html"));

const deck = await courseDeck();
/** U104 (WCAG 4.1.3, ARIA22): the export block's one live region, taken as a handle BEFORE the action. `said` waits
 *  until the same element (still in the page) holds `pattern`, and no other live node exists in the block. */
async function liveOf(block) {
  const region = block.locator('[role="status"]');
  assert.equal(await region.count(), 1, "one live region in the export block");
  const handle = await region.elementHandle();
  return async (pattern, label) => {
    for (let i = 0; i < 80 && !pattern.test(await handle.evaluate(n => n.textContent ?? "")); i++) await block.page().waitForTimeout(100);
    assert.equal(await handle.evaluate(n => n.isConnected), true, `${label}: the live region that existed before is still there`);
    assert.match(await handle.evaluate(n => n.textContent ?? ""), pattern, `${label}: it announces the answer`);
    assert.equal(await block.locator('[role="status"], [role="alert"], [aria-live]').count(), 1, `${label}: no live node was created with its text`);
  };
}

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
    const saidLossy = await liveOf(page.locator("#lossy")), saidNoDrive = await liveOf(page.locator("#nodrive"));
    for (const id of ["lossy", "nodrive", "unconfigured"]) await page.locator(`#${id} [data-sx-go]`).click();
    for (const id of ["passed", "lossy"]) await page.locator(`#${id} a[href^="https://docs.google.com/presentation/d/"]`).waitFor();
    for (const id of ["nodrive", "unconfigured"]) await page.locator(`#${id} .tag`).filter({ hasText: "실패" }).waitFor();
    await saidLossy(/프레젠테이션은 만들어졌지만, 다시 읽어 보니 계획과 달라요/, `${width} lossy`);
    await saidNoDrive(/Drive 권한을 허용하지 않아 Slides를 만들지 않았어요/, `${width} nodrive`);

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

    // U102: an export whose answer was lost is not made twice. `lost` and `reload` drop the first answer after the
    // gateway made the presentation; `stalled` stops after Google named it. Each records the attempt keys it was sent.
    const u = { lost: await scenario({ connect: true }), stalled: await scenario({ connect: true, slides: { fail: { at: "update", status: 500 } } }),
      reload: await scenario({ connect: true }) };
    const keys = { lost: [], stalled: [], reload: [] }, drop = { lost: 1, reload: 1 };
    const page2 = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
    // one deck per scenario: the pending attempt is kept per deck identity, as one control per deck has in the app
    const variant = name => ({ ...deck, slides: deck.slides.map((x, i) => i !== deck.slides.findIndex(y => y.bullets?.length) ? x
      : { ...x, bullets: x.bullets.map((b, j) => j ? b : { ...b, text: `${b.text} (${name})` }) }) });
    await page2.addInitScript(([d, ds]) => { window.__DECK = d; window.__DECKS = ds; },
      [deck, { lost: variant("lost"), stalled: variant("stalled"), reload: variant("reload") }]);
    await page2.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/u102.html") return route.fulfill({ contentType: "text/html", body: readFileSync(join(out, "u102.html")) });
      if (url.pathname === "/bundle.js") return route.fulfill({ contentType: "text/javascript", body: readFileSync(join(out, "bundle.js")) });
      const m = /^\/(\w+)(\/api\/student\/workspace\/slides-export)$/.exec(url.pathname);
      if (!m || !u[m[1]]) return route.fulfill({ status: 404, body: "" });
      const r = route.request();
      keys[m[1]].push(JSON.parse(r.postData()).attemptKey);
      const response = await u[m[1]].s.call(m[2], tokenA, { method: r.method(), body: r.postData(),
        headers: { origin: r.headers().origin ?? "", "content-type": r.headers()["content-type"] ?? "" } });
      if (drop[m[1]]) { drop[m[1]]--; return route.abort("connectionreset"); } // the gateway finished; the answer is lost
      return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    });
    await page2.goto(origin + "/u102.html");
    const saidLost = await liveOf(page2.locator("#lost"));
    for (const id of ["lost", "stalled", "reload"]) await page2.locator(`#${id} [data-sx-go]`).click();
    for (const id of ["lost", "stalled", "reload"]) await page2.locator(`#${id} [data-sx-check]`).waitFor();

    const lost = page2.locator("#lost");
    await saidLost(/Slides 결과를 확인하지 못했어요/, `${width} unknown`);
    assert.match(await lost.innerText(), /Slides 결과를 확인하지 못했어요. 이미 만들어졌을 수 있으니 Google Drive에서 먼저 확인해 주세요/);
    assert.equal(await lost.locator("[data-sx-go]").count(), 0, "no plain 다시 내보내기 while the outcome is unknown");
    assert.match(await lost.innerText(), /새로 내보내면 Slides 사본이 하나 더 생길 수 있어요/);
    await lost.getByRole("button", { name: "다시 확인" }).click();
    await lost.locator('a[href="https://docs.google.com/presentation/d/pres-1/edit"]').waitFor();
    await saidLost(/모든 글자가 그대로인 것을 확인했어요/, `${width} rechecked`);
    assert.match(await lost.innerText(), /확인됨/);
    assert.equal(keys.lost.length, 2);
    assert.equal(keys.lost[0], keys.lost[1], "다시 확인 sends the same attempt");
    assert.equal(u.lost.calls() > 0 && u.lost.s.google.filter(c => c.url === "https://slides.googleapis.com/v1/presentations").length, 1, "one presentation");

    const stalled = page2.locator("#stalled");
    assert.match(await stalled.innerText(), /Slides에 만들다가 멈췄어요/);
    assert.equal(await stalled.getByRole("link", { name: "만들다 만 Slides 열기" }).getAttribute("href"), "https://docs.google.com/presentation/d/pres-1/edit");
    assert.equal(await stalled.locator("[data-sx-go]").count(), 0);

    // reload after the lost answer: the deck's pending attempt survives in sessionStorage and the next 내보내기 reuses it
    await page2.reload();
    await page2.locator("#reload [data-sx-go]").click();
    await page2.locator('#reload a[href="https://docs.google.com/presentation/d/pres-1/edit"]').waitFor();
    assert.equal(keys.reload.length, 2);
    assert.equal(keys.reload[0], keys.reload[1], "a reload reuses the pending attempt instead of making a second presentation");
    assert.equal(u.reload.s.google.filter(c => c.url === "https://slides.googleapis.com/v1/presentations").length, 1);
    const stash = await page2.evaluate(() => Object.keys(sessionStorage).filter(k => k.startsWith("lms.c.slides-attempt:"))
      .map(k => [k, sessionStorage.getItem(k)]));
    assert.ok(stash.every(([k, v]) => /^lms\.c\.slides-attempt:[0-9a-f]{32}$/.test(k) && /^slides-[0-9a-f-]{36}$/.test(v)),
      "only a deck hash and a key are stored: " + JSON.stringify(stash));
    assert.ok(!stash.some(([, v]) => v === keys.reload[0]), "a definite answer clears the reload deck's pending attempt");
    const overflow2 = await page2.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow2 <= 0, `U102 page: no horizontal overflow at ${width} (got ${overflow2}px)`);
    await page2.screenshot({ path: join(out, `u102-${width}.png`), fullPage: true });
    await page2.close();
    for (const g of Object.values(u)) g.s.close();
  }
  console.log(`PASS SK03.7 option C Slides export at 1440 and 390: passed readback with URL and named losses, FAILED readback with mismatch and no clean-export wording, no-Drive refusal with 0 Slides calls, unconfigured, no deck; keyboard Enter; no overflow; U102 lost answer, stalled create and reload never make a second presentation; screenshots in ${out}`);
} finally { await browser.close(); }
