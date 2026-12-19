// U33a: option C's 출석·마감 알림 pane on the live 오늘, over the built live app (DP04.8's mountLiveApp, the `full`
// scenario) with this test's own stateful reminder route. At 1440 and 390: no window set says no reminder is scheduled;
// a window set by keyboard alone schedules rows; an unconfirmed attendance row names its status as not confirmed; rows
// are recorded as shown; 확인했어요 by keyboard records the acknowledgment; the DP04.27 expired state keeps window edits;
// U64: after the deadline moves, the route lists only the new reminder, and the pane shows the new date, not the old one.
// U83: with 오늘 left open (page clock installed), a reminder that comes due appears without a reload, read by exactly one
// list at its opening time (the route's nextOpensAt) and never by polling; showing the tab again re-lists once; after
// 확인했어요 by keyboard, focus stays in the same row, or goes to the pane heading when that row is gone.
// U116: two devices on one stateful route that checks each save's base. Device 2's save from the old setting is refused
// (409 changed): its pane shows the stored windows with a sentence and keeps its unsent draft; 저장된 시간으로 바꾸기
// adopts them, and a save on the new base applies. Device 1, untouched since its own save, follows the next read.
// U138: a device clock 7 minutes fast (America/Los_Angeles at 1440) or slow (UTC at 390): the pane waits for the next
// opening by the server's asOf, so it neither re-lists every second nor shows the new reminder 7 minutes late.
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
    if (command.action === "set-windows") {
      if (!("base" in command)) return route.fulfill({ status: 400, json: null });
      state.windows = command.windows; state.version = (state.version ?? 0) + 1;
      return route.fulfill({ json: { setting: { windows: state.windows, updatedAt: `v${state.version}` } } });
    }
    if (command.action === "list") {
      if (state.windows.length && !state.receipts.length) state.receipts = [
        { reminder: reminder("deadline:hw:1440", "deadline", null), emittedAt: "x", shownAt: null, acknowledgedAt: null },
        { reminder: reminder("attendance:lec:1440", "attendance", "unconfirmed"), emittedAt: "x", shownAt: null, acknowledgedAt: null }];
      return route.fulfill({ json: { setting: { windows: state.windows, updatedAt: state.version ? `v${state.version}` : null }, receipts: state.receipts } });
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

/** U83: 오늘 kept open. The route says when the next reminder opens; the test flips `opened` when the clock passes it. */
async function stayOpen(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, serviceWorkers: "block" });
  await mountLiveApp(context, { html, origin });
  const later = reminder("deadline:quiz:1440", "deadline", null, "2026-09-16T10:10:00+09:00", "2026-09-15T10:10:00+09:00");
  const state = { lists: 0, opened: false, drop: false, ackGate: null };
  const receipts = () => [
    ...(state.drop ? [] : [{ reminder: reminder("deadline:hw:1440", "deadline", null), emittedAt: "x", shownAt: "t", acknowledgedAt: null }]),
    ...(state.opened ? [{ reminder: later, emittedAt: "x", shownAt: null, acknowledgedAt: null }] : [])];
  await context.route("**/api/student/attendance-reminders", async route => {
    const command = JSON.parse(route.request().postData() ?? "{}");
    if (command.action === "list") {
      state.lists++;
      return route.fulfill({ json: { setting: { windows: [{ kind: "deadline", leadMinutes: 1440 }], updatedAt: null },
        receipts: receipts(), nextOpensAt: state.opened ? null : later.opensAt } });
    }
    const receipt = receipts().find(r => r.reminder.key === command.key);
    if (command.action === "acknowledge" && state.ackGate) await state.ackGate;
    return route.fulfill({ json: { ...receipt, shownAt: "t", ...(command.action === "acknowledge" && { acknowledgedAt: "t-ack" }) } });
  });
  const page = await context.newPage(), errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.clock.install({ time: NOW }); // 09:40 KST; the quiz reminder opens at 10:10 KST
  await page.goto(origin + "/?onboarding=0#today");
  const pane = page.getByRole("region", { name: "출석·마감 알림" });
  const rows = pane.getByRole("list", { name: "알림", exact: true }).locator("li");
  await rows.first().waitFor();
  assert.equal(await rows.count(), 1);
  const navigations = await page.evaluate(() => performance.getEntriesByType("navigation").length);

  // Switching to another option and back remounts 오늘: the new pane lists once, and the old pane's timer and listeners
  // are gone (every later count below would double if they survived).
  const options = await page.evaluate(() => [...document.querySelectorAll("[data-option]")].map(b => b.dataset.option));
  const other = options.find(o => o !== "c");
  assert.ok(other && options.includes("c"), `option switcher present: ${options}`);
  const choose = id => page.evaluate(id => document.querySelector(`[data-option="${id}"]`).click(), id);
  await choose(other); await choose("c");
  await page.evaluate(() => { location.hash = "#today"; });
  await rows.first().waitFor();
  assert.equal(state.lists, 2, `${width}: the remounted pane lists once (${state.lists})`);

  // Nothing polls before the opening: 29 minutes pass with no list.
  await page.clock.runFor(29 * 60_000);
  assert.equal(state.lists, 2, `${width}: no re-list before the next opening (${state.lists})`);
  // The opening passes: one list, and the new row is on screen without a reload. (The clock stops just past the
  // opening: a fast-forward past a request in flight would also run its 10 s client timeout.)
  state.opened = true;
  await page.clock.runFor(60_000 + 1_500);
  await pane.getByText(/9\/16\(수\) 10:10 마감/).waitFor({ timeout: 5000 });
  assert.equal(state.lists, 3, `${width}: exactly one list at the opening (${state.lists})`);
  assert.equal(await page.evaluate(() => performance.getEntriesByType("navigation").length), navigations, "no reload");
  // With nothing left to open, an hour passes with no list.
  await page.clock.runFor(60 * 60_000);
  assert.equal(state.lists, 3, `${width}: no polling once nothing is scheduled to open (${state.lists})`);

  // Showing the tab again re-lists once.
  const flip = v => page.evaluate(v => { Object.defineProperty(document, "visibilityState", { value: v, configurable: true });
    Object.defineProperty(document, "hidden", { value: v === "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }, v);
  await flip("hidden"); await flip("visible");
  await page.waitForTimeout(300);
  assert.equal(state.lists, 4, `${width}: one list when the tab is shown again (${state.lists})`);

  // 확인했어요 by keyboard: focus stays in the same row.
  const quiz = pane.locator('[data-rm-key="deadline:quiz:1440"]');
  await quiz.getByRole("button", { name: "확인했어요" }).focus();
  await page.keyboard.press("Enter");
  await quiz.getByText("확인함").waitFor();
  assert.equal(await page.evaluate(() => !!document.activeElement?.closest('[data-rm-key="deadline:quiz:1440"]')), true,
    `${width}: focus stays in the acknowledged row, not on <body>`);

  // The row goes away while the acknowledgment is saving (a re-list dropped it): focus goes to the pane heading.
  let release; state.ackGate = new Promise(r => { release = r; });
  const hw = pane.locator('[data-rm-key="deadline:hw:1440"]');
  await flip("hidden"); await page.clock.runFor(31_000);
  await hw.getByRole("button", { name: "확인했어요" }).focus();
  await page.keyboard.press("Enter");
  state.drop = true;
  await flip("visible");
  await hw.waitFor({ state: "detached" });
  release();
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => document.activeElement?.id), "c-rm-h", `${width}: focus moves to the pane heading when the row is gone`);
  assert.deepEqual(errors, []);
  await context.close();
  console.log(`ok ${width} stay-open`);
}

/** U116: two devices, one route that refuses a save whose base is not the stored setting's updatedAt. */
async function twoDevices(browser, width) {
  const store = { setting: { windows: [], updatedAt: null }, version: 0, saves: [] };
  const devices = [];
  for (const name of ["device 1", "device 2"]) {
    const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, serviceWorkers: "block" });
    await mountLiveApp(context, { html, origin });
    await context.route("**/api/student/attendance-reminders", async route => {
      const command = JSON.parse(route.request().postData() ?? "{}");
      if (command.action === "list") return route.fulfill({ json: { setting: store.setting, receipts: [], nextOpensAt: null } });
      if (command.action !== "set-windows") return route.fulfill({ status: 404, json: null });
      store.saves.push({ device: name, base: command.base });
      if (!("base" in command)) return route.fulfill({ status: 400, json: null });
      if (command.base !== store.setting.updatedAt) return route.fulfill({ status: 409, json: { status: "changed", setting: store.setting } });
      store.setting = { windows: command.windows, updatedAt: `v${++store.version}` };
      return route.fulfill({ json: { setting: store.setting } });
    });
    const page = await context.newPage(), errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.clock.install({ time: NOW });
    await page.goto(origin + "/?onboarding=0#today");
    const pane = page.getByRole("region", { name: "출석·마감 알림" });
    await pane.getByText("알림 시간을 정하지 않아", { exact: false }).waitFor();
    devices.push({ context, page, pane, errors });
  }
  const [one, two] = devices;
  const add = async (d, kind, hours) => {
    await d.pane.getByLabel("종류").selectOption(kind);
    await d.pane.getByLabel("몇 시간 전").fill(String(hours));
    await d.pane.getByRole("button", { name: "추가" }).click();
  };
  const windowsList = d => d.pane.getByRole("list", { name: "알림 시간" });
  // Device 1 adds 출석 2시간 전 and saves.
  await add(one, "attendance", 2);
  await one.pane.getByRole("button", { name: "저장" }).click();
  await one.pane.getByText("알림 시간을 저장했어요.").waitFor();
  assert.deepEqual(store.setting.windows, [{ kind: "attendance", leadMinutes: 120 }]);
  // Device 2, holding the old (empty) setting, adds 마감 24시간 전 and saves: refused, nothing is lost.
  await add(two, "deadline", 24);
  await two.pane.getByRole("button", { name: "저장" }).click();
  await two.pane.getByText("다른 기기에서 알림 시간이 바뀌었어요", { exact: false }).waitFor();
  assert.deepEqual(store.setting.windows, [{ kind: "attendance", leadMinutes: 120 }], `${width}: device 1's window was not overwritten`);
  assert.match(await two.pane.locator("[data-rm-stored]").innerText(), /출석 2시간 전/, `${width}: device 2 sees the stored windows`);
  assert.match(await windowsList(two).innerText(), /마감 1일 전/, `${width}: device 2 keeps its unsent draft`);
  if (process.env.REMINDER_SHOTS) await two.pane.screenshot({ path: `${process.env.REMINDER_SHOTS}/reminders-changed-${width}.png` });
  // 저장된 시간으로 바꾸기 adopts them; device 2 adds its window again and saves on the new base.
  await two.pane.getByRole("button", { name: "저장된 시간으로 바꾸기" }).click();
  assert.doesNotMatch(await two.pane.innerText(), /다른 기기에서 알림 시간이 바뀌었어요/);
  assert.match(await windowsList(two).innerText(), /출석 2시간 전/);
  await add(two, "deadline", 24);
  await two.pane.getByRole("button", { name: "저장" }).click();
  await two.pane.getByText("알림 시간을 저장했어요.").waitFor();
  assert.deepEqual(store.setting.windows, [{ kind: "attendance", leadMinutes: 120 }, { kind: "deadline", leadMinutes: 1440 }]);
  // Device 1, untouched since its save, follows its next read (the tab shown again) instead of keeping its old list.
  await one.page.clock.runFor(31_000);
  await one.page.evaluate(() => { Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
  await windowsList(one).getByText("마감 1일 전").waitFor({ timeout: 5000 });
  for (const d of devices) { assert.deepEqual(d.errors, []); await d.context.close(); }
  console.log(`ok ${width} two-devices`);
}

/** U138: a device clock 7 minutes fast or slow, in a zone that is not Korea's. The route stands for the server on the
 *  real clock (the page's clock minus the skew): its list answers asOf, and the reminder opens at 10:10 KST real time. */
async function skewedClock(browser, width, timezoneId, skewMinutes) {
  const SKEW = skewMinutes * 60_000, OPENS = Date.parse("2026-09-15T10:10:00+09:00"), REAL_START = OPENS - 5 * 60_000;
  const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, serviceWorkers: "block", timezoneId });
  await mountLiveApp(context, { html, origin });
  const page = await context.newPage(), errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const later = reminder("deadline:quiz:1440", "deadline", null, "2026-09-16T10:10:00+09:00", "2026-09-15T10:10:00+09:00");
  let lists = 0;
  await context.route("**/api/student/attendance-reminders", async route => {
    const command = JSON.parse(route.request().postData() ?? "{}");
    if (command.action !== "list") return route.fulfill({ json: { reminder: later, emittedAt: "x", shownAt: "t", acknowledgedAt: null } });
    lists++;
    const server = (await page.evaluate(() => Date.now())) - SKEW, open = server >= OPENS;
    return route.fulfill({ json: { setting: { windows: [{ kind: "deadline", leadMinutes: 1440 }], updatedAt: "v1" },
      receipts: open ? [{ reminder: later, emittedAt: "x", shownAt: null, acknowledgedAt: null }] : [],
      nextOpensAt: open ? null : later.opensAt, asOf: new Date(server).toISOString() } });
  });
  await page.clock.install({ time: REAL_START + SKEW });
  await page.goto(origin + "/?onboarding=0#today");
  const pane = page.getByRole("region", { name: "출석·마감 알림" }), label = `${width} ${timezoneId} clock ${skewMinutes > 0 ? "+" : ""}${skewMinutes} min`;
  await pane.getByText("지금 알릴 것이 없어요").waitFor();
  // Ten seconds pass: no re-list (a clock ahead of the server used to re-list every second).
  for (let i = 0; i < 10; i++) { await page.clock.runFor(1_000); await page.waitForTimeout(30); }
  assert.equal(lists, 1, `${label}: no re-list before the opening (${lists})`);
  // The real opening passes: exactly one list, and the row is there (a clock behind used to show it only 7 minutes late).
  await page.clock.runFor(5 * 60_000 - 10_000 + 1_500);
  await pane.getByText(/9\/16\(수\) 10:10 마감/).waitFor({ timeout: 5000 });
  assert.equal(lists, 2, `${label}: one list at the real opening (${lists})`);
  assert.deepEqual(errors, []);
  await context.close();
  console.log(`ok ${label}`);
}

