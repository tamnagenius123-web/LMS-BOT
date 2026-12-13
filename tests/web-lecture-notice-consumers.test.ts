import assert from "node:assert/strict";
import test from "node:test";
import type { StudentInbox } from "../packages/contracts/src/student-inbox.js";
import type { StudentLectureNoticeRow } from "../packages/contracts/src/student-lecture-notices.js";
import { liveInitialState } from "../apps/web/src/core/actions.js";
import { buildLiveViewModel } from "../apps/web/src/core/live-model.js";
import type { StudentConnectionView, StudentOverview } from "../apps/web/src/core/types.js";
import { studentInboxHtml } from "../apps/web/src/live/inbox.js";
import { appliedCalendar } from "../apps/web/src/live/applied-calendar.js";
import { createLiveSource } from "../apps/web/src/live/source.js";
import { loadStudentInbox, type StudentInboxRead } from "../apps/web/src/student-inbox.js";

const COURSE = "2026-2/SYNTHETIC/01";
const connection: StudentConnectionView = { state: "connected", loginId: "synthetic", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null };
const overview: StudentOverview = { status: "ready", updatedAt: null, courses: [{ id: COURSE, name: "합성 과목", schedule: null, room: null }] };
const row = (patch: Partial<StudentLectureNoticeRow> = {}): StudentLectureNoticeRow => ({ id: "spoken-1", courseKey: COURSE,
  title: "합성 영상", transcript: { tenantId: "synthetic", artifactId: "transcript/one", revisionId: "r1" },
  date: "2026-12-03", quote: "<img src=x onerror=alert(1)> 12월 3일 제출", startSeconds: 12, endSeconds: 18,
  status: "video_only_as_of", asOf: "2026-12-02T01:00:00Z", ...patch });
const page = (items = [row()], cursor: string | null = null): StudentInbox => ({ roundId: "round", sequence: 1, baseline: false,
  courses: [{ courseKey: COURSE, state: "known", items: [{ artifactId: "raw/notice", revisionId: "r1", kind: "notice",
    title: "서면 원문", modifiedAt: "2026-12-02T00:00:00Z", classification: null }] }], cursor: "original-next",
  lectureComparisons: { state: "ready", items, cursor } });
const vm = (value: StudentInbox) => buildLiveViewModel({ overview, connection, state: liveInitialState(), analyses: new Map(),
  now: new Date("2026-12-02T02:00:00Z"), inbox: { kind: "ready", value } });
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
const applied = { eventKey: "written-event", courseKey: COURSE, status: "confirmed", date: "2026-12-03", time: "12:00", periodStart: null,
  reason: null, source: { artifactId: "raw/notice", revisionId: "r1" }, candidate: { text: "12월 3일", span: { start: 0, end: 6 },
    status: "resolved", basis: "absolute", date: "2026-12-03", endDate: null, time: "12:00", weekday: null, reason: null, flags: [], segmentIndex: null } };

test("stored comparisons join the inbox and board tray without replacing original counts or claiming matched events", () => {
  const value = vm(page([row(), row({ id: "spoken-2", status: "comparison_pending", date: null, startSeconds: null, endSeconds: null, asOf: null }),
    row({ id: "spoken-3", status: "matched", quote: "서면에도 같은 날짜" })]));
  assert.equal(value.inbox.length, 4); assert.equal(value.board.tray.length, 4);
  assert.equal(value.inboxRead?.count, null, "original cursor still makes the original total unknown");
  const html = studentInboxHtml(value);
  assert.match(html, /영상에서만 언급된 날짜/); assert.match(html, /12\/2\(수\) 10:00 기준/); // DP04.5 #962: KST wording, never the raw ISO
  assert.match(html, /00:12–00:18/); assert.match(html, /비교 대기/); assert.match(html, /전사 시각 미확인/);
  assert.match(html, /서면 공지에 같은 날짜 있음/); assert.match(html, /&lt;img/); assert.doesNotMatch(html, /<img|동일한 행사/);
  assert.equal((html.match(/data-student-inbox-source=/g) ?? []).length, 1, "only written originals use the existing body dialog");
  const video = studentInboxHtml(value, "video");
  assert.match(video, /영상에서만 언급된 날짜/); assert.match(video, /비교 대기/);
  assert.doesNotMatch(video, /서면 원문|서면에도 같은 날짜/);
  assert.doesNotMatch(video, /마지막 수집에서 추가되거나/);
  assert.match(video, /기준 시각의 수집 범위/);
});

