// TF02 · option C result rating, proven in the built app against a seeded run in a local runtime: exactly one POST per
// rating with its request id, a reason picker on thumbs-down, purpose-scoped free text, no raw input in the body,
// keyboard-reachable and named controls, at 1440 and 390 wide. The feedback route is served by a real UserRuntimeDO.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import gateway from "../workers/gateway/src/index.ts";
import { VaultStore } from "../packages/vault/src/vault-store.ts";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.ts";
import { SqliteAudit } from "../packages/vault/src/sql-audit.ts";
import { TaskTelemetry, taskRunTenant } from "../packages/vault/src/task-telemetry.ts";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.ts";
import { doSqlPort } from "../workers/gateway/src/durable/do-sql.ts";
import { UserRuntimeDO } from "../workers/gateway/src/durable/user-runtime-do.ts";
import { handleStudentFeedback } from "../workers/gateway/src/student-feedback.ts";
import { fakeR2Bucket } from "./fake-r2-bucket.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const tenantId = "app:" + "5".repeat(32), userId = tenantId, origin = "https://fixture.invalid", runId = "build-run-1";
const session = { tenantId, userId, studentMemoryVerified: true, enabledCapabilities: ["read-source"], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
const db = nodeSqlitePort(), bucket = fakeR2Bucket(), vault = new VaultStore(r2ObjectStore(bucket));
const env = { VAULT: bucket, AUDIT: new SqliteAudit(db.sql), APP_SESSIONS: { readSession: async () => session } };
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url));
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });

function doStorage() {
  const sqlite = new DatabaseSync(":memory:");
  return { sql: { exec(query, ...params) {
    const stmt = sqlite.prepare(query);
    if (stmt.columns().length > 0) { const rows = stmt.all(...params).map(r => ({ ...r })); return { toArray: () => rows }; }
    stmt.run(...params); return { toArray: () => [] };
  } }, transactionSync(op) { sqlite.exec("BEGIN IMMEDIATE"); try { const v = op(); sqlite.exec("COMMIT"); return v; } catch (e) { sqlite.exec("ROLLBACK"); throw e; } } };
}

const courseKey = "fixture-course", weekKey = "week-01", artifactId = `study-page/${courseKey}/${weekKey}`;
const ref = { tenantId, artifactId, revisionId: "revision-rating" };
await vault.putArtifact({ schemaVersion: "1", ...ref, courseKey, weekKey, kind: "StudyPageDraft", state: "draft", observedAt: "2026-01-01T00:00:00Z",
  contentHash: ref.revisionId, inputRefs: [], evidenceRefs: [], provenance: { state: "derived", method: "fixture" },
  producer: { pluginId: "study-page-builder", version: "1", runId, release: "fixture" },
  data: { courseKey, weekKey, title: "합성 복습 초안", overview: "합성 개요", units: [{ unitId: "u1", header: "단원", cue: "", body: [], summary: "복습할 내용",
    readCheck: { prompt: "확인" }, selfTest: [], checkpoints: [], markers: [], sourceRefs: [] }], sourceMap: [], integrity: { violations: [] } } });
await vault.commitHead(ref, null);

try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const state = { storage: doStorage() };
    const runtime = new UserRuntimeDO(state);
    new TaskTelemetry(doSqlPort(state.storage)).record(taskRunTenant(session), { attemptId: runId, taskType: "study-page", outcome: "success",
      failureCause: null, route: "ssu-baze", model: "gpt-6.1-terra", settledUSD: 0.02, durationMs: 1500, day: "2026-12-13" });
    const posts = [];
    const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" });
    await ctx.addCookies([{ name: "__Host-lms-session", value: "x".repeat(32), url: origin, secure: true, httpOnly: true }]);
    await ctx.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html;charset=utf-8", body: html });
      if (url.pathname === "/api/student/connection") return route.fulfill({ json: { state: "connected", loginId: "synthetic-student",
        credential: "sealed", verification: { status: "verified", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null } });
      if (url.pathname === "/api/student/overview") return route.fulfill({ json: { status: "ready", courses: [], updatedAt: null } });
      const request = new Request(req.url(), { method: req.method(), headers: await req.allHeaders(), body: req.postData() });
      if (url.pathname === "/api/student/feedback") {
        posts.push(req.postData());
        const r = await handleStudentFeedback(request, env.APP_SESSIONS, (owner, command) => runtime.studentFeedback(owner, command));
        return route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() });
      }
      const r = await gateway.fetch(request, env);
      return route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() });
    });
    const page = await ctx.newPage(); page.setDefaultTimeout(8000);
    await page.goto(origin + "/?ui=c&onboarding=0#notes/study");
    const card = page.getByRole("region", { name: "합성 복습 초안 결과 평가" });
    await card.waitFor();
    // Keyboard: the thumbs are named buttons reachable by focus, and Enter selects.
    const down = card.getByRole("button", { name: "아쉬워요" });
    await down.focus(); await page.keyboard.press("Enter");
    assert.equal(await card.getByRole("button", { name: "아쉬워요" }).getAttribute("aria-pressed"), "true");
    const picker = card.getByRole("group", { name: "어떤 점이 아쉬웠나요?" });
    assert.equal(await picker.getByRole("checkbox").count(), 4, "thumbs-down shows the four reasons");
    await picker.getByLabel("부정확해요").check(); await picker.getByLabel("길이가 안 맞아요").check();
    await card.getByLabel("이 결과로 하려던 일").selectOption("exam-study");
    await card.getByLabel("한 줄 의견 (선택)").fill("요약이 너무 길어요");
    const send = card.getByRole("button", { name: "보내기" });
    await send.focus(); await page.keyboard.press("Enter");
    await card.getByText("보냈어요. 고마워요!").waitFor();
    // The app's existing FB01 consent check posts {kind:"status"}; ratings are the "rate" posts.
    const rates = posts.filter(p => JSON.parse(p).kind === "rate");
    assert.equal(rates.length, 1, "exactly one POST per rating");
    const body = JSON.parse(rates[0]);
    assert.deepEqual(Object.keys(body).sort(), ["kind", "submission"]);
    assert.equal(body.kind, "rate");
    assert.match(body.submission.requestId, /^[0-9a-f-]{36}$/);
    assert.deepEqual({ ...body.submission, requestId: "<uuid>" }, { requestId: "<uuid>", runId, rating: "down", reasons: ["inaccurate", "length"],
      freeText: "요약이 너무 길어요", purposeContext: "exam-study", inputFormat: "none" });
    for (const raw of ["복습할 내용", "합성 개요", "__Host-", "x".repeat(32)]) assert.ok(!rates[0].includes(raw), "no raw input or credential in the body");
    assert.equal(await card.getByRole("button", { name: "보내기" }).count(), 0, "the sent rating cannot be sent again");
    const stored = (await runtime.studentFeedback({ tenantId, userId }, { kind: "list" })).value.records;
    assert.equal(stored.length, 1);
    assert.deepEqual(stored[0].runContext, { runId, taskType: "study-page", route: "ssu-baze", model: "gpt-6.1-terra", inputFormat: "none" });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    assert.equal(overflow, false, "no horizontal scroll at " + width);
    await page.screenshot({ path: `/tmp/claude-0/s/850835852805/scratchpad/c-rating-${width}.png` });
    await ctx.close();
    console.log(`PASS c rating at ${width}: one POST ${body.submission.requestId}, reasons on thumbs-down, purpose + one-line text, no raw input, keyboard`);
  }
} finally { await browser.close(); db.close(); }
