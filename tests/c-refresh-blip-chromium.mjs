// U130 · Option C 설정 · Google Workspace pane: a passing failure of Google's token refresh (409 token_refresh_failed)
// says to try again shortly and keeps the connection 연결됨 — no 다시 연결 필요, no reconnect link — and the retry works.
// Synthetic gateway; no Google call. 1440 and 390 px.
// Build first (node apps/web/build.mjs), then: node --import tsx tests/c-refresh-blip-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { LOADING, leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://refresh-blip.invalid";
const OPS = ["driveUpload", "gmailRead", "professorDraft", "calendarCreate"];
const BLIP = "Google 연결을 잠시 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.";
const REV = "a".repeat(64);
const shots = process.env.U130_SHOTS;
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });

function gateway() {
  const g = { receipts: {}, blip: true };
  const status = () => ({ status: "ok", operations: OPS.map(operation => g.receipts[operation]
    ? { operation, status: "verified", reason: "receipt", recordedAt: 1765584000000, remoteId: g.receipts[operation] }
    : { operation, status: "missing", reason: "no_receipt", recordedAt: null, remoteId: null }) });
  const answer = (method, path, body) => {
    if (path === "/api/student/workspace-proof") return [200, status()];
    if (path === "/api/student/workspace/pick/threads") return [200, { status: "ok", threads: [] }];
    if (path === "/api/student/workspace/pick/folders") return [200, { status: "ok", folders: [{ folderId: "f1", name: "LMS-BOT 녹음" }] }];
    if (path === "/api/student/workspace/pick/recordings") return [200, { status: "ok", recordings: [{ revisionId: REV, recordedAt: "2026-12-12T01:00:00.000Z", seconds: 95, bytes: 100 }] }];
    if (path === "/api/student/calendar" && body?.requestId?.startsWith("workspace-")) return [200, { events: [], cursor: null }];
    if (path === "/api/student/workspace/proof/drive-upload") {
      if (g.blip) { g.blip = false; return [409, { status: "refused", code: "token_refresh_failed" }]; }
      g.receipts.driveUpload = "drive-file-1";
      return [200, { status: "ok", driveFileId: "drive-file-1", folderId: "f1", sha256: REV }];
    }
    if (path.startsWith("/api/student/workspace")) return [404, { status: "not_found" }];
    return null;
  };
  return { g, answer };
}

const results = [];
try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const at = s => `${width}: ${s}`;
    const gw = gateway();
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", serviceWorkers: "block" });
    await mountLiveApp(context, { html, origin, answer: gw.answer });
    const page = await context.newPage(); page.setDefaultTimeout(8_000);
    const errors = []; page.on("pageerror", e => errors.push(e.message));
    await page.goto(origin + "/?ui=c&onboarding=0#settings");
    const pane = page.getByRole("region", { name: "Google Workspace" });
    await pane.waitFor();
    await pane.getByText("연결됨").waitFor();
    const drive = pane.getByRole("group", { name: "Drive 업로드" });
    const run = drive.getByRole("button", { name: "Drive에 올리기" });
    await run.click();
    await drive.getByText(BLIP).waitFor();
    await page.waitForTimeout(500); // any re-read the refusal could trigger has landed
    assert.equal(await pane.getByText("다시 연결 필요").count(), 0, at("a passing refresh failure is not a reconnect"));
    assert.equal(await pane.getByRole("link", { name: "Google 다시 연결" }).count(), 0, at("no reconnect link"));
    assert.equal(await pane.getByText("연결됨").count(), 1, at("still connected"));
    assert.equal(leaked(await page.evaluate(() => document.body.innerText)), false, at("nothing leaked"));
    assert.doesNotMatch(await pane.innerText(), LOADING, at("no loading sentence left"));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, at("no horizontal scroll"));
    if (shots) await page.screenshot({ path: `${shots}/u130-blip-${width}.png` });
    await run.click(); // Google answers now
    await drive.getByText("완료").waitFor();
    assert.deepEqual(errors, [], at("no page error"));
    await context.close();
    results.push(width);
  }
} finally { await browser.close(); }
console.log(`U130 refresh blip: OK at ${results.join(" and ")} px`);
