// Explicit synthetic E2E: build the web app, then run with Playwright and LMS_CHROMIUM_BIN if needed.
// DP04.50: at 1440 and 390, each width on a fresh gateway fixture. The panel's connection actions are compared apart from
// the account area's sign-out pair (DP04.32), and at every state the pair shows exactly while this browser holds a live
// app session: never after an unverified submission, which issues none (#753).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { readAppSession, sessionDigest } from "../workers/gateway/src/browser-auth.ts";
import { authorityBrowserEnv } from "../workers/gateway/src/durable/authority-env.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { authorityFixture } from "./gateway-authority-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html);
const origin = "https://connection.invalid", loginId = "synthetic-connection-student";
const password = "synthetic-browser-fixture-only";
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
async function run(width) {
const fixture = authorityFixture();
try {
  let verification = "unavailable", collections = 0, receiptlessLegacy = false;
  const verifiedOwners = [], submissions = [], connectStatuses = [], origins = [], errors = [];
  const env = { ...fixture.env,
    LMS_VERIFY: { async verify(tenantId, userId) {
      verifiedOwners.push({ tenantId, userId });
      return verification === "verified" ? { status: "verified" }
        : { status: verification, reason: verification === "needs_user_action"
          ? "학교 승인 단계를 마쳐 주세요." : "synthetic verifier is temporarily unavailable" };
    } },
    COLLECT_DISPATCH: async (tenantId, userId) => {
      assert.deepEqual({ tenantId, userId }, verifiedOwners.at(-1));
      collections++;
      return { ok: true, result: { roundId: "synthetic-round-" + collections, sequence: collections, status: "collected",
        snapshotRef: { tenantId, artifactId: "synthetic-snapshot", revisionId: String(collections) },
        courses: [{ courseKey: "synthetic-course", status: "collected" }] } };
    },
  };
  const context = await browser.newContext({ viewport: { width, height: width > 500 ? 900 : 844 }, serviceWorkers: "block" });
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    origins.push(url.origin);
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/student/connect") submissions.push(request.postDataJSON().loginId);
    if (receiptlessLegacy && url.pathname === "/api/student/connection") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        state: "connected", loginId, credential: "sealed",
        verification: { status: "verified", reason: null },
        collection: { status: "committed", reason: null }, updatedAt: null,
      }) });
    }
    const response = await app.fetch(new Request(url, {
      method: request.method(), headers: await request.allHeaders(), body: request.postData(),
    }), env);
    if (url.pathname === "/api/student/connect") connectStatuses.push(response.status);
    return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5_000);
  page.on("pageerror", error => errors.push(error.message));
  const panel = page.getByRole("region", { name: "학생 계정 연결", exact: true });
  const idInput = panel.getByLabel("LMS 아이디", { exact: true });
  const passwordInput = panel.getByLabel("비밀번호", { exact: true });
  const connectButton = () => panel.getByRole("button", { name: "계정 연결", exact: true });
  const collectButton = () => panel.getByRole("button", { name: "수집 시작", exact: true });
  const cookie = async () => (await context.cookies(origin)).find(item => item.name === "__Host-lms-session");
  const session = async () => {
    const current = await cookie();
    assert.ok(current, "the browser must retain the server-issued secure session");
    const value = await readAppSession(current.value, authorityBrowserEnv(fixture.env).APP_SESSIONS);
    assert.ok(value);
    return value;
  };
  // DP04.50: the connection actions, without the sign-out pair; and whether the pair follows the session.
  const actions = () => panel.getByRole("button").evaluateAll(buttons => buttons.filter(b => !b.dataset.signOut).map(b => b.textContent));
  const signOutShown = () => panel.getByRole("group", { name: "로그아웃", exact: true }).isVisible();
  const holdsSession = async () => {
    const current = await cookie();
    return !!current && !!(await readAppSession(current.value, authorityBrowserEnv(fixture.env).APP_SESSIONS));
  };
  const pairFollowsSession = async where =>
    assert.equal(await signOutShown(), await holdsSession(), `${width} ${where}: 로그아웃 shows exactly while this browser holds a session`);
  const submit = async id => {
    await idInput.fill(id);
    await passwordInput.fill(password);
    await panel.getByRole("button", { name: "연결하기", exact: true }).click();
  };
  const disconnect = async () => {
    await panel.getByRole("button", { name: "연결 해제", exact: true }).click();
    assert.equal(await panel.locator("form").isVisible(), false);
    assert.equal(await passwordInput.inputValue(), "");
    await panel.getByText("학생 계정이 연결되어 있지 않아요.", { exact: true }).waitFor();
    assert.equal(await cookie(), undefined);
    assert.equal(await signOutShown(), false, "연결 해제 cleared the session, so 로그아웃 is gone");
    assert.equal(await collectButton().count(), 0);
    await connectButton().waitFor();
  };

  await page.goto(origin + "/?onboarding=0#settings");
  await connectButton().click();
  await submit(loginId);
  await panel.getByText("지금은 학교 로그인을 확인할 수 없어요.", { exact: true }).waitFor();
  assert.deepEqual(await actions(), ["로그인 다시 확인"]);
  await pairFollowsSession("unavailable verification");
  assert.equal(collections, 0);
  assert.equal(await passwordInput.inputValue(), "");
  assert.equal(await cookie(), undefined, "unverified authentication must not issue an app session");
  await panel.getByRole("button", { name: "로그인 다시 확인", exact: true }).click();
  assert.equal(await idInput.inputValue(), loginId);
  assert.equal(await passwordInput.inputValue(), "");

  verification = "needs_user_action";
  await submit(loginId);
  await panel.getByText("학교 승인 단계를 마쳐 주세요.", { exact: true }).waitFor();
  assert.deepEqual(await actions(), ["다시 연결하기", "학교 사이트에서 로그인 마치기"]);
  assert.equal(await cookie(), undefined);
  assert.equal(await signOutShown(), false, `${width}: no 로그아웃 after an unverified submission, which issued no session`);
  assert.equal(await passwordInput.inputValue(), "");
  assert.equal(collections, 0);
  await panel.getByRole("button", { name: "다시 연결하기", exact: true }).click();
  assert.equal(await idInput.inputValue(), loginId);
  assert.equal(await passwordInput.inputValue(), "");
  verification = "verified";
  await submit(loginId);
  await collectButton().waitFor();
  const verified = await session(), oldCookie = (await cookie()).value;
  assert.equal(await signOutShown(), true, `${width}: a verified submission issued a session, so 로그아웃 shows`);
  assert.deepEqual({ tenantId: verified.tenantId, userId: verified.userId }, verifiedOwners.at(-1));
  assert.equal(verified.studentMemoryVerified, true);
  assert.deepEqual(verified.enabledCapabilities, ["read-source"]);
  for (const pendingOwner of verifiedOwners.slice(0, -1))
    assert.notDeepEqual(verifiedOwners.at(-1), pendingOwner, "unverified input cannot select an earlier application owner");
  assert.deepEqual(submissions, [loginId, loginId, loginId]);
  await collectButton().click();
  await panel.getByText("수집이 완료됐어요.", { exact: true }).waitFor();
  assert.equal(collections, 1);
  receiptlessLegacy = true;
  await page.reload();
  await panel.getByText("이전 수집 결과를 확인할 수 없어요. 다시 수집해 주세요.", { exact: true }).waitFor();
  assert.equal(await panel.getByText("수집이 완료됐어요.", { exact: true }).count(), 0);
  assert.deepEqual(await actions(), ["다시 수집", "연결 해제"]);
  await pairFollowsSession("receiptless legacy read");
  receiptlessLegacy = false;
  await disconnect();

  // Passive reads preserve cookies. A revoked valid token is no session (DP04.39): one typed submit takes the cookieless
  // path, and its verified answer replaces the dead cookie. Credentials are never replayed automatically.
  for (const [index, staleCookie] of ["malformed-session", oldCookie].entries()) {
    const before = submissions.length;
    await context.addCookies([{ name: "__Host-lms-session", value: staleCookie, url: origin, secure: true, httpOnly: true }]);
    await page.reload();
    await connectButton().waitFor();
    assert.equal((await cookie()).value, staleCookie, "passive status reads must not clear a cookie");
    assert.equal(submissions.length, before);
    verification = index === 0 ? "unavailable" : "verified";
    await connectButton().click();
    const verificationsBefore = verifiedOwners.length;
    await submit("synthetic-recovery-" + index);
    if (index === 1) {
      await collectButton().waitFor();
      assert.equal(verifiedOwners.length, verificationsBefore + 1, "one school verification for one submit");
      assert.notEqual((await cookie()).value, staleCookie, "the verified answer replaces the dead cookie");
      assert.equal(await signOutShown(), true, `${width}: the new session offers 로그아웃`);
    }
    if (index === 0) {
      await panel.getByText("지금은 학교 로그인을 확인할 수 없어요.", { exact: true }).waitFor();
      assert.deepEqual(await actions(), ["로그인 다시 확인"]);
      await pairFollowsSession("stale cookie, unverified submission");
      assert.equal((await cookie()).value, staleCookie);
      assert.equal(await readAppSession(staleCookie, authorityBrowserEnv(fixture.env).APP_SESSIONS), null);
      assert.equal(connectStatuses.at(-1), 200);
      assert.equal(submissions.length, before + 1);
      await panel.getByRole("button", { name: "로그인 다시 확인", exact: true }).click();
      assert.equal(await idInput.inputValue(), "synthetic-recovery-" + index);
      assert.equal(await passwordInput.inputValue(), "");
      verification = "verified";
      await submit("synthetic-recovery-" + index);
    }
    await collectButton().waitFor();
    assert.equal(connectStatuses.at(-1), 200);
    assert.equal(submissions.length, before + (index === 0 ? 2 : 1), "only typed submits reach the gateway");
    assert.notEqual((await session()).tenantId, verified.tenantId);
    assert.equal(await passwordInput.inputValue(), "");
    await disconnect();
  }

  // Load an existing authenticated owner's sealed, pending connection through GET.
  const legacyToken = "c".repeat(64), legacyLogin = "synthetic-legacy-connection";
  await fixture.runtime.putSession(await sessionDigest(legacyToken), {
    tenantId: "ssu", userId: legacyLogin, enabledCapabilities: ["read-source"], studentMemoryVerified: true,
    expiresAt: "2099-01-01T00:00:00Z", revokedAt: null,
  });
  await fixture.runtime.studentSealCredential("ssu", legacyLogin, { loginId: legacyLogin, password });
  await context.addCookies([{ name: "__Host-lms-session", value: legacyToken, url: origin, secure: true, httpOnly: true }]);
  const beforeReload = submissions.length;
  await page.reload();
  await panel.getByText("학교 로그인 확인을 기다리고 있어요.", { exact: true }).waitFor();
  assert.deepEqual(await actions(), ["로그인 다시 확인", "상태 다시 확인", "연결 해제"]);
  assert.equal(await signOutShown(), true, `${width}: an authenticated pending owner can sign out`);
  assert.equal(submissions.length, beforeReload);
  await panel.getByRole("button", { name: "로그인 다시 확인", exact: true }).click();
  assert.equal(await idInput.inputValue(), legacyLogin);
  await passwordInput.fill(password);
  await disconnect();
  assert.equal((await fixture.runtime.studentConnectionStatus("ssu", legacyLogin)).sealed, false);
  assert.equal(submissions.length, beforeReload);
  assert.deepEqual([...new Set(origins)], [origin]);
  assert.deepEqual(errors, []);
  console.log(`PASS built student connection at ${width}: unverified submissions allow retry, verification enables collection, and an existing authenticated owner can disconnect; 로그아웃 follows the session.`);
} finally { fixture.close(); }
}
try { for (const width of [1440, 390]) await run(width); } finally { await browser.close(); }
