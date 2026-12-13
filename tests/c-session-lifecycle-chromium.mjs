// DP04.19 — option C session and account lifecycle across tabs and time, on the built live app in Chromium.
// DP04.8–DP04.14 inject one failure into one request of one tab; this drives what a real session does over time:
//   switch   one browser context, two tabs; tab B's student changes (another account signs in), tab A comes back
//   stale    a tab hidden for hours returns while the server's data has changed underneath it
//   expiry   the app session expires while a view is on screen; the tab returns and reads again
//   switch-visible / disconnect   tab A stays on screen while tab B's student changes or disconnects
//   switch-action   tab A acts on the first student's draft after the switch
//   expiry-action   the session expires between opening the AI key form and submitting it
// (ai-key: the student's own key revoked during a generation is designed in the PR body; it needs that action's driver.)
// Build first (node apps/web/build.mjs), then: node --import tsx tests/c-session-lifecycle-chromium.mjs [--only a,b]
//
// Every scenario asserts on what the student sees, at 1440 and 390:
//   isolated  no tab keeps showing another student's data after a switch
//   fresh     data from before a long absence is refreshed or marked, never presented as current
//   honest    an expired session says so in Korean and offers sign-in, not a generic error
//   leak      no token, key or tenant identifier reaches the page or the console
// Synthetic data only (테스트 과목, test-* ids, 다른 학생 과목 Z); nothing leaves the page's origin.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { FULL_COURSES, LONG_TITLE } from "../apps/web/scripts/check-scenarios.mjs";
import { LOADING, leaked, mountLiveApp } from "./live-failure-injection.mjs";

const args = process.argv.slice(2), only = (args[args.indexOf("--only") + 1] ?? "").split(",").filter(Boolean);
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://session-lifecycle.invalid", NOW = new Date("2026-09-15T01:17:00Z");
const OTHER = [{ id: "2026-2/ZZZ9001/01", name: "다른 학생 과목 Z", schedule: "금 1-2", room: null }];
const otherConnection = { state: "connected", loginId: "test-student-2", credential: "sealed", verification: { status: "verified", reason: null },
  collection: { status: "not_started", reason: null }, updatedAt: "2026-09-15T01:00:00.000Z" };

const UNCONNECTED_STATE = { state: "unconnected", loginId: null, credential: "absent", verification: { status: "unavailable", reason: null },
  collection: { status: "not_started", reason: null }, updatedAt: null };

const rows = [];
const record = (name, label, ok, detail = "") => { rows.push({ name, label, ok }); console.log(`${ok ? "ok  " : "FAIL"} [${name}] ${label}${!ok && detail ? "  — " + detail : ""}`); };
const visibleText = page => page.evaluate(() => document.body.innerText);
/** Headless tabs never hide; the page is told it is hidden or visible the way a real tab switch tells it. */
const setHidden = (page, hidden) => page.evaluate(h => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);
const settle = page => page.waitForTimeout(1500);
const consoleLeaks = page => { const lines = []; page.on("console", m => { if (leaked(m.text())) lines.push(m.text()); }); return lines; };

async function open(context, width, view = "today") {
  const page = await context.newPage();
  await page.setViewportSize({ width, height: width > 800 ? 900 : 844 });
  await page.clock.install({ time: NOW });
  const leaks = consoleLeaks(page);
  await page.goto(`${origin}/#${view}`);
  await settle(page);
  return { page, leaks };
}

