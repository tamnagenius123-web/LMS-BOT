// U117: a deep link to a course or note that is not there says so. The course grid or the default note page is shown with
// 이 과목은 지금 시간표에 없어요 / 이 노트는 없어요, the stale address is replaced (no new history entry, so Back goes to
// where the student was before), and focus moves only when it was inside the vanished page or on the body. While the
// timetable is still loading the id waits and nothing is declared. Live app, synthetic routes, 1440 and 390.
// Build first (node apps/web/build.mjs), then: node --import tsx tests/u117-stale-deep-link-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { FULL_COURSES } from "../apps/web/scripts/check-scenarios.mjs";
import { mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://u117-stale-link.invalid";
const COURSE_GONE = "이 과목은 지금 시간표에 없어요";
const NOTE_GONE = "이 노트는 없어요";
const [A, , C] = FULL_COURSES.map(c => c.id);
const MATERIAL = { id: "0123456789abcdef0123456789abcdef", created: Date.parse("2026-09-14T00:00:00Z"),
  material: { course: "테스트 과목 A", title: "테스트 과목 A 공지", kind: "notice", body: "테스트 과목 A 공지\n합성 본문", sourceDate: "" } };
const enc = id => encodeURIComponent(id);

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const failures = []; let total = 0;
const is = (name, ok, detail = "") => { total++; if (!ok) { failures.push(name); console.log(`FAIL ${name}${detail ? "  — " + detail : ""}`); } };
/** A live page on the `full` scenario whose timetable can drop course C or hang. */
async function open(width, hash, { overview } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce" });
  const state = { drop: false, hang: false };
  const net = await mountLiveApp(ctx, { html, origin, answer: (method, path) => {
    if (path !== "/api/student/overview") return undefined;
    if (state.hang) return undefined; // falls through to a hang below
    return [200, { status: "ready", updatedAt: "2026-09-15T00:40:00.000Z", courses: state.drop ? FULL_COURSES.filter(c => c.id !== C) : FULL_COURSES }];
  } });
  if (overview === "hang") net.fail(["/api/student/overview"], "hang");
  const p = await ctx.newPage(); p.setDefaultTimeout(8000);
  const errors = []; p.on("pageerror", e => errors.push(String(e)));
  await p.goto(`${origin}/?ui=c&onboarding=0${hash}`); await p.waitForTimeout(1200);
  return { ctx, net, p, state, errors };
}
const text = (p, sel) => p.evaluate(s => document.querySelector(s)?.innerText ?? "", sel);
const hashOf = p => p.evaluate(() => decodeURIComponent(location.hash));
const lengthOf = p => p.evaluate(() => history.length);
const activeIn = (p, sel) => p.evaluate(s => !!document.activeElement?.closest(s), sel);

try {
  for (const width of [1440, 390]) {
    const w = n => `${n}-${width}`;
    // a fresh tab's own history length (the browser's first entry plus this page): a replaced address adds nothing to it
    const base = await (async () => { const b = await open(width, "#today"); const n = await lengthOf(b.p); await b.ctx.close(); return n; })();
    // (a) a fresh tab on a course the ready timetable does not have
    let t = await open(width, `#courses/${enc("2026-2/GONE9999/01")}`);
    is(w("a-course-says"), (await text(t.p, "#v-courses")).includes(COURSE_GONE), (await text(t.p, "#v-courses")).slice(0, 120));
    is(w("a-course-grid"), await t.p.locator("#v-courses .ccard").count() === FULL_COURSES.length);
    is(w("a-course-hash"), await hashOf(t.p) === "#courses", await hashOf(t.p));
    is(w("a-course-no-entry"), await lengthOf(t.p) === base, `${base} → ${await lengthOf(t.p)}`);
    is(w("a-errors"), t.errors.length === 0, t.errors.join(" | "));
    await t.ctx.close();

    // (b) course C open, then the timetable re-read drops it: the grid says so, the hash is replaced, focus moves to the
    // section heading because it was inside the vanished page; (c) Back then goes to 오늘, never to the stale id
    t = await open(width, "#today");
    await t.p.evaluate(id => { location.hash = "#courses/" + encodeURIComponent(id); }, C); await t.p.waitForTimeout(600);
    is(w("b-course-open"), (await text(t.p, "#v-courses")).includes("테스트 과목 C"));
    const len = await lengthOf(t.p);
    t.state.drop = true;
    await t.ctx.setOffline(true); await t.p.waitForTimeout(300); await t.ctx.setOffline(false); await t.p.waitForTimeout(3500);
    is(w("b-course-says"), (await text(t.p, "#v-courses")).includes(COURSE_GONE), (await text(t.p, "#v-courses")).slice(0, 160));
    is(w("b-course-hash"), await hashOf(t.p) === "#courses", await hashOf(t.p));
    is(w("b-no-entry"), await lengthOf(t.p) === len, `${len} → ${await lengthOf(t.p)}`);
    is(w("b-focus-heading"), await activeIn(t.p, "#v-courses"), await t.p.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)));
    await t.p.goBack(); await t.p.waitForTimeout(600);
    is(w("c-back-to-today"), ["#today", ""].includes(await hashOf(t.p)), await hashOf(t.p));
    is(w("b-errors"), t.errors.length === 0, t.errors.join(" | "));
    await t.ctx.close();

    // (b') the same drop while the student is typing in the palette: focus stays in the palette
    t = await open(width, "#today");
    await t.p.evaluate(id => { location.hash = "#courses/" + encodeURIComponent(id); }, C); await t.p.waitForTimeout(600);
    await t.p.keyboard.press("Control+k"); await t.p.keyboard.type("범위");
    t.state.drop = true;
    await t.ctx.setOffline(true); await t.p.waitForTimeout(300); await t.ctx.setOffline(false); await t.p.waitForTimeout(3500);
    is(w("b-palette-keeps-focus"), await t.p.evaluate(() => document.activeElement?.id) === "c-cmdk-q",
      await t.p.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)));
    await t.p.keyboard.press("Escape"); await t.p.waitForTimeout(600);
    is(w("b-palette-then-says"), (await text(t.p, "#v-courses")).includes(COURSE_GONE));
    is(w("b-palette-then-hash"), await hashOf(t.p) === "#courses", await hashOf(t.p));
    await t.p.goBack(); await t.p.waitForTimeout(600);
    is(w("b-palette-then-back"), ["#today", ""].includes(await hashOf(t.p)), await hashOf(t.p));
    await t.ctx.close();

    // (d) a note that is not there, and a pasted material removed in another tab while its page is open
    t = await open(width, "#notes/note-that-was-deleted");
    is(w("d-note-says"), (await text(t.p, "#v-notes")).includes(NOTE_GONE), (await text(t.p, "#v-notes")).slice(0, 120));
    is(w("d-note-hash"), await hashOf(t.p) === "#notes", await hashOf(t.p));
    is(w("d-note-no-entry"), await lengthOf(t.p) === base, `${base} → ${await lengthOf(t.p)}`);
    await t.ctx.close();
    t = await open(width, "#today");
    await t.p.evaluate(([k, v]) => localStorage.setItem(k, v), [`lms-bot.v1.live.record.${MATERIAL.id}`, JSON.stringify(MATERIAL)]);
    await t.p.reload(); await t.p.waitForTimeout(1000);
    await t.p.evaluate(id => { location.hash = "#notes/mat-" + id; }, MATERIAL.id); await t.p.waitForTimeout(600);
    is(w("d-mat-open"), (await text(t.p, "#v-notes")).includes("테스트 과목 A 공지"));
    const other = await t.ctx.newPage(); await other.goto(`${origin}/?ui=c&onboarding=0#today`);
    await other.evaluate(k => localStorage.removeItem(k), `lms-bot.v1.live.record.${MATERIAL.id}`); await other.close();
    await t.p.waitForTimeout(800);
    is(w("d-mat-says"), (await text(t.p, "#v-notes")).includes(NOTE_GONE), (await text(t.p, "#v-notes")).slice(0, 120));
    is(w("d-mat-hash"), await hashOf(t.p) === "#notes", await hashOf(t.p));
    await t.p.goBack(); await t.p.waitForTimeout(600);
    is(w("d-mat-back"), ["#today", ""].includes(await hashOf(t.p)), await hashOf(t.p));
    await t.ctx.close();

    // (e) while the timetable is still loading, the id waits: no gone line, the hash keeps the id
    t = await open(width, `#courses/${enc(A)}`, { overview: "hang" });
    is(w("e-loading-no-line"), !(await text(t.p, "#v-courses")).includes(COURSE_GONE));
    is(w("e-loading-keeps-hash"), await hashOf(t.p) === `#courses/${A}`, await hashOf(t.p));
    await t.ctx.close();
  }
} finally { await browser.close(); }
console.log(`${total - failures.length}/${total} stale deep link checks passed`);
assert.equal(failures.length, 0);
