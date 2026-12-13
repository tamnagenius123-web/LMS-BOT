// DP04.14 · Option C 설정 · Google Workspace pane under live failure modes, injected at the network boundary of the built
// app with the shared DP04.8 helper (tests/live-failure-injection.mjs). Workspace routes answer from a small synthetic
// gateway state here; every other student read is the DP04.6 `full` scenario. No Google call, nothing leaves the page.
// Covers: 403 (status, run, picker, disconnect), timeouts and no-response on reads and writes, a status read that never
// answers (bounded by the client's 10 s timeout), empty lists, the OAuth callback's bad-state notice, Google-side
// revocation (reauth_required), and a failed disconnect. Each asserts honest Korean copy naming the state, no
// loading sentence left behind, retry only where it can work, typed state kept, no raw body/key/tenant id on the page,
// and focus that stays on the control the student used (or moves to the pane heading when that control is gone).
// Build first (node apps/web/build.mjs), then: node --import tsx tests/c-workspace-failures-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { LOADING, leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://workspace-failures.invalid";
const OPS = ["driveUpload", "gmailRead", "professorDraft", "calendarCreate"];
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });

/** The synthetic workspace gateway: a connection mode, recorded receipts and the lists the pickers read. */
function workspace(mode = "connected", lists = {}) {
  const s = { mode, receipts: {}, threads: lists.threads ?? [{ threadId: "18c0ffee", subject: "기말 과제 안내", date: "2026-12-12T00:00:00.000Z", sender: "Prof. Kim" }],
    folders: lists.folders ?? [{ folderId: "f1", name: "LMS-BOT 녹음" }],
    recordings: lists.recordings ?? [{ revisionId: "a".repeat(64), recordedAt: "2026-12-12T01:00:00.000Z", seconds: 95, bytes: 100 }],
    events: lists.events ?? [{ eventKey: "course-a#exam", status: "confirmed", date: "2026-12-17", time: "10:00", courseKey: "course-a", candidate: { text: "기말고사" } }] };
  const status = () => ({ status: "ok", operations: OPS.map(operation => {
    if (s.mode === "disconnected") return { operation, status: "missing", reason: "not_connected", recordedAt: null, remoteId: null };
    if (s.mode === "revoked") return { operation, status: "revoked", reason: "revoked", recordedAt: null, remoteId: null };
    if (s.mode === "reauth") return { operation, status: "missing", reason: "reauth_required", recordedAt: null, remoteId: null };
    const r = s.receipts[operation];
    return r ? { operation, status: "verified", reason: "receipt", recordedAt: 1765584000000, remoteId: r }
      : { operation, status: "missing", reason: "no_receipt", recordedAt: null, remoteId: null };
  }) });
  const answer = (method, path, body) => {
    if (path === "/api/student/workspace-proof") return [200, status()];
    if (path === "/api/student/workspace/disconnect") { s.mode = "revoked"; s.receipts = {}; return [200, { status: "revoked" }]; }
    if (path === "/api/student/workspace/pick/threads") return [200, { status: "ok", threads: s.threads }];
    if (path === "/api/student/workspace/pick/folders") return [200, { status: "ok", folders: s.folders }];
    if (path === "/api/student/workspace/pick/recordings") return [200, { status: "ok", recordings: s.recordings }];
    if (path === "/api/student/calendar" && body?.requestId?.startsWith("workspace-")) return [200, { events: s.events, cursor: null }];
    if (path === "/api/student/workspace/proof/drive-upload") { s.receipts.driveUpload = "drive-file-1"; return [200, { status: "ok", driveFileId: "drive-file-1" }]; }
    if (path === "/api/student/workspace/proof/gmail-read") return (s.receipts.gmailRead = body.threadId, [200, { status: "ok", threadId: body.threadId, messages: [{ messageId: "m1",
      threadId: body.threadId, senderAddress: "prof.kim@example.edu", senderName: "Prof. Kim", subject: "기말 과제 안내", sentAt: "2026-12-12T00:00:00.000Z", sourceHash: "h1", fromSelf: false }] }]);
    if (path === "/api/student/workspace/proof/professor-draft") { s.receipts.professorDraft = "r-draft-1"; return [200, { status: "ok", remoteDraftId: "r-draft-1" }]; }
    if (path === "/api/student/workspace/proof/calendar-event") { s.receipts.calendarCreate = "lmsbotexam"; return [200, { status: "ok", remoteEventId: "lmsbotexam" }]; }
    if (path.startsWith("/api/student/workspace")) return [404, { status: "not_found" }];
    return null;
  };
  return { s, answer };
}

