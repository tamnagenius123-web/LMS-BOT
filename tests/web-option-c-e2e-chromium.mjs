// DP04.6: one option C journey over the built app and the real gateway/collector (not in CI: needs Playwright + Chromium).
//   node apps/web/build.mjs && node --import tsx tests/web-option-c-e2e-chromium.mjs [--out <dir>] [--widths 1440,390,360] [--only flow,reduced,keys,offline,expiry,reminders,runs,times]
//
// Sign-in → connect the (synthetic) school account → verified → first collection → 오늘 (needs, LCD counts, course strip) →
// 새로 온 것 → an assignment's exact original → its draft (a draft only: nothing is ever submitted) → 캘린더 week and month →
// 복습 노트 draft confirm → 과목 lectures → 설정 usage → a later round whose school login expired (reauth_required) → the
// re-auth path. Run at 1440, 390 and 360; once more under prefers-reduced-motion; a keyboard-only pass (Tab reaches the
// primary actions, Esc closes an overlay and focus returns to its opener); an offline/online round trip.
//
// Only school verification, capture and course pages are synthetic (studentCollectionFixture, synthetic accounts, 합성 …
// titles). Every browser request outside the app origin is aborted and the server's own fetch throws: nothing leaves the
// machine. Assertions read what a student sees or what the page asked for (text, roles, focus, hash, request counts).
//
// Two kinds of assertion: `must` is current behaviour and a miss is a regression (exit 1); `target` is the owner
// directive's behaviour a parallel lane is still building — a miss prints `PENDING <lane>: <label>` and does not fail.
// Screenshots: <out>/<run>-<nn>-<step>.png. Summary: <out>/report.json.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { CollectionError } from "../packages/core/src/collection.ts";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.ts";
import { SqliteAudit } from "../packages/vault/src/sql-audit.ts";
import { ObjectAudit } from "../packages/vault/src/object-audit.ts";
import { studyService } from "../workers/study/src/index.ts";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.ts";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { courseKeyOf } from "../packages/contracts/src/timetable.ts";
import { studentCollectionFixture, COLLECTION_ORIGIN as origin, COLLECTION_TERM } from "./student-collection-fixture.ts";
import { asRpc } from "./secret-rpc.ts";
import { armGoogle, armProviders, capReachedStep, armSpeech, backStep, draftExpiryStep, LECTURE_VIDEO, lectureComparisonStep, liveRecordingStep, noteExpiryStep, rateStudyDraft, recordStudyRun,
  recordingSteps, secondDeviceStep, settingsSteps, signOutStep, seedCourseMaterial, textbookStep, armQuiz, boardQuizStep, calendarDecisionStep,
  classTimesHonestStep, classTimesSteps, dueNotice, CANCEL_NOTICE, classifyingDigest, armNoticeClassification, classCancelStep, classCancelLaterRoundStep, kstDate, quizDiagnosisStep,
  remindersStep, runHistoryStep, TIMED_COURSE, laterRoundItems, laterRoundStep, skipStartGate } from "./web-option-c-e2e-journey.mjs";
import { ModelFault } from "../packages/contracts/src/model.ts";
import { domainPaidGateway } from "../workers/gateway/src/domain-paid.ts";
import { domainSessionCurrent } from "../workers/gateway/src/durable/domain-session.ts";
import { BAZE_CHAT_URL } from "../packages/providers/src/baze.ts";
import { BAZE_CREDITS_URL } from "../packages/providers/src/baze-credits.ts";

const args = process.argv.slice(2);
const flag = (name, fallback) => { const i = args.indexOf("--" + name); return i >= 0 ? args[i + 1] : fallback; };
const OUT = flag("out", "/tmp/web-option-c-e2e");
const WIDTHS = flag("widths", "1440,390,360").split(",").map(Number);
const ONLY = flag("only", "flow,reduced,keys,offline,expiry,reminders,runs,times").split(",");
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require(join(process.env.NODE_PATH ?? "/opt/node22/lib/node_modules", "playwright"))); }
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html);

// ---------- synthetic school ----------
const LONG_TITLE = "합성 과제: 2학기 중간 프로젝트 보고서의 제출 형식과 평가 기준, 그리고 팀 구성 변경 신청 방법에 관한 아주 긴 안내 제목";
const QUOTE = "보고서는 두 쪽 이내로 정리하세요.";
const ASSIGNMENT_BODY = "합성 과제 원문입니다.\n" + QUOTE + "\n제출은 학생이 직접 합니다.";
const TEXTBOOK_TEXT = "합성전사1 정사";
const DRAFT_BODY = "합성 보고서 초안입니다. 두 쪽 이내로 정리할 내용을 적었어요.";
const ITEMS = {
  "synthetic-source-101": [
    { itemId: "notice-1", kind: "notice", title: "휴강? 합성 공지 — 본문을 확인하세요", body: "합성 공지 본문입니다. 이번 주 수업은 정상 진행합니다.\n2099년 1월 7일 실습은 합성 실습실에서 합니다.", modifiedAt: "2099-01-01T00:00:00Z" },
  ],
  "synthetic-source-102": [
    { itemId: "assignment-1", kind: "assignment", title: LONG_TITLE, body: ASSIGNMENT_BODY, modifiedAt: "2099-01-01T00:00:00Z" },
  ],
};
/** The browser clock: Mon 2099-01-05 10:00 KST, the week of the synthetic notice's 1월 7일 (the school pages are dated 2099). */
const NOW = new Date("2099-01-05T01:00:00Z");
const COURSE_101 = courseKeyOf(COLLECTION_TERM, "SYN-101", "01");
const STUDY_TITLE = "합성 자료구조 1주차 복습 초안", OTHER_STUDY_TITLE = "합성 운영체제 1주차 복습 초안";
const LATER = { itemId: "notice-2", kind: "notice", title: "합성 공지: 다음 주 실습 자료", body: "합성 공지 본문입니다. 다음 주 실습 자료를 올렸어요.", modifiedAt: "2099-01-02T00:00:00Z" };

// ---------- result bookkeeping ----------
const rows = [];
let current = "";
const record = (kind, label, ok, detail, lane) => {
  rows.push({ run: current, kind, label, ok, detail, lane });
  console.log(`${ok ? " ok " : kind === "target" ? "PENDING " + lane + ":" : "FAIL"} [${current}] ${label}${ok || !detail ? "" : "  — " + String(detail).split("\n")[0].slice(0, 220)}`);
};
async function must(label, fn) {
  try { const v = await fn(); record("must", label, true); return v; }
  catch (e) { record("must", label, false, e.message); return undefined; }
}
async function target(lane, label, fn) {
  try { await fn(); record("target", label, true, null, lane); } catch (e) { record("target", label, false, e.message, lane); }
}

