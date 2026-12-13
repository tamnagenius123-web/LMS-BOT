// DP04.17: option C under heavy and edge-case student data (tests/c-heavy-data-fixture.mjs), every view at 1440 and 390.
// Build first (node apps/web/build.mjs), then: node --import tsx tests/c-heavy-data-chromium.mjs [--views a,b] [--widths 1440,390]
// Rows (a miss fails the run):
//   overflow   no horizontal page scroll
//   clipped    no visible control whose own label is cut off (its text wider than its box) without the full text in a
//              title, aria-label or aria-labelledby the student or assistive technology can reach
//   kst        "today" is the Asia/Seoul day (10월 1일 목), never the UTC day (9월 30일)
//   counts     the timetable says 14 courses; the inbox says as many items as it has
//   pastdue    past-due work is named (D+n · 지난) on Today and in the calendar, not hidden
//   empty      an empty term says so honestly (과목이 없…) and never counts courses
//   bounded    the largest fixture renders within 4 s and 20,000 DOM nodes
//   names      <main> and every visible link or button has a Korean accessible name (the collapsed rail on 보드 too)
//   needs      the 필요해요 pill scrolls to the needs band and moves focus there (also under reduced motion)
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { mountLiveApp, leaked } from "./live-failure-injection.mjs";
import { COURSES, INBOX_COUNT, NOW, TODAY_KST, emptyTerm, heavyData } from "./c-heavy-data-fixture.mjs";

const args = process.argv.slice(2), flag = (n, d) => { const i = args.indexOf("--" + n); return i >= 0 ? args[i + 1] : d; };
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://heavy-data.invalid";
const VIEWS = flag("views", "today,courses,calendar,calendar-month,board,notes,settings").split(",");
const WIDTHS = flag("widths", "1440,390").split(",").map(Number);
const rows = [];
const record = (name, label, ok, detail = "") => { rows.push(ok); if (!ok) console.log(`FAIL [${name}] ${label}${detail ? "  — " + String(detail).slice(0, 300) : ""}`); };

