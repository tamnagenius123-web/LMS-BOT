// U93 · Option C 설정 · Google Workspace pane: a Google 5xx on a professor draft is an unknown outcome (the request key is
// kept and the attempt read decides 완료), never a refusal; a Google 429 is definite and says to wait. The synthetic
// gateway answers like the real route (502 with googleStatus). No Google call; nothing leaves the page. 1440 and 390 px.
// Build first (node apps/web/build.mjs), then: node --import tsx tests/c-google-5xx-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { LOADING, leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://google-5xx.invalid";
const OPS = ["driveUpload", "gmailRead", "professorDraft", "calendarCreate"];
const UNKNOWN_DRAFT = "응답을 받지 못해 Gmail에 초안이 만들어졌는지 알 수 없어요. 기록된 상태를 다시 읽었어요. 같은 내용으로 다시 시도해도 초안은 하나만 남아요.";
const FOUND = "응답은 못 받았지만, 이번 요청이 Google에 반영된 것을 확인했어요.";
const BUSY = "Google에 요청이 몰려 잠시 처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.";
const shots = process.env.U93_SHOTS;
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });

/** Drafts by request key; `next` decides how the next draft request ends: ok, 503 (made or not) or 429. */
function gateway() {
  const g = { receipts: {}, drafts: new Map(), keys: [], creates: 0, next: "ok" };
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
      messages: [{ messageId: "m1", threadId: body.threadId, senderAddress: "prof.kim@example.edu", senderName: "Prof. Kim", fromSelf: false, subject: "기말 과제 안내",
        sentAt: "2026-12-12T00:00:00.000Z", sourceHash: "h1" }] }]);
    if (path === "/api/student/workspace/attempt") return [200, { status: "ok", remoteId: g.drafts.get(body.requestKey) ?? null }];
    if (path === "/api/student/workspace/proof/professor-draft") {
      g.keys.push(body.requestKey);
      const mode = g.next; g.next = "ok";
      if (mode === "429") return [502, { status: "failed", googleStatus: 429 }];
      if (mode === "503") return [502, { status: "failed", googleStatus: 503 }];
      let made = g.drafts.get(body.requestKey);
      if (!made) { made = `r-draft-${++g.creates}`; g.drafts.set(body.requestKey, made); g.receipts.professorDraft = made; }
      if (mode === "503-made") return [502, { status: "failed", googleStatus: 503 }];
      return [200, { status: "ok", draftKey: `local-${made}`, remoteDraftId: made, draftStatus: "active" }];
    }
    if (path.startsWith("/api/student/workspace")) return [404, { status: "not_found" }];
    return null;
  };
  return { g, answer };
}

async function open(width, height) {
  const gw = gateway();
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", serviceWorkers: "block" });
  await mountLiveApp(context, { html, origin, answer: gw.answer });
  const page = await context.newPage(); page.setDefaultTimeout(8_000);
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  await page.goto(origin + "/?ui=c&onboarding=0#settings");
  const pane = page.getByRole("region", { name: "Google Workspace" });
  await pane.waitFor();
  const gmail = pane.getByRole("group", { name: "Gmail 스레드 읽기" });
  await gmail.getByRole("button", { name: "이 스레드 읽기" }).click();
  await gmail.getByText("완료").waitFor();
  const draft = pane.getByRole("group", { name: "교수님 메일 초안" });
  await draft.getByLabel("본문").fill("교수님, 기말 과제 제출 기한을 여쭙니다.");
  const settled = async label => {
    assert.equal(leaked(await page.evaluate(() => document.body.innerText)), false, `${width}: ${label}: nothing leaked`);
    assert.doesNotMatch(await pane.innerText(), LOADING, `${width}: ${label}: no loading sentence left`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${width}: ${label}: no horizontal scroll`);
    assert.deepEqual(errors, [], `${width}: ${label}: no page error`);
  };
  return { gw, context, page, draft, run: draft.getByRole("button", { name: "초안 만들기" }), settled };
}

const results = [];
try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const at = s => `${width}: ${s}`;
    // 1. Google 503 and nothing was made: unknown, not a refusal; the retry keeps the key and makes the one draft.
    let t = await open(width, height);
    t.gw.g.next = "503";
    await t.run.click();
    await t.draft.getByText(UNKNOWN_DRAFT).waitFor();
    assert.equal(await t.draft.getByText(/거절/).count(), 0, at("a 5xx is not worded as a refusal"));
    await t.settled("503 none");
    if (shots) await t.page.screenshot({ path: `${shots}/u93-503-${width}.png` });
    await t.run.click();
    await t.draft.getByText("완료").waitFor();
    assert.equal(t.gw.g.keys[1], t.gw.g.keys[0], at("the retry after a 5xx carries the same request key"));
    assert.equal(t.gw.g.creates, 1, at("one draft"));
    await t.context.close();

    // 2. Google 503 after Gmail made the draft: the attempt read finds it, 완료 with its own id, no second draft.
    t = await open(width, height);
    t.gw.g.next = "503-made";
    await t.run.click();
    await t.draft.getByText(FOUND).waitFor();
    await t.draft.getByText("r-draft-1").waitFor();
    assert.equal(t.gw.g.creates, 1);
    await t.settled("503 made");
    await t.context.close();

    // 3. Google 429: definite, says to wait; the next submit is a new request.
    t = await open(width, height);
    t.gw.g.next = "429";
    await t.run.click();
    await t.draft.getByText(BUSY).waitFor();
    await t.draft.getByText("실패").waitFor();
    await t.settled("429");
    if (shots) await t.page.screenshot({ path: `${shots}/u93-429-${width}.png` });
    await t.run.click();
    await t.draft.getByText("완료").waitFor();
    assert.notEqual(t.gw.g.keys[1], t.gw.g.keys[0], at("after a definite 429 the next submit is a new request"));
    await t.context.close();
    results.push(width);
  }
} finally { await browser.close(); }
console.log(`U93 google 5xx: OK at ${results.join(" and ")} px`);
