// U67 · Option C 설정 · Google Workspace pane: a professor-draft retry after an unknown answer leaves exactly one
// Gmail draft. The synthetic gateway here behaves like the real route: one draft per request key, the same key returns
// the first draft, a key still in flight answers 409 draft_in_progress. No Google call; nothing leaves the page.
// Checked at 1440 and 390 px: honest Korean copy, the typed draft kept, no horizontal scroll, no page error.
// Build first (node apps/web/build.mjs), then: node --import tsx tests/c-gmail-draft-retry-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { LOADING, leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://gmail-draft-retry.invalid";
const OPS = ["driveUpload", "gmailRead", "professorDraft", "calendarCreate"];
const DRAFT_PATH = "/api/student/workspace/proof/professor-draft";
const UNKNOWN = "응답을 받지 못해 Gmail에 초안이 만들어졌는지 알 수 없어요. 기록된 상태를 다시 읽었어요. 같은 내용으로 다시 시도해도 초안은 하나만 남아요.";
const BUSY = "같은 초안 요청이 아직 끝나지 않았어요. 잠시 뒤 다시 시도해도 초안은 하나만 남아요.";
const shots = process.env.U67_SHOTS;
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });

/** The synthetic gateway: drafts by request key, receipts, and a switch for how the next draft request ends. */
function gateway() {
  const g = { drafts: new Map(), creates: 0, keys: [], receipts: {}, next: "answer" };
  const status = () => ({ status: "ok", operations: OPS.map(operation => g.receipts[operation]
    ? { operation, status: "verified", reason: "receipt", recordedAt: 1765584000000, remoteId: g.receipts[operation] }
    : { operation, status: "missing", reason: "no_receipt", recordedAt: null, remoteId: null }) });
  const answer = (method, path, body) => {
    if (path === "/api/student/workspace-proof") return [200, status()];
    if (path === "/api/student/workspace/pick/threads") return [200, { status: "ok", threads: [{ threadId: "18c0ffee", subject: "기말 과제 안내", date: "2026-12-12T00:00:00.000Z", sender: "Prof. Kim" }] }];
    if (path === "/api/student/workspace/pick/folders") return [200, { status: "ok", folders: [] }];
    if (path === "/api/student/workspace/pick/recordings") return [200, { status: "ok", recordings: [] }];
    if (path === "/api/student/calendar" && body?.requestId?.startsWith("workspace-")) return [200, { events: [], cursor: null }];
    if (path === "/api/student/workspace/proof/gmail-read") return (g.receipts.gmailRead = body.threadId, [200, { status: "ok", threadId: body.threadId,
      messages: [{ messageId: "m1", threadId: body.threadId, senderAddress: "prof.kim@example.edu", senderName: "Prof. Kim", subject: "기말 과제 안내",
        sentAt: "2026-12-12T00:00:00.000Z", sourceHash: "h1", fromSelf: false }] }]);
    if (path.startsWith("/api/student/workspace")) return [404, { status: "not_found" }];
    return null;
  };
  /** The draft route: called from its own Playwright route so an answer can be lost after the draft was made. */
  const draft = async route => {
    const body = route.request().postDataJSON(), key = body.requestKey;
    g.keys.push(key);
    const mode = g.next; g.next = "answer";
    if (mode === "busy") return route.fulfill({ status: 409, json: { status: "refused", code: "draft_in_progress" } });
    let made = g.drafts.get(key);
    if (!made) { made = `r-draft-${++g.creates}`; g.drafts.set(key, made); }
    if (mode === "lost") { // Gmail made it, but the worker records it only after the client gave up
      setTimeout(() => { g.receipts.professorDraft = made; }, 2_500);
      return route.abort("timedout");
    }
    g.receipts.professorDraft = made;
    return route.fulfill({ json: { status: "ok", draftKey: `local-${made}`, remoteDraftId: made, draftStatus: "active" } });
  };
  return { g, answer, draft };
}

