// Explicit browser E2E (MY07.3 UI): node apps/web/build.mjs, then node --import tsx tests/notebook-answer-chromium.mjs
// The built app talks to the real gateway handlers in process. The only fake is the model behind "ask" (no paid call).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { handleStudentNotebooks } from "../workers/gateway/src/student-notebooks.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { knowledgeShard, UserKnowledgeMemory } from "../workers/gateway/src/durable/user-knowledge.ts";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.ts";
import { hashValue } from "../packages/core/src/collection.ts";
import { SqliteAudit } from "../packages/vault/src/sql-audit.ts";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.ts";
import { ObservedNotebookOriginals } from "../packages/vault/src/learner-memory/notebook-originals.ts";
import { VaultStore } from "../packages/vault/src/vault-store.ts";
import { fakeR2Bucket } from "./fake-r2-bucket.ts";
import { seedNotebookOriginal } from "./student-notebook-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html);
const origin = "https://answers.invalid";
const owner = { tenantId: "ssu", userId: "fixture-owner" };
const token = "c".repeat(43);
const BODY = "기말고사 안내입니다. 기말고사는 12월 18일 오후 2시에 공학관 301호에서 봅니다. 범위는 5장부터 9장까지입니다.";
const WHEN = "기말고사는 12월 18일 오후 2시에 공학관 301호에서 봅니다.", SCOPE = "범위는 5장부터 9장까지입니다.";
const db = nodeSqlitePort();
const bucket = fakeR2Bucket(), objects = r2ObjectStore(bucket), vault = new VaultStore(objects);
const grants = new ObservedNotebookOriginals(objects, vault);
const original = await seedNotebookOriginal(vault, grants, owner, "final-exam", true, "기말 안내", "notice", BODY);
const sessions = { async readSession(digest) {
  return digest === createHash("sha256").update(token).digest("hex") ? { ...owner, enabledCapabilities: ["read-source"],
    studentMemoryVerified: true, expiresAt: "2099-01-01T00:00:00Z", revokedAt: null } : null;
} };
const shard = await knowledgeShard(owner.tenantId);
const env = { VAULT: bucket, AUDIT: new SqliteAudit(db.sql), APP_SESSIONS: sessions, USER_KNOWLEDGE: {
  idFromName: name => name,
  get: () => new UserKnowledgeMemory(db.sql, objects, async tenant => await knowledgeShard(tenant) === shard),
}, STUDENT_OVERVIEW: {
  async readOverview(tenantId, userId) { return { status: "ready", tenantId, userId, updatedAt: null, courses: [] }; } } };
