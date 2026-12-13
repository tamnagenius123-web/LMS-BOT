// Built student app and gateway, with a synthetic WAV and an in-process speech transport.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { studentRecordingSpeechFixture } from "./student-recording-speech-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const fixture = await studentRecordingSpeechFixture();
const app = await readFile(new URL("../apps/web/dist/index.html", import.meta.url));
const wav = Buffer.alloc(44 + 31 * 16000);
wav.write("RIFF"); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
wav.write("data", 36); wav.writeUInt32LE(wav.length - 44, 40);
const file = { name: "synthetic.wav", mimeType: "audio/wav", buffer: wav };
const browser = await chromium.launch({ executablePath: process.env.LMS_CHROMIUM_BIN, headless: true,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  await context.addCookies([{ name: "__Host-lms-session", value: fixture.token, url: fixture.origin, httpOnly: true, secure: true }]);
  const uploads = [], transcripts = [], external = [];
  const base = "/api/student/recordings";
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== fixture.origin) { external.push(url.origin); return route.abort(); }
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html;charset=utf-8", body: app });
    const response = await gateway.fetch(new Request(url, { method: request.method(),
      headers: await request.allHeaders(), body: request.postDataBuffer() }), fixture.env);
    if (url.pathname === base) uploads.push({ status: response.status, value: await response.clone().json() });
    if (url.pathname === base + "/transcribe") transcripts.push({ status: response.status, value: await response.clone().json() });
    return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  const page = await context.newPage(); page.setDefaultTimeout(10000);
  await page.goto(fixture.origin + "/?ui=a&onboarding=0#settings");
  const panel = page.locator('[aria-label="녹음 및 전사"]');
  const closed = panel.locator("xpath=ancestor::details[not(@open)]/summary");
  while (await closed.count()) await closed.first().click();
  // setInputFiles can fill a hidden, disabled control before the asynchronous status check completes.
  const picker = panel.getByLabel("PCM WAV 파일").and(panel.locator("input:visible:enabled"));
  const open = panel.getByRole("button", { name: "녹음 파일 열기" });
  await open.click();
  await panel.getByText("녹음 및 전사 연결을 사용할 수 없습니다.").waitFor();
  assert.equal(fixture.calls.length, 0);
  fixture.grant();
  await open.click();
  await picker.setInputFiles(file);
  await panel.getByRole("button", { name: "취소", exact: true }).click();
  assert.equal(uploads.length, 0);
  for (const attempt of [1, 2]) {
    await open.click();
    await picker.setInputFiles(file);
    await panel.getByRole("button", { name: "녹음 파일 업로드에 동의", exact: true }).click();
    const consent = panel.getByRole("button", { name: "전사 비용 사용에 동의하고 시작", exact: true });
    await consent.waitFor();
    assert.equal(uploads.length, attempt); assert.equal(uploads.at(-1).status, 200);
    assert.equal(uploads.at(-1).value.totalSeconds, 31);
    assert.deepEqual(uploads.at(-1).value.recording, uploads[0].value.recording);
    assert.equal(fixture.calls.length, attempt === 1 ? 0 : 2);
    await consent.click();
    await panel.getByText("전사가 완료됐습니다.").waitFor();
    assert.equal(transcripts.length, attempt); assert.equal(transcripts.at(-1).status, 200);
    const { recording, fragments } = transcripts.at(-1).value;
    assert.deepEqual(recording, uploads[0].value.recording);
    assert.deepEqual(fragments.map(fragment => fragment.recording), [recording, recording]);
    assert.equal(new Set(fragments.map(fragment => fragment.transcript.artifactId)).size, 2);
    assert.equal(await panel.locator("[data-recording-transcript]").textContent(), "synthetic fragment 1\nsynthetic fragment 2");
    assert.deepEqual(fixture.calls.map(call => [call.format, call.byteSize]), [["wav", 44 + 30 * 16000], ["wav", 44 + 3 * 16000]]);
    await panel.getByRole("button", { name: "닫기", exact: true }).click();
    assert.equal(await panel.locator("[data-recording-transcript]").textContent(), "");
  }
  assert.equal(external.length, 0);
  console.log("PASS student recording file: separate upload and speech consent, two WAV windows, matching original, retry, close.");
  // U84: hiding the page (switching tabs or apps) mid-transcription keeps the run (no abort, one request) and shows its result on return;
  // leaving the page (pagehide) still ends it (U68). 1440 and 390.
  for (const width of [1440, 390]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    await ctx.addCookies([{ name: "__Host-lms-session", value: fixture.token, url: fixture.origin, httpOnly: true, secure: true }]);
    let hold = null;
    const sent = [];
    await ctx.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== fixture.origin) { external.push(url.origin); return route.abort(); }
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html;charset=utf-8", body: app });
      if (url.pathname === base + "/transcribe") { sent.push(url.pathname); if (hold) await hold.promise; }
      const response = await gateway.fetch(new Request(url, { method: request.method(),
        headers: await request.allHeaders(), body: request.postDataBuffer() }), fixture.env);
      return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() }).catch(() => {});
    });
    const tab = await ctx.newPage(); tab.setDefaultTimeout(10000);
    await tab.goto(fixture.origin + "/?ui=a&onboarding=0#settings");
    const box = tab.locator('[aria-label="녹음 및 전사"]');
    const folded = box.locator("xpath=ancestor::details[not(@open)]/summary");
    while (await folded.count()) await folded.first().click();
    const start = async () => {
      await box.getByRole("button", { name: "녹음 파일 열기" }).click();
      await box.getByLabel("PCM WAV 파일").and(box.locator("input:visible:enabled")).setInputFiles(file);
      await box.getByRole("button", { name: "녹음 파일 업로드에 동의", exact: true }).click();
      let release; hold = { promise: new Promise(resolve => { release = resolve; }) };
      await box.getByRole("button", { name: "전사 비용 사용에 동의하고 시작", exact: true }).click();
      await box.getByText("전사 처리 중입니다.").waitFor();
      return release;
    };
    const release = await start();
    // Headless Chromium keeps a background tab "visible", so the switch is driven in the page: document.hidden and
    // visibilityState report hidden and the real visibilitychange event fires, as switching tabs or apps does.
    const setHidden = hidden => tab.evaluate(value => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => value ? "hidden" : "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
    await setHidden(true);
    await tab.waitForTimeout(300);
    assert.equal(await box.locator("[data-recording-status]").textContent(), "전사 처리 중입니다.", "hidden keeps the run");
    release(); hold = null;
    await setHidden(false);
    await box.getByText("전사가 완료됐습니다.").waitFor();
    assert.equal(await box.locator("[data-recording-transcript]").textContent(), "synthetic fragment 1\nsynthetic fragment 2");
    assert.equal(sent.length, 1, "exactly one transcribe request across hide and return");
    // U68 unchanged: leaving the page (pagehide) ends a run in flight; the panel closes.
    await box.getByRole("button", { name: "닫기", exact: true }).click();
    const releaseSecond = await start();
    await setHidden(true); // the page hides first when it is left
    await tab.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false })));
    await box.getByRole("button", { name: "녹음 파일 열기" }).waitFor();
    assert.equal(await box.locator("[data-recording-transcript]").textContent(), "");
    releaseSecond(); hold = null;
    await ctx.close();
  }
  assert.equal(external.length, 0);
  console.log("PASS U84: hiding the page (visibilitychange) keeps a paid transcription running (one request) and shows its result on return; pagehide still ends it; 1440 and 390.");
} finally { await browser.close(); fixture.close(); }
