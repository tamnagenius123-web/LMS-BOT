// DP04.5 (#962): no raw ISO timestamp reaches the live screen. Inbox rows and lecture-comparison labels say the time in
// the app's KST wording (9/14(월) 09:00); the exact stored value stays available as evidence (InboxItemView.timeISO and
// a <time datetime> in the shared inbox markup). A value that is not a timestamp is shown as it is. Synthetic only.
import assert from "node:assert/strict";
import test from "node:test";
import { kstStamp } from "../apps/web/src/core/kst.js";
import { lectureNoticeLabel, projectStudentInbox, studentInboxHtml } from "../apps/web/src/live/inbox.js";
import type { StudentInbox } from "../packages/contracts/src/student-inbox.js";
import type { StudentLectureNoticeRow } from "../packages/contracts/src/student-lecture-notices.js";
import type { ViewModel } from "../apps/web/src/core/types.js";

const ISO = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const COURSE = "2026-2/SYNTHETIC/01";

test("kstStamp says a timestamp in KST as M/D(요일) HH:MM and leaves anything else as it is", () => {
  assert.equal(kstStamp("2026-09-14T09:00:00+09:00"), "9/14(월) 09:00");
  assert.equal(kstStamp("2026-09-15T00:40:00.000Z"), "9/15(화) 09:40");
  assert.equal(kstStamp("2099-01-01T00:00:00Z"), "1/1(목) 09:00");
  assert.equal(kstStamp("어제 오후"), "어제 오후");
  assert.equal(kstStamp("2026-09-14"), "2026-09-14", "a bare date is not a timestamp");
});

test("inbox rows show the KST time and keep the exact stored value as evidence", () => {
  const value: StudentInbox = { roundId: "r1", sequence: 1, baseline: true, cursor: null, courses: [{ courseKey: COURSE, state: "known",
    items: [{ kind: "notice", title: "합성 공지", modifiedAt: "2026-09-14T09:00:00+09:00", artifactId: "student/synthetic/raw/a", revisionId: "rev1", classification: null }] }] };
  const projected = projectStudentInbox({ kind: "ready", value }, 0);
  const [item] = projected.items;
  assert.equal(item!.time, "9/14(월) 09:00");
  assert.equal(item!.timeISO, "2026-09-14T09:00:00+09:00");
  assert.doesNotMatch(item!.source.label, ISO);
  const html = studentInboxHtml({ inbox: projected.items, inboxRead: projected.read, availability: { inbox: projected.availability },
    courses: [{ id: COURSE, name: "합성 과목" }] } as unknown as ViewModel);
  assert.match(html, /<time datetime="2026-09-14T09:00:00\+09:00">9\/14\(월\) 09:00<\/time>/);
  assert.doesNotMatch(html.replace(/datetime="[^"]*"/g, ""), ISO);
});

// U54: an assignment row reads its LMS deadline in KST, with D-n, or 지난 마감 once it has passed; the exact served
// due_at stays as the <time datetime> evidence. Without one it says so instead of a blank time.
test("assignment rows read their LMS deadline in KST with D-n, or 지난 마감", () => {
  const row = (id: string, dueAt?: string) => ({ kind: "assignment" as const, title: "합성 과제 " + id, modifiedAt: "",
    artifactId: "student/synthetic/raw/" + id, revisionId: "rev-" + id, classification: null, ...(dueAt ? { dueAt } : {}) });
  const value: StudentInbox = { roundId: "r1", sequence: 1, baseline: true, cursor: null, courses: [{ courseKey: COURSE, state: "known",
    items: [row("a", "2026-12-14T14:59:59Z"), row("b", "2026-12-14T15:00:00Z"), row("c"), row("d", "2026-12-12T14:59:59Z")] }] };
  const now = new Date("2026-12-13T03:00:00Z"); // 12/13(일) 12:00 KST
  const projected = projectStudentInbox({ kind: "ready", value }, 0, false, now);
  assert.deepEqual(projected.items.map(item => item.time),
    ["마감 12/14(월) 23:59 · D-1", "마감 12/15(화) 00:00 · D-2", "LMS 마감 정보 없음", "지난 마감 · 12/12(토) 23:59"]);
  assert.deepEqual(projected.items.map(item => item.dday), ["D-1", "D-2", null, null]);
  assert.equal(projectStudentInbox({ kind: "ready", value }, 0, false, new Date("2026-12-14T14:00:00Z")).items[0]!.time, "마감 12/14(월) 23:59 · D-day");
  assert.equal(projectStudentInbox({ kind: "ready", value }, 0, false, new Date("2026-12-14T15:00:00Z")).items[0]!.time, "지난 마감 · 12/14(월) 23:59");
  const html = studentInboxHtml({ inbox: projected.items, inboxRead: projected.read, availability: { inbox: projected.availability },
    courses: [{ id: COURSE, name: "합성 과목" }] } as unknown as ViewModel);
  assert.match(html, /<time datetime="2026-12-14T14:59:59Z">마감 12\/14\(월\) 23:59 · D-1<\/time>/);
  assert.doesNotMatch(html, /과제 · <\/p>|과제 · $/m);
  assert.doesNotMatch(html.replace(/datetime="[^"]*"/g, ""), ISO);
});

test("lecture-comparison labels say their 기준 time in KST", () => {
  const row = { id: "x", courseKey: COURSE, title: "합성 강의", status: "video_only_as_of", asOf: "2026-09-15T00:40:00.000Z",
    date: null, quote: "", startSeconds: null, endSeconds: null } as unknown as StudentLectureNoticeRow;
  assert.equal(lectureNoticeLabel(row), "영상에서만 언급된 날짜 · 9/15(화) 09:40 기준 수집된 서면 공지에서 찾지 못했어요.");
  assert.doesNotMatch(lectureNoticeLabel({ ...row, status: "matched" } as StudentLectureNoticeRow), ISO);
  assert.doesNotMatch(lectureNoticeLabel({ ...row, status: "pending" } as unknown as StudentLectureNoticeRow), ISO);
});

// DP04.8: an empty-but-valid inbox (every course read, nothing new) says there is nothing, and never asks to open bodies.
test("an empty inbox read to the end says nothing came in, without telling the student to open bodies", () => {
  for (const baseline of [false, true]) {
    const value: StudentInbox = { roundId: "r1", sequence: 2, baseline, cursor: null, courses: [{ courseKey: COURSE, state: "known", items: [] }] };
    const { availability, read } = projectStudentInbox({ kind: "ready", value }, 0);
    assert.equal(availability.state, "empty");
    assert.equal(read.count, 0, "a measured zero: every course read, list complete");
    assert.match(availability.reason, baseline ? /첫 수집에 저장된 공지·과제가 없어요/ : /추가되거나 바뀐 공지·과제가 없어요/);
    assert.doesNotMatch(availability.reason, /본문을 열어/);
  }
});
