// U46.2 · the offline mapping names the textbook section (단원), not only 교재 p.N. In the live 복습 노트 (option C) and
// the 매핑 검토 review, read through the real gateway alignment route over seeded vault data: a material with its own
// chapter headings shows the heading and the heading's page; a material without headings shows the page only and says
// nothing about a section. 1440 and 390. Synthetic data only; every request stays inside the fixture origin.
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
import { recordingTranscriptId } from "../workers/gateway/src/recording-offline-mapping.ts";
import { attributedArtifactId } from "../workers/media/src/offline-upload.ts";
import { mappingAttemptArtifactId } from "../workers/study/src/offline-mapping.ts";
import { alignmentFixture } from "./alignment-review-fixture.ts";
import { fakeR2Bucket } from "./fake-r2-bucket.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const tenantId = "app:" + "9".repeat(32), userId = tenantId, origin = "https://fixture.invalid";
const session = { tenantId, userId, studentMemoryVerified: true, enabledCapabilities: ["read-source"], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
const db = nodeSqlitePort(), bucket = fakeR2Bucket(), vault = new VaultStore(r2ObjectStore(bucket)), now = () => "2026-12-14T00:00:00.000Z";
const env = { VAULT: bucket, AUDIT: new SqliteAudit(db.sql), APP_SESSIONS: { readSession: async () => session } };
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url));
const shots = process.env.U46_2_SCREENSHOT_DIR;
const owner = await hashValue(["student-recording-owner", tenantId, userId]);
const draft = (artifactId, kind, courseKey, data, inputRefs = []) => ({ schemaVersion: "1", tenantId, artifactId, kind, courseKey,
  state: "complete", provenance: { state: "derived", method: "fixture" }, producer: { pluginId: "fixture", version: "1", runId: "r", release: "fixture" },
  inputRefs, evidenceRefs: [], data });

async function seed(digit, courseKey, state, sections = false) {
  const sha = digit.repeat(64), recording = { tenantId, artifactId: `recordings/${owner}/${sha}`, revisionId: sha };
  await publishRevision(vault, draft(attributedArtifactId(owner, sha), "AttributedRecording", courseKey, { recording,
    occurrence: { courseKey, date: "2026-12-14", dayOfWeek: "mon", meetings: [{ periodText: "3-4교시", room: "합성 강의실" }] } }), now);
  if (state === "awaiting-transcript") return;
  const transcript = (await publishRevision(vault, draft(recordingTranscriptId(recording), "RecordingTranscript", courseKey, {}, [recording]), now)).ref;
  if (state === "pending") return;
  const mapping = state === "mapped"
    ? (await publishRevision(vault, draft("offline-mapping:" + digit, "MappingResult", courseKey, await alignmentFixture(tenantId, recording, transcript, { sections })), now)).ref
    : null;
  await publishRevision(vault, draft(await mappingAttemptArtifactId(recording), "MappingAttempt", courseKey, { recording: { recording, courseKey,
    meetingId: "2026-12-14" }, transcript, materials: [], status: state, mapping, reason: state === "failed" ? "fixture refusal" : null }), now);
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const WITH = "2026-2/CSE101/01", WITHOUT = "2026-2/CSE202/01";
try {
  await seed("6", WITH, "mapped", true);
  await seed("7", WITHOUT, "mapped", false);
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const external = [];
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: shots ? 2 : 1, serviceWorkers: "block" });
    await ctx.addCookies([{ name: "__Host-lms-session", value: "x".repeat(32), url: origin, secure: true, httpOnly: true }]);
    await ctx.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== origin) { external.push(url.origin); return route.abort(); }
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html;charset=utf-8", body: html });
      if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: "synthetic-student",
        credential: "sealed", verification: { status: "verified", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null } });
      if (url.pathname === "/api/student/overview") {
        return route.fulfill({ json: { status: "ready", courses: [], updatedAt: null } });
      }
      const r = await gateway.fetch(new Request(req.url(), { method: req.method(), headers: await req.allHeaders(), body: req.postData() }), env);
      return route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() });
    });
    const page = await ctx.newPage(); page.setDefaultTimeout(8000);
    await page.goto(origin + "/?ui=c&onboarding=0#notes/study");
    const block = page.getByRole("region", { name: "교재 위치 · 오프라인 매핑" });
    const item = course => block.getByRole("listitem").filter({ hasText: course });
    // The heading the first mapped span sits under, citing the heading's own page.
    await item(WITH).getByText("교재 p.141 · 단원 「3장 스택」 p.140 · 미해결 2").waitFor();
    // A material without headings: the page only, nothing about a section.
    await item(WITHOUT).getByText("교재 p.141 · 미해결 2").waitFor();
    assert.ok(!(await item(WITHOUT).innerText()).includes("단원"), "no section is invented for a material without headings");
    const overflow = await block.evaluate(el => el.scrollWidth - el.clientWidth);
    assert.ok(overflow <= 0, `the block fits at ${width}px: ${overflow}`);
    if (shots) await block.screenshot({ path: `${shots}/u46-2-block-${width}.png` });
    await item(WITH).getByRole("button", { name: "매핑 검토" }).click();
    const dialog = page.getByRole("dialog", { name: "교재 매핑 검토" });
    await dialog.getByText(/구간 5개/).first().waitFor();
    const spans = dialog.locator(".ar-span");
    assert.match(await spans.nth(0).locator(".ar-material > b").innerText(), /자료 원문 · 교재 p\.141 · 3판 · 단원 「3장 스택」 p\.140/);
    assert.match(await spans.nth(1).locator(".ar-material > b").innerText(), /자료 원문 · 교재 p\.142 · 3판 · 단원 「3장 스택」 p\.140/);
    const ambiguous = spans.nth(4);
    await ambiguous.locator("summary").click();
    const alternatives = await ambiguous.locator(".ar-alt li").allInnerTexts();
    assert.ok(alternatives.some(t => /교재 p\.144 · 3판 · 단원 「4장 큐」 p\.143/.test(t)), `the book's candidate names its section: ${alternatives}`);
    assert.ok(alternatives.some(t => /^교재 p\.1 · 2026 유인물 · 일치/.test(t)), `the handout's candidate stays page-only: ${alternatives}`);
    const dialogOverflow = await dialog.evaluate(el => el.scrollWidth - el.clientWidth);
    assert.ok(dialogOverflow <= 0, `the review fits at ${width}px: ${dialogOverflow}`);
    if (shots) await dialog.screenshot({ path: `${shots}/u46-2-review-${width}.png` });
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.deepEqual(external.filter(o => !/fonts|jsdelivr/.test(o)), [], "no request left the fixture origin");
    await ctx.close();
  }
  console.log("PASS U46.2: the study block and the review name the material's own section with its page, and a material without headings stays page-only; real gateway route; 1440 and 390.");
} finally { await browser.close(); db.close(); }
