// Offline built-v3 acceptance. Run after building apps/web, with Playwright on NODE_PATH.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.ts";
import { SqliteAudit } from "../packages/vault/src/sql-audit.ts";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.ts";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { studentCollectionFixture, COLLECTION_ORIGIN as origin } from "./student-collection-fixture.ts";
import { asRpc } from "./secret-rpc.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const app = withStudentWeb(gateway, () => html);
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const title = "합성 과제 원문", quote = "실험 결과를 두 문장으로 정리하세요.";
const original = "실험 🧪\n" + quote, body = "<b>합성 실험 결과</b>를 정리했습니다.";
const header = { itemId: "assignment-1", kind: "assignment", modifiedAt: "2099-01-01T00:00:00Z" };
// Each width runs the whole flow on its own fixture: one collection, one paid draft, one saved note per student.
async function acceptance(width) {
const fixture = studentCollectionFixture(), auditDb = nodeSqlitePort();
const originalFetch = globalThis.fetch, blocked = [], errors = [], operations = [];
let browser, generations = 0;
globalThis.fetch = async () => { blocked.push("server outbound"); throw new Error("unexpected external request"); };
try {
  fixture.env.AUDIT = new SqliteAudit(auditDb.sql);
  const school = fixture.collectorEnv.STUDENT_COLLECTION_SOURCE;
  fixture.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const capture = await school.open(owner);
    assert.ok(capture);
    return { ...capture, source: {
      async list(target) { return { items: target.sourceId === "synthetic-source-101" ? [header] : [], nextCursor: null }; },
      async body(target, item) {
        assert.equal(item.itemId, header.itemId);
        return { ...target, ...header, title, body: original, bodyFetched: true, attachments: [],
          sourceLocator: "https://school.synthetic.invalid/assignment-1" };
      },
    } };
  } };
  const cookie = await fixture.connect(), owner = await fixture.owner(cookie);
  const secrets = fixture.env.USER_SECRET;
  const secret = secrets.get(secrets.idFromName(await authorityName("secret", owner.tenantId)));
  let ready = true, capped = false, keyView = { status: "connected", models: [], credits: null };
  secret.assignmentDraftReady = async () => ready;
  secret.studentAiKeyView = async () => keyView;
  // The secret DO answers a typed reply since TF01 (608c5e1e); asRpc wraps the model result the way the RPC does.
  const generateOk = asRpc(async (tenant, user, request) => {
    assert.equal(tenant, owner.tenantId); assert.equal(user, owner.userId); assert.equal(request.task, "form-draft");
    generations++;
    const start = original.indexOf(quote);
    return { provider: "openai", model: "synthetic", effort: request.effort,
      text: JSON.stringify({ body, evidence: [{ start, end: start + quote.length, text: quote }] }),
      receipt: { providerRequestId: "synthetic", inputTokens: 10, outputTokens: 4, accountedUSD: 0, accounting: "conservative-upper-bound" } };
  });
  // U113: at the daily cap the secret DO's typed reply refuses before any call (generations stays unchanged).
  secret.generateAssignmentDraft = async (...args) => capped ? { ok: false, code: "daily_cap_reached" } : generateOk(...args);
  browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN,
    args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
  const context = await browser.newContext({ serviceWorkers: "block", reducedMotion: "reduce",
    viewport: { width, height: width === 390 ? 844 : 900 } });
  await context.addCookies([{ name: "__Host-lms-session", value: cookie.slice(cookie.indexOf("=") + 1),
    url: origin, secure: true, httpOnly: true, sameSite: "Strict" }]);
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin || /submit/i.test(url.pathname)) { blocked.push("browser outbound or submit"); return route.abort(); }
    if (url.pathname.startsWith("/api/student/assignment-drafts")) operations.push(url.pathname);
    const response = await app.fetch(new Request(url, { method: request.method(), headers: await request.allHeaders(),
      body: request.postData() }), fixture.env);
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000); page.on("pageerror", error => errors.push(error.name));
  const responseFor = (path, action) => page.waitForResponse(response => {
    const request = response.request();
    return new URL(response.url()).pathname === path && (!action || request.postDataJSON()?.action === action);
  }, { timeout: 12_000 });
  async function clickAndRead(button, path, action) {
    const [response] = await Promise.all([responseFor(path, action), button.click()]);
    assert.equal(response.status(), 200, path);
    return response.json();
  }
  await page.goto(origin + "/?onboarding=0#settings");
  const connection = page.getByRole("region", { name: "학생 계정 연결", exact: true });
  const collection = await clickAndRead(connection.getByRole("button", { name: "수집 시작", exact: true }), "/api/student/collect");
  assert.equal(collection.collection.result.status, "collected");
  if (width === 1440) await page.getByRole("navigation", { name: "주 메뉴" }).locator('a[href="#today"]').click();
  else await page.goto(origin + "/?onboarding=0#today"); // the phone layout folds the main menu
  const inbox = page.getByRole("region", { name: "새로 온 것", exact: true });
  const card = inbox.locator("article").filter({ hasText: title });
  const source = await clickAndRead(card.getByRole("button", { name: "본문 열기" }), "/api/student/course-notices", "read");
  assert.equal(source.body, original);
  const modal = page.getByRole("dialog", { name: "원문 보기" });
  assert.equal(await modal.locator(".lms-source__text").textContent(), original);
  const section = modal.getByRole("region", { name: "과제 초안" });
  const path = "/api/student/assignment-drafts";
  assert.deepEqual(operations, []); assert.equal(generations, 0);
  // U113: the two refusals before dispatch, each worded in place; the button stays off and no new paid call is offered.
  const make = () => section.getByRole("button", { name: "과제 원문을 내 모델에 보내 초안 만들기" });
  async function refused(status, line) {
    const [response] = await Promise.all([responseFor(path), make().click()]);
    assert.equal(response.status(), status);
    await section.getByText(line, { exact: false }).waitFor();
    assert.doesNotMatch(await section.textContent(), /새 유료 호출|모델 연결과 사용 한도를 확인/);
    assert.equal(await make().isDisabled(), true, "nothing changes until the key or the day does");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no page overflow at ${width}`);
    if (process.env.U113_SHOTS) await modal.screenshot({ path: `${process.env.U113_SHOTS}/u113-${status}-${width}.png` });
    await modal.getByRole("button", { name: "닫기", exact: true }).click();
    await clickAndRead(card.getByRole("button", { name: "본문 열기" }), "/api/student/course-notices", "read");
  }
  ready = false; keyView = { status: "none" };
  await refused(424, "AI 키가 아직 등록되지 않았어요");
  assert.equal(await page.getByRole("link", { name: "키 설정 열기" }).count(), 0, "the dialog was closed and reopened");
  ready = true; keyView = { status: "connected", models: [], credits: null }; capped = true;
  await refused(429, "오늘 쓸 수 있는 AI 사용 한도에 닿았어요. 이번 요청은 보내지 않아 요금이 없어요");
  capped = false;
  assert.equal(generations, 0, "neither refusal reached a model");
  operations.length = 0;
  const draft = await clickAndRead(section.getByRole("button", { name: "과제 원문을 내 모델에 보내 초안 만들기" }), path);
  await section.getByText(body, { exact: true }).waitFor();
  assert.equal(await section.getByRole("listitem").textContent(), quote);
  assert.equal(await section.locator("b").count(), 0);
  assert.deepEqual(operations, [path]); assert.equal(generations, 1);
  const { note } = await clickAndRead(section.getByRole("button", { name: "내 강의 노트로 저장" }), path + "/confirm");
  assert.equal(note.body, draft.body);
  const reopened = await clickAndRead(section.getByRole("button", { name: "저장한 강의 노트 열기" }), "/api/student/course-notes", "read");
  assert.equal(reopened.note.noteId, note.noteId); assert.equal(reopened.note.revisionId, note.revisionId);
  const editor = page.getByRole("region", { name: "강의 노트", exact: true });
  await editor.getByLabel("노트 본문").waitFor();
  assert.equal(await editor.getByLabel("노트 본문").inputValue(), body);
  assert.equal(await editor.getByLabel("노트 제목").inputValue(), draft.title);
  assert.equal(new URL(page.url()).hash, "#settings");
  assert.deepEqual(operations, [path, path + "/confirm"]); assert.equal(generations, 1);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no page overflow at ${width}`);
  assert.deepEqual(blocked, []); assert.deepEqual(errors, []);
  console.log(`PASS ${width}px no-key and daily-cap refusals worded in place; collected assignment → original → grounded draft → confirmed note → reopened course editor`);
} finally {
  await browser?.close(); globalThis.fetch = originalFetch; fixture.close(); auditDb.close();
}
}
for (const width of [1440, 390]) await acceptance(width);
