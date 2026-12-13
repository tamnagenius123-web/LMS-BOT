// U118: two tabs of one student on option C's live calendar. Tab A confirms a proposed date; tab B, which never read
// the calendar again, presses 빼기 on the same row. The press names the decision revision B's row was shown, so the
// gateway refuses it as "changed" with A's decision: B's row then shows 내가 확정 and says another tab decided first,
// and A's confirmation stands. B's next press, made on what it now shows, is accepted. At 1440 and 390.
// Build first (node apps/web/build.mjs), then: node --import tsx tests/c-calendar-two-tabs-chromium.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const html = await readFile(new URL("../apps/web/dist/index.html", import.meta.url), "utf8");
const origin = "https://c-calendar-two-tabs.invalid";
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


// A mock gateway that keeps a decision revision per event and refuses a press made on another base, as the digest does.
function server() {
  const state = { decisions: new Map(), revisions: new Map(), posts: [], lists: 0, n: 0 };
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
      return r.fulfill({ json: { pending: false, cursor: null, events: [AUTO, FLAGGED, CONFLICT, NODATE].map(e => ({ ...e,
        decision: state.decisions.get(e.eventKey) ?? null, decisionStale: false, decisionRevision: state.revisions.get(e.eventKey) ?? null })) } });
    }
    state.posts.push(body);
    const e = [FLAGGED, CONFLICT, NODATE].find(x => x.ref.artifactId === body.event.artifactId);
    const open = [...e.candidate.flags, ...(e.date ? [] : ["unresolved"])];
    const next = body.action === "undo" ? { decision: "none", date: null, time: null, open: [] }
      : body.action === "dismiss" ? { decision: "dismissed", date: null, time: null, open } : { decision: "confirmed", date: body.date, time: null, open };
    const stands = state.decisions.get(e.eventKey) ?? null, revision = state.revisions.get(e.eventKey) ?? null;
    if (!("decisionBase" in body)) return r.fulfill({ status: 400, json: { status: "bad_request" } });
    if (JSON.stringify(stands ?? { decision: "none", date: null, time: null, open: [] }) !== JSON.stringify(next) && body.decisionBase !== revision)
      return r.fulfill({ status: 409, json: { status: "changed", decision: stands && { eventKey: e.eventKey, ...stands }, decisionRevision: revision } });
    const stored = "dr-" + ++state.n;
    if (next.decision === "none") state.decisions.delete(e.eventKey); else state.decisions.set(e.eventKey, next);
    state.revisions.set(e.eventKey, stored);
    return r.fulfill({ json: { status: "decided", decision: { eventKey: e.eventKey, event: e.ref, supersedesRevision: revision, ...next }, decisionRevision: stored } });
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
    const srv = server(), viewport = { width, height: width > 500 ? 900 : 800 }, label = `two tabs ${width}`;
    const ctxA = await browser.newContext({ viewport, deviceScaleFactor: 1 }), ctxB = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    const a = await open(ctxA, srv), b = await open(ctxB, srv);
    const inA = row(a.page, "9월 17일 2시"), inB = row(b.page, "9월 17일 2시");
    // A confirms; B still shows 제안 (it never read again)
    await inA.getByRole("button", { name: "9월 17일로 확정" }).click();
    await inA.getByText(/내가 고른 날짜예요/).waitFor();
    assert.match(await inB.locator(".lms-ac-open").textContent(), /^제안 · /, `${label}: tab B has not read again`);
    // B's stale 빼기 is refused with A's decision: B's row shows 내가 확정 and says why; A's confirmation stands
    const lists = srv.state.lists;
    await inB.getByRole("button", { name: "빼기" }).click();
    await inB.getByText("다른 창에서 이 일정을 먼저 정했어요 · 지금 상태로 다시 보여 드려요").waitFor();
    assert.match(await inB.locator(".lms-ac-open").textContent(), /^내가 확정 · /, `${label}: tab B now shows A's decision`);
    assert.equal(srv.state.decisions.get(FLAGGED.eventKey)?.decision, "confirmed", `${label}: A's confirmation stands`);
    assert.equal(srv.state.lists, lists, `${label}: the refusal itself carried the current decision (no extra read)`);
    // B decides again on what it now shows: accepted
    await inB.getByRole("button", { name: "되돌리기" }).click();
    await inB.getByRole("button", { name: "9월 17일로 확정" }).waitFor();
    assert.equal(srv.state.decisions.has(FLAGGED.eventKey), false, `${label}: B's fresh undo was stored`);
    assert.deepEqual(srv.state.posts.map(p => [p.action, p.decisionBase]), [["confirm", null], ["dismiss", null], ["undo", "dr-1"]],
      `${label}: each press names the decision revision its row showed`);
    assert.equal(await a.page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${label}: no horizontal scroll`);
    assert.deepEqual([...a.errors, ...b.errors], [], `${label}: no page error`);
    await inB.screenshot({ path: `/tmp/c-calendar-two-tabs-${width}.png` }).catch(() => {});
    console.log(`PASS ${label}: a stale tab's press is refused with the other tab's decision, shown and said; its next press is accepted`);
    await ctxA.close(); await ctxB.close();
  }
} finally { await browser.close(); }
