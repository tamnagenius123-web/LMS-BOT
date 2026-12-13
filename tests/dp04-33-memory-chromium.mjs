// DP04.33 slice 2: a memory edit raced by another tab or device, in two Chromium contexts sharing one synthetic memory
// store behind the DP04.8 helper. The store follows memory-broker.ts: an edit names the revision and content hash it
// started from, and a stale one is refused (409); a deleted memory leaves the list and an edit of it is refused (404).
// Build first (node apps/web/build.mjs), then: node --import tsx tests/dp04-33-memory-chromium.mjs (synthetic, 1440/390)
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://dp04-33-memory.invalid";
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const results = [];
const check = async (name, fn) => {
  try { await fn(); results.push([name, true]); console.log("PASS " + name); }
  catch (e) { results.push([name, false]); console.log("FAIL " + name + " — " + String(e.message).split("\n")[0].slice(0, 220)); }
};

/** One synthetic confirmed memory shared by every tab. */
function store() {
  let n = 1, memory = { operationId: "op-1", artifactId: "memory/test-1", revisionId: "r1", contentHash: "h1", state: "confirmed",
    statement: "합성 기억: 오전 수업을 선호해요", scope: { kind: "user" }, reason: null, expiresAt: null, evidence: [] };
  return {
    get memory() { return memory; },
    api(method, path, body) {
      if (path === "/memory/review") return [200, { items: memory ? [memory] : [], next: null, canManage: true,
        decisionPath: "/api/student/memory/decisions" }];
      if (path !== "/api/student/memory/decisions") return undefined;
      if (body?.action === "delete") { memory = null; return [200, { state: "deleted" }]; }
      if (!memory || body?.artifactId !== memory.artifactId) return [404, { ok: false }];
      if (body.revisionId !== memory.revisionId || body.contentHash !== memory.contentHash) return [409, { ok: false }];
      n++; memory = { ...memory, revisionId: "r" + n, contentHash: "h" + n, statement: body.statement };
      return [200, { state: body.action }];
    },
  };
}
async function tab(width, shared) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
  await mountLiveApp(context, { html, origin, answer: (m, p, b) => shared.api(m, p, b) });
  const page = await context.newPage(); page.setDefaultTimeout(8000);
  await page.goto(origin + "/?onboarding=0#settings");
  const box = page.getByRole("region", { name: "내 기억", exact: true });
  await box.locator("summary", { hasText: "내 기억" }).first().click();
  await box.getByText(shared.memory.statement).first().waitFor();
  return { context, page, box };
}
async function edit(t, text) {
  await t.box.locator("summary", { hasText: "저장한 문구 수정" }).click();
  await t.box.locator("textarea").first().fill(text);
  await t.box.getByRole("button", { name: "수정한 문구 저장" }).click();
}

try {
  for (const width of [1440, 390]) {
    await check(`${width} memory edited in A then in B from the old version: B keeps its text, shows A's, and can choose`, async () => {
      const shared = store(), a = await tab(width, shared), b = await tab(width, shared);
      try {
        await edit(a, "A에서 고친 문구");
        await a.box.getByText("수정한 문구를 기억에 저장했어요.").waitFor();
        await edit(b, "B에서 고친 문구");
        await b.box.getByText(/다른 곳에서 바뀌었어요/).waitFor();
        await b.box.getByText("A에서 고친 문구").first().waitFor();
        assert.equal(await b.box.locator("textarea").first().inputValue(), "B에서 고친 문구", "B's text is kept");
        assert.equal(shared.memory.statement, "A에서 고친 문구", "nothing overwritten silently");
        await b.box.getByRole("button", { name: "내 문구로 현재 기억 바꾸기" }).click();
        await b.box.getByText("수정한 문구를 기억에 저장했어요.").waitFor();
        assert.equal(shared.memory.statement, "B에서 고친 문구", "replaced only by the student's choice");
      } finally { await a.context.close(); await b.context.close(); }
    });
    await check(`${width} memory deleted in A while B edits it: B names the delete and keeps its text`, async () => {
      const shared = store(), a = await tab(width, shared), b = await tab(width, shared);
      try {
        await a.box.locator("summary", { hasText: "삭제 범위 선택" }).click();
        await a.box.getByRole("button", { name: "선택한 범위 삭제" }).click();
        await a.box.getByText(/기억을 삭제했어요/).waitFor();
        await edit(b, "B에서 고친 문구");
        await b.box.getByText(/다른 곳에서 삭제됐어요/).waitFor();
        assert.equal(await b.box.locator("textarea").first().inputValue(), "B에서 고친 문구");
        assert.equal(await b.box.getByRole("button", { name: "내 문구로 현재 기억 바꾸기" }).count(), 0);
        assert.equal(shared.memory, null, "the delete stands");
      } finally { await a.context.close(); await b.context.close(); }
    });
  }
} finally { await browser.close(); }

const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
