// VX02 + U40: built student app and gateway, Chromium's fake microphone, a synthetic timetable. A 32-second live
// recording is saved as two originals; both are attributed to one class meeting through the existing U40 route.
// No real microphone result is claimed. Usage after `node apps/web/build.mjs`:
//   node --import tsx tests/student-live-attribution-chromium.mjs [screenshot.png]
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { courseKeyOf } from "../packages/contracts/src/timetable.ts";
import { r2ObjectStore } from "../packages/vault/src/r2-object-store.ts";
import { VaultStore } from "../packages/vault/src/vault-store.ts";
import { TimetableStore } from "../workers/collector/src/timetable.ts";
import gateway from "../workers/gateway/src/index.ts";
import { studentRecordingSpeechFixture } from "./student-recording-speech-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const fixture = await studentRecordingSpeechFixture();
const courseKey = courseKeyOf("2026-2", "CSE101", "01"), tenantId = fixture.tenantId;
await new TimetableStore(new VaultStore(r2ObjectStore(fixture.env.VAULT)), { now: () => "2026-12-13T00:00:00.000Z", release: "proof" })
  .sync({ tenantId, userId: tenantId, syncId: "proof", term: "2026-2", mappings: [], capture: { sourceLocator: "fixture:timetable",
    records: [{ courseCode: "CSE101", title: "자료구조", section: "01", meetings: [{ dayOfWeek: "mon", periodText: "3-4교시", room: "정보과학관 101" }] }] } });
const env = { ...fixture.env, STUDENT_OVERVIEW: { readOverview: async () => ({ tenantId, userId: tenantId, status: "ready", updatedAt: null,
  courses: [{ id: courseKey, name: "자료구조", schedule: "월 3-4교시", room: "정보과학관 101",
    meetings: [{ dayOfWeek: "mon", periodText: "3-4교시", room: "정보과학관 101", start: null, end: null }] }] }) } };
const app = await readFile(new URL("../apps/web/dist/index.html", import.meta.url));
const browser = await chromium.launch({ headless: true,
  args: ["--disable-background-networking", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: "block" });
  await context.addCookies([{ name: "__Host-lms-session", value: fixture.token, url: fixture.origin, httpOnly: true, secure: true }]);
  const uploads = [], attributions = [], external = [];
  let failAt = -1;
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== fixture.origin) { external.push(url.origin); return route.abort(); }
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html;charset=utf-8", body: app });
    if (url.pathname.endsWith("/attribute") && attributions.length === failAt) {
      // Transport fault injected on the second segment only; the gateway never sees this request.
      attributions.push({ status: 503, injected: true });
      return route.fulfill({ status: 503, contentType: "application/json", body: "{}" });
    }
    const response = await gateway.fetch(new Request(url, { method: request.method(),
      headers: await request.allHeaders(), body: request.postDataBuffer() }), env);
    if (url.pathname === "/api/student/recordings") uploads.push(await response.clone().json());
    if (url.pathname.endsWith("/attribute")) attributions.push({ status: response.status, value: await response.clone().json(),
      recording: JSON.parse(request.postData()).recording });
    return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  const page = await context.newPage(); page.setDefaultTimeout(15000);
  await page.goto(fixture.origin + "/?ui=a&onboarding=0#settings");
  const closed = page.locator('[aria-label="녹음 및 전사"]').locator("xpath=ancestor::details[not(@open)]/summary");
  while (await closed.count()) await closed.first().click();
  fixture.grant();
  const live = page.locator("[data-live-recording]");
  const group = live.getByRole("group", { name: "과목·수업 지정" });
  await live.getByRole("button", { name: "마이크 녹음 준비" }).click();
  await live.getByRole("checkbox", { name: /내 계정에 저장/ }).check();
  await live.getByRole("button", { name: "녹음 시작" }).click();
  await live.locator("[data-live-status]", { hasText: "녹음 중이에요." }).waitFor();
  assert.equal(await group.isVisible(), false, "no attribution while recording");
  await page.waitForTimeout(32500);
  await live.getByRole("button", { name: "녹음 마치기" }).click();
  await live.locator("[data-live-status]", { hasText: "녹음을 마쳤어요. 마이크를 껐어요." }).waitFor();
  assert.equal(uploads.length, 2);
  assert.equal(uploads[0].totalSeconds, 30);
  await group.getByText("녹음한 수업의 과목과 날짜를 골라 주세요.").waitFor();

  await group.getByLabel("과목").selectOption(courseKey);
  await group.getByLabel("과목").focus(); await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "수업 날짜");
  const submit = group.getByRole("button", { name: "이 수업으로 지정" });
  await group.getByLabel("수업 날짜").fill("2026-12-15");
  await submit.click();
  await group.getByText("그 날짜에는 이 과목 수업이 없어요.", { exact: true }).waitFor();
  assert.deepEqual(attributions.map(a => a.status), [422], "a refused first segment stops before the second");

  await group.getByLabel("수업 날짜").fill("2026-12-14");
  failAt = attributions.length + 1;
  await submit.click();
  await group.getByText("수업을 지정하지 못했어요. (2개 구간 중 1개 지정됨)").waitFor();
  await submit.click();
  await group.getByText("자료구조 2026-12-14 (월) 3-4교시 수업으로 지정했어요. (2개 구간)").waitFor();
  if (process.argv[2]) await live.screenshot({ path: process.argv[2] });
  const real = attributions.filter(a => !a.injected);
  assert.deepEqual(attributions.map(a => a.status), [422, 200, 503, 200, 200]);
  assert.deepEqual(real.slice(1).map(a => [a.recording.artifactId, a.value.replayed]),
    [[uploads[0].recording.artifactId, false], [uploads[0].recording.artifactId, true], [uploads[1].recording.artifactId, false]]);
  assert.ok(real.slice(1).every(a => a.value.occurrence.courseKey === courseKey && a.value.occurrence.date === "2026-12-14"));

  await live.getByRole("button", { name: "새로 녹음" }).click();
  await live.locator("[data-live-status]", { hasText: "녹음 중이에요." }).waitFor();
  assert.equal(await group.isVisible(), false, "a new recording hides the previous attribution");
  await live.getByRole("button", { name: "녹음 버리기" }).click();
  assert.equal(external.length, 0);
  console.log("PASS live attribution: two saved segments attributed to one meeting, refusal stops early, partial failure retried idempotently, hidden while recording.");
} finally { await browser.close(); fixture.close(); }
