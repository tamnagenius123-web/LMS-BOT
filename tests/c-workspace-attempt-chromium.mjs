// U80 · Option C 설정 · Google Workspace pane: after an unknown answer, 완료 is shown only when the server holds THIS
// attempt's result (its own idempotency key, read from POST /api/student/workspace/attempt), never because an older
// receipt of the same operation exists. Synthetic gateway; no Google call; nothing leaves the page. 1440 and 390 px.
// Build first (node apps/web/build.mjs), then: node --import tsx tests/c-workspace-attempt-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { LOADING, leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://workspace-attempt.invalid";
const OPS = ["driveUpload", "gmailRead", "professorDraft", "calendarCreate"];
const UNKNOWN_DRAFT = "응답을 받지 못해 Gmail에 초안이 만들어졌는지 알 수 없어요. 기록된 상태를 다시 읽었어요. 같은 내용으로 다시 시도해도 초안은 하나만 남아요.";
const UNKNOWN = "응답을 받지 못해 Google에서 실행됐는지 알 수 없어요. 기록된 상태를 다시 읽었어요.";
const FOUND = "응답은 못 받았지만, 이번 요청이 Google에 반영된 것을 확인했어요.";
const REV = "a".repeat(64);
const shots = process.env.U80_SHOTS;
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });

/** A synthetic gateway that already holds an older draft and upload receipt; `next` decides how the next write ends. */
function gateway() {
  const g = { receipts: { professorDraft: "r-draft-1", driveUpload: "drive-file-1" }, drafts: new Map(), uploads: new Map(),
    next: "lost-none", attempts: [], creates: 0 };
  const status = () => ({ status: "ok", operations: OPS.map(operation => g.receipts[operation]
    ? { operation, status: "verified", reason: "receipt", recordedAt: 1765584000000, remoteId: g.receipts[operation] }
    : { operation, status: "missing", reason: "no_receipt", recordedAt: null, remoteId: null }) });
  const answer = (method, path, body) => {
    if (path === "/api/student/workspace-proof") return [200, status()];
    if (path === "/api/student/workspace/pick/threads") return [200, { status: "ok", threads: [{ threadId: "18c0ffee", subject: "기말 과제 안내", date: "2026-12-12T00:00:00.000Z", sender: "Prof. Kim" }] }];
    if (path === "/api/student/workspace/pick/folders") return [200, { status: "ok", folders: [{ folderId: "f1", name: "LMS-BOT 녹음" }, { folderId: "f2", name: "LMS-BOT 2" }] }];
    if (path === "/api/student/workspace/pick/recordings") return [200, { status: "ok", recordings: [{ revisionId: REV, recordedAt: "2026-12-12T01:00:00.000Z", seconds: 95, bytes: 100 }] }];
    if (path === "/api/student/calendar" && body?.requestId?.startsWith("workspace-")) return [200, { events: [], cursor: null }];
    if (path === "/api/student/workspace/proof/gmail-read") return (g.receipts.gmailRead = body.threadId, [200, { status: "ok", threadId: body.threadId, messages: [{ messageId: "m1",
      threadId: body.threadId, senderAddress: "prof.kim@example.edu", senderName: "Prof. Kim", subject: "기말 과제 안내", sentAt: "2026-12-12T00:00:00.000Z", sourceHash: "h1", fromSelf: false }] }]);
    if (path === "/api/student/workspace/attempt") {
      g.attempts.push(body);
      const remoteId = body.operation === "professorDraft" ? g.drafts.get(body.requestKey)
        : body.operation === "driveUpload" ? g.uploads.get(`${body.revisionId}/${body.folderId}`) : undefined;
      return [200, { status: "ok", remoteId: remoteId ?? null }];
    }
    if (path.startsWith("/api/student/workspace")) return [404, { status: "not_found" }];
    return null;
  };
  /** The two writes: a lost answer either made nothing (lost-none) or made this attempt's result (lost-made). */
  const write = async route => {
    const body = route.request().postDataJSON(), path = new URL(route.request().url()).pathname, mode = g.next;
    if (mode === "lost-made") {
      const id = path.endsWith("professor-draft") ? `r-draft-${2 + g.creates++}` : `drive-file-${2 + g.creates++}`;
      if (path.endsWith("professor-draft")) { g.drafts.set(body.requestKey, id); g.receipts.professorDraft = id; }
      else { g.uploads.set(`${body.revisionId}/${body.folderId}`, id); g.receipts.driveUpload = id; }
    }
    return route.abort("timedout");
  };
  return { g, answer, write };
}

