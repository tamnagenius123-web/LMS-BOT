// SK03.6 (memo H2) evidence run: node --import tsx tests/slide-deck-receipts.mjs <outDir> [template]
// SK03.8+: the optional template id (default minimal-report) runs the same receipts for any registered template.
// Serves the SK03.5 course-source deck and its vendored OFL faces from local files (no network), then records the
// memo's evidence classes separately: source/profile lint, target readback (DOM vs DeckSpec) and a live demonstration
// receipt (per-slide screenshot sha256, loaded faces, clipping metrics; UNREVIEWED until a person reviews it).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { checkVisualReceipt, deckEvidenceRecord, lintDeckHtml } from "../packages/core/src/deck-receipt.ts";
import { renderReportDeck } from "../packages/core/src/slide-deck.ts";
import { compileDesign } from "../packages/core/src/slide-design.ts";
import { deckFontFaceCss, DECK_FONTS } from "../packages/core/src/slide-fonts.ts";
import { SK03_PROFILE } from "../packages/core/src/slide-profile.ts";
import { lintTemplate } from "../packages/core/src/slide-template.ts";
import { SLIDE_TEMPLATES } from "../packages/core/src/slide-templates/index.ts";
import { academicDeck, courseDeck, dataDeck, photoDeck } from "./slide-deck-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const outDir = process.argv[2];
assert.ok(outDir, "usage: slide-deck-receipts.mjs <outDir>");
mkdirSync(outDir, { recursive: true });
const origin = "https://deck.invalid";
// data-focus is shown with its data slide (dataDeck); the other templates render the course deck as is.
// photo-cover is shown with its source-derived fixture images (photoDeck).
const deck = process.argv[3] === "data-focus" ? await dataDeck() : process.argv[3] === "photo-cover" ? await photoDeck() : process.argv[3] === "academic" ? await academicDeck() : await courseDeck(process.argv[3]);
const template = SLIDE_TEMPLATES[deck.template];
const tokens = compileDesign(readFileSync("docs/design/sk03-design/DESIGN.md", "utf8"), SK03_PROFILE);
const fonts = deckFontFaceCss((pkg, file) => readFileSync(`node_modules/${pkg}/${file}`, "utf8"), (pkg, file) => `/fonts/${pkg}/${file}`);
// Negative control: SK03_RECEIPT_NO_FONTS=1 renders without the faces, and the receipt must be refused.
const html = renderReportDeck(deck, tokens, process.env.SK03_RECEIPT_NO_FONTS === "1" ? "" : fonts);

