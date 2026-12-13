// DP04.33 slice 3: a notebook's source selection saved from two tabs or devices, in two Chromium contexts sharing one
// synthetic notebook store behind the DP04.8 helper. The store follows student-notebooks.ts: a select names the revision
// it started from (expectedRevisionId), and a stale one is refused (409). Build first (node apps/web/build.mjs), then:
//   node --import tsx tests/dp04-33-notebook-chromium.mjs        (synthetic data only, 1440 and 390)
// The refused tab keeps the student's ticks, says another place saved a different selection and how many sources it
// holds, and lets the student either save their own ticks over it (from the new revision) or load the other selection.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://dp04-33-notebook.invalid", BOOK = "test-notebook";
const SOURCES = ["합성 자료 가", "합성 자료 나", "합성 자료 다"].map((title, i) => ({ artifactId: `test-source-${i + 1}`, revisionId: "1".repeat(16) + i, title }));
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const results = [];
const check = async (name, fn) => {
  try { await fn(); results.push([name, true]); console.log("PASS " + name); }
  catch (e) { results.push([name, false]); console.log("FAIL " + name + " — " + String(e.message).split("\n")[0].slice(0, 220)); }
};

function store() {
  let n = 0, set = null; // { revisionId, sources }
  return {
    get set() { return set; },
    api(method, path, body) {
      if (path !== "/api/student/notebooks") return undefined;
      if (body?.action === "list-notebooks") return [200, { notebooks: [BOOK], cursor: null }];
      if (body?.action === "list-sources") return [200, { sources: SOURCES, cursor: null }];
      if (body?.action === "read") return set ? [200, { sourceSet: { notebookId: BOOK, ...set } }] : [404, {}];
      if (body?.action === "select") {
        if ((set?.revisionId ?? null) !== body.expectedRevisionId) return [409, {}];
        n++; set = { revisionId: "test-rev-" + n, sources: body.sources.map(({ artifactId, revisionId }) => ({ artifactId, revisionId })) };
        return [200, { sourceSet: { notebookId: BOOK, ...set } }];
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
  const box = page.locator("details", { has: page.locator("summary", { hasText: "노트북 자료 선택" }) });
  await box.locator("summary").first().click();
  await box.getByLabel("노트북 ID").fill(BOOK);
  await box.getByRole("button", { name: "노트북 열기" }).click();
  await box.getByText(SOURCES[0].title).waitFor();
  const tick = async titles => { for (const s of SOURCES) await box.getByRole("checkbox", { name: new RegExp(s.title) }).setChecked(titles.includes(s.title)); };
  const ticked = async () => { const out = []; for (const s of SOURCES) if (await box.getByRole("checkbox", { name: new RegExp(s.title) }).isChecked()) out.push(s.title); return out; };
  return { context, page, box, tick, ticked, save: () => box.getByRole("button", { name: "선택 저장" }).click() };
}

try {
  for (const width of [1440, 390]) {
    await check(`${width} notebook selection saved in A, then in B from the old revision: B keeps its ticks and chooses`, async () => {
      const shared = store(), a = await tab(width, shared), b = await tab(width, shared);
      try {
        await a.tick([SOURCES[0].title]); await a.save();
        await a.box.getByText("자료 선택을 저장했어요.").waitFor();
        await b.tick([SOURCES[1].title, SOURCES[2].title]); await b.save();
        await b.box.getByText(/다른 곳에서 이 노트북의 자료 선택이 바뀌었어요/).waitFor();
        assert.deepEqual(await b.ticked(), [SOURCES[1].title, SOURCES[2].title], "B's ticks are kept");
        assert.deepEqual(shared.set.sources.map(s => s.artifactId), [SOURCES[0].artifactId], "nothing overwritten silently");
        assert.equal(await b.box.getByRole("checkbox", { name: new RegExp(SOURCES[0].title) }).isEnabled(), true, "the ticks can still be changed");
        await b.save(); // the student chose their own ticks: a save from the new revision
        await b.box.getByText("자료 선택을 저장했어요.").waitFor();
        assert.deepEqual(shared.set.sources.map(s => s.artifactId), [SOURCES[1].artifactId, SOURCES[2].artifactId]);
      } finally { await a.context.close(); await b.context.close(); }
    });
    await check(`${width} notebook conflict: B can load the selection saved elsewhere instead`, async () => {
      const shared = store(), a = await tab(width, shared), b = await tab(width, shared);
      try {
        await a.tick([SOURCES[0].title]); await a.save();
        await a.box.getByText("자료 선택을 저장했어요.").waitFor();
        await b.tick([SOURCES[2].title]); await b.save();
        await b.box.getByRole("button", { name: "다른 곳에서 저장한 선택 불러오기" }).click();
        assert.deepEqual(await b.ticked(), [SOURCES[0].title]);
        assert.deepEqual(shared.set.sources.map(s => s.artifactId), [SOURCES[0].artifactId], "loading changes nothing stored");
      } finally { await a.context.close(); await b.context.close(); }
    });
  }
} finally { await browser.close(); }

const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
