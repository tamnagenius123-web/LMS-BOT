// Explicit synthetic E2E: build the web app, then run with Playwright and LMS_CHROMIUM_BIN if needed.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { readAppSession } from "../workers/gateway/src/browser-auth.ts";
import { authorityBrowserEnv } from "../workers/gateway/src/durable/authority-env.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { authorityFixture } from "./gateway-authority-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html);
const origin = "https://connection.invalid", loginId = "synthetic-connection-student";
const password = "synthetic-browser-fixture-only";
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const fixture = authorityFixture();
try {
  let verifierAvailable = false, collections = 0;
  const verifiedOwners = [], submissions = [], connectStatuses = [], origins = [], errors = [];
  const env = { ...fixture.env,
    LMS_VERIFY: { async verify(tenantId, userId) {
      verifiedOwners.push({ tenantId, userId });
      return verifierAvailable ? { status: "verified" }
        : { status: "unavailable", reason: "synthetic verifier is temporarily unavailable" };
    } },
    COLLECT_DISPATCH: async (tenantId, userId) => {
      assert.deepEqual({ tenantId, userId }, verifiedOwners.at(-1));
      collections++;
      return { ok: true, result: { roundId: "synthetic-round-" + collections, sequence: collections, status: "collected",
        snapshotRef: { tenantId, artifactId: "synthetic-snapshot", revisionId: String(collections) },
        courses: [{ courseKey: "synthetic-course", status: "collected" }] } };
    },
  };
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    origins.push(url.origin);
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/student/connect") submissions.push(request.postDataJSON().loginId);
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
    assert.equal(await collectButton().count(), 0);
    await connectButton().waitFor();
  };

  await page.goto(origin);
  await connectButton().click();
  await submit(loginId);
  await panel.getByText("학교 로그인 확인을 기다리고 있어요.", { exact: true }).waitFor();
  assert.equal(await panel.getByRole("button", { name: /수집/ }).count(), 0);
  assert.equal(collections, 0);
  assert.equal(await passwordInput.inputValue(), "");
  assert.equal(await cookie(), undefined, "unverified authentication must not issue an app session");
  await panel.getByRole("button", { name: "로그인 다시 확인", exact: true }).click();
  assert.equal(await idInput.inputValue(), loginId);
  assert.equal(await passwordInput.inputValue(), "");

  verifierAvailable = true;
  await submit(loginId);
  await collectButton().waitFor();
  const verified = await session(), oldCookie = (await cookie()).value;
  assert.equal(verified.studentMemoryVerified, true);
  assert.notDeepEqual(verifiedOwners[0], verifiedOwners[1], "unverified input cannot select an earlier application owner");
  assert.deepEqual(submissions, [loginId, loginId]);
  await collectButton().click();
  await panel.getByText("수집이 완료됐어요.", { exact: true }).waitFor();
  assert.equal(collections, 1);
  await disconnect();

  // Passive reads preserve cookies. A revoked valid token needs an explicit 401 reset,
  // followed by manual credential entry; credentials must never be replayed automatically.
  for (const [index, staleCookie] of ["malformed-session", oldCookie].entries()) {
    const before = submissions.length;
    await context.addCookies([{ name: "__Host-lms-session", value: staleCookie, url: origin, secure: true, httpOnly: true }]);
    await page.reload();
    await connectButton().waitFor();
    assert.equal((await cookie()).value, staleCookie, "passive status reads must not clear a cookie");
    assert.equal(submissions.length, before);
    verifierAvailable = index !== 0;
    await connectButton().click();
    const verificationsBefore = verifiedOwners.length;
    await submit("synthetic-recovery-" + index);
    if (index === 1) {
      await panel.getByText("다시 로그인해 주세요.", { exact: true }).waitFor();
      assert.equal(connectStatuses.at(-1), 401);
      assert.equal(await cookie(), undefined);
      assert.equal(await passwordInput.inputValue(), "");
      assert.equal(submissions.length, before + 1);
      assert.equal(verifiedOwners.length, verificationsBefore);
      await connectButton().click();
      assert.equal(await idInput.inputValue(), "");
      assert.equal(await passwordInput.inputValue(), "");
      assert.equal(submissions.length, before + 1);
      await submit("synthetic-recovery-" + index);
    }
    if (verifierAvailable) await collectButton().waitFor();
    else await panel.getByText("학교 로그인 확인을 기다리고 있어요.", { exact: true }).waitFor();
    assert.equal(connectStatuses.at(-1), 200);
    assert.equal(submissions.length, before + 1 + index);
    if (verifierAvailable) assert.notEqual((await session()).tenantId, verified.tenantId);
    else assert.equal(await readAppSession((await cookie())?.value, authorityBrowserEnv(fixture.env).APP_SESSIONS), null);
    assert.equal(await passwordInput.inputValue(), "");
    if (!verifierAvailable) {
      await panel.getByRole("button", { name: "로그인 다시 확인", exact: true }).click();
      assert.equal(await idInput.inputValue(), "synthetic-recovery-" + index);
      await passwordInput.fill(password);
      await panel.getByRole("button", { name: "연결 해제", exact: true }).click();
      await panel.getByText("다시 로그인해 주세요.", { exact: true }).waitFor();
      assert.equal(await passwordInput.inputValue(), "");
      assert.equal(await panel.locator("form").isVisible(), false);
      assert.equal((await cookie()).value, staleCookie, "an unverified attempt has no session to disconnect");
    } else {
      await disconnect();
    }
  }
  assert.deepEqual([...new Set(origins)], [origin]);
  assert.deepEqual(errors, []);
  console.log("PASS built student connection: unverified attempts issue no session, verified collection, disconnect, malformed-cookie connect and explicit revoked-cookie re-entry without credential replay");
} finally { await browser.close(); fixture.close(); }
