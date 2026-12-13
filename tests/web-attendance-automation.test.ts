import assert from "node:assert/strict";
import test from "node:test";
import { changeOptIn, loadAttendance, standing } from "../apps/web/src/live/attendance-automation.js";
import { optInWords } from "../apps/web/src/options/c/attendance.js";

// U34.1: the web client's reading of the attendance route, and the words a switch shows. Synthetic values only.
const optIn = { courseKey: "2026-2/TST1001/01", term: "2026-2", action: "online-attendance" as const, version: 1,
  grantedAt: "2026-12-05T10:00:00+09:00", expiresAt: "2026-12-31T23:59:59+09:00", revokedAt: null };
const NOW = Date.parse("2026-12-06T00:00:00+09:00");
const answer = (status: number, body: unknown = {}) => (async () => Response.json(body, { status })) as unknown as typeof fetch;

test("a pressed switch maps 401 to the expired state, and refusals and malformed bodies never read as done", async () => {
  assert.deepEqual(await changeOptIn("grant", optIn.courseKey, "r1", answer(401)), { status: "expired" });
  assert.deepEqual(await changeOptIn("grant", optIn.courseKey, "r1", answer(403)), { status: "forbidden" });
  assert.deepEqual(await changeOptIn("grant", optIn.courseKey, "r1", answer(422)), { status: "not-allowed" });
  assert.deepEqual(await changeOptIn("grant", optIn.courseKey, "r1", answer(200, { changed: true })), { status: "unavailable" });
  assert.deepEqual(await changeOptIn("grant", optIn.courseKey, "r1", answer(200, { optIn, changed: true })), { status: "ready", optIn });
  assert.deepEqual(await loadAttendance(answer(200, { courses: [{ courseId: "x" }] })), { status: "unavailable" });
  assert.deepEqual(await loadAttendance(answer(401)), { status: "signed-out" });
});

test("the switch words say on with version and end, revoked, ended, or not eligible", () => {
  assert.equal(standing(optIn, NOW), true);
  assert.equal(optInWords(optIn, true, NOW), "켜짐 · 버전 1 · 2026-12-31까지");
  assert.equal(optInWords({ ...optIn, version: 2, revokedAt: "2026-12-06T09:00:00+09:00" }, true, NOW), "꺼짐 · 버전 2에서 철회했어요 (2026-12-06)");
  assert.equal(optInWords(optIn, true, Date.parse("2027-01-01T00:00:00+09:00")), "꺼짐 · 기간이 끝났어요 (2026-12-31)");
  assert.equal(optInWords(null, true, NOW), "꺼짐 · 아직 켠 적 없어요");
  // U87: the server writes UTC instants; a day is the KST calendar day, also before 09:00 KST
  assert.equal(optInWords({ ...optIn, expiresAt: "2026-12-30T15:30:00Z" }, true, NOW), "켜짐 · 버전 1 · 2026-12-31까지");
  assert.equal(optInWords({ ...optIn, version: 2, revokedAt: "2026-12-05T15:30:00.000Z" }, true, NOW), "꺼짐 · 버전 2에서 철회했어요 (2026-12-06)");
  assert.equal(optInWords(null, false, NOW), "학기 끝을 알 수 없는 과목이라 켤 수 없어요");
});
