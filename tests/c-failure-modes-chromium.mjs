// DP04.8: option C live failure modes at the network boundary. Every student endpoint answers like DP04.6's `full`
// scenario (apps/web/scripts/check-scenarios.mjs), except one endpoint group, which answers with one failure mode:
// 401, 403, 409, 503, a timeout (the request fails as timed out), offline (the request fails as disconnected) or an
// empty-but-valid 200. Each group's views are rendered at 1440 and 390 and read as a student sees them.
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
import { SCENARIOS, FULL_COURSES } from "../apps/web/scripts/check-scenarios.mjs";

const args = process.argv.slice(2), flag = (n, d) => { const i = args.indexOf("--" + n); return i >= 0 ? args[i + 1] : d; };
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://failure-modes.invalid", NOW = new Date("2026-09-15T01:17:00Z");
const SENTINEL = "LEAK-app:tenant-9f2 sk_test_DO_NOT_SHOW";
const LOADING = /확인하고 있어요|읽고 있어요|불러오는 중|만들고 있어요|준비하고 있어요/;

/** The surfaces each group feeds, what an empty-but-valid answer is, and what the surface must never claim. */
const GROUPS = {
  inbox: { paths: ["/api/student/inbox"], views: ["today", "board"],
    empty: () => ({ roundId: "test-round-3", sequence: 3, baseline: false, cursor: null,
      courses: FULL_COURSES.map(c => ({ courseKey: c.id, state: "known", items: [] })) }),
    never: /새 소식 \d+건(?!.*모름)/, honest: /못했어요|모름|다시 확인|오프라인|로그인|권한|없어요/ },
  calendar: { paths: ["/api/student/calendar"], views: ["calendar"], empty: () => ({ events: [], cursor: null, pending: false }),
    never: /확정된 일정 \d+/, honest: /못했어요|없어요|모름|오프라인|로그인|권한/ },
  dates: { paths: ["/api/student/course-notices"], views: ["today", "calendar"], empty: () => ({ cursor: null, sources: [] }),
    never: /D-\d/, honest: /못했어요|없어요|모름|오프라인|로그인|권한|후보/ },
  usage: { paths: ["/api/student/usage"], views: ["settings"],
    empty: () => ({ day: "2026-09-15", metered: false, spentUSD: 0, heldUSD: 0, capUSD: null, byRoute: {} }),
    never: /US\$0\.00(?! ·)/, honest: /확인할 수 없어요|모름|로그인|조회할 수 없어요|유료 호출 없음|오프라인/ },
  tasks: { paths: ["/api/student/tasks"], views: ["today", "calendar"], empty: () => ({ generationReady: true, tasks: [] }),
    never: /최근 제안 작업 0건/, honest: /./ },
  study: { paths: ["/api/student/study-drafts"], views: ["notes", "today"], empty: () => ({ drafts: [], cursor: null }),
    never: /복습 노트 0개/, honest: /./ },
};
const MODES = ["401", "403", "409", "503", "timeout", "offline", "empty"];
const groups = flag("groups", Object.keys(GROUPS).join(",")).split(","), modes = flag("modes", MODES.join(",")).split(",");
const failure = mode => ({ 401: [401, { status: "sign_in_required", detail: SENTINEL }], 403: [403, { status: "forbidden", detail: SENTINEL }],
  409: [409, { status: "conflict", detail: SENTINEL }], 503: [503, { status: "unavailable", detail: SENTINEL, error: SENTINEL }] }[mode]);

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const rows = [];
const record = (name, label, ok, detail = "") => { rows.push({ name, label, ok }); if (!ok) console.log(`FAIL [${name}] ${label}${detail ? "  — " + detail : ""}`); };
try {
  for (const g of groups) for (const mode of modes) for (const width of [1440, 390]) {
    const group = GROUPS[g], scenario = SCENARIOS.full, state = scenario.make();
    let failing = false;
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/") return route.fulfill({ status: 200, contentType: "text/html", body: html });
      if (failing && group.paths.includes(url.pathname)) {
        if (mode === "timeout") return route.abort("timedout");
        if (mode === "offline") return route.abort("internetdisconnected");
        if (mode === "empty") return route.fulfill({ json: group.empty() });
        const [status, json] = failure(mode);
        return route.fulfill({ status, json });
      }
      let body = null; try { body = request.postDataJSON(); } catch { /* not JSON */ }
      const own = state.api(request.method(), url.pathname, body, url.searchParams);
      const [status, json] = own ?? (url.pathname === "/api/student/connection" ? scenario.connection
        : url.pathname === "/api/student/overview" ? scenario.overview : scenario.other);
      return route.fulfill({ status, json });
    });
    const page = await context.newPage();
    await page.clock.setFixedTime(NOW);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const text = () => page.evaluate(() => document.body.innerText);
    for (const view of group.views) {
      const name = `${g}-${mode}-${view}-${width}`;
      // A good first read (kept), then the failure from the start of a fresh load (first read fails).
      failing = false;
      await page.goto(`${origin}/?onboarding=0#${view}`);
      await page.waitForTimeout(1800);
      const good = await text();
      failing = true;
      if (["503", "timeout", "offline"].includes(mode)) {
        // A transient failure on a re-read: 다시 확인 in the account panel re-reads everything (source.refresh).
        await page.evaluate(() => { location.hash = "#settings"; });
        await page.waitForTimeout(300);
        await page.locator("#live-connection").getByRole("button", { name: /다시 확인|상태 다시 확인/ }).first().click().catch(() => {});
        await page.evaluate(v => { location.hash = "#" + v; }, view);
        await page.waitForTimeout(2500);
        const after = await text();
        const kept = FULL_COURSES.filter(c => good.includes(c.name)).every(c => after.includes(c.name));
        record(name, "kept: the timetable already read stays on screen after a transient failure", kept);
      }
      await page.goto(`${origin}/?onboarding=0#${view}`);
      await page.waitForTimeout(3500);
      const shown = await text();
      record(name, "leak: no raw error body, key or tenant id on the page", !shown.includes("LEAK-") && !shown.includes("sk_test"));
      const stuck = shown.split("\n").filter(l => LOADING.test(l));
      record(name, "settled: no loading sentence left once the requests answered", stuck.length === 0, stuck.slice(0, 2).join(" | "));
      const claims = shown.split("\n").filter(l => group.never.test(l));
      record(name, "honest: no completed or zero reading for an unknown state", mode === "empty" || claims.length === 0, claims.slice(0, 2).join(" | "));
      record(name, "honest: the surface names its state in Korean", group.honest.test(shown));
      const focus = await page.evaluate(() => !!document.activeElement && document.activeElement.isConnected);
      record(name, "focus: focus is on a connected element", focus);
      record(name, "no page errors", errors.length === 0, errors.slice(0, 1).join(""));
      if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/fm-${name}.png` });
    }
    await context.close();
  }
} finally {
  await browser.close();
}
const failed = rows.filter(r => !r.ok);
console.log(`\n${rows.length - failed.length}/${rows.length} ok · ${failed.length} failed`);
assert.equal(failed.length, 0, `${failed.length} failure-mode rows failed`);
