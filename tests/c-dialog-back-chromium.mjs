// U109 · option C: the browser's Back closes the topmost dialog before it changes the view (DP04.26, core/back.ts
// dialogHistory). Checked at 1440 and 390 for 내 퀴즈 진단 and the board quiz (board, live fixtures) and 매핑 검토
// (notes/study, the real alignment route over a seeded mapping fixture):
//   prior view  arrived from another view: Back closes the dialog, the hash stays, focus is back on the opener, and a
//               second Back then goes to the previous view
//   fresh tab   opened in a tab that starts on the dialog's view: Back closes the dialog and the page stays in the app
// Build apps/web first, then: node --import tsx tests/c-dialog-back-chromium.mjs
// Synthetic data only; nothing leaves the page's origin; no paid call.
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
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url));
const origin = "https://dialog-back.invalid";

// 매핑 검토: the same seeded vault and real gateway route as tests/c-alignment-review-chromium.mjs.
const tenantId = "app:" + "7".repeat(32), userId = tenantId;
const session = { tenantId, userId, studentMemoryVerified: true, enabledCapabilities: ["read-source"], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
const db = nodeSqlitePort(), bucket = fakeR2Bucket(), vault = new VaultStore(r2ObjectStore(bucket)), now = () => "2026-12-14T00:00:00.000Z";
const env = { VAULT: bucket, AUDIT: new SqliteAudit(db.sql), APP_SESSIONS: { readSession: async () => session } };
const owner = await hashValue(["student-recording-owner", tenantId, userId]), sha = "b".repeat(64), courseKey = "2026-2/CSE101/01";
const recording = { tenantId, artifactId: `recordings/${owner}/${sha}`, revisionId: sha };
const draft = (artifactId, kind, data) => ({ schemaVersion: "1", tenantId, artifactId, kind, courseKey, state: "complete",
  provenance: { state: "derived", method: "fixture" }, producer: { pluginId: "fixture", version: "1", runId: "r", release: "fixture" },
  inputRefs: [], evidenceRefs: [], data });
await publishRevision(vault, draft(attributedArtifactId(owner, sha), "AttributedRecording", { occurrence:
  { courseKey, date: "2026-12-14", dayOfWeek: "mon", meetings: [{ periodText: "3-4교시", room: "정보과학관 101" }] } }), now);
await publishRevision(vault, draft("offline-mapping:back", "MappingResult",
  await alignmentFixture(tenantId, recording, { tenantId, artifactId: "transcript-1", revisionId: "t1" })), now);

// 내 퀴즈 진단: live app fixtures, as in tests/c-quiz-diagnosis-chromium.mjs.
const course = { id: "test-2026-2:TST1001:01", name: "합성 과목", schedule: null, room: null };
const live = {
  "/api/student/connection": { state: "connected", loginId: null, credential: "sealed", verification: { status: "verified", reason: null },
    collection: { status: "committed", reason: null }, updatedAt: null },
  "/api/student/overview": { status: "ready", courses: [course], updatedAt: null },
  "/api/student/tasks": { generationReady: true, tasks: [] },
  "/api/student/quiz-diagnosis": { status: "no_responses" },
};

const DIALOGS = [
  { name: "diagnosis", query: "?ui=c&onboarding=0", view: "#board", prior: "#today", opener: "내 퀴즈 진단", dialog: "내 퀴즈 진단",
    ready: d => d.getByText("아직 진단할 응답이 없어요.").waitFor() },
  // option C's header key is named 노트로 퀴즈 at narrow widths (its " 만들기" is hidden there)
  { name: "quiz", query: "?ui=c&onboarding=0", view: "#board", prior: "#today", opener: "노트로 퀴즈 만들기", openerName: /^노트로 퀴즈( 만들기)?$/,
    dialog: "강의 노트로 보드 퀴즈 만들기", ready: d => d.getByLabel("과목", { exact: true }).waitFor() },
  { name: "mapping", query: "?mode=preview&ui=c&onboarding=0", view: "#notes/study", prior: "#today", opener: "매핑 검토", dialog: "교재 매핑 검토",
    ready: d => d.getByText(/녹음 1개 · 구간 5개/).waitFor() },
];

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const rows = [];
const check = (name, ok, detail = "") => { rows.push({ name, ok }); if (!ok) console.log(`FAIL ${name}${detail ? "  — " + detail : ""}`); };

async function tab(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" });
  await ctx.addCookies([{ name: "__Host-lms-session", value: "x".repeat(32), url: origin, secure: true, httpOnly: true }]);
  await ctx.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html;charset=utf-8", body: html });
    if (url.pathname === "/api/student/recordings/alignment") {
      const r = await gateway.fetch(new Request(req.url(), { method: req.method(), headers: await req.allHeaders(), body: req.postData() }), env);
      return route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() });
    }
    if (url.pathname in live) return route.fulfill({ json: live[url.pathname] });
    return route.fulfill({ status: 503, json: {} });
  });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  return { ctx, page };
}
const hashOf = page => page.evaluate(() => location.hash);
const onOpener = (page, label) => page.evaluate(l => {
  const a = document.activeElement; return !!a && a !== document.body && (a.textContent ?? "").trim() === l;
}, label);
const back = async page => { await page.goBack({ waitUntil: "commit" }).catch(() => null); await page.waitForTimeout(400); };

try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    for (const d of DIALOGS) {
      // Prior view: start on another view, go to the dialog's view, open it, then Back twice.
      let { ctx, page } = await tab(width, height);
      try {
        await page.goto(`${origin}/${d.query}${d.prior}`); await page.waitForTimeout(600);
        await page.evaluate(h => { location.hash = h; }, d.view); await page.waitForTimeout(600);
        await page.getByRole("button", { name: d.openerName ?? d.opener }).first().click();
        const dialog = page.getByRole("dialog", { name: d.dialog });
        await d.ready(dialog);
        await back(page);
        check(`${d.name}-prior-back-closes-${width}`, await dialog.count() === 0, "dialog still open after Back");
        check(`${d.name}-prior-back-keeps-view-${width}`, await hashOf(page) === d.view, await hashOf(page));
        check(`${d.name}-prior-back-focus-${width}`, await onOpener(page, d.opener));
        await back(page);
        check(`${d.name}-prior-second-back-${width}`, await hashOf(page) === d.prior, await hashOf(page));
      } finally { await ctx.close(); }

      // Fresh tab: the tab starts on the dialog's view; Back closes the dialog and leaves the app where it is.
      ({ ctx, page } = await tab(width, height));
      try {
        await page.goto(`${origin}/${d.query}${d.view}`); await page.waitForTimeout(600);
        await page.getByRole("button", { name: d.openerName ?? d.opener }).first().click();
        const dialog = page.getByRole("dialog", { name: d.dialog });
        await d.ready(dialog);
        await back(page);
        check(`${d.name}-fresh-back-stays-${width}`, page.url().startsWith(origin) && await hashOf(page).catch(() => "") === d.view, page.url());
        check(`${d.name}-fresh-back-closes-${width}`, page.url().startsWith(origin) && await dialog.count() === 0);
      } finally { await ctx.close(); }
    }
  }
} finally { await browser.close(); }
const failed = rows.filter(r => !r.ok);
console.log(`${rows.length - failed.length}/${rows.length} dialog Back checks passed`);
assert.equal(failed.length, 0);
