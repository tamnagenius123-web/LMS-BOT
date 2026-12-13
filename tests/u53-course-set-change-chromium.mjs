// U53: 수강정정 changes the course set between two rounds. Through the real gateway and collector in process (synthetic
// fixtures), Option C's 설정 panel collects two courses; the school timetable then lists a third; 다시 수집 must finish
// a fresh round over all three, not refuse with a reason the student cannot act on. The courses view then shows the
// added course as collected, with its first notices not counted as 새로 (it has no baseline yet).
// node apps/web/build.mjs, then node --import tsx tests/u53-course-set-change-chromium.mjs (1440 and 390)
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { studentCollectionFixture, COLLECTION_ORIGIN as origin } from "./student-collection-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html);
const rows = [];
const record = (label, ok, detail = "") => { rows.push(ok); console.log(`${ok ? "ok  " : "FAIL"} ${label}${!ok && detail ? "  — " + detail : ""}`); };
globalThis.fetch = async () => { throw new Error("unexpected external request"); };
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });

async function run(width) {
  const fixture = studentCollectionFixture();
  const cookie = await fixture.connect(), token = cookie.slice(cookie.indexOf("=") + 1);
  const context = await browser.newContext({ serviceWorkers: "block", reducedMotion: "reduce", viewport: { width, height: width > 800 ? 900 : 844 } });
  await context.addCookies([{ name: "__Host-lms-session", value: token, url: origin, secure: true, httpOnly: true, sameSite: "Strict" }]);
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    const response = await app.fetch(new Request(url, { method: request.method(), headers: await request.allHeaders(),
      body: request.postData() }), fixture.env);
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  try {
    await page.goto(origin + "/?onboarding=0#settings");
    const panel = page.getByRole("region", { name: "학생 계정 연결", exact: true });
    const collect = async label => {
      const [response] = await Promise.all([page.waitForResponse(r => new URL(r.url()).pathname === "/api/student/collect"),
        panel.getByRole("button", { name: label, exact: true }).click()]);
      return response.json();
    };
    const first = await collect("수집 시작");
    record(`${width}: the first round collects two courses`, first.collection?.result?.courses?.length === 2, JSON.stringify(first.collection));

    fixture.enroll([101, 102, 103]);
    const second = await collect("다시 수집");
    // The panel names courses from the timetable overview, which is read again after the round and redraws the panel.
    const named = await panel.getByText("합성 알고리즘: 수집 완료").waitFor({ timeout: 8_000 }).then(() => true, () => false);
    const text = (await panel.innerText()).replace(/\s+/g, " ");
    record(`${width}: after 수강정정 다시 수집 finishes a fresh round over three courses`,
      second.collection?.status === "committed" && second.collection.result.courses.length === 3, JSON.stringify(second.collection));
    record(`${width}: the panel says the round finished and names the added course`,
      named && /수집이 완료됐어요/.test(text), text);
    record(`${width}: no refusal the student cannot act on`, !/이전 수집과 현재 과목 연결|새 수집 결과를 확인하지 못했어요/.test(text), text);

    await page.evaluate(() => { location.hash = "#courses"; });
    const card = page.locator("#v-courses button.ccard").filter({ hasText: "합성 알고리즘" });
    await card.waitFor();
    const cardText = (await card.innerText()).replace(/\s+/g, " ");
    record(`${width}: the added course has no 새 항목 count on its first round (모름, not a number)`,
      /새 항목 모름/.test(cardText) && !/새 항목 \d+개/.test(cardText), cardText);
    const kept = (await page.locator("#v-courses button.ccard").filter({ hasText: "합성 자료구조" }).innerText()).replace(/\s+/g, " ");
    record(`${width}: a course in both rounds keeps its counts`, /새 항목 0개 · 변경 0개/.test(kept), kept);
  } finally {
    await context.close(); fixture.close();
  }
}

try {
  for (const width of [1440, 390]) await run(width);
} finally {
  await browser.close();
}
const failed = rows.filter(ok => !ok).length;
console.log(`${rows.length - failed}/${rows.length} ok`);
process.exit(failed ? 1 : 0);
