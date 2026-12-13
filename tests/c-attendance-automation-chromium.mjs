// U34.1: option C's attendance opt-in at 1440 and 390. 설정 holds one switch per course whose wording says attendance
// runs only once the browser runtime is connected; the switch is keyboard reachable, shows the version and the term end,
// and turning it off revokes. A course page shows the opt-in state and the (empty) attempt history, read-only. 오늘 never
// mentions it. DP04.27: a 401 on a pressed switch shows the shared expired block, and pressing it again after signing in
// sends the same request id. Build apps/web first; the student API is synthetic and same-origin.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://c-attendance.invalid";
const A = "2026-2/TST1001/01", B = "2026-2/TST1002/01", OPAQUE = "test-opaque-course";
const COURSES = [{ id: A, name: "테스트 과목 A", schedule: "월 1-2", room: null }, { id: B, name: "테스트 과목 B", schedule: null, room: null },
  { id: OPAQUE, name: "테스트 과목 C", schedule: null, room: null }];
// U87: the server writes UTC instants (toISOString); these cross KST midnight, so a UTC slice would show the day before
const NOW = new Date("2026-12-05T01:00:00Z"), END = "2026-12-30T15:30:00Z"; // 12/31 00:30 KST
const RUNTIME = "브라우저 런타임이 연결된 뒤에만";

function api() {
  const optIns = new Map(), sent = [];
  let expireNext = false;
  const answer = (body) => {
    if (body.action === "list") return [200, { courses: COURSES.map(c => ({ courseId: c.id, name: c.name, eligible: c.id !== OPAQUE,
      optIn: optIns.get(c.id) ?? null, attempts: [] })) }];
    sent.push({ action: body.action, requestId: body.requestId });
    if (expireNext) { expireNext = false; return [401, { status: "sign_in_required" }]; }
    const current = optIns.get(body.courseId) ?? null, at = "2026-12-04T15:30:00Z"; // 12/05 00:30 KST
    if (body.action === "grant") {
      if (current && current.revokedAt === null) return [200, { optIn: current, changed: false }];
      const next = { courseKey: body.courseId, term: "2026-2", action: "online-attendance", version: (current?.version ?? 0) + 1,
        grantedAt: at, expiresAt: END, revokedAt: null };
      optIns.set(body.courseId, next); return [200, { optIn: next, changed: true }];
    }
    if (!current || current.revokedAt !== null) return [200, { optIn: current, changed: false }];
    const next = { ...current, version: current.version + 1, revokedAt: at };
    optIns.set(body.courseId, next); return [200, { optIn: next, changed: true }];
  };
  return { sent, answer, expire() { expireNext = true; } };
}

