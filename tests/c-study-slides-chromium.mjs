// DP04.13 · option C study slides, end to end in the built app at 1440 and 390 wide.
// Run after `node apps/web/build.mjs` with: node --import tsx tests/c-study-slides-chromium.mjs [outDir]
// Wiring:
// - The session, the study-drafts list and the rest of the app use the real gateway over a synthetic vault.
// - POST /api/student/study-deck is SK03.14's real route (study page → cited deck → rendered HTML).
// - POST /api/student/workspace/slides-export goes to the real route and owner authority, over a synthetic Slides port.
// Covered:
// - The box lists only usable drafts, and a 422 refusal is said plainly.
// - The deck preview runs in a sandboxed, script-less, CSP-locked frame that fetches nothing.
// - Keyboard ←/→ moves through the slides, and the sources are listed in text.
// - The export shows the Slides link and the named losses.
// - No horizontal overflow.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import gateway from "../workers/gateway/src/index.ts";
import { VaultStore } from "../packages/vault/src/vault-store.ts";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.ts";
import { SqliteAudit } from "../packages/vault/src/sql-audit.ts";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.ts";
import { fakeR2Bucket } from "./fake-r2-bucket.ts";
import { fakeSlides } from "./slides-fake.ts";
import { origin as wsOrigin, setup, tokenA } from "./workspace-gateway-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? mkdtempSync(join(tmpdir(), "dp04-13-"));
const tenantId = "app:" + "5".repeat(32), userId = tenantId, origin = "https://fixture.invalid";
const db = nodeSqlitePort(), bucket = fakeR2Bucket(), vault = new VaultStore(r2ObjectStore(bucket));
const env = { VAULT: bucket, AUDIT: new SqliteAudit(db.sql), APP_SESSIONS: { readSession: async () =>
  ({ tenantId, userId, studentMemoryVerified: true, enabledCapabilities: ["read-source"], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null }) } };
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url));

// Three study drafts: one with evidence-backed checkpoints, one with only generated interpretation (no cited text),
// and one that failed review (never offered). The cited lecture notes are the student's own artifact.
const courseKey = "2099-1/SYN-101/01";
async function put(artifactId, revisionId, kind, data, extra = {}) {
  const ref = { tenantId, artifactId, revisionId };
  await vault.putArtifact({ schemaVersion: "1", ...ref, kind, state: "draft", courseKey, observedAt: "2026-12-01T00:00:00Z",
    contentHash: revisionId, inputRefs: [], evidenceRefs: [], provenance: { state: "derived", method: "fixture" },
    producer: { pluginId: "study-page-builder", version: "1", runId: "fixture", release: "fixture" }, data, ...extra });
  await vault.commitHead(ref, null);
  return ref;
}
const notes = await put("notes/lec8", "n1", "RawItem", { title: "8주차 강의 노트" });
const ev = page => ({ ...notes, anchor: { kind: "page", page } });
const unit = (unitId, over) => ({ unitId, header: `단원 ${unitId}`, cue: "", summary: "요약", readCheck: { prompt: "확인" },
  selfTest: [], markers: [], sourceRefs: [], checkpoints: [], body: [], ...over });
async function draft(weekKey, title, units, violations = []) {
  const ref = await put(`study-page/${courseKey}/${weekKey}`, "rev-" + weekKey, "StudyPageDraft",
    { courseKey, weekKey, title, overview: "합성 개요", units, sourceMap: [notes], integrity: { violations } }, { weekKey });
  return { artifactId: ref.artifactId, revisionId: ref.revisionId };
}
const cited = await draft("w08", "그래프 탐색 복습", [unit("u1", { checkpoints: [
  { text: "BFS는 큐를 써서 가까운 정점부터 방문한다.", evidence: ev(3) }, { text: "DFS는 스택이나 재귀로 한 경로를 끝까지 따라간다.", evidence: ev(4) }] }),
  unit("u2", { checkpoints: [{ text: "두 탐색 모두 방문 표시로 같은 정점을 다시 방문하지 않는다.", evidence: ev(5) }] })]);
