// DP04.13 · option C study slides, end to end in the built app at 1440 and 390 wide.
// Run after `node apps/web/build.mjs` with: node --import tsx tests/c-study-slides-chromium.mjs [outDir]
// Wiring:
// - The session, the study-drafts list and the rest of the app use the real gateway over a synthetic vault.
// - POST /api/student/study-deck answers from a test double that keeps the contract agreed with the SK03.14 lane
//   (200 {status, draft, deck, html} or a refusal), until that route lands.
// - POST /api/student/workspace/slides-export goes to the real route and owner authority, over a synthetic Slides port.
// Covered:
// - The box lists only usable drafts, and a 422 refusal is said plainly.
// - The deck preview runs in a sandboxed, script-less, CSP-locked frame that fetches nothing.
// - Keyboard ←/→ moves through the slides, and the sources are listed in text.
// - The export shows the Slides link and the named losses.
// - No horizontal overflow.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import gateway from "../workers/gateway/src/index.ts";
import { VaultStore } from "../packages/vault/src/vault-store.ts";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.ts";
import { SqliteAudit } from "../packages/vault/src/sql-audit.ts";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.ts";
import { renderReportDeck } from "../packages/core/src/slide-deck.ts";
import { fakeR2Bucket } from "./fake-r2-bucket.ts";
import { courseDeck } from "./slide-deck-fixture.ts";
import { fakeSlides } from "./slides-fake.ts";
import { origin as wsOrigin, setup, tokenA } from "./workspace-gateway-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? mkdtempSync(join(tmpdir(), "dp04-13-"));
const tenantId = "app:" + "5".repeat(32), userId = tenantId, origin = "https://fixture.invalid";
const db = nodeSqlitePort(), bucket = fakeR2Bucket(), vault = new VaultStore(r2ObjectStore(bucket));
const env = { VAULT: bucket, AUDIT: new SqliteAudit(db.sql), APP_SESSIONS: { readSession: async () =>
  ({ tenantId, userId, studentMemoryVerified: true, enabledCapabilities: ["read-source"], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null }) } };
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url));
const tokens = JSON.parse(readFileSync(new URL("../docs/design/sk03-design/tokens.json", import.meta.url), "utf8"));
const deck = await courseDeck(), deckHtml = renderReportDeck(deck, tokens);

