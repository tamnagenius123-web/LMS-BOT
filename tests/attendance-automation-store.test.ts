import assert from "node:assert/strict";
import test from "node:test";
import { ATTENDANCE_ACTION, ATTENDANCE_SOURCE_LOCATOR, type AttendanceAttempt, type AttendanceStatus } from "../packages/contracts/src/attendance.js";
import { courseKeyOf } from "../packages/contracts/src/timetable.js";
import { VaultStore } from "../packages/vault/src/vault-store.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { AttendanceAutomationStore, termEndOf } from "../workers/gateway/src/attendance-automation-store.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";

// U34.1: the per-user opt-in and attempt ledger. Grant and revoke are idempotent for one scope; every change is a new
// version and every version stays readable. Attempts only move forward. Synthetic owners and courses only.
const owner = { tenantId: "app:" + "a".repeat(32), userId: "app:" + "a".repeat(32) };
const other = { tenantId: "app:" + "b".repeat(32), userId: "app:" + "b".repeat(32) };
const sharedTenantPeer = { tenantId: owner.tenantId, userId: "app:" + "c".repeat(32) };
const course = courseKeyOf("2026-2", "SYN-101", "01");
function fixture(start = "2026-12-01T09:00:00+09:00") {
  let now = start;
  const store = new AttendanceAutomationStore(new VaultStore(r2ObjectStore(fakeR2Bucket())), () => now);
  return { store, at: (value: string) => { now = value; } };
}

test("the opt-in for a term expires at that term's last day, and a term with no known shape cannot be granted", async () => {
  assert.equal(termEndOf("2026-1"), "2026-07-31T23:59:59+09:00");
  assert.equal(termEndOf("2026-2"), "2026-12-31T23:59:59+09:00");
  assert.equal(termEndOf("2026-summer"), null);
  const { store } = fixture();
  await assert.rejects(store.grant(owner, courseKeyOf("2026-summer", "SYN-101", "01")), /term/);
});

test("grant and revoke are idempotent for one scope, every change is a new version, and every version reads back", async () => {
  const { store, at } = fixture();
  assert.equal(await store.optIn(owner, course), null);
  const first = await store.grant(owner, course);
  assert.equal(first.changed, true);
  assert.deepEqual(first.optIn, { courseKey: course, term: "2026-2", action: ATTENDANCE_ACTION, version: 1,
    grantedAt: "2026-12-01T09:00:00+09:00", expiresAt: "2026-12-31T23:59:59+09:00", revokedAt: null });
  at("2026-12-02T09:00:00+09:00");
  assert.deepEqual(await store.grant(owner, course), { optIn: first.optIn, changed: false }, "a standing grant is not granted again");
  const revoked = await store.revoke(owner, course);
  assert.equal(revoked.changed, true);
  assert.deepEqual(revoked.optIn, { ...first.optIn, version: 2, revokedAt: "2026-12-02T09:00:00+09:00" });
  assert.deepEqual(await store.revoke(owner, course), { optIn: revoked.optIn, changed: false });
  at("2026-12-03T09:00:00+09:00");
  const again = await store.grant(owner, course);
  assert.deepEqual(again.optIn, { ...first.optIn, version: 3, grantedAt: "2026-12-03T09:00:00+09:00" });
  assert.deepEqual((await store.versions(owner, course)).map(v => [v.version, v.revokedAt !== null]), [[1, false], [2, true], [3, false]]);
  assert.deepEqual(await store.optIn(owner, course), again.optIn);
  assert.deepEqual(await store.listOptIns(owner), [again.optIn]);
});

test("revoking nothing changes nothing, an ended term cannot be granted again, and another student sees none of it", async () => {
  const { store, at } = fixture();
  assert.deepEqual(await store.revoke(owner, course), { optIn: null, changed: false });
  const granted = await store.grant(owner, course);
  at("2027-01-02T09:00:00+09:00");
  await assert.rejects(store.grant(owner, course), /ended/);
  assert.deepEqual(await store.optIn(owner, course), granted.optIn, "the expired grant stays as recorded; the gate refuses it");
  assert.equal(await store.optIn(other, course), null);
  assert.equal(await store.optIn(sharedTenantPeer, course), null, "a peer in the same tenant sees nothing either");
  assert.deepEqual(await store.listOptIns(sharedTenantPeer), []);
  assert.deepEqual(await store.listOptIns(other), []);
  assert.deepEqual(await store.listAttempts(other, course), []);
});

const NOW = "2026-12-05T10:00:00+09:00";
const status = (state: "attended" | "not-attended"): AttendanceStatus => ({ state, marker: state === "attended" ? "출석" : "결석",
  observedAt: NOW, evidence: { sourceLocator: ATTENDANCE_SOURCE_LOCATOR, selector: "td.xnlaltas-table-column-attendance_status", week: "3", lesson: "1" } } as AttendanceStatus);
const attempt = (state: AttendanceAttempt["state"], patch: Partial<AttendanceAttempt> = {}): AttendanceAttempt => ({ attemptKey: "synthetic-attempt-1",
  courseKey: course, term: "2026-2", action: ATTENDANCE_ACTION, item: { week: "3", lesson: "1" }, optInVersion: 1,
  preDispatch: status("not-attended"), state, postAction: state === "reconciled" ? status("attended") : null,
  createdAt: NOW, updatedAt: NOW, ...patch });

test("an attempt moves only forward, a replayed state is not a new version, and its readback is kept", async () => {
  const { store } = fixture();
  assert.deepEqual(await store.listAttempts(owner, course), []);
  assert.equal((await store.recordAttempt(owner, attempt("planned"))).changed, true);
  assert.equal((await store.recordAttempt(owner, attempt("planned"))).changed, false);
  assert.equal((await store.recordAttempt(owner, attempt("dispatched"))).changed, true);
  assert.equal((await store.recordAttempt(owner, attempt("reconciled"))).changed, true);
  await assert.rejects(store.recordAttempt(owner, attempt("dispatched")), /backward/);
  await assert.rejects(store.recordAttempt(owner, attempt("unknown")), /backward/);
  await assert.rejects(store.recordAttempt(owner, attempt("reconciled", { postAction: null })), /readback/);
  await assert.rejects(store.recordAttempt(owner, attempt("planned", { attemptKey: "bad key/../x" })), /attempt/);
  const [stored] = await store.listAttempts(owner, course);
  assert.equal(stored!.state, "reconciled"); assert.equal(stored!.postAction?.marker, "출석");
});
