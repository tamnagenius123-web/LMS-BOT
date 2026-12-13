// DP04.16: option C live palette search and cited answers, proved in Chromium at 1440 and 390 on synthetic fixtures.
// The palette's free query searches the student's own notices and assignments through POST /api/student/course-search,
// opens a result's original through /api/student/source-detail and asks a cited question through the notebook ask path.
// Build first (node apps/web/build.mjs), then: node --import tsx tests/c-palette-search-chromium.mjs
//
// Each width checks:
//   pick      with no notebook selected, the palette says how to get one instead of searching nothing
//   search    after the student opens a notebook in 설정, ↵ on the search row lists results with title and excerpt, and
//             the status names the mode the server used (단어 검색 here; never 의미 검색 for a lexical answer)
//   combobox  the input keeps role=combobox and aria-activedescendant follows ↑/↓ onto the result options
//   source    ↵ on a result opens its original (heading = the source title) inside the palette
//   ask       the ask row returns a cited answer with its citations; a passages-only fallback says it is a fallback
//   narrow    a page that needs the selection narrowed says so
//   once      (U69) while an answer is pending the ask row reads 답변 만드는 중 and is disabled; repeated ↵ sends one ask
//   long      (U69) the query is capped at the gateway's 512 characters and the palette says so; a search goes through
//   keyboard  (U71) keyboard only: ⌘K from a toolbar button, ↵ search, ↓ to the ask row, ↵, then Tab reaches each answer
//             citation (generated chips and the fallback's 인용 원문 열기) and wraps back to the input, Shift+Tab goes back,
//             ↵ opens the cited original, and Esc closes the palette with focus back on the opener
//   failures  401 / 403 / 409 / 503 / timeout / offline each end in an honest Korean sentence, with no loading
//             sentence left, no raw body, key or tenant id on the page
//   refused   (U70) a refused original clears its pane: 404 names that one source and keeps the other hits (which
//             still open), 401 shows the shared expired block with the hits kept, 403 says 권한, and only 409 says
//             the notebook selection changed; focus stays in the palette so Esc still closes it
// Synthetic data only (test-* ids); nothing leaves the page's origin; no paid call.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { LOADING, leaked, mountLiveApp } from "./live-failure-injection.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://palette-search.invalid", NOW = new Date("2026-09-15T01:17:00Z");
const NOTEBOOK = "test-notebook-1", REVISION = "test-rev-1";
const source = id => ({ artifactId: `raw-item/test-course/${id}`, revisionId: `test-r-${id}` });
const ref = id => ({ tenantId: "test-tenant", ...source(id), anchor: { kind: "span", start: 0, end: 14 } });
const BODIES = { n1: "중간고사 범위는 3주차부터 7주차까지입니다.", a2: "과제 2는 10주차 일요일 자정까지 제출합니다." };
const TITLES = { n1: "[공지] 중간고사 범위 안내", a2: "[과제] 과제 2 회귀분석" };
const lexicalReply = () => [200, { mode: "lexical", matches: ["n1", "a2"].map(id => ({ ref: ref(id), title: TITLES[id], excerpt: BODIES[id] })),
  pagination: { page: 0, pageCount: 1 } }];
let searchReply = lexicalReply;
const cited = id => ({ evidence: ref(id), quote: BODIES[id].slice(0, 14), stale: false });
const fallbackReply = () => [200, { status: "passages_only", reason: "no_route", passages: [cited("n1")] }];
const generatedReply = () => [200, { status: "generated", passages: [cited("n1"), cited("a2")], answer: { dropped: 0, model: "test-model",
  sentences: [{ text: "중간고사는 3주차부터 7주차까지예요.", citations: [cited("n1")] }, { text: "과제 2는 10주차 일요일까지예요.", citations: [cited("a2")] }] } }];
let askReply = fallbackReply;
let detailRefusal = null; // { id, status }: the source-detail route refuses that one original

