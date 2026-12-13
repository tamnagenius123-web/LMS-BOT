// U65 · Option C 설정 · Google Workspace: a grant the student revoked in Google. The built app over a synthetic workspace
// gateway that answers as the real one does since U65: a Google 401 on a call or a list marks the connection
// reauth_required and answers 409 {code: reauth_required}; any other Google failure stays 502 with its status and leaves
// the connection active. At 1440 and 390: the pane moves from 연결됨 to 다시 연결 필요 with Google 다시 연결 (the reconnect
// action), never shows "HTTP 401", keeps a worded failure for other Google statuses, and keeps focus on the control used.
// U133: the gateway says which Google account is connected only as "changed" (a different account than before: it
// starts with no receipts) or "unconfirmed" (a connection from before accounts were recorded: reconnect once, and every
// action answers 409 account_unknown). The pane says each in plain words and never shows an email or an account id.
// Build first (node apps/web/build.mjs), then: node --import tsx tests/c-workspace-reconnect-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://workspace-reconnect.invalid";
const OPS = ["driveUpload", "gmailRead", "professorDraft", "calendarCreate"];
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });

/** The synthetic gateway. `google` is what Google answers to the next call: "ok", 401 (grant revoked) or 503. */
function workspace({ google = "ok", listGoogle = "ok", account } = {}) {
  const s = { reauth: false, google, listGoogle, calls: [] };
  const status = () => ({ status: "ok", ...(account ? { account } : {}), operations: OPS.map(operation => s.reauth
    ? { operation, status: "missing", reason: "reauth_required", recordedAt: null, remoteId: null }
    : { operation, status: "missing", reason: "no_receipt", recordedAt: null, remoteId: null }) });
  const google401 = () => { s.reauth = true; return [409, { status: "refused", code: "reauth_required" }]; };
  const answer = (method, path, body) => {
    if (path.startsWith("/api/student/workspace")) s.calls.push(path);
    if (path === "/api/student/workspace-proof") return [200, status()];
    if (path === "/api/student/workspace/pick/threads") {
      if (s.reauth) return [409, { status: "refused", code: "reauth_required" }];
      if (s.listGoogle === 401) return google401();
      return [200, { status: "ok", threads: [{ threadId: "18c0ffee", subject: "기말 과제 안내", date: "2026-12-12T00:00:00.000Z", sender: "Prof. Kim" }] }];
    }
    if (path === "/api/student/workspace/pick/folders") return [200, { status: "ok", folders: [] }];
    if (path === "/api/student/workspace/pick/recordings") return [200, { status: "ok", recordings: [] }];
    if (path === "/api/student/calendar" && body?.requestId?.startsWith("workspace-")) return [200, { events: [], cursor: null }];
    if (path === "/api/student/workspace/proof/gmail-read") {
      if (account === "unconfirmed") return [409, { status: "refused", code: "account_unknown" }];
      if (s.reauth) return [409, { status: "refused", code: "reauth_required" }];
      if (s.google === 401) return google401();
      if (s.google === 503) return [502, { status: "failed", googleStatus: 503 }];
      return [200, { status: "ok", threadId: body.threadId, messages: [] }];
    }
    if (path.startsWith("/api/student/workspace")) return [404, { status: "not_found" }];
    return null;
  };
  return { s, answer };
}

