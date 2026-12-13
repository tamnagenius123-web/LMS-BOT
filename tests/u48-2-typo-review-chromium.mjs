// U48.2 · option C 매핑 검토 over the real gateway alignment route and seeded vault data: a run whose typo stage ran shows
// its suspected textbook typo quoting the material verbatim with its block and page, apart from 교수 발화 and 교재 text and
// never applied; a run for a student without their own key says what to connect; a run without the stage (production
// until its task type is admitted) says the check is not enabled and never asks for a key. 1440 and 390. Synthetic data.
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
const tenantId = "app:" + "a".repeat(32), userId = tenantId, origin = "https://fixture.invalid";
const session = { tenantId, userId, studentMemoryVerified: true, enabledCapabilities: ["read-source"], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
const db = nodeSqlitePort(), bucket = fakeR2Bucket(), vault = new VaultStore(r2ObjectStore(bucket)), now = () => "2026-12-14T00:00:00.000Z";
const env = { VAULT: bucket, AUDIT: new SqliteAudit(db.sql), APP_SESSIONS: { readSession: async () => session } };
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url));
const shots = process.env.U48_2_SCREENSHOT_DIR;
const owner = await hashValue(["student-recording-owner", tenantId, userId]);
const draft = (artifactId, kind, courseKey, data, inputRefs = []) => ({ schemaVersion: "1", tenantId, artifactId, kind, courseKey,
  state: "complete", provenance: { state: "derived", method: "fixture" }, producer: { pluginId: "fixture", version: "1", runId: "r", release: "fixture" },
  inputRefs, evidenceRefs: [], data });

async function seed(digit, courseKey, state, typoReview) {
  const sha = digit.repeat(64), recording = { tenantId, artifactId: `recordings/${owner}/${sha}`, revisionId: sha };
  await publishRevision(vault, draft(attributedArtifactId(owner, sha), "AttributedRecording", courseKey, { recording,
    occurrence: { courseKey, date: "2026-12-14", dayOfWeek: "mon", meetings: [{ periodText: "3-4교시", room: "합성 강의실" }] } }), now);
  if (state === "awaiting-transcript") return;
  const transcript = (await publishRevision(vault, draft(recordingTranscriptId(recording), "RecordingTranscript", courseKey, {}, [recording]), now)).ref;
  if (state === "pending") return;
  const mapping = state === "mapped"
    ? (await publishRevision(vault, draft("offline-mapping:" + digit, "MappingResult", courseKey, await legacyOr(await alignmentFixture(tenantId, recording, transcript, { typoReview: typoReview ?? "not-enabled" }), typoReview)), now)).ref
    : null;
  await publishRevision(vault, draft(await mappingAttemptArtifactId(recording), "MappingAttempt", courseKey, { recording: { recording, courseKey,
    meetingId: "2026-12-14" }, transcript, materials: [], status: state, mapping, reason: state === "failed" ? "fixture refusal" : null }), now);
}

// A run stored before U48.2 carries no typoReview field at all.
function legacyOr(run, typoReview) { if (typoReview === undefined) delete run.typoReview; return run; }

const squash = text => text.replace(/\s+/g, " ").trim();
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const CHECKED = "2026-2/TYP101/01", NO_KEY = "2026-2/TYP202/01", LEGACY = "2026-2/TYP303/01", CAP = "2026-2/TYP404/01";
const NO_KEY_LINE = "교재 오타 의심은 내 키로만 찾아요. 설정의 AI 모델 연결에서 내 게이트웨이 키를 연결하면 다음 매핑부터 보여 드려요.";
const NOT_ENABLED_LINE = "교재 오타 검사는 아직 켜지지 않았어요. 지금은 전사 교정 제안만 보여 드려요.";
const CAP_LINE = "오늘 쓸 수 있는 사용량이 다 차서 교재 오타 검사를 미뤘어요. 보낸 요청은 없고, 다음 매핑에서 다시 찾아요.";
try {
  await seed("1", CHECKED, "mapped", "checked");
  await seed("2", NO_KEY, "mapped", "no-student-key");
  await seed("3", LEGACY, "mapped", undefined);
  await seed("4", CAP, "mapped", "budget-wait"); // U48.4: the daily cap refused before anything was sent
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
        return route.fulfill({ json: { status: "ready", courses: [], updatedAt: null } });
      }
      const r = await gateway.fetch(new Request(req.url(), { method: req.method(), headers: await req.allHeaders(), body: req.postData() }), env);
      return route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() });
    });
    const page = await ctx.newPage(); page.setDefaultTimeout(8000);
    await page.goto(origin + "/?ui=c&onboarding=0#notes/study");
    const block = page.getByRole("region", { name: "교재 위치 · 오프라인 매핑" });
    await block.getByRole("listitem").filter({ hasText: CHECKED }).getByRole("button", { name: "매핑 검토" }).click();
    const dialog = page.getByRole("dialog", { name: "교재 매핑 검토" });
    const run = course => dialog.locator(".ar-run").filter({ has: page.locator("h3", { hasText: course }) });
    await run(CHECKED).locator(".ar-span").first().waitFor();
    // Checked: the suspected typo quotes its block verbatim, cites block and page, and sits apart from speech and material.
    const first = run(CHECKED).locator(".ar-span").first();
    assert.equal(squash(await first.locator(".ar-typo").innerText()), "교재 오타 의심 · 자료에 적용하지 않음 후입선출 → 후입 선출 · 교재 p.141 · 1번째 단락");
    assert.equal(squash(await first.locator(".ar-material p").innerText()), "스택은 후입선출 구조이다.", "the material text is never rewritten");
    assert.equal(squash(await first.locator(".ar-speech p").innerText()), "스택은 후입선출 구조이다", "the lecturer's speech stays verbatim");
    assert.equal(await first.locator(".ar-speech .ar-typo, .ar-material .ar-typo").count(), 0, "a typo is never inside speech or material");
    assert.equal(await run(CHECKED).locator(".ar-typo-note").count(), 0, "a run whose stage ran gives no reason line");
    // No key: one line saying what to connect, and no typo.
    assert.equal(squash(await run(NO_KEY).locator(".ar-typo-note").innerText()), NO_KEY_LINE);
    assert.equal(await run(NO_KEY).locator(".ar-typo").count(), 0);
    // A run stored before the stage existed: not enabled, and never told to connect a key.
    assert.equal(squash(await run(LEGACY).locator(".ar-typo-note").innerText()), NOT_ENABLED_LINE);
    assert.equal(await run(LEGACY).locator(".ar-typo").count(), 0);
    assert.ok(!(await run(LEGACY).innerText()).includes("게이트웨이 키"));
    // U48.4: a cap refusal is shown as its own line, with no typo and no request to connect a key.
    assert.equal(squash(await run(CAP).locator(".ar-typo-note").innerText()), CAP_LINE);
    assert.equal(await run(CAP).locator(".ar-typo").count(), 0);
    const overflow = await dialog.evaluate(el => el.scrollWidth - el.clientWidth);
    assert.ok(overflow <= 0, `the review fits at ${width}px: ${overflow}`);
    if (shots) await dialog.screenshot({ path: `${shots}/u48-2-review-${width}.png` });
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.deepEqual(external.filter(o => !/fonts|jsdelivr/.test(o)), [], "no request left the fixture origin");
    await ctx.close();
  }
  console.log("PASS U48.2: 매핑 검토 shows a verbatim-quoted suspected typo with its block and page apart from speech and material, the no-key line, and the not-enabled line for a run without the stage, and the cap-refusal line (U48.4); real gateway route; 1440 and 390.");
} finally { await browser.close(); db.close(); }
