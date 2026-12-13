// DP04.33: two tabs or devices on one synthetic account must never lose or hide an edit silently. Two Chromium contexts
// share one synthetic store behind the DP04.8 helper (tests/live-failure-injection.mjs); the store follows the vault's
// rules (packages/vault/src/course-notes.ts: a create is keyed by its request id, a save needs the revision it started
// from, anything else is a 409 conflict). Build first (node apps/web/build.mjs), then:
//   node --import tsx tests/dp04-33-concurrent-writes-chromium.mjs        (synthetic data only, 1440 and 390)
//
// Assignment draft → course note: one tab saves the draft as a note, the note is then edited elsewhere, and the other
// tab saves the same draft. The gateway refuses (409); the second tab must say what happened, keep the draft on screen
// and point at the saved note, never close the draft without a word.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { ORIGINALS, LONG_TITLE } from "../apps/web/scripts/check-scenarios.mjs";
import { mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://dp04-33-concurrent.invalid", A2 = "test-assignment-a2";
const BODY = ORIGINALS[A2].body, QUOTE = "9월 22일 22:15까지 제출", start = BODY.indexOf(QUOTE);
const HASH = "d".repeat(64), TITLE = "테스트 과제 초안", DRAFT_BODY = "테스트 초안입니다. 보고서는 9월 22일 22:15까지 제출해요.";
const DRAFT = { draft: { artifactId: "assignment-draft/" + HASH, revisionId: "e".repeat(64) }, draftHash: HASH, title: TITLE,
  body: DRAFT_BODY, evidence: [{ start, end: start + QUOTE.length, text: QUOTE, sourceRef: { artifactId: A2, revisionId: "1" } }] };
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const results = [];
const check = async (name, fn) => {
  if (ONLY && !ONLY.test(name)) return;
  try { await fn(); results.push([name, true]); console.log("PASS " + name); }
  catch (e) { results.push([name, false]); console.log("FAIL " + name + " — " + String(e.message).split("\n")[0].slice(0, 220)); }
};
const rev = (...parts) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");

/** The account's notes, shared by every tab: noteId → { revisionId, title, body }. */
function store() {
  const notes = new Map();
  return {
    notes,
    /** The assignment-draft save: a create keyed by the draft (the vault's "assignment-draft\0<hash>" request id). It
     *  replays the same note while unchanged; once the note was edited elsewhere the create conflicts (NoteConflict). */
    saveDraft(courseId) {
      const noteId = rev("note", courseId, "assignment-draft", HASH), revisionId = rev(noteId, null, TITLE, DRAFT_BODY);
      const current = notes.get(noteId);
      if (current && current.revisionId !== revisionId) return [409, { code: "revision_conflict" }];
      notes.set(noteId, { revisionId, title: TITLE, body: DRAFT_BODY });
      return [200, { note: { courseId, noteId, revisionId, title: TITLE, body: DRAFT_BODY } }];
    },
    /** Another device edits the note (as course-notes' save would, from its revision). */
    editElsewhere(body) {
      const [noteId, note] = [...notes][0];
      notes.set(noteId, { ...note, revisionId: rev(noteId, note.revisionId, note.title, body), body });
    },
  };
}

async function tab(width, shared) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
  await mountLiveApp(context, { html, origin, answer: (method, path, body) => {
    if (path === "/api/student/assignment-drafts") return [200, DRAFT];
    if (path === "/api/student/assignment-drafts/confirm") return shared.saveDraft(body?.courseId);
    return undefined;
  } });
  const page = await context.newPage(); page.setDefaultTimeout(8000);
  await page.goto(origin + "/?onboarding=0#today");
  await page.getByRole("region", { name: "새로 온 것", exact: true }).locator("article").filter({ hasText: LONG_TITLE })
    .getByRole("button", { name: "본문 열기", exact: true }).click();
  const section = page.getByRole("dialog", { name: "원문 보기", exact: true }).getByRole("region", { name: "과제 초안" });
  await section.getByRole("button", { name: "과제 원문을 내 모델에 보내 초안 만들기" }).click();
  await section.getByText(DRAFT_BODY).first().waitFor();
  return { context, page, section, save: () => section.getByRole("button", { name: /노트로 저장/ }).first().click() };
}

try {
  for (const width of [1440, 390]) {
    await check(`${width} assignment draft saved in A, note edited elsewhere, saved again in B: B names it and keeps the draft`, async () => {
      const shared = store();
      const a = await tab(width, shared), b = await tab(width, shared);
      try {
        await a.save();
        await a.section.getByText("내 강의 노트에 저장했어요.").waitFor();
        shared.editElsewhere("다른 기기에서 고친 노트 본문");
        await b.save();
        await b.section.getByText(/이미 내 강의 노트로 저장됐고.*바뀐 노트를 덮어쓰지 않았어요/).waitFor();
        assert.equal(await b.section.getByRole("button", { name: /노트로 저장/ }).first().isDisabled(), true, "the conflicting save is not offered again");
        assert.ok(await b.section.getByText(DRAFT_BODY).first().isVisible(), "the draft stays on screen");
        assert.equal([...shared.notes.values()][0].body, "다른 기기에서 고친 노트 본문", "the other device's edit is not overwritten");
      } finally { await a.context.close(); await b.context.close(); }
    });
    await check(`${width} assignment draft saved in both tabs with no edit between: both say saved, one note`, async () => {
      const shared = store();
      const a = await tab(width, shared), b = await tab(width, shared);
      try {
        await a.save(); await a.section.getByText("내 강의 노트에 저장했어요.").waitFor();
        await b.save(); await b.section.getByText("내 강의 노트에 저장했어요.").waitFor();
        assert.equal(shared.notes.size, 1);
      } finally { await a.context.close(); await b.context.close(); }
    });
  }
} finally { await browser.close(); }

const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
