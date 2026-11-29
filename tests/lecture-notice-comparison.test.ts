import assert from "node:assert/strict";
import test from "node:test";
import { compareLectureNotices } from "../packages/contracts/src/lecture-notice-comparison.js";
const transcript = { transcriptRef: "transcript-r1", dates: [{ date: "2026-12-04", sourceRef: "t1" }] };
test("incomplete snapshot never emits video-only", () => {
  assert.equal(compareLectureNotices({ snapshotId: "s1", complete: false, observedAt: "2026-11-30T00:00:00Z", noticeDates: [] }, transcript).status, "comparison_pending");
});
test("complete snapshot tags transcript-only dates as-of snapshot time", () => {
  const result = compareLectureNotices({ snapshotId: "s2", complete: true, observedAt: "2026-11-30T00:00:00Z", noticeDates: [] }, transcript);
  assert.equal(result.status, "video_only_as_of");
});
test("matching dates are matched, not video-only", () => {
  assert.equal(compareLectureNotices({ snapshotId: "s3", complete: true, observedAt: "2026-11-30T00:00:00Z", noticeDates: transcript.dates }, transcript).status, "matched");
});
