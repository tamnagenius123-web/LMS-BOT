// DP04.48: the board's 다시 확인 (a failed proposal-record read) can be pressed at 1440, 390 and 360, with the 수집함
// tray open and closed: it is the topmost element at its centre, and a real click (never forced) reads the record again.
// The tray's own controls stay reachable. Build first (node apps/web/build.mjs), then:
//   node --import tsx tests/c-board-retry-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://board-retry.invalid";
const rows = [];
const record = (name, ok, detail = "") => { rows.push(ok); if (!ok) console.log(`FAIL ${name}${detail ? "  — " + String(detail).slice(0, 200) : ""}`); };
const topmost = el => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); };
const browser = await chromium.launch({ headless: true });
try {
  for (const width of [1440, 390, 360]) for (const tray of ["closed", "open"]) {
    const name = `${width} tray ${tray}`;
    const context = await browser.newContext({ viewport: { width, height: 800 }, serviceWorkers: "block", locale: "ko-KR" });
    const net = await mountLiveApp(context, { html, origin });
    net.fail(["/api/student/tasks"], "503");
    const page = await context.newPage(); page.setDefaultTimeout(4000);
    await page.goto(`${origin}/?onboarding=0#board`);
    const retry = page.locator("#c-wb-retry");
    await retry.waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    // the desktop tray starts open and the phone sheet closed: set the state this row names
    const isOpen = () => page.evaluate(() => { const t = document.querySelector("#c-wb-tray"); return !!t && t.checkVisibility() && !t.classList.contains("closed"); });
    if ((await isOpen()) !== (tray === "open")) {
      await page.locator(tray === "open" ? "#c-tray-open" : "#c-tray-x").click().catch(() => {});
      await page.waitForTimeout(500);
    }
    record(`${name}: the tray is ${tray}`, (await isOpen()) === (tray === "open"));
    record(`${name}: 다시 확인 is visible`, await retry.isVisible());
    record(`${name}: 다시 확인 is the topmost element at its centre`, await retry.evaluate(topmost).catch(() => false),
      await page.evaluate(() => { const b = document.querySelector("#c-wb-retry")?.getBoundingClientRect(); return b && document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.outerHTML.slice(0, 90); }));
    if (tray === "open") record(`${name}: the tray's own close stays pressable`, await page.locator("#c-tray-x").evaluate(topmost).catch(() => false));
    net.heal();
    const before = net.calls.filter(c => c.endsWith(" /api/student/tasks")).length;
    await retry.click().catch(() => {});
    await page.waitForTimeout(800);
    record(`${name}: a click on 다시 확인 reads the proposal record again`, net.calls.filter(c => c.endsWith(" /api/student/tasks")).length > before);
    await context.close();
  }
} finally { await browser.close(); }
const failed = rows.filter(ok => !ok).length;
console.log(`${rows.length - failed}/${rows.length} ok · ${failed} failed`);
assert.equal(failed, 0);
