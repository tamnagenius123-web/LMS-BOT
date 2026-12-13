// U110: 원문 보기 and its assignment draft survive leaving the tab (the student opens the LMS original in a new tab to
// check or submit) and come back masked until the same account is confirmed. At 1440 and 390, built app, synthetic only:
//   node apps/web/build.mjs && node tests/u110-source-across-hide-chromium.mjs
// - same account on return: the dialog and the shown draft are intact, masked until the connection read confirms it
// - a different account on return: the dialog closes and its content is never revealed, not even for a frame
// - signed out on return, or pagehide: it closes as before, unrevealed
// - offline on return: it stays masked with the offline sentence, and is revealed once back online and confirmed
// Headless Chromium does not hide a tab that loses the foreground, so the hide uses the repo's pattern
// (document.hidden + visibilitychange), as in tests/c-session-lifecycle-chromium.mjs.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://u110-source-across-hide.invalid";
const BODY = "실험 결과를 두 문장으로 정리해 제출하세요. 마감은 금요일입니다.", QUOTE = "실험 결과를 두 문장으로 정리";
const DRAFT_TEXT = "합성 초안: 실험 결과는 두 문장으로 정리했습니다.";
const view = loginId => ({ state: "connected", loginId, credential: "sealed", verification: { status: "verified", reason: null },
  collection: { status: "committed", reason: null }, updatedAt: null });
