// DP04.27 — the app session expires between loading an option C view and pressing its write or generate action.
// Every action must answer the same way (DP04.19's live/session-expired.ts): the shared wording
// "로그인이 만료되었어요", the same 다시 로그인 path, the student's unsent input kept in memory and offered back, no duplicate
// submit on the retry, no generic error, and nothing typed (or any token or key) in storage, the URL or the console.
// Build first (node apps/web/build.mjs), then: node --import tsx tests/c-expiry-actions-chromium.mjs [--only a,b]
// Synthetic data only (the full check scenario plus test-* ids); nothing leaves the page's origin.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { LONG_TITLE, ORIGINALS, SCENARIOS as CHECK } from "../apps/web/scripts/check-scenarios.mjs";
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
const squash = text => text.replace(/\s+/g, " ").trim();
const brief = text => text.slice(-200);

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
  record(name, `${width}: says ${EXPIRED} in the action's own place`, text.includes(EXPIRED), brief(text));
  record(name, `${width}: offers ${SIGN_IN}`, await scope.getByRole("button", { name: SIGN_IN }).count() > 0);
  record(name, `${width}: not a generic error`, !GENERIC.test(text), brief(text));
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
  /** The student's own AI key is revoked (or refused by the gateway) while the assignment draft is generating. */
  async "draft-key"(browser, width) {
    for (const reason of ["reauth_required"]) {
      const context = await browser.newContext();
      const posts = [];
      await mountLiveApp(context, { html, origin, answer: (method, path) => {
        if (path === "/api/student/assignment-drafts") { posts.push(path); return [424, { code: "ai_key_refused", reason }]; }
        return undefined;
      } });
      const { page, consoleLines } = await open(context, width, "today");
      const { modal, section } = await openAssignment(page);
      await section.getByRole("button", { name: "과제 원문을 내 모델에 보내 초안 만들기" }).click();
      await page.waitForTimeout(5000);
      const text = squash(await modal.innerText());
      record("draft-key", `${width} ${reason}: the refusal names the student's AI key`, /게이트웨이 키|AI 키/.test(text), brief(text));
      record("draft-key", `${width} ${reason}: the key settings are one step away`,
        await modal.getByRole("link", { name: /키 설정/ }).or(modal.getByRole("button", { name: /키 설정/ })).count() > 0);
      record("draft-key", `${width} ${reason}: no retry loop (one request in 5 s)`, posts.length === 1, String(posts.length));
      record("draft-key", `${width} ${reason}: not the generic retry advice`, !/다시 시도해|잠시 후/.test(text), brief(text));
      record("draft-key", `${width} ${reason}: nothing reaches storage, the URL or the console`, await nothingStored(page, consoleLines, []));
      await context.close();
    }
  },
  /** A first draft is on screen; the session expires before 다듬기. The first draft stays; the refusal is the shared one. */
  async "draft-refine"(browser, width) {
    const context = await browser.newContext();
    const refines = [];
    let expired = false;
    await mountLiveApp(context, { html, origin, answer: (method, path, body) => {
      if (path === "/api/student/assignment-drafts") return [200, assignmentDraft(1)];
      if (path === "/api/student/assignment-drafts/refine") {
        refines.push(body?.requestId);
        return expired ? signInRequired : [200, { first: assignmentDraft(1), refined: assignmentDraft(2), delivery: { accepted: false, failedGates: ["human-approval"] } }];
      }
      return undefined;
    } });
    const { page, consoleLines } = await open(context, width, "today");
    const { section } = await openAssignment(page);
    await section.getByRole("button", { name: "과제 원문을 내 모델에 보내 초안 만들기" }).click();
    await settle(page);
    const first = (await section.innerText()).includes("합성 초안 1");
    record("draft-refine", `${width}: the first draft is on screen`, first);
    if (first) {
      expired = true;
      await section.getByRole("button", { name: /다듬기/ }).click();
      await settle(page);
      await expiredState("draft-refine", width, section);
      record("draft-refine", `${width}: the first draft stays on screen and savable`, (await section.innerText()).includes("합성 초안 1")
        && await section.getByRole("button", { name: "내 강의 노트로 저장" }).count() > 0);
      expired = false;
      await section.getByRole("button", { name: /다듬기/ }).click().catch(() => {});
      await settle(page);
      record("draft-refine", `${width}: the retry reuses the refine request (no second paid call)`, refines.length === 2 && refines[0] === refines[1], refines.join(","));
    }
    record("draft-refine", `${width}: nothing reaches storage, the URL or the console`, await nothingStored(page, consoleLines, ["합성 초안 1"]));
    await context.close();
  },
  /** 강의 노트 in the account panel (#settings): a new note typed, then 노트 저장 after the session ended. */
  async "course-note"(browser, width) {
    const context = await browser.newContext();
    let expired = false;
    const saves = [];
    const CTX = "c".repeat(64), TITLE = "합성 노트 제목", BODY = "합성 노트 본문: 실습은 102호";
    await mountLiveApp(context, { html, origin, answer: (method, path, body) => {
      if (path !== "/api/student/course-notes") return undefined;
      if (body?.action === "list") return [200, { context: CTX, cursor: null, notes: [] }];
      if (body?.action === "create") {
        saves.push(body.requestId);
        return expired ? signInRequired : [200, { note: { courseId: body.courseId, noteId: "d".repeat(64), revisionId: "e".repeat(64), title: body.title, body: body.body } }];
      }
      return undefined;
    } });
    const { page, consoleLines } = await open(context, width, "settings");
    const section = page.getByRole("region", { name: "강의 노트", exact: true });
    await section.getByRole("combobox", { name: "과목" }).selectOption({ index: 1 }).catch(() => {});
    await settle(page);
    const fresh = section.getByRole("button", { name: "새 노트" });
    if (!await fresh.isVisible().catch(() => false)) { record("course-note", `${width}: 새 노트 is on screen`, false); await context.close(); return; }
    await fresh.click();
    await section.getByLabel("노트 제목").fill(TITLE);
    await section.getByLabel("노트 본문").fill(BODY);
    expired = true;
    await section.getByRole("button", { name: "노트 저장" }).click();
    await settle(page);
    await expiredState("course-note", width, section);
    record("course-note", `${width}: the typed title and body are kept`, (await section.getByLabel("노트 제목").inputValue().catch(() => "")) === TITLE
      && (await section.getByLabel("노트 본문").inputValue().catch(() => "")) === BODY);
    expired = false;
    await section.getByRole("button", { name: "노트 저장" }).click().catch(() => {});
    await settle(page);
    record("course-note", `${width}: the retry reuses the same request (one note, no duplicate)`, saves.length === 2 && saves[0] === saves[1], saves.join(","));
    record("course-note", `${width}: nothing typed reaches storage, the URL or the console`, await nothingStored(page, consoleLines, [TITLE, BODY]));
    await context.close();
  },
  /** U72: a course note typed when the login expires survives a real 다시 로그인 by the same student (title and body come
   *  back, the save goes out once with the new session's context), and is discarded when another account signs in. */
  async "course-note-signin"(browser, width) {
    for (const who of ["test-student", "test-other-student"]) {
      const context = await browser.newContext();
      let session = 1;
      const saves = [], attempts = [];
      const CTX = ["c".repeat(64), "f".repeat(64)], TITLE = "합성 노트 제목", BODY = "합성 노트 본문: 실습은 102호";
      // The full scenario's own verified, collected connection, answered for whoever signs in.
      const view = loginId => ({ ...CHECK.full.connection[1], loginId });
      await mountLiveApp(context, { html, origin, answer: (method, path, body) => {
        if (path === "/api/student/connect" && method === "POST") { session = 2; return [200, view(body?.loginId)]; }
        if (path === "/api/student/course-notes" && body?.action === "create") attempts.push(body.requestId);
        if (session === 0 && path.startsWith("/api/student/")) return signInRequired;
        if (path !== "/api/student/course-notes") return undefined;
        if (body?.context && body.context !== CTX[session - 1]) return [409, null];
        if (body?.action === "list") return [200, { context: CTX[session - 1], cursor: null, notes: [] }];
        if (body?.action === "create") {
          saves.push(body.requestId);
          return [200, { note: { courseId: body.courseId, noteId: "d".repeat(64), revisionId: "e".repeat(64), title: body.title, body: body.body } }];
        }
        return undefined;
      } });
      const { page, consoleLines } = await open(context, width, "settings");
      const name = `course-note-signin/${who === "test-student" ? "same" : "other"}`;
      const section = page.getByRole("region", { name: "강의 노트", exact: true });
      await section.getByRole("combobox", { name: "과목" }).selectOption({ index: 1 }).catch(() => {});
      await settle(page);
      const fresh = section.getByRole("button", { name: "새 노트" });
      if (!await fresh.isVisible().catch(() => false)) { record(name, `${width}: 새 노트 is on screen`, false); await context.close(); continue; }
      await fresh.click();
      await section.getByLabel("노트 제목").fill(TITLE);
      await section.getByLabel("노트 본문").fill(BODY);
      session = 0;
      await section.getByRole("button", { name: "노트 저장" }).click();
      await settle(page);
      await expiredState(name, width, section);
      // The real path: 다시 로그인 opens the sign-in, the student signs in, and the app reads everything again.
      await section.getByRole("button", { name: SIGN_IN }).click();
      const panel = page.locator("#live-connection");
      await panel.getByLabel("LMS 아이디").fill(who);
      await panel.getByLabel("비밀번호").fill("test-password-not-real");
      await panel.getByRole("button", { name: "연결하기", exact: true }).click();
      await settle(page);
      // The sign-in gate ends on its own summary; 닫기 returns the student to the page they were on.
      await page.locator("#lms-onboarding").getByRole("button", { name: "닫기" }).click({ timeout: 5000 }).catch(() => {});
      await settle(page);
      await section.getByRole("combobox", { name: "과목" }).waitFor({ timeout: 5000 }).catch(() => {});
      const title = await section.getByLabel("노트 제목").inputValue().catch(() => ""), body = await section.getByLabel("노트 본문").inputValue().catch(() => "");
      if (who === "test-student") {
        record(name, `${width}: after the same student signs in again, the title and body are back`, title === TITLE && body === BODY, `${title} | ${body}`);
        await section.getByRole("button", { name: "노트 저장" }).click({ timeout: 5000 }).catch(() => {});
        await settle(page);
        record(name, `${width}: the save goes out once more with the same request, and is stored once`,
          saves.length === 1 && attempts.length === 2 && attempts[0] === attempts[1] && (await section.innerText()).includes(TITLE), attempts.join(","));
      } else {
        const text = squash(await page.locator("body").innerText());
        record(name, `${width}: another account never sees the title or body`, title === "" && body === "" && !text.includes(TITLE) && !text.includes(BODY.slice(0, 12)), brief(text));
        record(name, `${width}: nothing is saved for the other account`, saves.length === 0, saves.join(","));
      }
      record(name, `${width}: nothing typed reaches storage, the URL or the console`, await nothingStored(page, consoleLines, [TITLE, BODY]));
      await context.close();
    }
  },
  /** 노트로 퀴즈 만들기 on 보드: the session expires, then the student's own key is refused, before 퀴즈 제안 받기. */
  async "board-quiz"(browser, width) {
    for (const refusal of ["expired", "own-key"]) {
      const context = await browser.newContext();
      const asks = [];
      const NOTE = { noteId: "d".repeat(64), title: "합성 퀴즈 노트", revisionId: "e".repeat(64) };
      await mountLiveApp(context, { html, origin, answer: (method, path, body) => {
        if (path === "/api/student/course-notes" && body?.action === "list") return [200, { context: "c".repeat(64), cursor: null, notes: [NOTE] }];
        if (path === "/api/student/agent/proposals") {
          asks.push(body?.requestId);
          if (asks.length > 1 && refusal === "expired") return [200, { proposal: { kind: "board-quiz", title: "합성 퀴즈", steps: [
            { kind: "add-card", sourceId: body.sourceId, title: "합성 카드", text: "실습 장소는?" }] } }];
          return refusal === "expired" ? signInRequired : [424, { code: "ai_key_refused", reason: "reauth_required" }];
        }
        return undefined;
      } });
      const { page, consoleLines } = await open(context, width, "board");
      const opener = page.locator("#c-wb-tidy"); // 노트로 퀴즈 만들기 (the long half is hidden at 390)
      if (!await opener.count()) { record("board-quiz", `${width} ${refusal}: 노트로 퀴즈 만들기 is on screen`, false); await context.close(); continue; }
      await opener.click();
      const dialog = page.getByRole("dialog", { name: "강의 노트로 보드 퀴즈 만들기" });
      await dialog.getByLabel("과목", { exact: true }).selectOption({ index: 1 });
      await settle(page);
      await dialog.getByLabel("저장된 노트").selectOption({ index: 1 });
      await dialog.getByRole("button", { name: /퀴즈 제안 받기/ }).click();
      await settle(page);
      if (refusal === "expired") {
        record("board-quiz", `${width} expired: the dialog stays open`, await dialog.isVisible());
        if (await dialog.isVisible()) {
          await expiredState("board-quiz", `${width} expired`, dialog);
          record("board-quiz", `${width} expired: the course and note stay selected`, (await dialog.getByLabel("저장된 노트").inputValue().catch(() => "")) !== "");
          await dialog.getByRole("button", { name: /퀴즈 제안 받기/ }).click().catch(() => {});
          await settle(page);
          record("board-quiz", `${width} expired: the retry reuses the same request (no second paid call)`, asks.length === 2 && asks[0] === asks[1], asks.join(","));
        }
      } else {
        await page.waitForTimeout(3000);
        const text = squash(await dialog.innerText().catch(() => ""));
        record("board-quiz", `${width} own-key: the refusal names the student's AI key`, /게이트웨이 키|AI 키/.test(text), brief(text));
        record("board-quiz", `${width} own-key: the key settings are one step away`, await dialog.getByRole("link", { name: /키 설정/ }).count() > 0);
        record("board-quiz", `${width} own-key: no retry loop (one request)`, asks.length === 1, String(asks.length));
      }
      record("board-quiz", `${width} ${refusal}: nothing reaches storage, the URL or the console`, await nothingStored(page, consoleLines, []));
      await context.close();
    }
  },
  /** 강의 노트: a saved note open, then 요약 제안 받기 after the session ended, then with the student's own key refused. */
  async "note-summary"(browser, width) {
    for (const refusal of ["expired", "own-key"]) {
      const context = await browser.newContext();
      const asks = [];
      const CTX = "c".repeat(64), NOTE = { noteId: "d".repeat(64), revisionId: "e".repeat(64), title: "합성 요약 노트", body: "합성 본문: 실습은 102호" };
      await mountLiveApp(context, { html, origin, answer: (method, path, body) => {
        if (path === "/api/student/course-notes" && body?.action === "list")
          return [200, { context: CTX, cursor: null, notes: [{ noteId: NOTE.noteId, title: NOTE.title, revisionId: NOTE.revisionId }] }];
        if (path === "/api/student/course-notes" && body?.action === "read") return [200, { note: { courseId: body.courseId, ...NOTE } }];
        if (path === "/api/student/agent/proposals") {
          asks.push(body?.requestId);
          return refusal === "expired" ? signInRequired : [424, { code: "ai_key_refused", reason: "reauth_required" }];
        }
        return undefined;
      } });
      const { page, consoleLines } = await open(context, width, "settings");
      const section = page.getByRole("region", { name: "강의 노트", exact: true });
      await section.getByRole("combobox", { name: "과목" }).selectOption({ index: 1 }).catch(() => {});
      await settle(page);
      await section.getByRole("button", { name: NOTE.title }).click().catch(() => {});
      await settle(page);
      const propose = section.getByRole("button", { name: "저장된 본문을 내 모델에 보내 요약 제안 받기" });
      if (!await propose.isVisible().catch(() => false)) { record("note-summary", `${width} ${refusal}: 요약 제안 받기 is on screen`, false); await context.close(); continue; }
      await propose.click();
      await page.waitForTimeout(3000);
      if (refusal === "expired") {
        await expiredState("note-summary", `${width} expired`, section);
        record("note-summary", `${width} expired: the note stays open`, (await section.getByLabel("노트 본문").inputValue().catch(() => "")) === NOTE.body);
      } else {
        const text = squash(await section.innerText());
        record("note-summary", `${width} own-key: the refusal names the student's AI key`, /게이트웨이 키|AI 키/.test(text), brief(text));
        record("note-summary", `${width} own-key: the key settings are one step away`, await section.getByRole("link", { name: /키 설정/ }).count() > 0);
        record("note-summary", `${width} own-key: no retry loop (one request)`, asks.length === 1, String(asks.length));
      }
      record("note-summary", `${width} ${refusal}: nothing reaches storage, the URL or the console`, await nothingStored(page, consoleLines, [NOTE.body]));
      await context.close();
    }
  },
  /** 노트북 자료 선택 (내 기억): two sources ticked, then 선택 저장 after the session ended. The ticks must stay. */
  async "notebook-select"(browser, width) {
    const context = await browser.newContext();
    let expired = false;
    const saves = [];
    const SOURCES = [{ artifactId: "test-notice-a1", revisionId: "1", title: "테스트 공지: 실습 장소 안내" },
      { artifactId: "test-assignment-a2", revisionId: "1", title: "테스트 과제 원문" }];
    await mountLiveApp(context, { html, origin, answer: (method, path, body) => {
      if (path !== "/api/student/notebooks") return undefined;
      if (body?.action === "list-notebooks") return [200, { notebooks: ["test-notebook"], cursor: null }];
      if (body?.action === "read") return [404, { status: "not_found" }];
      if (body?.action === "list-sources") return [200, { sources: SOURCES, cursor: null }];
      if (body?.action === "select") {
        saves.push(body.sources.length);
        return expired ? signInRequired : [200, { sourceSet: { notebookId: body.notebookId, revisionId: "rev-2", sources: body.sources } }];
      }
      return undefined;
    } });
    const { page, consoleLines } = await open(context, width, "settings");
    const panel = page.locator("details").filter({ has: page.locator("summary", { hasText: "노트북 자료 선택" }) }).first();
    if (!await panel.count()) { record("notebook-select", `${width}: 노트북 자료 선택 is on screen`, false); await context.close(); return; }
    await panel.locator("summary").click();
    await settle(page);
    await panel.getByLabel("노트북 ID").fill("test-notebook");
    await panel.getByRole("button", { name: "노트북 열기" }).click();
    await settle(page);
    const boxes = panel.getByRole("checkbox");
    if (await boxes.count() < 2) { record("notebook-select", `${width}: the notebook's sources are listed`, false); await context.close(); return; }
    await boxes.nth(0).check(); await boxes.nth(1).check();
    expired = true;
    await panel.getByRole("button", { name: "선택 저장" }).click();
    await settle(page);
    await expiredState("notebook-select", width, panel);
    record("notebook-select", `${width}: both ticks and the notebook stay`, await boxes.nth(0).isChecked().catch(() => false)
      && await boxes.nth(1).isChecked().catch(() => false) && (await panel.getByLabel("노트북 ID").inputValue().catch(() => "")) === "test-notebook");
    expired = false;
    await panel.getByRole("button", { name: "선택 저장" }).click().catch(() => {});
    await settle(page);
    record("notebook-select", `${width}: the retry saves the same two sources`, saves.length === 2 && saves[1] === 2, saves.join(","));
    record("notebook-select", `${width}: nothing reaches storage, the URL or the console`, await nothingStored(page, consoleLines, []));
    await context.close();
  },
};

