// DP04.18: option C load and interaction performance on a mid-range phone (not in CI: needs Playwright + Chromium).
//   node apps/web/build.mjs && node --import tsx tests/web-performance-chromium.mjs [--out report.json] [--runs 3]
//
// Built app + the real gateway/collector over the synthetic school (studentCollectionFixture); nothing leaves the
// machine. One signed-in, collected student, then cold live loads measured in two profiles:
//   phone   390×844, CDP CPU throttling 4×, slow-4G modelled for the document (see `network` below)
//   desktop 1440×900, unthrottled
// Measured: document/JS/CSS bytes; script evaluation and main-thread task time to first content; time until 오늘 shows
// its first real content (#c-hero naming the timetable) in live mode; long tasks (>50 ms) while switching option C views
// and opening the palette; tap/key-to-next-paint (Event Timing) on the primary controls.
// The page is served through Playwright's route.fulfill, which CDP network emulation does not throttle, so the slow-4G
// transfer is MODELLED from the measured gzip bytes (latency + bytes/throughput) and reported apart from the measured
// CPU-side numbers. Numbers are only comparable on the same machine: the report names its environment.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { cpus, totalmem } from "node:os";
import { gzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { studentCollectionFixture, COLLECTION_ORIGIN as origin } from "./student-collection-fixture.ts";

const args = process.argv.slice(2);
const flag = (name, fallback) => { const i = args.indexOf("--" + name); return i >= 0 ? args[i + 1] : fallback; };
const RUNS = Number(flag("runs", "3"));
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html);
const ITEMS = [{ itemId: "notice-1", kind: "notice", title: "합성 공지", body: "합성 공지 본문입니다. 2099년 1월 7일 실습은 합성 실습실에서 합니다.", modifiedAt: "2099-01-01T00:00:00Z" }];
// Slow 4G as Lighthouse/Chrome DevTools define it: 150 ms RTT, 1.6 Mbps down.
export const SLOW_4G = { rttMs: 150, downKbps: 1600 };

// ---------- document composition (exact, from the built file) ----------
// The executable script runs on load; options carried inert (text/x-lms-option) are parsed only when a student chooses one.
const executable = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";
const inert = [...html.matchAll(/<script type="text\/x-lms-option" data-lms-option="[a-z]">([\s\S]*?)<\/script>/g)].reduce((n, m) => n + Buffer.byteLength(m[1]), 0);
export const documentBytes = { html: Buffer.byteLength(html), htmlGzip: gzipSync(html).length,
  executableScript: Buffer.byteLength(executable), inertOptions: inert };

/** Observers installed before any app code: long tasks, event timing and the first-content mark. */
function instrument() {
  const perf = window.__perf = { longtasks: [], events: [], firstContent: null };
  new PerformanceObserver(list => { for (const e of list.getEntries()) perf.longtasks.push({ start: e.startTime, duration: e.duration }); })
    .observe({ type: "longtask", buffered: true });
  new PerformanceObserver(list => { for (const e of list.getEntries()) perf.events.push({ name: e.name, start: e.startTime, duration: e.duration,
    target: e.target?.closest?.("[data-view],button,a")?.textContent?.trim().slice(0, 20) ?? null }); })
    .observe({ type: "event", durationThreshold: 16, buffered: true });
  const check = () => {
    const hero = document.querySelector("#c-hero");
    if (!perf.firstContent && hero && /시간표/.test(hero.textContent ?? "")) perf.firstContent = performance.now();
  };
  new MutationObserver(check).observe(document, { subtree: true, childList: true, characterData: true });
}

async function signedInContext(browser, viewport) {
  const fixture = studentCollectionFixture();
  const school = fixture.collectorEnv.STUDENT_COLLECTION_SOURCE;
  fixture.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const opened = await school.open(owner); if (!opened) return null;
    return { ...opened, source: {
      async list() { return { items: ITEMS.map(({ itemId, kind, modifiedAt }) => ({ itemId, kind, modifiedAt })), nextCursor: null }; },
      async body(t, header) { const item = ITEMS.find(i => i.itemId === header.itemId); return { ...t, ...item, bodyFetched: true, attachments: [], sourceLocator: "https://school.synthetic.invalid/" + item.itemId }; },
    } };
  } };
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, serviceWorkers: "block" });
  await context.addInitScript(instrument);
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    const response = await app.fetch(new Request(url, { method: request.method(), headers: await request.allHeaders(), body: request.postDataBuffer() ?? undefined }), fixture.env);
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
  });
  const page = await context.newPage();
  // No fake clock: Playwright's clock patches timers, which would distort every measurement here.
  page.setDefaultTimeout(60_000);
  // Sign in and collect once, unthrottled: the measured loads below are a returning student's cold live load.
  await page.goto(origin + "/?onboarding=0#settings");
  const panel = page.getByRole("region", { name: "학생 계정 연결", exact: true });
  await panel.getByRole("button", { name: "계정 연결", exact: true }).click();
  await panel.getByLabel("LMS 아이디").fill("synthetic-student");
  await panel.getByLabel("비밀번호").fill("synthetic-password");
  await panel.getByRole("button", { name: "연결하기", exact: true }).click();
  await panel.getByText("synthetic-student 계정이 연결되어 있어요.", { exact: true }).waitFor();
  await Promise.all([page.waitForResponse(r => new URL(r.url()).pathname === "/api/student/collect"),
    panel.getByRole("button", { name: "수집 시작", exact: true }).click()]);
  return { fixture, context, page };
}

