// GW06.2 · Option C 설정 mounts the Google Workspace pane from the live view model. Built app -> actual gateway for the
// student's session (synthetic fixture); only the workspace status and disconnect answers are stubbed per scenario.
// States: unavailable (no OAuth app), not connected, mixed + disconnect -> revoked, unreadable, callback notice;
// 1440 and 390 widths; keyboard-only disconnect; accessible names. Nothing leaves the process.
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
const status = (...rows) => ({ status: "ok", operations: OPS.map((operation, i) => ({ operation, ...rows[i] })) });
const all = row => status(row, row, row, row);
const none = { recordedAt: null, remoteId: null };
const UNAVAILABLE = all({ status: "unavailable", reason: "oauth_app_not_configured", ...none });
const NOT_CONNECTED = all({ status: "missing", reason: "not_connected", ...none });
const REVOKED = all({ status: "revoked", reason: "revoked", ...none });
const MIXED = status({ status: "verified", reason: "receipt", recordedAt: 1765584000000, remoteId: "drive-file-1" },
  { status: "missing", reason: "scope_not_granted", ...none }, { status: "synthetic", reason: "synthetic_run", recordedAt: 1, remoteId: "fixture" },
  { status: "missing", reason: "no_receipt", ...none });

try {
  const f = await studentLectureNoticesFixture({ notices: 1 });
  async function open({ width = 1440, height = 900, answers, hash = "#settings" }) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", serviceWorkers: "block" });
    await context.addCookies([{ name: "__Host-lms-session", value: "q".repeat(43), url: origin, secure: true, httpOnly: true, sameSite: "Strict" }]);
    const calls = [], errors = [];
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) { outbound++; return route.abort(); }
      if (url.pathname === "/api/student/workspace-proof") {
        calls.push("GET status");
        const answer = answers.shift() ?? answers.last;
        return answer === 500 ? route.fulfill({ status: 500, json: { status: "unavailable" } }) : route.fulfill({ json: answer });
      }
      if (url.pathname === "/api/student/workspace/disconnect") {
        calls.push(`${request.method()} disconnect ${request.headers().origin === origin ? "same-origin" : "cross"}`);
        return route.fulfill({ json: { status: "revoked" } });
      }
      const response = await app.fetch(new Request(url, { method: request.method(), headers: await request.allHeaders(), body: request.postData() }), f.env);
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    });
    answers.last = answers.at(-1);
    const page = await context.newPage(); page.setDefaultTimeout(10_000);
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(origin + "/?ui=c&onboarding=0" + hash);
    const pane = page.getByRole("region", { name: "Google Workspace" });
    await pane.waitFor();
    return { context, page, pane, calls, errors };
  }
  const tags = pane => pane.locator("[data-status]").allTextContents();

  // 1. No Google OAuth app (today's honest default): every operation unavailable, nothing to press.
  let s = await open({ answers: [UNAVAILABLE] });
  await s.pane.getByText("사용 불가").first().waitFor();
  assert.deepEqual(await tags(s.pane), ["사용 불가", "사용 불가", "사용 불가", "사용 불가"]);
  assert.equal(await s.pane.getByText("Google 연동 앱이 아직 설정되지 않았어요.").count(), 4);
  assert.equal(await s.pane.getByRole("link").count() + await s.pane.getByRole("button").count(), 0, "no control without an OAuth app");
  assert.deepEqual(await s.pane.getByRole("term").allTextContents(), ["Drive 업로드", "Gmail 스레드 읽기", "교수님 메일 초안 생성", "Calendar 일정 생성"]);
  assert.deepEqual(s.errors, []); await s.context.close();

  // 2. Configured but not connected: one connect link, a top-level navigation to the gateway.
  s = await open({ answers: [NOT_CONNECTED] });
  const connect = s.pane.getByRole("link", { name: "Google 계정 연결" });
  await connect.waitFor();
  assert.equal(await connect.getAttribute("href"), "/api/student/workspace/connect");
  assert.deepEqual(await tags(s.pane), ["미확인", "미확인", "미확인", "미확인"]);
  await s.context.close();

  // 3. Mixed at 390px; keyboard-only disconnect re-reads the status, which now says revoked.
  s = await open({ width: 390, height: 844, answers: [MIXED, REVOKED] });
  await s.pane.getByText("검증된 결과").waitFor();
  assert.deepEqual(await tags(s.pane), ["검증된 결과", "미확인", "합성 데모", "미확인"]);
  await s.pane.getByText("이 작업 권한을 허용하지 않았어요.").waitFor();
  assert.equal(await s.page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, "no horizontal scroll at 390px");
  const box = await s.pane.boundingBox();
  assert.ok(box && box.x >= 0 && box.x + box.width <= 390, "the pane fits the phone width");
  const off = s.pane.getByRole("button", { name: "Google 연결 해제" });
  await off.focus();
  assert.equal(await s.page.evaluate(() => document.activeElement?.textContent), "Google 연결 해제");
  await s.page.keyboard.press("Enter");
  await s.pane.getByText("권한 철회됨").first().waitFor();
  assert.deepEqual(await tags(s.pane), ["권한 철회됨", "권한 철회됨", "권한 철회됨", "권한 철회됨"]);
  assert.deepEqual(s.calls.filter(c => c.includes("disconnect")), ["POST disconnect same-origin"]);
  assert.equal(await s.pane.getByRole("button").count(), 0);
  assert.deepEqual(s.errors, []); await s.context.close();

  // 4. The gateway cannot be read: say so, never guess a status.
  s = await open({ answers: [500] });
  await s.pane.getByText("지금은 Google 연결 상태를 확인할 수 없어요.").waitFor();
  assert.equal(await s.pane.locator("[data-status]").count(), 0);
  await s.context.close();

  // 5. Back from Google: the callback's result is announced in the pane.
  s = await open({ answers: [MIXED], hash: "#settings/workspace-connected" });
  const notice = s.pane.getByRole("status").filter({ hasText: "Google 계정을 연결했어요." });
  await notice.waitFor();
  await s.context.close();

  assert.equal(outbound, 0, "nothing left the process");
  console.log("c-workspace-pane-chromium: 5 scenarios passed (unavailable, not connected, mixed+disconnect at 390px, unreadable, callback notice)");
} finally {
  await browser.close();
  globalThis.fetch = originalFetch;
}
