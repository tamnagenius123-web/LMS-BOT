// Built student app + gateway, Chromium's fake microphone (--use-fake-device-for-media-stream) and an in-process
// speech transport. No real microphone result is claimed. Usage after `node apps/web/build.mjs`:
//   node --import tsx tests/student-live-recording-chromium.mjs [screenshot-dir]
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { studentRecordingSpeechFixture } from "./student-recording-speech-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const shots = process.argv[2];
if (shots) await mkdir(shots, { recursive: true });
const fixture = await studentRecordingSpeechFixture();
const app = await readFile(new URL("../apps/web/dist/index.html", import.meta.url));
const base = "/api/student/recordings";
const uploads = [], transcripts = [];
let hold;
const instrument = () => {
  window.__mic = { calls: 0, streams: [], said: [], errors: [] };
  const original = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
  if (original) navigator.mediaDevices.getUserMedia = async constraints => {
    window.__mic.calls++;
    const stream = await original(constraints).catch(error => { window.__mic.errors.push(error.name + ": " + error.message); throw error; });
    window.__mic.streams.push(stream);
    return stream;
  };
  new MutationObserver(() => {
    const text = document.querySelector("[data-live-status]")?.textContent;
    if (text && window.__mic.said.at(-1) !== text) window.__mic.said.push(text);
  }).observe(document, { subtree: true, childList: true, characterData: true });
};
async function open(browser, options = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: "block", ...options });
  await context.addCookies([{ name: "__Host-lms-session", value: fixture.token, url: fixture.origin, httpOnly: true, secure: true }]);
  await context.addInitScript(instrument);
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== fixture.origin) return route.abort();
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html;charset=utf-8", body: app });
    if (url.pathname === base + "/transcribe" && hold) await hold.promise;
    const response = await gateway.fetch(new Request(url, { method: request.method(),
      headers: await request.allHeaders(), body: request.postDataBuffer() }), fixture.env);
    if (url.pathname === base) uploads.push({ status: response.status, value: await response.clone().json(), bytes: request.postDataBuffer() });
    if (url.pathname === base + "/transcribe") transcripts.push({ status: response.status });
    return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() })
      .catch(() => {});
  });
  const page = await context.newPage(); page.setDefaultTimeout(15000);
  await page.goto(fixture.origin + "/?ui=a&onboarding=0#settings");
  const panel = page.locator("[data-live-recording]");
  const closed = page.locator('[aria-label="녹음 및 전사"]').locator("xpath=ancestor::details[not(@open)]/summary");
  while (await closed.count()) await closed.first().click();
  const ui = {
    page, context, panel,
    button: name => panel.getByRole("button", name === "새로 녹음" ? { name: /^(녹음 시작|새로 녹음)$/ } : { name, exact: true }),
    box: name => panel.getByRole("checkbox", { name }),
    status: text => panel.locator("[data-live-status]", { hasText: text }).waitFor().catch(async error => {
      throw new Error("status " + text + " not reached: " + JSON.stringify(await ui.mic()), { cause: error });
    }),
    items: () => panel.locator("[data-live-transcript] li").allTextContents(),
    liveTracks: () => page.evaluate(() => window.__mic.streams.flatMap(s => s.getTracks()).filter(t => t.readyState === "live").length),
    mic: () => page.evaluate(() => ({ calls: window.__mic.calls, said: window.__mic.said, errors: window.__mic.errors })),
    shot: async name => { if (shots) await panel.screenshot({ path: shots + "/" + name + ".png" }); },
  };
  return ui;
}
const fake = ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"];
// The full Chromium build in new-headless mode: the headless shell answers every non-fake permission request
// with NotSupportedError, so it cannot show a denied permission.
const launch = (args, full = false) => chromium.launch({ headless: true, ...(full ? { channel: "chromium" } : {}),
  args: ["--disable-background-networking", ...args] });