function answer(method, path, body) {
  if (path === "/api/student/notebooks") {
    if (body?.action === "read") return [200, { sourceSet: { notebookId: NOTEBOOK, revisionId: REVISION, sources: [source("n1"), source("a2")] } }];
    if (body?.action === "list-sources") return [200, { sources: ["n1", "a2"].map(id => ({ ...source(id), title: TITLES[id] })), cursor: null }];
    if (body?.action === "list-notebooks") return [200, { notebooks: [NOTEBOOK], cursor: null }];
    if (body?.action === "list-notes") return [200, { noteIds: [], cursor: null }];
    if (body?.action === "ask") return askReply();
  }
  if (path === "/api/student/course-search") return searchReply(body);
  if (path === "/api/student/source-detail") {
    if (detailRefusal && body?.source?.artifactId === source(detailRefusal.id).artifactId) return [detailRefusal.status, { detail: "LEAK-app:tenant-9f2" }];
    const id = Object.keys(TITLES).find(k => source(k).artifactId === body?.source?.artifactId) ?? "n1";
    return [200, { notebookId: NOTEBOOK, sourceSetRevisionId: REVISION, source: source(id), title: TITLES[id], body: BODIES[id],
      kind: id.startsWith("n") ? "notice" : "assignment", sourceUrl: null, observedAt: "2026-09-14T09:00:00Z", dates: [] }];
  }
  return undefined;
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
const rows = [];
const check = (name, ok, detail = "") => { rows.push({ name, ok }); if (!ok) console.log(`FAIL ${name}${detail ? "  — " + detail : ""}`); };

async function page(width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block", locale: "ko-KR" });
  const net = await mountLiveApp(context, { html, origin, answer });
  const p = await context.newPage();
  await p.clock.setFixedTime(NOW);
  await p.goto(`${origin}/?onboarding=0#today`);
  await p.waitForTimeout(1200);
  return { context, net, p };
}
const palette = async (p, q) => {
  await p.keyboard.press("Control+k");
  await p.locator("#c-cmdk-q").fill(q);
  await p.waitForTimeout(150);
};
// The status line is the palette's one persistent live region, outside the listbox (a listbox owns options only).
const listText = p => p.evaluate(() => ["#c-cmdk-status", "#c-cmdk-list"].map(s => document.querySelector(s)?.innerText ?? "").join("\n"));
const outText = p => p.evaluate(() => document.querySelector("#c-cmdk-out")?.innerText ?? "");
// The palette's own loading sentences, on top of DP04.8's: each must clear once the request answers or times out.
const BUSY = new RegExp(LOADING.source + "|찾는 중");
const settle = async p => { for (let i = 0; i < 80 && BUSY.test(await p.locator("#c-cmdk").innerText()); i++) await p.waitForTimeout(200); };
async function selectNotebook(p) {
  await p.goto(`${origin}/?onboarding=0#settings`);
  await p.waitForTimeout(800);
  await p.getByText("노트북 자료 선택").first().click();
  await p.getByLabel("노트북 ID").fill(NOTEBOOK);
  await p.getByRole("button", { name: "노트북 열기" }).click();
  await p.waitForTimeout(500);
}

for (const width of [1440, 390]) {
  searchReply = lexicalReply;
  const { context, net, p } = await page(width);
  try {
    await palette(p, "범위");
    check(`pick-${width}`, /노트북을 먼저 고르면/.test(await listText(p)), await listText(p));
    await p.keyboard.press("Escape");

    await selectNotebook(p);
    await palette(p, "범위");
    const searchRow = p.getByRole("option", { name: /‘범위’ 공지·과제에서 찾기/ });
    check(`search-row-${width}`, await searchRow.count() === 1);
    if (await searchRow.count() !== 1) continue;
    await searchRow.click();
    await settle(p);
    const text = await listText(p);
    check(`search-${width}`, /단어 검색 결과 2건/.test(text) && text.includes(TITLES.n1) && text.includes(BODIES.a2), text);
    check(`mode-honest-${width}`, !/의미 검색/.test(text));
    const input = p.locator("#c-cmdk-q");
    check(`combobox-${width}`, await input.getAttribute("role") === "combobox" && !!(await input.getAttribute("aria-controls")));
    await p.keyboard.press("ArrowDown");
    const active = await input.getAttribute("aria-activedescendant");
    check(`activedescendant-${width}`, !!active && /중간고사|과제/.test(await p.locator(`#${active}`).innerText()));
    await p.getByRole("option", { name: new RegExp(TITLES.n1.replace(/[[\]]/g, "\\$&")) }).click();
    await p.waitForTimeout(400);
    check(`source-${width}`, (await p.locator("#c-cmdk").innerText()).includes(BODIES.n1));
    // Esc from inside the opened original closes the palette (focus is on the original's heading, not the input).
    await p.keyboard.press("Escape"); await p.waitForTimeout(300);
    check(`esc-from-source-${width}`, await p.locator("#c-cmdk").isHidden());

    for (const [kind, reply] of [["fallback", fallbackReply], ["generated", generatedReply]]) {
      askReply = reply;
      await palette(p, "범위");
      await p.getByRole("option", { name: /공지·과제에서 찾기/ }).click(); await settle(p);
      await p.getByRole("option", { name: /인용 답변/ }).click(); await settle(p);
      const asked = await outText(p);
      if (kind === "fallback") check(`ask-fallback-${width}`, asked.includes("답변을 생성할 모델 연결이 없어요.") && asked.includes(BODIES.n1.slice(0, 14)), asked);
      else check(`ask-generated-${width}`, asked.includes("중간고사는 3주차부터 7주차까지예요.") && !/가져오지 못했어요/.test(asked), asked);
      const opener = kind === "fallback" ? p.getByRole("button", { name: "인용 원문 열기" }) : p.getByRole("button", { name: "근거 2 원문 열기" });
      if (await opener.count() < 1) { check(`ask-${kind}-source-${width}`, false, "no citation button: " + asked); await p.keyboard.press("Escape"); continue; }
      await opener.first().click(); await p.waitForTimeout(400);
      const want = kind === "fallback" ? BODIES.n1 : BODIES.a2;
      check(`ask-${kind}-source-${width}`, (await p.locator("#c-cmdk-detail").innerText()).includes(want));
      await p.keyboard.press("Escape"); await p.waitForTimeout(300);
    }
    // U71: the answer's citations are reachable by keyboard only, and Esc still returns focus to the opener.
    const activeLabel = () => p.evaluate(() => { const a = document.activeElement; return a ? (a.getAttribute("aria-label") || a.id || a.textContent || "").trim() : ""; });
    for (const [kind, reply, first, second] of [["generated", generatedReply, "근거 1 원문 열기", "근거 2 원문 열기"], ["fallback", fallbackReply, "인용 원문 열기", null]]) {
      askReply = reply;
      await p.keyboard.press("Escape"); await p.waitForTimeout(200);
      const opener = await p.evaluate(() => {
        const b = [...document.querySelectorAll("#c-top-search, #c-side-search")].find(x => x.getBoundingClientRect().width > 0);
        b?.focus(); return b?.id ?? "";
      });
      await p.keyboard.press("Control+k");
      await p.keyboard.type("범위"); await p.waitForTimeout(150);
      await p.keyboard.press("Enter"); await settle(p);
      for (let i = 0; i < 6 && !/이 결과로 묻기/.test(await p.evaluate(() => document.getElementById(document.querySelector("#c-cmdk-q")?.getAttribute("aria-activedescendant") ?? "")?.textContent ?? "")); i++)
        await p.keyboard.press("ArrowDown");
      await p.keyboard.press("Enter"); await settle(p); await p.waitForTimeout(200);
      check(`keyboard-${kind}-status-${width}`, /Tab/.test(await outText(p)), await outText(p));
      await p.keyboard.press("Tab");
      check(`keyboard-${kind}-tab-reaches-citation-${width}`, await activeLabel() === first, await activeLabel());
      if (second) {
        await p.keyboard.press("Tab");
        check(`keyboard-${kind}-tab-next-${width}`, await activeLabel() === second, await activeLabel());
        await p.keyboard.press("Shift+Tab");
        check(`keyboard-${kind}-shift-tab-${width}`, await activeLabel() === first, await activeLabel());
        await p.keyboard.press("Tab");
      }
      await p.keyboard.press("Enter"); await p.waitForTimeout(400);
      check(`keyboard-${kind}-opens-${width}`, (await p.locator("#c-cmdk-detail").innerText()).includes(second ? BODIES.a2 : BODIES.n1));
      check(`keyboard-${kind}-inside-${width}`, await p.evaluate(() => !!document.activeElement?.closest(".cmdk")));
      await p.keyboard.press("Escape"); await p.waitForTimeout(300);
      check(`keyboard-${kind}-esc-closes-${width}`, await p.locator("#c-cmdk").isHidden());
      check(`keyboard-${kind}-focus-back-${width}`, !!opener && await p.evaluate(() => document.activeElement?.id ?? "") === opener, opener);
    }
    // Tab from the input with no answer on screen keeps the palette modal (focus stays on the input).
    await palette(p, "범위"); await p.keyboard.press("Tab");
    check(`keyboard-no-answer-stays-${width}`, await p.evaluate(() => document.activeElement?.id) === "c-cmdk-q");
    await p.keyboard.press("Escape");

    // U69: one ask per question. The answer hangs; ↵ three more times on the ask row sends nothing more.
    askReply = fallbackReply;
    await p.keyboard.press("Escape"); await palette(p, "범위");
    await p.getByRole("option", { name: /공지·과제에서 찾기/ }).click(); await settle(p);
    const asks = () => net.calls.filter(c => c === "POST /api/student/notebooks").length, before = asks();
    net.fail(["/api/student/notebooks"], "hang");
    await p.getByRole("option", { name: /이 결과로 묻기/ }).click(); await p.waitForTimeout(200);
    const pending = p.getByRole("option", { name: /답변 만드는 중/ });
    check(`once-pending-row-${width}`, await pending.count() === 1 && await pending.getAttribute("aria-disabled") === "true", await listText(p));
    for (let i = 0; i < 3; i++) { await p.keyboard.press("Enter"); await p.waitForTimeout(150); }
    await pending.click().catch(() => {}); await p.waitForTimeout(150);
    check(`once-one-request-${width}`, asks() - before === 1, `${asks() - before} asks`);
    check(`once-one-answer-host-${width}`, await p.locator("#c-cmdk-out .cmdk-status").count() === 1);
    net.heal();
    await p.keyboard.press("Escape");

    // U69: a pasted 600-character query is cut to 512 at the input, the palette names the cap, and the search succeeds.
    let longQuery = -1;
    searchReply = body => { longQuery = body?.query?.length ?? -1; return body?.query?.length > 512 ? [400, { status: "bad_request" }] : lexicalReply(); };
    await p.keyboard.press("Control+k");
    await p.locator("#c-cmdk-q").fill("범".repeat(600)); await p.waitForTimeout(150);
    check(`long-capped-${width}`, (await p.locator("#c-cmdk-q").inputValue()).length === 512);
    check(`long-named-${width}`, /검색어는 512자까지/.test(await listText(p)), await listText(p));
    await p.getByRole("option", { name: /공지·과제에서 찾기/ }).click(); await settle(p);
    check(`long-search-${width}`, longQuery === 512 && /단어 검색 결과 2건/.test(await listText(p)), `${longQuery} ${await listText(p)}`);
    await p.keyboard.press("Escape");
    searchReply = lexicalReply;

    searchReply = () => [200, { mode: "lexical", matches: [{ ref: ref("n1"), title: TITLES.n1, excerpt: BODIES.n1 }],
      pagination: { page: 0, pageCount: 3, requiresSelectionNarrowing: true } }];
    await p.keyboard.press("Escape"); await palette(p, "범위");
    await p.getByRole("option", { name: /공지·과제에서 찾기/ }).click(); await settle(p);
    check(`narrow-${width}`, /노트북 선택 자료를 나눠/.test(await listText(p)));
    check(`status-outside-listbox-${width}`, await p.evaluate(() => {
      const s = document.querySelector("#c-cmdk-status"), l = document.querySelector("#c-cmdk-list");
      return !!s && s.getAttribute("role") === "status" && !l?.contains(s) && /나눠/.test(s.textContent ?? "");
    }));

    for (const mode of ["401", "403", "409", "503", "timeout", "offline"]) {
      net.fail(["/api/student/course-search"], mode);
      await p.keyboard.press("Escape"); await palette(p, "범위");
      const row = p.getByRole("option", { name: /공지·과제에서 찾기/ });
      if (await row.count() !== 1) { check(`fail-${mode}-${width}`, false, "no search row: " + await listText(p)); net.heal(); continue; }
      await row.click(); await settle(p);
      const body = await p.evaluate(() => document.body.innerText), list = await listText(p);
      check(`fail-${mode}-${width}`, /로그인|권한|선택이 바뀌었어요|가져오지 못했어요|응답이 늦어|오프라인/.test(list) && !BUSY.test(list) && !leaked(body), list);
      if (mode === "409") check(`repick-409-${width}`, await p.getByRole("option", { name: /노트북 다시 고르기/ }).count() === 1, list);
      net.heal();
    }

    searchReply = lexicalReply;
    const titled = t => new RegExp(t.replace(/[[\]]/g, "\\$&"));
    for (const code of [404, 401, 403, 409]) {
      detailRefusal = { id: "n1", status: code };
      await p.keyboard.press("Escape"); await palette(p, "범위");
      await p.getByRole("option", { name: /공지·과제에서 찾기/ }).click(); await settle(p);
      await p.getByRole("option", { name: titled(TITLES.n1) }).click(); await p.waitForTimeout(500);
      const whole = await p.locator("#c-cmdk").innerText(), pane = await p.locator("#c-cmdk-detail").innerText(), list = await listText(p);
      check(`refused-${code}-pane-clear-${width}`, !/불러오고 있어요/.test(whole) && pane.trim() === "" && !leaked(whole), whole);
      check(`refused-${code}-only-409-says-changed-${width}`, /노트북 선택이 바뀌었어요/.test(whole) === (code === 409), list);
      const otherHit = p.getByRole("option", { name: titled(TITLES.a2) });
      if (code === 404) {
        check(`refused-404-named-${width}`, list.includes(`‘${TITLES.n1}’ 원문을 지금 열 수 없어요`), list);
        const refusedRow = p.getByRole("option", { name: titled(TITLES.n1) });
        check(`refused-404-row-off-${width}`, await refusedRow.count() === 1 && await refusedRow.getAttribute("aria-disabled") === "true");
        check(`refused-404-keeps-hits-${width}`, await otherHit.count() === 1, list);
        if (await otherHit.count() === 1) {
          await otherHit.click(); await p.waitForTimeout(400);
          check(`refused-404-other-opens-${width}`, (await p.locator("#c-cmdk-detail").innerText()).includes(BODIES.a2));
          check(`refused-404-other-clears-line-${width}`, !(await listText(p)).includes("원문을 지금 열 수 없어요"), await listText(p));
        }
      }
      if (code === 401) {
        const expired = p.locator("#c-cmdk .lms-expired");
        check(`refused-401-expired-block-${width}`, await expired.count() === 1 && /로그인이 만료되었어요/.test(await expired.innerText())
          && await expired.getByRole("button", { name: "다시 로그인" }).count() === 1, whole);
        check(`refused-401-keeps-hits-${width}`, await otherHit.count() === 1, list);
      }
      if (code === 403) check(`refused-403-permission-${width}`, /권한/.test(list), list);
      if (code === 409) check(`refused-409-repick-${width}`, await p.getByRole("option", { name: /노트북 다시 고르기/ }).count() === 1, list);
      // The fixed clock holds the last close fade on the scrim, so drop running animations for the picture only.
      if (process.env.PALETTE_SHOTS) await p.evaluate(() => document.getAnimations().forEach(a => a.cancel())), await p.screenshot({ path: `${process.env.PALETTE_SHOTS}/refused-${code}-${width}.png` });
      check(`refused-${code}-focus-in-palette-${width}`, await p.evaluate(() => !!document.activeElement?.closest(".cmdk")));
      await p.keyboard.press("Escape"); await p.waitForTimeout(300);
      check(`refused-${code}-esc-closes-${width}`, await p.locator("#c-cmdk").isHidden());
    }
    detailRefusal = null;
  } finally { await context.close(); }
}
await browser.close();
const failed = rows.filter(r => !r.ok);
console.log(`${rows.length - failed.length}/${rows.length} palette search checks passed`);
assert.equal(failed.length, 0);
