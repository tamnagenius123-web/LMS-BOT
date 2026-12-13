// DP04.10: option C live failure modes on the recording file path and class-meeting attribution, at the network boundary
// of the built app (node apps/web/build.mjs first), at 1440 and 390, synthetic only:
//   node tests/recording-failure-modes-chromium.mjs
// Every injected mode (401, 403, 409, 503, timeout, offline, hang, empty) must end in honest Korean copy that names the
// state, never a spinner left forever (LOADING), never raw bodies/keys/tenant ids (leaked), never a completed transcript
// that was not received, with the saved recording kept on a transient failure and focus on a sensible element.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { LEAK_SENTINEL, leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://recording-failures.invalid";
const TENANT = "app:recording-fixture";
const recording = { tenantId: TENANT, artifactId: "recordings/fixture", revisionId: "a".repeat(64) };
const transcript = { recording, fragments: [{ index: 0, text: "합성 전사 문장", recording,
  transcript: { ...recording, artifactId: "recordings/fixture#transcript-0" } }] };
// 44-byte RIFF/WAVE header + a few PCM16 samples: enough for the client's size check; the route is stubbed.
const wav = Buffer.concat([Buffer.from("RIFF\x00\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x80\x3e\x00\x00\x00\x7d\x00\x00\x02\x00\x10\x00data\x08\x00\x00\x00", "binary"), Buffer.alloc(8)]);
const answer = (method, path) => {
  if (path === "/api/student/recordings/status") return [200, { available: true, tenantId: TENANT }];
  if (method === "POST" && path === "/api/student/recordings") return [200, { recording, totalSeconds: 30 }];
  if (method === "POST" && path === "/api/student/recordings/transcribe") return [200, transcript];
  if (method === "POST" && path === "/api/student/recordings/attribute")
    return [200, { replayed: false, occurrence: { courseKey: "x", date: "2026-09-14", dayOfWeek: "mon", meetings: [{ periodText: "1교시" }] } }];
  return null;
};

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
async function open(width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
  const net = await mountLiveApp(context, { html, origin, answer });
  const page = await context.newPage();
  page.setDefaultTimeout(8_000);
  await page.clock.install({ time: new Date("2026-09-15T01:00:00Z") });
  await page.goto(origin + "/?onboarding=0#settings");
  const section = page.locator('section[aria-label="녹음 및 전사"]');
  const status = section.locator("[data-recording-status]");
  return { context, net, page, section, status };
}
const pageText = page => page.evaluate(() => document.body.innerText);
const noLeak = async (page, label) => assert.ok(!leaked(await pageText(page)), `${label}: nothing raw reaches the page`);