/** One fresh gateway + collector + browser context; signed out, nothing collected. */
async function session(browser, { width, reducedMotion = "no-preference" }) {
  const fixture = studentCollectionFixture(), auditDb = nodeSqlitePort();
  fixture.env.AUDIT = new SqliteAudit(auditDb.sql);
  // U48.1: the gateway runs the offline mapping through the real study worker over the same object store.
  // DP04.43: its model is the production DOMAIN_MODEL binding (the gateway's domain-paid entry → the student's Secret DO),
  // so a collection round builds the 복습 노트 draft for real; only the provider HTTP behind the Secret DO is faked.
  fixture.env.STUDY = { fetch: request => studyService.fetch(request, { OBJECTS: fixture.objects, AUDIT: new ObjectAudit(fixture.objects),
    DOMAIN_MODEL: domainPaidGateway(fixture.env) }) };
  // DP04.39: the school refuses one known-wrong password, so a refused sign-in can be walked through the gate.
  const verify = fixture.env.LMS_VERIFY;
  fixture.env.LMS_VERIFY = { verify: (tenant, user, material) => material.password === "wrong-password"
    ? Promise.resolve({ status: "rejected", reason: "합성 거절: 비밀번호가 맞지 않아요" }) : verify.verify(tenant, user, material) };
  // studentCollectionFixture binds the real digest service (the calendar applies dates from collected bodies) and serves
  // R2-shaped stream bodies (the gateway's bounded lecture reader) since #955: nothing to adapt here.
  const school = fixture.collectorEnv.STUDENT_COLLECTION_SOURCE, state = { expired: false, later: false, video: false, generations: 0, due: null, timed: false,
    round2: false, cancel: false };
  fixture.collectorEnv.STUDENT_COLLECTION_SOURCE = { async open(owner) {
    const opened = await school.open(owner); if (!opened) return null;
    // U31.1: the second round edits one notice's body and renames the assignment, nothing else.
    const items = target => [...(state.round2 ? laterRoundItems(ITEMS[target.sourceId] ?? []) : ITEMS[target.sourceId] ?? []),
      ...(state.later && target.sourceId === "synthetic-source-101" ? [LATER] : []),
      ...(state.video && target.sourceId === "synthetic-source-101" ? [LECTURE_VIDEO] : []),
      ...(state.due && target.sourceId === "synthetic-source-101" ? [state.due] : []),
      ...(state.cancel && target.sourceId === TIMED_COURSE.sourceId ? [CANCEL_NOTICE] : [])];
    return { ...opened,
      async timetable() {
        if (state.expired) throw new CollectionError("reauth_required");
        const read = await opened.timetable();
        if (!state.timed) return read;
        // U29.2 (b): one more course whose period label carries u-Saint's own clock time, on Monday (the page's 오늘).
        return { ...read, capture: { ...read.capture, records: [...read.capture.records, { courseCode: TIMED_COURSE.code, title: TIMED_COURSE.title,
          section: "01", meetings: [{ dayOfWeek: "mon", periodText: TIMED_COURSE.period, room: "합성 실험실" }] }] },
          mappings: [...read.mappings, { term: read.term, courseCode: TIMED_COURSE.code, section: "01", service: "canvas", sourceId: TIMED_COURSE.sourceId }] };
      },
      source: {
        async list(t) { return { items: items(t).map(({ itemId, kind, modifiedAt }) => ({ itemId, kind, modifiedAt })), nextCursor: null }; },
        async body(t, header) {
          const item = items(t).find(i => i.itemId === header.itemId); assert.ok(item);
          return { ...t, ...item, bodyFetched: true, attachments: [], sourceLocator: "https://school.synthetic.invalid/" + item.itemId };
        },
      } };
  } };
  const context = await browser.newContext({ viewport: { width, height: width === 360 ? 740 : width < 500 ? 844 : 900 },
    deviceScaleFactor: 1, reducedMotion, serviceWorkers: "block" });
  await skipStartGate(context); // #1732's gate would cover the app before "connect: the form submits once…"
  const counts = new Map(), blocked = [], errors = [];
  const count = key => counts.get(key) ?? 0;
  const net = { offline: false };
  /** Forwards one browser request to the in-process gateway (also used by a second browser context on this gateway). */
  const forward = async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin || /submit/i.test(url.pathname)) { blocked.push(url.origin + url.pathname); return route.abort(); }
    if (net.offline) return route.abort("internetdisconnected");
    const key = request.method() + " " + url.pathname;
    counts.set(key, count(key) + 1);
    const response = await app.fetch(new Request(url, { method: request.method(), headers: await request.allHeaders(), body: request.postDataBuffer() ?? undefined }), fixture.env);
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  };
  await context.route("**/*", forward);
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  page.setDefaultTimeout(10_000);
  page.on("pageerror", e => errors.push(e.message.slice(0, 200)));
  page.on("console", m => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 200)); });
  /** The student's own generation port: a grounded draft, counted, never a submit. */
  const armDrafts = async () => {
    const cookie = (await context.cookies(origin)).find(c => c.name === "__Host-lms-session");
    assert.ok(cookie, "the gateway issued the app session cookie");
    const owner = await fixture.owner("__Host-lms-session=" + cookie.value);
    const secrets = fixture.env.USER_SECRET, secret = secrets.get(secrets.idFromName(await authorityName("secret", owner.tenantId)));
    secret.assignmentDraftReady = async () => true;
    // The secret DO answers a typed reply since TF01 (608c5e1e); asRpc wraps the model result the way the RPC does.
    secret.generateAssignmentDraft = asRpc(async (_tenant, _user, request) => {
      state.generations++;
      const start = ASSIGNMENT_BODY.indexOf(QUOTE);
      return { provider: "openai", model: "synthetic", effort: request.effort,
        text: JSON.stringify({ body: DRAFT_BODY, evidence: [{ start, end: start + QUOTE.length, text: QUOTE }] }),
        receipt: { providerRequestId: "synthetic", inputTokens: 10, outputTokens: 4, accountedUSD: 0, accounting: "conservative-upper-bound" } };
    });
    return owner;
  };
  /** DP04.43: the student's own gateway key pays for the round's study build. The key is connected through the real
   *  /api/student/ai-key route; the SSU gateway itself (credits and chat completions) is the only fake, answering each
   *  study stage from the evidence it was sent. Returns the chat calls it served. */
  /** DP04.45: one block of each F5-R6 kind per source, as a unit writer that follows HOUSE_FORMAT would answer: a quote
   *  of the source's first line at its exact span, the second line as the professor's words (verbatim, in the body), a
   *  generated explanation and a body summary. The study Worker checks the two verbatim kinds against the source. */
  const studyBlocks = src => {
    const cite = anchor => ({ artifactId: src.artifactId, revisionId: src.revisionId, anchor });
    const [first = "", second = first] = src.text.split("\n").filter(Boolean);
    const start = src.text.indexOf(first);
    // U78: a transcript source arrives with its segment times (build-page.ts), so the professor's words cite the segment
    // that holds them, as the unit instructions ask: a time anchor a real unit writer can emit from what it was sent.
    const said = src.segments?.find(segment => segment.text.trim());
    return [
      { kind: "quote", text: first, locator: src.locator, evidence: cite({ kind: "span", start, end: start + first.length }) },
      said ? { kind: "professor-interpretation", text: said.text.trim(), locator: src.locator,
        evidence: cite({ kind: "time", startSeconds: said.startSeconds, endSeconds: said.endSeconds }) }
        : { kind: "professor-interpretation", text: second, locator: src.locator, evidence: cite({ kind: "body" }) },
      { kind: "generated-interpretation", text: "합성 해설: 이번 주 공지의 요점을 정리했어요.", locator: src.locator, evidence: cite({ kind: "body" }) },
      { kind: "body", text: "합성 복습 본문", locator: src.locator, evidence: cite({ kind: "body" }) },
    ];
  };
  /** DP04.47: F5-R4 markers a unit writer may emit without a professor list (no core-sentence or emphasis): distinct
   *  words of the source's first line, each verbatim in the source (the Worker checks) and in the quote block (where
   *  placement finds them): the first word as evidence, the second as keyword, the last (without its period) as exam point. */
  const studyMarkers = src => {
    const [first = ""] = src.text.split("\n").filter(Boolean);
    const words = first.split(/\s+/).map(w => w.replace(/[.,]$/, "")).filter(Boolean);
    const cite = { artifactId: src.artifactId, revisionId: src.revisionId, anchor: { kind: "body" } };
    return words.length < 3 ? [] : [
      { kind: "evidence", text: words[0], evidence: cite },
      { kind: "keyword", text: words[1], evidence: cite },
      { kind: "exam-point", text: words.at(-1), evidence: cite },
    ];
  };
  const armStudy = async owner => {
    const secret = fixture.env.USER_SECRET.get(fixture.env.USER_SECRET.idFromName(await authorityName("secret", owner.tenantId)));
    const chats = [];
    // as the production Secret DO is built (user-secret-object.ts): the action's app session must still be current
    secret.domainPorts = { sessionCurrent: domainSessionCurrent(fixture.env.USER_IDENTITY) };
    secret.proposalTransport = async (url, init) => {
      if (String(url) === BAZE_CREDITS_URL) return Response.json({ object: "credit_balance",
        monthly_allocated: { quota: 10000, used: 0, remaining: 10000, renewal_date: "2099-02-01T00:00:00+09:00" }, total: { quota: 10000, used: 0, remaining: 10000 } });
      assert.equal(String(url), BAZE_CHAT_URL, "the study build reaches only the gateway's chat completions");
      const body = JSON.parse(String(init?.body)), payload = JSON.parse(body.messages[1].content);
      chats.push(payload.stage);
      const value = payload.stage === "outline" ? { units: [{ unitId: "u1", header: "합성 단원",
          memberArtifactIds: payload.members.map(m => m.artifactId), expectedSelfTest: 0, expectedCheckpoints: 0 }] }
        : payload.stage === "unit" ? { cue: "합성 단서", blocks: payload.sources.flatMap(studyBlocks),
          summary: "합성 복습할 내용", readCheck: "확인", selfTest: [], checkpoints: [], markers: payload.sources.flatMap(studyMarkers) }
        : { title: payload.courseKey === COURSE_101 ? STUDY_TITLE : OTHER_STUDY_TITLE, overview: "합성 개요" };
      return Response.json({ id: "synthetic-study-" + chats.length, object: "chat.completion", model: body.model,
        choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(value) } }],
        usage: { prompt_tokens: 120, completion_tokens: 60 } });
    };
    const sent = await page.evaluate(async key => (await fetch("/api/student/ai-key", { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ key }) })).status, "baze-study-0000");
    assert.equal(sent, 200, "the student's own key is connected through the gateway");
    return chats;
  };
  return { fixture, context, page, state, net, count, counts, blocked, errors, armDrafts, armStudy, forward,
    async close() { await context.close(); fixture.close(); auditDb.close(); } };
}