let model = null, modelCalls = 0;
const fakeModel = { async generate(request) {
  modelCalls++;
  return { provider: "openrouter", model: "fake/answer-model", effort: request.effort,
    receipt: { providerRequestId: "fake", inputTokens: 1, outputTokens: 1, accountedUSD: 0, accounting: "conservative-upper-bound" },
    text: JSON.stringify({ sentences: [
      { text: "기말고사는 12월 18일 오후 2시예요.", citations: [{ passage: "P1", quote: WHEN }] },
      { text: "범위는 5장부터 9장까지예요.", citations: [{ passage: "P1", quote: SCOPE }] },
      { text: "오픈북 시험이에요.", citations: [{ passage: "P1", quote: "오픈북으로 진행합니다." }] },
    ] }) };
} };
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  await ctx.addCookies([{ name: "__Host-lms-session", value: token, url: origin, secure: true, httpOnly: true }]);
  const connection = { state: "connected", loginId: null, credential: "sealed", verification: { status: "verified", reason: null },
    collection: { status: "not_started", reason: null }, updatedAt: null };
  await ctx.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/student/connection") return route.fulfill({ json: connection });
    const request = new Request(url, { method: req.method(), headers: await req.allHeaders(), body: req.postData() });
    const response = url.pathname === "/api/student/notebooks" && req.postDataJSON()?.action === "ask"
      ? await handleStudentNotebooks(request, bucket, sessions, env.AUDIT, async () => model)
      : await app.fetch(request, env);
    return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(5_000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const search = page.getByRole("region", { name: "선택한 노트북의 공지·과제 검색" });
  const detail = search.getByRole("region", { name: "선택한 자료 원문" });
  const openNotebook = async () => {
    await page.getByText("노트북 자료 선택", { exact: true }).click();
    await page.getByLabel("노트북 ID", { exact: true }).fill("exam");
    await page.getByRole("button", { name: "노트북 열기", exact: true }).click();
  };
  const ask = async () => {
    await search.getByRole("searchbox").fill("기말고사");
    await search.getByRole("searchbox").press("Enter");
    await search.getByRole("button", { name: "이 결과로 답변 생성", exact: true }).click();
  };
  const landsOn = async (chip, quote) => {
    await chip.click();
    await detail.getByText("인용한 부분을 표시했어요.", { exact: true }).waitFor();
    assert.equal(await detail.locator("mark").textContent(), quote);
    const offset = await detail.locator("mark").evaluate(node => node.previousSibling?.textContent.length ?? 0);
    assert.equal(BODY.slice(offset, offset + quote.length), quote);
    await detail.getByRole("button", { name: "원문 닫기", exact: true }).click();
  };

  await page.goto(origin + "/?onboarding=0");
  await openNotebook();
  await page.getByRole("checkbox", { name: /기말 안내/ }).check();
  await page.getByRole("button", { name: "선택 저장", exact: true }).click();
  await page.getByText("자료 선택을 저장했어요.", { exact: true }).waitFor();

  // 1. No generation route: the honest fallback shows the verified passages, which still open their exact span.
  await ask();
  await search.getByText("답변을 생성할 모델 연결이 없어요. 확인된 원문 인용만 보여 드려요.", { exact: true }).waitFor();
  assert.equal(await search.getByRole("region", { name: "생성된 답변" }).count(), 0);
  assert.equal(modelCalls, 0);

  // 2. With a model: a labelled generated answer; the unverifiable sentence is dropped; chips land on exact spans.
  model = fakeModel;
  await ask();
  const answer = search.getByRole("region", { name: "생성된 답변" });
  await answer.getByRole("heading", { name: "생성된 답변" }).waitFor();
  assert.deepEqual(await answer.locator("li > span").allTextContents(), ["기말고사는 12월 18일 오후 2시예요.", "범위는 5장부터 9장까지예요."]);
  assert.equal(await answer.getByText("오픈북").count(), 0);
  await answer.getByText("원문으로 확인되지 않은 문장 1개는 뺐어요.", { exact: true }).waitFor();
  assert.equal(await answer.locator("blockquote").count(), 0, "generated prose is kept apart from source quotes");
  await landsOn(answer.getByRole("button", { name: "근거 1 원문 열기", exact: true }), WHEN);
  await landsOn(answer.getByRole("button", { name: "근거 2 원문 열기", exact: true }), SCOPE);

  // 3. Save, reload, reopen from the saved list: the same generated answer with working chips.
  await search.getByRole("button", { name: "답변 저장", exact: true }).click();
  await search.getByText("답변을 저장했어요. 저장한 인용 목록에서 다시 열 수 있어요.", { exact: true }).waitFor();
  const reopen = async () => {
    await page.reload(); await openNotebook(); await search.waitFor();
    const saved = search.getByRole("region", { name: "저장한 인용 목록" });
    await saved.getByRole("button", { name: "저장한 인용 목록", exact: true }).click();
    await saved.getByRole("button", { name: "저장한 인용 열기", exact: true }).click();
    const again = saved.getByRole("region", { name: "생성된 답변" });
    await again.getByRole("heading", { name: "생성된 답변" }).waitFor();
    return again;
  };
  let again = await reopen();
  assert.deepEqual(await again.locator("li > span").allTextContents(), ["기말고사는 12월 18일 오후 2시예요.", "범위는 5장부터 9장까지예요."]);
  await landsOn(again.getByRole("button", { name: "근거 1 원문 열기", exact: true }), WHEN);

  // 4. The original changes: the saved answer is unchanged, marked stale, and still lands on the pinned span.
  const pinned = await vault.readRevision({ tenantId: owner.tenantId, ...original });
  const changed = { ...structuredClone(pinned), revisionId: await hashValue("final-exam-v2"), contentHash: "fixture-v2",
    data: { ...pinned.data, body: "변경: 기말고사는 12월 19일입니다." } };
  await vault.putArtifact(changed); await vault.commitHead(changed, original.revisionId);
  await grants.observe(owner, changed, async () => true);
  again = await reopen();
  assert.equal(await again.getByText("더 최신 원문이 있어요.").count(), 2);
  await landsOn(again.getByRole("button", { name: "근거 2 원문 열기 (저장 당시 버전)", exact: true }), SCOPE);
  assert.deepEqual(errors, []);
  console.log(`PASS MY07.3 built app: honest no-route fallback, labelled generated answer with exact-span chips, dropped unverified sentence, saved answer reopens derived and stale-marked (model calls ${modelCalls})`);
} finally { await browser.close(); db.close(); }
