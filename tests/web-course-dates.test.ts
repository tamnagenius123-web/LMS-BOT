import assert from "node:assert/strict";
import test from "node:test";
import { appliedCalendar } from "../apps/web/src/live/applied-calendar.js";
import { loadCourseDates, readDateExcerpt } from "../apps/web/src/live/course-dates.js";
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
  assert.deepEqual(calls, ["dates/course-a/", "dates/course-a/next", "dates/course-b/", "date-source/course-a/"]);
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