let current = null;
async function open(width, height, options) {
  const ws = workspace(options);
  const context = current = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", serviceWorkers: "block" });
  await mountLiveApp(context, { html, origin, answer: ws.answer });
  const page = await context.newPage(); page.setDefaultTimeout(8_000);
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  await page.goto(origin + "/?ui=c&onboarding=0#settings");
  const pane = page.getByRole("region", { name: "Google Workspace" });
  await pane.waitFor();
  const settled = async label => {
    assert.equal(leaked(await page.evaluate(() => document.body.innerText)), false, `${label}: nothing raw on the page`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${label}: no horizontal scroll`);
    assert.deepEqual(errors, [], `${label}: no page error`);
  };
  return { page, pane, ws, settled, gmail: pane.getByRole("group", { name: "Gmail 스레드 읽기" }) };
}
const reconnectOffered = async (t, label) => {
  await t.pane.getByText("다시 연결 필요").waitFor();
  assert.equal(await t.pane.getByRole("link", { name: "Google 다시 연결" }).getAttribute("href"), "/api/student/workspace/connect", `${label}: the reconnect action`);
  assert.doesNotMatch(await t.pane.innerText(), /HTTP 401|연결됨/, `${label}: no bare Google status, and no longer 연결됨`);
};

const passed = [];
try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const at = s => `${width}: ${s}`;
    // 1. Connected; the student reads a thread and Google answers 401 (the grant was revoked in Google).
    let t = await open(width, height, { google: 401 });
    try {
      await t.pane.getByText("연결됨").waitFor();
      const run = t.gmail.getByRole("button", { name: "이 스레드 읽기" });
      await run.focus(); await t.page.keyboard.press("Enter");
      await t.gmail.getByText("Google 연결을 다시 해야 해요.").waitFor();
      await reconnectOffered(t, at("action 401"));
      assert.ok(t.ws.s.calls.filter(p => p === "/api/student/workspace-proof").length >= 2, at("the connection was read again after the refusal"));
      assert.equal(await t.page.evaluate(() => document.activeElement?.textContent?.trim()), "이 스레드 읽기", at("focus stays on the button used"));
      await t.settled(at("action 401"));
    } finally { await current.close(); }

    // 2. Another Google failure (503) keeps a worded failure and the connection stays 연결됨, with no reconnect offer.
    t = await open(width, height, { google: 503 });
    try {
      await t.pane.getByText("연결됨").waitFor();
      await t.gmail.getByRole("button", { name: "이 스레드 읽기" }).click();
      await t.gmail.getByText("Google이 요청을 거절했어요 (HTTP 503).").waitFor();
      await t.page.waitForTimeout(300);
      assert.equal(await t.pane.getByText("연결됨").count() > 0, true, at("still 연결됨"));
      assert.equal(await t.pane.getByRole("link", { name: "Google 다시 연결" }).count(), 0, at("no reconnect offer for a 503"));
      await t.settled(at("action 503"));
    } finally { await current.close(); }

    // 3. The thread list is the first Google call and answers 401: the pane offers the reconnect without a further action.
    t = await open(width, height, { listGoogle: 401 });
    try {
      await reconnectOffered(t, at("list 401"));
      await t.settled(at("list 401"));
    } finally { await current.close(); }
    // 4. U133: a different Google account was connected after a disconnect: the pane says so and stays 연결됨.
    t = await open(width, height, { account: "changed" });
    try {
      await t.pane.getByText("연결됨").waitFor();
      await t.pane.getByText("다른 Google 계정이 연결됐어요. 이전 계정의 실행 기록은 이 연결에 표시하지 않아요.").waitFor();
      assert.doesNotMatch(await t.pane.innerText(), /@|subject|test-google/, at("no email or account id"));
      await t.settled(at("account changed"));
    } finally { await current.close(); }

    // 5. U133: a connection that names no account: the pane asks for one reconnect, and an action says why it refused.
    t = await open(width, height, { account: "unconfirmed" });
    try {
      await t.pane.getByText("연결된 Google 계정을 확인하려면 한 번 다시 연결해 주세요.").first().waitFor();
      assert.equal(await t.pane.getByRole("link", { name: "Google 다시 연결" }).first().getAttribute("href"), "/api/student/workspace/connect", at("unconfirmed: the reconnect action"));
      const run = t.gmail.getByRole("button", { name: "이 스레드 읽기" });
      if (await run.count()) {
        await run.click();
        await t.gmail.getByText("연결된 Google 계정을 확인하려면 한 번 다시 연결해 주세요.").waitFor();
      }
      await t.settled(at("account unconfirmed"));
    } finally { await current.close(); }
    passed.push(width);
  }
  console.log(`c-workspace-reconnect-chromium: passed at ${passed.join(" and ")} (a Google 401 on an action or a list offers Google 다시 연결; a 503 keeps its worded failure and 연결됨; a changed account is said; an unconfirmed account asks for one reconnect).`);
} finally { await browser.close(); }
