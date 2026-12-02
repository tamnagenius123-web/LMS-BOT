// Explicit offline E2E over the built student app and the real gateway and collector fetch handlers.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { courseKeyOf } from "../workers/collector/src/timetable.ts";
import gateway from "../workers/gateway/src/index.ts";
import { sessionDigest } from "../workers/gateway/src/browser-auth.ts";
import { authorityStudentConnectionEnv } from "../workers/gateway/src/durable/authority-env.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { collectionNamespace } from "../packages/vault/src/collection-store.ts";
import { studentCollectionFixture, COLLECTION_ORIGIN as origin, COLLECTION_TERM as term } from "./student-collection-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html);
const courseCode = "자료   구조(기초)/실습%", section = "01";
const courseName = "합성 자료 읽기", courseKey = courseKeyOf(term, courseCode, section), sourceId = "canvas-fixture-01";
const title = "기말 자료 배부 안내", ending = "마지막 확인 문장입니다. 장소는 목요일에 안내합니다.";
const body = "첫 문단입니다.\n\n" + "원문 확인용 중간 문장입니다. ".repeat(100) + "\n" + ending;
const fixture = studentCollectionFixture(), originalFetch = globalThis.fetch;
let outbound = 0;
globalThis.fetch = async () => { outbound++; throw new Error("external network forbidden"); };
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
try {
  const cookie = await fixture.connect(), owner = await fixture.owner(cookie), peer = { ...owner, userId: "fixture-peer" };
  const token = cookie.slice(cookie.indexOf("=") + 1), namespace = await collectionNamespace(owner);
  const otherCode = "다른 과목", otherSource = "another-source";
  assert.equal(courseKey, "2099-1/자료 구조(기초)%2F실습%25/01");
  const wanted = Array.from({ length: 5 }, (_, i) => ({ itemId: "notice-" + (i + 1), kind: "notice", title: title + " " + (i + 1), body }));
  const assignments = Array.from({ length: 20 }, (_, i) => ({
    itemId: "zz-homework-" + i, kind: "assignment", title: "과제 소음 " + i, body: "과제 본문",
  }));
  assignments[0].title = "과제 일정 근거";
  assignments[0].body = "과제 안내: 2026년 12월 3일 자정까지 제출하세요.";
  const items = new Map([
    [sourceId, [{ ...wanted[0], body: "이전 리비전 본문", modifiedAt: "2099-01-01T00:00:00Z" }, ...assignments]],
    [otherSource, Array.from({ length: 64 }, (_, i) => ({ itemId: "other-" + i, kind: "notice", title: "다른 과목 공지 " + i, body: "다른 과목 본문" }))],
  ]);
  const openSchool = fixture.collectorEnv.STUDENT_COLLECTION_SOURCE.open.bind(fixture.collectorEnv.STUDENT_COLLECTION_SOURCE);
  fixture.collectorEnv.COLLECTION_REQUEST_LIMIT = 1000;
  fixture.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(principal) {
    const verified = await openSchool(principal); assert.ok(verified);
    return { ...verified, async timetable() {
      return { term, capture: { sourceLocator: "fixture:timetable", records: [
        { courseCode, section, title: courseName, meetings: [{ dayOfWeek: "mon", periodText: "3-4", room: "합성 강의실" }] },
        { courseCode: otherCode, section, title: "다른 과목", meetings: [] },
      ] }, mappings: [{ term, courseCode, section, service: "canvas", sourceId },
        { term, courseCode: otherCode, section, service: "canvas", sourceId: otherSource }] };
    }, source: {
      async list(target) {
        assert.equal(target.tenantId, owner.tenantId);
        return { items: items.get(target.sourceId).map(({ itemId, kind, modifiedAt = "2099-01-02T00:00:00Z" }) => ({ itemId, kind, modifiedAt })), nextCursor: null };
      },
      async body(target, header) {
        const item = items.get(target.sourceId).find(row => row.itemId === header.itemId); assert.ok(item);
        return { ...header, ...target, title: item.title, body: item.body,
          sourceLocator: "https://school.synthetic.invalid/notice", attachments: [], bodyFetched: true };
      },
    } };
  } };
  // The real student dispatch prepares the timetable, owns the round/store and publishes namespaced originals.
  const collect = async () => {
    const response = await fixture.request("/api/student/collect", cookie, {}), view = await response.json();
    assert.equal(response.status, 200); assert.equal(view.collection.status, "committed", view.collection.reason);
    const snapshot = await fixture.vault.readRevision(view.collection.result.snapshotRef); assert.ok(snapshot);
    const refs = snapshot.data.results.flatMap(result => result.snapshot.artifactRefs);
    for (const ref of refs) {
      assert.ok(ref.artifactId.startsWith(namespace + "/raw/"));
      assert.equal(await fixture.originals.canRead(owner, ref), true);
      assert.equal(await fixture.originals.canRead(peer, ref), false);
    }
    return refs.filter(ref => ref.artifactId.startsWith(`${namespace}/raw/${encodeURIComponent(sourceId)}/notice-`));
  };
  const [old] = await collect();
  items.set(sourceId, [...wanted, ...assignments]);
  const refs = await collect(); assert.equal(refs.length, 5); assert.notEqual(old.revisionId, refs[0].revisionId);
  const reads = [], actions = [], external = [];
  const env = { ...fixture.env,
    COLLECTOR: { async fetch(req) { reads.push(await req.clone().json()); return fixture.env.COLLECTOR.fetch(req); } },
  };
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  await context.addCookies([{ name: "__Host-lms-session", value: token, url: origin, secure: true, httpOnly: true }]);
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin) { external.push(url.origin); return route.abort(); }
    const response = await app.fetch(new Request(url, { method: req.method(), headers: await req.allHeaders(), body: req.postData() }), env);
    if (url.pathname === "/api/student/course-notices" && ["list", "read"].includes(req.postDataJSON().action))
      actions.push({ input: req.postDataJSON(), status: response.status, output: await response.clone().json() });
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5_000);
  const [overview] = await Promise.all([page.waitForResponse(origin + "/api/student/overview"), page.goto(origin + "/?onboarding=0")]);
  assert.equal(overview.status(), 200, "student overview must accept the timetable's stored course key");
  assert.ok((await overview.json()).courses.some(course => course.id === courseKey));
  const course = page.getByRole("listitem").filter({ hasText: courseName });
  await course.waitFor();
  const connection = await authorityStudentConnectionEnv(fixture.env).connectionStatus(owner.tenantId, owner.userId);
  assert.deepEqual(reads[0], { ...owner, sessionDigest: await sessionDigest(token), generation: connection.generation });
  assert.equal(actions.length, 0);
  await course.getByRole("button", { name: /수집된 공지/ }).click();
  await page.getByRole("button", { name: wanted[0].title, exact: true }).waitFor();
  assert.equal(actions.length, 1);
  const firstPage = actions[0].output;
  assert.ok(firstPage.notices.length > 0 && firstPage.cursor);
  assert.ok(firstPage.notices.every(row => refs.some(ref => row.artifactId === ref.artifactId && row.revisionId === ref.revisionId)));
  assert.equal(await page.getByText(/다른 과목 공지|과제 소음|이전 리비전 본문/).count(), 0);
  assert.equal(await page.getByText(ending, { exact: false }).count(), 0);
  const [nextResponse] = await Promise.all([
    page.waitForResponse(r => r.url() === origin + "/api/student/course-notices" && r.request().postDataJSON().cursor === firstPage.cursor),
    page.getByRole("button", { name: "다음 페이지", exact: true }).click(),
  ]);
  assert.equal(nextResponse.status(), 200);
  const nextPage = await nextResponse.json(), selected = nextPage.notices[0];
  assert.ok(selected); assert.equal(actions.length, 2);
  const notice = page.getByRole("button", { name: selected.title, exact: true });
  await notice.waitFor();
  await notice.click();
  await page.getByText(ending, { exact: false }).waitFor();
  assert.equal(await page.getByText(ending, { exact: false }).textContent(), body);
  assert.deepEqual(actions.map(r => [r.input.action, r.input.courseKey, r.status]), [["list", courseKey, 200], ["list", courseKey, 200], ["read", courseKey, 200]]);
  assert.equal(actions[2].input.artifactId, selected.artifactId);
  assert.equal(actions[2].input.revisionId, selected.revisionId);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "the full original fits 390px");
  await page.getByRole("button", { name: "목록으로", exact: true }).click();
  await notice.waitFor(); assert.equal(actions.at(-1).input.cursor, firstPage.cursor);
  await page.getByRole("button", { name: "이전 페이지", exact: true }).click();
  await page.getByRole("button", { name: wanted[0].title, exact: true }).waitFor();
  assert.equal(actions.at(-1).input.cursor, undefined);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "the notice list fits 390px");

  const notes = page.getByRole("region", { name: "강의 노트", exact: true });
  const selectCourse = () => notes.getByRole("combobox", { name: /^과목/ }).selectOption(courseKey);
  const noteTitle = "실습 시간에 확인할 질문";
  const noteBody = "기말 자료의 예제를 다시 풀었다.\n\n두 번째 문단에 남긴 질문은 (1)과 (2)다.";
  const noteResponse = action => page.waitForResponse(r => r.url() === origin + "/api/student/course-notes" &&
    r.request().method() === "POST" && r.request().postDataJSON().action === action);
  const [empty] = await Promise.all([noteResponse("list"), selectCourse()]);
  assert.equal(empty.status(), 200);
  assert.deepEqual((await empty.json()).notes, []);
  await notes.getByRole("button", { name: "새 노트", exact: true }).click();
  await notes.getByLabel("노트 제목", { exact: true }).fill(noteTitle);
  await notes.getByLabel("노트 본문", { exact: true }).fill(noteBody);
  const [created] = await Promise.all([noteResponse("create"), notes.getByRole("button", { name: "노트 저장", exact: true }).click()]);
  assert.equal(created.status(), 200);
  const { note } = await created.json();
  assert.equal(note.courseId, courseKey);
  assert.equal(note.body, noteBody);
  await notes.getByText("노트를 저장했어요.", { exact: true }).waitFor();
  await page.reload();
  const [listed] = await Promise.all([noteResponse("list"), selectCourse()]);
  assert.equal(listed.status(), 200);
  assert.deepEqual((await listed.json()).notes, [{ noteId: note.noteId, revisionId: note.revisionId, title: noteTitle }]);
  const [reopened] = await Promise.all([noteResponse("read"), notes.getByRole("button", { name: noteTitle, exact: true }).click()]);
  assert.equal(reopened.status(), 200);
  assert.deepEqual((await reopened.json()).note, note);
  const editor = notes.getByLabel("노트 본문", { exact: true });
  await editor.waitFor();
  assert.equal(await editor.inputValue(), noteBody);
  await page.clock.setFixedTime(new Date("2026-12-02T03:00:00Z"));
  for (const theme of ["a", "b", "c", "d"]) {
    await page.goto(origin + "/?onboarding=0&ui=" + theme + "#calendar");
    const pin = page.locator('lms-course-dates[day="3"]:visible button').filter({ hasText: "과제 일정 근거" }).first();
    await pin.click();
    const box = pin.locator("..");
    await box.locator("mark").waitFor();
    assert.match(await pin.innerText(), /후보 · 확인 전.*D-1/);
    assert.equal(await box.locator("mark").textContent(), "2026년 12월 3일 자정");
  }
  assert.deepEqual(external, []);
  assert.equal(outbound, 0);
  console.log("PASS 390px production student collection namespace: 64 foreign-course originals, old revision and assignment noise → first page → next → full original → list → previous; external requests 0; Korean course note save/reopen preserved.");
} finally { globalThis.fetch = originalFetch; await browser.close(); fixture.close(); }
