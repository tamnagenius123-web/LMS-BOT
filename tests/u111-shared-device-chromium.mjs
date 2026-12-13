// U111: a shared computer never shows one student's work to the next (not in CI: needs Playwright + Chromium).
//   node apps/web/build.mjs && node --import tsx tests/u111-shared-device-chromium.mjs
//
// One browser profile, two synthetic students, over the built app and the real gateway (studentCollectionFixture;
// every outside request is aborted). Student A walks the first-run stage while signed out and skips it, signs in, and
// sticks a 보드 sticky. A's session then ends without 로그아웃, either by expiry (the cookie is gone) or by 연결 해제.
// Then, on the same profile:
// - the signed-out page shows the first-run stage again (A's record is not the next student's);
// - student B signs in and the 보드 shows none of A's sticky, and a reload changes nothing;
// - A signs in again and gets the sticky back (set aside, not lost);
// - no browser storage key or value holds either login id.
// Each pathway runs at 1440 and 390.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { studentCollectionFixture, COLLECTION_ORIGIN as origin } from "./student-collection-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html);
const A = "synthetic-shared-a", B = "synthetic-shared-b", NOTE = "A의 합성 메모 U111";
const originalFetch = globalThis.fetch;
let outbound = 0, failed = 0;
globalThis.fetch = async () => { outbound++; throw new Error("external network forbidden"); };
const check = (label, ok, detail = "") => { console.log(`${ok ? " ok " : "FAIL"} ${label}${ok || !detail ? "" : "  — " + detail}`); if (!ok) failed++; };
const fixture = studentCollectionFixture();
const signIn = async loginId => {
  const cookie = await fixture.connect(undefined, loginId);
  return { name: cookie.slice(0, cookie.indexOf("=")), value: cookie.slice(cookie.indexOf("=") + 1), url: origin, secure: true, httpOnly: true, sameSite: "Strict" };
};
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
try {
  for (const pathway of ["expiry", "disconnect"]) for (const width of [1440, 390]) {
    const run = `${pathway}-${width}`;
    const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      const response = await app.fetch(new Request(url, { method: request.method(), headers: await request.allHeaders(),
        body: request.postDataBuffer() ?? undefined }), fixture.env);
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
    });
    const page = await context.newPage(); page.setDefaultTimeout(15_000);
    const errors = []; page.on("pageerror", e => errors.push(e.message.slice(0, 200)));
    const stage = page.locator("#lms-onboarding:not([hidden])");
    const stickies = () => page.locator(".wb-item.sticky .t-sticky").allTextContents();
    const toBoard = async () => { // a full load, as after a sign-in (a hash-only goto would keep the page)
      await page.goto("about:blank"); await page.goto(origin + "/?ui=c#board");
      await page.locator("#c-wb-empty, .wb-item").first().waitFor({ state: "attached" });
      await page.waitForFunction(() => document.documentElement.dataset.source === "live");
    };

    // A, signed out, meets the first-run stage and skips it; then signs in and sticks a note on the board
    await page.goto(origin + "/?ui=c");
    await stage.waitFor();
    await page.locator("#lms-onboarding [data-command='skip']").first().click();
    await page.waitForFunction(() => !document.documentElement.dataset.lmsOnb);
    await context.addCookies([await signIn(A)]);
    await toBoard();
    await page.locator("[data-wb-sticky]").click();
    const sticky = page.locator(".wb-item.sticky .t-sticky").last();
    await sticky.dblclick(); await page.keyboard.type(NOTE);
    await sticky.evaluate(el => el.blur()); // focusout writes the text at once
    await page.waitForFunction(note => Object.keys(localStorage).some(k => (localStorage.getItem(k) ?? "").includes(note)), NOTE);
    check(`${run}: A's sticky is on A's board`, (await stickies()).includes(NOTE));

    // A's session ends without 로그아웃
    if (pathway === "expiry") await context.clearCookies();
    else {
      await page.goto(origin + "/?ui=c&onboarding=0#settings");
      const closed = page.locator("#live-connection").locator("xpath=ancestor::details[not(@open)]/summary");
      while (await closed.count()) await closed.first().click();
      await page.locator("#live-connection").getByRole("button", { name: "연결 해제", exact: true }).click();
      await page.locator("#live-connection").getByRole("button", { name: /계정 연결|연결하기/ }).first().waitFor();
      await context.clearCookies();
    }

    // the next student arrives at a signed-out page: the first-run stage is theirs to see
    await page.goto(origin + "/?ui=c");
    const guide = await stage.waitFor({ timeout: 5_000 }).then(() => true, () => false);
    check(`${run}: the signed-out page shows the first-run stage to the next student`, guide);
    if (guide) { await page.locator("#lms-onboarding [data-command='skip']").first().click(); await page.waitForFunction(() => !document.documentElement.dataset.lmsOnb); }

    // B signs in on the same profile: none of A's board, before or after a reload
    await context.addCookies([await signIn(B)]);
    await toBoard(); await page.waitForTimeout(0);
    check(`${run}: B's board shows none of A's sticky`, !(await stickies()).includes(NOTE), JSON.stringify(await stickies()));
    await page.reload(); await page.locator("#c-wb-empty, .wb-item").first().waitFor({ state: "attached" });
    check(`${run}: and a reload as B still shows none`, !(await stickies()).includes(NOTE), JSON.stringify(await stickies()));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`${run}: no horizontal page scroll on B's board (${overflow})`, overflow <= 0);

    // A comes back: their sticky was set aside, not lost
    await context.clearCookies(); await context.addCookies([await signIn(A)]);
    await toBoard();
    const back = await page.locator(".wb-item.sticky .t-sticky", { hasText: NOTE }).waitFor().then(() => true, () => false);
    check(`${run}: A signs in again and gets the sticky back`, back, JSON.stringify(await stickies()));

    const kept = await page.evaluate(() => [localStorage, sessionStorage].flatMap(s => Object.keys(s).map(k => k + "=" + s.getItem(k))));
    check(`${run}: no storage key or value holds a login id`, !kept.some(entry => entry.includes(A) || entry.includes(B)));
    check(`${run}: no page error`, errors.length === 0, errors.join(" | "));
    await context.close();
  }
} finally { await browser.close(); globalThis.fetch = originalFetch; }
check("nothing left the machine", outbound === 0, String(outbound));
console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
