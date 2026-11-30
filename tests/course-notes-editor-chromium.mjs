// Explicit mobile editor regression: NODE_PATH=<playwright modules> LMS_CHROMIUM_BIN=<Chromium> node tests/course-notes-editor-chromium.mjs
// Isolated mountCourseNotes consumer and synthetic HTTP replies; no account, gateway, or external service.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "../apps/web/node_modules/esbuild/lib/main.js";

const { chromium } = createRequire(import.meta.url)("playwright");
const origin = "https://course-notes.invalid";
const courses = [{ id: "course-a", name: "합성 과목 A", schedule: null, room: null },
  { id: "course-b", name: "합성 과목 B", schedule: null, room: null }];
let contextId = "a".repeat(64);
const saved = { courseId: "course-a", noteId: "b".repeat(64), revisionId: "c".repeat(64), title: "기존 노트", body: "기존 저장 본문" };
const bundle = await build({ stdin: {
  contents: `import { mountCourseNotes } from './apps/web/src/course-notes.ts';
    window.setNoteCourses = mountCourseNotes(document.querySelector('section'));
    window.setNoteCourses(${JSON.stringify(courses)});`,
  resolveDir: fileURLToPath(new URL("../", import.meta.url)), loader: "ts",
}, bundle: true, platform: "browser", format: "esm", write: false });
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true,
    isMobile: true, serviceWorkers: "block" });
  const requests = [];
  let notes = new Map([[saved.noteId, { ...saved }]]), failNext = 0, serial = 0, held;
  const hash = () => createHash("sha256").update(String(++serial)).digest("hex");
  const hold = action => {
    const received = Promise.withResolvers(), release = Promise.withResolvers();
    held = { action, received, release };
    return { received: received.promise, release: release.resolve };
  };
  await ctx.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    assert.equal(url.origin, origin, "Browser must remain inside the synthetic origin");
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html; charset=utf-8", body:
      '<!doctype html><html lang="ko"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><section></section><script type="module" src="/fixture.js"></script></body></html>' });
    if (url.pathname === "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: bundle.outputFiles[0].text });
    assert.equal(url.pathname, "/api/student/course-notes");
    const input = req.postDataJSON(); requests.push(input);
    if (failNext) {
      const status = failNext; failNext = 0;
      return route.fulfill({ status, json: { error: "synthetic refusal" } });
    }
    let json;
    if (input.action === "list") json = { context: contextId, cursor: null,
      notes: [...notes.values()].filter(note => note.courseId === input.courseId)
        .map(({ noteId, revisionId, title }) => ({ noteId, revisionId, title })) };
    else if (input.action === "read") json = { note: notes.get(input.noteId) };
    else {
      assert.ok(input.action === "create" || input.action === "save");
      if (input.action === "save") assert.equal(input.expectedRevisionId, notes.get(input.noteId).revisionId);
      const note = { courseId: input.courseId, noteId: input.noteId ?? hash(), revisionId: hash(), title: input.title, body: input.body };
      notes.set(note.noteId, note); json = { note };
    }
    if (held?.action === input.action) {
      const gate = held; held = undefined; gate.received.resolve(); await gate.release.promise;
    }
    return route.fulfill({ json });
  });
  const page = await ctx.newPage(); page.setDefaultTimeout(5_000);
  // Keep locating the underlying editor when lifecycle privacy hides its region.
  const region = page.locator('section[aria-label="강의 노트"]');
  const course = region.getByRole("combobox", { name: /^과목/ });
  const title = region.getByLabel("노트 제목", { exact: true });
  const body = region.getByLabel("노트 본문", { exact: true });
  const fresh = region.getByRole("button", { name: "새 노트", exact: true });
  const save = region.getByRole("button", { name: "노트 저장", exact: true });
  const guard = region.getByRole("group", { name: "저장하지 않은 변경사항", exact: true });
  const keep = guard.getByRole("button", { name: "계속 편집", exact: true });
  const discard = guard.getByRole("button", { name: "변경사항 버리기", exact: true });
  const draft = { title: "모바일 미저장 제목", body: "미저장 본문\n  두 번째 줄 📝" };
  async function reset() {
    await page.evaluate(() => window.setNoteCourses?.([], "account")).catch(() => {});
    notes = new Map([[saved.noteId, { ...saved }]]); failNext = 0; contextId = "a".repeat(64);
    await page.goto(origin);
    await course.selectOption("course-a");
    await fresh.waitFor();
  }
  async function openDraft() {
    await reset(); await fresh.tap();
    await title.fill(draft.title); await body.fill(draft.body);
  }
  const response = action => page.waitForResponse(r => new URL(r.url()).pathname === "/api/student/course-notes"
    && r.request().postDataJSON().action === action);
  const setCourses = (rows, state = "ready") => page.evaluate(({ rows, state }) => window.setNoteCourses(rows, state), { rows, state });
  const savedStatus = () => region.getByRole("status").filter({ hasText: "노트를 저장했어요." }).waitFor();
  async function assertDraft() {
    assert.equal(await title.inputValue(), draft.title);
    assert.equal(await body.inputValue(), draft.body);
    assert.equal(await course.inputValue(), "course-a");
  }
  async function assertMobilePrompt() {
    await guard.waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
    for (const button of [keep, discard]) {
      const box = await button.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 390, "Prompt actions must fit the mobile viewport");
    }
  }
  const checked = [];
  for (const action of ["새 노트", "저장된 노트", "과목 변경"]) {
    await openDraft();
    const navigate = () => action === "새 노트" ? fresh.tap() : action === "저장된 노트"
      ? region.getByRole("button", { name: saved.title, exact: true }).tap() : course.selectOption("course-b");
    const before = requests.length;
    await navigate(); await assertMobilePrompt(); await assertDraft();
    assert.equal(requests.length, before, "Pending navigation must not send a request");
    await keep.tap(); await guard.waitFor({ state: "hidden" }); await assertDraft();
    assert.equal(await page.evaluate(() => !document.activeElement.closest("[hidden]")), true);
    await navigate(); await guard.waitFor(); await discard.tap();
    if (action === "저장된 노트") {
      await page.waitForFunction(expected => document.querySelector("textarea").value === expected, saved.body);
      assert.equal(await title.inputValue(), saved.title);
    } else if (action === "과목 변경") {
      await region.getByRole("status").filter({ hasText: "아직 이 과목에 저장한 노트" }).waitFor();
      assert.equal(await course.inputValue(), "course-b");
      assert.equal(await body.isVisible(), false);
      assert.equal(await body.inputValue(), "");
    } else {
      assert.equal(await body.inputValue(), ""); assert.equal(await title.inputValue(), "");
      assert.equal(await body.isVisible(), true);
    }
    await guard.waitFor({ state: "hidden" }); checked.push(`${action}: continue/discard`);
  }

  // Save while a navigation decision is pending stays on the saved editor.
  await openDraft(); await fresh.tap(); await guard.waitFor();
  const created = response("create"); await save.tap();
  const createdNote = (await (await created).json()).note;
  await savedStatus(); await guard.waitFor({ state: "hidden" }); await assertDraft();
  await body.fill("기존 노트 수정 본문"); await course.selectOption("course-b"); await guard.waitFor();
  const updated = response("save"); await save.tap();
  const update = await updated;
  assert.equal(update.request().postDataJSON().noteId, createdNote.noteId);
  assert.equal(update.request().postDataJSON().expectedRevisionId, createdNote.revisionId);
  await savedStatus(); await guard.waitFor({ state: "hidden" });
  assert.equal(await course.inputValue(), "course-a");
  assert.equal(await body.inputValue(), "기존 노트 수정 본문");
  assert.equal(notes.get(createdNote.noteId).body, "기존 노트 수정 본문");
  checked.push("create/save while pending");

  for (const action of ["create", "save"]) {
    await openDraft();
    if (action === "save") {
      const created = response("create"); await save.tap(); await created; await savedStatus();
      await body.fill(draft.body + " retry");
    }
    failNext = 503;
    const failed = response(action); await save.tap();
    const first = (await failed).request().postDataJSON();
    await region.getByRole("status").filter({ hasText: "다시 시도해 주세요" }).waitFor();
    await fresh.tap(); await guard.waitFor(); await keep.tap();
    const retried = response(action); await save.tap();
    const second = (await retried).request().postDataJSON();
    assert.deepEqual(second, first, "Unchanged retry must preserve requestId, revision and content");
    await savedStatus(); checked.push(`${action} retry identity`);
  }

  // Lifecycle hiding can park the draft, but never an unconfirmed navigation.
  for (const state of ["hidden", "loading"]) {
    await openDraft(); await course.selectOption("course-b"); await guard.waitFor();
    await setCourses([], state); assert.equal(await body.inputValue(), "");
    await setCourses(courses);
    await region.getByRole("status").filter({ hasText: "저장하지 않은 초안을 다시 열었어요" }).waitFor();
    await assertDraft(); await guard.waitFor({ state: "hidden" });
    checked.push(`${state}: draft only restored`);
  }
  for (const state of ["hidden", "loading"]) {
    await openDraft(); await setCourses([], state);
    failNext = 503;
    const failedList = response("list"); await setCourses(courses);
    assert.equal((await failedList).status(), 503);
    await region.getByRole("status").filter({ hasText: "다시 시도해 주세요" }).waitFor();
    const before = requests.length;
    await course.selectOption("course-b"); await assertMobilePrompt();
    assert.equal(await course.inputValue(), "course-a");
    assert.equal(await body.inputValue(), "");
    assert.equal(requests.length, before, "A parked draft must guard course changes without dispatching the target");
    const recovered = response("list"); await keep.tap();
    const recovery = await recovered;
    assert.equal(recovery.request().postDataJSON().courseId, "course-a");
    assert.equal(recovery.request().postDataJSON().context, contextId);
    assert.equal((await recovery.json()).context, contextId);
    await region.getByRole("status").filter({ hasText: "저장하지 않은 초안을 다시 열었어요" }).waitFor();
    await assertDraft(); await guard.waitFor({ state: "hidden" });
    assert.ok(requests.slice(before).every(request => request.courseId === "course-a"));
    checked.push(`${state}: list503 parked draft recovery`);
  }
  await openDraft(); await fresh.tap(); await guard.waitFor(); await setCourses([], "hidden");
  contextId = "d".repeat(64); await setCourses(courses);
  await page.waitForFunction(() => document.querySelector("select").options.length === 1);
  assert.equal(await body.inputValue(), ""); await guard.waitFor({ state: "hidden" });
  checked.push("changed context never restores draft");

  await openDraft(); await fresh.tap(); await guard.waitFor(); await setCourses([], "account");
  assert.equal(await title.inputValue(), ""); assert.equal(await body.inputValue(), "");
  await setCourses(courses); await course.selectOption("course-a"); await fresh.waitFor();
  assert.equal(await body.isVisible(), false); await guard.waitFor({ state: "hidden" });
  checked.push("account clears pending and draft");
  await openDraft(); await fresh.tap(); await guard.waitFor(); failNext = 403;
  const denied = response("create"); await save.tap(); assert.equal((await denied).status(), 403);
  await region.getByRole("status").filter({ hasText: "계정이나 자료가 변경됐어요" }).waitFor();
  await setCourses(courses); await course.selectOption("course-a"); await fresh.waitFor();
  assert.equal(await title.inputValue(), ""); assert.equal(await body.inputValue(), "");
  await guard.waitFor({ state: "hidden" }); checked.push("permission refusal never restores draft");

  for (const action of ["read", "create"]) {
    if (action === "read") await reset(); else await openDraft();
    const gate = hold(action), late = response(action);
    if (action === "read") await region.getByRole("button", { name: saved.title, exact: true }).tap();
    else await save.tap();
    await gate.received;
    await setCourses([], "account"); await setCourses(courses); await course.selectOption("course-b");
    await fresh.waitFor(); await fresh.tap(); await title.fill("다른 계정 초안"); await body.fill("늦은 응답으로 바뀌면 안 됨");
    gate.release(); await late;
    // A completed round trip yields to the stale fetch continuation before asserting the new editor.
    await page.evaluate(() => fetch("/api/student/course-notes", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "list", courseId: "course-b", requestId: crypto.randomUUID() }) }));
    assert.equal(await title.inputValue(), "다른 계정 초안"); assert.equal(await body.inputValue(), "늦은 응답으로 바뀌면 안 됨");
    assert.equal(await course.inputValue(), "course-b"); checked.push(`late ${action} isolated`);
  }
  console.log(`PASS mobile editor 390×844 touch: ${checked.length} scenarios — ${checked.join("; ")}`);
} finally { await browser.close(); }
