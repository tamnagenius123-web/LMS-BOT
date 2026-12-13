// DP04.5 (#961): a course the stored inbox read (state "known") never says 새 항목 모름. Without a per-course count in
// the stored round (a receipt-less round, or one without counts), the inbox decides: a baseline (first) round is 첫 수집;
// a later round with the whole list read (cursor null) counts that course's items; 모름 stays for a course the inbox
// could not read (state "unknown"), for a list not read to the end, and for an unread inbox. Synthetic only.
import assert from "node:assert/strict";
import test from "node:test";
import { liveInitialState } from "../apps/web/src/core/actions.js";
import { buildLiveViewModel } from "../apps/web/src/core/live-model.js";
import type { StudentConnectionView, StudentOverview } from "../apps/web/src/core/types.js";
import type { StudentInbox, StudentInboxItem } from "../packages/contracts/src/student-inbox.js";

const A = "2026-2/SYNTHETIC/01", B = "2026-2/SYNTHETIC/02", C = "2026-2/SYNTHETIC/03";
const COMMITTED: StudentConnectionView = { state: "connected", loginId: "synthetic", credential: "sealed",
  verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null }, updatedAt: null };
const READY: StudentOverview = { status: "ready", updatedAt: null, courses: [A, B, C].map((id, i) => ({ id, name: `합성 과목 ${i + 1}`, schedule: null, room: null })) };
const item = (n: number): StudentInboxItem => ({ kind: "notice", title: `합성 공지 ${n}`, modifiedAt: "2026-09-14T09:00:00+09:00",
  artifactId: `student/synthetic/raw/${n}`, revisionId: "r1", classification: null });
const inbox = (patch: Partial<StudentInbox> = {}): StudentInbox => ({ roundId: "round-3", sequence: 3, baseline: false, cursor: null, courses: [
  { courseKey: A, state: "known", items: [item(1), item(2)] }, { courseKey: B, state: "known", items: [] }, { courseKey: C, state: "unknown", items: [] }],
  ...patch });
const courses = (value: StudentInbox | null) => buildLiveViewModel({ overview: READY, connection: COMMITTED, now: new Date("2026-09-15T01:00:00Z"),
  state: liveInitialState(), analyses: new Map(), inbox: value ? { kind: "ready", value } : null }).courses;
const counts = (value: StudentInbox | null) => courses(value).map(c => [c.newCount, c.firstCollection]);

test("a later round read to the end: known courses count their inbox items, an unknown course stays 모름", () => {
  assert.deepEqual(counts(inbox()), [[2, false], [0, false], [null, false]]);
  assert.doesNotMatch(courses(inbox())[0]!.caption, /새 항목 모름/);
});

test("a baseline (first) round: known courses are 첫 수집, never 모름", () => {
  assert.deepEqual(counts(inbox({ baseline: true })), [[null, true], [null, true], [null, false]]);
});

test("a list not read to the end, or an unread inbox, keeps 모름 (never a partial count as the total)", () => {
  assert.deepEqual(counts(inbox({ cursor: "next" })), [[null, false], [null, false], [null, false]]);
  assert.deepEqual(counts(null), [[null, false], [null, false], [null, false]]);
});
