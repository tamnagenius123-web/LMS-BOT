import assert from "node:assert/strict";
import test from "node:test";
import { FeedbackInbox } from "../packages/vault/src/feedback-inbox.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { handleStudentFeedback } from "../workers/gateway/src/student-feedback.js";

// FB02 student route: reset and single-event delete go through the same
// session and origin fences as the other feedback commands, and stay
// available without the read-source capability.
const owner = { tenantId: "fixture-campus", userId: "fixture-student" };

function harness(canRead: boolean) {
  const db = nodeSqlitePort();
  const inbox = new FeedbackInbox(db.sql);
  const sessions = { async readSession() {
    return { ...owner, enabledCapabilities: canRead ? ["read-source"] : [], expiresAt: "2099-01-01T00:00:00Z", revokedAt: null };
  } };
  const call = (body: unknown, opts: { origin?: string; cookie?: boolean } = {}) => handleStudentFeedback(new Request("https://fixture.invalid/feedback", {
    method: "POST", body: JSON.stringify(body),
    headers: { origin: opts.origin ?? "https://fixture.invalid", ...(opts.cookie === false ? {} : { cookie: "__Host-lms-session=" + "q".repeat(43) }) },
  }), sessions, async (who, command) => inbox.execute(who, command));
  return { db, inbox, call };
}

function storeOne(inbox: FeedbackInbox) {
  inbox.setEnabled(owner, true);
  const exposure = inbox.issue(owner, "study")!;
  assert.equal(inbox.accept(owner, { version: 1, exposureId: exposure.id, counts: [{ control: "source", signal: "activate", count: 1 }] }), "stored");
  return exposure.id;
}

test("a student without read-source can still reset and delete their own feedback", async () => {
  const { db, inbox, call } = harness(false);
  try {
    const first = storeOne(inbox), second = storeOne(inbox);
    const status = await (await call({ kind: "status" })).json() as { binding: string; generation: number; canCollect: boolean };
    assert.equal(status.canCollect, false);
    assert.equal((await call({ kind: "exposure", binding: status.binding, generation: status.generation, surface: "study" })).status, 403);

    const deleted = await call({ kind: "delete", binding: status.binding, eventId: first });
    assert.deepEqual([deleted.status, await deleted.json()], [200, { deleted: true }]);
    assert.deepEqual(inbox.learningEvents(owner).map(e => e.ref.eventId), [second]);

    assert.equal((await call({ kind: "reset", binding: status.binding, generation: status.generation + 1 })).status, 409);
    const reset = await call({ kind: "reset", binding: status.binding, generation: status.generation });
    assert.equal(reset.status, 200);
    const value = await reset.json() as { deleted: number; generation: number };
    assert.equal(value.deleted, 1);
    assert.equal(value.generation, status.generation + 1);
    assert.deepEqual(inbox.learningEvents(owner), []);
  } finally { db.close(); }
});

test("reset and delete keep the session, origin and shape fences", async () => {
  const { db, inbox, call } = harness(true);
  try {
    storeOne(inbox);
    const { binding, generation } = inbox.execute(owner, { kind: "status" }).value as { binding: string; generation: number };
    assert.equal((await call({ kind: "reset", binding, generation }, { cookie: false })).status, 401);
    assert.equal((await call({ kind: "reset", binding, generation }, { origin: "https://evil.invalid" })).status, 403);
    assert.equal((await call({ kind: "reset", binding: "other", generation })).status, 409);
    assert.equal((await call({ kind: "delete", binding, eventId: "not-a-uuid" })).status, 400);
    assert.equal((await call({ kind: "reset", binding, generation, extra: 1 })).status, 400);
    assert.equal(inbox.learningEvents(owner).length, 1);
  } finally { db.close(); }
});
