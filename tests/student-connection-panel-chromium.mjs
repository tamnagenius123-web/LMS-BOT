// DP04.5 (#861, #833): the built connection panel at phone width, against stubbed gateway answers (synthetic only).
// Build first (node apps/web/build.mjs), then: node --import tsx tests/student-connection-panel-chromium.mjs
// Checks what a unit test cannot: the browser's own validation bubble never shows (the form is noValidate and says it in
// Korean next to the field), focus really lands on the password field after a refusal, the needs_user_action guidance
// takes focus, and a stored round names its courses by the timetable's names, never by their keys.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://connection-panel.invalid", loginId = "synthetic-panel-student";
const view = overrides => ({ state: "unconnected", loginId: null, credential: "absent",
  verification: { status: "unavailable", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null, ...overrides });
const round = { roundId: "synthetic-round", sequence: 1, status: "partial",
  snapshotRef: { tenantId: "synthetic-tenant", artifactId: "synthetic-snapshot", revisionId: "1" },
  courses: [{ courseKey: "lms-course-8841", status: "collected" }, { courseKey: "lms-course-9902", status: "failed", fault: "source_unavailable" }] };
const collected = view({ state: "connected", loginId, credential: "sealed", verification: { status: "verified", reason: null },
  collection: { status: "blocked", reason: null, result: round } });

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
// DP04.50: at 1440 and 390. The connection actions are compared apart from the account area's sign-out pair (DP04.32),
// which shows only while this browser holds a session: a session read says so; a submission's answer issues none unless
// it is verified (#753).
async function run(width) {
  let connection = view(), answer = null, overview = { status: 404 };
  const submissions = [], errors = [];
  const context = await browser.newContext({ viewport: { width, height: width > 500 ? 900 : 844 }, serviceWorkers: "block", locale: "ko-KR" });
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/" ) return route.fulfill({ status: 200, contentType: "text/html", body: html });
    if (url.pathname === "/api/student/connection") return route.fulfill({ json: connection });
    if (url.pathname === "/api/student/connect") { submissions.push(request.postDataJSON().loginId); return route.fulfill({ json: answer }); }
    if (url.pathname === "/api/student/overview" && overview.body) return route.fulfill({ json: overview.body });
    return route.fulfill({ status: overview.status, json: { status: "not_found" } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5_000);
  page.on("pageerror", error => errors.push(error.message));
  const panel = page.locator("#live-connection");
  const idInput = panel.getByLabel("LMS 아이디", { exact: true });
  const passwordInput = panel.getByLabel("비밀번호", { exact: true });
  const focused = () => page.evaluate(() => {
    const el = document.activeElement;
    return el ? { name: el.getAttribute("name"), text: el.textContent, describedBy: el.getAttribute("aria-describedby") } : null;
  });
  const actions = () => panel.getByRole("button").evaluateAll(buttons => buttons.filter(b => !b.dataset.signOut).map(b => b.textContent));
  const signOutShown = () => panel.getByRole("group", { name: "로그아웃", exact: true }).isVisible();
  const description = locator => locator.evaluate(el => (el.getAttribute("aria-describedby") ?? "").split(" ")
    .map(id => document.getElementById(id)?.textContent ?? "").join(" ").trim());

  await page.goto(origin + "/?onboarding=0#settings");
  await panel.getByRole("button", { name: "계정 연결", exact: true }).click();
  // DP04.5 slice 4: the live account panel offers no way into synthetic data (no 합성 데이터로 미리보기 link).
  assert.equal(await page.locator("#lms-account a[href*='mode=preview'], #lms-account :text('합성 데이터로 미리보기')").count(), 0);

  // 1. Empty fields: Korean, inline, described, focus on the first empty field; the browser's bubble never shows.
  await panel.getByRole("button", { name: "연결하기", exact: true }).click();
  assert.equal(await panel.locator("form").evaluate(form => form.noValidate), true);
  assert.equal((await focused()).name, "loginId");
  assert.match(await description(idInput), /LMS 아이디를 입력해 주세요/);
  assert.equal(await idInput.getAttribute("aria-invalid"), "true");
  assert.match(await description(passwordInput), /비밀번호를 입력해 주세요/);
  assert.deepEqual(submissions, [], "an empty form sends nothing");
  await idInput.fill(loginId);
  assert.equal(await idInput.getAttribute("aria-invalid"), null, "typing clears the field's error");
  await page.keyboard.press("Enter");
  assert.equal((await focused()).name, "password");
  assert.deepEqual(submissions, []);
  await page.screenshot({ path: process.env.SHOT_DIR ? `${process.env.SHOT_DIR}/panel-${width}-validation.png` : "/dev/null" }).catch(() => {});

  // 2. A refusal with the school's reason: the form stays open, focus is on the emptied password field, the alert says so.
  answer = view({ state: "failed", loginId, verification: { status: "rejected", reason: "아이디 또는 비밀번호가 올바르지 않습니다." } });
  await passwordInput.fill("synthetic-wrong-password");
  await page.keyboard.press("Enter");
  await panel.getByText("아이디 또는 비밀번호가 올바르지 않습니다.", { exact: true }).waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute("name") === "password");
  assert.equal(await passwordInput.inputValue(), "");
  assert.equal(await idInput.inputValue(), loginId);
  assert.match(await panel.getByRole("alert").filter({ hasText: "거부" }).textContent(), /학교 로그인이 거부됐어요/);
  assert.match(await description(passwordInput), /거부/);
  assert.deepEqual(submissions, [loginId]);
  await page.screenshot({ path: process.env.SHOT_DIR ? `${process.env.SHOT_DIR}/panel-${width}-rejected.png` : "/dev/null" }).catch(() => {});

  // 3. needs_user_action: guidance for the school site, no handoff button, focus on the guidance.
  answer = view({ state: "needs_user_action", loginId, verification: { status: "needs_user_action", reason: null } });
  await passwordInput.fill("synthetic-password");
  await page.keyboard.press("Enter");
  await panel.getByText("학교 로그인을 직접 마쳐 주세요.", { exact: true }).waitFor();
  assert.equal((await focused()).text, "학교 로그인을 직접 마쳐 주세요.");
  await panel.getByText(/학교 LMS 사이트에 직접 로그인/).waitFor();
  assert.deepEqual(await actions(), ["다시 연결하기", "학교 사이트에서 로그인 마치기"]);
  assert.equal(await signOutShown(), false, `${width}: an unverified answer issued no session, so no 로그아웃`);

  // 4. A stored round names its courses by the timetable; the unnamed one is numbered; no key is printed.
  connection = collected;
  overview = { body: { status: "ready", updatedAt: null, courses: [{ id: "lms-course-8841", name: "자료구조", schedule: null, room: null }] } };
  await page.reload();
  await panel.getByText("자료구조: 수집 완료", { exact: true }).waitFor();
  await panel.getByText(/이름을 확인하지 못한 과목 1: 수집 실패/).waitFor();
  assert.doesNotMatch(await panel.textContent(), /lms-course-/);
  assert.equal(await signOutShown(), true, `${width}: a session read of a connected account offers 로그아웃`);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, `no horizontal overflow at ${width} (${overflow}px)`);
  await page.screenshot({ path: process.env.SHOT_DIR ? `${process.env.SHOT_DIR}/panel-${width}-round.png` : "/dev/null" }).catch(() => {});

  assert.deepEqual(errors, []);
  await context.close();
  console.log(`PASS connection panel at ${width}: Korean inline validation, focus after refusal, school-site guidance, course names, 로그아웃 follows the session`);
}
try { for (const width of [1440, 390]) await run(width); } finally { await browser.close(); }
