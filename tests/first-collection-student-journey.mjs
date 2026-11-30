// Explicit browser acceptance. Build the student web bundle first (apps/web/README.md).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { studentCollectionFixture, COLLECTION_ORIGIN, COLLECTION_NOTICE } from "./student-collection-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html);
const courseName = "합성 자료구조", noticeTitle = "실습실 변경 안내";
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("Synthetic school journey attempted external fetch"); };
const fixture = studentCollectionFixture();
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 },
    isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await context.route("**/*", async route => {
    const req = route.request();
    if (new URL(req.url()).origin !== COLLECTION_ORIGIN) return route.abort();
    const res = await app.fetch(new Request(req.url(), { method: req.method(), headers: await req.allHeaders(),
      body: req.postData() }), fixture.env);
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() });
  });

  const page = await context.newPage();
  page.setDefaultTimeout(8_000);
  const noteReply = action => page.waitForResponse(response => new URL(response.url()).pathname === "/api/student/course-notes"
    && response.request().method() === "POST" && response.request().postDataJSON()?.action === action);
  await page.goto(COLLECTION_ORIGIN);
  await page.getByRole("button", { name: "계정 연결", exact: true }).click();
  await page.getByLabel("LMS 아이디").fill("synthetic-student");
  await page.getByLabel("비밀번호").fill("synthetic-password");
  const [overviewRequest] = await Promise.all([
    page.waitForRequest(req => req.method() === "GET" && new URL(req.url()).pathname === "/api/student/overview"),
    page.getByRole("button", { name: "연결하기", exact: true }).click(),
  ]);
  await page.getByText("학교 로그인이 확인됐어요.", { exact: true }).waitFor();
  const overview = await overviewRequest.response();
  assert.ok(overview?.ok(), "The signed-in student's overview did not load");
  const initial = await overview.json();
  assert.ok(["ready", "disconnected"].includes(initial.status) && Array.isArray(initial.courses) && !initial.courses.length,
    "The signed-in student's timetable must be empty before the first collection");
  const timetable = page.locator("#live-course-list");
  const course = timetable.getByRole("listitem").filter({ hasText: courseName });
  await timetable.getByText(/아직 수집된 시간표가 없어요|LMS가 아직 연결되지 않았어요/).waitFor();
  assert.equal(await timetable.getByRole("listitem").count(), 0, "A course is already displayed before the first collection");
  assert.equal(await page.getByRole("button", { name: noticeTitle, exact: true }).count(), 0);
  console.log("PASS student form verified the synthetic login");
  const [collection] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === "/api/student/collect"),
    page.getByRole("button", { name: "수집 시작", exact: true }).click(),
  ]);
  const { collection: result } = await collection.json();
  assert.ok(collection.ok() && result?.status === "committed",
    `First collection: HTTP ${collection.status()}, ${result?.status ?? "unavailable"} (${result?.reason ?? "no public reason"})`);
  await page.getByText("수집이 완료됐어요.", { exact: true }).waitFor();
  await course.waitFor();
  console.log("PASS first collection displayed the school timetable");

  await course.getByRole("button", { name: /수집된 공지/ }).click();
  const notice = page.getByRole("button", { name: noticeTitle, exact: true });
  await notice.waitFor();
  const noticeBody = page.getByText(COLLECTION_NOTICE, { exact: true });
  assert.equal(await noticeBody.count(), 0);
  await notice.click();
  await noticeBody.waitFor();
  assert.equal(await noticeBody.textContent(), COLLECTION_NOTICE);
  console.log("PASS collected notice title and complete fixture body appeared");

  const notes = page.getByRole("region", { name: "강의 노트", exact: true });
  const selectCourse = () => notes.getByRole("combobox", { name: /^과목/ }).selectOption({ label: courseName });
  const noteTitle = "기말고사 준비", noteBody = "목요일 시험 전까지 이번 주 강의 내용을 복습하기.";
  await selectCourse();
  await notes.getByRole("button", { name: "새 노트", exact: true }).click();
  await notes.getByLabel("노트 제목", { exact: true }).fill(noteTitle);
  await notes.getByLabel("노트 본문", { exact: true }).fill(noteBody);
  const [created] = await Promise.all([noteReply("create"), notes.getByRole("button", { name: "노트 저장", exact: true }).click()]);
  const { note: saved } = await created.json();
  assert.ok(created.ok() && saved?.revisionId);
  await notes.getByText("노트를 저장했어요.", { exact: true }).waitFor();
  fixture.reopen();
  await page.reload();
  await page.getByRole("button", { name: "연결 해제", exact: true }).waitFor();
  await course.waitFor();
  await selectCourse();
  const [read] = await Promise.all([noteReply("read"), notes.getByRole("button", { name: noteTitle, exact: true }).click()]);
  const { note: reopened } = await read.json();
  assert.ok(read.ok() && reopened?.noteId === saved.noteId && reopened.revisionId === saved.revisionId);
  const body = notes.getByLabel("노트 본문", { exact: true });
  await body.waitFor();
  assert.equal(await body.inputValue(), noteBody);
  console.log("PASS saved course note reopened with its exact body after reload");
} finally {
  globalThis.fetch = originalFetch;
  await browser.close();
  fixture.close();
}