async function open(browser, width, view, state) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  await page.clock.install({ time: NOW });
  const errors = []; page.on("pageerror", e => errors.push(String(e)));
  await page.route("**/*", route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
    if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: null, credential: "sealed",
      verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
    if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: COURSES, updatedAt: "2026-12-05T00:40:00.000Z" } });
    if (url.pathname === "/api/student/attendance-automation" && request.method() === "POST") {
      const [status, json] = state.answer(request.postDataJSON()); return route.fulfill({ status, json });
    }
    return route.fulfill({ status: 503, json: {} });
  });
  await page.goto(`${origin}/?ui=c&onboarding=0#${view}`);
  return { ctx, page, errors };
}
const squash = text => text.replace(/\s+/g, " ").trim();
async function fits(page, width) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, `no horizontal scroll at ${width} (${overflow}px)`);
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
let n = 0;
try {
  for (const width of [1440, 390]) {
    // 설정: wording, rows, a keyboard grant and revoke, and the ineligible course held off.
    {
      const state = api(), { ctx, page, errors } = await open(browser, width, "settings", state);
      try {
        const pane = page.locator("#v-settings .at-pane");
        await pane.locator("[data-at-state=ready]").waitFor();
        assert.match(squash(await pane.innerText()), new RegExp(RUNTIME));
        const rowA = pane.locator(`[data-at-course="${A}"]`), switchA = rowA.locator("[data-at-switch]");
        assert.equal(await pane.locator(".at-row").count(), 3);
        assert.equal(await pane.locator(`[data-at-course="${OPAQUE}"] [data-at-switch]`).getAttribute("aria-disabled"), "true");
        assert.match(squash(await pane.locator(`[data-at-course="${OPAQUE}"]`).innerText()), /학기 끝을 알 수 없는 과목이라 켤 수 없어요/);
        assert.match(squash(await rowA.innerText()), /꺼짐 · 아직 켠 적 없어요 · 시도 기록 0건/);
        await switchA.focus();
        await page.keyboard.press("Enter");
        await page.waitForFunction(id => document.querySelector(`[data-at-course="${id}"] [data-at-switch]`)?.getAttribute("aria-checked") === "true", A);
        assert.match(squash(await rowA.innerText()), /켜짐 · 버전 1 · 2026-12-31까지/);
        assert.equal(await page.evaluate(() => document.activeElement?.closest("[data-at-course]")?.getAttribute("data-at-course")), A,
          "focus stays on the switch the student pressed");
        await page.keyboard.press("Space");
        await page.waitForFunction(id => document.querySelector(`[data-at-course="${id}"] [data-at-switch]`)?.getAttribute("aria-checked") === "false", A);
        assert.match(squash(await rowA.innerText()), /꺼짐 · 버전 2에서 철회했어요 \(2026-12-05\)/);
        await pane.locator(`[data-at-course="${OPAQUE}"] [data-at-switch]`).focus();
        await page.keyboard.press("Enter");
        await page.waitForTimeout(300);
        assert.deepEqual(state.sent.map(s => s.action), ["grant", "revoke"], "the ineligible switch sends nothing");
        await fits(page, width);
        assert.deepEqual(errors, []);
        n++;
      } finally { await ctx.close(); }
    }
    // DP04.27: the session expires under a pressed switch; the retry is the same request.
    {
      const state = api(), { ctx, page, errors } = await open(browser, width, "settings", state);
      try {
        const pane = page.locator("#v-settings .at-pane");
        await pane.locator("[data-at-state=ready]").waitFor();
        state.expire();
        const switchB = pane.locator(`[data-at-course="${B}"] [data-at-switch]`);
        await switchB.click();
        await pane.locator(".lms-expired").waitFor();
        const text = squash(await pane.innerText());
        assert.match(text, /로그인이 만료되었어요/);
        assert.ok(await pane.getByRole("button", { name: "다시 로그인" }).isVisible());
        assert.doesNotMatch(text, /오류가 발생|알 수 없는 오류/);
        assert.equal(await switchB.getAttribute("aria-checked"), "false");
        await switchB.click();
        await page.waitForFunction(id => document.querySelector(`[data-at-course="${id}"] [data-at-switch]`)?.getAttribute("aria-checked") === "true", B);
        assert.equal(state.sent.length, 2);
        assert.equal(state.sent[1].requestId, state.sent[0].requestId, "the retry after signing in reuses the request id");
        await fits(page, width);
        assert.deepEqual(errors, []);
        n++;
      } finally { await ctx.close(); }
    }
    // The course page: state and empty history, read-only; 오늘 never mentions attendance automation.
    {
      const state = api();
      state.answer({ action: "grant", courseId: A, requestId: "test-seed" });
      const { ctx, page, errors } = await open(browser, width, `courses/${encodeURIComponent(A)}`, state);
      try {
        const section = page.locator("#v-courses .cp-attend");
        await section.getByRole("heading", { name: "출석 시도 기록" }).waitFor();
        await page.waitForFunction(() => !document.querySelector("#v-courses .cp-attend")?.textContent?.includes("확인 중"));
        const text = squash(await section.innerText());
        assert.match(text, /켜짐 · 버전 1 · 2026-12-31까지/);
        assert.match(text, new RegExp(RUNTIME));
        assert.match(text, /아직 출석 시도 기록이 없어요/);
        assert.equal(await section.locator("[data-at-switch], input, button").count(), 0, "the course page only reads");
        assert.equal(await section.locator('a[href="#settings"]').count(), 1);
        await fits(page, width);
        await page.evaluate(() => { location.hash = "#today"; });
        await page.waitForTimeout(600);
        assert.doesNotMatch(await page.locator("#v-today").innerText(), /출석 자동화/);
        assert.deepEqual(errors, []);
        n++;
      } finally { await ctx.close(); }
    }
  }
  console.log(`PASS: option C attendance opt-in — settings switch, DP04.27 expiry, course history (${n}/6 width × case).`);
} finally { await browser.close(); }