export async function measure(browser, profile) {
  const { fixture, context, page } = await signedInContext(browser, profile.viewport);
  try {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Performance.enable");
    if (profile.cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: profile.cpu });
    // A real reload (a hash change alone would not reload the document).
    await page.evaluate(() => { location.hash = "#today"; });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__perf.firstContent !== null, null, { timeout: 60_000 });
    const metrics = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map(m => [m.name, m.value]));
    const load = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0];
      const css = [...document.querySelectorAll("style")].reduce((n, s) => n + (s.textContent?.length ?? 0), 0);
      const api = performance.getEntriesByType("resource").filter(r => r.name.includes("/api/"))
        .map(r => ({ path: new URL(r.name).pathname, start: Math.round(r.startTime), end: Math.round(r.responseEnd) }));
      return { firstContent: window.__perf.firstContent, domContentLoaded: nav?.domContentLoadedEventEnd ?? null, css, api,
        longtasksToFirstContent: window.__perf.longtasks.filter(t => t.start < window.__perf.firstContent) };
    });
    // Interactions: settle, then switch every primary view by tapping/clicking the visible nav link, then the palette.
    await page.waitForTimeout(500);
    // Every first-load read, after the course date reads have settled (they can finish after first content).
    const settled = await page.evaluate(() => performance.getEntriesByType("resource").filter(r => r.name.includes("/api/"))
      .map(r => ({ path: new URL(r.name).pathname, start: Math.round(r.startTime), end: Math.round(r.responseEnd) })));
    const mark = await page.evaluate(() => performance.now());
    for (const view of ["board", "notes", "calendar", "courses", "settings", "today"]) {
      // The side nav (주 메뉴) at desktop width, the bottom tab bar (탭) on a phone.
      const link = page.locator(`.nav a[href="#${view}"], .tabbar a[href="#${view}"]`).filter({ visible: true }).first();
      await link.click();
      await page.waitForFunction(v => location.hash === "#" + v, view);
      await page.waitForTimeout(400);
    }
    await page.keyboard.press("Control+k");
    await page.getByRole("dialog").first().waitFor().catch(() => {});
    await page.waitForTimeout(400);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    const interaction = await page.evaluate(start => ({
      longtasks: window.__perf.longtasks.filter(t => t.start >= start),
      events: window.__perf.events.filter(e => e.start >= start && ["click", "pointerup", "keydown", "pointerdown"].includes(e.name)),
    }), mark);
    return {
      firstContentMs: load.firstContent, domContentLoadedMs: load.domContentLoaded, injectedCssChars: load.css, api: settled,
      // DP04.25: the course date reads (one or more pages per course). Overlap is structural (it does not depend on the
      // machine): a waterfall shows as at most one read in flight at a time.
      ...(() => {
        const reads = settled.filter(r => r.path === "/api/student/course-notices");
        const span = reads.length ? Math.max(...reads.map(r => r.end)) - Math.min(...reads.map(r => r.start)) : 0;
        const overlap = Math.max(0, ...reads.map(r => reads.filter(o => o.start <= r.start && o.end > r.start).length));
        return { courseNoticeReads: reads.length, courseNoticesSpanMs: span, courseNoticesMaxInFlight: overlap };
      })(),
      scriptDurationMs: metrics.ScriptDuration * 1000, taskDurationMs: metrics.TaskDuration * 1000,
      longtasksToFirstContent: { count: load.longtasksToFirstContent.length, maxMs: Math.max(0, ...load.longtasksToFirstContent.map(t => t.duration)),
        totalMs: load.longtasksToFirstContent.reduce((n, t) => n + t.duration, 0) },
      interactionLongtasks: { count: interaction.longtasks.length, maxMs: Math.max(0, ...interaction.longtasks.map(t => t.duration)) },
      maxInteractionToPaintMs: Math.max(0, ...interaction.events.map(e => e.duration)),
      interactions: interaction.events.length,
    };
  } finally { await context.close(); fixture.close(); }
}

