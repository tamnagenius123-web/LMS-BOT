// U48.1 · the live 복습 노트 (option C, live mode) shows 교재 위치 · 오프라인 매핑 for each attributed recording, read
// through the real gateway alignment route over seeded vault data: empty, awaiting transcript, pending, no-material,
// failed, and mapped with its page and unresolved count; 매핑 검토 opens the existing review dialog and Esc returns
// focus. 1440 and 390. Synthetic data only; every request stays inside the fixture origin.
// U123: rows and the review name each course from the student's overview, never by its key. A course the loaded overview
// no longer lists (dropped at 수강정정) reads 지금 시간표에 없는 과목, and its row and review are kept; an overview that
// cannot be read gives 과목 이름 모름.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { hashValue } from "../packages/core/src/collection.ts";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.ts";
import { publishRevision } from "../packages/vault/src/publish-revision.ts";
import { r2ObjectStore } from "../packages/vault/src/r2-object-store.ts";
import { SqliteAudit } from "../packages/vault/src/sql-audit.ts";
import { VaultStore } from "../packages/vault/src/vault-store.ts";
import { recordingTranscriptId } from "../workers/gateway/src/recording-offline-mapping.ts";
import { attributedArtifactId } from "../workers/media/src/offline-upload.ts";
import { mappingAttemptArtifactId } from "../workers/study/src/offline-mapping.ts";
import { alignmentFixture } from "./alignment-review-fixture.ts";
import { fakeR2Bucket } from "./fake-r2-bucket.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const tenantId = "app:" + "8".repeat(32), userId = tenantId, origin = "https://fixture.invalid";
const session = { tenantId, userId, studentMemoryVerified: true, enabledCapabilities: ["read-source"], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
const db = nodeSqlitePort(), bucket = fakeR2Bucket(), vault = new VaultStore(r2ObjectStore(bucket)), now = () => "2026-12-14T00:00:00.000Z";
const env = { VAULT: bucket, AUDIT: new SqliteAudit(db.sql), APP_SESSIONS: { readSession: async () => session } };
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url));
const shots = process.env.U48_SCREENSHOT_DIR;
const owner = await hashValue(["student-recording-owner", tenantId, userId]);
const draft = (artifactId, kind, courseKey, data, inputRefs = []) => ({ schemaVersion: "1", tenantId, artifactId, kind, courseKey,
  state: "complete", provenance: { state: "derived", method: "fixture" }, producer: { pluginId: "fixture", version: "1", runId: "r", release: "fixture" },
  inputRefs, evidenceRefs: [], data });

