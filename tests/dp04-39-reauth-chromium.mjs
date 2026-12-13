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

/** One student with a collected assignment, signed in, with 원문 보기 open on it. */
async function setup(width) {
  const fixture = studentCollectionFixture(), auditDb = nodeSqlitePort();
  fixture.env.AUDIT = new SqliteAudit(auditDb.sql);
  const counts = { verifications: 0, connects: 0 };
  const verify = fixture.env.LMS_VERIFY;
  fixture.env.LMS_VERIFY = { async verify(tenant, user, material) {
    counts.verifications++;
    return material.password === "wrong-password" ? { status: "rejected", reason: "합성 거절: 비밀번호가 맞지 않아요" } : verify.verify(tenant, user, material);
  } };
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
  counts.verifications = 0;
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
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/student/connect" && request.method() === "POST") counts.connects++;
    const response = await app.fetch(new Request(url, { method: request.method(), headers: await request.allHeaders(),
      body: request.postData() }), fixture.env);
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  await page.goto(origin + "/?onboarding=0#settings");
  await Promise.all([page.waitForResponse(r => new URL(r.url()).pathname === "/api/student/collect"),
    page.getByRole("region", { name: "학생 계정 연결", exact: true }).getByRole("button", { name: "수집 시작", exact: true }).click()]);
  await page.evaluate(() => { location.hash = "#today"; window.__accountChanged = 0;
    document.addEventListener("lms-account-changed", () => { window.__accountChanged++; }); });
  await page.getByRole("region", { name: "새로 온 것", exact: true }).locator("article").filter({ hasText: title })
    .getByRole("button", { name: "본문 열기" }).click();
  const modal = page.getByRole("dialog", { name: "원문 보기" }), section = modal.getByRole("region", { name: "과제 초안" });
  const endSession = async () => authoritySignOutPorts(fixture.env).revokeSession(owner.tenantId, owner.userId, await sessionDigest(token));
  const close = async () => { await context.close(); fixture.close(); auditDb.close(); };
  return { page, modal, section, counts, token, context, endSession, close };
}
const gate = page => page.locator(".lms-gate[role=dialog]");
const focusIn = (page, selector) => page.evaluate(sel => !!document.activeElement?.closest(sel), selector);
/** 다시 로그인 by keyboard, then the gate's own checks. */
async function signInAgain(t, width, label) {
  const again = t.modal.getByRole("button", { name: "다시 로그인" });
  await again.waitFor(); await again.focus(); await t.page.keyboard.press("Enter");
  await t.page.waitForTimeout(800);
  const g = gate(t.page), password = g.getByLabel(/비밀번호/);
  record(`${width} ${label}: the gate is visible above the dialog`, await g.isVisible().catch(() => false));
  record(`${width} ${label}: keyboard focus is in the gate`, await focusIn(t.page, ".lms-gate"));
  record(`${width} ${label}: the connection was read again and the password field is offered`, await password.isVisible().catch(() => false));
  return { g, password, again };
}
async function submit(t, g, password, value) {
  await password.fill(value);
  const id = g.getByLabel(/아이디|학번/).first();
  if (await id.inputValue().catch(() => "") === "") await id.fill("synthetic-student");
  await Promise.all([t.page.waitForResponse(r => new URL(r.url()).pathname === "/api/student/connect"), password.press("Enter")]);
  await t.page.waitForTimeout(1200);
}