// Source/profile lint covers both the rendered deck (every role variable defined) and the template source (lintTemplate).
const lintMissing = [...lintDeckHtml(html, tokens).map(v => `undefined role ${v}`), ...lintTemplate(template, tokens)];
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const requested = [], served = new Map();
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    requested.push(url.origin);
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/deck.html") return route.fulfill({ contentType: "text/html; charset=utf-8", body: html });
    // SK03.10: deck images are committed fixtures, served from the repository and hashed as they are served.
    if (url.pathname.startsWith("/fixtures/sk03/")) {
      const body = readFileSync(`tests${url.pathname}`);
      served.set(url.pathname.slice(1), createHash("sha256").update(body).digest("hex"));
      return route.fulfill({ contentType: "image/png", body });
    }
    const font = DECK_FONTS.find(f => url.pathname.startsWith(`/fonts/${f.package}/files/`));
    if (!font) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({ contentType: "font/woff2", body: readFileSync(`node_modules${url.pathname.slice("/fonts".length)}`) });
  });
  await page.goto(origin + "/deck.html");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every(i => i.complete));

  // Target readback: what the consumer sees in the rendered DOM, compared to the DeckSpec.
  const dom = await page.evaluate(() => [...document.querySelectorAll(".slide")].map(slide => ({
    id: slide.dataset.slide, type: slide.dataset.type,
    text: Object.fromEntries([...slide.querySelectorAll(".slot")].map(s => [s.dataset.slot, s.innerText])),
    bullets: [...slide.querySelectorAll("li[data-sources]")].map(li => ({ text: li.firstChild.textContent, sources: li.dataset.sources.split(" "),
      cites: [...li.querySelectorAll(".cite")].map(c => c.dataset.cite) })),
    listed: [...slide.querySelectorAll("li[data-source]")].map(li => li.dataset.source),
    images: [...slide.querySelectorAll("img[data-image]")].map(i => ({ key: i.dataset.image, src: i.getAttribute("src"),
      width: i.naturalWidth, height: i.naturalHeight, fit: getComputedStyle(i).objectFit, at: getComputedStyle(i).objectPosition })),
    points: [...slide.querySelectorAll("[data-point]")].map(el => ({ source: el.dataset.source, value: Number(el.dataset.value), text: el.innerText })),
  })));
  const readbackProblems = [];
  deck.slides.forEach((slide, i) => {
    const got = dom[i];
    if (!got || got.id !== slide.id || got.type !== slide.type) return readbackProblems.push(`slide ${i} is not ${slide.id}`);
    // Only fields this template shows on this slide type; a content "index" slot shows the ordinal, checked by the unit test.
    const shown = new Set(template.slides[slide.type].map(s => s.slot));
    for (const key of ["kicker", "title", "subtitle", "meta", "index", "desc"]) if (key in slide && shown.has(key) && got.text[key] !== slide[key])
      readbackProblems.push(`${slide.id}.${key} reads back differently`);
    if (slide.type === "content" || slide.type === "figure") slide.bullets.forEach((b, j) => {
      const g = got.bullets[j];
      if (!g || g.text !== b.text || g.sources.join() !== b.sources.join() || g.cites.join() !== b.sources.join())
        readbackProblems.push(`${slide.id} bullet ${j + 1} or its citations read back differently`);
    });
    // SK03.10: each image the slide names loaded at its declared pixel size, from bytes matching its pinned sha256.
    const image = slide.image && deck.images.find(i => i.key === slide.image), gotImage = got.images[0];
    if (got.images.length !== (image ? 1 : 0)) readbackProblems.push(`${slide.id} shows ${got.images.length} images`);
    else if (image && (gotImage.key !== image.key || gotImage.width !== image.width || gotImage.height !== image.height
      || served.get(image.src) !== image.sha256 || gotImage.fit !== SLIDE_TEMPLATES[deck.template].slides[slide.type].find(d => d.fit)?.fit))
      readbackProblems.push(`${slide.id} image ${image.key} reads back differently`);
    if (slide.type === "closing" && got.listed.join() !== slide.sources.join()) readbackProblems.push(`${slide.id} sources read back differently`);
    // SK03.9: every source-bound number reads back with its source, value, label and unit, in deck order.
    if (slide.type === "data") [...slide.stats, ...slide.chart.bars].forEach((p, j) => {
      const g = got.points[j];
      if (!g || g.source !== p.source || g.value !== p.value || !g.text.includes(p.label) || !g.text.includes(`${p.value.toLocaleString("en-US")} ${p.unit}`))
        readbackProblems.push(`${slide.id} data point ${j + 1} reads back differently`);
    });
  });

  // Live demonstration: per-slide screenshots, loaded faces and clipping metrics.
  const metrics = await page.evaluate(() => ({
    loaded: [...new Set([...document.fonts].filter(f => f.status === "loaded").map(f => f.family.replace(/^["']|["']$/g, "")))].sort(),
    slides: [...document.querySelectorAll(".slide")].map(slide => {
      const frame = slide.getBoundingClientRect();
      return { id: slide.dataset.slide, type: slide.dataset.type, width: frame.width, height: frame.height,
        slots: [...slide.querySelectorAll(".slot")].filter(el => el.innerText.trim()).map(el => {
          const box = el.getBoundingClientRect();
          return { slot: el.dataset.slot, inside: box.left >= frame.left && box.top >= frame.top && box.right <= frame.right + 0.5
            && box.bottom <= frame.bottom + 0.5, overflowX: el.scrollWidth - el.clientWidth, overflowY: el.scrollHeight - el.clientHeight,
            family: getComputedStyle(el).fontFamily.split(",")[0].trim().replace(/^["']|["']$/g, "") };
        }) };
    }),
  }));
  const sections = page.locator(".slide");
  const slides = [];
  for (let i = 0; i < metrics.slides.length; i++) {
    const png = await sections.nth(i).screenshot();
    const name = `${String(i + 1).padStart(2, "0")}-${metrics.slides[i].id}.png`;
    writeFileSync(join(outDir, name), png);
    slides.push({ ...metrics.slides[i], screenshot: name, screenshotSha256: createHash("sha256").update(png).digest("hex") });
  }
  const visual = { evidenceClass: "live-demonstration", template: deck.template, templateRevision: deck.templateRevision, profile: deck.profile,
    viewport: { width: 1280, height: 720, deviceScaleFactor: 1 },
    requiredFonts: [...new Set(slides.flatMap(s => s.slots.map(x => x.family)))].sort(), loadedWebFonts: metrics.loaded, slides,
    review: { status: "UNREVIEWED" } };
  const visualCheck = checkVisualReceipt(visual);
  const record = deckEvidenceRecord([
    { evidenceClass: "source-profile-lint", result: lintMissing.length ? "FAILED" : "PASSED", ref: lintMissing.join("; ") || `lintDeckHtml: all role variables defined; lintTemplate(${template.revision}): clean` },
    { evidenceClass: "target-readback", result: readbackProblems.length ? "FAILED" : "PASSED", ref: readbackProblems.join("; ") || `${dom.length} slides read back from the rendered DOM` },
    { evidenceClass: "live-demonstration", result: visualCheck.result, ref: "visual receipt below" },
  ]);
  const network = [...new Set(requested)];
  writeFileSync(join(outDir, "receipts.json"), JSON.stringify({ deck: { template: deck.template, templateRevision: deck.templateRevision,
    profile: deck.profile, exportClaims: template.exportClaims, sources: deck.sources.map(s => `${s.artifactId}@${s.revisionId} ${s.locator}`) },
    fonts: DECK_FONTS.map(f => `${f.package}@${f.version} (OFL-1.1) as '${f.family}'`), network, record, visual, visualCheck }, null, 1) + "\n");
  assert.deepEqual(network, [origin], "nothing but the local deck origin was requested");
  assert.deepEqual(visualCheck.reasons, [], visualCheck.reasons.join("; "));
  assert.deepEqual(record.map(r => r.result), ["NOT_RUN", "PASSED", "PASSED", "UNREVIEWED"]);
  console.log(`PASS ${deck.templateRevision} receipts: lint PASSED, readback PASSED (${dom.length} slides), live demonstration UNREVIEWED with ${slides.length} screenshots; loaded ${metrics.loaded.join(", ")}`);
} finally { await browser.close(); }
