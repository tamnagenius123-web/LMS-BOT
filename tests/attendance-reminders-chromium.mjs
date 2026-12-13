// U33a: option C's 출석·마감 알림 pane on the live 오늘, over the built live app (DP04.8's mountLiveApp, the `full`
// scenario) with this test's own stateful reminder route. At 1440 and 390: no window set says no reminder is scheduled;
// a window set by keyboard alone schedules rows; an unconfirmed attendance row names its status as not confirmed; rows
// are recorded as shown; 확인했어요 by keyboard records the acknowledgment; the DP04.27 expired state keeps window edits;
// U64: after the deadline moves, the route lists only the new reminder, and the pane shows the new date, not the old one.
//   node apps/web/build.mjs && node --import tsx tests/attendance-reminders-chromium.mjs
// Synthetic data only; nothing leaves the page's origin.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { FULL_COURSES } from "../apps/web/scripts/check-scenarios.mjs";
import { mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://attendance-reminders.invalid";
const [A] = FULL_COURSES;
const NOW = new Date("2026-09-15T00:40:00Z");
const ref = id => ({ tenantId: "fixture", artifactId: id, revisionId: "1" });
const reminder = (key, kind, attendanceState, dueAt = "2026-09-16T18:00:00+09:00", opensAt = "2026-09-15T18:00:00+09:00") => ({ key, kind,
  eventKey: key, courseKey: A.id, itemId: "item", leadMinutes: 1440, dueAt, dueTimeStated: true, opensAt, attendanceState, source: ref("notice"),
  attendanceEvidence: null });

async function open(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, serviceWorkers: "block" });
  await mountLiveApp(context, { html, origin });
  const state = { windows: [], receipts: [], commands: [], expire: new Set() };
  await context.route("**/api/student/attendance-reminders", async route => {
    const command = JSON.parse(route.request().postData() ?? "{}");
    state.commands.push(command);
    if (state.expire.has(command.action)) return route.fulfill({ status: 401, json: null });
    if (command.action === "set-windows") { state.windows = command.windows; return route.fulfill({ json: { setting: { windows: state.windows, updatedAt: "x" } } }); }
    if (command.action === "list") {
      if (state.windows.length && !state.receipts.length) state.receipts = [
        { reminder: reminder("deadline:hw:1440", "deadline", null), emittedAt: "x", shownAt: null, acknowledgedAt: null },
        { reminder: reminder("attendance:lec:1440", "attendance", "unconfirmed"), emittedAt: "x", shownAt: null, acknowledgedAt: null }];
      return route.fulfill({ json: { setting: { windows: state.windows, updatedAt: null }, receipts: state.receipts } });
    }
    const receipt = state.receipts.find(r => r.reminder.key === command.key);
    if (!receipt) return route.fulfill({ status: 404, json: null });
    receipt.shownAt ??= "t-shown";
    if (command.action === "acknowledge") receipt.acknowledgedAt ??= "t-ack";
    return route.fulfill({ json: receipt });
  });
  const page = await context.newPage(), errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.clock.setFixedTime(NOW);
  await page.goto(origin + "/?onboarding=0#today");
  const pane = page.getByRole("region", { name: "출석·마감 알림" });
  await pane.waitFor();
  return { context, page, pane, state, errors };
}