/** A first draft open (the student's work): cancel and a refused sign-in keep it; one good submit is an account change. */
async function withDraft(width) {
  const t = await setup(width);
  try {
    await t.section.getByRole("button", { name: "과제 원문을 내 모델에 보내 초안 만들기" }).click();
    await t.section.getByText(body, { exact: true }).waitFor();
    await t.endSession();
    await t.section.getByRole("button", { name: /다듬기/ }).click();
    let s = await signInAgain(t, width, "draft");
    record(`${width} draft: the gate says the sign-in closes this dialog, before any submit`, await s.g.getByText("로그인하면 새 세션이 시작되고").isVisible().catch(() => false));
    // 1a. cancel: untouched, focus back on 다시 로그인
    await t.page.keyboard.press("Escape"); await t.page.waitForTimeout(400);
    record(`${width} cancel: the dialog and the draft are untouched`, await t.modal.isVisible() && await t.section.getByText(body, { exact: true }).isVisible());
    record(`${width} cancel: focus is back on 다시 로그인`, await t.page.evaluate(() => document.activeElement?.textContent === "다시 로그인"));
    // 1b. a refused sign-in: untouched, focus back on 다시 로그인 after closing the gate
    s = await signInAgain(t, width, "refused");
    if (process.env.DEBUG39) await t.page.evaluate(() => {
      const d = [...document.querySelectorAll("dialog")].find(x => x.open);
      const orig = d.close.bind(d); d.close = (...a) => { window.__closeStack = new Error().stack; return orig(...a); };
      d.addEventListener("close", () => { window.__closed = (window.__closeStack ?? "event") + ""; });
    });
    await submit(t, s.g, s.password, "wrong-password");
    if (process.env.DEBUG39) console.log("DEBUGCLOSE", JSON.stringify(await t.page.evaluate(() => (window.__closed ?? "not closed"))));
    record(`${width} refused: the dialog and the draft are untouched`, await t.modal.isVisible() && await t.section.getByText(body, { exact: true }).isVisible());
    record(`${width} refused: no account change`, await t.page.evaluate(() => window.__accountChanged) === 0);
    await t.page.keyboard.press("Escape"); await t.page.waitForTimeout(400);
    record(`${width} refused: focus is back on 다시 로그인`, await t.page.evaluate(() => document.activeElement?.textContent === "다시 로그인"));
    // 3. one good submit: signed in, an account change, nothing of the earlier account on screen
    s = await signInAgain(t, width, "success");
    await submit(t, s.g, s.password, "synthetic-password");
    record(`${width} success: each student submit is one connect and one school verification (no automatic second submit)`,
      t.counts.connects === 2 && t.counts.verifications === 2, `connects ${t.counts.connects} verifications ${t.counts.verifications}`);
    record(`${width} success: a live session again`, (await t.context.cookies()).some(c => c.name === "__Host-lms-session" && c.value !== t.token));
    record(`${width} success: lms-account-changed fired`, await t.page.evaluate(() => window.__accountChanged) >= 1);
    await t.page.keyboard.press("Escape"); await t.page.waitForTimeout(800);
    const text = await t.page.evaluate(() => document.body.innerText);
    record(`${width} success: the dialog closed and the earlier account's draft is not on screen`, !await t.modal.isVisible() && !text.includes(body));
  } finally { await t.close(); }
}

/** Nothing of the student's in the dialog yet: the gate does not warn. */
async function withoutDraft(width) {
  const t = await setup(width);
  try {
    await t.modal.locator(".lms-source__text").click(); // the student is on the page when the session ends (a later focus return re-checks the account, DP04.19)
    await t.endSession();
    await t.section.getByRole("button", { name: "과제 원문을 내 모델에 보내 초안 만들기" }).click();
    const s = await signInAgain(t, width, "empty");
    record(`${width} empty: no close-warning when the dialog holds no work`, await s.g.getByText("로그인하면 새 세션이 시작되고").count() === 0);
    // DP04.17 #1396: Back closes the gate first (its entry was pushed last), then the dialog on the next press.
    await t.page.goBack(); await t.page.waitForTimeout(500);
    record(`${width} back: the first Back closes the gate and keeps the dialog`, !await gate(t.page).isVisible().catch(() => false) && await t.modal.isVisible());
    await t.page.goBack(); await t.page.waitForTimeout(500);
    record(`${width} back: the second Back closes the dialog`, !await t.modal.isVisible());
  } finally { await t.close(); }
}

try {
  for (const width of [1440, 390]) {
    try { await withDraft(width); await withoutDraft(width); } catch (error) { record(`${width}: ran to the end`, false, String(error).split("\n").filter(l => /waiting for/.test(l)).join(" ").slice(0, 300) || String(error).split("\n")[0]); }
  }
} finally { await browser.close(); globalThis.fetch = originalFetch; }
const passed = rows.filter(Boolean).length;
console.log(`\n${passed}/${rows.length} passed`);
if (passed !== rows.length) process.exitCode = 1;
