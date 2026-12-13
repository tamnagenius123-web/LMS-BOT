import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function verifyCourseNotes({ page, courseId, reopen, holdRead, asOwner, asPeer, removeOwnerCourse, restoreOwnerCourse }) {
  const region = page.getByRole("region", { name: "강의 노트", exact: true });
  const course = region.getByRole("combobox", { name: /^과목/ });
  const title = region.getByLabel("노트 제목", { exact: true });
  const body = region.getByLabel("노트 본문", { exact: true });
  const chosenTitle = "3주차 강의 · 표본과 모집단";
  const chosenBody = "표본은 모집단에서 뽑은 일부다.\n다음 강의에서 표본평균의 예를 다시 확인하기.";
  const choose = async () => {
    await course.waitFor();
    const [listed] = await Promise.all([response("list"), course.selectOption(courseId)]);
    assert.ok(listed.ok(), `list failed: ${listed.status()}`);
    return listed.json();
  };
  function response(action) {
    return page.waitForResponse(r => new URL(r.url()).pathname === "/api/student/course-notes" &&
      r.request().method() === "POST" && r.request().postDataJSON().action === action);
  }
  // This browser request traverses the same gateway and HttpOnly cookie as the UI.
  function command(args) {
    return page.evaluate(async data => {
      const res = await fetch("/api/student/course-notes", { method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
      return { status: res.status, payload: await res.text() };
    }, { ...args, requestId: randomUUID(), courseId });
  }

  const blank = await choose();
  assert.deepEqual(blank.notes, []);
  await region.getByRole("button", { name: "새 노트", exact: true }).click();
  await title.fill(chosenTitle);
  await body.fill(chosenBody);
  const created = response("create");
  await region.getByRole("button", { name: "노트 저장", exact: true }).click();
  const createdResponse = await created;
  assert.ok(createdResponse.ok());
  const saved = (await createdResponse.json()).note;
  assert.equal(saved.body, chosenBody);
  await region.getByRole("status").filter({ hasText: "노트를 저장했어요." }).waitFor();

  reopen();
  await page.reload();
  const restored = await choose();
  assert.ok(restored.notes.some(n => n.noteId === saved.noteId && n.title === chosenTitle));
  const read = response("read");
  await region.getByRole("button", { name: chosenTitle, exact: true }).click();
  const note = (await (await read).json()).note;
  assert.equal(note.noteId, saved.noteId);
  assert.equal(note.revisionId, saved.revisionId);
  assert.equal(note.body, chosenBody);
  await body.waitFor();
  await page.waitForFunction(expected =>
    [...document.querySelectorAll("textarea")].some(t => t.value === expected), chosenBody);
  assert.equal(await body.inputValue(), chosenBody);
  if (process.env.LMS_COURSE_NOTE_SCREENSHOT) await region.screenshot({ path: process.env.LMS_COURSE_NOTE_SCREENSHOT });

  // Exercise the app's bfcache lifecycle without navigating outside the isolated browser context.
  const transition = type => page.evaluate(type => window.dispatchEvent(
    new PageTransitionEvent(type, { persisted: true })), type);
  const editorValue = () => page.locator(".course-notes textarea").inputValue();
  const draft = "저장하지 않고 화면을 떠난 합성 초안";
  await body.fill(draft);
  await region.getByRole("status").filter({ hasText: "저장하지 않은 변경사항" }).waitFor();
  await transition("pagehide");
  assert.equal(await editorValue(), "");
  await transition("pageshow");
  await region.getByRole("status").filter({ hasText: "저장하지 않은 초안을 다시 열었어요." }).waitFor();
  assert.equal(await body.inputValue(), draft);

  const draftTitle = "3주차 강의 · 수정 중인 예제";
  const draftBody = "표본평균을 다시 구했다.\n\n  두 번째 줄의 들여쓰기까지 보존한다.\n다음 시간에 질문할 내용 📝";
  await title.fill(draftTitle);
  await body.fill(draftBody);
  await transition("pagehide");
  const retryTimetable = page.getByRole("button", { name: "다시 확인", exact: true });
  const overviewUrl = new URL("/api/student/overview", page.url()).href;
  const unavailable = route => {
    assert.equal(route.request().method(), "GET");
    return route.fulfill({ status: 503, json: { error: "temporarily_unavailable" } });
  };
  await page.route(overviewUrl, unavailable);
  try {
    for (const refresh of [() => transition("pageshow"), () => retryTimetable.click()]) {
      const [failed] = await Promise.all([page.waitForResponse(overviewUrl), refresh()]);
      assert.equal(failed.status(), 503);
      // the timetable status that hosts the notes region (several option C surfaces name an unread timetable since DP04.17)
      await page.locator("#live-course-list").getByText(/^시간표를 읽지 못했어요\./).waitFor();
      assert.equal(await region.isVisible(), false);
      assert.equal(await page.locator(".course-notes form input").inputValue(), "");
      assert.equal(await editorValue(), "");
      assert.equal(await page.locator(".course-notes ul button").count(), 0);
    }
  } finally {
    await page.unroute(overviewUrl, unavailable);
  }
  const [relisted] = await Promise.all([response("list"), retryTimetable.click()]);
  assert.equal(relisted.status(), 200);
  assert.equal(relisted.request().postDataJSON().context, restored.context);
  assert.equal((await relisted.json()).context, restored.context);
  assert.equal(await course.inputValue(), courseId);
  await region.getByRole("status").filter({ hasText: "저장하지 않은 초안을 다시 열었어요." }).waitFor();
  assert.equal(await title.inputValue(), draftTitle);
  assert.equal(await body.inputValue(), draftBody);
  const [updated] = await Promise.all([response("save"), region.getByRole("button", { name: "노트 저장" }).click()]);
  assert.ok(updated.ok(), `save after recovery failed: ${updated.status()}`);
  const intent = updated.request().postDataJSON();
  assert.equal(intent.context, restored.context);
  assert.equal(intent.expectedRevisionId, saved.revisionId);
  const edited = (await updated.json()).note;
  assert.equal(edited.noteId, saved.noteId);
  assert.equal(edited.title, draftTitle);
  assert.equal(edited.body, draftBody);
  await region.getByRole("status").filter({ hasText: "노트를 저장했어요." }).waitFor();
  await body.fill(draft);

  // Switch the login without reloading the open editor; its old context cannot write to either account.
  await transition("pagehide");
  await asPeer();
  const [rechecked] = await Promise.all([response("list"), transition("pageshow")]);
  assert.equal(rechecked.status(), 409);
  await page.getByText(/계정이나 자료가 변경됐어요/).waitFor();
  assert.equal(await editorValue(), "");
  const stale = await command({ action: "save", context: restored.context, noteId: saved.noteId,
    expectedRevisionId: edited.revisionId, title: draftTitle, body: "다른 계정에서 거절할 변경" });
  assert.ok([403, 409].includes(stale.status));
  await page.reload();
  const peerList = await choose();
  assert.deepEqual(peerList.notes, []);
  assert.equal(await region.getByRole("button", { name: draftTitle }).count(), 0);
  const hidden = await command({ action: "read", context: peerList.context, noteId: saved.noteId });
  assert.equal(hidden.status, 404);
  assert.ok(!hidden.payload.includes(draftBody) && !hidden.payload.includes(draftTitle));

  await asOwner();
  removeOwnerCourse();
  const revoked = await command({ action: "read", context: restored.context, noteId: saved.noteId });
  assert.equal(revoked.status, 404);
  await page.reload();
  await page.getByText(/시간표에 과목이 없어요\. 방학이거나/).first().waitFor();
  assert.equal(await region.getByRole("button", { name: "새 노트" }).isVisible(), false);
  restoreOwnerCourse();
  await page.reload();
  const again = await choose();
  const original = await command({ action: "read", context: again.context, noteId: saved.noteId });
  assert.equal(original.status, 200);
  assert.equal(JSON.parse(original.payload).note.body, draftBody);

  // Deliver an already-authorized owner's read only after the peer has loaded the same course.
  const held = holdRead();
  const late = response("read");
  await region.getByRole("button", { name: draftTitle, exact: true }).click();
  let timer;
  try {
    await Promise.race([held.received, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("owner read never reached the response gate")), 5_000);
    })]);
    await transition("pagehide");
    await asPeer();
    await transition("pageshow");
    await choose();
  } finally {
    clearTimeout(timer);
    held.release();
  }
  // The application discards this stale response without reading its body.
  assert.equal((await late).status(), 200);
  // A fresh round trip in the same page yields to its completed fetch continuation.
  await command({ action: "list" });
  assert.equal(await editorValue(), "");
  assert.equal(await region.getByRole("button", { name: draftTitle }).count(), 0);
  await asOwner();
  await page.reload();
  console.log("PASS course notes: saved body, reopened SQLite and page, restored note from list, refused other account and lost membership");
}
