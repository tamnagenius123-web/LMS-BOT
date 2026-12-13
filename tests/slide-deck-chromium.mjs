// Explicit browser inspection (SK03.5 / memo H1): node --import tsx tests/slide-deck-chromium.mjs [outDir]
// Renders the course-source minimal-report deck, opens it in Chromium at 1280×720 (deviceScaleFactor 1), checks every
// slot stays inside the canvas and shows all of its content, records the faces actually used, and saves one PNG per slide.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { renderReportDeck } from "../packages/core/src/slide-deck.ts";
import { compileDesign } from "../packages/core/src/slide-design.ts";
import { SK03_PROFILE } from "../packages/core/src/slide-profile.ts";
import { courseDeck } from "./slide-deck-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const outDir = process.argv[2] ?? join(tmpdir(), "sk03-5-deck");
mkdirSync(outDir, { recursive: true });
const deck = await courseDeck();
const html = renderReportDeck(deck, compileDesign(readFileSync("docs/design/sk03-design/DESIGN.md", "utf8"), SK03_PROFILE));
writeFileSync(join(outDir, "deck.html"), html);
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  const report = await page.evaluate(() => [...document.querySelectorAll(".slide")].map(slide => {
    const frame = slide.getBoundingClientRect();
    return { id: slide.dataset.slide, type: slide.dataset.type, width: frame.width, height: frame.height,
      slots: [...slide.querySelectorAll(".slot")].map(el => {
        const box = el.getBoundingClientRect();
        return { slot: el.dataset.slot, inside: box.left >= frame.left && box.top >= frame.top && box.right <= frame.right + 0.5
          && box.bottom <= frame.bottom + 0.5, overflowX: el.scrollWidth - el.clientWidth, overflowY: el.scrollHeight - el.clientHeight,
          family: getComputedStyle(el).fontFamily.split(",")[0] };
      }) };
  }));
  for (const slide of report) {
    assert.deepEqual([slide.width, slide.height], [1280, 720], slide.id);
    for (const s of slide.slots) {
      assert.ok(s.inside, `${slide.id}.${s.slot} leaves the canvas`);
      assert.ok(s.overflowX <= 1 && s.overflowY <= 1, `${slide.id}.${s.slot} clips its content (${s.overflowX}×${s.overflowY})`);
    }
  }
  const cites = await page.locator(".cite").count();
  assert.equal(cites, 7);
  const sections = page.locator(".slide");
  for (let i = 0; i < report.length; i++)
    await sections.nth(i).screenshot({ path: join(outDir, `${String(i + 1).padStart(2, "0")}-${report[i].type}.png`) });
  const faces = await page.evaluate(() => [...document.fonts].filter(f => f.status === "loaded").map(f => f.family));
  writeFileSync(join(outDir, "inspection.json"), JSON.stringify({ template: deck.template, templateRevision: deck.templateRevision,
    profile: deck.profile, viewport: "1280x720@1", loadedWebFonts: faces, slides: report }, null, 1));
  console.log(`PASS SK03.5 minimal-report: ${report.length} slides at 1280×720, ${report.reduce((n, s) => n + s.slots.length, 0)} slots inside the canvas without clipping, ${cites} citations; screenshots in ${outDir}`);
} finally { await browser.close(); }