async function open({ width, height, mode, lists, hash = "#settings", before } = {}) {
  const ws = workspace(mode, lists);
  await current?.close().catch(() => {});
  const context = current = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", serviceWorkers: "block" });
  const net = await mountLiveApp(context, { html, origin, answer: ws.answer });
  before?.(net);
  const page = await context.newPage(); page.setDefaultTimeout(8_000);
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  await page.goto(origin + "/?ui=c&onboarding=0" + hash);
  const pane = page.getByRole("region", { name: "Google Workspace" });
  await pane.waitFor();
  const op = name => pane.getByRole("group", { name });
  const text = () => pane.innerText();
  /** Nothing still says it is loading, nothing leaked, no horizontal scroll, no page error. */
  const settled = async label => {
    const body = await page.evaluate(() => document.body.innerText);
    assert.equal(leaked(body), false, `${label}: no raw body, key or tenant id on the page`);
    assert.doesNotMatch(await text(), LOADING, `${label}: no loading sentence left`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${label}: no horizontal scroll`);
    assert.deepEqual(errors, [], `${label}: no page error`);
  };
  /** The focused element's accessible label (button text, link text or heading), for focus assertions. */
  const focused = () => page.evaluate(() => { const a = document.activeElement; return a ? (a.textContent ?? "").trim() : ""; });
  /** U104 (WCAG 4.1.3, ARIA22): the pane's one live region, taken as a handle BEFORE an action. After the action the same
   *  element must still be in the page and hold the new sentence; no other status node may exist in the pane. */
  const live = async () => {
    const region = pane.locator('[role="status"]');
    await region.first().waitFor({ state: "attached" });
    assert.equal(await region.count(), 1, "one live region in the pane");
    const handle = await region.first().elementHandle();
    return async (sentence, label) => {
      for (let i = 0; i < 40 && !(await handle.evaluate(n => n.textContent ?? "")).includes(sentence); i++) await page.waitForTimeout(100);
      assert.equal(await handle.evaluate(n => n.isConnected), true, `${label}: the live region that existed before is still there`);
      assert.match(await handle.evaluate(n => n.textContent ?? ""), new RegExp(sentence.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `${label}: it announces the change`);
      assert.equal(await pane.locator('[role="status"], [role="alert"], [aria-live]').count(), 1, `${label}: no status node was created with its text`);
    };
  };
  return { context, page, pane, op, net, ws, text, settled, focused, live };
}

const results = [], failures = [];
let current = null;
/** Runs one scenario; a failure is collected (and its context closed) so every gap is reported in one run. */
async function scenario(label, fn) {
  try { await fn(); } catch (error) { const m = String(error.message); failures.push(`${label}: ${(m.match(/getByText\('[^']+'\)|getByRole\([^)]*\)/g)?.at(-1)) ?? m.split("\n")[0]}`); }
  finally { await current?.close().catch(() => {}); current = null; }
}
try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const at = s => `${width}: ${s}`;

    // 1. The status read answers 403: the pane names a forbidden account, not a generic failure, and offers nothing to retry.
    await scenario(at("1"), async () => {
      let t = await open({ width, height, before: net => net.fail(["/api/student/workspace-proof"], "403") });
      await t.pane.getByText("이 계정으로는 Google 연결을 확인할 수 없어요. 학생 계정으로 다시 로그인해 주세요.").first().waitFor();
      await t.pane.getByText("권한 없음").waitFor();
      assert.equal(await t.pane.getByRole("button", { name: "다시 확인" }).count(), 0, at("no retry for a forbidden account"));
      await t.settled(at("status 403")); await t.context.close();
    });
    // 2. The status read times out: unreadable, with a retry that works once the network heals; focus follows the student.
    await scenario(at("2"), async () => {
      let t = await open({ width, height, before: net => net.fail(["/api/student/workspace-proof"], "timeout") });
      await t.pane.getByText("지금은 Google 연결 상태를 확인할 수 없어요.").first().waitFor();
      const retry = t.pane.getByRole("button", { name: "다시 확인" });
      await retry.waitFor(); await t.settled(at("status timeout"));
      const said = await t.live();
      t.net.heal();
      await retry.focus(); await t.page.keyboard.press("Enter");
      await t.pane.getByText("연결됨").waitFor();
      assert.equal(await t.focused(), "Google Workspace 연결", at("focus moves to the pane heading once the retry button is gone"));
      await said("Drive · Gmail 초안 · Calendar를 내 Google 계정으로 실행해요.", at("connection sentence"));
      await t.settled(at("status healed")); await t.context.close();
    });
    // 3. A run answers 403: the operation fails with a named reason, the typed draft is kept, focus stays on the button.
    await scenario(at("3"), async () => {
      let t = await open({ width, height });
      const gmail = t.op("Gmail 스레드 읽기");
      await gmail.getByRole("button", { name: "이 스레드 읽기" }).click();
      await gmail.getByText("완료").waitFor();
      const draft = t.op("교수님 메일 초안");
      await draft.getByLabel("본문").fill("교수님, 제출 기한을 여쭙니다.");
      t.net.fail(["/api/student/workspace/proof/professor-draft"], "403");
      const said = await t.live();
      await draft.getByRole("button", { name: "초안 만들기" }).focus(); await t.page.keyboard.press("Enter");
      await draft.getByText("이 계정으로는 이 작업을 할 수 없어요. 학생 계정으로 다시 로그인해 주세요.").waitFor();
      await said("교수님 메일 초안 · 이 계정으로는 이 작업을 할 수 없어요. 학생 계정으로 다시 로그인해 주세요.", at("run result"));
      await draft.getByText("실패").waitFor();
      assert.equal(await draft.getByLabel("본문").inputValue(), "교수님, 제출 기한을 여쭙니다.", at("typed draft kept"));
      assert.equal(await t.focused(), "초안 만들기", at("focus stays on the run button"));
      await t.settled(at("run 403"));

      // 4. (same page) A write gets no answer: the outcome is unknown, so the pane says so and re-reads the status.
      const reads = () => t.net.calls.filter(c => c === "GET /api/student/workspace-proof").length;
      const before = reads();
      t.net.fail(["/api/student/workspace/proof/professor-draft"], "timeout");
      await draft.getByRole("button", { name: "초안 만들기" }).click();
      await draft.getByText("응답을 받지 못해 Gmail에 초안이 만들어졌는지 알 수 없어요. 기록된 상태를 다시 읽었어요. 같은 내용으로 다시 시도해도 초안은 하나만 남아요.").waitFor(); // U67
      // U104: the re-read repaints the pane with the same answer; the live region must not be set again
      const quiet = await t.pane.locator('[role="status"]').evaluate(n => {
        const seen = { n: 0 }; new MutationObserver(r => { seen.n += r.length; }).observe(n, { childList: true, characterData: true, subtree: true });
        return (window.__u104 = seen, true);
      });
      for (let i = 0; i < 40 && reads() <= before; i++) await t.page.waitForTimeout(100); // let the re-read land
      assert.ok(reads() > before, at("the recorded status is re-read after an unknown outcome"));
      await t.page.waitForTimeout(300);
      assert.equal(quiet && await t.page.evaluate(() => window.__u104.n), 0, at("an identical repaint announces nothing"));
      // A read that gets no answer is safe to repeat and says so.
      t.net.fail(["/api/student/workspace/proof/gmail-read"], "offline");
      await gmail.getByRole("button", { name: "이 스레드 읽기" }).click();
      await gmail.getByText("네트워크에 연결하지 못했어요. 다시 시도해 주세요.").waitFor();
      await t.settled(at("run timeout/offline")); await t.context.close();
    });
    // 5. Pickers: 403 names the account, a timeout offers a reload that works after healing (folders and recordings too).
    await scenario(at("5"), async () => {
      let t = await open({ width, height, before: net => net.fail(["/api/student/workspace/pick/*"], "403") });
      await t.op("Gmail 스레드 읽기").getByText("이 계정으로는 목록을 볼 수 없어요. 학생 계정으로 다시 로그인해 주세요.").waitFor();
      await t.settled(at("picker 403")); await t.context.close();
      t = await open({ width, height, before: net => net.fail(["/api/student/workspace/pick/*"], "timeout") });
      const drive = t.op("Drive 업로드");
      await drive.getByText("네트워크에 연결하지 못했어요. 다시 시도해 주세요.").waitFor();
      const reload = drive.getByRole("button", { name: "목록 다시 불러오기" });
      await reload.waitFor(); await t.settled(at("picker timeout"));
      t.net.heal();
      await reload.focus(); await t.page.keyboard.press("Enter");
      await drive.getByRole("button", { name: "Drive에 올리기" }).waitFor();
      await t.settled(at("picker healed")); await t.context.close();
    });
    // 6. Empty lists: each says what is missing; the folder list offers to create the app folder.
    await scenario(at("6"), async () => {
      let t = await open({ width, height, lists: { threads: [], folders: [], recordings: [], events: [] } });
      await t.op("Gmail 스레드 읽기").getByText("받은편지함에 스레드가 없어요.").waitFor();
      await t.op("Drive 업로드").getByText("이 앱이 만든 Drive 폴더가 아직 없어요.").waitFor();
      await t.op("Calendar 일정").getByText("아직 수집된 일정이 없어요.").waitFor();
      await t.settled(at("empty lists")); await t.context.close();
      t = await open({ width, height, lists: { recordings: [] } });
      await t.op("Drive 업로드").getByText("저장된 녹음이 아직 없어요.").waitFor();
      await t.settled(at("no recordings")); await t.context.close();
    });
    // 7. The OAuth callback could not be matched to a request: say so, and the way to try again is right there.
    await scenario(at("7"), async () => {
      let t = await open({ width, height, mode: "disconnected", hash: "#settings/workspace-refused" });
      await t.pane.getByRole("status").filter({ hasText: "연결 요청을 확인하지 못했어요. 다시 시도해 주세요." }).waitFor();
      assert.equal(await t.pane.getByRole("link", { name: "Google 계정 연결" }).getAttribute("href"), "/api/student/workspace/connect");
      await t.settled(at("callback refused")); await t.context.close();
    });
    // 8. Google revoked the grant (reauth_required): name it and offer to reconnect, not only to disconnect.
    await scenario(at("8"), async () => {
      let t = await open({ width, height, mode: "reauth" });
      await t.pane.getByText("다시 연결 필요").waitFor();
      await t.op("Gmail 스레드 읽기").getByText("Google 연결을 다시 해야 해요.").waitFor();
      assert.equal(await t.pane.getByRole("link", { name: "Google 다시 연결" }).getAttribute("href"), "/api/student/workspace/connect");
      assert.equal(await t.pane.getByText("연결됨", { exact: true }).count(), 0, at("a revoked grant is not shown as connected"));
      await t.settled(at("reauth")); await t.context.close();
    });
    // 9. Disconnect fails: the pane says it could not confirm, keeps the connection shown, and the retry works.
    await scenario(at("9"), async () => {
      let t = await open({ width, height, before: net => net.fail(["/api/student/workspace/disconnect"], "503") });
      const off = t.pane.getByRole("button", { name: "Google 연결 해제" });
      await off.focus(); await t.page.keyboard.press("Enter");
      await t.pane.getByRole("status").filter({ hasText: "연결 해제를 확인하지 못했어요. 다시 시도해 주세요." }).waitFor();
      await t.pane.getByText("연결됨").waitFor();
      assert.equal(await t.focused(), "Google 연결 해제", at("focus stays on the disconnect button"));
      await t.settled(at("disconnect 503"));
      t.net.heal();
      await off.focus(); await t.page.keyboard.press("Enter");
      await t.pane.getByText("권한 철회됨").waitFor();
      await t.settled(at("disconnect healed")); await t.context.close();
    });
    results.push(width);
  }

  // 10. The status read never answers: the client's own 10 s timeout ends "확인 중" (no unbounded spinner).
  await scenario("1440: 10", async () => {
    const t = await open({ width: 1440, height: 900, before: net => net.fail(["/api/student/workspace-proof"], "hang") });
    await t.pane.getByText("지금은 Google 연결 상태를 확인할 수 없어요.").first().waitFor({ timeout: 14_000 });
    await t.settled("hang");
  });
  assert.deepEqual(failures, [], `failing scenarios:\n${failures.join("\n")}`);

  console.log(`c-workspace-failures-chromium: passed at ${results.join(" and ")} (403 status/run/picker, timeout and offline reads and writes, hang bounded at 10 s, empty lists, callback refused, Google-side revocation, failed disconnect)`);
} finally {
  await browser.close();
}