// ---------- page helpers ----------
let shot = 0;
const snap = async (page, step) => { await page.screenshot({ path: join(OUT, `${current}-${String(++shot).padStart(2, "0")}-${step}.png`) }); };
const visibleText = page => page.evaluate(() => document.body.innerText);
const reply = (page, path, pred = () => true) => page.waitForResponse(r => new URL(r.url()).pathname === path && pred(r), { timeout: 15_000 });
/** Navigates with the visible 주 메뉴 link (side nav at 1440, tab bar on a phone). */
async function go(page, view) {
  const link = page.getByRole("navigation", { name: "주 메뉴" }).locator(`a[href="#${view}"]`).filter({ visible: true }).first();
  if (await link.count()) await link.click(); else await page.evaluate(v => { location.hash = "#" + v; }, view);
  await page.waitForFunction(v => location.hash === "#" + v || (v === "today" && location.hash === ""), view);
  await page.waitForTimeout(350);
}
const accountPanel = page => page.getByRole("region", { name: "학생 계정 연결", exact: true });

/** The whole journey at one width. */
async function flow(browser, width, reducedMotion = "no-preference") {
  const s = await session(browser, { width, reducedMotion }), { page } = s;
  try {
    await page.goto(origin + "/?onboarding=0#settings");
    await must("signed out: the account panel offers 계정 연결 and nothing claims a connection", async () => {
      await accountPanel(page).getByRole("button", { name: "계정 연결", exact: true }).waitFor();
      const text = await visibleText(page);
      assert.doesNotMatch(text, /계정이 연결되어 있어요|LMS 세션 유효/);
    });
    await snap(page, "signed-out");

    // connect: the synthetic school verifies the submitted login; the gateway issues the session
    await must("connect: the form submits once and the account becomes verified", async () => {
      const panel = accountPanel(page);
      await panel.getByRole("button", { name: "계정 연결", exact: true }).click();
      await panel.getByLabel("LMS 아이디").fill("synthetic-student");
      await panel.getByLabel("비밀번호").fill("synthetic-password");
      const [r] = await Promise.all([reply(page, "/api/student/connect"), panel.getByRole("button", { name: "연결하기", exact: true }).click()]);
      assert.equal(r.status(), 200);
      await panel.getByText("synthetic-student 계정이 연결되어 있어요.", { exact: true }).waitFor();
      assert.equal(s.count("POST /api/student/connect"), 1);
      assert.equal(await panel.getByLabel("비밀번호").inputValue().catch(() => ""), "", "the password never stays in the form");
    });
    await snap(page, "verified");
    const owner = await s.armDrafts();
    const runtime = s.fixture.env.USER_RUNTIME.get(s.fixture.env.USER_RUNTIME.idFromName("gateway"));
    const studyChats = await s.armStudy(owner);

    // first collection: only on the student's click
    await must("first collection: nothing collects until 수집 시작, then one collect request", async () => {
      assert.equal(s.count("POST /api/student/collect"), 0);
      const [r] = await Promise.all([reply(page, "/api/student/collect"), accountPanel(page).getByRole("button", { name: "수집 시작", exact: true }).click()]);
      assert.equal((await r.json()).collection.result.status, "collected");
      assert.equal(s.count("POST /api/student/collect"), 1);
    });
    // DP04.43: the 복습 노트 draft comes from this round (gateway → study Worker → the student's own key → provider), not a seed
    const built = await must("first collection: the round builds each course's 복습 노트 draft through the study Worker", async () => {
      const list = await page.evaluate(async () => (await fetch("/api/student/study-drafts", { method: "POST",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "list", requestId: crypto.randomUUID() }) })).json());
      const mine = list.drafts.find(d => d.courseKey === COURSE_101);
      assert.ok(mine, "a draft for 합성 자료구조 exists after the round: " + JSON.stringify(list.drafts.map(d => d.courseKey)));
      assert.equal(mine.state, "draft");
      assert.match(mine.runId, /^study-round:/, "built by the collection round's study run");
      assert.deepEqual([...new Set(studyChats)].sort(), ["final", "outline", "unit"], "outline, unit and final stages went to the provider");
      assert.equal(s.blocked.length, 0, "nothing left the machine");
      return mine;
    });
    // the settings steps start from a student without a connected key, as before
    assert.equal(await page.evaluate(async () => (await fetch("/api/student/ai-key/disconnect", { method: "POST" })).status), 200);

    // 오늘
    await go(page, "today");
    await must("today: the hero counts the timetable and the first inventory (시간표 2과목 · 첫 수집)", async () => {
      await page.locator("#c-hero").filter({ hasText: "시간표 2과목" }).waitFor();
      await page.locator("#c-inbox-count").filter({ hasText: /첫 수집 · 2건/ }).waitFor();
    });
    await must("today: the LCD shows the first inventory count and the measured round", async () => {
      const cells = await page.locator(".lcd .cell").allInnerTexts();
      assert.match(cells[0], /^2\b[\s\S]*첫 수집/); assert.match(cells[1], /2\/2/);
    });
    await must("today: the course strip lists both synthetic courses", async () => {
      for (const name of ["합성 자료구조", "합성 운영체제"]) await page.locator("#c-strip").getByRole("button", { name: new RegExp(name) }).waitFor();
    });
    await must("today: the 마감 LCD cell does not say 연결 전 once the calendar path answered (DP04.1 #916)", async () => {
      const cells = await page.locator(".lcd .cell").allInnerTexts();
      assert.doesNotMatch(cells[2] ?? "", /연결 전/);
    });
    await must("today: the summary does not say 공지·과제 were not read once the inbox answered (DP04.5 #939)", async () => {
      assert.doesNotMatch(await page.locator("#c-daysum").innerText(), /읽어 오지 못해/);
    });
    if (reducedMotion === "reduce") await must("reduced motion: no infinite animation is running on 오늘", async () => {
      const loops = await page.evaluate(() => document.getAnimations().filter(a => a.playState === "running" && a.effect?.getComputedTiming().iterations === Infinity).length);
      assert.equal(loops, 0);
    });
    await must(`today: no horizontal scroll at ${width}px`, async () => {
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "scrollWidth " + await page.evaluate(() => document.documentElement.scrollWidth));
    });
    await snap(page, "today");

    // 새로 온 것 → the exact original → its draft
    const inbox = page.getByRole("region", { name: "새로 온 것", exact: true });
    const card = inbox.locator("article").filter({ hasText: LONG_TITLE });
    await must("inbox: the long Korean assignment title is shown whole, as 과제 (분류 전 or a label read from its body)", async () => {
      await card.getByRole("heading", { name: LONG_TITLE, exact: true }).waitFor();
      assert.match(await card.innerText(), /과제/);
      const box = await card.boundingBox(); assert.ok(box && box.width <= width, "the card fits the viewport");
    });
    await must("inbox: the notice titled '휴강?' is not labelled 휴강 — its body says class runs as usual (body, never title)", async () => {
      const notice = inbox.locator("article").filter({ has: page.getByRole("heading", { name: /^휴강\? 합성 공지/ }) });
      await notice.waitFor();
      const text = (await notice.innerText()).replace(/휴강\? 합성 공지 — 본문을 확인하세요/g, "");
      assert.doesNotMatch(text, /휴강/, text);
    });
    await must("inbox: no raw ISO timestamp is shown on an item (DP04.5 #962)", async () => {
      assert.doesNotMatch(await inbox.innerText(), /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
    });
    const opener = card.getByRole("button", { name: "본문 열기", exact: true });
    const dialog = page.getByRole("dialog", { name: "원문 보기", exact: true });
    let original = null; // DP04.44: the stored original the draft's 근거 spans must resolve to
    await must("notice body: 본문 열기 reads the exact stored original", async () => {
      await opener.scrollIntoViewIfNeeded();
      const [r] = await Promise.all([reply(page, "/api/student/course-notices", x => x.request().postDataJSON()?.action === "read"), opener.click()]);
      const read = r.request().postDataJSON();
      original = { artifactId: read.artifactId, revisionId: read.revisionId, body: (await r.json()).body };
      assert.equal(original.body, ASSIGNMENT_BODY);
      assert.equal(await dialog.locator(".lms-source__text").textContent(), ASSIGNMENT_BODY);
    });
    await snap(page, "original");
    let drafted = null;
    await must("assignment draft: one generation, a grounded draft shown, nothing submitted", async () => {
      const section = dialog.getByRole("region", { name: "과제 초안" });
      const [r] = await Promise.all([reply(page, "/api/student/assignment-drafts"),
        section.getByRole("button", { name: "과제 원문을 내 모델에 보내 초안 만들기" }).click()]);
      assert.equal(r.status(), 200);
      drafted = await r.json();
      await section.getByText(DRAFT_BODY, { exact: true }).waitFor();
      assert.equal(s.state.generations, 1);
      assert.deepEqual(s.blocked, [], "no submit or outside request");
      assert.doesNotMatch(await section.innerText(), /제출했|제출 완료/);
    });
    // DP04.44 (audit card 9): the student sees where the draft came from. Every 과제 원문의 근거 span is listed, and each
    // listed span is an exact span of the stored original the student just read (same artifact, revision and offsets).
    await must("assignment draft: 과제 원문의 근거 lists every cited span, each an exact span of the stored original (DP04.44)", async () => {
      const section = dialog.getByRole("region", { name: "과제 초안" });
      assert.ok(original && drafted, "the original and the draft were read");
      const evidence = drafted.evidence ?? [];
      assert.ok(evidence.length >= 1, "the draft cites at least one span");
      await section.getByRole("heading", { name: "과제 원문의 근거", exact: true }).waitFor();
      const listed = await section.getByRole("heading", { name: "과제 원문의 근거", exact: true })
        .locator("xpath=following-sibling::ul[1]/li").allTextContents();
      assert.deepEqual(listed, evidence.map(span => span.text), "each cited span is listed, in order");
      for (const span of evidence) {
        assert.deepEqual([span.sourceRef.artifactId, span.sourceRef.revisionId], [original.artifactId, original.revisionId], "the span cites the opened original");
        assert.equal(original.body.slice(span.start, span.end), span.text, "the span resolves to the stored original");
      }
      assert.ok(listed.includes(QUOTE));
    });
    // The bare section core mounts sat flush at the dialog's edge (0px) with frameless keys glued together; in C it
    // keeps the original's 20px inset and every key has a face and a gap (css/live.css, tests/web-c-live-polish.test.ts).
    await must("assignment draft: the section keeps the dialog's inset and its keys read as framed, spaced keys", async () => {
      const facts = await dialog.evaluate(d => {
        const section = d.querySelector('section[aria-label="과제 초안"]'), box = d.getBoundingClientRect(), r = section.getBoundingClientRect();
        const keys = [...section.querySelectorAll("button")].filter(b => b.getClientRects().length);
        const frameless = keys.filter(b => { const cs = getComputedStyle(b);
          return cs.backgroundColor === "rgba(0, 0, 0, 0)" && cs.boxShadow === "none" && cs.borderTopStyle === "none"; }).map(b => b.textContent);
        const glued = keys.flatMap(b => {
          const n = b.nextElementSibling;
          if (!n || n.tagName !== "BUTTON" || !n.getClientRects().length) return [];
          const a = b.getBoundingClientRect(), c = n.getBoundingClientRect();
          return Math.abs(a.top - c.top) < 4 && c.left - a.right < 6 ? [`${b.textContent} | ${n.textContent}`] : [];
        });
        return { left: Math.round(r.left - box.left), right: Math.round(box.right - r.right), frameless, glued };
      });
      assert.ok(facts.left >= 16 && facts.right >= 16, `inset ${facts.left}px / ${facts.right}px`);
      assert.deepEqual(facts.frameless, [], "every key has a face or a ring");
      assert.deepEqual(facts.glued, [], "keys on one row keep a gap");
    });
    await snap(page, "draft");
    // #1037: the refinement (PD01, #1003) is its own paid click; the first draft stays and nothing is submitted.
    await must("assignment draft: a refinement can be requested beside the first draft (never submitted) (#1037)", async () => {
      const section = dialog.getByRole("region", { name: "과제 초안" });
      const before = s.state.generations;
      const [r] = await Promise.all([reply(page, "/api/student/assignment-drafts/refine"),
        section.getByRole("button", { name: "이 초안을 내 모델에 한 번 더 보내 다듬기" }).click()]);
      assert.equal(r.status(), 200);
      await section.getByText("다듬은 초안 · 검토 전 · 제출은 직접 해요", { exact: true }).waitFor();
      assert.equal(s.state.generations, before + 1, "one generation for the refinement");
      assert.equal(await section.getByRole("button", { name: "내 강의 노트로 저장", exact: true }).count(), 1, "the first draft stays savable");
      assert.deepEqual(s.blocked, [], "no submit or outside request");
    });
    await must("overlay: Esc closes 원문 보기", async () => {
      await dialog.evaluate(el => {
        window.__sourceCloseObserved = false;
        el.addEventListener("close", () => { window.__sourceCloseObserved = true; }, { once: true });
      });
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      await page.waitForFunction(() => window.__sourceCloseObserved, null, { timeout: 2000 });
    });
    await must("overlay: focus returns to the 본문 열기 opener after Esc", async () => {
      assert.ok(await opener.evaluate(el => el === document.activeElement), "focus on " + await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)));
    });

    // 캘린더 week and month
    await go(page, "calendar");
    await must("calendar: the week view is the default and names the week", async () => {
      await page.locator("#c-cal-seg").getByRole("tab", { name: "주", exact: true }).and(page.locator('[aria-selected="true"]')).waitFor();
    });
    await snap(page, "calendar-week");
    await must("calendar: the applied event from the notice body is listed (2099-01-07)", async () => {
      await page.locator("lms-applied-calendar").getByText(/2099-01-07|1월 7일/).first().waitFor();
    });
    const month = page.locator("#c-cal-seg").getByRole("tab", { name: "월", exact: true });
    await month.click();
    await must("calendar: 월 switches to a month grid (DP04.3 #945)", async () => {
      await month.and(page.locator('[aria-selected="true"]')).waitFor({ timeout: 2500 });
    });
    await snap(page, "calendar-month");
    await calendarDecisionStep({ page, must, reply, go });
    await backStep({ page, must, origin, go });

    // 복습 노트 draft
    await go(page, "notes");
    const study = page.locator(".lms-study-drafts");
    await rateStudyDraft({ s, page, must, reply, snap, owner, runtime, title: STUDY_TITLE, runId: built?.runId ?? "missing" });
    // DP04.43: each course's draft the round built is reviewed (its generated unit is on the card) and confirmed on a held key
    const draftCard = title => study.locator("section").filter({ has: page.locator(":scope > h2", { hasText: title }) });
    // DP04.45 (U51.1 on the journey's own draft): the unit as the round built it, each block labelled by who said it, and a
    // quote opening its 원문 through the study-drafts 'source' action, read back against the collected original.
    const NOTICE_BODY = ITEMS["synthetic-source-101"][0].body;
    await must("study draft (DP04.45): the opened draft shows its cue, blocks labelled 인용 / 교수 해석 / 생성된 해설 / 본문 정리, and the read check", async () => {
      const mine = draftCard(STUDY_TITLE);
      await mine.getByRole("heading", { name: "합성 단원" }).waitFor();
      assert.equal(await mine.locator(".lms-study-cue").first().textContent(), "합성 단서");
      const labels = await mine.locator("[data-study-block] > small").allTextContents();
      for (const label of ["인용 · 교수 발언 그대로", "교수 해석 · 원문 그대로", "생성된 해설", "본문 정리"])
        assert.ok(labels.includes(label), `a block labelled ${label}: ${JSON.stringify(labels)}`);
      assert.equal(await mine.locator(".lms-study-readcheck").first().textContent(), "읽기 확인 · 확인");
    });
    await must("study draft (DP04.45): a quote opens its 원문 through the 'source' action, the cited span marked, the 원문 equal to the stored revision", async () => {
      const mine = draftCard(STUDY_TITLE);
      const open = mine.getByRole("button", { name: "인용 · 교수 발언 그대로 원문 보기" }).first();
      const [r] = await Promise.all([reply(page, "/api/student/study-drafts", x => x.request().postDataJSON()?.action === "source"), open.click()]);
      assert.equal(r.status(), 200);
      const sent = r.request().postDataJSON(), source = await r.json();
      assert.deepEqual(sent.draft, built ? { artifactId: built.draft.artifactId, revisionId: built.draft.revisionId } : sent.draft, "read through the draft that cites it");
      assert.equal(source.text, NOTICE_BODY, "the 원문 is the stored revision of the collected notice");
      const region = mine.getByRole("region", { name: "선택한 블록의 원문" });
      await region.locator("mark").waitFor();
      // the block's own words: U51.2 follows each marked span with its spoken label, which is not part of the quote
      const quote = await mine.locator("[data-study-kind=quote] blockquote").first()
        .evaluate(el => { const copy = el.cloneNode(true); copy.querySelectorAll("[data-marker-label]").forEach(n => n.remove()); return copy.textContent; });
      assert.equal(await region.locator("mark").textContent(), quote, "the cited span is the marked text");
      assert.ok(NOTICE_BODY.includes((await region.locator("p").first().textContent()).replace(/…/g, "")), "the shown 원문 is the stored text");
      await region.getByRole("button", { name: "원문 닫기" }).click();
      assert.ok(await open.evaluate(el => el === document.activeElement), "closing returns focus to the block's 원문 보기");
    });
    // U78: the transcript-citing 교수 해석 is proven after the lecture comparison step below, once the lecture is transcribed.
    // DP04.55 (005 F5-R1, F5-R7): only evidence-backed blocks exist. The study Worker refuses a unit whose block has no
    // evidence (tests/study-page-grounding.test.ts), and nothing on either round-built draft is shown without its source.
    await must("study draft (DP04.55): no block without evidence reaches the page; every block opens its 원문 and none reads 근거 없음", async () => {
      for (const title of [STUDY_TITLE, OTHER_STUDY_TITLE]) {
        const card = draftCard(title);
        await card.getByRole("heading", { name: "합성 단원" }).waitFor();
        const blocks = card.locator("[data-study-block]");
        assert.ok(await blocks.count() >= 1, `${title} has blocks`);
        const unsourced = await blocks.evaluateAll(nodes => nodes.filter(n => !n.querySelector("button[aria-label$='원문 보기']")
          && !/교재 p\.\d+/.test(n.textContent ?? "")).map(n => n.textContent));
        assert.deepEqual(unsourced, [], `every block of ${title} links its source`);
        assert.equal(await card.getByText("근거 없음").count(), 0, `${title} shows no evidence-less label`);
      }
    });
    // DP04.47 (U51.2 on the journey's own draft): the round's unit carries F5-R4 markers; each is placed in the body with its
    // label in words, the exam point has its margin note, the legend names the kinds, and the list opens each one's 원문.
    await must("study draft (DP04.47): the round's markers are placed with spoken labels, an exam-point note, a legend and 원문 from the list", async () => {
      const mine = draftCard(STUDY_TITLE);
      const placed = mine.locator("[data-study-block] [data-study-marker]");
      await placed.first().waitFor({ timeout: 10_000 });
      const kinds = await placed.evaluateAll(nodes => nodes.map(n => n.getAttribute("data-marker-kind")));
      for (const kind of ["keyword", "evidence", "exam-point"]) assert.ok(kinds.includes(kind), `a placed ${kind} marker: ${JSON.stringify(kinds)}`);
      const said = await placed.evaluateAll(nodes => nodes.map(n => [n.getAttribute("data-marker-kind"), n.nextElementSibling?.matches("span.lms-sr[data-marker-label]") ? n.nextElementSibling.textContent : null]));
      assert.deepEqual(Object.fromEntries(said), { keyword: "(대표 키워드)", evidence: "(근거·예시)", "exam-point": "(시험 포인트)" }, "each marked span is followed by its label in words");
      const exam = await mine.locator("[data-study-block] [data-study-marker][data-marker-kind=exam-point]").first().textContent();
      assert.equal(await mine.locator(".lms-mk-margin[data-marker-kind=exam-point]").first().textContent(), "★ 시험 포인트 · " + exam);
      assert.equal(await mine.locator("[data-study-legend]").count(), 1, "one legend per draft card");
      const legend = await mine.locator("[data-study-legend]").textContent();
      for (const word of ["근거·예시", "대표 키워드", "시험 포인트"]) assert.ok(legend.includes(word), `the legend names ${word}: ${legend}`);
      assert.equal(await mine.locator("[data-study-marker-unplaced]").count(), 0, "every marker is found verbatim in the body");
      const list = mine.locator("details[data-study-marker-list]").first();
      await list.locator("summary").click();
      const row = list.locator("li[data-study-marker-item]").filter({ hasText: "대표 키워드 · " }).first();
      const [r] = await Promise.all([reply(page, "/api/student/study-drafts", x => x.request().postDataJSON()?.action === "source"),
        row.getByRole("button", { name: "대표 키워드 원문 보기" }).click()]);
      assert.equal(r.status(), 200);
      assert.equal((await r.json()).text, NOTICE_BODY, "the marker's 원문 is the stored revision of the collected notice");
      await mine.getByRole("region", { name: "선택한 블록의 원문" }).getByRole("button", { name: "원문 닫기" }).click();
    });
    await must("study draft: the round's draft shows its generated unit and confirms only on a held key", async () => {
      const mine = draftCard(STUDY_TITLE);
      await mine.getByRole("heading", { name: STUDY_TITLE }).waitFor();
      await mine.getByRole("heading", { name: "합성 단원" }).waitFor();
      await mine.getByText("합성 복습할 내용", { exact: true }).waitFor();
      const hold = mine.getByRole("button", { name: "길게 눌러 확정" });
      await hold.focus(); await page.keyboard.press("Space");
      assert.equal(s.count("POST /api/student/study-drafts") >= 1, true);
      const before = s.count("POST /api/student/study-drafts");
      await page.waitForTimeout(300); assert.equal(s.count("POST /api/student/study-drafts"), before, "a tap does not confirm");
      await page.keyboard.down("Space");
      await mine.getByText("확정됨 · 이 초안의 복습 노트를 저장했어요.").waitFor();
      await page.keyboard.up("Space");
    });
    await must("study draft: the other course's draft from the same round confirms the same way", async () => {
      const other = draftCard(OTHER_STUDY_TITLE);
      await other.getByRole("heading", { name: "합성 단원" }).waitFor();
      await other.getByRole("button", { name: "길게 눌러 확정" }).focus();
      await page.keyboard.down("Space");
      await other.getByText("확정됨 · 이 초안의 복습 노트를 저장했어요.").waitFor();
      await page.keyboard.up("Space");
    });
    await snap(page, "notes");

    // 과목 lectures
    await go(page, "courses");
    await must("courses: both synthetic courses have a card", async () => {
      for (const name of ["합성 자료구조", "합성 운영체제"]) await page.locator("#v-courses").getByText(name, { exact: true }).first().waitFor();
    });
    await classTimesHonestStep({ page, must, go, courseId: COURSE_101 });
    await must("course lectures: 강의 조회 asks the gateway once and says honestly what is stored", async () => {
      const panel = page.getByRole("region", { name: "저장된 강의 자료" });
      await panel.getByRole("combobox").selectOption({ label: "합성 자료구조" });
      const [r] = await Promise.all([reply(page, "/api/student/lectures"), panel.getByRole("button", { name: "강의 조회" }).click()]);
      assert.equal(r.status(), 200);
      await page.waitForTimeout(300);
      assert.match(await panel.innerText(), /저장된 강의가 없|강의가 없|전사/);
    });
    await must("courses: a first collection's card does not say 새 항목 모름 when the first inventory was read (DP04.1 #916)", async () => {
      assert.doesNotMatch(await page.locator("#v-courses").innerText(), /모름 \(0 아님\)/);
    });
    await snap(page, "courses");

    // 설정 usage
    await go(page, "settings");
    await must("settings: today's usage reads honestly (사용량)", async () => {
      assert.match(await visibleText(page), /사용량/);
    });
    await snap(page, "settings");
    const ownSecret = s.fixture.env.USER_SECRET.get(s.fixture.env.USER_SECRET.idFromName(await authorityName("secret", owner.tenantId)));
    const providers = armProviders(ownSecret), google = await armGoogle(s.fixture, ownSecret, s.context, origin,
      request => app.fetch(request, s.fixture.env));
    await settingsSteps({ s, page, must, target, reply, snap, courseId: COURSE_101, providers, google });
    await secondDeviceStep({ s, page, browser, must, target, reply, snap, origin, width, heading: LONG_TITLE, courseId: COURSE_101 });
    await boardQuizStep({ page, must, reply, go, courseId: COURSE_101, calls: armQuiz(ownSecret, asRpc) });
    await quizDiagnosisStep({ page, must, reply, go });
    await go(page, "settings"); // the recording steps start on 설정
    // DP04.44: the textbook spells one word the way the lecturer meant it ("정사"); the synthetic STT hears "전사", one
    // letter apart. The span still maps (4 of the anchor's 6 bigrams are heard), and the review gets a real STT proposal.
    await seedCourseMaterial(s.fixture, owner, COURSE_101, TEXTBOOK_TEXT);
    const speechCalls = armSpeech(s.fixture, owner, ownSecret, providers);
    await recordingSteps({ page, must, reply, snap, calls: speechCalls, courseId: COURSE_101, courseTitle: "합성 자료구조", meetingDate: "2099-01-05" });
    await liveRecordingStep({ page, must, reply, snap, calls: speechCalls });
    await lectureComparisonStep({ s, page, must, target, reply, snap, go, accountPanel, owner, courseId: COURSE_101, courseTitle: "합성 자료구조" });
    // U78 (re-pointed from DP04.55): the lecture's finished transcript joins its week's 복습 노트 at the next collection, and
    // the rebuilt draft's 교수 해석 cites the transcript at the spoken time. The student's own key pays, as in the first round.
    await must("study draft: a 교수 해석 block citing a transcript opens its 원문 at the cited time", async () => {
      const transport = ownSecret.proposalTransport;
      const chats = await s.armStudy(owner);
      try {
        await go(page, "settings");
        const [r] = await Promise.all([reply(page, "/api/student/collect"), accountPanel(page).getByRole("button", { name: "다시 수집", exact: true }).click()]);
        assert.equal((await r.json()).collection.result.status, "collected");
        assert.ok(chats.includes("unit"), "the transcript's week was rebuilt through the study Worker");
        const list = await page.evaluate(async () => (await fetch("/api/student/study-drafts", { method: "POST",
          headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "list", requestId: crypto.randomUUID() }) })).json());
        const mine = list.drafts.find(d => d.courseKey === COURSE_101);
        const talk = mine?.sourceMap.find(ref => ref.artifactId.startsWith(`transcript/${COURSE_101}/`));
        assert.ok(talk, "the rebuilt draft cites the lecture transcript: " + JSON.stringify(mine?.sourceMap));
        const timed = mine.units.flatMap(u => u.body).find(b => b.kind === "professor-interpretation" && b.evidence.artifactId === talk.artifactId);
        assert.deepEqual(timed?.evidence.anchor, { kind: "time", startSeconds: 0, endSeconds: 30 });
        await go(page, "notes");
        const card = draftCard(STUDY_TITLE);
        const block = card.locator("[data-study-kind=professor-interpretation]").filter({ hasText: timed.text }).last();
        const [opened] = await Promise.all([reply(page, "/api/student/study-drafts", x => x.request().postDataJSON()?.action === "source"
          && x.request().postDataJSON()?.evidence?.artifactId === talk.artifactId), block.getByRole("button", { name: /원문 보기/ }).click()]);
        assert.equal(opened.status(), 200);
        const region = card.getByRole("region", { name: "선택한 블록의 원문" });
        await region.getByText("00:00–00:30").first().waitFor();
        assert.ok((await region.innerText()).includes(timed.text), "the 원문 is the transcript's own words at that time");
        await region.getByRole("button", { name: "원문 닫기" }).click();
      } finally {
        assert.equal(await page.evaluate(async () => (await fetch("/api/student/ai-key/disconnect", { method: "POST" })).status), 200);
        ownSecret.proposalTransport = transport;
      }
    });
    await go(page, "settings");
    await textbookStep({ page, must, snap, go, courseName: "합성 자료구조", materialText: TEXTBOOK_TEXT });

    // U31.1: a second collection round shows a new notice as 새로 and an edited body as changed; a renamed title is neither
    await laterRoundStep({ s, page, must, reply, go, accountPanel, later: LATER, renamed: LONG_TITLE });

    // a later round: the school login expired
    s.state.expired = true;
    await must("later round: 다시 수집 records reauth_required and keeps the earlier timetable", async () => {
      const [r] = await Promise.all([reply(page, "/api/student/collect"), accountPanel(page).getByRole("button", { name: "다시 수집", exact: true }).click()]);
      const body = await r.json();
      assert.equal(body.collection.fault, "reauth_required");
      await accountPanel(page).getByText("수집하려면 학교 로그인 확인이 필요해요.", { exact: true }).waitFor();
    });
    await go(page, "today");
    await must("later round: today keeps both courses and raises the login need", async () => {
      for (const name of ["합성 자료구조", "합성 운영체제"]) await page.locator("#c-strip").getByRole("button", { name: new RegExp(name) }).waitFor();
      // the side pill at desktop width, the 오늘 tab's badge on a phone
      await page.locator("#c-need-count, #c-tab-need").filter({ visible: true }).filter({ hasText: "1" }).first().waitFor();
    });
    await snap(page, "reauth-today");
    await must("re-auth: the need opens the login gate with the id kept and an empty password", async () => {
      const needs = page.locator("#v-today").getByRole("region", { name: "지금 필요해요", exact: true });
      await needs.getByRole("button", { name: "로그인 다시 확인하러 가기", exact: true }).click();
      const gate = page.getByRole("dialog").filter({ has: page.getByLabel("LMS 아이디", { exact: true }) });
      assert.equal(await gate.getByLabel("LMS 아이디", { exact: true }).inputValue(), "synthetic-student");
      assert.equal(await gate.getByLabel("비밀번호", { exact: true }).inputValue(), "");
      assert.equal(s.count("POST /api/student/connect"), 1, "opening the gate does not resubmit");
    });
    await snap(page, "reauth-gate");
    s.state.expired = false;
    const collectsBeforeReauth = s.count("POST /api/student/collect");
    await must("re-auth: submitting the password verifies again without collecting by itself", async () => {
      const gate = page.getByRole("dialog").filter({ has: page.getByLabel("LMS 아이디", { exact: true }) });
      await gate.getByLabel("비밀번호", { exact: true }).fill("synthetic-password");
      const [r] = await Promise.all([reply(page, "/api/student/connect"), gate.getByRole("button", { name: "연결하기", exact: true }).click()]);
      assert.equal(r.status(), 200);
      assert.equal(s.count("POST /api/student/collect"), collectsBeforeReauth, "re-auth never starts a collection");
    });
    await snap(page, "reauth-done");
    await capReachedStep({ page, must, reply, go, secret: ownSecret, owner });
    await snap(page, "cap-reached");
    await signOutStep({ s, page, must, target, reply, snap, origin, go, accountPanel, heading: LATER.title });
    await must("no page errors, nothing left the origin", async () => {
      assert.deepEqual(s.errors, []); assert.deepEqual(s.blocked, []);
    });
  } finally { await s.close(); }
}

