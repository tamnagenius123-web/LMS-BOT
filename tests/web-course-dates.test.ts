import assert from "node:assert/strict";
import test from "node:test";
import { appliedCalendar } from "../apps/web/src/live/applied-calendar.js";
import { courseDateDays, loadCourseDates, readDateExcerpt } from "../apps/web/src/live/course-dates.js";
import { extractDateCandidates } from "../workers/digest/src/notice-digest.js";

test("live date evidence follows empty pages and reopens only the exact source span", async () => {
  const body = "공지: 2026년 12월 3일 자정까지";
  const dates = extractDateCandidates(body, null);
  const calls: string[] = [];
  const send: typeof fetch = async (_url, init) => {
    const cmd = JSON.parse(String(init?.body));
    calls.push([cmd.action, cmd.courseKey, cmd.cursor ?? ""].join("/"));
    return Response.json(cmd.action === "date-source" ? { title: "과제", body }
      : cmd.courseKey === "course-a" && !cmd.cursor ? { sources: [], cursor: "next" }
      : { sources: cmd.courseKey === "course-a" ? [{ kind: "assignment", title: "과제", artifactId: "a",
        revisionId: "r", dates }] : [], cursor: null });
  };
  const controller = new AbortController();
  const { rows, unreadCourses } = await loadCourseDates(["course-a", "course-b"], controller.signal, send);
  assert.equal(unreadCourses, 0);
  assert.equal(rows.length, 1);
  const row = rows[0]!;
  assert.deepEqual(row.candidate.flags, ["midnight-day-ambiguous"]);
  const excerpt = await readDateExcerpt(row, controller.signal, send);
  assert.equal(excerpt.match, row.candidate.text);
  assert.equal(excerpt.before + excerpt.match + excerpt.after, body);
  // Courses are read concurrently (DP04.25): each course's pages stay in order, every page is read once, the excerpt last.
  assert.deepEqual([...calls].sort(), ["date-source/course-a/", "dates/course-a/", "dates/course-a/next", "dates/course-b/"]);
  assert.ok(calls.indexOf("dates/course-a/") < calls.indexOf("dates/course-a/next"));
  assert.equal(calls.at(-1), "date-source/course-a/");
  await assert.rejects(readDateExcerpt(row, controller.signal, async () => Response.json({ title: "과제", body: "다른 본문" })));
  await assert.rejects(loadCourseDates(["course-a"], controller.signal, async () => Response.json({ sources: [], cursor: "loop" })));
  const mixed = await loadCourseDates(["unbound", "course-a"], controller.signal, async (url, init) =>
    JSON.parse(String(init?.body)).courseKey === "unbound" ? Response.json({}, { status: 409 }) : send(url, init));
  assert.equal(mixed.unreadCourses, 1);
  assert.deepEqual(mixed.rows, rows);
  let pages = 0;
  const limited = await loadCourseDates(Array.from({ length: 200 }, (_, i) => String(i)), controller.signal,
    async () => Response.json({ sources: [], cursor: String(++pages) }));
  assert.equal(pages, 200);
  assert.equal(limited.unreadCourses, 200);
});

// U54.1: an assignment's 'LMS 마감' (its stored Canvas due_at) is a date-list row of its own, citing the assignment
// revision. When the body gives dates and none of them is the LMS deadline's day, both are kept and the row says they
// differ; nothing picks one. The row's day is marked like a body candidate's day.
test("LMS deadlines are listed per assignment and say when the body's dates differ", async () => {
  const lms = (date: string, time: string, dueAt: string) => ({ label: "LMS 마감", dueAt, date, time });
  const differs = "제출: 2026년 12월 20일 23:59까지", agrees = "마감 2026년 12월 14일 23:59";
  const send: typeof fetch = async () => Response.json({ cursor: null, sources: [
    { kind: "assignment", title: "다른 날짜", artifactId: "a", revisionId: "ra", dates: extractDateCandidates(differs, null),
      lmsDeadline: lms("2026-12-14", "23:59", "2026-12-14T14:59:59Z") },
    { kind: "assignment", title: "같은 날짜", artifactId: "b", revisionId: "rb", dates: extractDateCandidates(agrees, null),
      lmsDeadline: lms("2026-12-14", "23:59", "2026-12-14T14:59:59Z") },
    { kind: "assignment", title: "본문 날짜 없음", artifactId: "c", revisionId: "rc", dates: [],
      lmsDeadline: lms("2026-12-15", "00:00", "2026-12-14T15:00:00Z") },
    { kind: "notice", title: "공지", artifactId: "d", revisionId: "rd", dates: [] },
  ] });
  const result = await loadCourseDates(["course-a"], new AbortController().signal, send);
  assert.equal(result.rows.length, 2, "body candidates are unchanged");
  assert.deepEqual(result.deadlines, [
    { courseKey: "course-a", artifactId: "a", revisionId: "ra", title: "다른 날짜", dueAt: "2026-12-14T14:59:59Z",
      date: "2026-12-14", time: "23:59", differingBodyDates: ["2026-12-20"] },
    { courseKey: "course-a", artifactId: "b", revisionId: "rb", title: "같은 날짜", dueAt: "2026-12-14T14:59:59Z",
      date: "2026-12-14", time: "23:59", differingBodyDates: [] },
    { courseKey: "course-a", artifactId: "c", revisionId: "rc", title: "본문 날짜 없음", dueAt: "2026-12-14T15:00:00Z",
      date: "2026-12-15", time: "00:00", differingBodyDates: [] },
  ]);
  assert.deepEqual([...courseDateDays({ state: "ready", ...result }, "2026-12-13T12:00:00+09:00")].sort(), [14, 15, 20]);
});

