// LV06.1: built student app -> actual gateway lecture route -> committed synthetic highlight set and frame PNG.
// Option C at 1440 and 390: ready frames, unavailable state, keyboard path to the transcript evidence, and the
// frame image refused to another tenant. Run after the web build with --import tsx; nothing external is contacted.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { crc32, deflateSync } from "node:zlib";
import { artifactRef } from "../packages/contracts/src/artifacts.ts";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { studentLectureNoticesFixture } from "./student-lecture-notices-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const shots = process.argv[2] ?? null; if (shots) await mkdir(shots, { recursive: true });
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html), origin = "https://fixture.invalid";
const originalFetch = globalThis.fetch; let outbound = 0;
globalThis.fetch = async () => { outbound++; throw new Error("external network forbidden"); };
const chunk = (kind, data) => {
  const length = Buffer.alloc(4), crc = Buffer.alloc(4), body = Buffer.concat([Buffer.from(kind, "ascii"), data]);
  length.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(body)); return Buffer.concat([length, body, crc]);
};
const png = (width, height) => {
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 0;
  const rows = Buffer.concat(Array.from({ length: height }, (_, y) => Buffer.from([0, ...Array.from({ length: width }, (_, x) => (x + y) % 256)])));
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]));
};
const REASON = "교수가 기말고사 날짜와 범위를 처음 말한 구간이라 선택했어요. 긴 한국어 선택 이유가 화면 폭 안에서 줄바꿈되는지 확인합니다.";
async function seedHighlights(f) {
  const bytes = png(320, 180), sha256 = createHash("sha256").update(bytes).digest("hex");
  const objectKey = `media-bytes/${encodeURIComponent(f.owner.tenantId)}/${sha256}`, transcript = f.lecture.transcript;
  await f.objects.put(objectKey, bytes);
  const frame = { candidateId: "candidate-1", playbackSeconds: 12, selectionReason: REASON, objectKey, sha256, byteSize: bytes.length,
    transcriptRef: { ...artifactRef(transcript), anchor: { kind: "time", startSeconds: 0, endSeconds: 30 } } };
  await f.publish("HighlightSet", `highlight-set/${f.courseId}/video/${"a".repeat(64)}`, { itemId: "video", courseKey: f.courseId,
    contentId: "SYNvideo", bundle: artifactRef(f.lecture.bundle), transcript: artifactRef(transcript), originalSha256: "c".repeat(64),
    selectionKey: "a".repeat(64), frames: [frame] }, [artifactRef(f.lecture.bundle), artifactRef(transcript)], {
    producer: { pluginId: "media-highlights", version: "0.1.0", runId: "fixture", release: "synthetic" }, evidenceRefs: [frame.transcriptRef] });
}
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
try {
  for (const width of [1440, 390]) for (const scenario of ["ready", "unavailable"]) {
    const f = await studentLectureNoticesFixture({ saved: false });
    if (scenario === "ready") await seedHighlights(f);
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
    await context.addCookies([{ name: "__Host-lms-session", value: "q".repeat(43), url: origin, secure: true, httpOnly: true, sameSite: "Strict" }]);
    const errors = [], images = [];
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) { outbound++; return route.abort(); }
      const response = await app.fetch(new Request(url, { method: request.method(), headers: await request.allHeaders(),
        body: request.postData() }), f.env);
      if (url.searchParams.has("frame")) images.push(response.status);
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers),
        body: Buffer.from(await response.arrayBuffer()) });
    });
    const page = await context.newPage(); page.setDefaultTimeout(10_000);
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(origin + `/?ui=c&onboarding=0&motion=reduced#courses/${encodeURIComponent(f.courseId)}`);
    const panel = page.getByRole("region", { name: "저장된 강의 자료", exact: true });
    await panel.getByRole("combobox", { name: "과목", exact: true }).selectOption(f.courseId);
    const query = panel.getByRole("button", { name: "강의 조회", exact: true });
    await query.click();
    await panel.getByRole("heading", { name: "하이라이트", exact: true }).waitFor();
    assert.equal(await panel.getByText("하이라이트는 아직 연결되지", { exact: false }).count(), 0);
    if (scenario === "ready") {
      const list = panel.getByRole("list", { name: "하이라이트 장면" }), image = list.getByRole("img", { name: "00:12 장면" });
      await image.waitFor();
      await page.waitForFunction(() => [...document.querySelectorAll("img[alt='00:12 장면']")].some(img => img.complete && img.naturalWidth === 320));
      await list.getByText("00:12 장면 · 선택 이유: " + REASON, { exact: true }).waitFor();
      assert.ok(!(await list.textContent()).match(/media-bytes|[a-f0-9]{64}/));
      // Keyboard only: from the query button, Tab reaches the evidence button; Enter moves focus to the cited transcript text.
      await query.focus(); let reached = false;
      for (let step = 0; step < 40 && !reached; step++) {
        await page.keyboard.press("Tab");
        reached = await page.evaluate(() => document.activeElement?.textContent === "전사 근거 00:00–00:30");
      }
      assert.ok(reached, "evidence button is reachable by Tab");
      const ring = await page.evaluate(() => { const style = getComputedStyle(document.activeElement); return style.outlineStyle !== "none" || style.boxShadow !== "none"; });
      assert.ok(ring, "focused evidence button shows a focus indicator");
      if (shots) await page.screenshot({ path: `${shots}/c-highlights-ready-${width}-focus.png`, fullPage: false });
      await page.keyboard.press("Enter");
      assert.match(await page.evaluate(() => document.activeElement?.textContent ?? ""), /시험입니다/);
      // Another tenant's session asks for the same frame URL: refused, no image bytes.
      const src = await image.getAttribute("src");
      f.state.actor = { ...f.owner, tenantId: "app:" + "b".repeat(32) };
      const refused = await page.evaluate(async url => { const r = await fetch(url); return [r.status, r.headers.get("content-type")]; }, src);
      assert.notEqual(refused[0], 200); assert.notEqual(refused[1], "image/png");
      f.state.actor = f.owner;
      console.log(`PASS c ${width} ready: frame image ${images.join(",")} · caption · Tab→evidence→transcript focus · cross-tenant image ${refused[0]}`);
    } else {
      await panel.getByText("이 전사에 저장된 하이라이트가 없어요.", { exact: true }).waitFor();
      assert.equal(await panel.getByRole("img").count(), 0); assert.equal(images.length, 0);
      console.log(`PASS c ${width} unavailable: honest empty highlight state, no image request`);
    }
    if (shots) {
      await panel.getByRole("heading", { name: "하이라이트", exact: true }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${shots}/c-highlights-${scenario}-${width}.png`, fullPage: false });
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no horizontal scroll");
    assert.deepEqual(errors, []);
    await context.close();
  }
  assert.equal(outbound, 0);
} finally { await browser.close(); globalThis.fetch = originalFetch; }