/** A connected, collected session through the gateway's own requests (connect + collect), the cookie in the browser. */
async function collected(browser, width, prep) {
  const s = await session(browser, { width });
  prep?.(s);
  const cookie = await s.fixture.connect();
  assert.equal((await s.fixture.request("/api/student/collect", cookie, {})).status, 200);
  await s.context.addCookies([{ name: "__Host-lms-session", value: cookie.slice(cookie.indexOf("=") + 1), url: origin, secure: true, httpOnly: true, sameSite: "Strict" }]);
  await s.page.goto(origin + "/?onboarding=0#today");
  await s.page.locator("#c-hero").filter({ hasText: /시간표 [23]과목/ }).waitFor();
  await s.page.getByRole("region", { name: "새로 온 것", exact: true }).getByRole("heading", { name: LONG_TITLE }).waitFor();
  return s;
}
/** The focused element's accessible-ish name: aria-label, else its text, else title. */
const focused = page => page.evaluate(() => {
  const el = document.activeElement; if (!el || el === document.body) return "";
  return (el.getAttribute("aria-label") || el.textContent || el.getAttribute("title") || el.tagName).replace(/\s+/g, " ").trim().slice(0, 60);
});

/** Keyboard only: Tab order reaches the primary actions; Enter opens; Esc closes and focus returns to the opener. */
async function keys(browser) {
  const s = await collected(browser, 1440), { page } = s;
  try {
    await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    const order = [];
    for (let i = 0; i < 120; i++) { await page.keyboard.press("Tab"); order.push(await focused(page)); }
    const at = re => order.findIndex(n => re.test(n));
    await must("keys: Tab reaches every 주 메뉴 entry", async () => {
      for (const name of ["오늘", "보드", "노트", "캘린더", "과목", "설정"]) assert.ok(at(new RegExp("^" + name)) >= 0, `${name} not reached: ${order.slice(0, 30).join(" | ")}`);
    });
    await must("keys: Tab reaches 본문 열기 in 새로 온 것", async () => { assert.ok(at(/^본문 열기$/) >= 0, order.join(" | ")); });
    await must("keys: the needs band / main content comes before the inbox's rows in Tab order (no 30+ stops first)", async () => {
      assert.ok(at(/^본문 열기$/) <= 30, `본문 열기 is stop #${at(/^본문 열기$/) + 1}`);
    });
    // open the original with the keyboard, then Esc
    const opener = page.getByRole("region", { name: "새로 온 것", exact: true }).locator("article").filter({ hasText: LONG_TITLE }).getByRole("button", { name: "본문 열기" });
    await opener.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "원문 보기", exact: true });
    await must("keys: Enter on 본문 열기 opens 원문 보기 with focus inside it", async () => {
      await dialog.locator(".lms-source__text").filter({ hasText: QUOTE }).waitFor();
      assert.ok(await dialog.evaluate(d => d.contains(document.activeElement)), "focus is on " + await focused(page));
    });
    await snap(page, "keys-original");
    await page.keyboard.press("Escape");
    await must("keys: Esc closes 원문 보기", async () => { await dialog.waitFor({ state: "hidden" }); });
    await must("keys: focus returns to 본문 열기 after Esc", async () => {
      assert.ok(await opener.evaluate(el => el === document.activeElement), "focus is on " + await focused(page));
    });
    // the command palette
    const search = page.getByRole("button", { name: /찾기/ }).filter({ visible: true }).first();
    await search.focus(); await page.keyboard.press("Enter");
    const palette = page.getByRole("dialog").filter({ visible: true }).first();
    await must("keys: the 찾기 · 실행 · 묻기 palette opens from the keyboard", async () => { await palette.waitFor(); });
    await snap(page, "keys-palette");
    await page.keyboard.press("Escape");
    await must("keys: Esc closes the palette", async () => { await page.waitForFunction(() => ![...document.querySelectorAll("dialog[open], [role=dialog]")].some(d => d.checkVisibility?.())); });
    await must("keys: focus returns to the 찾기 button after the palette closes (DP04.2 #922)", async () => {
      assert.ok(await search.evaluate(el => el === document.activeElement), "focus is on " + await focused(page));
    });
    await must("keys: no page errors", async () => { assert.deepEqual(s.errors, []); });
  } finally { await s.close(); }
}

