// GW06.2 · Option C 설정 · Google Workspace pane (options/c/workspace.ts) over the built app. The student's session and
// every other read go to the actual gateway (synthetic fixture); only the workspace routes answer from a fake gateway
// state here, because a live Google run needs the deployed OAuth client. Covers: no OAuth app, not connected,
// connected → read a thread → draft (never sent) → calendar refusal → disconnect → 권한 철회됨, unreadable, callback
// notice; 1440 and 390 widths; keyboard-only; accessible names. Nothing leaves the process.
// Run after `node apps/web/build.mjs` with: node --import tsx tests/c-workspace-pane-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { studentLectureNoticesFixture } from "./student-lecture-notices-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html), origin = "https://fixture.invalid";
const originalFetch = globalThis.fetch;
let outbound = 0;
globalThis.fetch = async () => { outbound++; throw new Error("external network forbidden"); };
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
const OPS = ["driveUpload", "gmailRead", "professorDraft", "calendarCreate"];

/** The fake gateway's record: a connection state and the receipts runs produced. */
function fakeGateway(start, { threadsRefused = false } = {}) {
  const s = { mode: start, receipts: {}, calls: [], folders: [] };
  const status = () => s.mode === 500 ? null : { status: "ok", operations: OPS.map(operation => {
    if (s.mode === "unconfigured") return { operation, status: "unavailable", reason: "oauth_app_not_configured", recordedAt: null, remoteId: null };
    if (s.mode === "disconnected") return { operation, status: "missing", reason: "not_connected", recordedAt: null, remoteId: null };
    if (s.mode === "revoked") return { operation, status: "revoked", reason: "revoked", recordedAt: null, remoteId: null };
    const r = s.receipts[operation];
    return r ? { operation, status: "verified", reason: "receipt", recordedAt: 1765584000000, remoteId: r }
      : { operation, status: "missing", reason: "no_receipt", recordedAt: null, remoteId: null };
  }) };
  async function handle(path, method, body, sameOrigin) {
    s.calls.push(`${method} ${path}${sameOrigin ? "" : " CROSS"}`);
    if (path === "/api/student/workspace-proof") { const v = status(); return v ? [200, v] : [500, { status: "unavailable" }]; }
    if (path === "/api/student/workspace/disconnect") { s.mode = "revoked"; s.receipts = {}; return [200, { status: "revoked" }]; }
    if (path === "/api/student/workspace/pick/threads") return threadsRefused ? [409, { status: "refused", code: "scope_not_granted" }]
      : [200, { status: "ok", threads: [{ threadId: "18c0ffee", subject: "기말 과제 안내", date: "2026-12-11T23:30:00.000Z", sender: "Prof. Kim" }] }]; // U87: 12/12 08:30 KST
    if (path === "/api/student/workspace/pick/folders") {
      if (method === "POST" && !s.folders.length) s.folders.push({ folderId: "f1", name: "LMS-BOT 녹음" });
      return [200, { status: "ok", folders: s.folders }];
    }
    if (path === "/api/student/workspace/pick/recordings")
      return [200, { status: "ok", recordings: [{ revisionId: "a".repeat(64), recordedAt: "2026-12-11T15:10:00.000Z", seconds: 95, bytes: 100 }] }]; // U87: 12/12 00:10 KST
    if (path === "/api/student/workspace/proof/drive-upload") {
      assert.deepEqual(body, { revisionId: "a".repeat(64), folderId: "f1" });
      s.receipts.driveUpload = "drive-file-1";
      return [200, { status: "ok", driveFileId: "drive-file-1", folderId: "f1", sha256: "a".repeat(64) }];
    }
    if (path === "/api/student/calendar") return [200, { events: [{ eventKey: "course-a#exam", status: "confirmed", date: "2026-12-17", time: "10:00", courseKey: "course-a", candidate: { text: "기말고사" } }], cursor: null }];
    if (path === "/api/student/workspace/proof/gmail-read") {
      s.receipts.gmailRead = body.threadId;
      return [200, { status: "ok", threadId: body.threadId, dateCandidates: 1, messages: [{ messageId: "m1", threadId: body.threadId,
        senderAddress: "prof.kim@example.edu", senderName: "Prof. Kim", subject: "기말 과제 안내", sentAt: "2026-12-12T00:00:00.000Z", sourceHash: "h1", fromSelf: false }] }];
    }
    if (path === "/api/student/workspace/proof/professor-draft") {
      assert.deepEqual(body.citedSources, [{ messageId: "m1", sourceHash: "h1" }]);
      assert.equal("send" in body, false);
      s.receipts.professorDraft = "r-draft-1";
      return [200, { status: "ok", draftKey: "d1", remoteDraftId: "r-draft-1", status2: "active" }];
    }
    if (path === "/api/student/workspace/proof/calendar-event") {
      assert.deepEqual(body, { eventKey: "course-a#exam" });
      s.receipts.calendarCreate = "lmsbotexam";
      return [200, { status: "ok", eventKey: "course-a#exam", remoteEventId: "lmsbotexam", present: true, action: "create" }];
    }
    return null;
  }
  return { s, handle };
}

