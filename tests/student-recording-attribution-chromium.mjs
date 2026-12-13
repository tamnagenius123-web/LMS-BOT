// U40 proof: built student app and gateway. Upload a synthetic WAV, assign it to a timetable meeting, replay, refuse a move.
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
const wav = Buffer.alloc(44 + 2 * 16000);
wav.write("RIFF"); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
wav.write("data", 36); wav.writeUInt32LE(wav.length - 44, 40);
const file = { name: "synthetic.wav", mimeType: "audio/wav", buffer: wav };
const shot = process.env.U40_SCREENSHOT;
const browser = await chromium.launch({ executablePath: process.env.LMS_CHROMIUM_BIN, headless: true,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: shot ? 2 : 1, serviceWorkers: "block" });
  await context.addCookies([{ name: "__Host-lms-session", value: fixture.token, url: fixture.origin, httpOnly: true, secure: true }]);
  const attributions = [], external = [];
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== fixture.origin) { external.push(url.origin); return route.abort(); }
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html;charset=utf-8", body: app });
    const response = await gateway.fetch(new Request(url, { method: request.method(),
      headers: await request.allHeaders(), body: request.postDataBuffer() }), env);
    if (url.pathname.endsWith("/attribute")) attributions.push({ status: response.status, value: await response.clone().json() });
    return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  const page = await context.newPage(); page.setDefaultTimeout(10000);
  await page.goto(fixture.origin + "/?ui=a&onboarding=0#settings");
  const panel = page.locator('[aria-label="녹음 및 전사"]');
  const closed = panel.locator("xpath=ancestor::details[not(@open)]/summary");
  while (await closed.count()) await closed.first().click();
  fixture.grant();
  await panel.getByRole("button", { name: "녹음 파일 열기" }).click();
  await panel.getByLabel("PCM WAV 파일").and(panel.locator("input:visible:enabled")).setInputFiles(file);
  await panel.getByRole("button", { name: "녹음 파일 업로드에 동의", exact: true }).click();
  const group = panel.getByRole("group", { name: "과목·수업 지정" });
  await group.getByText("녹음한 수업의 과목과 날짜를 골라 주세요.").waitFor();
  const submit = group.getByRole("button", { name: "이 수업으로 지정" });
  assert.equal(await submit.isDisabled(), true);
  await group.getByLabel("과목").selectOption(courseKey);
  await group.getByText("수업: 월 3-4교시").waitFor();
  // Keyboard order: course, then date, then the submit button.
  await group.getByLabel("과목").focus(); await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "수업 날짜");
  await group.getByLabel("수업 날짜").fill("2026-12-15");
  await submit.click();
  await group.getByText("그 날짜에는 이 과목 수업이 없어요.").waitFor();
  await group.getByLabel("수업 날짜").fill("2026-12-14");
  await submit.click();
  await group.getByText("자료구조 2026-12-14 (월) 3-4교시 수업으로 지정했어요.").waitFor();
  if (shot) await group.screenshot({ path: shot });
  assert.deepEqual(attributions.map(a => a.status), [422, 200]);
  assert.equal(attributions[1].value.occurrence.courseKey, courseKey);
  assert.equal(external.length, 0);
  console.log("PASS U40 attribution: non-meeting date refused, meeting date attributed, keyboard order course → date → submit, no external requests.");
  console.log(JSON.stringify(attributions[1].value, null, 1));
} finally { await browser.close(); fixture.close(); }