/** DP04.27: a session that ends mid-save, once for an assignment draft and once for a course note. Each ends its account's
 *  session for good (a new sign-in is a new account today), so each runs in its own collected session. */
async function expiry(browser) {
  const a = await collected(browser, 1440);
  try {
    const owner = await a.armDrafts();
    const opener = a.page.getByRole("region", { name: "새로 온 것", exact: true }).locator("article").filter({ hasText: LONG_TITLE }).getByRole("button", { name: "본문 열기", exact: true });
    await draftExpiryStep({ s: a, page: a.page, must, target, reply, origin, owner, opener,
      dialog: a.page.getByRole("dialog", { name: "원문 보기", exact: true }), draftBody: DRAFT_BODY });
    await snap(a.page, "expiry-draft");
  } finally { await a.close(); }
  const b = await collected(browser, 1440);
  try {
    const owner = await b.fixture.owner(await b.context.cookies(origin).then(c => "__Host-lms-session=" + c.find(x => x.name === "__Host-lms-session").value));
    await go(b.page, "settings");
    await noteExpiryStep({ s: b, page: b.page, must, target, reply, origin, owner, courseId: COURSE_101 });
    await snap(b.page, "expiry-note");
    await must("expiry: no page errors", async () => { assert.deepEqual([...b.errors], []); });
  } finally { await b.close(); }
}