async function seed(digit, courseKey, state) {
  const sha = digit.repeat(64), recording = { tenantId, artifactId: `recordings/${owner}/${sha}`, revisionId: sha };
  await publishRevision(vault, draft(attributedArtifactId(owner, sha), "AttributedRecording", courseKey, { recording,
    occurrence: { courseKey, date: "2026-12-14", dayOfWeek: "mon", meetings: [{ periodText: "3-4교시", room: "합성 강의실" }] } }), now);
  if (state === "awaiting-transcript") return;
  const transcript = (await publishRevision(vault, draft(recordingTranscriptId(recording), "RecordingTranscript", courseKey, {}, [recording]), now)).ref;
  if (state === "pending") return;
  const mapping = state === "mapped"
    ? (await publishRevision(vault, draft("offline-mapping:" + digit, "MappingResult", courseKey, await alignmentFixture(tenantId, recording, transcript)), now)).ref
    : null;
  await publishRevision(vault, draft(await mappingAttemptArtifactId(recording), "MappingAttempt", courseKey, { recording: { recording, courseKey,
    meetingId: "2026-12-14" }, transcript, materials: [], status: state, mapping, reason: state === "failed" ? "fixture refusal" : null }), now);
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  let seeded = false, hold = null, overviewDown = false;
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const external = [];
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: shots ? 2 : 1, serviceWorkers: "block" });
    await ctx.addCookies([{ name: "__Host-lms-session", value: "x".repeat(32), url: origin, secure: true, httpOnly: true }]);
    await ctx.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== origin) { external.push(url.origin); return route.abort(); }
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html;charset=utf-8", body: html });
      if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: "synthetic-student",
        credential: "sealed", verification: { status: "verified", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null } });
      if (url.pathname === "/api/student/overview") {
        if (hold) await hold.promise; // lets a step land a live re-render while the review is open
        if (overviewDown) return route.fulfill({ status: 503, json: { status: "unavailable" } });
        // 2026-2/CSE101/01 is not listed: the student dropped it after attributing its recording
        return route.fulfill({ json: { status: "ready", updatedAt: null, courses: ["A101", "B101", "C101", "D101"].map(code =>
          ({ id: `2026-2/${code}/01`, name: "합성 과목 " + code, schedule: null, room: null })) } });
      }
      const r = await gateway.fetch(new Request(req.url(), { method: req.method(), headers: await req.allHeaders(), body: req.postData() }), env);
      return route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() });
    });
    const page = await ctx.newPage(); page.setDefaultTimeout(8000);
    await page.goto(origin + "/?ui=c&onboarding=0#notes/study");
    const block = page.getByRole("region", { name: "교재 위치 · 오프라인 매핑" });
    if (!seeded) {
      await block.getByText("과목·수업을 지정한 녹음이 아직 없어요.").waitFor();
      await seed("1", "2026-2/A101/01", "awaiting-transcript");
      await seed("2", "2026-2/B101/01", "pending");
      await seed("3", "2026-2/C101/01", "no-material");
      await seed("4", "2026-2/D101/01", "failed");
      await seed("5", "2026-2/CSE101/01", "mapped");
      seeded = true;
      await page.reload();
    }
    const item = course => block.getByRole("listitem").filter({ hasText: course });
    await item("합성 과목 A101 · 2026-12-14").getByText("전사가 끝나면 교재 위치를 찾아요.").waitFor();
    await item("합성 과목 B101 · 2026-12-14").getByText("교재 위치를 찾고 있어요.").waitFor();
    await item("합성 과목 C101 · 2026-12-14").getByText("이 과목에서 수집한 교재 자료가 아직 없어 위치를 찾지 못했어요.").waitFor();
    await item("합성 과목 D101 · 2026-12-14").getByText("교재 위치를 찾지 못했어요. 녹음의 과목·수업 지정을 확인해 주세요.").waitFor();
    const mapped = item("지금 시간표에 없는 과목 · 2026-12-14");
    assert.doesNotMatch(await block.innerText(), /2026-2\//, "no row shows a course key");
    await mapped.getByText("교재 p.141 · 미해결 2").waitFor();
    assert.equal(await block.getByRole("button", { name: "매핑 검토" }).count(), 1, "only a mapped recording offers the review");
    assert.ok(!(await block.innerText()).includes("fixture refusal"), "the refusal text stays server-side");
    const overflow = await block.evaluate(el => el.scrollWidth - el.clientWidth);
    assert.ok(overflow <= 0, `the block fits at ${width}px: ${overflow}`);
    if (shots) await block.screenshot({ path: `${shots}/u48-1-block-${width}.png` });
    const open = mapped.getByRole("button", { name: "매핑 검토" });
    await open.click();
    const dialog = page.getByRole("dialog", { name: "교재 매핑 검토" });
    await dialog.getByText(/녹음 1개 · 구간 5개/).waitFor();
    await dialog.getByRole("heading", { name: /^지금 시간표에 없는 과목 · 2026-12-14/ }).waitFor();
    assert.doesNotMatch(await dialog.innerText(), /2026-2\//, "the review names no course key");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), "매핑 검토");
    // A live re-render while the review is open (data arriving after the reload) keeps the opener: focus returns to the
    // very button that was pressed, not to <body> (the DP04.38 first-open-after-reload finding).
    let release; hold = { promise: new Promise(resolve => { release = resolve; }) };
    await page.reload();
    const pressed = await page.getByRole("region", { name: "교재 위치 · 오프라인 매핑" }).getByRole("button", { name: "매핑 검토" }).elementHandle();
    await pressed.click();
    await dialog.getByText(/녹음 1개 · 구간 5개/).waitFor();
    const before = await page.evaluateHandle(() => document.querySelector(".lms-study-drafts"));
    hold = null; release();
    await page.waitForFunction(old => document.querySelector(".lms-study-drafts") !== old, before);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.deepEqual(await pressed.evaluate(el => [el.isConnected, el === document.activeElement]), [true, true],
      "a re-render during the review keeps the opener and focus returns to it");
    // U123: an overview that cannot be read names no course, and still shows no key.
    overviewDown = true;
    await page.reload();
    const unknown = page.getByRole("region", { name: "교재 위치 · 오프라인 매핑" });
    await unknown.getByRole("listitem").filter({ hasText: "과목 이름 모름 · 2026-12-14" }).first().waitFor();
    assert.doesNotMatch(await unknown.innerText(), /2026-2\//, "no key when the overview is unreadable");
    overviewDown = false;
    assert.deepEqual(external.filter(o => !/fonts|jsdelivr/.test(o)), [], "no request left the fixture origin");
    await ctx.close();
  }
  console.log("PASS U48.1 live study block: empty, awaiting transcript, pending, no-material, failed, mapped (page + unresolved); 매핑 검토 opens the review; 1440 and 390.");
} finally { await browser.close(); db.close(); }