/** One page with a read thread and a typed draft; each scenario starts with no draft receipt recorded. */
async function open(width, height) {
  const gw = gateway();
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", serviceWorkers: "block" });
  await mountLiveApp(context, { html, origin, answer: gw.answer });
  await context.route(origin + DRAFT_PATH, gw.draft);
  const page = await context.newPage(); page.setDefaultTimeout(8_000);
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  await page.goto(origin + "/?ui=c&onboarding=0#settings");
  const pane = page.getByRole("region", { name: "Google Workspace" });
  await pane.waitFor();
  const gmail = pane.getByRole("group", { name: "Gmail 스레드 읽기" });
  await gmail.getByRole("button", { name: "이 스레드 읽기" }).click();
  await gmail.getByText("완료").waitFor();
  const draft = pane.getByRole("group", { name: "교수님 메일 초안" });
  await draft.getByLabel("본문").fill(TEXT);
  const settled = async label => {
    assert.equal(leaked(await page.evaluate(() => document.body.innerText)), false, `${width}: ${label}: nothing leaked`);
    assert.doesNotMatch(await pane.innerText(), LOADING, `${width}: ${label}: no loading sentence left`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${width}: ${label}: no horizontal scroll`);
    assert.deepEqual(errors, [], `${width}: ${label}: no page error`);
  };
  return { gw, context, page, draft, run: draft.getByRole("button", { name: "초안 만들기" }), settled };
}
const TEXT = "교수님, 기말 과제 제출 기한을 여쭙니다.";

const results = [];
try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const at = s => `${width}: ${s}`;

    // 1. The answer is lost after Gmail made the draft: the pane says the outcome is unknown and that a retry is safe.
    let t = await open(width, height);
    t.gw.g.next = "lost";
    await t.run.click();
    await t.draft.getByText(UNKNOWN).waitFor();
    assert.equal(await t.draft.getByLabel("본문").inputValue(), TEXT, at("typed draft kept"));
    await t.settled("unknown");
    if (shots) await t.page.screenshot({ path: `${shots}/u67-unknown-${width}.png` });
    // 2. The student retries the same draft: the same key goes out, the first draft comes back, no second one is made.
    await t.run.click();
    await t.draft.getByText("완료").waitFor();
    assert.deepEqual([t.gw.g.keys.length, t.gw.g.keys[1]], [2, t.gw.g.keys[0]], at("the retry carries the same request key"));
    assert.equal(t.gw.g.creates, 1, at("Gmail holds one draft after the retry"));
    await t.settled("retried");
    // 3. After that definite answer, an edited draft is a new request with a new key, by the student's choice.
    await t.draft.getByLabel("본문").fill(TEXT + " 감사합니다.");
    await t.run.click();
    await t.draft.getByText("완료").waitFor();
    assert.notEqual(t.gw.g.keys[2], t.gw.g.keys[1], at("a new draft request gets a new key"));
    assert.equal(t.gw.g.creates, 2);
    await t.context.close();

    // 4. The key is still in flight (draft_in_progress): say so, keep the draft, and the retry reuses the key.
    t = await open(width, height);
    t.gw.g.next = "busy";
    await t.run.click();
    await t.draft.getByText(BUSY).waitFor();
    await t.draft.getByText("실패").waitFor();
    await t.settled("in progress");
    if (shots) await t.page.screenshot({ path: `${shots}/u67-busy-${width}.png` });
    await t.run.click();
    await t.draft.getByText("완료").waitFor();
    assert.equal(t.gw.g.keys[1], t.gw.g.keys[0], at("the retry after in-progress reuses its key"));
    assert.equal(t.gw.g.creates, 1, at("one draft in Gmail"));
    await t.settled("in progress then done");
    await t.context.close();
    results.push(width);
  }
} finally { await browser.close(); }
console.log(`U67 gmail draft retry: OK at ${results.join(" and ")} px`);
