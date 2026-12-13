import assert from "node:assert/strict";
import test from "node:test";
import { FeedbackInbox } from "../packages/vault/src/feedback-inbox.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";

// FB02 over the FB01 inbox: learning reads only consented, retained,
// undeleted events of the current consent generation; deletion and reset
// leave tombstones so an old reference or summary never becomes eligible again.
const owner = { tenantId: "fixture-campus", userId: "fixture-student" };
const DAY = 24 * 60 * 60 * 1000;

function stored(inbox: FeedbackInbox, surface: "study" | "schedule" = "study") {
  const exposure = inbox.issue(owner, surface)!;
  const summary = { version: 1 as const, exposureId: exposure.id, counts: [{ control: "source" as const, signal: "activate" as const, count: 2 }] };
  assert.equal(inbox.accept(owner, summary), "stored");
  return summary;
}

function setup(now = () => 0) {
  const db = nodeSqlitePort();
  const inbox = new FeedbackInbox(db.sql, now);
  inbox.setEnabled(owner, true);
  return { db, inbox };
}

test("learning reads only stored summaries of an opted-in user, with stable event references", () => {
  const { db, inbox } = setup();
  try {
    const summary = stored(inbox);
    const events = inbox.learningEvents(owner);
    assert.deepEqual(events.map(e => e.ref), [{ tenantId: owner.tenantId, eventId: summary.exposureId, revision: "1" }]);
    assert.deepEqual(events[0]!.summary, summary);
    assert.deepEqual(inbox.eligibility(owner, events[0]!.ref), { eligible: true, generation: 0 });
    assert.deepEqual(inbox.learningEvents({ ...owner, userId: "fixture-peer" }), []);
  } finally { db.close(); }
});

test("opt-out removes eligibility and re-opting in does not replay events of the earlier consent", () => {
  const { db, inbox } = setup();
  try {
    stored(inbox);
    const [old] = inbox.learningEvents(owner);
    inbox.setEnabled(owner, false);
    assert.deepEqual(inbox.learningEvents(owner), []);
    assert.deepEqual(inbox.eligibility(owner, old!.ref), { eligible: false, reason: "revoked" });
    inbox.setEnabled(owner, true);
    assert.deepEqual(inbox.eligibility(owner, old!.ref), { eligible: false, reason: "revoked" });
    const fresh = stored(inbox);
    assert.deepEqual(inbox.learningEvents(owner).map(e => e.ref.eventId), [fresh.exposureId]);
  } finally { db.close(); }
});

test("reset deletes stored feedback, tombstones it and fences replays and stale bindings", () => {
  const { db, inbox } = setup();
  try {
    const first = stored(inbox);
    stored(inbox, "schedule");
    const before = inbox.learningEvents(owner).map(e => e.ref);
    const status = inbox.execute(owner, { kind: "status" }).value as { binding: string; generation: number };
    assert.equal(inbox.execute(owner, { kind: "reset", binding: status.binding, generation: status.generation + 1 }).status, 409);
    const reply = inbox.execute(owner, { kind: "reset", binding: status.binding, generation: status.generation });
    assert.equal(reply.status, 200);
    assert.equal((reply.value as { deleted: number }).deleted, 2);
    assert.equal(db.sql.rows("SELECT id FROM feedback_exposure").length, 0);
    assert.deepEqual(inbox.learningEvents(owner), []);
    // A derived copy holding the old references can no longer use them.
    for (const ref of before) assert.deepEqual(inbox.eligibility(owner, ref), { eligible: false, reason: "deleted" });
    // Replaying the old summary is refused; the consent switch itself is kept.
    assert.equal(inbox.accept(owner, first), "refused");
    assert.equal(inbox.enabled(owner), true);
    assert.equal(inbox.execute(owner, { kind: "exposure", binding: status.binding, generation: status.generation, surface: "study" }).status, 409);
  } finally { db.close(); }
});

test("one event can be deleted on its own", () => {
  const { db, inbox } = setup();
  try {
    const kept = stored(inbox);
    const removed = stored(inbox);
    assert.equal(inbox.deleteEvent(owner, removed.exposureId), true);
    assert.equal(inbox.deleteEvent(owner, removed.exposureId), false);
    assert.deepEqual(inbox.learningEvents(owner).map(e => e.ref.eventId), [kept.exposureId]);
    assert.deepEqual(inbox.eligibility(owner, { tenantId: owner.tenantId, eventId: removed.exposureId, revision: "1" }),
      { eligible: false, reason: "deleted" });
    assert.equal(inbox.deleteEvent({ ...owner, userId: "fixture-peer" }, kept.exposureId), false);
  } finally { db.close(); }
});

test("summaries leave learning after the 30-day retention bound and stay tombstoned once pruned", () => {
  let now = 0;
  const { db, inbox } = setup(() => now);
  try {
    stored(inbox);
    const [event] = inbox.learningEvents(owner);
    now = 30 * DAY - 1;
    assert.equal(inbox.learningEvents(owner).length, 1);
    now = 30 * DAY;
    assert.deepEqual(inbox.learningEvents(owner), []);
    assert.deepEqual(inbox.eligibility(owner, event!.ref), { eligible: false, reason: "deleted" });
    assert.deepEqual(inbox.eligibility(owner, { ...event!.ref, tenantId: "fixture-other" }), { eligible: false, reason: "tenant_mismatch" });
  } finally { db.close(); }
});

test("an existing pre-FB02 inbox migrates in place and its old summaries are never learning input", () => {
  const db = nodeSqlitePort();
  try {
    db.sql.run(`CREATE TABLE feedback_exposure (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, actor TEXT NOT NULL,
      surface TEXT NOT NULL, summary TEXT, created_at INTEGER NOT NULL)`);
    const legacy = { version: 1, exposureId: "00000000-0000-4000-8000-000000000000", counts: [{ control: "source", signal: "activate", count: 1 }] };
    db.sql.run("INSERT INTO feedback_exposure VALUES (?,?,?,?,?,?)", legacy.exposureId, owner.tenantId, owner.userId, "study", JSON.stringify(legacy), 0);
    const inbox = new FeedbackInbox(db.sql, () => 0);
    new FeedbackInbox(db.sql, () => 0); // reopening is idempotent
    inbox.setEnabled(owner, true);
    assert.deepEqual(inbox.learningEvents(owner), []);
    assert.deepEqual(inbox.eligibility(owner, { tenantId: owner.tenantId, eventId: legacy.exposureId, revision: "1" }),
      { eligible: false, reason: "revoked" });
  } finally { db.close(); }
});
