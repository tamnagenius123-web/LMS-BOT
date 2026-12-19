import assert from "node:assert/strict";
import test from "node:test";
import { ATTENDANCE_SOURCE_LOCATOR, type AttendanceEvidence, type AttendanceStatus } from "../packages/contracts/src/attendance.js";
import { readAttendanceTable } from "../packages/core/src/plugins/attendance-status.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { AttendanceStatusStore } from "../workers/gateway/src/attendance-status-store.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

// U128 part 1/4: one stored observation per student, Canvas course, week and lesson. The latest observation wins and
// every earlier marker stays readable as history. Synthetic owners, course ids and rows only.
const owner = { tenantId: "app:" + "a".repeat(32), userId: "app:" + "a".repeat(32) };
const peer = { tenantId: owner.tenantId, userId: "app:" + "c".repeat(32) };
const COURSE = "900001";
const item = { week: "1", lesson: "2" };
const ATTENDED = "td.xnlaltas-table-column-attendance_status > span.xnlaltas-table-column-attendance_status-inner.attendance";
const ABSENT = "td.xnlaltas-table-column-attendance_status > span.xnlaltas-table-column-attendance_status-inner.absent";
const CELL = "td.xnlaltas-table-column-attendance_status";

const evidence = (selector: string, week = item.week, lesson = item.lesson): AttendanceEvidence =>
  ({ sourceLocator: ATTENDANCE_SOURCE_LOCATOR, selector, week, lesson });
const attended = (observedAt: string): AttendanceStatus => ({ state: "attended", marker: "출석", observedAt, evidence: evidence(ATTENDED) });
const absent = (observedAt: string): AttendanceStatus => ({ state: "not-attended", marker: "결석", observedAt, evidence: evidence(ABSENT) });

function fixture() {
  return new AttendanceStatusStore(new VaultStore(r2ObjectStore(fakeR2Bucket())), () => "2026-12-14T09:00:00+09:00");
}

test("the latest observation of one item wins and the earlier marker stays readable as history", async () => {
  const store = fixture();
  assert.equal(await store.latest(owner, COURSE, item), null, "nothing read yet is null, never 결석");
  assert.deepEqual(await store.record(owner, COURSE, [absent("2026-12-10T09:00:00+09:00")]), { changed: 1, skipped: 0 });
  assert.deepEqual(await store.record(owner, COURSE, [attended("2026-12-12T09:00:00+09:00")]), { changed: 1, skipped: 0 });
  assert.deepEqual(await store.latest(owner, COURSE, item), attended("2026-12-12T09:00:00+09:00"));
  assert.deepEqual(await store.history(owner, COURSE, item),
    [absent("2026-12-10T09:00:00+09:00"), attended("2026-12-12T09:00:00+09:00")]);
  assert.equal(await store.latest(peer, COURSE, item), null, "another student in the shared tenant sees nothing");
  assert.equal(await store.latest(owner, "900002", item), null, "another course sees nothing");
});

test("an unchanged re-read writes nothing, and an older observation never replaces a newer one", async () => {
  const store = fixture();
  await store.record(owner, COURSE, [attended("2026-12-12T09:00:00+09:00")]);
  assert.deepEqual(await store.record(owner, COURSE, [attended("2026-12-13T09:00:00+09:00")]), { changed: 0, skipped: 0 });
  assert.deepEqual(await store.record(owner, COURSE, [absent("2026-12-11T09:00:00+09:00")]), { changed: 0, skipped: 1 });
  assert.deepEqual(await store.history(owner, COURSE, item), [attended("2026-12-12T09:00:00+09:00")]);
});

test("the observed table is stored row by row; unconfirmed forms stay unconfirmed and progress is never stored", async () => {
  const html = `<table class="xnlaltas-table"><tbody>
    <tr><td class="xnlaltas-table-column-week_position">1</td><td class="xnlaltas-table-column-lesson_position">1</td>
      <td class="xnlaltas-table-column-attendance_status"><span class="xnlaltas-table-column-attendance_status-inner attendance">출석</span></td></tr>
    <tr><td class="xnlaltas-table-column-week_position">1</td><td class="xnlaltas-table-column-lesson_position">2</td>
      <td class="xnlaltas-table-column-attendance_status"><span class="xnlaltas-table-column-attendance_status-inner late">지각</span></td></tr>
    <tr><td class="xnlaltas-table-column-week_position">1</td><td class="xnlaltas-table-column-lesson_position">3</td>
      <td class="xnlaltas-table-column-attendance_status"></td></tr>
  </tbody></table>`;
  const statuses = readAttendanceTable(html, "2026-12-14T09:00:00+09:00");
  const store = fixture();
  const withProgress = statuses.map(status => ({ ...status, progress: 100 }));
  assert.deepEqual(await store.record(owner, COURSE, withProgress), { changed: 3, skipped: 0 });
  assert.equal((await store.latest(owner, COURSE, { week: "1", lesson: "1" }))?.state, "attended");
  const late = await store.latest(owner, COURSE, { week: "1", lesson: "2" });
  assert.equal(late?.state, "unconfirmed", "지각 is never judged");
  const empty = await store.latest(owner, COURSE, { week: "1", lesson: "3" });
  assert.equal(empty?.state, "unconfirmed", "an empty cell is never 결석");
  for (const status of [late, empty]) assert.equal(Object.hasOwn(status!, "progress"), false, "progress is dropped");
  assert.deepEqual(statuses.map(status => status.state), ["attended", "unconfirmed", "unconfirmed"]);
});

test("a row without week or lesson cannot be keyed and is skipped; a malformed status or course id is refused", async () => {
  const store = fixture();
  const unkeyed: AttendanceStatus = { state: "unconfirmed", marker: null, reason: "status-cell-missing",
    observedAt: "2026-12-14T09:00:00+09:00", evidence: { ...evidence(CELL), week: null } };
  assert.deepEqual(await store.record(owner, COURSE, [unkeyed]), { changed: 0, skipped: 1 });
  const forged = { ...attended("2026-12-14T09:00:00+09:00"), marker: "지각" } as unknown as AttendanceStatus;
  await assert.rejects(store.record(owner, COURSE, [forged]), /invalid attendance status/);
  const wrongSource = { ...absent("2026-12-14T09:00:00+09:00"), evidence: { ...evidence(ABSENT), sourceLocator: "x" } } as unknown as AttendanceStatus;
  await assert.rejects(store.record(owner, COURSE, [wrongSource]), /invalid attendance status/);
  await assert.rejects(store.record(owner, "SYN-101", [attended("2026-12-14T09:00:00+09:00")]), /invalid canvas course id/);
  await assert.rejects(store.latest(owner, "../x", item), /invalid canvas course id/);
});