try {
  const f = await studentLectureNoticesFixture({ notices: 1 });
  async function open(mode, { width = 1440, height = 900, hash = "#settings", threadsRefused = false } = {}) {
    const fake = fakeGateway(mode, { threadsRefused });
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", serviceWorkers: "block" });
    await context.addCookies([{ name: "__Host-lms-session", value: "q".repeat(43), url: origin, secure: true, httpOnly: true, sameSite: "Strict" }]);
    const errors = [];
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) { outbound++; return route.abort(); }
      if (url.pathname.startsWith("/api/student/workspace") || (url.pathname === "/api/student/calendar" && request.postData()?.includes('"workspace-'))) {
        const out = await fake.handle(url.pathname, request.method(), JSON.parse(request.postData() || "{}"), request.headers().origin === origin || request.method() === "GET");
        if (out) return route.fulfill({ status: out[0], json: out[1] });
      }
      const response = await app.fetch(new Request(url, { method: request.method(), headers: await request.allHeaders(), body: request.postData() }), f.env);
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    });
    const page = await context.newPage(); page.setDefaultTimeout(10_000);
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(origin + "/?ui=c&onboarding=0" + hash);
    const pane = page.getByRole("region", { name: "Google Workspace" });
    await pane.waitFor();
    const op = name => pane.getByRole("group", { name });
    const noHScroll = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${width}: no horizontal scroll`);
    return { context, page, pane, op, fake, errors, noHScroll };
  }

  for (const [width, height] of [[1440, 900], [390, 844]]) {
    // 1. No Google OAuth app (today's honest default): nothing to press, nothing pretends to work.
    let t = await open("unconfigured", { width, height });
    await t.pane.getByText("사용 불가").waitFor();
    assert.equal(await t.pane.getByRole("link").count() + await t.pane.getByRole("button").count(), 0, "no control without an OAuth app");
    for (const name of ["Drive 업로드", "Gmail 스레드 읽기", "교수님 메일 초안", "Calendar 일정"])
      await t.op(name).getByText("준비 안 됨").waitFor();
    await t.pane.getByText("이 앱은 메일을 보내지 않아요").waitFor();
    await t.noHScroll(); assert.deepEqual(t.errors, []); await t.context.close();

    // 2. Configured, not connected: one link that navigates to the gateway's consent start.
    t = await open("disconnected", { width, height });
    const connect = t.pane.getByRole("link", { name: "Google 계정 연결" });
    await connect.waitFor();
    assert.equal(await connect.getAttribute("href"), "/api/student/workspace/connect");
    await t.noHScroll(); await t.context.close();
  }

  // U87: at 1440 too, the mail and the recording are listed on their KST day (the fixtures are UTC, before 09:00 KST)
  {
    const wide = await open("connected", { width: 1440, height: 900 });
    await wide.pane.getByText("연결됨").waitFor();
    assert.match(await wide.op("Gmail 스레드 읽기").getByLabel(/Gmail 스레드/).locator("option").first().textContent(), /^2026-12-12 · Prof\. Kim/);
    await wide.op("Drive 업로드").getByRole("button", { name: "앱 폴더 만들기" }).click();
    assert.match(await wide.op("Drive 업로드").getByLabel("녹음").locator("option").first().textContent(), /^2026-12-12 · 95초/);
    await wide.noHScroll(); await wide.context.close();
  }

  // 3. Connected at 390px, keyboard first: pick a thread → read → draft (never sent) → create the app folder → pick a
  //    recording → upload → choose an event, see it, confirm explicitly → write → disconnect → 권한 철회됨.
  let t = await open("connected", { width: 390, height: 844 });
  await t.pane.getByText("연결됨").waitFor();
  assert.equal(await t.pane.locator('input[name="threadId"], input[name="folderId"], input[name="revisionId"]').count(), 0, "no typed ids");
  const gmail = t.op("Gmail 스레드 읽기");
  await gmail.getByLabel(/Gmail 스레드/).selectOption("18c0ffee");
  assert.match(await gmail.getByLabel(/Gmail 스레드/).locator("option").first().textContent(), /2026-12-12 · Prof\. Kim · 기말 과제 안내/);
  await gmail.getByRole("button", { name: "이 스레드 읽기" }).focus();
  await t.page.keyboard.press("Enter");
  await gmail.getByText("완료").waitFor();
  await gmail.getByText("18c0ffee").waitFor();
  const draft = t.op("교수님 메일 초안");
  assert.equal(await draft.getByLabel("받는 사람").inputValue(), "prof.kim@example.edu");
  assert.equal(await draft.getByLabel("제목").inputValue(), "Re: 기말 과제 안내");
  await draft.getByText("초안만 만들고 보내지 않아요").waitFor();
  await draft.getByLabel("본문").fill("교수님, 제출 기한을 여쭙니다.");
  await draft.getByRole("button", { name: "초안 만들기" }).focus();
  await t.page.keyboard.press("Enter");
  await draft.getByText("r-draft-1").waitFor();
  const drive = t.op("Drive 업로드");
  await drive.getByRole("button", { name: "앱 폴더 만들기" }).focus();
  await t.page.keyboard.press("Enter");
  await drive.getByLabel(/Drive 폴더/).waitFor();
  assert.match(await drive.getByLabel("녹음").locator("option").first().textContent(), /2026-12-12 · 95초 · aaaaaaaa/);
  await drive.getByRole("button", { name: "Drive에 올리기" }).focus();
  await t.page.keyboard.press("Enter");
  await drive.getByText("drive-file-1").waitFor();
  const cal = t.op("Calendar 일정");
  await cal.getByText("넣을 일정 · 2026-12-17 10:00 · course-a · 기말고사").waitFor();
  await cal.getByRole("button", { name: "확인하고 캘린더에 넣기" }).click();
  assert.equal(t.fake.s.calls.some(c => c.includes("calendar-event")), false, "nothing is written before the explicit confirmation");
  await cal.getByLabel("이 일정을 내 Google 캘린더에 넣는 것을 확인했어요").check();
  await cal.getByRole("button", { name: "확인하고 캘린더에 넣기" }).click();
  await cal.getByText("lmsbotexam").waitFor();
  await t.noHScroll();
  const off = t.pane.getByRole("button", { name: "Google 연결 해제" });
  await off.focus(); await t.page.keyboard.press("Enter");
  await t.pane.getByText("권한 철회됨").waitFor();
  await t.op("Drive 업로드").getByText("연결 권한을 철회했어요.").waitFor();
  assert.equal(await t.pane.getByRole("button").count(), 0, "no control after revocation");
  assert.deepEqual(t.fake.s.calls.filter(c => c.startsWith("POST")), ["POST /api/student/calendar",
    "POST /api/student/workspace/proof/gmail-read", "POST /api/student/workspace/proof/professor-draft",
    "POST /api/student/workspace/pick/folders", "POST /api/student/workspace/proof/drive-upload",
    "POST /api/student/workspace/proof/calendar-event", "POST /api/student/workspace/disconnect"]);
  assert.equal(t.fake.s.calls.some(c => c.includes("CROSS")), false, "every POST is same-origin");
  assert.equal(t.fake.s.calls.some(c => /send/.test(c)), false, "no send path is ever called");
  assert.deepEqual(t.errors, []); await t.context.close();

  // 3b. A grant without Gmail read: the thread picker says why instead of listing anything.
  t = await open("connected", { threadsRefused: true });
  await t.op("Gmail 스레드 읽기").getByText("이 작업 권한을 허용하지 않았어요. 다시 연결하면서 허용해 주세요.").waitFor();
  await t.context.close();

  // 4. The gateway cannot be read: say so, never guess a status.
  t = await open(500);
  await t.pane.getByText("지금은 Google 연결 상태를 확인할 수 없어요.").first().waitFor();
  assert.equal(await t.pane.getByRole("group").count(), 0);
  await t.context.close();

  // 5. Back from Google: the callback's result is announced.
  t = await open("connected", { hash: "#settings/workspace-connected" });
  await t.pane.getByRole("status").filter({ hasText: "Google 계정을 연결했어요." }).waitFor();
  await t.context.close();

  assert.equal(outbound, 0, "nothing left the process");
  console.log("c-workspace-pane-chromium: passed (unconfigured + not connected at 1440/390, picker flow at 390 keyboard-first with calendar confirmation, thread-scope refusal, unreadable, callback notice)");
} finally {
  await browser.close();
  globalThis.fetch = originalFetch;
}