const browser = await launch(fake);
const results = [];
const pass = name => { results.push(name); console.log("PASS " + name); };
try {
  const ui = await open(browser);
  await ui.button("마이크 녹음 준비").click();
  await ui.status("녹음 및 전사 연결을 사용할 수 없습니다.");
  fixture.grant();
  await ui.button("마이크 녹음 준비").click();
  await ui.status("동의할 항목을 고른 뒤");
  pass("status check gates the microphone panel");

  // Keyboard-only: focus order consent -> consent -> start -> close, and focus follows the hidden start button.
  await ui.box("녹음 구간을 내 계정에 저장").focus();
  const order = [];
  for (let i = 0; i < 3; i++) {
    await ui.page.keyboard.press("Tab");
    order.push(await ui.page.evaluate(() => document.activeElement?.textContent?.trim() || document.activeElement?.parentElement?.textContent?.trim()));
  }
  assert.deepEqual(order, ["구간마다 전사하는 데 동의해요 (음성 서비스 비용 발생)", "녹음 시작", "닫기"]);
  await ui.page.keyboard.press("Shift+Tab");
  await ui.page.keyboard.press("Enter");
  await ui.status("저장에 동의하지 않아 녹음하지 않았어요.");
  assert.equal((await ui.mic()).calls, 0);
  await ui.shot("upload-declined-390");
  pass("upload consent declined: no getUserMedia call");

  await ui.box("녹음 구간을 내 계정에 저장").focus();
  await ui.page.keyboard.press("Space");
  await ui.page.keyboard.press("Tab");
  await ui.page.keyboard.press("Space");
  await ui.page.keyboard.press("Tab");
  await ui.page.keyboard.press("Enter");
  await ui.status("녹음 중이에요.");
  assert.equal(await ui.page.evaluate(() => document.activeElement?.textContent), "녹음 마치기");
  assert.ok((await ui.mic()).said.includes("브라우저의 마이크 권한 요청에 응답해 주세요."));
  await ui.page.waitForTimeout(2500);
  assert.equal(await ui.liveTracks(), 1);
  assert.equal(await ui.panel.locator("[data-live-dot]").evaluate(n => getComputedStyle(n).animationName), "live-dot");
  for (const width of [360, 390, 1440]) {
    await ui.page.setViewportSize({ width, height: 900 });
    assert.ok(await ui.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no horizontal scroll at " + width);
    await ui.shot("recording-" + width);
  }
  await ui.page.setViewportSize({ width: 390, height: 844 });
  await ui.page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await ui.panel.locator("[data-live-dot]").evaluate(n => getComputedStyle(n).animationName), "none");
  await ui.page.emulateMedia({ reducedMotion: "no-preference" });
  await ui.page.keyboard.press("Shift+Tab");
  assert.equal(await ui.page.evaluate(() => document.activeElement?.textContent), "일시 중지");
  await ui.page.keyboard.press("Enter");
  await ui.status("일시 중지했어요. 마이크를 껐어요.");
  assert.equal(await ui.liveTracks(), 0);
  await ui.shot("paused-390");
  await ui.button("이어서 녹음").click();
  await ui.status("녹음 중이에요.");
  await ui.page.waitForTimeout(2000);
  await ui.button("녹음 마치기").click();
  await ui.status("녹음을 마쳤어요. 마이크를 껐어요.");
  assert.equal(await ui.liveTracks(), 0);
  assert.equal(uploads.length, 1); assert.equal(uploads[0].status, 200);
  assert.ok(uploads[0].value.totalSeconds > 3 && uploads[0].value.totalSeconds < 6, String(uploads[0].value.totalSeconds));
  assert.equal(transcripts.length, 1);
  assert.match((await ui.items())[0], /^0:00–0:0\d · synthetic fragment 1$/);
  await ui.shot("stopped-with-transcript-390");
  pass("record, pause releases tracks, resume, stop: one PCM16 upload and its transcript fragment");

  await ui.box("구간마다 전사").uncheck();
  await ui.button("새로 녹음").click();
  await ui.status("녹음 중이에요.");
  await ui.page.waitForTimeout(2000);
  await ui.button("녹음 마치기").click();
  await ui.status("녹음을 마쳤어요. 마이크를 껐어요.");
  assert.equal(uploads.length, 2); assert.equal(transcripts.length, 1); assert.equal(fixture.calls.length, 1);
  assert.match((await ui.items())[0], /저장됨 · 전사하지 않음$/);
  await ui.shot("transcription-declined-390");
  pass("transcription consent declined: saved without a speech call");

  await ui.button("새로 녹음").click();
  await ui.status("녹음 중이에요.");
  await ui.page.waitForTimeout(1500);
  await ui.button("녹음 버리기").click();
  await ui.status("녹음을 버렸어요.");
  assert.equal(uploads.length, 2); assert.equal(await ui.liveTracks(), 0);
  pass("discard: unsaved audio dropped, tracks stopped, no upload");

  await ui.box("구간마다 전사").check();
  hold = Promise.withResolvers();
  await ui.button("새로 녹음").click();
  await ui.status("녹음 중이에요.");
  await ui.page.waitForTimeout(2000);
  await ui.button("녹음 마치기").click();
  await ui.panel.locator("[data-live-transcript] li", { hasText: "전사 중" }).waitFor();
  await ui.button("새로 녹음").click();
  await ui.status("녹음 중이에요.");
  assert.match(await ui.panel.locator("[data-live-note]").textContent(), /이전 녹음의 남은 구간은 버렸어요\. 이미 요청한 전사는 비용이 발생할 수 있어요/);
  hold.resolve(); hold = undefined;
  await ui.page.waitForTimeout(500);
  assert.deepEqual(await ui.items(), []);
  await ui.shot("replaced-390");
  await ui.button("녹음 버리기").click();
  pass("replaced by a newer recording: obsolete fragment never shown, cost not claimed cancelled");

  await ui.button("새로 녹음").click();
  await ui.status("녹음 중이에요.");
  await ui.context.setOffline(true);
  await ui.status("오프라인이 되어 녹음을 멈췄어요.");
  assert.equal(await ui.liveTracks(), 0);
  await ui.button("새로 녹음").click();
  await ui.status("오프라인이에요. 연결된 뒤 다시 시작해 주세요.");
  await ui.shot("offline-390");
  await ui.context.setOffline(false);
  pass("offline: capture stopped; start refused while offline");

  if (!process.env.LMS_LIVE_SHORT) {
  const before = uploads.length;
  await ui.button("새로 녹음").click();
  await ui.status("녹음 중이에요.");
  await ui.page.waitForTimeout(34000);
  assert.equal(uploads.length, before + 1, "first 30-second segment uploaded while recording");
  await ui.panel.locator("[data-live-transcript] li", { hasText: /^0:00–0:30 · synthetic fragment/ }).waitFor();
  assert.equal(await ui.panel.locator("[data-live-status]").textContent(), "녹음 중이에요. 30초마다 저장합니다.");
  await ui.shot("rolling-390");
  await ui.panel.locator("[data-live-status]", { hasText: "최대 2분에 도달해 녹음을 마쳤어요." }).waitFor({ timeout: 100000 });
  await ui.page.waitForFunction(() => document.querySelectorAll("[data-live-transcript] li").length === 4
    && [...document.querySelectorAll("[data-live-transcript] li")].every(li => /synthetic fragment/.test(li.textContent)));
  assert.deepEqual(uploads.slice(before).map(u => u.value.totalSeconds), [30, 30, 30, 30]);
  assert.equal(await ui.liveTracks(), 0);
  assert.match(await ui.panel.locator("[data-live-timer]").textContent(), /2:00 \/ 2:00/);
  await ui.shot("cap-reached-390");
  pass("rolling 30-second segments transcribed during capture; cap at 120 s stops and releases");
  }


  const denied = await open(await launch(["--use-fake-device-for-media-stream", "--deny-permission-prompts"], true));
  await denied.button("마이크 녹음 준비").click();
  await denied.box("녹음 구간을 내 계정에 저장").check();
  await denied.button("녹음 시작").click();
  await denied.status("마이크 권한이 거부됐어요.");
  console.log("denied: " + JSON.stringify((await denied.mic()).errors));
  assert.equal(await denied.liveTracks(), 0);
  await denied.shot("permission-denied-390");
  pass("permission denied");
  await denied.context.browser().close();

  const unsupported = await open(await launch(["--use-fake-device-for-media-stream"]));
  await unsupported.button("마이크 녹음 준비").click();
  await unsupported.box("녹음 구간을 내 계정에 저장").check();
  await unsupported.button("녹음 시작").click();
  await unsupported.status("마이크를 열 수 없어요.");
  const seen = await unsupported.mic();
  console.log("headless without permission UI: " + JSON.stringify(seen.errors));
  assert.ok(seen.said.includes("브라우저의 마이크 권한 요청에 응답해 주세요."));
  pass("no permission UI: prompt status shown, then an honest failure");
  await unsupported.context.browser().close();

  const none = await open(await launch([]), { permissions: ["microphone"] });
  await none.button("마이크 녹음 준비").click();
  await none.box("녹음 구간을 내 계정에 저장").check();
  await none.button("녹음 시작").click();
  await none.status(/마이크가 없어요|마이크를 열 수 없어요/);
  console.log("no-device status: " + await none.panel.locator("[data-live-status]").textContent());
  await none.shot("no-device-390");
  pass("no capture device");
  await none.context.browser().close();
  // DP04.27: the app session expires under a segment upload. The microphone stops, the unsaved segment is held in
  // memory (never discarded, never in web storage), the shared expired state offers 다시 로그인, and after signing in
  // again '보관한 구간 저장' sends the same bytes through the real gateway and the run finishes with its transcript.
  for (const width of [1440, 390]) {
    await ui.page.setViewportSize({ width, height: 900 });
    await ui.button("새로 녹음").click();
    await ui.status("녹음 중이에요.");
    await ui.page.waitForTimeout(2000);
    const before = uploads.length, heard = transcripts.length;
    fixture.revoke();
    await ui.button("녹음 마치기").click();
    await ui.status("저장하지 못한 구간 1개를 이 화면에만 보관하고 있어요");
    await ui.panel.getByText("로그인이 만료되었어요").waitFor();
    assert.ok(await ui.panel.getByRole("button", { name: "다시 로그인" }).isVisible(), width + ": offers sign-in");
    assert.equal(await ui.liveTracks(), 0, width + ": the microphone is off");
    assert.deepEqual(uploads.slice(before).map(u => u.status), [401], width + ": one refused upload, not retried");
    assert.doesNotMatch(await ui.panel.innerText(), /버렸어요/, width + ": nothing said to be discarded");
    assert.equal(await ui.page.evaluate(() => /RIFF|audio/.test(JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }))),
      false, width + ": nothing of the audio in web storage");
    assert.ok(await ui.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no horizontal scroll at " + width);
    await ui.shot("reauth-held-" + width);
    fixture.restore();
    await ui.button("보관한 구간 저장").click();
    await ui.status("녹음을 마쳤어요. 마이크를 껐어요.");
    const sent = uploads.slice(before);
    assert.deepEqual(sent.map(u => u.status), [401, 200], width + ": the held part is sent once more and saved");
    assert.ok(sent[0].bytes.equals(sent[1].bytes), width + ": the same bytes, not a re-recording");
    assert.equal(transcripts.length, heard + 1, width + ": its transcription runs once");
    assert.ok((await ui.items()).some(item => /^0:00–0:0\d · .+/.test(item) && !/저장|전사 중/.test(item)), width + ": its transcript is shown");
    await ui.shot("reauth-resent-" + width);
  }
  pass("reauth_required (401) at 1440 and 390: stopped, unsaved audio held, resent as the same bytes after sign-in");
  await ui.context.close();
  console.log("PASS " + results.length + " live recording scenarios");
} finally { await browser.close(); fixture.close(); }
