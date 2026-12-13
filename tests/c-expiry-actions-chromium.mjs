// DP04.27 — the app session expires between loading an option C view and pressing its write or generate action.
// Every action must answer the same way (DP04.19's live/session-expired.ts): the shared wording
// "로그인이 만료되었어요", the same 다시 로그인 path, the student's unsent input kept in memory and offered back, no duplicate
// submit on the retry, no generic error, and nothing typed (or any token or key) in storage, the URL or the console.
// Build first (node apps/web/build.mjs), then: node --import tsx tests/c-expiry-actions-chromium.mjs [--only a,b]
// Synthetic data only (the full check scenario plus test-* ids); nothing leaves the page's origin.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { leaked, mountLiveApp } from "./live-failure-injection.mjs";

const args = process.argv.slice(2), only = (args[args.indexOf("--only") + 1] ?? "").split(",").filter(Boolean);
const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://expiry-actions.invalid", NOW = new Date("2026-09-15T01:17:00Z");
const EXPIRED = "로그인이 만료되었어요", SIGN_IN = "다시 로그인", GENERIC = /오류가 발생|알 수 없는 오류|문제가 생겼/;
const NOTE = "합성 의견: 실습 장소가 두 번 나와요"; // typed by the student; must survive in memory only
const RUN = "test-run-1";
const signInRequired = [401, { status: "sign_in_required" }];

const rows = [];
const record = (name, label, ok, detail = "") => { rows.push({ ok }); console.log(`${ok ? "ok  " : "FAIL"} [${name}] ${label}${!ok && detail ? "  — " + detail : ""}`); };
const settle = page => page.waitForTimeout(1500);
const squash = text => text.replace(/\s+/g, " ").trim().slice(0, 160);

async function open(context, width, view) {
  const page = await context.newPage();
  await page.setViewportSize({ width, height: width > 800 ? 900 : 844 });
  await page.clock.install({ time: NOW });
  const consoleLines = [];
  page.on("console", m => consoleLines.push(m.text()));
  await page.goto(`${origin}/#${view}`);
  await settle(page);
  return { page, consoleLines };
}

/** Where the student's input may never land: web storage, the URL, the console. */
async function nothingStored(page, consoleLines, secrets) {
  const stored = await page.evaluate(() => {
    const dump = s => { const out = []; for (let i = 0; i < s.length; i++) { const k = s.key(i); out.push(k + "=" + s.getItem(k)); } return out.join("\n"); };
    try { return dump(localStorage) + "\n" + dump(sessionStorage); } catch { return ""; }
  });
  const places = [stored, page.url(), consoleLines.join("\n")];
  return secrets.every(s => places.every(p => !p.includes(s))) && places.every(p => !leaked(p));
}

/** The shared expired state, inside `scope` (the action's own region). */
async function expiredState(name, width, scope) {
  const text = squash(await scope.innerText());
  record(name, `${width}: says ${EXPIRED} in the action's own place`, text.includes(EXPIRED), text);
  record(name, `${width}: offers ${SIGN_IN}`, await scope.getByRole("button", { name: SIGN_IN }).count() > 0);
  record(name, `${width}: not a generic error`, !GENERIC.test(text), text);
}

