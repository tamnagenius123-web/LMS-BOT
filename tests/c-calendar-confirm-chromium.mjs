// DP04.34 (supersedes the DP04.31 check): option C's live calendar lets the student decide proposed dates, and the
// decision is stored, not kept in the tab (run after `node apps/web/build.mjs`).
//   node --import tsx tests/c-calendar-confirm-chromium.mjs
// One stateful mock gateway is shared by two browser contexts (a reload and a second browser), at 1440 and 390:
// - 자동 확정 rows offer nothing; a 제안 row offers 확정 only on the dates its candidate names, and 빼기; a proposal with no
//   date offers only 빼기; a conflict proposal names the event holding the slot
// - 확정 shows a pending state, a repeated press is sent once, and the row reads 내가 확정 with what the source left open
// - the decision survives a reload and shows in a second browser; 되돌리기 there returns it to 제안 everywhere
// - a failed save says so and keeps 제안; a moved event is not saved and the calendar is read again
// - DP04.46: a 확정 whose answer never comes gives up on its own, reads the event again and says whether it was saved
//   (saved, not saved, or, when the re-read stalls too, that it could not tell); the buttons come back every time
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://c-calendar-decide.invalid";
const NOW = new Date("2026-09-15T01:17:00Z"); // Tue 10:17 KST
const COURSE = { id: "test-2026-2:TST1002:01", name: "테스트 과목 B", schedule: "화 5-6", room: null };
const event = (n, status, text, date, time, flags = [], reason = null) => {
  const body = `안내: ${text}`;
  return { eventKey: `${COURSE.id}#item-${n}#0`, courseKey: COURSE.id, status, date, time, periodStart: null, reason,
    source: { artifactId: "art-" + n, revisionId: "rev-1" }, ref: { artifactId: "calendar-events/x/" + n, revisionId: "ev-rev-1" },
    candidate: { text, span: { start: body.indexOf(text), end: body.indexOf(text) + text.length }, status: date ? "resolved" : "unresolved",
      basis: date ? "absolute" : "relative", date, endDate: null, time, weekday: null, reason: null, flags, segmentIndex: null } };
};
const AUTO = event(1, "confirmed", "9월 16일 10:00 실습", "2026-09-16", "10:00");
const FLAGGED = event(2, "proposed", "9월 17일 2시 시험", "2026-09-17", null, ["time-unresolved"], "the source text leaves this open (time-unresolved)");
const CONFLICT = event(3, "proposed", "9월 16일 10:00 보강", "2026-09-16", "10:00", [], `conflicts with confirmed event ${AUTO.eventKey} for the same course`);
const NODATE = event(4, "proposed", "다음 시간 퀴즈", null, null, [], "the date expression is unresolved");