const uncited = await draft("w09", "근거 없는 복습", [unit("u1", { body: [{ kind: "generated-interpretation", text: "해석", locator: "", evidence: ev(1) }] })]);
await draft("w10", "검토가 필요한 복습", [unit("u1", {})], ["a checkpoint has no evidence"]);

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
      if (url.pathname === "/api/student/study-deck") deckAsks.push(req.postDataJSON());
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

    // U104 (WCAG 4.1.3, ARIA22): the box's one live region exists before any result; the same element announces each one.
    const region = box.locator('[role="status"]');
    assert.equal(await region.count(), 1, "one live region in the slides box");
    const live = await region.elementHandle();
    const said = async (pattern, label) => {
      for (let i = 0; i < 40 && !pattern.test(await live.evaluate(n => n.textContent ?? "")); i++) await page.waitForTimeout(100);
      assert.equal(await live.evaluate(n => n.isConnected), true, `${label}: the live region that existed before is still there`);
      assert.match(await live.evaluate(n => n.textContent ?? ""), pattern, `${label}: it announces the change`);
      // the Google Slides export block keeps its own region until U102 settles slides-export.ts
      assert.equal(await box.locator(':is([role="status"], [role="alert"], [aria-live]):not(.c-sl-export *)').count(), 1, `${label}: no status node was created with its text`);
    };

    // A page with no evidence-backed text is refused plainly.
    const bad = box.locator(".c-sl-row", { hasText: "근거 없는 복습" });
    await bad.getByRole("button", { name: "슬라이드 만들기" }).click();
    await bad.getByText("근거가 있는 내용이 없어 슬라이드를 만들 수 없어요.").waitFor();
    await said(/근거 없는 복습 · 근거가 있는 내용이 없어 슬라이드를 만들 수 없어요\./, "refusal");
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
    const total = Number(/^슬라이드 1 \/ (\d+)/.exec(await frame.getAttribute("title"))?.[1]);
    assert.ok(total >= 4, `cover, section, content and closing slides (got ${total})`);
    await said(new RegExp(`그래프 탐색 복습 · 슬라이드 ${total}장을 만들었어요`), "deck made");
    // the live regions (the box's and the export block's) are announced, never shown: 1×1 and clipped in the built app
    for (const size of await box.locator('[role="status"]').evaluateAll(ns => ns.map(n => [n.getBoundingClientRect().width, n.getBoundingClientRect().height])))
      assert.ok(size[0] <= 1 && size[1] <= 1, `the live region is visually hidden (got ${size})`);
    assert.equal(await box.locator('[role="status"]').count(), 2, "the box's region and the export block's region");
    await page.keyboard.press("ArrowRight");
    await good.locator(".c-sl-nav").getByText(new RegExp(`^2 / ${total}`)).waitFor();
    await said(new RegExp(`^슬라이드 2 / ${total}`), "slide step");
    await page.keyboard.press("ArrowLeft");
    await good.locator(".c-sl-nav").getByText(new RegExp(`^1 / ${total}`)).waitFor();
    assert.equal(await good.getByRole("button", { name: "이전 슬라이드" }).isDisabled(), true);
    const inFrame = await page.frameLocator(".c-sl-row iframe").locator(".slide:visible").count();
    assert.equal(inFrame, 1, "one slide shown at a time");
    const scaled = await frame.evaluate(f => f.getBoundingClientRect().width <= f.parentElement.getBoundingClientRect().width + 1);
    assert.equal(scaled, true, "the 1280-wide slide is scaled into the column");
    await good.locator(".c-sl-src summary").click();
    assert.match(await good.locator(".c-sl-src").innerText(), /\[S1\] 8주차 강의 노트 · p\. 3/);
    for (let i = 1; i < total; i++) await good.getByRole("button", { name: "다음 슬라이드" }).click();
    assert.match(await page.frameLocator(".c-sl-row iframe").locator(".slide:visible").innerText(), /8주차 강의 노트/, "the last slide lists the sources");

    // Export the previewed deck: the Slides link and the named losses, from the real route over the synthetic port.
    await good.getByRole("button", { name: "Google Slides로 내보내기" }).click();
    await good.getByRole("link", { name: "Slides에서 열기" }).waitFor();
    assert.equal(await good.getByRole("link", { name: "Slides에서 열기" }).getAttribute("href"), "https://docs.google.com/presentation/d/pres-1/edit");
    assert.match(await good.locator(".sx-loss summary").innerText(), /Slides에서 달라지는 점 \d+가지/);
    assert.equal(slides.slides.length, total, "the exported deck is the previewed deck");
    assert.ok([...slides.slides.flatMap(p => [...p.elements.values()])].some(t => t.includes("BFS는 큐를 써서")), "the cited text reached Slides");

    assert.deepEqual(deckAsks.map(a => a.draft).sort((a, b) => a.revisionId.localeCompare(b.revisionId)), [cited, uncited]);
    assert.deepEqual(stray, [], "nothing (the frame included) reached outside the app origin");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `no horizontal overflow at ${width} (got ${overflow}px)`);
    await page.screenshot({ path: join(out, `dp04-13-${width}.png`), fullPage: true });
    await ctx.close(); ws.close();
  }
  console.log(`PASS DP04.13 option C study slides at 1440 and 390: usable drafts only, 422 refusal said plainly, sandboxed CSP preview with keyboard ←/→ and listed sources, export with link and named losses, no stray request, no overflow; screenshots in ${out}`);
} finally { await browser.close(); db.close(); }
