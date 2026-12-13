// U66 · Option C 설정 · Google Workspace: the Calendar export says what Google actually holds after the write.
// A student exported an event, deleted it in Google, and pressed the button again. The gateway answers with the plan's
// action and whether the remote event reads back present; the pane words exactly that — 넣었어요 (first write),
// 다시 넣었어요 (written again), 이미 있어요 (really there, nothing written) or 넣지 못했어요 (not present after the write) —
// and never shows 완료 from an older receipt when this run could not put the event back.
// Workspace routes answer from a small synthetic gateway; no Google call, nothing leaves the page.
// Build first (node apps/web/build.mjs), then: node --import tsx tests/c-calendar-restore-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://c-calendar-restore.invalid";
const OPS = ["driveUpload", "gmailRead", "professorDraft", "calendarCreate"];
const REMOTE = "lmsbotexam";
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });

/** A synthetic gateway whose Calendar export answers the next queued outcome. A receipt, once recorded, stays. */
function gateway(outcomes) {
  const s = { receipt: null, posts: 0 };
  const answer = (method, path, body) => {
    if (path === "/api/student/workspace-proof") return [200, { status: "ok", operations: OPS.map(operation =>
      operation === "calendarCreate" && s.receipt ? { operation, status: "verified", reason: "receipt", recordedAt: 1765584000000, remoteId: s.receipt }
        : { operation, status: "missing", reason: "no_receipt", recordedAt: null, remoteId: null }) }];
    if (path === "/api/student/workspace/pick/threads") return [200, { status: "ok", threads: [] }];
    if (path === "/api/student/workspace/pick/folders") return [200, { status: "ok", folders: [] }];
    if (path === "/api/student/workspace/pick/recordings") return [200, { status: "ok", recordings: [] }];
    if (path === "/api/student/calendar" && body?.requestId?.startsWith("workspace-"))
      return [200, { events: [{ eventKey: "course-a#exam", status: "confirmed", date: "2026-12-17", time: "10:00", courseKey: "course-a", candidate: { text: "기말고사" } }], cursor: null }];
    if (path === "/api/student/workspace/proof/calendar-event") {
      s.posts++;
      const { action, present } = outcomes.shift();
      if (present) s.receipt = REMOTE;
      return [200, { status: "ok", eventKey: body.eventKey, remoteEventId: REMOTE, present, action }];
    }
    if (path.startsWith("/api/student/workspace")) return [404, { status: "not_found" }];
    return null;
  };
  return { s, answer };
}

const results = [];
try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    // first export, then deleted in Google and pressed again, then pressed while it is really there, then Google
    // still does not show it after the write
    const g = gateway([{ action: "create", present: true }, { action: "update", present: true },
      { action: "unchanged", present: true }, { action: "update", present: false }]);
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", serviceWorkers: "block" });
    await mountLiveApp(context, { html, origin, answer: g.answer });
    const page = await context.newPage(); page.setDefaultTimeout(8_000);
    const errors = []; page.on("pageerror", e => errors.push(e.message));
    await page.goto(origin + "/?ui=c&onboarding=0#settings");
    const pane = page.getByRole("region", { name: "Google Workspace" });
    await pane.getByText("연결됨").waitFor();
    const cal = pane.getByRole("group", { name: "Calendar 일정" });
    const press = async n => {
      await cal.getByLabel(/이 일정을 내 Google 캘린더에 넣는 것을 확인했어요/).check();
      await cal.getByRole("button", { name: "확인하고 캘린더에 넣기" }).click();
      await page.waitForFunction(n => document.querySelector('[data-op="calendarCreate"] .tag')?.textContent !== "실행 중", n);
      assert.equal(g.s.posts, n, `${width}: press ${n} sent once`);
    };
    const status = () => cal.locator(".ws-why").innerText();
    const tagText = () => cal.locator(".sess-row .tag").innerText();

    await press(1);
    await cal.getByText("Google 캘린더에 넣었어요.").waitFor();
    assert.equal(await tagText(), "완료", `${width}: first export is 완료`);
    await cal.getByText(REMOTE).waitFor();

    await press(2);
    await cal.getByText("Google 캘린더에 다시 넣었어요.").waitFor();
    assert.equal(await tagText(), "완료", `${width}: a restored event is 완료`);

    await press(3);
    await cal.getByText("이미 Google 캘린더에 있어요. 다시 넣지 않았어요.").waitFor();
    assert.equal(await tagText(), "완료", `${width}: an event that is really there is 완료`);

    await press(4);
    await cal.getByText("Google 캘린더에 넣지 못했어요. 캘린더를 확인한 뒤 다시 시도해 주세요.").waitFor();
    assert.equal(await tagText(), "실패", `${width}: not present after the write is 실패, not the older receipt's 완료`);
    assert.doesNotMatch(await status(), /Google에서 받은 실행 기록이 있어요/, `${width}: the older receipt does not speak for this run`);
    // the form stays, so the student can try again
    await cal.getByRole("button", { name: "확인하고 캘린더에 넣기" }).waitFor();

    assert.equal(leaked(await page.evaluate(() => document.body.innerText)), false, `${width}: nothing leaked`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${width}: no horizontal scroll`);
    assert.deepEqual(errors, [], `${width}: no page error`);
    await cal.screenshot({ path: `/tmp/c-calendar-restore-${width}.png` }).catch(() => {});
    results.push(`${width}: 넣었어요 → 다시 넣었어요 → 이미 있어요 → 넣지 못했어요 (실패) · ${g.s.posts} posts`);
    await context.close();
  }
} finally { await browser.close(); }
for (const r of results) console.log("ok", r);
console.log("c-calendar-restore chromium: passed");