/** A generated assignment draft for the full scenario's test-assignment-a2, citing one line of its original. */
function assignmentDraft(n) {
  const original = ORIGINALS["test-assignment-a2"].body, quote = "보고서 형식은 자유이며, 제출은 학생이 직접 합니다.";
  const start = original.indexOf(quote);
  const hash = String(n).repeat(64);
  return { draft: { artifactId: `assignment-draft/${hash}`, revisionId: hash }, draftHash: hash,
    title: "테스트 과제 초안", body: `합성 초안 ${n}: 형식은 자유이고 제출은 직접 해요.`, runId: `test-draft-run-${n}`,
    evidence: [{ start, end: start + quote.length, text: quote, sourceRef: { artifactId: "test-assignment-a2", revisionId: "1" } }] };
}

/** Opens the full scenario's assignment (the long title) on 오늘 and returns its 과제 초안 section. */
async function openAssignment(page) {
  const card = page.locator("article, li, section").filter({ hasText: LONG_TITLE }).filter({ has: page.getByRole("button", { name: "본문 열기" }) }).last();
  await card.getByRole("button", { name: "본문 열기" }).first().click();
  const modal = page.getByRole("dialog", { name: "원문 보기" });
  await modal.waitFor({ timeout: 8000 });
  return { modal, section: modal.getByRole("region", { name: "과제 초안" }) };
}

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
