// Proof that tests/live-failure-injection.mjs does what DP04.8 and DP04.9 rely on: the full scenario renders, a failed
// path answers with the mode it was given (and its body carries the sentinel), heal() restores it, and calls are recorded.
// Build first (node apps/web/build.mjs), then: node --import tsx tests/live-failure-injection-smoke-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { LEAK_SENTINEL, leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://failure-injection.invalid";
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
  const net = await mountLiveApp(context, { html, origin });
  const page = await context.newPage();
  const probe = path => page.evaluate(async p => {
    try { const r = await fetch(p, { method: "POST", body: "{}" }); return { status: r.status, text: await r.text() }; }
    catch (e) { return { error: String(e) }; }
  }, path);
  await page.goto(origin + "/?onboarding=0#today");
  await page.waitForFunction(() => document.body.innerText.includes("테스트 과목 A"));
  assert.equal((await probe("/api/student/usage")).status, 200, "the full scenario answers");
  for (const mode of ["401", "403", "409", "503"]) {
    net.fail(["/api/student/usage"], mode);
    const r = await probe("/api/student/usage");
    assert.equal(r.status, Number(mode));
    assert.ok(r.text.includes(LEAK_SENTINEL) && leaked(r.text), `${mode} carries the sentinel`);
  }
  for (const mode of ["timeout", "offline"]) { net.fail(["/api/student/*"], mode); assert.ok((await probe("/api/student/usage")).error, mode); }
  net.fail(["/api/student/usage"], "empty", () => ({ empty: true }));
  assert.deepEqual(JSON.parse((await probe("/api/student/usage")).text), { empty: true });
  net.heal();
  assert.equal((await probe("/api/student/usage")).status, 200, "heal() restores the scenario");
  assert.ok(net.calls.includes("POST /api/student/usage") && net.calls.includes("GET /api/student/connection"));
  assert.equal(leaked(await page.evaluate(() => document.body.innerText)), false);
  console.log("PASS live-failure-injection: modes, sentinel, wildcard paths, empty body, heal, call log");
} finally {
  await browser.close();
}