function server() {
  const state = { decisions: new Map(), posts: [], lists: 0, fault: null, hangLists: false, autoRemoved: false, autoLmsDue: false };
  const route = async r => {
    const url = new URL(r.request().url());
    if (url.origin !== origin) return r.abort();
    if (url.pathname === "/") return r.fulfill({ contentType: "text/html", body: html });
    if (url.pathname === "/api/student/connection") return r.fulfill({ json: { state: "connected", loginId: "test-student", credential: "sealed",
      verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null } });
    if (url.pathname === "/api/student/overview") return r.fulfill({ json: { status: "ready", courses: [COURSE], updatedAt: null } });
    if (url.pathname === "/api/student/course-notices") return r.fulfill({ json: { cursor: null, sources: [] } });
    if (url.pathname !== "/api/student/calendar") return r.fulfill({ status: 503, json: { status: "unavailable" } });
    const body = JSON.parse(r.request().postData() ?? "{}");
    if (body.action === "list") {
      state.lists++;
      if (state.hangLists) return new Promise(() => {});
      return r.fulfill({ json: { pending: false, cursor: null, events: [AUTO, FLAGGED, CONFLICT, NODATE].map(e => ({ ...e,
        decision: state.decisions.get(e.eventKey) ?? null, decisionStale: false, ...state.autoRemoved && e === AUTO ? { removed: true } : {},
        ...state.autoLmsDue && e === AUTO ? { lmsDue: { dueAt: "2026-09-23T14:59:00Z", date: "2026-09-23", time: "23:59" } } : {} })) } });
    }
    state.posts.push(body);
    await new Promise(done => setTimeout(done, 350)); // long enough to see the pending state and press again
    const hang = state.fault?.startsWith("hang-") && state.fault;
    if (hang) state.fault = null;
    if (hang === "hang-lost") return new Promise(() => {}); // the request is lost before it is stored, and never answers
    if (state.fault === "fail") { state.fault = null; return r.fulfill({ status: 503, json: {} }); }
    if (state.fault === "moved") { state.fault = null; return r.fulfill({ status: 409, json: { status: "moved", current: { artifactId: body.event.artifactId, revisionId: "ev-rev-2" } } }); }
    const e = [FLAGGED, CONFLICT, NODATE].find(x => x.ref.artifactId === body.event.artifactId);
    const open = [...e.candidate.flags, ...(e.date ? [] : ["unresolved"]), ...(e === CONFLICT ? [`conflict:${AUTO.eventKey}`] : [])];
    const decision = body.action === "undo" ? { decision: "none", date: null, time: null, open: [] }
      : body.action === "dismiss" ? { decision: "dismissed", date: null, time: null, open } : { decision: "confirmed", date: body.date, time: body.date === e.date ? e.time : null, open };
    if (decision.decision === "none") state.decisions.delete(e.eventKey); else state.decisions.set(e.eventKey, decision);
    if (hang === "hang-saved") return new Promise(() => {}); // stored, but the answer never comes back
    return r.fulfill({ json: { status: "decided", decision: { eventKey: e.eventKey, event: e.ref, supersedesRevision: null, ...decision } } });
  };
  return { state, route };
}

const row = (page, text) => page.locator(".cal-applied .lms-ac-event").filter({ hasText: text });
async function open(context, srv) {
  const page = await context.newPage(), errors = [];
  await page.clock.setFixedTime(NOW);
  page.on("pageerror", e => errors.push(String(e)));
  await page.route("**/*", srv.route);
  await page.goto(origin + "/?ui=c&drop=0&onboarding=0#calendar");
  await row(page, "9월 17일 2시").waitFor({ timeout: 8000 });
  return { page, errors };
}