const median = xs => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
export async function runPerformance(runs = RUNS) {
  const browser = await chromium.launch({ headless: true });
  try {
    const profiles = {
      phone: { viewport: { width: 390, height: 844 }, cpu: 4 },
      desktop: { viewport: { width: 1440, height: 900 }, cpu: 1 },
    };
    const results = {};
    for (const [name, profile] of Object.entries(profiles)) {
      const samples = [];
      for (let i = 0; i < runs; i++) samples.push(await measure(browser, profile));
      const pick = key => median(samples.map(s => typeof key === "function" ? key(s) : s[key]));
      results[name] = { cpuThrottle: profile.cpu, viewport: profile.viewport, runs,
        firstContentMs: pick("firstContentMs"), scriptDurationMs: pick("scriptDurationMs"), taskDurationMs: pick("taskDurationMs"),
        longtaskMaxToFirstContentMs: pick(s => s.longtasksToFirstContent.maxMs), longtaskTotalToFirstContentMs: pick(s => s.longtasksToFirstContent.totalMs),
        interactionLongtaskMaxMs: pick(s => s.interactionLongtasks.maxMs), interactionLongtaskCount: pick(s => s.interactionLongtasks.count),
        maxInteractionToPaintMs: pick("maxInteractionToPaintMs"), injectedCssChars: pick("injectedCssChars"),
        courseNoticeReads: pick("courseNoticeReads"), courseNoticesSpanMs: pick("courseNoticesSpanMs"), courseNoticesMaxInFlight: pick("courseNoticesMaxInFlight") };
    }
    const modelledTransferMs = Math.round(SLOW_4G.rttMs * 2 + documentBytes.htmlGzip * 8 / SLOW_4G.downKbps);
    return {
      environment: { name: process.env.LMS_PERF_ENV ?? "unnamed", node: process.version, chromium: browser.version(), cpus: cpus().length,
        cpuModel: cpus()[0]?.model ?? "", memGB: Math.round(totalmem() / 2 ** 30) },
      commit: (() => { try { return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(); } catch { return "unknown"; } })(),
      document: { ...documentBytes, modelledSlow4GTransferMs: modelledTransferMs }, results,
    };
  } finally { await browser.close(); }
}

/** Budget check (`--check`): byte budgets always apply (the build is deterministic); timing budgets only in the named
 *  environment they were measured in, since numbers are not comparable across machines. Returns the exceeded budgets. */
export function overBudget(report, budgets) {
  const over = [];
  for (const [key, max] of Object.entries(budgets.document))
    if (!(report.document[key] <= max)) over.push(`document.${key} ${report.document[key]} > ${max}`);
  // Structural minimums hold on any machine (DP04.25: independent course reads must overlap).
  for (const [profile, mins] of Object.entries(budgets.minimums ?? {})) for (const [key, min] of Object.entries(mins))
    if (!(report.results[profile][key] >= min)) over.push(`${profile}.${key} ${report.results[profile][key]} < ${min}`);
  if (report.environment.name !== budgets.environment) return over;
  for (const profile of ["phone", "desktop"]) for (const [key, max] of Object.entries(budgets[profile]))
    if (!(report.results[profile][key] <= max)) over.push(`${profile}.${key} ${Math.round(report.results[profile][key])} > ${max}`);
  return over;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const report = await runPerformance();
  console.log(JSON.stringify(report, null, 2));
  const out = flag("out", null);
  if (out) await writeFile(out, JSON.stringify(report, null, 2) + "\n");
  assert.ok(report.results.phone.firstContentMs > 0);
  if (args.includes("--check")) {
    const budgets = JSON.parse(await readFile(new URL("./web-performance-budgets.json", import.meta.url), "utf8"));
    const over = overBudget(report, budgets);
    if (report.environment.name !== budgets.environment)
      console.log(`timing budgets skipped: measured in "${report.environment.name}", budgets belong to "${budgets.environment}" (set LMS_PERF_ENV)`);
    if (over.length) { console.error("OVER BUDGET\n  " + over.join("\n  ")); process.exitCode = 1; }
    else console.log("PASS performance budgets (" + (report.environment.name === budgets.environment ? "bytes and timings" : "bytes only") + ")");
  }
}
