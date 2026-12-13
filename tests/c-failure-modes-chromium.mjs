// DP04.8: option C live failure modes at the network boundary. Every student endpoint answers like DP04.6's `full`
// scenario (apps/web/scripts/check-scenarios.mjs), except one endpoint group, which answers with one failure mode:
// 401, 403, 409, 503, a timeout (the request fails as timed out), offline (the request fails as disconnected) or an
// empty-but-valid 200, and, for the groups that opt in (hang: true), a hang (the request never answers, so the surface's
// own client timeout must give up). Each group's views are rendered at 1440 and 390 and read as a student sees them.
// U55: the `collect` group runs one mode, `hang`: 다시 수집 never answers. The browser stops waiting at 30 s (real time;
// Playwright's clock does not fake AbortSignal.timeout); the section must then say the round may still be running,
// re-read the connection a bounded number of times, and settle without a retry that would be refused.
// Build first (node apps/web/build.mjs), then: node --import tsx tests/c-failure-modes-chromium.mjs [--groups a,b] [--modes a,b]
//
// Every row asserts, on the surfaces that group feeds:
//   leak     no raw error body, key or tenant id reaches the page (each failure body carries such a sentinel)
//   settled  no loading sentence is left once the requests have answered (no unbounded spinner)
//   honest   the surface says what happened in Korean, and never a completed or zero reading for an unknown one
//   kept     a transient failure (503, timeout, offline) after a good read keeps the data already on screen
//   focus    the page keeps a sensible focus (never a removed element)
// Synthetic data only (테스트 과목, test-* ids); nothing leaves the page's origin.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { FULL_COURSES } from "../apps/web/scripts/check-scenarios.mjs";
import { FAILURE_MODES, LOADING, OPT_IN_MODES, leaked, mountLiveApp } from "./live-failure-injection.mjs";

const args = process.argv.slice(2), flag = (n, d) => { const i = args.indexOf("--" + n); return i >= 0 ? args[i + 1] : d; };
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://failure-modes.invalid", NOW = new Date("2026-09-15T01:17:00Z");

/** The surfaces each group feeds, what an empty-but-valid answer is, and what the surface must never claim. */
const GROUPS = {
  inbox: { paths: ["/api/student/inbox"], views: ["today", "board"],
    empty: () => ({ roundId: "test-round-3", sequence: 3, baseline: false, cursor: null,
      courses: FULL_COURSES.map(c => ({ courseKey: c.id, state: "known", items: [] })) }),
    never: /새 소식 \d+건(?!.*모름)/, honest: /못했어요|모름|다시 확인|오프라인|로그인|권한|없어요/ },
  calendar: { paths: ["/api/student/calendar"], views: ["calendar"], hang: true, empty: () => ({ events: [], cursor: null, pending: false }),
    never: /확정된 일정 \d+/, honest: /못했어요|없어요|모름|오프라인|로그인|권한/ },
  dates: { paths: ["/api/student/course-notices"], views: ["today", "calendar"], hang: true, empty: () => ({ cursor: null, sources: [] }),
    // The applied calendar's own rows (lms-applied-calendar, read from /api/student/calendar) name their D-n: they are
    // not course-notice dates, so only the rest of the page is held to "no D-n".
    never: /D-\d/, honest: /못했어요|없어요|모름|오프라인|로그인|권한|후보/, besides: "lms-applied-calendar" },
  usage: { paths: ["/api/student/usage"], views: ["settings"],
    empty: () => ({ day: "2026-09-15", metered: false, spentUSD: 0, heldUSD: 0, capUSD: 5, capSource: "default", capReached: false, byRoute: {} }),
    never: /US\$0\.00(?! ·)/, honest: /확인할 수 없어요|모름|로그인|조회할 수 없어요|유료 호출 없음|오프라인/ },
  tasks: { paths: ["/api/student/tasks"], views: ["today", "calendar", "board"], empty: () => ({ generationReady: true, tasks: [] }),
    never: /최근 제안 작업 0건/, honest: /./ },
  study: { paths: ["/api/student/study-drafts"], views: ["notes", "today"], empty: () => ({ drafts: [], cursor: null }),
    never: /복습 노트 0개/, honest: /./ },
  // The timetable: a failed read never shows a counted timetable; an empty one says there are no courses.
  overview: { paths: ["/api/student/overview"], views: ["today", "courses", "calendar"],
    empty: () => ({ status: "ready", courses: [], updatedAt: null }),
    never: /시간표 [1-9]\d*과목/, honest: /시간표|과목|못했어요|모름|로그인|권한|오프라인/ },
  // The connection: an unreadable state is never shown as connected; empty-but-valid is an unconnected account.
  connection: { paths: ["/api/student/connection"], views: ["settings", "today"],
    empty: () => ({ state: "unconnected", loginId: null, credential: "absent", verification: { status: "unavailable", reason: null },
      collection: { status: "not_started", reason: null }, updatedAt: null }),
    never: /계정이 연결되어 있어요/, honest: /확인하지 못했어요|연결|로그인|모름|오프라인/ },
  aiKey: { paths: ["/api/student/ai-key*"], views: ["settings"], empty: () => ({ status: "none" }),
    never: /키가 연결됐어요|크레딧 \d/, honest: /키|게이트웨이|확인할 수 없|로그인|오프라인/ },
};
// U55: groups with their own action and modes (not read through `job`).
const ACTION_GROUPS = { collect: { modes: ["hang"] } };
const groups = flag("groups", [...Object.keys(GROUPS), ...Object.keys(ACTION_GROUPS)].join(",")).split(","),
  modes = flag("modes", [...FAILURE_MODES, ...OPT_IN_MODES].join(",")).split(",");
