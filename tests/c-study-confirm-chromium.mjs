// DP04.4 · option C makes the study draft's hold-to-confirm discoverable: a visible fill while held, a hint read with
// the key (aria-describedby), and the keyboard hold still confirms. Local built-app check inside a synthetic gateway.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { VaultStore } from "../packages/vault/src/vault-store.ts";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.ts";
import { SqliteAudit } from "../packages/vault/src/sql-audit.ts";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.ts";
import { fakeR2Bucket } from "./fake-r2-bucket.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const tenantId = "app:" + "4".repeat(32), userId = tenantId, origin = "https://fixture.invalid";
const db = nodeSqlitePort(), bucket = fakeR2Bucket(), vault = new VaultStore(r2ObjectStore(bucket));
const env = { VAULT: bucket, AUDIT: new SqliteAudit(db.sql), APP_SESSIONS: { readSession: async () =>
  ({ tenantId, userId, studentMemoryVerified: true, enabledCapabilities: ["read-source"], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null }) } };
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url));
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  for (const option of ["c"]) {
    const courseKey = "fixture-course", weekKey = "week-01", artifactId = "study-page/" + courseKey + "/" + weekKey;
    const ref = { tenantId, artifactId, revisionId: "revision-" + option }, before = await vault.headRevision(tenantId, artifactId);
    if (before) await vault.deleteHead(tenantId, artifactId);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    await ctx.addCookies([{ name: "__Host-lms-session", value: "x".repeat(32), url: origin, secure: true, httpOnly: true }]);
    const intents = [];
    let disconnected = false;
    const unconnected = { state: "unconnected", loginId: null, credential: "absent",
      verification: { status: "unavailable", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null };
    await ctx.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html;charset=utf-8", body: html });
      if (url.pathname === "/api/student/disconnect") { disconnected = true; return route.fulfill({ json: unconnected }); }
      if (url.pathname === "/api/student/connection") return route.fulfill({json: disconnected ? unconnected : { state: "connected", loginId: "synthetic-student",
        credential: "sealed", verification: { status: "verified", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null }});
      if (url.pathname === "/api/student/overview") return route.fulfill({json: {status: "ready", courses: [], updatedAt: null}});
      if (url.pathname === "/api/student/study-drafts") intents.push(req.postDataJSON());
      const r = await gateway.fetch(new Request(req.url(), { method: req.method(), headers: await req.allHeaders(), body: req.postData() }), env);
      return route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() });
    });
    const page = await ctx.newPage(); page.setDefaultTimeout(7000);
    await page.goto(origin + "/?ui=" + option + "&onboarding=0#notes/study");
    const panel = page.locator(".lms-study-drafts");
    await panel.getByText("이 페이지에 표시할 복습 노트 초안이 없어요.").waitFor();
    await vault.putArtifact({ schemaVersion: "1", ...ref, courseKey, weekKey, kind: "StudyPageDraft", state: "draft", observedAt: "2026-01-01T00:00:00Z",
      contentHash: ref.revisionId, inputRefs: [], evidenceRefs: [], provenance: { state: "derived", method: "fixture" },
      producer: {pluginId:"study-page-builder",version:"1",runId:"fixture",release:"fixture"},
      data: { courseKey, weekKey, title: "합성 복습 초안", overview: "합성 개요", units: [{unitId:"u1",header:"단원",cue:"",body:[],summary:"복습할 내용",
        readCheck:{prompt:"확인"},selfTest:[],checkpoints:[],markers:[],sourceRefs:[]}],sourceMap:[],integrity:{violations:[]} } });
    await vault.commitHead(ref, null);
    await panel.getByRole("button", {name:"목록 처음부터 다시 읽기"}).click();
    await panel.getByRole("heading", {name:"합성 복습 초안"}).waitFor();
    const hold = panel.getByRole("button", {name:"길게 눌러 확정"}); await hold.focus();
    const described = await hold.evaluate(b => document.getElementById(b.getAttribute("aria-describedby") ?? "")?.textContent ?? "");
    assert.match(described, /Space나 Enter/, "the hold key is described for screen readers and keyboard users");
    assert.equal(await panel.getByText(described, { exact: true }).isVisible(), true, "the hint is shown, not only spoken");
    const ring = await hold.evaluate(b => { const s = getComputedStyle(b); return s.outlineStyle !== "none" || s.boxShadow !== "none"; });
    assert.equal(ring, true, "the focused hold key shows a focus ring");
    await page.keyboard.press("Space"); assert.equal(intents.filter(i=>i.action==="confirm").length,0);
    assert.equal(await hold.evaluate(b => b.classList.contains("holding")), false, "a short press leaves no fill");
    await page.keyboard.down("Space");
    assert.equal(await hold.evaluate(b => b.classList.contains("holding")), true, "holding shows the fill");
    await panel.getByText("확정됨 · 이 초안의 복습 노트를 저장했어요.").waitFor();
    await page.keyboard.up("Space");
    assert.deepEqual(intents.filter(i=>i.action==="confirm").map(i=>i.draft),[{artifactId,revisionId:ref.revisionId}]);
    assert.equal(intents.at(-1).action, "list");
    if (option === "a") {
      await page.evaluate(() => { location.hash = "#settings"; });
      await page.locator("#live-connection").getByRole("button", { name: "연결 해제" }).click();
      await page.waitForFunction(() => !document.body.textContent.includes("복습할 내용"));
      assert.equal(disconnected, true);
    }
    await ctx.close();
    console.log("PASS c study draft hold: hint + aria-describedby + visible fill + keyboard confirm");
  }
} finally { await browser.close(); db.close(); }