/** U138: the server keeps naming an opening that is already due (its schedule lags): the pane backs off (30 s, doubling)
 *  instead of re-listing every second. */
async function serverLag(browser, width) {
  const OPENS = "2026-09-15T10:10:00+09:00", START = Date.parse(OPENS) + 5_000;
  const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, serviceWorkers: "block" });
  await mountLiveApp(context, { html, origin });
  const page = await context.newPage();
  let lists = 0;
  await context.route("**/api/student/attendance-reminders", async route => {
    lists++;
    const server = await page.evaluate(() => Date.now());
    return route.fulfill({ json: { setting: { windows: [{ kind: "deadline", leadMinutes: 1440 }], updatedAt: "v1" }, receipts: [],
      nextOpensAt: OPENS, asOf: new Date(server).toISOString() } });
  });
  await page.clock.install({ time: START });
  await page.goto(origin + "/?onboarding=0#today");
  await page.getByRole("region", { name: "출석·마감 알림" }).getByText("지금 알릴 것이 없어요").waitFor();
  for (let i = 0; i < 30; i++) { await page.clock.runFor(10_000); await page.waitForTimeout(20); }
  // Five minutes: the first list, one at the floor, then 30 s, 60 s and 120 s later; never one a second (300).
  assert.ok(lists <= 6, `${width}: a lagging server is re-listed with a backoff, not every second (${lists} lists in 5 min)`);
  await context.close();
  console.log(`ok ${width} server-lag (${lists} lists in 5 min)`);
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
    await stayOpen(browser, width);
    await twoDevices(browser, width);
    for (const skew of [7, -7]) await skewedClock(browser, width, width > 500 ? "America/Los_Angeles" : "UTC", skew);
    await serverLag(browser, width);
  }
  console.log("PASS attendance reminders: none set, keyboard window, rows, unconfirmed wording, shown, acknowledge, expired keeps edits, moved deadline shows only its new date, a reminder due while 오늘 stays open, focus after 확인했어요, two devices editing 알림 시간, a device clock 7 minutes fast or slow, at 1440 and 390.");
} finally { await browser.close(); }
