// Explicit synthetic E2E (BE03): node apps/web/build.mjs, then node --import tsx tests/gateway-web-serving-chromium.mjs
// The built app document is served by withStudentWeb over the real gateway with an in-process authority
// fixture; no network, no live bindings, synthetic identity only.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { authorityFixture } from "./gateway-authority-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const revision = createHash("sha256").update(html).digest("hex");
const app = withStudentWeb(gateway, () => html, revision);
const origin = "https://be03.invalid";
const fixture = authorityFixture();
const env = { ...fixture.env, LMS_VERIFY: { verify: async () => ({ status: "verified" }) } };
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  const log = [];
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    const headers = await request.allHeaders();
    const response = await app.fetch(new Request(url, { method: request.method(), headers, body: request.postData() }), env);
    log.push({ method: request.method(), path: url.pathname, status: response.status,
      cookie: /__Host-lms-session=/.test(headers.cookie ?? ""), revision: response.headers.get("x-lms-web-revision") });
    return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()) });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5_000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const panel = page.getByRole("region", { name: "학생 계정 연결", exact: true });
  const settle = async path => {
    for (let i = 0; i < 50 && !log.some(entry => entry.path === path); i++) await page.waitForTimeout(100);
    await page.waitForTimeout(300);
  };
  const apiCalls = () => log.filter(entry => entry.path.startsWith("/api/")).map(({ path, status, cookie }) => `${path} ${status}${cookie ? " +session" : ""}`);

  // 1. Signed out: the document carries the build revision; the first reads decide on the (absent) session.
  for (const entry of ["/?onboarding=0", "/index.html?onboarding=0&ui=c#calendar"]) {
    log.length = 0;
    const document = await page.goto(origin + entry);
    assert.equal(document.status(), 200, entry);
    assert.equal(document.headers()["x-lms-web-revision"], revision, entry);
    assert.equal(document.headers().etag, `"${revision}"`, entry);
    await page.getByText("학생 계정이 연결되어 있지 않아요.", { exact: true }).waitFor({ state: "attached" });
    await settle("/api/student/connection");
    const calls = apiCalls();
    assert.ok(calls.includes("/api/student/connection 200"), `${entry}: ${calls}`);
    assert.ok(calls.includes("/api/student/overview 401"), `${entry}: the overview asks for sign-in: ${calls}`);
    assert.ok(calls.every(call => !call.endsWith("+session")), `${entry}: no session is sent while signed out`);
    assert.ok(calls.every(call => !/ 5\d\d$/.test(call)), `${entry}: ${calls}`);
    console.log(`signed-out ${entry}: ${calls.join(", ")}`);
  }

  // 2. A deep path is not an app route (the app routes by hash): the gateway's JSON 404, no document.
  for (const deep of ["/courses", "/calendar"]) {
    const response = await page.goto(origin + deep);
    assert.equal(response.status(), 404, deep);
    assert.equal(response.headers()["x-lms-web-revision"], undefined, deep);
    assert.deepEqual(JSON.parse(await response.text()), { worker: "gateway", status: "not_found" });
  }

  // 3. Signed in: connect through the served app itself; the server sets the session cookie and the
  // same document's reads now carry it. The document bytes do not change with the session.
  await page.goto(origin + "/?onboarding=0#settings");
  await panel.getByRole("button", { name: "계정 연결", exact: true }).click();
  await panel.getByLabel("LMS 아이디", { exact: true }).fill("synthetic-be03-student");
  await panel.getByLabel("비밀번호", { exact: true }).fill("synthetic-be03-password");
  await panel.getByRole("button", { name: "연결하기", exact: true }).click();
  await panel.getByRole("button", { name: "연결 해제", exact: true }).waitFor();
  const cookie = (await context.cookies(origin)).find(item => item.name === "__Host-lms-session");
  assert.ok(cookie && cookie.httpOnly && cookie.secure && cookie.sameSite === "Lax", "server-issued secure session");
  log.length = 0;
  const signedIn = await page.goto(origin + "/?onboarding=0");
  assert.equal(signedIn.status(), 200);
  assert.equal(signedIn.headers()["x-lms-web-revision"], revision, "same document while signed in");
  assert.equal(signedIn.headers()["set-cookie"], undefined, "the document never sets or clears the session");
  await settle("/api/student/connection");
  await page.goto(origin + "/?onboarding=0#settings");
  await panel.getByRole("button", { name: "연결 해제", exact: true }).waitFor();
  const calls = apiCalls();
  assert.ok(calls.includes("/api/student/connection 200 +session"), String(calls));
  assert.ok(calls.every(call => call.endsWith("+session")), `every API read carries the session: ${calls}`);
  assert.ok(calls.every(call => !/ 40[13] /.test(call + " ")), `no read is refused once signed in: ${calls}`);
  console.log(`signed-in: ${calls.join(", ")}`);
  assert.deepEqual(errors, []);
  console.log("PASS BE03 built app: hash routes from / and /index.html, deep paths stay gateway 404, session decided at the API reads.");
} finally {
  await browser.close();
  fixture.close();
}
