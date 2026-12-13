// DP04.5 slice 2: an offline -> online round trip in the built live app (option C, the default), against stubbed gateway
// answers (synthetic only). Build first (node apps/web/build.mjs), then: node --import tsx tests/live-offline-chromium.mjs
// Offline: the stored timetable stays on screen and the screen says it is offline. Online: one settle later, the
// connection is read exactly once (no request storm from flapping), and the offline words go away.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://live-offline.invalid";
const connection = { state: "connected", loginId: "synthetic-offline-student", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null };
const overview = { status: "ready", updatedAt: null, courses: [{ id: "2026-2:CSE2010:01", name: "자료구조", schedule: "월 3-4 · 화 3-4 · 수 3-4 · 목 3-4 · 금 3-4", room: null }] };

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  const reads = [], errors = [];
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", locale: "ko-KR" });
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/") return route.fulfill({ status: 200, contentType: "text/html", body: html });
    reads.push(url.pathname);
    if (url.pathname === "/api/student/connection") return route.fulfill({ json: connection });
    if (url.pathname === "/api/student/overview") return route.fulfill({ json: overview });
    return route.fulfill({ status: 404, json: { status: "not_found" } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6_000);
  page.on("pageerror", error => errors.push(error.message));
  const shot = name => process.env.SHOT_DIR ? page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` }) : null;
  const text = () => page.evaluate(() => document.body.innerText);

  await page.goto(origin + "/?onboarding=0#today");
  await page.waitForFunction(() => document.body.innerText.includes("자료구조"));
  assert.doesNotMatch(await text(), /오프라인/);
  await page.waitForTimeout(500);

  await context.setOffline(true);
  await page.waitForFunction(() => document.body.innerText.includes("오프라인"));
  assert.match(await text(), /자료구조/, "the stored timetable stays on screen while offline");
  await shot("offline-390-today");

  const before = reads.filter(path => path === "/api/student/connection").length;
  // Flapping: three online/offline swaps inside the settle time send nothing.
  for (let i = 0; i < 3; i++) { await context.setOffline(false); await page.waitForTimeout(100); await context.setOffline(true); }
  await page.waitForTimeout(400);
  assert.equal(reads.filter(path => path === "/api/student/connection").length, before, "no read while the network flaps");
  await context.setOffline(false);
  await page.waitForFunction(() => !document.body.innerText.includes("오프라인"));
  await page.waitForTimeout(2_200);
  const after = reads.filter(path => path === "/api/student/connection").length - before;
  assert.ok(after >= 1 && after <= 2, `the reconnect reads the connection once (the section's own reload may be the second): ${after}`);
  assert.match(await text(), /자료구조/);
  await shot("online-390-today");

  assert.deepEqual(errors, []);
  console.log(`PASS offline -> online: stored timetable kept, offline said, ${after} connection read(s) after the reconnect`);
} finally {
  await browser.close();
}
