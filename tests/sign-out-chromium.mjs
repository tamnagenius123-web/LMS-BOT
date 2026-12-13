// DP04.32: sign out on a shared computer, in the built app over the real gateway (not in CI: needs Playwright + Chromium).
//   node apps/web/build.mjs && node --import tsx tests/sign-out-chromium.mjs [outDir]
//
// A synthetic student connects through the account panel (studentCollectionFixture: the real gateway, identity and
// collector over a synthetic school) and collects, in option C at 1440 and 390. A second tab of the same browser shows
// the same student. Then 로그아웃 is pressed with the keyboard:
//   - the server refuses the old session (its cookie, replayed directly, reads as unconnected),
//   - this tab lands on the first-run stage and keeps none of the student's data in storage,
//   - Back and reload show nothing of the student,
//   - the second tab drops what it showed (DP04.19 account channel),
//   - a second student who connects in the same browser sees nothing of the first.
// No cookie value or identifier is printed: the checks compare inside this process and report only yes/no.
// The page is served by a plain local HTTP server (the stand-in for TLS termination: http://localhost is a secure
// context, so __Host- cookies work there; the gateway gets the https URL and origin it sees in production). Headless
// Chromium under automation never restores from the back-forward cache (BackForwardCacheDisabledForDelegate), so Back
// here is a fresh navigation; the restore guard itself is pinned by tests/web-sign-out.test.ts, and in a real browser
// the sign-out answer's Clear-Site-Data "cache" also evicts this origin's back-forward cache entries.
// POST /api/student/sign-out is mounted here exactly as the index.ts branch will mount it (part 3 of DP04.32).
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { authorityBrowserEnv, authoritySignOutPorts } from "../workers/gateway/src/durable/authority-env.ts";
import { handleStudentSignOut } from "../workers/gateway/src/student-sign-out.ts";
import { studentCollectionFixture, COLLECTION_ORIGIN } from "./student-collection-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? join(tmpdir(), "dp04-32-sign-out"); await mkdir(out, { recursive: true });
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const STUDENT_DATA = /합성 자료구조|합성 운영체제|synthetic-student 계정/;
let failed = 0;
const check = (label, ok, detail = "") => { console.log(`${ok ? " ok " : "FAIL"} ${label}${ok || !detail ? "" : "  — " + detail}`); if (!ok) failed++; };

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  for (const width of [1440, 390]) {
    const fixture = studentCollectionFixture();
    const signOutEnv = () => ({ APP_SESSIONS: authorityBrowserEnv(fixture.env).APP_SESSIONS, SIGN_OUT: authoritySignOutPorts(fixture.env) });
    const mounted = { fetch: (request, env) => new URL(request.url).pathname === "/api/student/sign-out"
      ? handleStudentSignOut(request, signOutEnv()) : gateway.fetch(request, env) };
    const app = withStudentWeb(mounted, () => html);
    const server = createServer(async (req, res) => {
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) if (typeof value === "string") headers.set(name, name === "origin" ? COLLECTION_ORIGIN : value);
      const response = await app.fetch(new Request(COLLECTION_ORIGIN + req.url, { method: req.method, headers,
        body: chunks.length ? Buffer.concat(chunks) : undefined }), fixture.env);
      res.writeHead(response.status, [...response.headers]);
      res.end(Buffer.from(await response.arrayBuffer()));
    });
    server.listen(0, "127.0.0.1"); await once(server, "listening");
    const origin = `http://localhost:${server.address().port}`;
    const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 } });
    const seen = { urls: [], console: [], restored: 0 };
    const open = async (url) => { const page = await context.newPage(); page.setDefaultTimeout(15_000);
      page.on("console", m => seen.console.push(m.text())); page.on("request", r => seen.urls.push(r.url()));
      await page.goto(origin + url); return page; };
    const panel = page => page.getByRole("region", { name: "학생 계정 연결", exact: true });
    const text = page => page.evaluate(() => document.body.innerText);
    const shot = (page, name) => page.screenshot({ path: join(out, `${width}-${name}.png`) });
    const connect = async (page, loginId) => {
      await page.evaluate(() => { location.hash = "#settings"; });
      await panel(page).getByRole("button", { name: "계정 연결", exact: true }).click();
      await panel(page).getByLabel("LMS 아이디").fill(loginId);
      await panel(page).getByLabel("비밀번호").fill("synthetic-password");
      await panel(page).getByRole("button", { name: "연결하기", exact: true }).click();
      await panel(page).getByText(`${loginId} 계정이 연결되어 있어요.`, { exact: true }).waitFor();
    };

    // student 1 connects and collects; a second tab shows the same student
    const page = await open("/?ui=c&onboarding=0#settings");
    await connect(page, "synthetic-student");
    await panel(page).getByRole("button", { name: "수집 시작", exact: true }).click();
    await page.evaluate(() => { location.hash = "#today"; });
    await page.locator("#c-strip").getByRole("button", { name: /합성 자료구조/ }).waitFor();
    const other = await open("/?ui=c&onboarding=0#today");
    await other.locator("#c-strip").getByRole("button", { name: /합성 자료구조/ }).waitFor();
    const oldCookie = (await context.cookies(origin)).find(c => c.name === "__Host-lms-session");
    check(`${width}: student 1 is signed in and both tabs show their courses`, !!oldCookie);
    await page.evaluate(() => { location.hash = "#settings"; });
    await shot(page, "before");

    // 로그아웃 with the keyboard
    const signOut = panel(page).getByRole("group", { name: "로그아웃" }).getByRole("button", { name: "로그아웃", exact: true });
    await signOut.waitFor();
    await signOut.focus(); await signOut.scrollIntoViewIfNeeded(); await shot(page, "sign-out-focused");
    await Promise.all([page.waitForURL(origin + "/"), page.keyboard.press("Enter")]);
    await page.locator("#lms-onboarding:not([hidden])").waitFor();
    await shot(page, "after");
    check(`${width}: the next visitor lands on the first-run stage`, await page.locator("#lms-onboarding:not([hidden])").count() === 1);
    check(`${width}: the session cookie is gone from the browser`, !(await context.cookies(origin)).some(c => c.name === "__Host-lms-session"));
    const replay = await gateway.fetch(new Request(COLLECTION_ORIGIN + "/api/student/connection",
      { headers: { cookie: `${oldCookie.name}=${oldCookie.value}` } }), fixture.env);
    check(`${width}: the server refuses the old session when it is replayed`, (await replay.json()).state === "unconnected");
    const stored = await page.evaluate(() => [...Object.entries(localStorage), ...Object.entries(sessionStorage)].map(([k, v]) => k + "=" + v).join("\n"));
    check(`${width}: no stored key holds student 1's data`, !STUDENT_DATA.test(stored) && !/synthetic-student/.test(stored));
    check(`${width}: this tab shows nothing of student 1`, !STUDENT_DATA.test(await text(page)));

    // Back and reload
    await page.goBack().catch(() => undefined);
    await page.waitForLoadState("load"); await page.waitForTimeout(1200);
    const how = await page.evaluate(() => performance.getEntriesByType("navigation")[0]?.type ?? "unknown");
    check(`${width}: Back shows nothing of student 1 (${how})`, !STUDENT_DATA.test(await text(page)), page.url().replace(origin, ""));
    await page.reload(); await page.waitForTimeout(800);
    check(`${width}: reload shows nothing of student 1`, !STUDENT_DATA.test(await text(page)));

    // the second tab follows
    await other.bringToFront();
    await other.waitForFunction(re => !new RegExp(re).test(document.body.innerText), STUDENT_DATA.source, { timeout: 8000 }).catch(() => undefined);
    check(`${width}: the second tab dropped student 1's data`, !STUDENT_DATA.test(await text(other)));

    // a second student on the same browser
    await page.goto(origin + "/?ui=c&onboarding=0#settings");
    await connect(page, "synthetic-student-2");
    await page.evaluate(() => { location.hash = "#today"; }); await page.waitForTimeout(1200);
    await shot(page, "second-student");
    check(`${width}: a second student sees nothing of the first`, !STUDENT_DATA.test(await text(page)));

    const secret = oldCookie.value;
    check(`${width}: no cookie value in any URL or console line`, !seen.urls.some(u => u.includes(secret)) && !seen.console.some(c => c.includes(secret)));
    await context.close(); server.close(); fixture.close();
  }
} finally { await browser.close(); }
console.log(failed ? `\n${failed} check(s) failed · ${out}` : `\nall checks passed · ${out}`);
process.exit(failed ? 1 : 0);
