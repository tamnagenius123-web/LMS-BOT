// Offline v3 acceptance over the built app, actual gateway/collector, and persisted synthetic school originals.
// Build apps/web first, then run with --import tsx, Playwright and optional LMS_CHROMIUM_BIN.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { CollectionError } from "../packages/core/src/collection.ts";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { studentCollectionFixture, COLLECTION_ORIGIN as origin } from "./student-collection-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html);
const assignmentTitle = "마감? 합성 과제 안내", assignmentBody = "합성 과제 원문입니다.\n\n제목만으로 마감을 확정하지 않습니다.\n두 번째 문단과 원문의 마지막 문장입니다.";
const items = new Map([
  ["synthetic-source-101", Array.from({ length: 16 }, (_, i) => ({ itemId: `notice-${i}`, kind: "notice",
    title: `휴강? 합성 공지 ${i}`, body: `합성 공지 ${i}의 전체 본문.`, modifiedAt: "2099-01-01T00:00:00Z" }))],
  ["synthetic-source-102", [{ itemId: "assignment-1", kind: "assignment", title: assignmentTitle,
    body: assignmentBody, modifiedAt: "2099-01-01T00:00:00Z" }]],
]);
const originalFetch = globalThis.fetch;
let outbound = 0, browser;
globalThis.fetch = async () => { outbound++; throw new Error("external network forbidden"); };
const fixture = studentCollectionFixture();
try {
  const school = fixture.collectorEnv.STUDENT_COLLECTION_SOURCE;
  let awaitingAuth = false;
  fixture.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const source = await school.open(owner); assert.ok(source);
    return { ...source, source: {
      async list(target) {
        if (awaitingAuth && target.sourceId === "synthetic-source-102") throw new CollectionError("reauth_required");
        return { items: items.get(target.sourceId).map(({ itemId, kind, modifiedAt }) => ({ itemId, kind, modifiedAt })), nextCursor: null };
      },
      async body(target, header) {
        const item = items.get(target.sourceId).find(item => item.itemId === header.itemId); assert.ok(item);
        return { ...target, ...item, bodyFetched: true, attachments: [], sourceLocator: "https://school.synthetic.invalid/" + item.itemId };
      },
    } };
  } };
  const cookie = await fixture.connect();
  browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN,
    args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
  const context = await browser.newContext({ viewport: { width: 1365, height: 950 }, reducedMotion: "reduce", serviceWorkers: "block" });
  await context.addCookies([{ name: "__Host-lms-session", value: cookie.slice(cookie.indexOf("=") + 1),
    url: origin, secure: true, httpOnly: true, sameSite: "Strict" }]);
  let collectRequests = 0;
  const inboxRequests = [], errors = [];
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/student/collect" && request.method() === "POST") collectRequests++;
    if (url.pathname === "/api/student/inbox") inboxRequests.push(request.postDataJSON());
    const response = await app.fetch(new Request(url, { method: request.method(), headers: await request.allHeaders(), body: request.postData() }), fixture.env);
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  const page = await context.newPage(); page.setDefaultTimeout(15_000);
  page.on("pageerror", error => errors.push(error.name));
  // DP04.54: an overlay closed from its own UI pops its history entry (core/back.ts, DP04.17). That Back step lands
  // asynchronously, and a reload or navigation started before it lands is cancelled by it (net::ERR_ABORTED). So a
  // close that is followed by a navigation waits for that step: the popstate the product promises, not a timer.
  const closesWithBack = async close => {
    await page.evaluate(() => { window.__backLanded = false; addEventListener("popstate", () => { window.__backLanded = true; }, { once: true }); });
    await close();
    await page.waitForFunction(() => window.__backLanded === true);
  };
  const reply = (path, predicate = () => true) => page.waitForResponse(response =>
    new URL(response.url()).pathname === path && response.status() === 200 && predicate(response));
  await page.goto(origin + "/?onboarding=0#settings");
  const connection = page.getByRole("region", { name: "학생 계정 연결", exact: true });
  await connection.getByRole("button", { name: "수집 시작", exact: true }).waitFor();
  assert.equal(collectRequests, 0);
  const [collected, firstPage] = await Promise.all([
    reply("/api/student/collect"), reply("/api/student/inbox"),
    connection.getByRole("button", { name: "수집 시작", exact: true }).click(),
  ]);
  const receipt = (await collected.json()).collection.result, first = await firstPage.json();
  assert.equal(receipt.status, "collected"); assert.equal(first.roundId, receipt.roundId);
  assert.equal(first.baseline, true); assert.ok(first.cursor);
  await page.getByRole("navigation", { name: "주 메뉴", exact: true }).locator('a[href="#today"]').click();
  const inbox = page.getByRole("region", { name: "새로 온 것", exact: true });
  await inbox.getByRole("heading", { name: "휴강? 합성 공지 0", exact: true }).waitFor();
  await inbox.getByRole("button", { name: "더 보기", exact: true }).waitFor();
  assert.match(await page.locator("#c-inbox-count").textContent(), /첫 수집.*모름/);
  assert.equal(inboxRequests.filter(request => request.cursor).length, 0, "pagination must wait for the student's explicit click");
  const [nextPage] = await Promise.all([
    reply("/api/student/inbox", response => !!response.request().postDataJSON().cursor),
    inbox.getByRole("button", { name: "더 보기", exact: true }).click(),
  ]);
  const next = await nextPage.json(); assert.equal(next.roundId, receipt.roundId); assert.equal(next.cursor, null);
  const assignment = inbox.locator("article").filter({ hasText: assignmentTitle });
  await assignment.getByRole("heading", { name: assignmentTitle, exact: true }).waitFor();
  await page.locator("#c-inbox-count").getByText("첫 수집 · 17건", { exact: true }).waitFor();
  assert.equal(await inbox.locator("article").count(), 17);
  assert.match(await assignment.textContent(), /합성 운영체제 · 과제.*분류 모름/s);
  assert.ok(next.courses.flatMap(course => course.items).every(item => item.classification === null));
  assert.equal(await inbox.getByText(assignmentBody, { exact: true }).count(), 0, "headers do not fabricate original bodies");
  const [bodyResponse] = await Promise.all([
    reply("/api/student/course-notices", response => response.request().postDataJSON().action === "read"),
    assignment.getByRole("button", { name: "본문 열기", exact: true }).click(),
  ]);
  assert.equal((await bodyResponse.json()).body, assignmentBody);
  const original = page.getByRole("dialog", { name: "원문 보기", exact: true });
  await original.getByText(assignmentBody, { exact: true }).waitFor();
  assert.equal(await original.locator(".lms-source__text").textContent(), assignmentBody);
  await closesWithBack(() => original.getByRole("button", { name: "닫기", exact: true }).click());
  console.log("PASS first collection: cross-course unclassified headers, explicit pagination, exact assignment body");

  fixture.reopen();
  const [restored] = await Promise.all([reply("/api/student/inbox"), page.reload()]);
  const reopened = await restored.json();
  assert.equal(reopened.roundId, receipt.roundId); assert.equal(reopened.sequence, receipt.sequence);
  assert.equal(reopened.baseline, true);
  await inbox.getByRole("heading", { name: "휴강? 합성 공지 0", exact: true }).waitFor();
  assert.equal(inboxRequests.filter(request => request.cursor).length, 1, "reload must not silently read later pages");
  console.log("PASS persisted inbox: the same round and first inventory survived restart and browser reload");

  // U57: the school deletes a notice. The next round lists it as 학교에서 삭제됨, and its stored body still opens.
  const deleted = items.get("synthetic-source-101").shift();
  await page.getByRole("navigation", { name: "주 메뉴", exact: true }).locator('a[href="#settings"]').click();
  const [third, removedPage] = await Promise.all([
    reply("/api/student/collect"), reply("/api/student/inbox"),
    connection.getByRole("button", { name: "다시 수집", exact: true }).click(),
  ]);
  assert.equal((await third.json()).collection.result.status, "collected");
  const removedView = await removedPage.json();
  const gone = removedView.courses.flatMap(course => course.items).filter(item => item.removed);
  assert.deepEqual(gone.map(item => item.title), [deleted.title]);
  await page.getByRole("navigation", { name: "주 메뉴", exact: true }).locator('a[href="#today"]').click();
  const removedRow = inbox.locator("article.lms-inbox-removed");
  await removedRow.getByRole("heading", { name: deleted.title, exact: true }).waitFor();
  assert.match(await removedRow.textContent(), /합성 자료구조 · 공지 · 학교에서 삭제됨.*저장된 마지막 원문은 지우지 않고 남겨 두었어요/s);
  assert.doesNotMatch(await removedRow.textContent(), /분류 모름/);
  await page.locator("#c-inbox-count").getByText("새 소식 0건 · 학교에서 삭제됨 1건", { exact: true }).waitFor();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await removedRow.scrollIntoViewIfNeeded();
    const box = await removedRow.boundingBox(), chip = await removedRow.locator("b").boundingBox();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(box && chip && box.width > 0, `the removed row is laid out at ${width}`);
    assert.ok(box.x >= 0 && box.x + box.width <= width + 0.5, `the removed row fits ${width}px: ${JSON.stringify(box)}`);
    assert.ok(chip.x + chip.width <= width + 0.5, `the 학교에서 삭제됨 mark is not clipped at ${width}px`);
    assert.ok(overflow <= 0, `no horizontal page scroll at ${width}px (${overflow})`);
    if (process.env.LMS_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.LMS_SCREENSHOT_DIR}/u57-removed-${width}.png` });
    const [storedBody] = await Promise.all([
      reply("/api/student/course-notices", response => response.request().postDataJSON().action === "read"),
      removedRow.getByRole("button", { name: "본문 열기", exact: true }).click(),
    ]);
    assert.equal((await storedBody.json()).body, deleted.body);
    const dialog = page.getByRole("dialog", { name: "원문 보기", exact: true });
    await dialog.getByText(deleted.body, { exact: true }).waitFor();
    await closesWithBack(() => dialog.getByRole("button", { name: "닫기", exact: true }).click());
  }
  await page.setViewportSize({ width: 1365, height: 950 });
  assert.equal(collectRequests, 2); assert.equal(outbound, 0); assert.deepEqual(errors, []);
  console.log("PASS deleted notice: 학교에서 삭제됨 row at 1440 and 390, stored body still opens, no horizontal scroll");

  awaitingAuth = true;
  await page.getByRole("navigation", { name: "주 메뉴", exact: true }).locator('a[href="#settings"]').click();
  const [partial, unknownPage] = await Promise.all([
    reply("/api/student/collect"), reply("/api/student/inbox"),
    connection.getByRole("button", { name: "다시 수집", exact: true }).click(),
  ]);
  assert.equal((await partial.json()).collection.result.status, "partial");
  const unknown = await unknownPage.json();
  assert.notEqual(unknown.roundId, receipt.roundId);
  assert.equal(unknown.courses.some(course => course.state === "unknown"), true);
  assert.equal(unknown.courses.flatMap(course => course.items).length, 0);
  await page.getByRole("navigation", { name: "주 메뉴", exact: true }).locator('a[href="#today"]').click();
  await page.locator("#c-inbox-count").getByText("전체 모름", { exact: true }).waitFor();
  assert.equal(await inbox.locator("article").count(), 0);
  assert.doesNotMatch(await inbox.textContent(), /새 소식 0건/);
  assert.match(await inbox.textContent(), /1개 과목의 새 항목은 아직 모름/);
  assert.equal(collectRequests, 3); assert.equal(outbound, 0); assert.deepEqual(errors, []);
  console.log("PASS unknown course: an expired school source stayed unknown instead of displaying zero new items");

} finally {
  await browser?.close(); fixture.close(); globalThis.fetch = originalFetch;
}
