// U95 · Option C 설정 · Google Workspace pane: Google's reason reaches the student. A full Drive says so (and a reload of
// the folder list is not offered as a fix), a rate limit says to wait (U93's sentence), and a missing scope marks that
// operation not granted and offers Google 다시 연결. Synthetic gateway; no Google call. 1440 and 390 px.
// Build first (node apps/web/build.mjs), then: node --import tsx tests/c-google-403-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { LOADING, leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://google-403.invalid";
const OPS = ["driveUpload", "gmailRead", "professorDraft", "calendarCreate"];
const STORAGE_FULL = "Google Drive 저장공간이 가득 찼어요. 공간을 비운 뒤 다시 시도해 주세요.";
const BUSY = "Google에 요청이 몰려 잠시 처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.";
const SCOPE = "이 작업 권한을 허용하지 않았어요. 다시 연결하면서 허용해 주세요.";
const REV = "a".repeat(64);
const shots = process.env.U95_SHOTS;
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });

/** A connected synthetic gateway; `upload` and `draft` decide how the next write is refused. */
function gateway() {
  const g = { receipts: {}, missing: new Set(), upload: "storage_full", draft: "scope" };
  const status = () => ({ status: "ok", operations: OPS.map(operation => g.missing.has(operation)
    ? { operation, status: "missing", reason: "scope_not_granted", recordedAt: null, remoteId: null }
    : g.receipts[operation] ? { operation, status: "verified", reason: "receipt", recordedAt: 1765584000000, remoteId: g.receipts[operation] }
    : { operation, status: "missing", reason: "no_receipt", recordedAt: null, remoteId: null }) });
  const answer = (method, path, body) => {
    if (path === "/api/student/workspace-proof") return [200, status()];
    if (path === "/api/student/workspace/pick/threads") return [200, { status: "ok", threads: [{ threadId: "18c0ffee", subject: "기말 과제 안내", date: "2026-12-12T00:00:00.000Z", sender: "Prof. Kim" }] }];
    if (path === "/api/student/workspace/pick/folders") return [200, { status: "ok", folders: [{ folderId: "f1", name: "LMS-BOT 녹음" }] }];
    if (path === "/api/student/workspace/pick/recordings") return [200, { status: "ok", recordings: [{ revisionId: REV, recordedAt: "2026-12-12T01:00:00.000Z", seconds: 95, bytes: 100 }] }];
    if (path === "/api/student/calendar" && body?.requestId?.startsWith("workspace-")) return [200, { events: [], cursor: null }];
    if (path === "/api/student/workspace/attempt") return [200, { status: "ok", remoteId: null }];
    if (path === "/api/student/workspace/proof/drive-upload") return [502, { status: "failed", googleStatus: 403, googleReason: g.upload }];
    if (path === "/api/student/workspace/proof/gmail-read") return (g.receipts.gmailRead = body.threadId, [200, { status: "ok", threadId: body.threadId,
      messages: [{ messageId: "m1", threadId: body.threadId, senderAddress: "prof.kim@example.edu", senderName: "Prof. Kim", fromSelf: false,
        subject: "기말 과제 안내", sentAt: "2026-12-12T00:00:00.000Z", sourceHash: "h1" }] }]);
    if (path === "/api/student/workspace/proof/professor-draft") {
      g.missing.add("professorDraft"); // the gateway marked only the drafts scope not granted
      return [409, { status: "refused", code: "scope_not_granted" }];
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
    const settled = async label => {
      assert.equal(leaked(await page.evaluate(() => document.body.innerText)), false, at(`${label}: nothing leaked`));
      assert.doesNotMatch(await pane.innerText(), LOADING, at(`${label}: no loading sentence left`));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, at(`${label}: no horizontal scroll`));
      assert.deepEqual(errors, [], at(`${label}: no page error`));
      assert.doesNotMatch(await pane.innerText(), /HTTP 403/, at(`${label}: no bare Google status`));
    };
    const reconnect = pane.getByRole("link", { name: "Google 다시 연결" });

    // 1. Drive is full: named, not a bare 403; nothing offers reconnecting for it.
    const drive = pane.getByRole("group", { name: "Drive 업로드" });
    await drive.getByRole("button", { name: "Drive에 올리기" }).click();
    await drive.getByText(STORAGE_FULL).waitFor();
    assert.equal(await reconnect.count(), 0, at("a full Drive is not a connection problem"));
    await settled("storage full");
    if (shots) await page.screenshot({ path: `${shots}/u95-storage-${width}.png` });
    // 2. A rate limit: U93's wait sentence.
    gw.g.upload = "rate_limited";
    await drive.getByRole("button", { name: "Drive에 올리기" }).click();
    await drive.getByText(BUSY).waitFor();
    await settled("rate limited");

    // 3. A missing scope on the draft: the reason, the draft row not granted, and Google 다시 연결 offered.
    const gmail = pane.getByRole("group", { name: "Gmail 스레드 읽기" });
    await gmail.getByRole("button", { name: "이 스레드 읽기" }).click();
    await gmail.getByText("완료").waitFor();
    const draft = pane.getByRole("group", { name: "교수님 메일 초안" });
    await draft.getByLabel("본문").fill("교수님, 기말 과제 제출 기한을 여쭙니다.");
    await draft.getByRole("button", { name: "초안 만들기" }).click();
    await draft.getByText(SCOPE).waitFor();
    await reconnect.waitFor();
    assert.equal(await reconnect.getAttribute("href"), "/api/student/workspace/connect", at("the reconnect action"));
    assert.equal(await pane.getByRole("button", { name: "Google 연결 해제" }).count(), 1, at("disconnect stays available"));
    await settled("scope missing");
    if (shots) await page.screenshot({ path: `${shots}/u95-scope-${width}.png` });
    await context.close();
    results.push(width);
  }
} finally { await browser.close(); }
console.log(`U95 google 403: OK at ${results.join(" and ")} px`);