/** U33a: the reminder pane over a notice whose explicit deadline the real digest confirms, two days from the server's clock. */
async function reminders(browser) {
  const due = dueNotice(), { date, ...item } = due;
  const s = await collected(browser, 1440, x => { x.state.due = item; });
  try {
    await remindersStep({ page: s.page, must, reply, go, courseName: "합성 자료구조", due: date });
    await snap(s.page, "reminders");
    await must("reminders: no page errors", async () => { assert.deepEqual([...s.errors], []); });
  } finally { await s.close(); }
}

/** TF01.1–TF01.3: a failed assignment draft and the student's retry, and a collection-started study run, in 실행 기록. */
async function runs(browser) {
  const s = await collected(browser, 1440);
  try {
    const owner = await s.armDrafts();
    const secrets = s.fixture.env.USER_SECRET, secret = secrets.get(secrets.idFromName(await authorityName("secret", owner.tenantId)));
    let calls = 0;
    secret.generateAssignmentDraft = asRpc(async (_tenant, _user, request) => {
      calls++;
      if (calls === 1) throw new ModelFault("provider_failed", "synthetic upstream 500");
      const start = ASSIGNMENT_BODY.indexOf(QUOTE);
      return { provider: "openai", model: "synthetic", effort: request.effort,
        text: JSON.stringify({ body: DRAFT_BODY, evidence: [{ start, end: start + QUOTE.length, text: QUOTE }] }),
        receipt: { providerRequestId: "synthetic", inputTokens: 10, outputTokens: 4, accountedUSD: 0.5, accounting: "conservative-upper-bound" },
        settled: { route: "openai-api-key", settledUSD: 0.004, native: null, inputTokens: 10, outputTokens: 4 } };
    });
    // a study draft a collection round built yesterday (KST), as the study builder records it
    recordStudyRun(s.fixture, owner, "collection-study", kstDate(-1));
    const opener = s.page.getByRole("region", { name: "새로 온 것", exact: true }).locator("article").filter({ hasText: LONG_TITLE }).getByRole("button", { name: "본문 열기", exact: true });
    await runHistoryStep({ page: s.page, must, reply, go, opener, dialog: s.page.getByRole("dialog", { name: "원문 보기", exact: true }),
      draftBody: DRAFT_BODY, calls: () => calls });
    await snap(s.page, "runs");
    await must("runs: no page errors", async () => { assert.deepEqual([...s.errors], []); });
  } finally { await s.close(); }
}