// Three study drafts: two that passed review and one that did not (never offered).
async function draft(weekKey, title, violations = []) {
  const courseKey = "ds", artifactId = `study-page/${courseKey}/${weekKey}`, ref = { tenantId, artifactId, revisionId: "rev-" + weekKey };
  await vault.putArtifact({ schemaVersion: "1", ...ref, courseKey, weekKey, kind: "StudyPageDraft", state: "draft", observedAt: "2026-12-01T00:00:00Z",
    contentHash: ref.revisionId, inputRefs: [], evidenceRefs: [], provenance: { state: "derived", method: "fixture" },
    producer: { pluginId: "study-page-builder", version: "1", runId: "fixture", release: "fixture" },
    data: { courseKey, weekKey, title, overview: "합성 개요", units: [{ unitId: "u1", header: "단원", cue: "", body: [], summary: "복습할 내용",
      readCheck: { prompt: "확인" }, selfTest: [], checkpoints: [], markers: [], sourceRefs: [] }], sourceMap: [], integrity: { violations } } });
  await vault.commitHead(ref, null);
  return { artifactId, revisionId: ref.revisionId };
}
const cited = await draft("week-08", "그래프 탐색 복습"), uncited = await draft("week-09", "근거 없는 복습");
await draft("week-10", "검토가 필요한 복습", ["a checkpoint has no evidence"]);

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  for (const width of [1440, 390]) {
    const slides = fakeSlides(), ws = await setup({ api: (url, init) => slides.fetch(url.toString(), init) });
    await ws.connected();
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    await ctx.addCookies([{ name: "__Host-lms-session", value: "x".repeat(32), url: origin, secure: true, httpOnly: true }]);
    const deckAsks = [], stray = [];
    await ctx.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== origin) { stray.push(req.url()); return route.abort(); }
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html;charset=utf-8", body: html });
      if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: "synthetic-student",
        credential: "sealed", verification: { status: "verified", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null } });
      if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: [], updatedAt: null } });
      if (url.pathname === "/api/student/study-deck") {
        const body = req.postDataJSON(); deckAsks.push(body);
        if (body.draft.revisionId === cited.revisionId) return route.fulfill({ json: { status: "ok", draft: body.draft, deck, html: deckHtml } });
        return route.fulfill({ status: 422, json: { status: "no_cited_text" } });
      }
      if (url.pathname === "/api/student/workspace/slides-export") {
        const r = await ws.call(url.pathname, tokenA, { method: req.method(), body: req.postData(),
          headers: { origin: wsOrigin, "content-type": req.headers()["content-type"] ?? "" } });
        return route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() });
      }
      const r = await gateway.fetch(new Request(req.url(), { method: req.method(), headers: await req.allHeaders(), body: req.postData() }), env);
      return route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() });
    });
    const page = await ctx.newPage(); page.setDefaultTimeout(8000);
    await page.goto(origin + "/?ui=c&onboarding=0#notes/study");
    const box = page.locator(".c-slides");
    await box.getByRole("heading", { name: "슬라이드로 만들기" }).waitFor();
    await box.locator(".c-sl-row").first().waitFor();
    const rows = await box.locator(".c-sl-row .c-sl-top b").allTextContents();
    assert.deepEqual(rows.sort(), ["그래프 탐색 복습", "근거 없는 복습"], "only drafts that passed review are offered");

    // A page with no evidence-backed text is refused plainly.
    const bad = box.locator(".c-sl-row", { hasText: "근거 없는 복습" });
    await bad.getByRole("button", { name: "슬라이드 만들기" }).click();
    await bad.getByRole("alert").getByText("근거가 있는 내용이 없어 슬라이드를 만들 수 없어요.").waitFor();
    assert.equal(await bad.locator("iframe, [data-sx-go]").count(), 0, "no preview and no export for a refused page");

    // Keyboard: focus "슬라이드 만들기", press Enter, then move through the preview with the arrow keys.
    const good = box.locator(".c-sl-row", { hasText: "그래프 탐색 복습" });
    await good.getByRole("button", { name: "슬라이드 만들기" }).focus();
    await page.keyboard.press("Enter");
    const view = good.locator(".c-sl-view");
    await view.waitFor();
    assert.equal(await view.evaluate(v => v === document.activeElement), true, "focus moves to the preview");
    const frame = good.locator("iframe");
    assert.equal(await frame.getAttribute("sandbox"), "", "the frame runs no script");
    assert.match(await frame.getAttribute("srcdoc"), /Content-Security-Policy" content="default-src 'none'/);
    assert.match(await frame.getAttribute("title"), new RegExp(`^슬라이드 1 / ${deck.slides.length} · 그래프 탐색: BFS와 DFS$`));
    await page.keyboard.press("ArrowRight");
    await good.locator(".c-sl-nav").getByText(new RegExp(`^2 / ${deck.slides.length}`)).waitFor();
    await page.keyboard.press("ArrowLeft");
    await good.locator(".c-sl-nav").getByText(new RegExp(`^1 / ${deck.slides.length}`)).waitFor();
    assert.equal(await good.getByRole("button", { name: "이전 슬라이드" }).isDisabled(), true);
    const inFrame = await page.frameLocator(".c-sl-row iframe").locator(".slide:visible").count();
    assert.equal(inFrame, 1, "one slide shown at a time");
    const scaled = await frame.evaluate(f => f.getBoundingClientRect().width <= f.parentElement.getBoundingClientRect().width + 1);
    assert.equal(scaled, true, "the 1280-wide slide is scaled into the column");
    await good.locator(".c-sl-src summary").click();
    assert.match(await good.locator(".c-sl-src").innerText(), /\[S1\] 8주차 강의 자료/);

    // Export the previewed deck: the Slides link and the named losses, from the real route over the synthetic port.
    await good.getByRole("button", { name: "Google Slides로 내보내기" }).click();
    await good.getByRole("link", { name: "Slides에서 열기" }).waitFor();
    assert.equal(await good.getByRole("link", { name: "Slides에서 열기" }).getAttribute("href"), "https://docs.google.com/presentation/d/pres-1/edit");
    assert.match(await good.locator(".sx-loss summary").innerText(), /Slides에서 달라지는 점 \d+가지/);
    assert.deepEqual(slides.slides.map(s => s.objectId), deck.slides.map(s => `p_${s.id}`), "the exported deck is the previewed deck");

    assert.deepEqual(deckAsks.map(a => a.draft).sort((a, b) => a.revisionId.localeCompare(b.revisionId)), [cited, uncited]);
    assert.deepEqual(stray, [], "nothing (the frame included) reached outside the app origin");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `no horizontal overflow at ${width} (got ${overflow}px)`);
    await page.screenshot({ path: join(out, `dp04-13-${width}.png`), fullPage: true });
    await ctx.close(); ws.close();
  }
  console.log(`PASS DP04.13 option C study slides at 1440 and 390: usable drafts only, 422 refusal said plainly, sandboxed CSP preview with keyboard ←/→ and listed sources, export with link and named losses, no stray request, no overflow; screenshots in ${out}`);
} finally { await browser.close(); db.close(); }