const results = [];
try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const at = s => `${width}: ${s}`;
    const gw = gateway();
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", serviceWorkers: "block" });
    const net = await mountLiveApp(context, { html, origin, answer: gw.answer });
    await context.route(origin + "/api/student/workspace/proof/professor-draft", gw.write);
    await context.route(origin + "/api/student/workspace/proof/drive-upload", gw.write);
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
    };
    /** Waits until the pane re-read the status after the lost answer (so the merge rule has run). */
    const reread = async before => {
      for (let i = 0; i < 50 && net.calls.filter(c => c === "GET /api/student/workspace-proof").length <= before; i++) await page.waitForTimeout(100);
      await page.waitForTimeout(300);
    };
    const reads = () => net.calls.filter(c => c === "GET /api/student/workspace-proof").length;

    const gmail = pane.getByRole("group", { name: "Gmail 스레드 읽기" });
    await gmail.getByRole("button", { name: "이 스레드 읽기" }).click();
    await gmail.getByText("완료").waitFor();
    const draft = pane.getByRole("group", { name: "교수님 메일 초안" });
    await draft.getByLabel("본문").fill("교수님, 기말 과제 제출 기한을 여쭙니다.");

    // 1. A new draft's answer is lost and nothing was made: the older draft's receipt must not read as this one's 완료.
    let before = reads();
    gw.g.next = "lost-none";
    await draft.getByRole("button", { name: "초안 만들기" }).click();
    await draft.getByText(UNKNOWN_DRAFT).waitFor();
    await reread(before);
    assert.equal(await draft.getByText("실패").count(), 1, at("the unknown outcome stays a failure"));
    assert.equal(await draft.getByText("r-draft-1").count(), 0, at("the older draft's id is not shown as this attempt's"));
    assert.equal(gw.g.attempts.at(-1)?.operation, "professorDraft", at("the pane asked for this attempt"));
    await settled("draft lost, none made");
    if (shots) await page.screenshot({ path: `${shots}/u80-draft-none-${width}.png` });

    // 2. The retry's answer is lost too, but this time Gmail made it: the attempt read finds it, 완료 with its own id.
    before = reads();
    gw.g.next = "lost-made";
    await draft.getByRole("button", { name: "초안 만들기" }).click();
    await draft.getByText(FOUND).waitFor();
    await draft.getByText("r-draft-2").waitFor();
    assert.equal(await draft.getByText("완료").count(), 1);
    await settled("draft lost, made");
    if (shots) await page.screenshot({ path: `${shots}/u80-draft-made-${width}.png` });

    // 3. Drive: an upload to another folder loses its answer and made nothing; the older upload is not this one.
    const drive = pane.getByRole("group", { name: "Drive 업로드" });
    await drive.locator('select[name="folderId"]').selectOption("f2");
    before = reads();
    gw.g.next = "lost-none";
    await drive.getByRole("button", { name: "Drive에 올리기" }).click();
    await drive.getByText(UNKNOWN).waitFor();
    await reread(before);
    assert.equal(await drive.getByText("실패").count(), 1, at("the drive unknown outcome stays a failure"));
    assert.equal(await drive.getByText("drive-file-1").count(), 0, at("the older upload's id is not shown"));
    assert.deepEqual(gw.g.attempts.at(-1), { operation: "driveUpload", revisionId: REV, folderId: "f2" }, at("asked for this upload"));
    await settled("drive lost, none made");
    await context.close();
    results.push(width);
  }
} finally { await browser.close(); }
console.log(`U80 workspace attempt: OK at ${results.join(" and ")} px`);