test("comparison continuation has its own request cursor and rejects duplicated evidence identities", async () => {
  const calls: Record<string, unknown>[] = [];
  const send: typeof fetch = async (_url, init) => { calls.push(JSON.parse(String(init?.body))); return Response.json(page()); };
  const read = await loadStudentInbox(undefined, undefined, send, "comparison-next");
  assert.equal(read.kind, "ready"); assert.equal(calls[0]!.comparisonCursor, "comparison-next"); assert.ok(!("cursor" in calls[0]!));
  const invalid = await loadStudentInbox(undefined, undefined, async () => Response.json(page([row(), row()])));
  assert.deepEqual(invalid, { kind: "unavailable" });
});

test("comparison pagination replaces stable IDs, keeps two utterances of one transcript, and preserves written-page continuation", async () => {
  const calls: { cursor?: string; comparisonCursor?: string }[] = [];
  const source = createLiveSource({} as HTMLElement, async () => ({ kind: "view", view: connection }),
    async () => ({ rows: [], unreadCourses: 0 }), undefined, async () => new Response(null, { status: 403 }),
    async (cursor, _signal, _fetcher, comparisonCursor) => {
      calls.push({ cursor, comparisonCursor });
      return { kind: "ready", value: calls.length === 1 ? page([row()], "comparison-next")
        : page([row({ status: "matched" }), row({ id: "spoken-2", status: "comparison_pending" })]) };
    });
  source.overview(overview); await source.load(); await source.loadMoreInbox("comparisons");
  assert.deepEqual(calls, [{ cursor: undefined, comparisonCursor: undefined }, { cursor: undefined, comparisonCursor: "comparison-next" }]);
  const read = source.snapshot().inbox; assert.ok(read?.kind === "ready");
  assert.equal(read.value.cursor, "original-next"); assert.equal(read.value.courses[0]!.items.length, 1);
  assert.equal(read.value.lectureComparisons?.items.length, 2);
  assert.equal(read.value.lectureComparisons?.items[0]?.status, "matched");
  source.suspend();
});

test("comparison refresh clears prior inbox/calendar and prevents a held old comparison page from restoring evidence", async () => {
  const held: { signal: AbortSignal; resolve: (read: StudentInboxRead) => void }[] = [];
  let calls = 0;
  const source = createLiveSource({} as HTMLElement, async () => ({ kind: "view", view: connection }),
    async () => ({ rows: [], unreadCourses: 0 }), undefined, async () => Response.json({ events: [], pending: false, cursor: null, lectureComparisons: page().lectureComparisons }),
    async (_cursor, signal) => {
      if (++calls === 1) return { kind: "ready", value: page([row()], "next") };
      return new Promise(resolve => held.push({ signal: signal!, resolve }));
    });
  source.overview(overview); await source.load(); source.calendarPage?.("first"); await tick();
  const old = source.loadMoreInbox("comparisons"); await tick();
  const refresh = source.refreshLectureComparisons(); await tick();
  assert.equal(held[0]!.signal.aborted, true); assert.equal(source.snapshot().inbox, null);
  held[1]!.resolve({ kind: "ready", value: page([row({ status: "matched" })]) }); await refresh;
  held[0]!.resolve({ kind: "ready", value: page([row()]) }); await old;
  const read = source.snapshot().inbox; assert.ok(read?.kind === "ready");
  assert.equal(read.value.lectureComparisons?.items[0]?.status, "matched");
  source.account("changing"); assert.equal(source.snapshot().inbox, null); assert.equal(source.snapshot().appliedCalendar, undefined);
});