const browser = await chromium.launch({ headless: true });
try {
  for (const width of [1440, 390]) {
    const s = await open(browser, width);
    await s.pane.getByText("알림 시간을 정하지 않아 예약된 알림이 없어요.", { exact: false }).waitFor();
    assert.match(await s.pane.innerText(), /알림만 보여 줘요 · 출석 처리는 하지 않아요/);

    // Keyboard only: kind, hours, 추가, 저장.
    await s.pane.getByLabel("종류").focus();
    await s.page.keyboard.press("Tab");
    await s.page.keyboard.type("24");
    await s.page.keyboard.press("Tab");
    await s.page.keyboard.press("Enter");
    await s.pane.getByText("추가했어요. 저장을 눌러야 적용돼요.").waitFor();
    assert.equal(await s.page.evaluate(() => document.activeElement?.textContent), "저장", "focus moves to 저장");
    await s.page.keyboard.press("Enter");
    await s.pane.getByText("알림 시간을 저장했어요.").waitFor();
    assert.deepEqual(s.state.windows, [{ kind: "deadline", leadMinutes: 1440 }]);
    const rows = s.pane.getByRole("list", { name: "알림", exact: true }).locator("li");
    await rows.first().waitFor();
    const texts = await rows.allInnerTexts();
    assert.equal(texts.length, 2);
    assert.match(texts[0], new RegExp(`마감 알림 · ${A.name} · 9/16\\(수\\) 18:00 마감 · 1일 전 알림`));
    assert.match(texts[1], /출석 알림 · 출석 미확인 \(출석 표시를 확인하지 못했어요\)/);
    assert.doesNotMatch(await s.pane.innerText(), /출석했|출석 완료|출석 처리했/);
    await s.page.waitForFunction(() => true);
    await s.page.waitForTimeout(200);
    assert.deepEqual(s.state.commands.filter(c => c.action === "shown").map(c => c.key).sort(), ["attendance:lec:1440", "deadline:hw:1440"]);

    // 확인했어요 by keyboard records the acknowledgment.
    await s.pane.getByRole("button", { name: "확인했어요" }).first().focus();
    await s.page.keyboard.press("Enter");
    await s.pane.getByText("확인함").waitFor();
    assert.equal(s.state.receipts[0].acknowledgedAt, "t-ack");

    // DP04.27: an expired session shows the shared block; the edited windows stay for the same button.
    s.state.expire.add("acknowledge"); s.state.expire.add("set-windows");
    await s.pane.getByRole("button", { name: "확인했어요" }).click();
    await s.pane.getByText("로그인이 만료되었어요", { exact: false }).waitFor();
    assert.equal(await s.pane.getByRole("button", { name: "다시 로그인" }).count(), 1);
    await s.pane.getByLabel("몇 시간 전").fill("2");
    await s.pane.getByLabel("종류").selectOption("attendance");
    await s.pane.getByRole("button", { name: "추가" }).click();
    await s.pane.getByRole("button", { name: "저장" }).click();
    await s.page.waitForTimeout(200);
    assert.match(await s.pane.getByRole("list", { name: "알림 시간" }).innerText(), /출석 2시간 전/, "the edit survives the expiry");
    s.state.expire.clear();
    await s.pane.getByRole("button", { name: "저장" }).click();
    await s.pane.getByText("알림 시간을 저장했어요.").waitFor();
    assert.deepEqual(s.state.windows, [{ kind: "deadline", leadMinutes: 1440 }, { kind: "attendance", leadMinutes: 120 }]);

    // U64: the professor moves the deadline. The route lists only the reminder for the new time (the acknowledged one
    // for 9/16 is superseded); after a reload the pane shows 9/17 09:00 with its own 확인했어요, and nothing for 9/16.
    const movedKey = "deadline:hw:1440@2026-09-17T09:00:00+09:00";
    s.state.receipts = [{ reminder: reminder(movedKey, "deadline", null, "2026-09-17T09:00:00+09:00", "2026-09-16T09:00:00+09:00"),
      emittedAt: "x", shownAt: null, acknowledgedAt: null }];
    await s.page.reload();
    await s.pane.waitFor();
    await rows.first().waitFor();
    const moved = await rows.allInnerTexts();
    assert.equal(moved.length, 1, moved.join(" | "));
    assert.match(moved[0], new RegExp(`마감 알림 · ${A.name} · 9/17\\(목\\) 09:00 마감 · 1일 전 알림`));
    assert.doesNotMatch(await s.pane.innerText(), /9\/16|확인함/);
    await s.pane.getByRole("button", { name: "확인했어요" }).waitFor();
    await s.page.waitForTimeout(200);
    assert.ok(s.state.commands.some(c => c.action === "shown" && c.key === movedKey), "the moved reminder is recorded as shown");

    assert.ok(s.state.commands.every(c => ["list", "set-windows", "shown", "acknowledge"].includes(c.action)), "no other action is ever sent");
    assert.deepEqual(s.errors, []);
    assert.ok(await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no horizontal scroll at ${width}`);
    if (process.env.REMINDER_SHOTS) await s.pane.screenshot({ path: `${process.env.REMINDER_SHOTS}/reminders-${width}.png` });
    await s.context.close();
    console.log(`ok ${width}`);
  }
  console.log("PASS attendance reminders: none set, keyboard window, rows, unconfirmed wording, shown, acknowledge, expired keeps edits, moved deadline shows only its new date, at 1440 and 390.");
} finally { await browser.close(); }