const hex = c => c.repeat(64);

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
async function open(width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
  const net = await mountLiveApp(context, { html, origin });
  // the connection answer can be held, and names whichever account the test says the cookie now belongs to
  const conn = { account: "test-student", hold: null };
  await context.route(origin + "/api/student/connection", async route => {
    if (conn.hold) await conn.hold;
    if (conn.account === null) return route.fulfill({ status: 401, json: { status: "sign_in_required" } });
    return route.fulfill({ json: view(conn.account) });
  });
  await context.route(origin + "/api/student/course-notices", route => {
    const b = route.request().postDataJSON();
    if (b?.action !== "read") return route.fallback();
    return route.fulfill({ json: { title: "합성 과제", body: BODY, sourceUrl: "https://school.synthetic.invalid/assignment-2" } });
  });
  await context.route(origin + "/api/student/assignment-drafts", route => {
    const { assignment } = route.request().postDataJSON(), start = BODY.indexOf(QUOTE);
    return route.fulfill({ json: { draftHash: hex("a"), draft: { artifactId: "assignment-draft/" + hex("a"), revisionId: hex("b") },
      title: "합성 초안", body: DRAFT_TEXT, evidence: [{ sourceRef: assignment, start, end: start + QUOTE.length, text: QUOTE }] } });
  });
  const page = await context.newPage(); page.setDefaultTimeout(8000);
  const errors = []; page.on("pageerror", e => errors.push(String(e)));
  await page.goto(origin + "/?onboarding=0#today");
  await page.locator('[data-student-inbox-source*="test-assignment-a2"]').first().click();
  const dialog = page.getByRole("dialog", { name: "원문 보기" });
  await dialog.locator(".lms-source__text").filter({ hasText: QUOTE }).waitFor();
  await dialog.getByRole("button", { name: "과제 원문을 내 모델에 보내 초안 만들기" }).click();
  await dialog.getByText(DRAFT_TEXT).waitFor();
  // every unmasking of the open dialog is recorded, so "never revealed" is checked frame by frame, not by polling
  await page.evaluate(() => {
    const d = document.querySelector("#lms-source-dialog");
    window.__revealed = 0;
    new MutationObserver(() => { if (d.open && !d.hasAttribute("data-held")) window.__revealed++; })
      .observe(d, { attributes: true, attributeFilter: ["data-held", "open"] });
  });
  const setVisible = v => page.evaluate(v => {
    Object.defineProperty(document, "hidden", { value: !v, configurable: true });
    Object.defineProperty(document, "visibilityState", { value: v ? "visible" : "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, v);
  let release = () => {};
  const holdConnection = () => { conn.hold = new Promise(r => { release = () => { conn.hold = null; r(); }; }); };
  /** The dialog is open, its content is not shown and a status sentence says why. */
  const masked = async label => {
    assert.ok(await dialog.isVisible(), `${label}: 원문 보기 stays open`);
    assert.equal(await dialog.locator(".lms-source__text").isVisible(), false, `${label}: the original is not shown`);
    assert.equal(await dialog.getByText(DRAFT_TEXT).isVisible(), false, `${label}: the draft is not shown`);
    return (await dialog.locator("[data-source-held]").innerText()).trim();
  };
  return { context, net, page, dialog, conn, errors, setVisible, holdConnection, release: () => release(), masked,
    revealed: () => page.evaluate(() => window.__revealed) };
}

const results = [];
async function check(name, run) {
  try { await run(); results.push([name, true]); console.log("PASS " + name); }
  catch (e) { results.push([name, false]); console.log("FAIL " + name + " — " + String(e.message).split("\n")[0].slice(0, 220)); }
}
try {
  for (const width of [1440, 390]) {
    await check(`${width} same account: 원문 보기 and the draft come back after the account is confirmed`, async () => {
      const t = await open(width);
      try {
        await t.setVisible(false);
        await t.page.waitForTimeout(300);
        await t.masked("while away");
        t.holdConnection();
        await t.setVisible(true);
        await t.page.waitForTimeout(500);
        const said = await t.masked("back, account not yet confirmed");
        assert.match(said, /확인/, "the mask says the account is being checked");
        t.release();
        await t.dialog.getByText(DRAFT_TEXT).waitFor();
        assert.ok(await t.dialog.locator(".lms-source__text").filter({ hasText: QUOTE }).isVisible(), "the original is shown again");
        assert.equal(await t.dialog.locator("[data-source-held]").count() && await t.dialog.locator("[data-source-held]").isVisible(), false);
        assert.ok(await t.dialog.getByRole("button", { name: "내 강의 노트로 저장" }).isEnabled(), "the draft can still be saved");
        assert.deepEqual(t.errors, []);
      } finally { await t.context.close(); }
    });
    await check(`${width} another account: 원문 보기 closes and is never revealed`, async () => {
      const t = await open(width);
      try {
        await t.setVisible(false);
        await t.page.waitForTimeout(300);
        await t.masked("while away");
        t.conn.account = "other-student";
        t.holdConnection();
        await t.setVisible(true);
        await t.page.waitForTimeout(500);
        await t.masked("back, account not yet confirmed");
        t.release();
        await t.dialog.waitFor({ state: "hidden" });
        assert.equal(await t.revealed(), 0, "the old account's content was never shown to the new one");
        assert.equal(await t.page.getByText(DRAFT_TEXT).count(), 0, "the draft is gone");
        assert.deepEqual(t.errors, []);
      } finally { await t.context.close(); }
    });
    await check(`${width} signed out on return: 원문 보기 closes and is never revealed`, async () => {
      const t = await open(width);
      try {
        await t.setVisible(false);
        await t.page.waitForTimeout(300);
        t.conn.account = null;
        await t.setVisible(true);
        await t.dialog.waitFor({ state: "hidden" });
        assert.equal(await t.revealed(), 0);
        assert.deepEqual(t.errors, []);
      } finally { await t.context.close(); }
    });
    await check(`${width} pagehide after the hide: 원문 보기 closes as before`, async () => {
      const t = await open(width);
      try {
        await t.setVisible(false);
        await t.page.waitForTimeout(300);
        await t.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
        await t.dialog.waitFor({ state: "hidden" });
        await t.setVisible(true);
        await t.page.waitForTimeout(800);
        assert.equal(await t.dialog.isVisible(), false, "not reopened");
        assert.equal(await t.revealed(), 0);
      } finally { await t.context.close(); }
    });
    await check(`${width} offline on return: stays masked, then revealed once online and confirmed`, async () => {
      const t = await open(width);
      try {
        await t.setVisible(false);
        await t.page.waitForTimeout(300);
        await t.context.setOffline(true);
        await t.setVisible(true);
        await t.page.waitForTimeout(800);
        const said = await t.masked("back offline");
        assert.match(said, /오프라인/, "the mask says it is offline");
        assert.equal(await t.revealed(), 0);
        await t.context.setOffline(false);
        await t.dialog.getByText(DRAFT_TEXT).waitFor({ timeout: 10_000 });
        assert.deepEqual(t.errors, []);
      } finally { await t.context.close(); }
    });
  }
  const failed = results.filter(([, ok]) => !ok);
  assert.deepEqual(failed, [], failed.map(([name]) => name).join(", "));
  console.log("PASS: 원문 보기 and its draft survive leaving the tab, masked until the same account is confirmed; another account closes them unrevealed; offline stays masked (1440, 390).");
} finally { await browser.close(); }