const SCENARIOS = {
  /** 「이 결과 평가」 on a study draft: thumbs-down, a reason and a one-line note, then 보내기 after the session ended. */
  async rating(browser, width) {
    const context = await browser.newContext();
    let expired = false;
    const sent = [];
    await mountLiveApp(context, { html, origin, answer: (method, path, body) => {
      if (path === "/api/student/study-drafts" && body?.action === "list") return [200, { drafts: [{ ...ratableDraft(), runId: RUN }], cursor: null }];
      if (path === "/api/student/feedback" && body?.kind === "rate") {
        sent.push(body.submission.requestId);
        return expired ? signInRequired : [200, { result: "stored" }];
      }
      return undefined;
    } });
    const { page, consoleLines } = await open(context, width, "notes/study");
    const card = page.locator(".c-rate").first();
    if (!await card.count()) { record("rating", `${width}: the rating card is on screen`, false); await context.close(); return; }
    await card.getByRole("button", { name: "아쉬워요" }).click();
    await card.getByRole("checkbox").first().check();
    await card.getByLabel("한 줄 의견 (선택)").fill(NOTE);
    expired = true;
    await card.getByRole("button", { name: "보내기" }).click();
    await settle(page);
    await expiredState("rating", width, card);
    record("rating", `${width}: the note, reason and thumbs-down are kept`, (await card.getByLabel("한 줄 의견 (선택)").inputValue().catch(() => "")) === NOTE
      && await card.getByRole("checkbox").first().isChecked().catch(() => false));
    expired = false;
    await card.getByRole("button", { name: "보내기" }).click().catch(() => {});
    await settle(page);
    record("rating", `${width}: the retry after sign-in reuses the same request (no duplicate rating)`, sent.length === 2 && sent[0] === sent[1], sent.join(","));
    record("rating", `${width}: nothing typed reaches storage, the URL or the console`, await nothingStored(page, consoleLines, [NOTE]));
    await context.close();
  },
  /** 길게 눌러 확정 on the study draft after the session ended: the draft stays, the refusal names the expiry. */
  async "study-confirm"(browser, width) {
    const context = await browser.newContext();
    await mountLiveApp(context, { html, origin, answer: (method, path, body) =>
      path === "/api/student/study-drafts" && body?.action === "confirm" ? signInRequired : undefined });
    const { page, consoleLines } = await open(context, width, "notes/study");
    const host = page.locator(".lms-study-drafts").first();
    const hold = host.getByRole("button", { name: /길게 눌러 확정/ }).first();
    if (!await hold.count()) { record("study-confirm", `${width}: the confirm hold is on screen`, false); await context.close(); return; }
    await hold.focus();
    await page.keyboard.down("Space"); await page.waitForTimeout(1200); await page.keyboard.up("Space");
    await settle(page);
    await expiredState("study-confirm", width, host);
    record("study-confirm", `${width}: the draft is still listed`, (await host.innerText()).includes("테스트 과목 A 3주차 복습 초안"));
    record("study-confirm", `${width}: nothing reaches storage, the URL or the console`, await nothingStored(page, consoleLines, []));
    await context.close();
  },
  /** 슬라이드 만들기 from the study draft after the session ended. */
  async slides(browser, width) {
    const context = await browser.newContext();
    await mountLiveApp(context, { html, origin, answer: (method, path) => path === "/api/student/study-deck" ? signInRequired : undefined });
    const { page, consoleLines } = await open(context, width, "notes/study");
    const box = page.locator(".c-slides").first();
    const make = box.getByRole("button", { name: "슬라이드 만들기" });
    if (!await make.count()) { record("slides", `${width}: 슬라이드 만들기 is on screen`, false); await context.close(); return; }
    await make.click();
    await settle(page);
    await expiredState("slides", width, box);
    record("slides", `${width}: nothing reaches storage, the URL or the console`, await nothingStored(page, consoleLines, []));
    await context.close();
  },
  /** 서면 공지와 날짜 비교 on a lecture after the session ended: the lecture stays, the refusal names the expiry. */
  async "lecture-compare"(browser, width) {
    const context = await browser.newContext();
    await mountLiveApp(context, { html, origin, answer: (method, path) => path === "/api/student/lecture-notice-comparison" ? signInRequired : undefined });
    const { page, consoleLines } = await open(context, width, `courses/${encodeURIComponent("2026-2/TST1001/01")}`);
    const panel = page.getByRole("region", { name: "저장된 강의 자료", exact: true });
    await panel.getByRole("combobox", { name: "과목", exact: true }).selectOption("2026-2/TST1001/01").catch(() => {});
    await panel.getByRole("button", { name: "강의 조회", exact: true }).click().catch(() => {});
    await settle(page);
    const compare = page.getByRole("button", { name: "서면 공지와 날짜 비교" }).first();
    if (!await compare.count()) { record("lecture-compare", `${width}: 서면 공지와 날짜 비교 is on screen`, false); await context.close(); return; }
    await compare.click();
    await settle(page);
    await expiredState("lecture-compare", width, panel);
    record("lecture-compare", `${width}: the lecture stays on screen`, (await panel.innerText()).includes("테스트 과목 A 3주차 강의"));
    record("lecture-compare", `${width}: nothing reaches storage, the URL or the console`, await nothingStored(page, consoleLines, []));
    await context.close();
  },
};

/** The full scenario's study draft row (apps/web/scripts/check-scenarios.mjs draftRow), restated with a run id. */
function ratableDraft() {
  return { draft: { artifactId: "test-study/draft-1", revisionId: "1" }, title: "테스트 과목 A 3주차 복습 초안",
    overview: "테스트용 합성 복습 초안입니다. 저장된 공지와 전사에서만 만들었어요.", courseKey: "2026-2/TST1001/01", weekKey: "2026-W38", state: "draft",
    observedAt: "2026-09-15T00:50:00.000Z", publication: null,
    units: [{ unitId: "test-unit-1", header: "실습 장소와 준비", summary: "실습은 테스트관 102호에서 진행해요.",
      selfTest: [{ question: "이번 실습 장소는?", answer: "테스트관 102호" }], checkpoints: [{ text: "실습 장소를 다시 확인하기" }] }],
    violations: [] };
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN });
try {
  for (const [name, run] of Object.entries(SCENARIOS)) {
    if (only.length && !only.includes(name)) continue;
    for (const width of [1440, 390]) {
      try { await run(browser, width); } catch (error) { record(name, `${width}: ran to the end`, false, String(error).split("\n")[0]); }
    }
  }
} finally { await browser.close(); }
const passed = rows.filter(r => r.ok).length;
console.log(`\n${passed}/${rows.length} passed`);
if (passed !== rows.length) process.exitCode = 1;
