// DP04.39: signing in again after a server-ended session, through the real gateway in process (synthetic fixtures).
// The student has a first assignment draft open in 원문 보기; the server ends the session; 다시 로그인 (keyboard) from
// inside the dialog must leave the connect gate reachable and focused with the password field; ONE student submit
// signs in (no automatic second school login submit, F1-R5); the dialog and its draft are still there afterwards.
// node apps/web/build.mjs, then node --import tsx tests/dp04-39-reauth-chromium.mjs (1440 and 390)
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.ts";
import { SqliteAudit } from "../packages/vault/src/sql-audit.ts";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.ts";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { studentCollectionFixture, COLLECTION_ORIGIN as origin } from "./student-collection-fixture.ts";
import { sessionDigest } from "../workers/gateway/src/browser-auth.ts";
import { authoritySignOutPorts } from "../workers/gateway/src/durable/authority-env.ts";
import { paidReply } from "../workers/gateway/src/durable/domain-paid-funding.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const app = withStudentWeb(gateway, () => html);
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const title = "합성 과제 원문", quote = "실험 결과를 두 문장으로 정리하세요.";
const original = "실험 🧪\n" + quote, body = "합성 실험 결과를 정리했습니다.";
const header = { itemId: "assignment-1", kind: "assignment", modifiedAt: "2099-01-01T00:00:00Z" };
const rows = [];
const record = (label, ok, detail = "") => { rows.push(ok); console.log(`${ok ? "ok  " : "FAIL"} ${label}${!ok && detail ? "  — " + detail : ""}`); };
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("unexpected external request"); };
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });

