// E2E journey steps added to DP04.6's option C journey (tests/web-option-c-e2e-chromium.mjs), same session and harness.
// The owner's flow beyond DP04.6: the TF02 result rating on a study draft, course notes, and the steps that stop at a
// UI gap or an owner block, recorded as `target`s that name their issue. docs/acceptance/E2E-journey.md is the table.
import assert from "node:assert/strict";
import { TaskTelemetry, taskRunTenant } from "../packages/vault/src/task-telemetry.ts";

/** The study draft's build run, as the study builder records it, so the student can rate the result (TF02). */
export function recordStudyRun(fixture, owner, runId) {
  const runtime = fixture.env.USER_RUNTIME.get(fixture.env.USER_RUNTIME.idFromName("gateway"));
  new TaskTelemetry(runtime.sql).record(taskRunTenant(owner), { attemptId: runId, taskType: "study-page", outcome: "success",
    failureCause: null, route: "ssu-baze", model: "synthetic", settledUSD: 0.02, durationMs: 1500, day: "2099-01-04" });
  return runtime;
}

/** TF02: rate the study draft before it is confirmed. One rate POST with reasons and purpose; no draft text, no cookie. */
export async function rateStudyDraft({ s, page, must, reply, snap, owner, runtime, title, runId }) {
  const card = page.getByRole("region", { name: `${title} 결과 평가` });
  await must("study rating (TF02): 아쉬워요 with reasons and a purpose sends one rating for this run", async () => {
    await card.getByRole("button", { name: "아쉬워요" }).click();
    const picker = card.getByRole("group", { name: "어떤 점이 아쉬웠나요?" });
    await picker.getByLabel("부정확해요").check();
    await picker.getByLabel("길이가 안 맞아요").check();
    await card.getByLabel("이 결과로 하려던 일").selectOption("exam-study");
    const [r] = await Promise.all([reply(page, "/api/student/feedback", x => x.request().postDataJSON()?.kind === "rate"),
      card.getByRole("button", { name: "보내기" }).click()]);
    assert.equal(r.status(), 200);
    const sent = r.request().postDataJSON();
    assert.deepEqual(Object.keys(sent).sort(), ["kind", "submission"]);
    assert.equal(sent.submission.runId, runId);
    assert.equal(sent.submission.rating, "down");
    assert.deepEqual(sent.submission.reasons, ["inaccurate", "length"]);
    assert.doesNotMatch(JSON.stringify(sent), /합성 복습할 내용|lms-session/, "no draft text or cookie in the rating");
    await card.getByText("보냈어요. 고마워요!").waitFor();
    const stored = await runtime.studentFeedback(owner, { kind: "list" });
    assert.equal(JSON.stringify(stored).includes(runId), true, "the runtime stored the rating for this run");
  });
  await snap(page, "rating");
}

/** 설정: today's usage, course notes, and the settings-side steps that have no live UI yet. */
export async function settingsSteps({ s, page, must, target, reply, snap, courseId }) {
  await must("settings: 오늘 사용량 reads from the gateway and never invents a figure (meter, 유료 호출 없음, 한도 정보 없음, or 모름)", async () => {
    assert.ok(s.count("GET /api/student/usage") >= 1, "the usage route was read");
    const block = page.locator(".use").filter({ visible: true }).first();
    await block.waitFor();
    const text = await block.innerText();
    if (await page.getByRole("meter", { name: "오늘 사용량" }).count()) return;
    assert.match(text, /모름|확인 중|한도 정보 없음|유료 호출 없음/, text);
  });
  const region = page.getByRole("region", { name: "강의 노트", exact: true });
  const noteTitle = "합성 노트: 1주차 정리", noteBody = "합성 노트 본문입니다. 자료구조 1주차에서 배운 내용을 적었어요.";
  await must("course notes: a new note is saved through the gateway and reads back exactly", async () => {
    await region.scrollIntoViewIfNeeded();
    await Promise.all([reply(page, "/api/student/course-notes", x => x.request().postDataJSON()?.action === "list"),
      region.getByRole("combobox", { name: /^과목/ }).selectOption(courseId)]);
    await region.getByRole("button", { name: "새 노트" }).click();
    await region.getByLabel("노트 제목").fill(noteTitle);
    await region.getByLabel("노트 본문").fill(noteBody);
    const [created] = await Promise.all([reply(page, "/api/student/course-notes", x => x.request().postDataJSON()?.action === "create"),
      region.getByRole("button", { name: "노트 저장" }).click()]);
    assert.equal(created.status(), 200);
    const note = (await created.json()).note;
    assert.equal(note.body, noteBody);
    await region.getByRole("status").filter({ hasText: "노트를 저장했어요." }).waitFor();
    const [read] = await Promise.all([reply(page, "/api/student/course-notes", x => x.request().postDataJSON()?.action === "read"),
      region.getByRole("button", { name: noteTitle }).click()]);
    const again = (await read.json()).note;
    assert.deepEqual([again.noteId, again.revisionId, again.body], [note.noteId, note.revisionId, noteBody]);
  });
  await snap(page, "course-notes");
  await target("#1035", "settings: the student can register and check their own AI key (/api/student/ai-key)", async () => {
    assert.ok(s.count("GET /api/student/ai-key") + s.count("POST /api/student/ai-key") > 0, "no live UI calls /api/student/ai-key");
  });
  await target("#1036 GW06.2", "settings: Google Workspace (Drive/Gmail/Calendar) can be connected and its proof read back", async () => {
    assert.ok([...s.counts.keys()].some(k => k.includes("/api/student/workspace")), "no live UI calls /api/student/workspace");
  });
}

/** In 원문 보기 after the first draft: the refinement (PD01, #1003; UI #1037) is its own paid click; the first draft stays
 *  and nothing is submitted. */
export async function refineTarget({ must, s, dialog, reply }) {
  await must("assignment draft: a refinement can be requested beside the first draft (never submitted) (#1037)", async () => {
    const section = dialog.getByRole("region", { name: "과제 초안" });
    const before = s.state.generations;
    const [r] = await Promise.all([reply(dialog.page(), "/api/student/assignment-drafts/refine"),
      section.getByRole("button", { name: "이 초안을 내 모델에 한 번 더 보내 다듬기" }).click()]);
    assert.equal(r.status(), 200);
    await section.getByText("다듬은 초안 · 검토 전 · 제출은 직접 해요", { exact: true }).waitFor();
    assert.equal(s.state.generations, before + 1, "one generation for the refinement");
    assert.equal(await section.getByRole("button", { name: "내 강의 노트로 저장", exact: true }).count(), 1, "the first draft stays savable");
    assert.deepEqual(s.blocked, [], "no submit or outside request");
  });
}

/** The recording → textbook mapping waits on the owner decision about student-uploaded materials. */
export async function textbookTarget({ target, page }) {
  await target("#832", "recording: a lecture transcript maps 1:1 to its textbook pages (F4)", async () => {
    assert.match(await page.locator("body").innerText(), /교재 (쪽|페이지)/, "no transcript ↔ textbook mapping is shown");
  });
}