/** Visible controls (and ellipsised labels) whose own text is wider than their box and whose full text is not reachable. */
const clippedProbe = () => {
  const out = [];
  for (const el of document.querySelectorAll("button, a, [role=button], [role=tab], label, .t-cap, h1, h2, h3, h4, span, p, b")) {
    if (!(el instanceof HTMLElement) || !el.checkVisibility?.()) continue;
    const cs = getComputedStyle(el), text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!text || el.children.length > 3) continue;
    const ellipsis = cs.textOverflow === "ellipsis" || cs.webkitLineClamp !== "none" && cs.webkitLineClamp !== "";
    const cut = (el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== "visible") || (cs.webkitLineClamp !== "none" && el.scrollHeight > el.clientHeight + 1);
    if (!cut || !(ellipsis || el.matches("button, a, [role=button], [role=tab]"))) continue;
    const named = [el.title, el.getAttribute("aria-label"), el.closest("[title]")?.getAttribute("title"), el.closest("[aria-label]")?.getAttribute("aria-label"),
      ...(el.getAttribute("aria-labelledby") ?? "").split(" ").map(id => document.getElementById(id)?.textContent ?? "")]
      .some(v => v && v.replace(/\s+/g, " ").includes(text.slice(0, 40)));
    if (!named) out.push(text.slice(0, 60));
  }
  return out;
};

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  for (const width of WIDTHS) for (const fixture of ["heavy", "empty"]) for (const view of fixture === "empty" ? ["today", "courses", "calendar"] : VIEWS) {
    const name = `${fixture}-${view}-${width}`;
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR", timezoneId: "Asia/Seoul" });
    await mountLiveApp(context, { html, origin, answer: fixture === "heavy" ? heavyData() : emptyTerm() });
    const page = await context.newPage(), errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.clock.setFixedTime(NOW);
    const route = view === "calendar-month" ? "calendar" : view;
    const started = Date.now();
    await page.goto(`${origin}/?onboarding=0#${route}`);
    // Settled: the view has painted and no loading sentence is left (bounded rendering is measured to this point).
    await page.waitForFunction(() => document.querySelector("#app")?.textContent?.trim()
      && !/확인하고 있어요|읽고 있어요|불러오는 중/.test(document.body.innerText), undefined, { timeout: 8000 }).catch(() => {});
    const settledMs = Date.now() - started;
    await page.waitForTimeout(1500);
    if (view === "calendar-month") await page.getByRole("button", { name: /^월$/ }).first().click({ timeout: 2000 }).catch(() => {}), await page.waitForTimeout(600);
    if (view === "board") await page.getByRole("button", { name: /^수집함/ }).first().click({ timeout: 1000 }).catch(() => {});
    const text = await page.evaluate(() => document.body.innerText);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    record(name, "overflow: no horizontal page scroll", overflow <= 0, `${overflow}px`);
    const clipped = await page.evaluate(clippedProbe);
    record(name, "clipped: a cut-off label keeps its full text for assistive technology", clipped.length === 0, clipped.slice(0, 4).join(" | "));
    record(name, "no raw error or key on the page", !leaked(text));
    record(name, "no page errors", errors.length === 0, errors.slice(0, 1).join(""));
    const snap = await page.locator("body").ariaSnapshot();
    record(name, "names: <main> is named", /- main "[^"]*[가-힣]/.test(snap), snap.split("\n").find(l => /- main\b/.test(l)) ?? "no main");
    const unnamed = snap.split("\n").filter(l => /^\s*- (link|button)(:|$)/.test(l));
    record(name, "names: every visible link and button is named", unnamed.length === 0, `${unnamed.length} unnamed`);
    if (fixture === "heavy") {
      if (view === "today") {
        record(name, "kst: today is the Seoul day (10월 1일 목), not the UTC day", text.includes(TODAY_KST.label) || text.includes(TODAY_KST.short));
        // The day header is in the 'M월 D일 요일' form; item times like 9/30(수) 23:59 are correct KST times, not a slip.
        record(name, "kst: no UTC 'today' label (9월 30일 수)", !/9월 30일 수/.test(text));
        record(name, "counts: the timetable says 14 courses", /시간표 14과목/.test(text));
        record(name, "counts: the inbox count matches its items", new RegExp(`새 소식 ${INBOX_COUNT}건`).test(text), text.match(/새 소식 \d+건/)?.[0] ?? "none");
        record(name, "pastdue: past-due work is named (D+n or 지난)", /D\+\d|지난|지났/.test(text));
        for (const reduce of [false, true]) {
          await page.emulateMedia({ reducedMotion: reduce ? "reduce" : "no-preference" });
          await page.evaluate(() => { document.activeElement instanceof HTMLElement && document.activeElement.blur(); scrollTo(0, 0); });
          const pill = page.locator(width > 760 ? "#c-need-pill" : "#c-tab-need").first();
          if (width > 760) await pill.click(); else await page.locator("#c-need-pill").evaluate(b => b.click());
          await page.waitForTimeout(900);
          const at = await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
          record(name, `needs: the 필요해요 pill moves focus to the needs band${reduce ? " (reduced motion)" : ""}`, at === "c-needs", String(at));
        }
      }
      if (view === "calendar") record(name, "pastdue: the calendar names past-due work", /D\+\d|지난|지났/.test(text));
      if (view === "courses") record(name, "counts: every course has its card", COURSES.every(c => text.includes(c.name.slice(0, 20))));
      const nodes = await page.evaluate(() => document.getElementsByTagName("*").length);
      record(name, "bounded: renders within 4 s and 20,000 nodes", settledMs < 4000 && nodes < 20000, `${settledMs}ms, ${nodes} nodes`);
    } else {
      record(name, "empty: the empty term is said honestly", /과목이 없|시간표에 과목|시간표가 비어 있어요|시간표 없음|수집된 시간표가 없어요/.test(text), text.split("\n").filter(l => /시간표|과목/.test(l)).slice(0, 3).join(" | "));
      // 0과목 is a measured zero of a read timetable (true); a positive count or a new-item count would be false.
      record(name, "empty: no counted timetable or new items", !/시간표 [1-9]\d*과목|새 소식 [1-9]\d*건/.test(text));
    }
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/heavy-${name}.png`, fullPage: false });
    await context.close();
  }
} finally {
  await browser.close();
}
const failed = rows.filter(ok => !ok).length;
console.log(`${rows.length - failed}/${rows.length} ok · ${failed} failed`);
assert.equal(failed, 0);