try {
  for (const width of [1440, 390]) {
    // 1) the connection check: a hung request is bounded; every failure says the connection is unavailable.
    for (const mode of ["hang", "401", "403", "503", "timeout", "offline", "empty"]) {
      const t = await open(width);
      t.net.fail(["/api/student/recordings/status"], mode, () => ({ available: true }));
      await t.section.getByRole("button", { name: "녹음 파일 열기" }).click();
      if (mode === "hang") await t.page.clock.fastForward(11_000);
      await t.status.filter({ hasNotText: /확인하고 있어요/ }).waitFor();
      const said = await t.status.textContent();
      assert.match(said, mode === "hang" ? /응답이 없어/ : /사용할 수 없/, `${width} status ${mode}: ${said}`);
      assert.ok(await t.section.getByRole("button", { name: "녹음 파일 열기" }).isVisible(), `${width} status ${mode}: the student can try again`);
      await noLeak(t.page, `${width} status ${mode}`);
      await t.context.close();
    }

    // 2) upload: hang and transient failures keep the chosen file and allow a retry (uploads are content-addressed).
    for (const mode of ["hang", "503", "timeout", "offline"]) {
      const t = await open(width);
      await t.section.getByRole("button", { name: "녹음 파일 열기" }).click();
      await t.status.filter({ hasText: /WAV 파일을 선택해 주세요/ }).waitFor();
      await t.section.locator('input[type="file"]').setInputFiles({ name: "fixture.wav", mimeType: "audio/wav", buffer: wav });
      t.net.fail(["/api/student/recordings"], mode);
      await t.section.getByRole("button", { name: "녹음 파일 업로드에 동의" }).click();
      if (mode === "hang") await t.page.clock.fastForward(61_000);
      await t.status.filter({ hasNotText: /저장하고 있어요/ }).waitFor();
      const said = await t.status.textContent();
      assert.match(said, mode === "hang" ? /응답이 없어/ : /저장하지 못했어요|확인하지 못했어요|오프라인/, `${width} upload ${mode}: ${said}`);
      const retry = t.section.getByRole("button", { name: "녹음 파일 업로드에 동의" });
      assert.ok(await retry.isVisible() && await retry.isEnabled(), `${width} upload ${mode}: retry with the same file`);
      t.net.heal();
      await retry.click();
      await t.status.filter({ hasText: /녹음 파일을 저장했습니다/ }).waitFor();
      await noLeak(t.page, `${width} upload ${mode}`);
      await t.context.close();
    }

    // 3) transcription that stays pending: bounded, named, saved recording kept, recheck works once healed.
    for (const mode of ["hang", "503", "timeout", "offline"]) {
      const t = await open(width);
      await t.section.getByRole("button", { name: "녹음 파일 열기" }).click();
      await t.status.filter({ hasText: /WAV 파일을 선택해 주세요/ }).waitFor();
      await t.section.locator('input[type="file"]').setInputFiles({ name: "fixture.wav", mimeType: "audio/wav", buffer: wav });
      await t.section.getByRole("button", { name: "녹음 파일 업로드에 동의" }).click();
      await t.status.filter({ hasText: /녹음 파일을 저장했습니다/ }).waitFor();
      t.net.fail(["/api/student/recordings/transcribe"], mode);
      await t.section.getByRole("button", { name: "전사 비용 사용에 동의하고 시작" }).click();
      if (mode === "hang") await t.page.clock.fastForward(181_000);
      await t.status.filter({ hasText: /아직 전사 중|오프라인/ }).waitFor();
      assert.doesNotMatch(await t.status.textContent(), /완료/, `${width} transcribe ${mode}: never complete`);
      assert.equal(await t.section.locator("[data-recording-transcript]").textContent(), "", "no transcript shown that was not received");
      const recheck = t.section.getByRole("button", { name: "전사 다시 확인" });
      assert.ok(await recheck.isVisible(), `${width} transcribe ${mode}: the saved recording can be rechecked`);
      assert.equal(await t.page.evaluate(() => document.activeElement?.textContent), "전사 다시 확인", `${width} transcribe ${mode}: focus on the recheck`);
      t.net.heal();
      await recheck.click();
      await t.status.filter({ hasText: /전사가 완료됐습니다/ }).waitFor();
      assert.equal(await t.section.locator("[data-recording-transcript]").textContent(), "합성 전사 문장");
      await noLeak(t.page, `${width} transcribe ${mode}`);
      await t.context.close();
    }

    // 4) a changed recording (409) or an expired login (401) is not retried as if it could work. Since DP04.27 (90d0d3fd)
    // a 401 is the shared expired state beside the status line (로그인이 만료되었어요 + 다시 로그인), the status names the
    // possible cost, and the saved recording stays for the same 전사 button after sign-in.
    for (const [mode, copy] of [["409", /녹음이 바뀌어/], ["401", /비용이 발생할 수 있어요/]]) {
      const t = await open(width);
      await t.section.getByRole("button", { name: "녹음 파일 열기" }).click();
      await t.status.filter({ hasText: /WAV 파일을 선택해 주세요/ }).waitFor();
      await t.section.locator('input[type="file"]').setInputFiles({ name: "fixture.wav", mimeType: "audio/wav", buffer: wav });
      await t.section.getByRole("button", { name: "녹음 파일 업로드에 동의" }).click();
      await t.status.filter({ hasText: /녹음 파일을 저장했습니다/ }).waitFor();
      t.net.fail(["/api/student/recordings/transcribe"], mode);
      await t.section.getByRole("button", { name: "전사 비용 사용에 동의하고 시작" }).click();
      await t.status.filter({ hasNotText: /전사 처리 중/ }).waitFor();
      assert.match(await t.status.textContent(), copy, `${width} transcribe ${mode}`);
      assert.equal(await t.section.getByRole("button", { name: "전사 다시 확인" }).count(), 0);
      assert.equal(await t.section.locator("[data-recording-transcript]").textContent(), "", `${width} transcribe ${mode}: no transcript that was not received`);
      if (mode === "401") {
        await t.section.getByText("로그인이 만료되었어요", { exact: false }).waitFor();
        assert.equal(await t.section.getByRole("button", { name: "다시 로그인" }).count(), 1, `${width} transcribe 401: offers sign-in`);
        assert.ok(await t.section.getByRole("button", { name: "전사 비용 사용에 동의하고 시작" }).isVisible(), `${width} transcribe 401: the saved recording is kept for the same button`);
      }
      await noLeak(t.page, `${width} transcribe ${mode}`);
      await t.context.close();
    }

    // 5) attribution: a hung request is bounded and the student can try again (the route replays).
    {
      const t = await open(width);
      await t.section.getByRole("button", { name: "녹음 파일 열기" }).click();
      await t.status.filter({ hasText: /WAV 파일을 선택해 주세요/ }).waitFor();
      await t.section.locator('input[type="file"]').setInputFiles({ name: "fixture.wav", mimeType: "audio/wav", buffer: wav });
      await t.section.getByRole("button", { name: "녹음 파일 업로드에 동의" }).click();
      // The file path's attribution group (the live-recording section mounts its own, hidden until it has segments).
      const group = t.section.locator("[data-recording-attribution]:visible");
      await group.getByRole("combobox", { name: "과목" }).locator("option").nth(1).waitFor({ state: "attached" });
      await group.getByRole("combobox", { name: "과목" }).selectOption({ index: 1 });
      await group.getByLabel("수업 날짜").fill("2026-09-14");
      t.net.fail(["/api/student/recordings/attribute"], "hang");
      await group.getByRole("button", { name: "이 수업으로 지정" }).click();
      await t.page.clock.fastForward(16_000);
      const said = group.locator("[data-attribution-status]");
      await said.filter({ hasText: /응답이 없어/ }).waitFor();
      assert.ok(await group.getByRole("button", { name: "이 수업으로 지정" }).isEnabled(), `${width} attribute hang: retry allowed`);
      await noLeak(t.page, `${width} attribute hang`);
      await t.context.close();
    }
  }
  console.log(`PASS DP04.10 recording file path + attribution at 1440 and 390: bounded hangs, honest copy, saved recording kept, recheck after pending transcription, no leak of ${LEAK_SENTINEL.length}-char sentinel`);
} finally { await browser.close(); }