// U125: an assignment whose own body says it is cancelled keeps its 'LMS 마감' row, carrying the body's quoted span.
test("U125: an LMS deadline keeps the body's assignment-cancellation span and is still listed", async () => {
  const span = { start: 8, end: 15, text: "취소되었습니다" };
  const send: typeof fetch = async () => Response.json({ cursor: null, sources: [
    { kind: "assignment", title: "취소된 과제", artifactId: "x", revisionId: "rx", dates: [], cancellation: null,
      lmsDeadline: { label: "LMS 마감", dueAt: "2026-12-14T14:59:59Z", date: "2026-12-14", time: "23:59", bodyCancellation: span } },
  ] });
  const result = await loadCourseDates(["course-a"], new AbortController().signal, send);
  assert.deepEqual(result.deadlines, [{ courseKey: "course-a", artifactId: "x", revisionId: "rx", title: "취소된 과제",
    dueAt: "2026-12-14T14:59:59Z", date: "2026-12-14", time: "23:59", differingBodyDates: [], bodyCancellation: span }]);
});

test("applied calendar drops an old account response and never follows a pending page automatically", async () => {
  const cursors: (string | undefined)[] = [];
  let finishFirst!: (response: Response) => void;
  const calendar = appliedCalendar(() => {}, async (_url, init) => {
    cursors.push(JSON.parse(String(init?.body)).cursor);
    if (cursors.length === 1) return new Promise(resolve => { finishFirst = resolve; });
    return Response.json({ events: [], cursor: "next", pending: true });
  });
  const first = calendar.load();
  await calendar.load(); // single flight
  calendar.clear();
  await calendar.load(); // the second account
  finishFirst(Response.json({ events: [], cursor: "foreign", pending: false }));
  await first;
  assert.deepEqual(calendar.page, { state: "ready", events: [], cursor: "next", pending: true });
  assert.deepEqual(cursors, [undefined, undefined]);
  await calendar.load(true); // repeated continuation token
  assert.equal(calendar.page?.state, "unavailable");
  assert.deepEqual(cursors, [undefined, undefined, "next"]);
  calendar.clear(); assert.equal(calendar.page, undefined);
});

// DP04.25: courses are read concurrently under a fixed bound; the result is the same whatever order the answers arrive in.
type Pending = { course: string; cursor: string; signal: AbortSignal; answer: (r: Response) => void };
function gatedSend(pages: Record<string, number>) {
  const pending: Pending[] = [];
  let inFlight = 0, maxInFlight = 0, total = 0;
  const send: typeof fetch = (_url, init) => {
    const cmd = JSON.parse(String(init?.body)), signal = init!.signal!;
    total++; inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
    return new Promise<Response>((resolve, reject) => {
      const done = () => { inFlight--; };
      signal.addEventListener("abort", () => { done(); reject(signal.reason); }, { once: true });
      pending.push({ course: cmd.courseKey, cursor: cmd.cursor ?? "", signal, answer: r => { done(); resolve(r); } });
    });
  };
  const page = (p: Pending) => {
    const n = Number(p.cursor || 0) + 1, last = n >= (pages[p.course] ?? 1);
    return Response.json({ sources: [{ kind: "notice", title: `${p.course} p${n}`, artifactId: `${p.course}-${n}`, revisionId: "r",
      dates: extractDateCandidates("공지: 2026년 12월 3일", null) }],
      cursor: last ? null : String(n) });
  };
  const tick = () => new Promise(r => setTimeout(r, 0));
  return { send, pending, page, tick, stats: () => ({ inFlight, maxInFlight, total }) };
}

test("DP04.25: course reads run concurrently (at most 3 at once) and rows keep course order whatever order answers arrive", async () => {
  const g = gatedSend({ a: 2, b: 1, c: 3, d: 1, e: 1 });
  const loading = loadCourseDates(["a", "b", "c", "d", "e"], new AbortController().signal, g.send);
  await g.tick();
  assert.equal(g.stats().inFlight, 3, "three courses start at once, not one");
  // Answer newest first, repeatedly, until everything is read.
  while (g.pending.length) { const p = g.pending.pop()!; p.answer(g.page(p)); await g.tick(); }
  const result = await loading;
  assert.equal(g.stats().maxInFlight, 3);
  assert.equal(result.unreadCourses, 0);
  assert.deepEqual(result.rows.map(r => r.title), ["a p1", "a p2", "b p1", "c p1", "c p2", "c p3", "d p1", "e p1"]);
});

