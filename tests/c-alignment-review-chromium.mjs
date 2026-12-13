// U48 · option C alignment review, proven in the built app against the real gateway route over seeded vault data:
// the notes study page opens the review; per span the speech, STT proposal, textbook-typo proposal and material text are
// separate labelled parts; unresolved spans and alternatives are inspectable; keyboard Esc closes and focus returns.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { hashValue } from "../packages/core/src/collection.ts";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.ts";
import { publishRevision } from "../packages/vault/src/publish-revision.ts";
import { r2ObjectStore } from "../packages/vault/src/r2-object-store.ts";
import { SqliteAudit } from "../packages/vault/src/sql-audit.ts";
import { VaultStore } from "../packages/vault/src/vault-store.ts";
import { attributedArtifactId } from "../workers/media/src/offline-upload.ts";
import { alignmentFixture } from "./alignment-review-fixture.ts";
import { fakeR2Bucket } from "./fake-r2-bucket.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const tenantId = "app:" + "6".repeat(32), userId = tenantId, origin = "https://fixture.invalid";
const session = { tenantId, userId, studentMemoryVerified: true, enabledCapabilities: ["read-source"], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
const db = nodeSqlitePort(), bucket = fakeR2Bucket(), vault = new VaultStore(r2ObjectStore(bucket)), now = () => "2026-12-14T00:00:00.000Z";
const env = { VAULT: bucket, AUDIT: new SqliteAudit(db.sql), APP_SESSIONS: { readSession: async () => session } };
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url));
const shots = process.env.U48_SCREENSHOT_DIR;

const owner = await hashValue(["student-recording-owner", tenantId, userId]), sha = "a".repeat(64), courseKey = "2026-2/CSE101/01";
const recording = { tenantId, artifactId: `recordings/${owner}/${sha}`, revisionId: sha };
const draft = (artifactId, kind, data) => ({ schemaVersion: "1", tenantId, artifactId, kind, courseKey, state: "complete",
  provenance: { state: "derived", method: "fixture" }, producer: { pluginId: "fixture", version: "1", runId: "r", release: "fixture" },
  inputRefs: [], evidenceRefs: [], data });
await publishRevision(vault, draft(attributedArtifactId(owner, sha), "AttributedRecording", { occurrence:
  { courseKey, date: "2026-12-14", dayOfWeek: "mon", meetings: [{ periodText: "3-4교시", room: "정보과학관 101" }] } }), now);
await publishRevision(vault, draft("offline-mapping:proof", "MappingResult",
  await alignmentFixture(tenantId, recording, { tenantId, artifactId: "transcript-1", revisionId: "t1" })), now);

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const reads = [], external = [];
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: shots ? 2 : 1, serviceWorkers: "block" });
    await ctx.addCookies([{ name: "__Host-lms-session", value: "x".repeat(32), url: origin, secure: true, httpOnly: true }]);
    await ctx.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== origin) { external.push(url.origin); return route.abort(); }
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html;charset=utf-8", body: html });
      const r = await gateway.fetch(new Request(req.url(), { method: req.method(), headers: await req.allHeaders(), body: req.postData() }), env);
      if (url.pathname === "/api/student/recordings/alignment") reads.push(r.status);
      return route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() });
    });
    const page = await ctx.newPage(); page.setDefaultTimeout(8000);
    // Preview mode renders the built app's own study page (its units carry the offline-mapping textbook block); the
    // review's read still goes through the real gateway route with the session cookie.
    await page.goto(origin + "/?mode=preview&ui=c&onboarding=0#notes/study");
    const open = page.getByRole("button", { name: "매핑 검토" }).first();
    const before = external.length; // the preview page's own web-font requests happen before the review opens
    await open.click();
    const dialog = page.getByRole("dialog", { name: "교재 매핑 검토" });
    await dialog.getByText("녹음 1개 · 구간 5개. 제안은 원문과 자료를 바꾸지 않아요.").waitFor();
    assert.ok(reads.length >= 1 && reads.every(s => s === 200), "the review reads the real route: " + reads);
    await dialog.getByRole("heading", { name: "2026-2/CSE101/01 · 2026-12-14 (월) 3-4교시" }).waitFor();
    const spans = dialog.locator(".ar-span");
    assert.equal(await spans.count(), 5);
    // Span 2: the speech is verbatim; the STT proposal is a separate labelled part, not applied.
    const second = spans.nth(1);
    assert.equal(await second.locator(".ar-speech p").textContent(), "push 연산음 원소를 맨 위에 넣는다");
    assert.match(await second.locator(".ar-stt").innerText(), /전사 교정 제안 · 원문에 적용하지 않음\s+연산음 → 연산은/);
    assert.equal(await second.locator(".ar-material p").textContent(), "push 연산은 원소를 맨 위에 넣는다.");
    // Span 1: the suspected typo is shown, the material text is not changed.
    const first = spans.nth(0);
    assert.match(await first.locator(".ar-typo").innerText(), /교재 오타 의심 · 자료에 적용하지 않음\s+후입선출 → 후입 선출/);
    assert.equal(await first.locator(".ar-material p").textContent(), "스택은 후입선출 구조이다.");
    assert.match(await first.locator(".ar-material > b").innerText(), /자료 원문 · 교재 p\.141 · 3판/);
    // Four kinds are visibly distinct: different labels and different border styles.
    const styles = await first.evaluate(el => [".ar-speech", ".ar-typo", ".ar-material"].map(s => {
      const cs = getComputedStyle(el.querySelector(s)); return cs.borderLeftStyle + "/" + cs.borderLeftWidth; }));
    assert.equal(new Set(styles).size, 3, "speech, typo and material render differently: " + styles);
    // Span 5: unresolved, no material, every candidate inspectable.
    const ambiguous = spans.nth(4);
    assert.equal(await ambiguous.getAttribute("data-state"), "unresolved");
    assert.match(await ambiguous.locator(".ar-top").innerText(), /미해결\s*후보가 비슷해서 하나로 정하지 않았어요\./);
    assert.equal(await ambiguous.locator(".ar-material").count(), 0);
    await ambiguous.getByText(/^후보 \d+개$/).click();
    assert.ok(await ambiguous.getByText(/교재 p\.1 · 2026 유인물 · 일치 \d+%/).isVisible());
    assert.match(await spans.nth(3).locator(".ar-top").innerText(), /1번째 구간과 같은 곳/);
    if (shots) await dialog.screenshot({ path: `${shots}/u48-review-${width}.png` });
    // Keyboard: Esc closes the modal and focus returns to the opener.
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), "매핑 검토");
    assert.equal(external.length, before, "the review made no external request");
    await ctx.close();
  }
  console.log("PASS U48 review: built app + real route; four kinds separate and unapplied; unresolved + alternatives inspectable; Esc returns focus; 1440 and 390.");
} finally { await browser.close(); db.close(); }
