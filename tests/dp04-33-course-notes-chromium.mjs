// DP04.33: a course note edited in two tabs or devices, in two Chromium contexts sharing one synthetic note store behind
// the DP04.8 helper. The store follows packages/vault/src/course-notes.ts: a save names the revision it started from
// (expectedRevisionId) and a stale one is refused with 409 revision_conflict. Build first (node apps/web/build.mjs), then:
//   node --import tsx tests/dp04-33-course-notes-chromium.mjs        (synthetic data only, 1440 and 390)
// The refused tab keeps what the student wrote and offers 새 노트로 저장; the other tab's save is never overwritten.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://dp04-33-course-notes.invalid";
const hex = (...parts) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
const CONTEXT = hex("context");
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const results = [];
const check = async (name, fn) => {
  try { await fn(); results.push([name, true]); console.log("PASS " + name); }
  catch (e) { results.push([name, false]); console.log("FAIL " + name + " — " + String(e.message).split("\n")[0].slice(0, 220)); }
};

function store() {
  const notes = new Map(); // noteId → note
  const first = { noteId: hex("note-1"), revisionId: hex("rev", 1), title: "합성 노트", body: "처음 본문" };
  let seeded = false, n = 1;
  return {
    notes,
    api(method, path, body) {
      if (path !== "/api/student/course-notes") return undefined;
      if (!seeded && body?.courseId) { notes.set(first.noteId, { ...first, courseId: body.courseId }); seeded = true; }
      const all = [...notes.values()].filter(x => x.courseId === body?.courseId);
      if (body?.action === "list") return [200, { context: CONTEXT, cursor: null, notes: all.map(({ noteId, title, revisionId }) => ({ noteId, title, revisionId })) }];
      if (body?.action === "read") { const note = notes.get(body.noteId); return note ? [200, { note }] : [404, {}]; }
      if (body?.action === "save") {
        const note = notes.get(body.noteId);
        if (!note) return [404, {}];
        if (note.revisionId !== body.expectedRevisionId) return [409, { code: "revision_conflict" }];
        n++; const next = { ...note, revisionId: hex("rev", n), title: body.title, body: body.body };
        notes.set(note.noteId, next); return [200, { note: next }];
      }
      if (body?.action === "create") {
        n++; const note = { courseId: body.courseId, noteId: hex("note", n), revisionId: hex("rev", n), title: body.title, body: body.body };
        notes.set(note.noteId, note); return [200, { note }];
      }
      return undefined;
    },
  };
}
async function tab(width, shared) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
  await mountLiveApp(context, { html, origin, answer: (m, p, b) => shared.api(m, p, b) });
  const page = await context.newPage(); page.setDefaultTimeout(8000);
  await page.goto(origin + "/?onboarding=0#settings");
  const box = page.getByRole("region", { name: "강의 노트", exact: true });
  await box.getByRole("combobox", { name: "과목" }).selectOption({ index: 1 });
  await box.getByRole("list", { name: "저장된 노트" }).getByRole("button", { name: "합성 노트" }).click();
  await box.getByLabel("노트 본문").waitFor();
  return { context, page, box, write: text => box.getByLabel("노트 본문").fill(text),
    save: name => box.getByRole("button", { name }).click() };
}

try {
  for (const width of [1440, 390]) {
    await check(`${width} course note saved in A, then in B from the old revision: B keeps its text and offers 새 노트로 저장`, async () => {
      const shared = store(), a = await tab(width, shared), b = await tab(width, shared);
      try {
        await a.write("A에서 고친 본문"); await a.save("노트 저장");
        await a.box.getByText("노트를 저장했어요.").waitFor();
        await b.write("B에서 고친 본문"); await b.save("노트 저장");
        await b.box.getByText(/다른 곳에서 노트를 수정했어요/).waitFor();
        assert.equal(await b.box.getByLabel("노트 본문").inputValue(), "B에서 고친 본문", "B's text is kept");
        const original = [...shared.notes.values()].find(x => x.title === "합성 노트" && x.noteId === hex("note-1"));
        assert.equal(original.body, "A에서 고친 본문", "A's save is not overwritten");
        await b.save("새 노트로 저장");
        await b.box.getByText("노트를 저장했어요.").waitFor();
        assert.equal(shared.notes.size, 2, "B's text became its own note");
        assert.equal(shared.notes.get(hex("note-1")).body, "A에서 고친 본문");
      } finally { await a.context.close(); await b.context.close(); }
    });
  }
} finally { await browser.close(); }

const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