async function run(width) {
  const fixture = studentCollectionFixture(), auditDb = nodeSqlitePort();
  try {
    fixture.env.AUDIT = new SqliteAudit(auditDb.sql);
    let verifications = 0;
    const verify = fixture.env.LMS_VERIFY;
    fixture.env.LMS_VERIFY = { async verify(...args) { verifications++; return verify.verify(...args); } };
    const school = fixture.collectorEnv.STUDENT_COLLECTION_SOURCE;
    fixture.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
      const capture = await school.open(owner);
      return { ...capture, source: {
        async list(target) { return { items: target.sourceId === "synthetic-source-101" ? [header] : [], nextCursor: null }; },
        async body(target) { return { ...target, ...header, title, body: original, bodyFetched: true, attachments: [],
          sourceLocator: "https://school.synthetic.invalid/assignment-1" }; },
      } };
    } };
    const cookie = await fixture.connect(), owner = await fixture.owner(cookie), token = cookie.slice(cookie.indexOf("=") + 1);
    verifications = 0;
    const secret = fixture.env.USER_SECRET.get(fixture.env.USER_SECRET.idFromName(await authorityName("secret", owner.tenantId)));
    secret.assignmentDraftReady = async () => true;
    secret.generateAssignmentDraft = async (tenant, user, request) => paidReply(async () => {
      const start = original.indexOf(quote);
      return { provider: "openai", model: "synthetic", effort: request.effort,
        text: JSON.stringify({ body, evidence: [{ start, end: start + quote.length, text: quote }] }),
        receipt: { providerRequestId: "synthetic", inputTokens: 10, outputTokens: 4, accountedUSD: 0, accounting: "conservative-upper-bound" } };
    });
    const context = await browser.newContext({ serviceWorkers: "block", reducedMotion: "reduce", viewport: { width, height: width > 800 ? 900 : 844 } });
    await context.addCookies([{ name: "__Host-lms-session", value: token, url: origin, secure: true, httpOnly: true, sameSite: "Strict" }]);
    const connects = [];
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/api/student/connect") connects.push(request.method());
      const response = await app.fetch(new Request(url, { method: request.method(), headers: await request.allHeaders(),
        body: request.postData() }), fixture.env);
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    if (process.env.DEBUG39) { page.on("pageerror", e => console.log("PAGEERROR", e.message)); page.on("console", m => console.log("CONSOLE", m.text().slice(0, 200))); }
    await page.goto(origin + "/?onboarding=0#settings");
    const connection = page.getByRole("region", { name: "학생 계정 연결", exact: true });
    await Promise.all([page.waitForResponse(r => new URL(r.url()).pathname === "/api/student/collect"),
      connection.getByRole("button", { name: "수집 시작", exact: true }).click()]);
    await page.evaluate(() => { location.hash = "#today"; });
    const card = page.getByRole("region", { name: "새로 온 것", exact: true }).locator("article").filter({ hasText: title });
    await card.getByRole("button", { name: "본문 열기" }).click();
    const modal = page.getByRole("dialog", { name: "원문 보기" });
    const section = modal.getByRole("region", { name: "과제 초안" });
    await section.getByRole("button", { name: "과제 원문을 내 모델에 보내 초안 만들기" }).click();
    await section.getByText(body, { exact: true }).waitFor().catch(async error => {
      throw new Error("first draft missing: " + (await section.innerText()).replace(/\s+/g, " ").slice(0, 200));
    });
    // The server ends the session (sign-out elsewhere, expiry); the browser still holds the cookie.
    await authoritySignOutPorts(fixture.env).revokeSession(owner.tenantId, owner.userId, await sessionDigest(token));
    await section.getByRole("button", { name: /다듬기/ }).click();
    const again = modal.getByRole("button", { name: "다시 로그인" });
    await again.waitFor();
    await again.focus(); await page.keyboard.press("Enter");
    const gate = page.locator(".lms-gate[role=dialog]");
    await page.waitForTimeout(800);
    if (process.env.DEBUG39) console.log("DEBUG", JSON.stringify(await page.evaluate(() => ({
      dialogs: [...document.querySelectorAll("dialog")].map(d => ({ open: d.open, label: d.getAttribute("aria-label") ?? d.querySelector("h2,h1")?.textContent, hasGate: !!d.querySelector(".lms-gate") })),
      gates: document.querySelectorAll(".lms-gate").length, host: document.querySelector("#lms-onboarding")?.parentElement?.tagName,
      hostHidden: document.querySelector("#lms-onboarding")?.hidden, active: document.activeElement?.outerHTML.slice(0, 120), hash: location.hash }))));
    record(`${width}: the gate is visible above the dialog`, await gate.isVisible().catch(() => false));
    const password = gate.getByLabel(/비밀번호/);
    record(`${width}: the gate offers the password field (the connection was read again)`, await password.isVisible().catch(() => false));
    const focusInGate = await page.evaluate(() => !!document.activeElement?.closest(".lms-gate"));
    record(`${width}: keyboard focus is in the gate`, focusInGate);
    let reachable = false;
    try { await password.fill("synthetic-password", { timeout: 3000 }); reachable = true; } catch { /* inert or covered */ }
    record(`${width}: the password field can be typed into`, reachable);
    if (reachable) {
      const id = gate.getByLabel(/아이디|학번/).first();
      if (await id.inputValue().catch(() => "") === "") await id.fill("synthetic-student");
      await Promise.all([page.waitForResponse(r => new URL(r.url()).pathname === "/api/student/connect"), page.keyboard.press("Enter")]);
      await page.waitForTimeout(1500);
      record(`${width}: one student submit signs in (one connect, one school verification)`, connects.filter(m => m === "POST").length === 1 && verifications === 1,
        `connects ${connects.join(",")} verifications ${verifications}`);
      record(`${width}: the browser holds a live session again`, (await context.cookies()).some(c => c.name === "__Host-lms-session" && c.value !== token));
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
    }
    record(`${width}: the dialog is still open with the first draft (the kept input)`, await modal.isVisible() && await section.getByText(body, { exact: true }).isVisible().catch(() => false));
    record(`${width}: focus is back inside the dialog`, await page.evaluate(() => !!document.activeElement?.closest("dialog[open]")));
    await context.close();
  } finally { fixture.close(); auditDb.close(); }
}

try {
  for (const width of [1440, 390]) {
    try { await run(width); } catch (error) { record(`${width}: ran to the end`, false, String(error).split("\n").filter(l => /waiting for/.test(l)).join(" ").slice(0, 300) || String(error).split("\n")[0]); }
  }
} finally { await browser.close(); globalThis.fetch = originalFetch; }
const passed = rows.filter(Boolean).length;
console.log(`\n${passed}/${rows.length} passed`);
if (passed !== rows.length) process.exitCode = 1;
