// U81: every paid action the web starts re-reads today's usage when it answers, at 1440 and 390 (built app, synthetic
// only, no paid call): node apps/web/build.mjs && node tests/u81-paid-reread-chromium.mjs
// - recording files: 전사 answered, and refused (503), each re-read usage
// - live recording: a segment's transcription answer re-reads usage
// - collect: its answer re-reads usage (through the account change it reports)
// - proposals: a 요약 제안 answer re-reads usage even when the timetable's 다시 확인 superseded the click
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://u81-paid-reread.invalid", TENANT = "app:recording-fixture";
const recording = { tenantId: TENANT, artifactId: "recordings/fixture", revisionId: "a".repeat(64) };
const transcriptOf = r => ({ recording: r, fragments: [{ index: 0, text: "합성 전사 문장", recording: r,
  transcript: { ...r, artifactId: r.artifactId + "#transcript-0" } }] });
const wav = Buffer.concat([Buffer.from("RIFF\x00\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x80\x3e\x00\x00\x00\x7d\x00\x00\x02\x00\x10\x00data\x08\x00\x00\x00", "binary"), Buffer.alloc(8)]);
const USAGE = { day: "2026-09-15", metered: true, spentUSD: 1, heldUSD: 0, capUSD: 3, capSource: "explicit", capReached: false, byRoute: { generation: 1 } };
const CONNECTED = { state: "connected", loginId: "synthetic", credential: "sealed", verification: { status: "verified", reason: null },
  collection: { status: "committed", reason: null }, updatedAt: null };
const NOTE = { noteId: "b".repeat(64), revisionId: "c".repeat(64), title: "합성 노트", body: "저장된 본문" };

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN,
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
async function open(width, extra = () => null) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
  let n = 0;
  const net = await mountLiveApp(context, { html, origin, answer: (method, path, body) => {
    if (path === "/api/student/usage") return [200, USAGE];
    const own = extra(method, path, body);
    if (own) return own;
    if (path === "/api/student/recordings/status") return [200, { available: true, tenantId: TENANT }];
    if (method === "POST" && path === "/api/student/recordings") {
      return [200, { recording: { ...recording, artifactId: "recordings/fixture-" + (++n) }, totalSeconds: 30 }];
    }
    if (method === "POST" && path === "/api/student/recordings/transcribe") return [200, transcriptOf(body.recording)];
    return null;
  } });
  const page = await context.newPage(); page.setDefaultTimeout(10_000);
  const errors = []; page.on("pageerror", e => errors.push(String(e)));
  await page.goto(origin + "/?onboarding=0#settings");
  await page.waitForFunction(() => document.querySelector("#lms-account") !== null);
  const reads = () => net.calls.filter(c => c === "GET /api/student/usage").length;
  /** Waits until usage has been read again after `before`. */
  const reread = async (before, label) => {
    const t0 = Date.now();
    while (reads() <= before) {
      if (Date.now() - t0 > 6_000) assert.fail(`${label}: usage was not read again (${reads()} reads)`);
      await page.waitForTimeout(100);
    }
  };
  return { context, net, page, errors, reads, reread };
}