test("DP04.25: a refused course is still counted without hiding the others, and the shared page budget is never exceeded", async () => {
  const g = gatedSend({ a: 1, b: 1, c: 1 });
  const loading = loadCourseDates(["a", "refused", "c"], new AbortController().signal, g.send);
  await g.tick();
  for (const p of [...g.pending].reverse()) p.answer(p.course === "refused" ? Response.json({}, { status: 404 }) : g.page(p));
  const result = await loading;
  assert.equal(result.unreadCourses, 1);
  assert.deepEqual(result.rows.map(r => r.title), ["a p1", "c p1"]);
  // 7 courses of 32 pages each want 224 reads; the overview budget is 200, under concurrency too.
  let reads = 0;
  const endless = await loadCourseDates(Array.from({ length: 7 }, (_, i) => "k" + i), new AbortController().signal,
    async (_u, init) => { reads++; const c = JSON.parse(String(init?.body)).cursor; await new Promise(r => setTimeout(r, Math.random() * 3));
      return Response.json({ sources: [], cursor: String(Number(c ?? 0) + 1) }); });
  assert.ok(reads <= 200, `reads ${reads} exceed the budget`);
  assert.equal(endless.unreadCourses, 7);
});

test("DP04.25: a fatal answer aborts every other in-flight read; an outside abort (account change, sign-out) does too", async () => {
  const g = gatedSend({ a: 5, b: 5, c: 5 });
  const loading = loadCourseDates(["a", "b", "c"], new AbortController().signal, g.send);
  await g.tick();
  const [first, ...others] = g.pending;
  first!.answer(Response.json({}, { status: 500 }));
  await assert.rejects(loading);
  assert.ok(others.length === 2 && others.every(p => p.signal.aborted), "the other reads are aborted");
  const outside = new AbortController(), h = gatedSend({ a: 5, b: 5 });
  const second = loadCourseDates(["a", "b"], outside.signal, h.send);
  await h.tick();
  outside.abort();
  await assert.rejects(second);
  assert.ok(h.pending.every(p => p.signal.aborted));
  assert.equal(h.stats().inFlight, 0);
});

test("U57: a source the school deleted is read as cited but proposes no date and no LMS 마감 row", async () => {
  const body = "중간고사는 2026년 12월 10일입니다.";
  const send: typeof fetch = async () => Response.json({ sources: [
    { kind: "notice", title: "남은 공지", artifactId: "kept", revisionId: "r1", dates: extractDateCandidates(body, null) },
    { kind: "assignment", title: "삭제된 과제", artifactId: "gone", revisionId: "r2", dates: [], removed: true },
  ], cursor: null });
  const result = await loadCourseDates(["course-a"], new AbortController().signal, send);
  assert.equal(result.unreadCourses, 0, "a removed source never makes the whole course unreadable");
  assert.deepEqual(result.rows.map(row => row.artifactId), ["kept"]);
  assert.deepEqual(result.deadlines ?? [], []);
});

test("U57: the applied calendar keeps a confirmed event's 학교에서 삭제됨 mark so the student can review it", async () => {
  const body = "시험은 2026년 12월 10일입니다.", [candidate] = extractDateCandidates(body, null);
  const row = { eventKey: "k", courseKey: "course-a", status: "confirmed", date: "2026-12-10", time: null, periodStart: null, reason: null,
    source: { artifactId: "gone", revisionId: "r" }, candidate, ref: null, decision: null, decisionStale: false };
  const calendar = appliedCalendar(() => {}, async () => Response.json({ events: [{ ...row, removed: true }, { ...row, eventKey: "kept" }],
    cursor: null, pending: false }));
  await calendar.load();
  assert.deepEqual(calendar.page?.events.map(event => [event.eventKey, event.removed]), [["k", true], ["kept", undefined]]);
});

test("U127: the applied calendar keeps an event's moved LMS due date", async () => {
  const body = "보고서는 2026년 12월 10일까지 제출하세요.", [candidate] = extractDateCandidates(body, null);
  const row = { eventKey: "k", courseKey: "course-a", status: "confirmed", date: "2026-12-10", time: null, periodStart: null, reason: null,
    source: { artifactId: "a", revisionId: "r" }, candidate, ref: null, decision: null, decisionStale: false };
  const lmsDue = { dueAt: "2026-12-17T14:59:00Z", date: "2026-12-17", time: "23:59" };
  const calendar = appliedCalendar(() => {}, async () => Response.json({ events: [{ ...row, lmsDue }, { ...row, eventKey: "same" }],
    cursor: null, pending: false }));
  await calendar.load();
  assert.deepEqual(calendar.page?.events.map(event => [event.eventKey, event.lmsDue]), [["k", lmsDue], ["same", undefined]]);
});