test("calendar comparison continuation preserves applied events, replaces stable candidates and clears late replies", async () => {
  const calls: Record<string, unknown>[] = [];
  let hold: { signal: AbortSignal; resolve: (response: Response) => void } | undefined;
  const calendar = appliedCalendar(() => {}, async (_url, init) => {
    calls.push(JSON.parse(String(init?.body)));
    if (calls.length === 3) return new Promise(resolve => { hold = { signal: init!.signal!, resolve }; });
    return Response.json({ events: [applied], pending: false, cursor: "events-next", lectureComparisons: {
      state: "ready", items: calls.length === 1 ? [row()] : [row({ status: "matched" }), row({ id: "spoken-2", date: null, status: "comparison_pending" })],
      cursor: calls.length === 1 ? "comparison-next" : "comparison-final" } });
  });
  await calendar.load(); await calendar.load("comparisons");
  assert.equal(calls[1]!.comparisonCursor, "comparison-next"); assert.ok(!("cursor" in calls[1]!));
  assert.equal(calendar.page?.cursor, "events-next"); assert.equal(calendar.page?.lectureComparisons?.items.length, 2);
  assert.deepEqual(calendar.page?.events, [applied]);
  const pending = calendar.load("comparisons"); await tick(); calendar.clear();
  assert.equal(hold?.signal.aborted, true); hold!.resolve(Response.json({ events: [], pending: false, cursor: null, lectureComparisons: page().lectureComparisons }));
  await pending; assert.equal(calendar.page, undefined);
});

test("unavailable comparison reads never turn into a measured empty video result", () => {
  const value = page(); value.lectureComparisons = { state: "unavailable", items: [], cursor: null };
  const html = studentInboxHtml(vm(value), "video");
  assert.match(html, /영상.*읽지 못|영상.*모름/); assert.doesNotMatch(html, /영상.*0건|영상.*없어요/);
});

test("a permission change erases a held comparison continuation and its already visible calendar evidence", async () => {
  let calls = 0, held: ((read: StudentInboxRead) => void) | undefined;
  const source = createLiveSource({} as HTMLElement, async () => ({ kind: "view", view: connection }),
    async () => ({ rows: [], unreadCourses: 0 }), undefined, async () => Response.json({ events: [applied], pending: false, cursor: null, lectureComparisons: page().lectureComparisons }),
    async () => ++calls === 1 ? { kind: "ready", value: page([row()], "next") } : new Promise(resolve => { held = resolve; }));
  source.overview(overview); await source.load(); source.calendarPage?.("first"); await tick();
  assert.equal(source.snapshot().appliedCalendar?.events.length, 1);
  const pending = source.loadMoreInbox("comparisons"); await tick();
  source.overview({ status: "forbidden" });
  assert.equal(source.snapshot().inbox, null); assert.equal(source.snapshot().appliedCalendar, undefined);
  held!({ kind: "ready", value: page() }); await pending;
  assert.equal(source.snapshot().inbox, null); source.suspend();
});

test("comparison calendar authorization loss drops both event and comparison evidence", async () => {
  let calls = 0;
  const calendar = appliedCalendar(() => {}, async () => ++calls === 1
    ? Response.json({ events: [applied], pending: false, cursor: "event-next", lectureComparisons: page([row()], "next").lectureComparisons })
    : new Response(null, { status: 403 }));
  await calendar.load(); await calendar.load("comparisons");
  assert.equal(calendar.page?.state, "unavailable"); assert.deepEqual(calendar.page?.events, []);
  assert.equal(calendar.page?.lectureComparisons, undefined);
});

test("original inbox continuation preserves a loaded comparison page instead of replacing it with page one", async () => {
  let calls = 0;
  const source = createLiveSource({} as HTMLElement, async () => ({ kind: "view", view: connection }),
    async () => ({ rows: [], unreadCourses: 0 }), undefined, async () => new Response(null, { status: 403 }),
    async () => {
      const value = page([row({ id: ++calls === 1 ? "kept-comparison" : "ignored-sidecar" })], "comparison-next");
      if (calls > 1) { value.cursor = null; value.courses[0]!.items = []; }
      return { kind: "ready", value };
    });
  source.overview(overview); await source.load(); await source.loadMoreInbox();
  const read = source.snapshot().inbox; assert.ok(read?.kind === "ready");
  assert.equal(read.value.lectureComparisons?.items[0]?.id, "kept-comparison");
  assert.equal(read.value.lectureComparisons?.cursor, "comparison-next");
  assert.equal(read.value.courses[0]!.items.length, 1); source.suspend();
});