/** A hang is answered by the surface's own client timeout (10 s), so its rows wait past it. */
const HANG_WAIT = 12_500;

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const rows = [];
const record = (name, label, ok, detail = "") => { rows.push({ name, label, ok }); if (!ok) console.log(`FAIL [${name}] ${label}${detail ? "  — " + detail : ""}`); };
/** One (group, mode, width) job: for each of the group's views, a fresh page that reads well and then re-reads under the
 *  failure (kept), and a fresh page whose first read already fails (the other checks). */
async function job(g, mode, width) {
  const group = GROUPS[g];
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
  const net = await mountLiveApp(context, { html, origin });
  try {
    for (const view of group.views) {
      const name = `${g}-${mode}-${view}-${width}`;
      const open = async () => {
        const page = await context.newPage(), errors = [];
        await page.clock.setFixedTime(NOW);
        page.on("pageerror", e => errors.push(e.message));
        await page.goto(`${origin}/?onboarding=0#${view}`);
        return { page, errors, text: () => page.evaluate(() => document.body.innerText) };
      };
      if (["503", "timeout", "offline", "hang"].includes(mode)) {
        net.heal();
        const { page, text } = await open();
        await page.waitForTimeout(1800);
        const good = await text();
        net.fail(group.paths, mode, group.empty);
        // A transient failure on a re-read: the account panel's 다시 확인 re-reads everything (source.refresh).
        await page.evaluate(() => { location.hash = "#settings"; });
        await page.locator("#live-connection").getByRole("button", { name: /다시 확인/ }).first().click({ timeout: 3000 }).catch(() => {});
        await page.evaluate(v => { location.hash = "#" + v; }, view);
        await page.waitForTimeout(mode === "hang" ? HANG_WAIT : 2500);
        const after = await text();
        const kept = FULL_COURSES.filter(c => good.includes(c.name)).every(c => after.includes(c.name));
        record(name, "kept: the timetable already read stays on screen after a transient failure", kept);
        await page.close();
      }
      net.fail(group.paths, mode, group.empty);
      const { page, errors, text } = await open();
      await page.waitForTimeout(mode === "hang" ? HANG_WAIT : 3500);
      // On a phone the board's 수집함 tray is closed: open it as a student would before reading it.
      if (view === "board") await page.getByRole("button", { name: /^수집함/ }).first().click({ timeout: 1500 }).catch(() => {});
      await page.waitForTimeout(300);
      const shown = await text();
      record(name, "leak: no raw error body, key or tenant id on the page", !leaked(shown));
      const stuck = shown.split("\n").filter(l => LOADING.test(l));
      record(name, "settled: no loading sentence left once the requests answered", stuck.length === 0, stuck.slice(0, 2).join(" | "));
      const other = group.besides ? new Set((await page.evaluate(sel => [...document.querySelectorAll(sel)].map(e => e.innerText).join("\n"), group.besides)).split("\n")) : new Set();
      const claims = shown.split("\n").filter(l => group.never.test(l) && !other.has(l));
      record(name, "honest: no completed or zero reading for an unknown state", mode === "empty" || claims.length === 0, claims.slice(0, 2).join(" | "));
      record(name, "honest: the surface names its state in Korean", group.honest.test(shown));
      // The 수집함 never asks to open bodies that are not there (an inbox that failed, or read with nothing in it).
      if (g === "inbox" && view === "board")
        record(name, "honest: the board tray does not ask to open bodies it does not have", !/본문을 열어 확인해 주세요/.test(shown));
      // A view that names a failed read offers its own 다시 확인; once the network heals, one press brings the data back.
      const retryIn = { overview: "courses", tasks: "board" }[g];
      if (retryIn === view && mode !== "empty" && mode !== "offline") {
        net.heal();
        const retry = page.locator(`#v-${view}`).getByRole("button", { name: /^다시 확인$/ });
        const offered = await retry.count() > 0 && await retry.first().isVisible();
        // DP04.48: offered means pressable: nothing (the 수집함 sheet, a header row) sits over its centre
        record(name, "retry: nothing covers 다시 확인", !offered || await retry.first().evaluate(b => {
          const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }));
        record(name, "retry: the view offers 다시 확인 for the failed read", offered);
        if (offered) {
          await retry.first().click();
          const healed = await page.waitForFunction(([v, want]) => (document.querySelector("#v-" + v)?.textContent ?? "").includes(want)
            && !document.querySelector("#v-" + v + " [data-c-retry]") && (document.querySelector("#c-wb-retry")?.hidden ?? true),
            [view, view === "courses" ? FULL_COURSES[0].name : ""], { timeout: 6000 }).then(() => true, () => false);
          record(name, "retry: one press after the network heals reads it again", healed);
        }
      }
      record(name, "focus: focus is on a connected element", await page.evaluate(() => !!document.activeElement?.isConnected));
      record(name, "no page errors", errors.length === 0, errors.slice(0, 1).join(""));
      if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/fm-${name}.png` });
      await page.close();
    }
  } finally { await context.close(); }
}
/** U55: 다시 수집 hangs. The section says the round may still be running once the browser stops waiting, re-reads the
 *  connection a bounded number of times, and settles on 상태 다시 확인 (no 수집 다시 시도 that would be refused). */
async function collectJob(mode, width) {
  const name = `collect-${mode}-settings-${width}`;
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
  const net = await mountLiveApp(context, { html, origin });
  try {
    const page = await context.newPage(), errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.clock.install({ time: NOW });
    await page.goto(`${origin}/?onboarding=0#settings`);
    const panel = page.locator("#live-connection");
    await panel.getByRole("button", { name: "다시 수집", exact: true }).waitFor({ timeout: 8000 });
    net.fail(["/api/student/collect"], mode);
    await panel.getByRole("button", { name: "다시 수집", exact: true }).click();
    // The browser's own 30 s collect timeout (AbortSignal.timeout) runs in real time.
    const waiting = await panel.getByText(/30초 넘게 걸리고 있어요/).waitFor({ timeout: 40_000 }).then(() => true, () => false);
    record(name, "honest: after 30 s the section says the round may still be running and is re-reading", waiting);
    const readsBefore = net.calls.filter(c => c === "GET /api/student/connection").length;
    // Count the re-reads made until the section settles; the app's own refresh after the action is not one of them.
    let rereads = -1;
    for (let i = 0; i < 12 && rereads < 0; i++) {
      await page.clock.runFor(10_000); await page.waitForTimeout(150);
      if (await panel.getByText("수집이 아직 진행 중일 수 있어요.").count())
        rereads = net.calls.filter(c => c === "GET /api/student/connection").length - readsBefore;
    }
    await page.waitForTimeout(300);
    // Bounded means it stops: another minute passes without a single read.
    const settledReads = net.calls.filter(c => c === "GET /api/student/connection").length;
    for (let i = 0; i < 6; i++) { await page.clock.runFor(10_000); await page.waitForTimeout(100); }
    const later = net.calls.filter(c => c === "GET /api/student/connection").length - settledReads;
    record(name, "bounded: no more reads once it settled", later === 0, `${later} later reads`);
    const shown = await page.evaluate(() => document.body.innerText);
    // Six bounded re-reads, plus the one refresh the app makes when the action ends (onChanged).
    record(name, "bounded: the connection is re-read at most 6 times", rereads >= 1 && rereads <= 7, `${rereads} reads`);
    record(name, "honest: it settles on 'the round may still be running'", /수집이 아직 진행 중일 수 있어요/.test(shown), shown.slice(0, 200));
    const actions = await panel.getByRole("button").allInnerTexts();
    record(name, "honest: 상태 다시 확인 is offered and no retry that would be refused", actions.includes("상태 다시 확인")
      && !actions.some(a => /수집 다시 시도|다시 수집/.test(a)), actions.join(" | "));
    record(name, "honest: not '연결 상태를 확인하지 못했어요'", !/연결 상태를 확인하지 못했어요/.test(shown));
    const stuck = shown.split("\n").filter(l => LOADING.test(l));
    record(name, "settled: no loading sentence left once the re-reads ended", stuck.length === 0, stuck.slice(0, 2).join(" | "));
    record(name, "leak: no raw error body, key or tenant id on the page", !leaked(shown));
    record(name, "focus: focus is on a connected element", await page.evaluate(() => !!document.activeElement?.isConnected));
    record(name, "no page errors", errors.length === 0, errors.slice(0, 1).join(""));
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/fm-${name}.png` });
  } finally { await context.close(); }
}
try {
  const jobs = groups.flatMap(g => ACTION_GROUPS[g]
    ? ACTION_GROUPS[g].modes.filter(mode => modes.includes(mode)).flatMap(mode => [1440, 390].map(width => () => collectJob(mode, width)))
    : modes.filter(mode => !OPT_IN_MODES.includes(mode) || GROUPS[g].hang).flatMap(mode => [1440, 390].map(width => () => job(g, mode, width))));
  const workers = Array.from({ length: Number(flag("jobs", "4")) }, async () => { while (jobs.length) await jobs.shift()(); });
  await Promise.all(workers);
} finally {
  await browser.close();
}
const failed = rows.filter(r => !r.ok);
console.log(`\n${rows.length - failed.length}/${rows.length} ok · ${failed.length} failed`);
assert.equal(failed.length, 0, `${failed.length} failure-mode rows failed`);
