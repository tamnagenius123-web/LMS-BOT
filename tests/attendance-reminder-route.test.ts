import assert from "node:assert/strict";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { DETAIL_ORIGIN, sourceDetailFixture } from "./student-source-detail-fixture.js";

// U33a: the gateway serves POST /api/student/attendance-reminders through the reminder route, read back end to end.
test("the gateway routes the reminder route: unauthenticated is refused, a window is stored, no calendar is unavailable", async t => {
  const f = await sourceDetailFixture("reminder-course", "notice"); t.after(f.close);
  const url = DETAIL_ORIGIN + "/api/student/attendance-reminders";
  const post = (body: unknown, cookie?: string) => gateway.fetch(new Request(url, { method: "POST", body: JSON.stringify(body),
    headers: { origin: DETAIL_ORIGIN, "content-type": "application/json", ...(cookie ? { cookie } : {}) } }), f.env);
  assert.equal((await post({ action: "list" })).status, 401);
  const empty = await post({ action: "list" }, f.cookie);
  assert.equal(empty.status, 200);
  const { asOf, ...answer } = await empty.json() as { asOf: string };
  assert.deepEqual(answer, { setting: { windows: [], updatedAt: null }, receipts: [], nextOpensAt: null });
  assert.ok(!Number.isNaN(Date.parse(asOf)), "U138: the answer carries the server's instant");
  const set = await post({ action: "set-windows", base: null, windows: [{ kind: "deadline", leadMinutes: 60 }] }, f.cookie);
  assert.equal(set.status, 200);
  assert.deepEqual((await set.json() as { setting: { windows: unknown[] } }).setting.windows, [{ kind: "deadline", leadMinutes: 60 }]);
  // This fixture has no digest service, so there is no calendar to schedule from: unavailable, never a guessed empty list.
  assert.equal((await post({ action: "list" }, f.cookie)).status, 503);
});
