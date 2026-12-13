// DP04.4 · Option C styles the shared live surfaces (inbox read, lecture comparisons, board tray, board quiz dialog,
// course lectures panel) in its own language, at 1440 / 390 / 360 and in dark, and keyboard can operate them.
// Built app -> actual gateway -> persisted synthetic collection + saved lecture comparison; nothing leaves the process.
// Run after `node apps/web/build.mjs` with: node --import tsx tests/c-live-surfaces-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { studentLectureNoticesFixture, DATE } from "./student-lecture-notices-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html), origin = "https://fixture.invalid";
const originalFetch = globalThis.fetch;
let outbound = 0;
globalThis.fetch = async () => { outbound++; throw new Error("external network forbidden"); };
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
const shots = process.env.LMS_SHOTS;

/** Computed facts the C stylesheet decides; the core defaults (live/inbox.ts studentInboxCss) differ on each. */
const facts = () => {
  const one = sel => document.querySelector(sel), cs = el => el ? getComputedStyle(el) : null;
  const host = one("#v-today.on .lms-inbox-read, #v-board.on .lms-inbox-read"), scope = host ?? document;
  const entry = cs(scope.querySelector(".lms-inbox-entry:not(.lms-lecture-candidate)"));
  const cand = cs(scope.querySelector(".lms-lecture-candidate")), quote = cs(scope.querySelector(".lms-lecture-quote"));
  const tab = cs(scope.querySelector('[role=tab][aria-selected="true"]')), btn = scope.querySelector(".lms-btn");
  const hangul = [...scope.querySelectorAll("*")].filter(el => el.checkVisibility?.() && [...el.childNodes].some(n => n.nodeType === 3 && /[가-힣]/.test(n.textContent)))
    .map(el => parseFloat(getComputedStyle(el).fontSize));
  return { entryRadius: entry && parseFloat(entry.borderTopLeftRadius), entryBg: entry?.backgroundColor, candRadius: cand && parseFloat(cand.borderTopLeftRadius),
    candStyle: cand?.borderTopStyle, quoteLeft: quote && parseFloat(quote.borderLeftWidth), tabDecoration: tab?.textDecorationLine, tabBg: tab?.backgroundColor,
    btnHeight: btn ? btn.getBoundingClientRect().height : null, minHangul: Math.min(...hangul), lineHeight: entry && parseFloat(entry.lineHeight) / parseFloat(entry.fontSize),
    hscroll: document.documentElement.scrollWidth > innerWidth };
};
const lum = rgb => { const [r, g, b] = (rgb.match(/\d+(\.\d+)?/g) ?? []).map(Number); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };

