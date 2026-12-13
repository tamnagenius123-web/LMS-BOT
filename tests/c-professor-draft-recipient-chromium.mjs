// U85 · Option C 설정 · Google Workspace: a professor draft from a Gmail thread is addressed to the professor, not the
// student, and a thread longer than the gateway's 20 citations still gets a draft. Over the built app at 1440 and 390;
// the student's session and other reads go to the actual gateway (synthetic fixture), only the workspace routes answer
// from a fake gateway that enforces the real draft bound (1–20 cited sources). Nothing leaves the process.
// Run after `node apps/web/build.mjs` with: node --import tsx tests/c-professor-draft-recipient-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import gateway from "../workers/gateway/src/index.ts";
import { withStudentWeb } from "../workers/gateway/src/web-serving.ts";
import { studentLectureNoticesFixture } from "./student-lecture-notices-fixture.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const app = withStudentWeb(gateway, () => html), origin = "https://fixture.invalid";
const originalFetch = globalThis.fetch;
let outbound = 0;
globalThis.fetch = async () => { outbound++; throw new Error("external network forbidden"); };
const browser = await chromium.launch({ headless: true, executablePath: process.env.LMS_CHROMIUM_BIN,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
const OPS = ["driveUpload", "gmailRead", "professorDraft", "calendarCreate"];
const PROF = "prof.kim@example.edu", ME = "student@example.com";
const mail = (n, fromSelf) => ({ messageId: "m" + n, threadId: "18c0ffee", senderAddress: fromSelf ? ME : PROF,
  senderName: fromSelf ? null : "Prof. Kim", subject: n === 1 ? "기말 과제 안내" : "Re: 기말 과제 안내",
  sentAt: new Date(Date.UTC(2026, 11, 1, n)).toISOString(), sourceHash: "h" + n, epistemicStatus: "sender-statement-unconfirmed", fromSelf });
// 25 mails: the professor wrote m1 and m3, the student everything else, the last mail included
const LONG = Array.from({ length: 25 }, (_, i) => mail(i + 1, !(i + 1 === 1 || i + 1 === 3)));
const MINE = [mail(1, true), mail(2, true)];

function fakeGateway(messages) {
  const s = { drafts: [], calls: [] };
  async function handle(path, method, body) {
    s.calls.push(`${method} ${path}`);
    // a recorded draft shows as its receipt, as the real status read does
    if (path === "/api/student/workspace-proof") return [200, { status: "ok", operations: OPS.map(operation =>
      operation === "professorDraft" && s.drafts.length
        ? { operation, status: "verified", reason: "receipt", recordedAt: 1765584000000, remoteId: "r-draft-1" }
        : { operation, status: "missing", reason: "no_receipt", recordedAt: null, remoteId: null }) }];
    if (path === "/api/student/workspace/pick/threads")
      return [200, { status: "ok", threads: [{ threadId: "18c0ffee", subject: "기말 과제 안내", date: "2026-12-12T00:00:00.000Z", sender: "Prof. Kim" }] }];
    if (path === "/api/student/workspace/pick/folders") return [200, { status: "ok", folders: [] }];
    if (path === "/api/student/workspace/pick/recordings") return [200, { status: "ok", recordings: [] }];
    if (path === "/api/student/calendar") return [200, { events: [], cursor: null }];
    if (path === "/api/student/workspace/proof/gmail-read")
      return [200, { status: "ok", threadId: body.threadId, dateCandidates: 0, messages }];
    if (path === "/api/student/workspace/proof/professor-draft") {
      // the gateway's draftRequest bound: 1–20 cited sources, or 400
      if (!Array.isArray(body.citedSources) || body.citedSources.length < 1 || body.citedSources.length > 20) return [400, { status: "bad_request" }];
      assert.equal("send" in body, false);
      s.drafts.push(body);
      return [200, { status: "ok", draftKey: "d1", remoteDraftId: "r-draft-1" }];
    }
    return null;
  }
  return { s, handle };
}

try {
  const f = await studentLectureNoticesFixture({ notices: 1 });
  async function open(messages, width, height) {
    const fake = fakeGateway(messages);
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", serviceWorkers: "block" });
    await context.addCookies([{ name: "__Host-lms-session", value: "q".repeat(43), url: origin, secure: true, httpOnly: true, sameSite: "Strict" }]);
    const errors = [];
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) { outbound++; return route.abort(); }
      if (url.pathname.startsWith("/api/student/workspace") || (url.pathname === "/api/student/calendar" && request.postData()?.includes('"workspace-'))) {
        const out = await fake.handle(url.pathname, request.method(), JSON.parse(request.postData() || "{}"));
        if (out) return route.fulfill({ status: out[0], json: out[1] });
      }
      const response = await app.fetch(new Request(url, { method: request.method(), headers: await request.allHeaders(), body: request.postData() }), f.env);
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    });
    const page = await context.newPage(); page.setDefaultTimeout(10_000);
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(origin + "/?ui=c&onboarding=0#settings");
    const pane = page.getByRole("region", { name: "Google Workspace" });
    await pane.waitFor();
    const op = name => pane.getByRole("group", { name });
    const gmail = op("Gmail 스레드 읽기");
    await gmail.getByLabel(/Gmail 스레드/).selectOption("18c0ffee");
    await gmail.getByRole("button", { name: "이 스레드 읽기" }).click();
    const draft = op("교수님 메일 초안");
    await draft.getByLabel("받는 사람").waitFor();
    const noHScroll = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${width}: no horizontal scroll`);
    return { context, page, draft, fake, errors, noHScroll };
  }

  for (const [width, height] of [[1440, 900], [390, 844]]) {
    // 1. A 25-mail thread the student answered last: the draft goes to the professor and cites 20, including m3.
    let t = await open(LONG, width, height);
    assert.equal(await t.draft.getByLabel("받는 사람").inputValue(), PROF, `${width}: addressed to the professor, not the student`);
    assert.equal(await t.draft.getByLabel("제목").inputValue(), "Re: 기말 과제 안내");
    await t.draft.getByText("읽은 메일 25통 중 최근 20통").waitFor();
    await t.draft.getByLabel("본문").fill("교수님, 제출 기한을 여쭙니다.");
    await t.draft.getByRole("button", { name: "초안 만들기" }).click();
    await t.draft.getByText("r-draft-1").waitFor();
    const [sent] = t.fake.s.drafts;
    assert.deepEqual(sent.to, [PROF]);
    assert.equal(sent.citedSources.length, 20);
    assert.deepEqual(sent.citedSources.map(c => c.messageId), ["m3", ...Array.from({ length: 19 }, (_, i) => "m" + (i + 7))]);
    await t.noHScroll();
    assert.deepEqual(t.errors, []);
    await t.context.close();

    // 2. A thread with only the student's own mails: no recipient is guessed, the form says why, and nothing is sent
    //    until the student types one.
    t = await open(MINE, width, height);
    assert.equal(await t.draft.getByLabel("받는 사람").inputValue(), "", `${width}: never addressed to the student`);
    await t.draft.getByText("이 스레드에는 교수님이 보낸 메일이 없어요 · 받는 사람을 직접 입력해 주세요.").waitFor();
    await t.draft.getByLabel("본문").fill("교수님께");
    await t.draft.getByRole("button", { name: "초안 만들기" }).click();
    assert.equal(t.fake.s.calls.some(c => c.includes("professor-draft")), false, "an empty 받는 사람 is not submitted");
    await t.draft.getByLabel("받는 사람").fill(PROF);
    await t.draft.getByRole("button", { name: "초안 만들기" }).click();
    await t.draft.getByText("r-draft-1").waitFor();
    assert.deepEqual(t.fake.s.drafts[0].to, [PROF]);
    assert.deepEqual(t.fake.s.drafts[0].citedSources.map(c => c.messageId), ["m1", "m2"]);
    await t.noHScroll();
    assert.deepEqual(t.errors, []);
    await t.context.close();
  }
  assert.equal(outbound, 0, "nothing leaves the process");
  console.log("c-professor-draft-recipient-chromium: passed (professor addressed, 20 newest cited incl. the replied-to mail, no recipient guessed; 1440 and 390)");
} finally {
  await browser.close(); globalThis.fetch = originalFetch;
}
