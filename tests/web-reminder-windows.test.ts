import assert from "node:assert/strict";
import test from "node:test";
import { draftAfterConflict, draftAfterRead, readReminders } from "../apps/web/src/live/attendance-reminders.js";

// U116: the 알림 시간 pane's draft and the client's set-windows. A save names its base; a 409 "changed" brings the
// current setting; an untouched draft follows every read; an edited draft is kept, with the newer windows beside it.
const A = { kind: "attendance" as const, leadMinutes: 120 }, D = { kind: "deadline" as const, leadMinutes: 1440 };
const setting = (windows: typeof A[], updatedAt: string | null) => ({ windows, updatedAt });

test("U116 red: set-windows sends its base, and a 409 changed answer returns the current setting", async () => {
  const sent: unknown[] = [];
  const fetcher = (async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return Response.json({ status: "changed", setting: setting([A], "2026-12-14T00:00:01.000Z") }, { status: 409 });
  }) as typeof fetch;
  const read = await readReminders({ action: "set-windows", base: null, windows: [D] }, fetcher);
  assert.deepEqual(sent, [{ action: "set-windows", base: null, windows: [D] }]);
  assert.deepEqual(read, { status: "changed", setting: setting([A], "2026-12-14T00:00:01.000Z") });
});

test("U116 red: an untouched draft follows every read; an edited draft keeps the student's windows and its base", () => {
  const first = draftAfterRead(null, setting([], null));
  assert.deepEqual(first, { windows: [], base: null, edited: false });
  // Another device saved; this tab only re-read: the untouched draft follows it.
  assert.deepEqual(draftAfterRead(first, setting([A], "v1")), { windows: [A], base: "v1", edited: false });
  // The student edited: a later read leaves the edit and its base alone.
  const edited = { windows: [D], base: null, edited: true };
  assert.deepEqual(draftAfterRead(edited, setting([A], "v1")), edited);
});

test("U116 red: after a conflict the student's draft stays, now on the current base, so 저장 re-applies it", () => {
  const edited = { windows: [D], base: null, edited: true };
  assert.deepEqual(draftAfterConflict(edited, setting([A], "v1")), { windows: [D], base: "v1", edited: true });
});
