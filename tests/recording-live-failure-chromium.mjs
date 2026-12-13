// DP04.10 slice 2: option C live-microphone recording failure modes (Chromium fake microphone), built app
// (node apps/web/build.mjs first), synthetic only, no paid STT: node tests/recording-live-failure-chromium.mjs
// A segment upload interrupted once is retried and lands; a segment that never answers, or keeps failing, says so and
// the run carries on; a transcription that never answers is named as unknown, never left "전사 중"; parts already
// saved stay attributable when a later part fails. leaked() is false everywhere.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { LEAK_SENTINEL, leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://recording-live-failures.invalid", TENANT = "app:recording-fixture";
const SHORT = process.env.LMS_LIVE_SHORT === "1";
const browser = await chromium.launch({ headless: true, args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });

/** Upload/transcribe answers with access to the WAV bytes (seconds come from the header), layered over the shared helper. */
async function open(width, plan) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
  await mountLiveApp(context, { html, origin, answer: (m, p) => p === "/api/student/recordings/status" ? [200, { available: true, tenantId: TENANT }] : null });
  // U107: every AudioContext and captured track, so a check can stand in for what the OS does to the input.
  await context.addInitScript(() => {
    window.__ctx = []; window.__tracks = [];
    const AC = window.AudioContext;
    window.AudioContext = class extends AC { constructor(...a) { super(...a); window.__ctx.push(this); } };
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async c => { const s = await gum(c); window.__tracks.push(...s.getAudioTracks()); return s; };
  });
  const uploads = [], transcribes = [];
  let n = 0;
  await context.route(origin + "/api/student/recordings", async route => {
    const bytes = route.request().postDataBuffer(), rate = bytes.readUInt32LE(24), seconds = (bytes.length - 44) / 2 / rate;
    const attempt = uploads.push(seconds);
    const mode = plan.upload(attempt);
    if (mode === "hang") return new Promise(() => {});
    if (mode === "503") return route.fulfill({ status: 503, json: { status: "unavailable", detail: LEAK_SENTINEL } });
    if (mode === "401") return route.fulfill({ status: 401, json: { status: "sign_in_required", detail: LEAK_SENTINEL } });
    const recording = { tenantId: TENANT, artifactId: "recordings/live-" + (++n), revisionId: String(n).padStart(64, "0") };
    return route.fulfill({ json: { recording, totalSeconds: seconds } });
  });
  await context.route(origin + "/api/student/recordings/transcribe", async route => {
    const body = route.request().postDataJSON(), attempt = transcribes.push(body);
    if (plan.transcribe?.(attempt) === "hang") return new Promise(() => {});
    const r = body.recording;
    return route.fulfill({ json: { recording: r, fragments: [{ index: 0, text: "합성 전사 " + attempt, recording: r,
      transcript: { ...r, artifactId: r.artifactId + "#transcript-0" } }] } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(origin + "/?onboarding=0#settings");
  const live = page.locator("[data-live-recording]");
  const status = live.locator("[data-live-status]");
  await live.getByRole("button", { name: "마이크 녹음 준비" }).click();
  await status.filter({ hasText: "동의할 항목을 고른 뒤" }).waitFor();
  await live.getByLabel("녹음 구간을 내 계정에 저장하는 데 동의해요").check();
  await live.getByLabel(/구간마다 전사하는 데 동의해요/).check();
  await live.getByRole("button", { name: "녹음 시작" }).click();
  await status.filter({ hasText: "녹음 중이에요" }).waitFor();
  return { context, page, live, status, uploads, transcribes, items: () => live.locator("[data-live-transcript] li").allTextContents() };
}
const noLeak = async (page, label) => assert.ok(!leaked(await page.evaluate(() => document.body.innerText)), label + ": nothing raw on the page");

try {
  for (const width of [1440, 390]) {
    // 0) the live microphone's connection check: a hung /status is bounded and says so; the student can retry.
    {
      const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
      const net = await mountLiveApp(context, { html, origin });
      net.fail(["/api/student/recordings/status"], "hang");
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      await page.clock.install({ time: new Date("2026-09-15T01:00:00Z") });
      await page.goto(origin + "/?onboarding=0#settings");
      const live = page.locator("[data-live-recording]");
      await live.getByRole("button", { name: "마이크 녹음 준비" }).click();
      await page.clock.fastForward(11_000);
      await live.locator("[data-live-status]").filter({ hasText: /응답이 없어/ }).waitFor();
      assert.ok(await live.getByRole("button", { name: "마이크 녹음 준비" }).isVisible(), `${width}: the student can try again`);
      await noLeak(page, `${width} live status hang`);
      await context.close();
    }
    // 1) a segment upload interrupted once (503) is retried with the same bytes and lands; its transcript arrives.
    {
      const t = await open(width, { upload: a => a === 1 ? "503" : "ok" });
      await t.page.waitForTimeout(2_000);
      await t.live.getByRole("button", { name: "녹음 마치기" }).click();
      await t.status.filter({ hasText: "녹음을 마쳤어요" }).waitFor();
      await t.live.locator("[data-live-transcript] li", { hasText: "합성 전사 1" }).waitFor();
      assert.equal(t.uploads.length, 2, `${width}: one retry`);
      assert.equal(t.uploads[0], t.uploads[1], `${width}: the retry resends the same segment`);
      await noLeak(t.page, `${width} upload retry`);
      await t.context.close();
    }
    // 2) a transcription that never answers is bounded and named as unknown, never left as "전사 중".
    {
      const t = await open(width, { upload: () => "ok", transcribe: () => "hang" });
      await t.page.waitForTimeout(2_000);
      await t.page.clock.install();
      await t.live.getByRole("button", { name: "녹음 마치기" }).click();
      await t.live.locator("[data-live-transcript] li", { hasText: "저장됨 · 전사 중" }).waitFor();
      await t.page.clock.fastForward(181_000);
      await t.live.locator("[data-live-transcript] li", { hasText: "전사 응답이 없어 결과를 아직 몰라요" }).waitFor();
      await t.status.filter({ hasText: "녹음을 마쳤어요" }).waitFor();
      assert.ok((await t.items()).every(i => !/전사 중/.test(i)), `${width}: nothing left transcribing`);
      await noLeak(t.page, `${width} transcribe hang`);
      await t.context.close();
    }
    // 3) an upload that never answers, twice: bounded, said, the run ends normally (nothing saved, nothing to attribute).
    {
      const t = await open(width, { upload: () => "hang" });
      await t.page.waitForTimeout(2_000);
      await t.page.clock.install();
      await t.live.getByRole("button", { name: "녹음 마치기" }).click();
      await t.page.clock.fastForward(61_000);
      await t.page.clock.fastForward(61_000);
      await t.live.locator("[data-live-transcript] li", { hasText: "저장 응답이 없어요" }).waitFor();
      await t.status.filter({ hasText: "녹음을 마쳤어요" }).waitFor();
      assert.equal(t.uploads.length, 2, `${width}: one retry, then stop asking`);
      assert.equal(await t.live.locator("[data-recording-attribution]:visible").count(), 0);
      await noLeak(t.page, `${width} upload hang`);
      await t.context.close();
    }
    // 5) DP04.27: the app session expires before a segment is saved. The microphone stops, the unsaved segment is held in
    //    memory (never discarded), the shared expired state offers 다시 로그인, and '보관한 구간 저장' sends the same bytes.
    {
      const t = await open(width, { upload: a => a === 1 ? "401" : "ok" });
      await t.page.waitForTimeout(2_000);
      await t.live.getByRole("button", { name: "녹음 마치기" }).click();
      await t.live.getByText("로그인이 만료되었어요").waitFor();
      assert.ok(await t.live.getByRole("button", { name: "다시 로그인" }).isVisible(), `${width}: offers sign-in`);
      assert.match(await t.status.innerText(), /보관/, `${width}: the unsaved part is named as kept, not discarded`);
      assert.doesNotMatch(await t.live.innerText(), /버렸어요/, `${width}: nothing said to be discarded`);
      await t.live.getByRole("button", { name: "보관한 구간 저장" }).click();
      await t.status.filter({ hasText: "녹음을 마쳤어요" }).waitFor();
      assert.equal(t.uploads.length, 2, `${width}: the held part is sent once more`);
      assert.equal(t.uploads[0], t.uploads[1], `${width}: the same segment`);
      await t.live.locator("[data-live-transcript] li", { hasText: "합성 전사 1" }).waitFor();
      assert.equal(await t.page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })).then(x => /RIFF|audio/.test(x)), false,
        `${width}: nothing of the audio in web storage`);
      await noLeak(t.page, `${width} expired hold`);
      await t.context.close();
    }
    // 6) U68: opening another screen mid-recording stops the recording and keeps the unsaved tail: it is saved and
    //    transcribed, and coming back to 설정 shows it, never a silently emptied panel.
    {
      const t = await open(width, { upload: () => "ok" });
      await t.page.waitForTimeout(2_000);
      await t.page.evaluate(() => { location.hash = "#notes"; });
      await t.page.waitForFunction(() => location.hash === "#notes");
      await t.page.waitForTimeout(1_000);
      await t.page.evaluate(() => { location.hash = "#settings"; });
      await t.live.locator("[data-live-transcript] li", { hasText: "합성 전사 1" }).waitFor();
      assert.equal(t.uploads.length, 1, `${width}: the tail recorded before leaving is saved once`);
      assert.ok(t.uploads[0] >= 2, `${width}: the whole tail, not a fragment`);
      assert.match(await t.status.innerText(), /화면을 떠나 녹음을 멈췄어요/, `${width}: says why the recording stopped`);
      assert.doesNotMatch(await t.live.innerText(), /버렸어요|녹음 중이에요/, `${width}: nothing discarded, the microphone is off`);
      await noLeak(t.page, `${width} leave mid-recording`);
      await t.context.close();
    }
    // 7) U68: segments held after a session expiry survive leaving the screen; back on 설정 they are still offered
    //    for '보관한 구간 저장', and nothing is sent while the session is still expired.
    {
      const t = await open(width, { upload: a => a === 1 ? "401" : "ok" });
      await t.page.waitForTimeout(2_000);
      await t.live.getByRole("button", { name: "녹음 마치기" }).click();
      await t.live.getByText("로그인이 만료되었어요").waitFor();
      await t.page.evaluate(() => { location.hash = "#calendar"; });
      await t.page.waitForTimeout(1_000);
      await t.page.evaluate(() => { location.hash = "#settings"; });
      await t.live.getByRole("button", { name: "보관한 구간 저장" }).waitFor();
      assert.equal(t.uploads.length, 1, `${width}: nothing resent behind the student's back`);
      assert.match(await t.status.innerText(), /보관/, `${width}: still named as kept`);
      await t.live.getByRole("button", { name: "보관한 구간 저장" }).click();
      await t.status.filter({ hasText: "녹음을 마쳤어요" }).waitFor();
      assert.equal(t.uploads.length, 2, `${width}: the held part is sent once more`);
      assert.equal(t.uploads[0], t.uploads[1], `${width}: the same segment`);
      await noLeak(t.page, `${width} leave while held`);
      await t.context.close();
    }
    // 8) U68: closing or reloading the tab with unsaved audio asks first (beforeunload); staying keeps recording. Once
    //    everything is saved, closing does not ask.
    {
      const t = await open(width, { upload: () => "ok" });
      await t.page.waitForTimeout(1_500);
      const dialogs = [];
      t.page.on("dialog", d => { dialogs.push(d.type()); void d.dismiss(); });
      await t.page.close({ runBeforeUnload: true });
      await t.page.waitForTimeout(500);
      assert.deepEqual(dialogs, ["beforeunload"], `${width}: asks before closing with unsaved audio`);
      assert.ok(!t.page.isClosed(), `${width}: staying keeps the page`);
      await t.status.filter({ hasText: "녹음 중이에요" }).waitFor();
      await t.live.getByRole("button", { name: "녹음 마치기" }).click();
      await t.status.filter({ hasText: "녹음을 마쳤어요. 마이크를 껐어요." }).waitFor();
      const closed = new Promise(resolve => t.page.once("close", resolve));
      await t.page.close({ runBeforeUnload: true });
      await closed;
      assert.deepEqual(dialogs, ["beforeunload"], `${width}: nothing unsaved, nothing asked`);
      await t.context.close();
    }
    // U107. The fake device cannot take a phone call or be unplugged, so these checks drive the signals such events
    //    produce: AudioContext.suspend() (an OS audio interruption), a track's mute/unmute with the track disabled (the
    //    source delivering silence), and a track's "ended" event (an unplugged device or a revoked permission).
    // 9) the input is interrupted and comes back: the panel tries one resume and the recording carries on.
    {
      const t = await open(width, { upload: () => "ok" });
      const timer = t.live.locator("[data-live-timer]");
      await t.page.waitForTimeout(1_500);
      await t.page.evaluate(() => window.__ctx.at(-1).suspend());
      await t.page.waitForTimeout(2_500);
      assert.equal(await t.page.evaluate(() => window.__ctx.at(-1).state), "running", `${width}: one resume brings the input back`);
      await t.status.filter({ hasText: "녹음 중이에요" }).waitFor();
      assert.match(await timer.innerText(), /녹음 중 0:0[2-9]/, `${width}: the timer moves on after the interruption`);
      await noLeak(t.page, `${width} interrupted and resumed`);
      await t.context.close();
    }
    // 10) the input is interrupted and the resume is refused: the panel leaves 녹음 중 and says no sound is coming in,
    //     then, bounded, stops like 녹음 마치기 and saves what was recorded.
    {
      const t = await open(width, { upload: () => "ok" });
      await t.page.waitForTimeout(2_000);
      await t.page.clock.install();
      await t.page.evaluate(() => { const c = window.__ctx.at(-1); c.resume = () => Promise.reject(new DOMException("interrupted", "InvalidStateError")); return c.suspend(); });
      await t.status.filter({ hasText: "소리가 들어오지 않아요" }).waitFor();
      assert.equal(await t.live.locator("[data-live-dot]:visible").count(), 0, `${width}: no recording dot while nothing is captured`);
      assert.doesNotMatch(await t.live.locator("[data-live-timer]").innerText(), /녹음 중/, `${width}: the timer does not claim recording`);
      await t.page.clock.fastForward(11_000);
      await t.status.filter({ hasText: "소리가 계속 들어오지 않아 녹음을 마쳤어요" }).waitFor();
      await t.live.locator("[data-live-transcript] li", { hasText: "합성 전사" }).waitFor();
      assert.equal(t.uploads.length, 1, `${width}: what was recorded is saved once`);
      assert.ok(t.uploads[0] >= 2, `${width}: the part before the interruption`);
      await noLeak(t.page, `${width} interrupted for good`);
      await t.context.close();
    }
    // 11) the input is muted for a while: the panel says so and the silent stretch is not saved as lecture audio.
    {
      const t = await open(width, { upload: () => "ok" });
      await t.page.waitForTimeout(2_000);
      await t.page.evaluate(() => { const k = window.__tracks.at(-1); k.enabled = false; k.dispatchEvent(new Event("mute")); });
      await t.status.filter({ hasText: "소리가 들어오지 않아요" }).waitFor();
      await t.page.waitForTimeout(3_000);
      await t.page.evaluate(() => { const k = window.__tracks.at(-1); k.enabled = true; k.dispatchEvent(new Event("unmute")); });
      await t.status.filter({ hasText: "녹음 중이에요" }).waitFor();
      await t.page.waitForTimeout(1_000);
      await t.live.getByRole("button", { name: "녹음 마치기" }).click();
      await t.status.filter({ hasText: "녹음을 마쳤어요. 마이크를 껐어요." }).waitFor();
      assert.equal(t.uploads.length, 1, `${width}: one saved part`);
      assert.ok(t.uploads[0] <= 4.5, `${width}: the 3-second muted stretch is not in it (saved ${t.uploads[0]} s of about 6 s)`);
      await noLeak(t.page, `${width} muted`);
      await t.context.close();
    }
    // 12) the microphone ends mid-recording (unplugged): its own message, not "cannot open"; what was recorded is saved.
    //     With the permission withdrawn (permissions.query says denied), the denied guidance instead.
    for (const permission of ["granted", "denied"]) {
      const t = await open(width, { upload: () => "ok" });
      await t.page.waitForTimeout(2_000);
      await t.page.evaluate(state => {
        const query = navigator.permissions.query.bind(navigator.permissions);
        navigator.permissions.query = d => d?.name === "microphone" ? Promise.resolve({ state }) : query(d);
        window.__tracks.at(-1).dispatchEvent(new Event("ended"));
      }, permission);
      const said = permission === "denied" ? "마이크 권한이 거부됐어요" : "마이크 연결이 끊겨 녹음을 멈췄어요";
      await t.status.filter({ hasText: said }).waitFor();
      assert.doesNotMatch(await t.status.innerText(), /열 수 없어요/, `${width} ${permission}: not called a failure to open`);
      await t.live.locator("[data-live-transcript] li", { hasText: "합성 전사" }).waitFor();
      assert.equal(t.uploads.length, 1, `${width} ${permission}: what was recorded is saved`);
      await noLeak(t.page, `${width} ended ${permission}`);
      await t.context.close();
    }
  }
  // 4) parts already saved stay attributable when a later part keeps failing (one 30-second segment, then 503s).
  if (!SHORT) {
    const t = await open(390, { upload: a => a === 1 ? "ok" : "503" });
    await t.live.locator("[data-live-transcript] li", { hasText: /^0:00–0:30 · 합성 전사/ }).waitFor({ timeout: 45_000 });
    await t.page.waitForTimeout(2_500); // a tail beyond the first segment, which will fail to save
    await t.live.getByRole("button", { name: "녹음 마치기" }).click();
    await t.status.filter({ hasText: "녹음을 마쳤어요" }).waitFor();
    await t.live.locator("[data-live-transcript] li", { hasText: "저장하지 못했어요 · 다른 구간은 계속 저장해요" }).waitFor();
    await t.live.locator("[data-recording-attribution]:visible").waitFor();
    await noLeak(t.page, "390 saved parts kept");
    await t.context.close();
  }
  console.log(`PASS DP04.10 live recording at 1440 and 390: interrupted upload retried once and landed, hung transcription named unknown, hung upload bounded, leaving mid-recording keeps the tail and held parts, closing with unsaved audio asks first, an interrupted, muted or ended input is said and its recording kept${SHORT ? "" : ", saved parts kept attributable after later failures"}; no leak`);
} finally { await browser.close(); }