const SCENARIOS = {
  /** Tab B's student changes; tab A must not keep showing (or acting on) the first student's courses and titles. */
  async switch(browser, width) {
    const context = await browser.newContext();
    let who = "a";
    await mountLiveApp(context, { html, origin, answer: (method, path) => {
      if (who === "a") return undefined;
      if (path === "/api/student/connection") return [200, otherConnection];
      if (path === "/api/student/overview") return [200, { status: "ready", courses: OTHER, updatedAt: "2026-09-15T01:00:00.000Z" }];
      return [503, { status: "unavailable" }]; // nothing of the first student is served once the cookie is the second's
    } });
    const a = await open(context, width), b = await open(context, width);
    const before = await visibleText(a.page);
    record("switch", `${width}: tab A first shows the first student's course`, before.includes(FULL_COURSES[0].name));
    await setHidden(a.page, true);
    who = "b";
    await b.page.reload(); await settle(b.page);
    await setHidden(a.page, false); await settle(a.page);
    const after = await visibleText(a.page);
    const stale = [FULL_COURSES[0].name, LONG_TITLE].filter(s => after.includes(s));
    record("switch", `${width}: tab A shows none of the first student's courses or titles after the switch`, !stale.length, stale.join(" · "));
    record("switch", `${width}: tab A shows the second student's timetable or an honest re-check`, /다른 학생 과목 Z|다시 확인|확인하고 있어요|로그인/.test(after));
    record("switch", `${width}: no token, key or tenant id on either page or console`, !leaked(after) && !leaked(await visibleText(b.page)) && !a.leaks.length && !b.leaks.length);
    await context.close();
  },
  /** Side-by-side windows: tab A stays visible while tab B's student changes, then the student keeps using tab A. */
  async "switch-visible"(browser, width) {
    const context = await browser.newContext();
    let who = "a";
    await mountLiveApp(context, { html, origin, answer: (method, path) => {
      if (who === "a") return undefined;
      if (path === "/api/student/connection") return [200, otherConnection];
      if (path === "/api/student/overview") return [200, { status: "ready", courses: OTHER, updatedAt: "2026-09-15T01:00:00.000Z" }];
      return [409, { status: "conflict" }]; // the first student's resources do not exist under the second student's cookie
    } });
    const a = await open(context, width), b = await open(context, width);
    who = "b";
    await b.page.reload(); await settle(b.page);
    await a.page.waitForTimeout(5000);
    const idle = await visibleText(a.page);
    record("switch-visible", `${width}: a visible tab A stops showing the first student's courses within 5 s of the switch`,
      ![FULL_COURSES[0].name, LONG_TITLE].some(s => idle.includes(s)), "still shows the first student's data");
    await a.page.evaluate(() => { location.hash = "#calendar"; }); await settle(a.page);
    await a.page.evaluate(() => { location.hash = "#courses"; }); await settle(a.page);
    const moved = await visibleText(a.page);
    record("switch-visible", `${width}: after moving between views tab A shows none of the first student's courses`,
      ![FULL_COURSES[0].name, LONG_TITLE].some(s => moved.includes(s)), [FULL_COURSES[0].name, LONG_TITLE].filter(s => moved.includes(s)).join(" · "));
    await context.close();
  },
  /** Tab B disconnects the account from its own account panel while tab A stays on screen. */
  async disconnect(browser, width) {
    const context = await browser.newContext();
    let gone = false;
    await mountLiveApp(context, { html, origin, answer: (method, path) => {
      if (method === "POST" && path === "/api/student/disconnect") { gone = true; return [200, UNCONNECTED_STATE]; }
      if (!gone) return undefined;
      if (path === "/api/student/connection") return [200, UNCONNECTED_STATE];
      return [401, { status: "sign_in_required" }];
    } });
    const a = await open(context, width), b = await open(context, width, "settings");
    const off = b.page.getByRole("button", { name: "연결 해제" }).first();
    const found = await off.count() > 0;
    record("disconnect", `${width}: tab B offers 연결 해제`, found);
    if (found) { await off.click(); await settle(b.page); }
    await a.page.waitForTimeout(5000);
    const after = await visibleText(a.page);
    record("disconnect", `${width}: tab A stops showing the disconnected account's courses within 5 s`,
      !gone || ![FULL_COURSES[0].name, LONG_TITLE].some(s => after.includes(s)), "tab A still lists the account's courses");
    record("disconnect", `${width}: no token, key or tenant id on either page or console`, !leaked(after) && !a.leaks.length && !b.leaks.length);
    await context.close();
  },
  /** The session expires between opening 설정 · AI 모델 연결 and pressing 확인하고 연결: the refusal names the expiry. */
  async "expiry-action"(browser, width) {
    const context = await browser.newContext();
    let who = "a";
    const net = await mountLiveApp(context, { html, origin, answer: (method, path) => {
      if (path === "/api/student/ai-key" && method === "GET") return [200, { status: "none" }];
      if (who === "b" && path === "/api/student/connection") return [200, otherConnection];
      if (who === "b" && path === "/api/student/overview") return [200, { status: "ready", courses: OTHER, updatedAt: "2026-09-15T01:00:00.000Z" }];
      return undefined;
    } });
    const a = await open(context, width, "settings");
    const pane = a.page.locator(".set-ai"), field = pane.getByLabel("게이트웨이 API 키");
    const found = await field.count() > 0;
    record("expiry-action", `${width}: the AI key form is on screen`, found);
    if (found) {
      const before = await pane.innerText();
      net.fail(["/api/student/*"], "401");
      await field.fill("synthetic-test-key-0000");
      await pane.getByRole("button", { name: "확인하고 연결" }).click();
      await settle(a.page);
      const said = await pane.innerText();
      record("expiry-action", `${width}: the refusal says the sign-in expired, in Korean`, /만료|다시 로그인/.test(said) && !/만료|다시 로그인/.test(before), said.replace(/\s+/g, " ").slice(0, 120));
      record("expiry-action", `${width}: the refusal offers a way to sign in again`,
        await a.page.getByRole("button", { name: /로그인|다시 연결/ }).or(a.page.getByRole("link", { name: /로그인/ })).count() > 0);
      record("expiry-action", `${width}: the unsent key stays in the field for the retry`, (await field.inputValue().catch(() => "")) === "synthetic-test-key-0000");
      record("expiry-action", `${width}: not a generic error`, !/오류가 발생|알 수 없는|문제가 생겼/.test(said), said.replace(/\s+/g, " ").slice(0, 120));
      // Another student then signs in from a second tab: the first student's unsent key must not stay behind.
      net.heal(); who = "b";
      const b = await open(context, width);
      await a.page.waitForTimeout(3000);
      record("expiry-action", `${width}: an account switch in another tab empties the held key`, (await field.inputValue().catch(() => "")) === "");
      record("expiry-action", `${width}: no key or tenant id on the second tab`, !leaked(await visibleText(b.page)) && !b.leaks.length);
    }
    record("expiry-action", `${width}: no token, key or tenant id on the page or console`, !leaked(await visibleText(a.page)) && !a.leaks.length);
    await context.close();
  },
  /** Tab A acts on the first student's study draft after tab B switched student: the refusal re-checks the account. */
  async "switch-action"(browser, width) {
    const context = await browser.newContext();
    let who = "a";
    const posts = [];
    await mountLiveApp(context, { html, origin, answer: (method, path, body) => {
      if (method === "POST" && path === "/api/student/study-drafts" && body?.action === "confirm") posts.push(who);
      if (who === "a") return undefined;
      if (path === "/api/student/connection") return [200, otherConnection];
      if (path === "/api/student/overview") return [200, { status: "ready", courses: OTHER, updatedAt: "2026-09-15T01:00:00.000Z" }];
      return [409, { status: "conflict" }];
    } });
    const a = await open(context, width, "notes"), b = await open(context, width);
    who = "b";
    await b.page.reload(); await settle(b.page);
    const confirm = a.page.getByRole("button", { name: /확정|게시/ }).first();
    if (await confirm.count()) { await confirm.click({ timeout: 3000 }).catch(() => {}); await settle(a.page); }
    const after = await visibleText(a.page);
    record("switch-action", `${width}: the refused action does not leave the first student's draft presented as current`,
      !/테스트 과목 A 3주차 복습 초안/.test(after) || /계정이 바뀌|다시 확인|로그인/.test(after), posts.join(","));
    record("switch-action", `${width}: no generic error for the refusal`, !/오류가 발생|알 수 없는 오류/.test(after));
    await context.close();
  },
  /** Hours hidden while the timetable changed: on return the change is shown or the old reading is marked. */
  async stale(browser, width) {
    const context = await browser.newContext();
    let changed = false;
    const renamed = FULL_COURSES.map((c, i) => i === 2 ? { ...c, name: "테스트 과목 C 변경됨" } : c);
    await mountLiveApp(context, { html, origin, answer: (method, path) =>
      changed && path === "/api/student/overview" ? [200, { status: "ready", courses: renamed, updatedAt: "2026-09-15T07:30:00.000Z" }] : undefined });
    const a = await open(context, width, "courses");
    record("stale", `${width}: the course list first shows the old name`, (await visibleText(a.page)).includes(FULL_COURSES[2].name));
    await setHidden(a.page, true);
    changed = true;
    await a.page.clock.fastForward("06:00:00");
    await setHidden(a.page, false); await settle(a.page);
    const after = await visibleText(a.page);
    record("stale", `${width}: after six hours hidden the changed timetable is read again or the old one is marked`,
      after.includes("테스트 과목 C 변경됨") || /오래된|다시 확인|확인하고 있어요|갱신/.test(after));
    record("stale", `${width}: no loading sentence is left once the reads answered`, !LOADING.test(after));
    await context.close();
  },
  /** The session expires while a view is on screen; on return the tab says so in Korean and offers sign-in. */
  async expiry(browser, width) {
    const context = await browser.newContext();
    const net = await mountLiveApp(context, { html, origin });
    const a = await open(context, width);
    await setHidden(a.page, true);
    net.fail(["/api/student/*"], "401");
    await setHidden(a.page, false); await settle(a.page);
    const after = await visibleText(a.page);
    record("expiry", `${width}: the expired session is named in Korean with a way to sign in`, /로그인|다시 연결|계정 연결/.test(after));
    record("expiry", `${width}: no generic error stands in for the expiry`, !/오류가 발생|알 수 없는 오류|error/i.test(after));
    record("expiry", `${width}: the first student's titles are not presented as current after expiry`, !after.includes(LONG_TITLE) || /오래된|마지막으로 확인|로그인 후/.test(after));
    record("expiry", `${width}: no token, key or tenant id on the page or console`, !leaked(after) && !a.leaks.length);
    await context.close();
  },
};

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  for (const [name, run] of Object.entries(SCENARIOS)) {
    if (only.length && !only.includes(name)) continue;
    for (const width of [1440, 390]) await run(browser, width);
  }
} finally { await browser.close(); }
const failed = rows.filter(r => !r.ok);
console.log(`\n${rows.length - failed.length}/${rows.length} passed`);
process.exitCode = failed.length ? 1 : 0;