try {
  const f = await studentLectureNoticesFixture({ notices: 2 });
  for (const [width, height, theme] of [[1440, 900, "light"], [390, 844, "light"], [360, 740, "light"], [1440, 900, "dark"]]) {
    const agentOk = width === 390 || theme === "dark";
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", serviceWorkers: "block" });
    await context.addCookies([{ name: "__Host-lms-session", value: "q".repeat(43), url: origin, secure: true, httpOnly: true, sameSite: "Strict" }]);
    const errors = [];
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) { outbound++; return route.abort(); }
      // the agent's readiness comes from the task list; half the runs see a ready agent, half an unavailable one
      if (agentOk && url.pathname === "/api/student/tasks") return route.fulfill({ json: { generationReady: true, tasks: [] } });
      const response = await app.fetch(new Request(url, { method: request.method(), headers: await request.allHeaders(), body: request.postData() }), f.env);
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    });
    const page = await context.newPage(); page.setDefaultTimeout(10_000);
    page.on("pageerror", error => errors.push(error.message));
    const tag = `${width}${theme === "dark" ? "-dark" : ""}`;
    await page.goto(origin + `/?ui=c&onboarding=0${theme === "dark" ? "&theme=dark" : ""}#today`);
    const inbox = page.locator("#v-today .lms-inbox-read");
    await inbox.locator(".lms-inbox-entry").first().waitFor();
    // the matched lecture comparison sits in 전체 beside the notices
    await inbox.locator(".lms-lecture-candidate").getByText(DATE, { exact: true }).waitFor();
    let got = await page.evaluate(facts);
    assert.ok(got.candRadius >= 8, `${tag}: lecture candidate is a C pane (radius ${got.candRadius})`);
    assert.equal(got.candStyle, "dashed", `${tag}: a lecture candidate keeps its dashed 'not confirmed' edge`);
    assert.ok(got.quoteLeft >= 2, `${tag}: the transcript quote carries C's evidence rule`);
    assert.equal(got.tabDecoration, "none", `${tag}: the selected tab is a C segmented key, not an underline`);
    assert.notEqual(got.tabBg, "rgba(0, 0, 0, 0)", `${tag}: the selected tab is filled`);
    // keyboard: focus shows a ring, Enter switches the filter and keeps focus on the chosen tab
    const tabKeys = async scope => {
      await page.locator(scope).getByRole("tab", { name: "영상", exact: true }).focus();
      const ring = await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle !== "none" && s.outlineWidth !== "0px" || s.boxShadow !== "none"; });
      assert.equal(ring, true, `${tag}: a focused inbox tab in ${scope} shows a visible focus ring`);
      await page.keyboard.press("Enter");
      await page.locator(scope).locator('[role=tab][aria-selected="true"]', { hasText: "영상" }).waitFor();
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), "영상", `${tag}: focus stays on the chosen tab`);
      await page.keyboard.press("Shift+Tab").catch(() => {});
      await page.locator(scope).getByRole("tab", { name: "전체", exact: true }).focus();
      await page.keyboard.press("Enter");
      await page.locator(scope).locator(".lms-inbox-entry:not(.lms-lecture-candidate)").first().waitFor();
    };
    await tabKeys("#v-today .lms-inbox-read");
    got = await page.evaluate(facts);
    assert.ok(got.entryRadius >= 8, `${tag}: an inbox entry is a white bevelled pane (radius ${got.entryRadius})`);
    assert.ok(theme === "dark" ? lum(got.entryBg) < 0.3 : lum(got.entryBg) > 0.9, `${tag}: entry pane follows the theme (${got.entryBg})`);
    assert.ok(got.btnHeight >= 36, `${tag}: the 본문 열기 key is a ≥36px target (${got.btnHeight})`);
    assert.ok(got.minHangul >= 12, `${tag}: no Hangul under 12px in the inbox (${got.minHangul})`);
    assert.ok(got.lineHeight >= 1.4, `${tag}: Korean reads with a comfortable line-height (${got.lineHeight})`);
    assert.equal(got.hscroll, false, `${tag}: today has no horizontal scroll`);
    if (shots) await page.screenshot({ path: `${shots}/c-live-today-${tag}.png`, fullPage: false });

    // board: the tray is the same live read in C's look, and keyboard reaches its tabs and the quiz
    await page.evaluate(() => { location.hash = "#board"; });
    const tray = page.locator("#c-tray-list .lms-inbox-read");
    if (width <= 760) {
      // phones: the tray opens from its tab as a sheet; Escape closes it and focus returns to the tab
      const tab = page.locator("#c-tray-open");
      await tab.focus();
      await page.keyboard.press("Enter");
      await page.locator("#c-wb-tray.sheet").waitFor();
      assert.equal(await page.evaluate(() => document.activeElement?.id), "c-tray-x", `${tag}: opening the sheet focuses its close key`);
      assert.equal(await tab.getAttribute("aria-expanded"), "true");
    }
    await tray.locator(".lms-inbox-entry").first().waitFor();
    got = await page.evaluate(facts);
    assert.ok(got.entryRadius >= 8, `${tag}: tray entries are C panes`);
    assert.ok(got.minHangul >= 12, `${tag}: no Hangul under 12px in the tray (${got.minHangul})`);
    assert.notEqual(await page.locator("#c-tray-cap").textContent(), "오늘", `${tag}: the live tray names its read, not the preview's 오늘`);
    await tabKeys("#c-tray-list .lms-inbox-read");
    if (shots) await page.screenshot({ path: `${shots}/c-live-board-tray-${tag}.png` });
    if (width <= 760) {
      await page.keyboard.press("Escape");
      await page.locator("#c-wb-tray.sheet").waitFor({ state: "detached" });
      assert.equal(await page.evaluate(() => document.activeElement?.id), "c-tray-open", `${tag}: closing the sheet returns focus to its tab`);
    }
    // the header key follows vm.availability.agent: the real note quiz when ready, the agent's reason when not
    const key = page.locator("#c-wb-tidy");
    assert.equal(await page.locator("#v-board .wb-tools [data-live-quiz], #c-wb-ask").count(), 0, `${tag}: the dock carries tools only, no duplicate agent keys`);
    await key.focus();
    if (!agentOk) {
      assert.equal(await key.getAttribute("aria-disabled"), "true");
      // the toast says core's reason verbatim (the key's description carries the same words), and since DP04.5 (#939) a
      // served route that is not ready is never called 연결 전 — not in the reason, not in the toast's chip
      const reason = (await page.locator("#c-wb-agent-why").textContent())?.trim() ?? "";
      assert.ok(reason.length > 0, `${tag}: the disabled key describes core's reason`);
      await page.keyboard.press("Enter");
      const toast = page.locator(".toast", { hasText: reason }).first();
      await toast.waitFor();
      assert.doesNotMatch(await toast.innerText(), /연결 전/, `${tag}: an unavailable agent's toast does not say 연결 전 for a served route`);
      assert.equal(await page.getByRole("dialog", { name: "강의 노트로 보드 퀴즈 만들기" }).count(), 0, `${tag}: no quiz dialog while the agent is unavailable`);
      await page.keyboard.press("Control+Enter");
      assert.equal(await page.locator(".toast", { hasText: "보드 정리" }).count(), 0, `${tag}: an unavailable agent never claims a board route`);
      console.log(`PASS c board agent ${tag}: unavailable agent → aria-disabled key, reason toast, no dialog`);
      // the dialog's own look is still checked below: open it the way a ready agent would
      await page.evaluate(() => { const t = document.querySelector("#c-wb-tidy"); t?.setAttribute("data-live-quiz", ""); t?.removeAttribute("aria-disabled"); });
      await key.focus();
    } else {
      assert.equal(await key.getAttribute("aria-disabled"), null, `${tag}: a ready agent leaves the key enabled`);
      assert.equal(await key.getAttribute("data-live-quiz"), "", `${tag}: a ready agent makes the key the note quiz`);
    }
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "강의 노트로 보드 퀴즈 만들기" });
    await dialog.waitFor();
    const dlg = await dialog.evaluate(el => { const s = getComputedStyle(el), r = el.getBoundingClientRect(); return { radius: parseFloat(s.borderTopLeftRadius), left: r.left, right: r.right, font: s.fontFamily }; });
    assert.ok(dlg.radius >= 12, `${tag}: the quiz dialog is a C pane (radius ${dlg.radius})`);
    assert.ok(dlg.left >= 0 && dlg.right <= width, `${tag}: the quiz dialog fits the screen`);
    if (shots) await page.screenshot({ path: `${shots}/c-live-board-quiz-${tag}.png` });
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${tag}: board has no horizontal scroll`);
    if (shots) await page.screenshot({ path: `${shots}/c-live-board-${tag}.png` });

    // courses: the shared lectures panel sits in a C pane
    await page.evaluate(() => { location.hash = "#courses"; });
    const panel = page.getByRole("region", { name: "저장된 강의 자료", exact: true });
    await panel.waitFor();
    const pane = await panel.evaluate(el => { const s = getComputedStyle(el); return { radius: parseFloat(s.borderTopLeftRadius), bg: s.backgroundColor }; });
    assert.ok(pane.radius >= 12, `${tag}: the lectures panel is a C pane (radius ${pane.radius})`);
    assert.notEqual(pane.bg, "rgba(0, 0, 0, 0)", `${tag}: the lectures panel has a pane background`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${tag}: courses has no horizontal scroll`);
    assert.deepEqual(errors, []);
    console.log(`PASS c live surfaces ${tag}: inbox, lecture comparison, tray, quiz dialog and lectures panel in C's look; keyboard operates tabs and quiz`);
    await context.close();
  }
  assert.equal(outbound, 0);
} finally { await browser.close(); globalThis.fetch = originalFetch; }