/** U29.2 (#1441): the timetable with one more course whose period label carries u-Saint's clock time. */
async function times(browser) {
  // U52: the timed course also carries a notice whose body cancels today's class. Its classification is armed only after
  // the U29.2 musts, so those read the class as scheduled; then the inbox read classifies the body and the class is 휴강.
  const s = await collected(browser, 1440, x => { x.state.timed = true; x.state.cancel = true; x.fixture.env.DIGEST = classifyingDigest(x.fixture.objects); });
  try {
    await classTimesSteps({ page: s.page, must, go });
    await snap(s.page, "times");
    const cookie = (await s.context.cookies(origin)).find(c => c.name === "__Host-lms-session");
    await armNoticeClassification(s.fixture, cookie.value);
    await classCancelStep({ page: s.page, must, go });
    await snap(s.page, "times-cancel");
    await classCancelLaterRoundStep({ page: s.page, must, go,
      collectAgain: () => s.fixture.request("/api/student/collect", "__Host-lms-session=" + cookie.value, {}) });
    await must("times: no page errors", async () => { assert.deepEqual([...s.errors], []); });
  } finally { await s.close(); }
}

/** Offline mid-session, then back online. */
async function offline(browser) {
  const s = await collected(browser, 1440), { page } = s;
  try {
    s.net.offline = true; await s.context.setOffline(true);
    const before = [...s.counts.values()].reduce((a, b) => a + b, 0);
    await go(page, "calendar"); await go(page, "today");
    await page.waitForTimeout(600);
    await must("offline: the already-read inbox and timetable stay on screen", async () => {
      await page.getByRole("region", { name: "새로 온 것", exact: true }).getByRole("heading", { name: LONG_TITLE }).waitFor();
      await page.locator("#c-hero").filter({ hasText: "시간표 2과목" }).waitFor();
    });
    await must("offline: the page says it is offline (오프라인 / 인터넷 연결) (DP04.5 #927)", async () => {
      assert.match(await visibleText(page), /오프라인|인터넷 연결/);
    });
    await snap(page, "offline");
    // event-driven (#860): the page re-reads after its own reconnect settle, so wait for that request (bounded), not a sleep
    // a response, not the request event: the route handler (which counts) has run by the time it resolves
    const reread = page.waitForResponse(r => new URL(r.url()).pathname.startsWith("/api/student/"), { timeout: 10_000 }).catch(() => null);
    s.net.offline = false; await s.context.setOffline(false);
    await must("online: coming back online re-reads the student state (DP04.5 #927)", async () => {
      assert.ok(await reread, "no request within 10 s of the online event");
      assert.ok([...s.counts.values()].reduce((a, b) => a + b, 0) > before);
    });
    await must("online: the offline notice is gone once the re-read answered", async () => {
      await page.waitForFunction(() => !/오프라인|인터넷 연결이 끊/.test(document.body.innerText), null, { timeout: 10_000 });
    });
    await must("online: a reload renders the full state again", async () => {
      await page.reload();
      await page.locator("#c-hero").filter({ hasText: "시간표 2과목" }).waitFor();
      await page.getByRole("region", { name: "새로 온 것", exact: true }).getByRole("heading", { name: LONG_TITLE }).waitFor();
    });
    await snap(page, "online");
    await must("offline: no page errors", async () => { assert.deepEqual(s.errors, []); });
  } finally { await s.close(); }
}