const browser = await chromium.launch({ headless: true, args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"] });
try {
  for (const width of [1440, 390]) {
    const srv = server(), viewport = { width, height: width > 500 ? 900 : 800 }, label = `live ${width}`;
    const ctxA = await browser.newContext({ viewport, deviceScaleFactor: 1 }), ctxB = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    const a = await open(ctxA, srv);
    // before any decision
    assert.equal(await row(a.page, "9월 16일 10:00 실습").locator("[data-decide]").count(), 0, `${label}: 자동 확정 offers nothing`);
    assert.match(await row(a.page, "9월 16일 10:00 실습").textContent(), /자동 확정/);
    const flagged = row(a.page, "9월 17일 2시");
    assert.deepEqual(await flagged.locator("[data-decide]").allTextContents(), ["9월 17일로 확정", "빼기"], `${label}: only the named date`);
    assert.deepEqual(await row(a.page, "다음 시간 퀴즈").locator("[data-decide]").allTextContents(), ["빼기"]);
    assert.match(await row(a.page, "다음 시간 퀴즈").textContent(), /원문에 날짜가 없어/);
    assert.match(await row(a.page, "9월 16일 10:00 보강").textContent(), /같은 시간: 테스트 과목 B 2026-09-16 10:00 일정과 겹쳐요/, `${label}: the holder is named`);
    // confirm, pressed twice while pending
    await flagged.getByRole("button", { name: "9월 17일로 확정" }).click();
    await flagged.getByText("저장하는 중이에요").waitFor();
    assert.equal(await flagged.getByRole("button", { name: "9월 17일로 확정" }).isDisabled(), true, `${label}: pending disables the row`);
    await flagged.getByRole("button", { name: "9월 17일로 확정" }).click({ force: true }).catch(() => {});
    await flagged.getByText(/내가 고른 날짜예요 · 원문은 시간이 없어요/).waitFor();
    assert.equal(srv.state.posts.length, 1, `${label}: a repeated press is sent once`);
    assert.match(await flagged.locator(".lms-ac-open").textContent(), /^내가 확정 · /);
    // reload, and a second browser
    await a.page.reload(); await row(a.page, "9월 17일 2시").getByText("내가 고른 날짜예요", { exact: false }).waitFor();
    const b = await open(ctxB, srv);
    const inB = row(b.page, "9월 17일 2시");
    assert.match(await inB.locator(".lms-ac-open").textContent(), /^내가 확정 · /, `${label}: the second browser reads the student's confirmation`);
    await inB.getByRole("button", { name: "되돌리기" }).click();
    await inB.getByRole("button", { name: "9월 17일로 확정" }).waitFor();
    await a.page.reload(); await row(a.page, "9월 17일 2시").getByRole("button", { name: "9월 17일로 확정" }).waitFor();
    assert.match(await row(a.page, "9월 17일 2시").locator(".lms-ac-open").textContent(), /^제안 · /, `${label}: undo returns it to 제안`);
    // a failed save, then a moved event
    srv.state.fault = "fail";
    await row(a.page, "다음 시간 퀴즈").getByRole("button", { name: "빼기" }).click();
    await row(a.page, "다음 시간 퀴즈").getByText("저장하지 못했어요 · 다시 눌러 주세요").waitFor();
    assert.match(await row(a.page, "다음 시간 퀴즈").locator(".lms-ac-open").textContent(), /^제안 · /, `${label}: a failed save keeps 제안`);
    const listsBefore = srv.state.lists;
    srv.state.fault = "moved";
    await row(a.page, "9월 17일 2시").getByRole("button", { name: "9월 17일로 확정" }).click();
    await row(a.page, "9월 17일 2시").getByText("원문이 바뀌어서 저장하지 않았어요 · 바뀐 일정을 다시 읽었어요").waitFor();
    assert.ok(srv.state.lists > listsBefore, `${label}: a moved event makes the calendar read again`);
    assert.equal(srv.state.decisions.size, 0, `${label}: nothing was stored by the failed or moved presses`);
    // DP04.46: the answer never comes. The press gives up on its own, reads the event again and says what happened.
    const stalled = async (text, button) => {
      const r = row(a.page, text);
      await r.getByRole("button", { name: button }).click();
      await r.getByText("저장하는 중이에요").waitFor();
      await r.getByText(/응답이 늦어/).waitFor({ timeout: 25_000 });
      return r;
    };
    let lists = srv.state.lists;
    srv.state.fault = "hang-saved";
    const saved = await stalled("9월 17일 2시", "9월 17일로 확정");
    assert.match(await saved.locator(".lms-ac-decide [role=status]").textContent(), /^응답이 늦어 다시 읽었어요 · 저장됐어요$/, `${label}: a stalled 확정 that was stored says so`);
    assert.match(await saved.locator(".lms-ac-open").textContent(), /^내가 확정 · /, `${label}: and reads 내가 확정`);
    assert.equal(await saved.getByRole("button", { name: "되돌리기" }).isEnabled(), true, `${label}: and offers 되돌리기`);
    assert.ok(srv.state.lists > lists, `${label}: a stalled 확정 reads the calendar again`);
    lists = srv.state.lists;
    srv.state.fault = "hang-lost";
    const lost = await stalled("다음 시간 퀴즈", "빼기");
    assert.match(await lost.locator(".lms-ac-decide [role=status]").textContent(), /^응답이 늦어 다시 읽었어요 · 저장되지 않았어요 · 다시 눌러 주세요$/, `${label}: a stalled press that was not stored says so`);
    assert.match(await lost.locator(".lms-ac-open").textContent(), /^제안 · /, `${label}: and keeps 제안`);
    assert.equal(await lost.getByRole("button", { name: "빼기" }).isEnabled(), true, `${label}: and the button comes back`);
    assert.ok(srv.state.lists > lists, `${label}: the stalled press read the calendar again`);
    // The whole network stalls: the re-read gives up too. The rows stay, and the note says it could not tell.
    srv.state.fault = "hang-lost"; srv.state.hangLists = true;
    const unknown = await stalled("9월 16일 10:00 보강", "9월 16일로 확정");
    assert.match(await unknown.locator(".lms-ac-decide [role=status]").textContent(), /^응답이 늦어 저장됐는지 확인하지 못했어요 · 일정 새로고침으로 확인해 주세요$/, `${label}: an unknown outcome is named, never guessed`);
    assert.equal(await unknown.getByRole("button", { name: "9월 16일로 확정" }).isEnabled(), true, `${label}: and the button comes back`);
    assert.equal(await row(a.page, "9월 16일 10:00 실습").count(), 1, `${label}: the calendar already read stays on screen`);
    assert.equal(await a.page.getByText(/적용된 일정을 읽고 있어요/).count(), 0, `${label}: no loading sentence is left`);
    srv.state.hangLists = false;
    // U57: the school deleted the 자동 확정 row's notice. The entry stays, flagged for the student to review.
    srv.state.autoRemoved = true;
    await a.page.reload();
    const removed = row(a.page, "9월 16일 10:00 실습");
    await removed.getByText(/학교에서 삭제됨 · 확인해 주세요/).waitFor();
    assert.match(await removed.locator(".lms-ac-open").textContent(), /^자동 확정 · 학교에서 삭제됨 · 확인해 주세요 · /, `${label}: kept and flagged`);
    assert.equal(await removed.getAttribute("data-removed"), "", `${label}: the style hook is set`);
    const box = await removed.locator(".lms-ac-open").boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= width + 0.5, `${label}: the flagged row fits`);
    assert.ok(await a.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${label}: no horizontal page scroll`);
    if (process.env.SHOT_DIR) await a.page.screenshot({ path: `${process.env.SHOT_DIR}/removed-${width}.png`, fullPage: false });
    // U127: the assignment's LMS due date moved to another day. The confirmed date stays; the row says the LMS day changed.
    srv.state.autoRemoved = false; srv.state.autoLmsDue = true;
    await a.page.reload();
    const moved = row(a.page, "9월 16일 10:00 실습");
    await moved.getByText(/LMS 마감이 9\/23 23:59로 바뀌었어요/).waitFor();
    assert.match(await moved.locator(".lms-ac-open").textContent(),
      /^자동 확정 · LMS 마감이 9\/23 23:59로 바뀌었어요 · 확인해 주세요 · D-1 · .* · 2026-09-16 · 10:00 · /, `${label}: kept at its date and flagged`);
    assert.equal(await moved.getAttribute("data-lms-due"), "2026-09-23", `${label}: the style hook names the LMS day`);
    const movedBox = await moved.locator(".lms-ac-open").boundingBox();
    assert.ok(movedBox && movedBox.x >= 0 && movedBox.x + movedBox.width <= width + 0.5, `${label}: the flagged row fits`);
    assert.ok(await a.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${label}: no horizontal page scroll`);
    srv.state.autoLmsDue = false;
    if (process.env.SHOT_DIR) await a.page.screenshot({ path: `${process.env.SHOT_DIR}/stall-${width}.png`, fullPage: false });
    assert.deepEqual([...a.errors, ...b.errors], [], `${label}: no page errors`);
    await ctxA.close(); await ctxB.close();
    console.log(`PASS ${label}: 제안 rows decide on named dates; pending, once-only, reload and second-browser readback, undo, failure, moved and stalled states`);
  }
} finally { await browser.close(); }