const results = [];
async function check(name, run) {
  try { await run(); results.push([name, true]); console.log("PASS " + name); }
  catch (e) { results.push([name, false]); console.log("FAIL " + name + " — " + String(e.message).split("\n")[0].slice(0, 200)); }
}
try {
  for (const width of [1440, 390]) {
    // recording files: 전사 answered, then refused (503): both re-read usage
    for (const mode of ["ok", "503"]) await check(`${width} recording files ${mode}`, async () => {
      const t = await open(width);
      const section = t.page.locator('section[aria-label="녹음 및 전사"]'), status = section.locator("[data-recording-status]");
      await section.getByRole("button", { name: "녹음 파일 열기" }).click();
      await status.filter({ hasText: /WAV 파일을 선택해 주세요/ }).waitFor();
      await section.locator('input[type="file"]').setInputFiles({ name: "fixture.wav", mimeType: "audio/wav", buffer: wav });
      await section.getByRole("button", { name: "녹음 파일 업로드에 동의" }).click();
      await status.filter({ hasText: /녹음 파일을 저장했습니다/ }).waitFor();
      const consent = section.getByRole("button", { name: "전사 비용 사용에 동의하고 시작" });
      if (mode === "503") t.net.fail(["/api/student/recordings/transcribe"], "503");
      await t.page.waitForTimeout(300);
      const before = t.reads();
      await consent.click();
      await status.filter({ hasText: mode === "ok" ? /전사가 완료됐습니다/ : /전사/ }).waitFor();
      try { await t.reread(before, `${width} files ${mode}`); assert.deepEqual(t.errors, []); } finally { await t.context.close(); }
    });
    // live recording: the segment's transcription answer re-reads usage
    await check(`${width} live recording`, async () => {
      const t = await open(width);
      // a segment's answer names its own length (recording-live checks it against the WAV header)
      await t.context.route(origin + "/api/student/recordings", route => {
        const bytes = route.request().postDataBuffer(), seconds = (bytes.length - 44) / 2 / bytes.readUInt32LE(24);
        return route.fulfill({ json: { recording: { ...recording, artifactId: "recordings/live-1" }, totalSeconds: seconds } });
      });
      const live = t.page.locator("[data-live-recording]"), status = live.locator("[data-live-status]");
      await live.getByRole("button", { name: "마이크 녹음 준비" }).click();
      await status.filter({ hasText: "동의할 항목을 고른 뒤" }).waitFor();
      await live.getByLabel("녹음 구간을 내 계정에 저장하는 데 동의해요").check();
      await live.getByLabel(/구간마다 전사하는 데 동의해요/).check();
      await live.getByRole("button", { name: "녹음 시작" }).click();
      await status.filter({ hasText: "녹음 중이에요" }).waitFor();
      await t.page.waitForTimeout(1_500);
      const before = t.reads();
      await live.getByRole("button", { name: "녹음 마치기" }).click();
      await live.locator("[data-live-transcript] li", { hasText: "합성 전사 문장" }).waitFor();
      try { await t.reread(before, `${width} live`); assert.deepEqual(t.errors, []); } finally { await t.context.close(); }
    });
    // collect: its answer re-reads usage (the study build is paid before it answers)
    await check(`${width} collect`, async () => {
      const t = await open(width, (method, path) => method === "POST" && path === "/api/student/collect" ? [200, CONNECTED] : null);
      const connection = t.page.getByRole("region", { name: "학생 계정 연결", exact: true });
      const collect = connection.getByRole("button", { name: "수집 시작", exact: true }).or(connection.getByRole("button", { name: "다시 수집", exact: true }));
      await collect.first().waitFor();
      await t.page.waitForTimeout(300);
      const before = t.reads();
      await collect.first().click();
      try { await t.reread(before, `${width} collect`); assert.deepEqual(t.errors, []); } finally { await t.context.close(); }
    });
    // proposals: the 요약 제안 answer re-reads usage although a timetable re-read superseded the click (it still spent)
    await check(`${width} superseded proposal`, async () => {
      let release;
      const t = await open(width, (method, path, body) => {
        if (path !== "/api/student/course-notes") return null;
        if (body?.action === "list") return [200, { context: "d".repeat(64), cursor: null, notes: [{ noteId: NOTE.noteId, title: NOTE.title, revisionId: NOTE.revisionId }] }];
        if (body?.action === "read") return [200, { note: { ...NOTE, courseId: body.courseId } }];
        return null;
      });
      await t.context.route(origin + "/api/student/agent/proposals", route => new Promise(resolve => {
        release = () => resolve(route.fulfill({ status: 503, json: { code: "agent_unavailable", retryable: false } }));
      }));
      const box = t.page.getByRole("region", { name: "강의 노트", exact: true });
      const course = box.getByRole("combobox", { name: "과목" });
      await course.selectOption({ index: 1 });
      await box.getByRole("list", { name: "저장된 노트" }).getByRole("button", { name: NOTE.title }).click();
      await box.getByLabel("노트 본문").waitFor();
      await box.getByRole("button", { name: "저장된 본문을 내 모델에 보내 요약 제안 받기" }).click();
      while (!release) await t.page.waitForTimeout(50);
      // the timetable's 다시 확인 reloads the course list while the request is out, which supersedes the click
      await t.page.getByRole("button", { name: "다시 확인", exact: true }).first().click();
      await t.page.waitForTimeout(500);
      const before = t.reads();
      release();
      try { await t.reread(before, `${width} superseded proposal`); assert.deepEqual(t.errors, []); } finally { await t.context.close(); }
    });
  }
  const failed = results.filter(([, ok]) => !ok);
  assert.deepEqual(failed, [], failed.map(([name]) => name).join(", "));
  console.log("PASS: recording files (answered, refused), live recording, collect and a superseded 요약 제안 each re-read today's usage (1440, 390).");
} finally { await browser.close(); }