await mkdir(OUT, { recursive: true });
const originalFetch = globalThis.fetch;
let outbound = 0;
globalThis.fetch = async () => { outbound++; throw new Error("external network forbidden"); };
const browser = await chromium.launch({ headless: true, args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND",
  // Chromium's synthetic microphone for the live-recording step; no real device or permission prompt.
  "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
try {
  if (ONLY.includes("flow")) for (const w of WIDTHS) { current = `flow-${w}`; shot = 0; await flow(browser, w); }
  if (ONLY.includes("reduced")) { current = "reduced-1440"; shot = 0; await flow(browser, 1440, "reduce"); }
  if (ONLY.includes("keys")) { current = "keys-1440"; shot = 0; await keys(browser); }
  if (ONLY.includes("offline")) { current = "offline-1440"; shot = 0; await offline(browser); }
  if (ONLY.includes("expiry")) { current = "expiry-1440"; shot = 0; await expiry(browser); }
  if (ONLY.includes("reminders")) { current = "reminders-1440"; shot = 0; await reminders(browser); }
  if (ONLY.includes("runs")) { current = "runs-1440"; shot = 0; await runs(browser); }
  if (ONLY.includes("times")) { current = "times-1440"; shot = 0; await times(browser); }
} finally { await browser.close(); globalThis.fetch = originalFetch; }
current = "server"; record("must", "the server made no outbound request", outbound === 0, `outbound=${outbound}`);
const failed = rows.filter(r => !r.ok && r.kind === "must"), pending = rows.filter(r => !r.ok && r.kind === "target");
await writeFile(join(OUT, "report.json"), JSON.stringify({ when: new Date().toISOString(), rows }, null, 2));
if (pending.length) console.log(`\nPENDING targets (not failures):\n` + [...new Set(pending.map(r => `  PENDING ${r.lane}: ${r.label}`))].join("\n"));
console.log(`\n${rows.filter(r => r.ok).length}/${rows.length} ok · ${failed.length} failed · ${pending.length} pending · report ${join(OUT, "report.json")}`);
process.exit(failed.length ? 1 : 0);
