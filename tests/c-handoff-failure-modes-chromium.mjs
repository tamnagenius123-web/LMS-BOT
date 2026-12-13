// DP04.8: the school-login handoff (connection panel, #833) under every failure mode, at 1440 and 390, over the shared
// injection helper. Build first (node apps/web/build.mjs), then: node --import tsx tests/c-handoff-failure-modes-chromium.mjs
// Opening fails → the panel says it cannot start now, no form, nothing leaked, focus kept. Resuming fails → the lease
// and the form stay, the alert says the result is unknown, focus on the emptied password field, nothing leaked.
// Synthetic data only.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { FAILURE_MODES, LOADING, leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://handoff-failure.invalid";
const NEEDS = { state: "needs_user_action", loginId: "test-student", credential: "absent",
  verification: { status: "needs_user_action", reason: "테스트 학교 응답: 추가 인증이 필요합니다. (합성 사유)" },
  collection: { status: "not_started", reason: null }, updatedAt: null };
const LEASE = { state: "open", handoffId: "test-lease", reason: "needs_user_action", detail: "", openedAt: "2026-09-15T01:00:00Z",
  deadline: "2026-09-15T01:30:00Z", browserAttached: false };
const NONE = { state: "none", handoffId: null, reason: null, detail: null, openedAt: null, deadline: null, browserAttached: false };

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const rows = [];
const record = (name, label, ok, detail = "") => { rows.push(ok); if (!ok) console.log(`FAIL [${name}] ${label}${detail ? "  — " + detail : ""}`); };
try {
  for (const phase of ["open", "resume"]) for (const mode of FAILURE_MODES) for (const width of [1440, 390]) {
    const name = `${phase}-${mode}-${width}`;
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
    let opened = false;
    const net = await mountLiveApp(context, { html, origin, answer: (method, path) =>
      path === "/api/student/connection" ? [200, NEEDS]
        : path === "/api/student/login-handoff" && method === "GET" ? [200, opened ? LEASE : NONE]
        : path === "/api/student/login-handoff" ? (opened = true, [200, { status: "open", handoff: LEASE }]) : undefined });
    const page = await context.newPage(), errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(`${origin}/?onboarding=0#settings`);
    const panel = page.locator("#live-connection");
    await panel.getByText("학교 로그인을 직접 마쳐 주세요.", { exact: true }).waitFor();
    const empty = () => ({});
    if (phase === "open") net.fail(["/api/student/login-handoff*"], mode, empty);
    await panel.getByRole("button", { name: "학교 사이트에서 로그인 마치기", exact: true }).click();
    if (phase === "resume") {
      await panel.locator("input[type=password]").waitFor();
      net.fail(["/api/student/login-handoff/resume"], mode, empty);
      await panel.locator("input[type=password]").fill("test-password-not-real");
      await panel.locator("input[type=password]").press("Enter");
    }
    await page.waitForTimeout(1500);
    const text = await page.evaluate(() => document.body.innerText);
    record(name, "leak: no raw error body, key or tenant id", !leaked(text));
    record(name, "settled: no loading sentence left", !text.split("\n").some(l => LOADING.test(l)), text.split("\n").filter(l => LOADING.test(l)).join(" | "));
    if (phase === "open") {
      record(name, "honest: says the handoff cannot start now", /지금은 학교 로그인 인계를 시작할 수 없어요/.test(text));
      record(name, "no form is opened for a lease that does not exist", !(await panel.locator("form").isVisible()));
    } else {
      record(name, "honest: the result is unknown (never resumed)", /인계 결과를 확인하지 못했어요|학교 로그인이 아직 확인되지 않았어요/.test(text)
        && !/계정이 연결되어 있어요/.test(text));
      record(name, "kept: the lease and the form stay for another try", await panel.locator("form").isVisible()
        && /까지 이어서 진행할 수 있어요/.test(text));
      record(name, "focus: the emptied password field", await page.evaluate(() => document.activeElement?.getAttribute("type") === "password"
        && document.activeElement?.value === ""));
      record(name, "the password is never on the page", !text.includes("test-password-not-real"));
    }
    record(name, "focus is on a connected element", await page.evaluate(() => !!document.activeElement?.isConnected));
    record(name, "no page errors", errors.length === 0, errors.join(" | "));
    await context.close();
  }
} finally {
  await browser.close();
}
const failed = rows.filter(ok => !ok).length;
console.log(`${rows.length - failed}/${rows.length} ok · ${failed} failed`);
assert.equal(failed, 0);
