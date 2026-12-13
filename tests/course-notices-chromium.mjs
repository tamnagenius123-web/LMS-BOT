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
const middle = "원문 확인용 중간 문장입니다. ".repeat(100);
// U59: Canvas sends a notice body as HTML. It is stored verbatim; the student reads its text projection, without the
// script, the event attributes or the tags, and with the link kept as a safe link.
const body = `<p>첫 문단입니다.</p><p onclick="steal()">${middle}<br><script>alert("hidden")</script>마지막 확인 문장입니다. ` +
  `<a href="https://school.synthetic.invalid/room" onclick="steal()">장소</a>는 목요일에 안내합니다.</p>`;
const shown = "첫 문단입니다.\n\n" + middle.trimEnd() + "\n" + ending;
const fixture = studentCollectionFixture(), originalFetch = globalThis.fetch;
// This scenario serves /api/student/calendar from its own synthetic events, so it runs without the fixture's
// real digest binding (otherwise a collection also commits real calendar evidence the scenario does not expect).
fixture.env.DIGEST = undefined;
let outbound = 0;
globalThis.fetch = async () => { outbound++; throw new Error("external network forbidden"); };
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
// Ordering control for the applied-calendar loop: course-date reads are held until the student has opened an excerpt
// (its date-source read was sent), so the view re-renders AFTER the click every time. An opened excerpt must survive
// that re-render; before the fix it was dropped about one run in three, depending on which read finished first.
let holdDates = null;
const releaseDates = () => { const h = holdDates; holdDates = null; h?.release(); };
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
  assignments[1].title = "확정된 과제 제출일";
  assignments[1].body = "제출은 2026년 12월 3일 오후 4시까지예요.";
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
  let calendarResponses;
  let dateOriginal;
  const calendarRequests = [];
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin) { external.push(url.origin); return route.abort(); }
    if (url.pathname === "/api/student/calendar" && calendarResponses) {
      const input = req.postDataJSON();
      assert.deepEqual(Object.keys(input).sort(), (input.cursor ? ["action", "cursor", "requestId"] : ["action", "requestId"]));
      assert.equal(input.action, "list"); assert.ok(input.requestId);
      calendarRequests.push(input);
      return route.fulfill({ json: calendarResponses(input) });
    }
    const command = req.method() === "POST" && url.pathname === "/api/student/course-notices" ? req.postDataJSON() : null;
    if (holdDates && command?.action === "date-source") setTimeout(releaseDates, 0);
    if (holdDates && command?.action === "dates") await holdDates.held;
    const response = await app.fetch(new Request(url, { method: req.method(), headers: await req.allHeaders(), body: req.postData() }), env);
    if (url.pathname === "/api/student/course-notices" && req.postDataJSON().action === "dates" && response.ok) {
      const data = await response.clone().json();
      dateOriginal = data.sources.find(row => row.title === assignments[1].title) ?? dateOriginal;
    }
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
  assert.equal(await page.getByText(ending, { exact: false }).textContent(), shown);
  const place = page.getByRole("link", { name: "장소", exact: true });
  assert.deepEqual(await place.evaluate(a => [a.getAttribute("href"), a.target, a.rel, a.getAttribute("onclick")]),
    ["https://school.synthetic.invalid/room", "_blank", "noopener noreferrer", null]);
  assert.equal(await page.getByText(/alert|steal|<p|<\/p>|<br|onclick/).count(), 0, "no markup, script or handler reaches the page");
  assert.equal(await page.locator("section script, section [onclick]").count(), 0);
  await page.screenshot({ path: (process.env.U59_SHOTS ?? "/tmp") + "/course-notice-html-390.png" });
  assert.deepEqual(actions.map(r => [r.input.action, r.input.courseKey, r.status]), [["list", courseKey, 200], ["list", courseKey, 200], ["read", courseKey, 200]]);
  assert.equal(actions[2].input.artifactId, selected.artifactId);
  assert.equal(actions[2].input.revisionId, selected.revisionId);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "the full original fits 390px");
  await page.setViewportSize({ width: 1440, height: 900 });
  assert.equal(await page.getByText(ending, { exact: false }).textContent(), shown);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "the full original fits 1440px");
  await page.screenshot({ path: (process.env.U59_SHOTS ?? "/tmp") + "/course-notice-html-1440.png" });
  await page.setViewportSize({ width: 390, height: 844 });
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
    // DP04.5 class hooks: an option styles the candidate by class, never by overriding inline styles.
    assert.deepEqual(await box.evaluate(node => [node.className, node.querySelector("button")?.className,
      node.querySelector("mark")?.parentElement?.className]), ["lms-cd-item", "lms-cd-open", "lms-cd-excerpt"]);
  }
  assert.ok(dateOriginal?.dates.length);
  const candidate = dateOriginal.dates[0], source = { artifactId: dateOriginal.artifactId, revisionId: dateOriginal.revisionId };
  const confirmed = { eventKey: "fixture-event", courseKey, date: candidate.date, time: candidate.time, periodStart: null,
    status: "confirmed", reason: null, source, candidate };
  const cancelled = { ...confirmed, eventKey: "withdrawn", status: "cancelled", reason: "공지 수정",
    source: { ...source, revisionId: "withdrawn-source" } };
  const proposed = { ...confirmed, eventKey: "clash", status: "proposed", reason: "conflicts with confirmed event private-internal-key for the same course" };
  calendarResponses = input => input.cursor ? { events: [cancelled, proposed], cursor: null, pending: true }
    : { events: [confirmed], cursor: "next-applied", pending: true };
  for (const theme of ["a", "b", "c", "d"]) {
    const before = calendarRequests.length;
    let release; holdDates = { held: new Promise(done => { release = done; }), release: () => release() };
    await page.goto(origin + "/?onboarding=0&ui=" + theme + "#calendar");
    const pin = page.locator('lms-applied-calendar[day="3"]:visible button').filter({ hasText: "확정" }).first();
    await pin.click();
    assert.deepEqual(await pin.evaluate(node => [node.className, node.parentElement?.className, node.parentElement?.dataset.status]),
      ["lms-ac-open", "lms-ac-event", "confirmed"]);
    await pin.locator("..").locator("mark").waitFor();
    assert.equal(holdDates, null, "the course-date reads finished after the excerpt was opened");
    await page.waitForFunction(() => [...document.querySelectorAll("lms-course-dates")].every(el => el.getAttribute("data-state") !== "loading"));
    await pin.locator("..").locator("mark").waitFor(); // still open after the view re-rendered
    assert.equal(await pin.locator("..").locator("mark").textContent(), candidate.text);
    assert.equal(await page.locator('lms-course-dates[day="3"]:visible button').filter({ hasText: dateOriginal.title }).count(), 0);
    assert.equal(calendarRequests.length - before, 1, "renders must not follow a cursor or repeatedly drain pending rounds");
    const more = page.getByRole("button", { name: "일정 더 보기", exact: true }).first();
    await more.click();
    const gone = page.locator('lms-applied-calendar:visible button').filter({ hasText: /취소.*날짜가 삭제/ }).first();
    await page.locator("lms-applied-calendar:visible button").filter({ hasText: /제안.*같은 시간에 확정된 일정/ }).first().waitFor();
    assert.equal(await page.getByText(/private-internal-key/).count(), 0);
    await gone.click();
    await gone.locator("..").getByText("현재 열 수 있는 원문에서 이 근거를 확인하지 못했어요").waitFor();
    assert.equal(calendarRequests.length - before, 2);
    assert.equal(calendarRequests.at(-1).cursor, "next-applied");
    await page.getByText("일정 반영 확인 대기", { exact: true }).first().waitFor();
    await page.getByRole("button", { name: "일정 새로고침", exact: true }).first().click();
    await pin.waitFor();
    assert.equal(calendarRequests.length - before, 3);
    assert.equal(calendarRequests.at(-1).cursor, undefined);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
    assert.equal(await page.locator("lms-applied-calendar mark, lms-applied-calendar button").count(), 0);
  }
  assert.deepEqual(external, []);
  assert.equal(outbound, 0);
  console.log("PASS 390px and 1440px production student collection namespace (HTML notice body read as text: no tags, script or handler; safe link): 64 foreign-course originals, old revision and assignment noise → first page → next → full original → list → previous; external requests 0; Korean course note save/reopen preserved; four live calendars opened exact spans, paged and refreshed only on click, and cleared on pagehide.");
} finally { releaseDates(); globalThis.fetch = originalFetch; await browser.close(); fixture.close(); }
