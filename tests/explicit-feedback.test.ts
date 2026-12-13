import assert from "node:assert/strict";
import test from "node:test";
import type { BugReport, UserFeedback } from "../packages/contracts/src/user-feedback.js";
import { ExplicitFeedback } from "../packages/vault/src/explicit-feedback.js";
import { FeedbackInbox } from "../packages/vault/src/feedback-inbox.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { TaskTelemetry } from "../packages/vault/src/task-telemetry.js";

// TF02: explicit per-result ratings and bug reports on the FB02 store.
// Run context comes from TF01's run record, never from the client, and
// no raw input, transcript, notice body, key or cookie is stored or logged.
const owner = { tenantId: "fixture-campus", userId: "fixture-student" };
const peer = { ...owner, userId: "fixture-peer" };
const DAY = 24 * 60 * 60 * 1000;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function setup(now = () => Date.parse("2026-12-13T00:00:00Z")) {
  const db = nodeSqlitePort();
  const inbox = new FeedbackInbox(db.sql, now);
  const telemetry = new TaskTelemetry(db.sql);
  const runsOf = (who: typeof owner) => `${who.tenantId}/${who.userId}`;
  telemetry.record(runsOf(owner), { attemptId: "run-1", taskType: "study-page", outcome: "success", failureCause: null,
    route: "ssu-baze", model: "gpt-6.1-terra", settledUSD: 0.01, durationMs: 1200, day: "2026-12-13" });
  const feedback = new ExplicitFeedback(db.sql, (who, runId) => telemetry.run(runsOf(who), runId), now);
  return { db, inbox, feedback };
}

const rating = { requestId: id(1), runId: "run-1", rating: "down", reasons: ["inaccurate", "format"],
  freeText: "학번 20231234 이 틀렸어요", purposeContext: "exam-study", inputFormat: "pdf" };

test("a rating attaches the recorded run context and joins the operator quality rollup", () => {
  const { db, feedback } = setup();
  try {
    assert.equal(feedback.submitRating(owner, rating), "stored");
    const stored = feedback.list(owner)[0] as UserFeedback;
    assert.deepEqual(stored!.runContext, { runId: "run-1", taskType: "study-page", route: "ssu-baze", model: "gpt-6.1-terra", inputFormat: "pdf" });
    assert.equal(stored!.freeText, rating.freeText);
    assert.equal(stored!.purposeContext, "exam-study");
    const report = feedback.operatorReport("2026-12-13");
    assert.deepEqual({ rated: report.rated, negative: report.negative, byReason: report.byReason },
      { rated: 1, negative: 1, byReason: { inaccurate: 1, format: 1 } });
    assert.deepEqual(report.texts, ["학번 [masked] 이 틀렸어요"]);
    // Another student cannot rate a run that is not theirs.
    assert.equal(feedback.submitRating(peer, { ...rating, requestId: id(2) }), "refused");
  } finally { db.close(); }
});

test("every write is idempotent by request id; a changed replay conflicts", () => {
  const { db, feedback } = setup();
  try {
    assert.equal(feedback.submitRating(owner, rating), "stored");
    assert.equal(feedback.submitRating(owner, rating), "duplicate");
    assert.equal(feedback.submitRating(owner, { ...rating, rating: "up" }), "conflict");
    const bug = { requestId: id(3), runId: "run-1", description: "PPT가 비어 있어요", inputFormat: "pptx" };
    assert.equal(feedback.submitBug(owner, bug), "stored");
    assert.equal(feedback.submitBug(owner, bug), "duplicate");
    assert.equal(feedback.list(owner).length, 2);
  } finally { db.close(); }
});

test("a bug report never carries raw input, transcript, notice bodies, keys or cookies", () => {
  const { db, feedback } = setup();
  const logged: string[] = [];
  const original = { log: console.log, error: console.error, warn: console.warn };
  for (const k of ["log", "error", "warn"] as const) console[k] = (...a: unknown[]) => { logged.push(a.map(String).join(" ")); };
  try {
    const secrets = ["RAW-INPUT-원문", "TRANSCRIPT-전사본", "NOTICE-BODY-공지본문", "sk-abcdefghijklmnopqrstuvwxyz0123456789", "__Host-lms-session=" + "q".repeat(43)];
    for (const extra of [{ rawInput: secrets[0] }, { transcript: secrets[1] }, { noticeBody: secrets[2] }, { runContext: { taskType: "x" } }]) {
      assert.equal(feedback.submitBug(owner, { requestId: id(4), runId: "run-1", description: "깨짐", inputFormat: "text", ...extra }), "invalid");
    }
    assert.equal(feedback.submitBug(owner, { requestId: id(5), runId: "run-1", inputFormat: "rtf-or-anything", description: "x" }), "invalid");
    assert.equal(feedback.submitBug(owner, { requestId: id(6), runId: "run-1", inputFormat: "text",
      description: `키 ${secrets[3]} 와 쿠키 ${secrets[4]} 붙여넣음` }), "stored");
    const report = feedback.list(owner)[0] as BugReport;
    assert.equal(report!.kind, "bug");
    assert.equal(report!.rawInputIncluded, false);
    assert.match(report!.description!, /\[redacted\].*\[redacted\]/);
    const dump = JSON.stringify(db.sql.rows("SELECT * FROM user_feedback")) + logged.join("\n");
    for (const secret of secrets) assert.ok(!dump.includes(secret), `leaked ${secret.slice(0, 12)}`);
  } finally {
    Object.assign(console, original);
    db.close();
  }
});

test("FB02 reset and single-event delete cover explicit feedback and fence its replay", () => {
  const { db, inbox, feedback } = setup();
  try {
    assert.equal(feedback.submitRating(owner, rating), "stored");
    assert.equal(inbox.deleteEvent(owner, rating.requestId), true);
    assert.deepEqual(feedback.list(owner), []);
    assert.equal(feedback.submitRating(owner, rating), "refused");
    const second = { ...rating, requestId: id(7) };
    assert.equal(feedback.submitRating(owner, second), "stored");
    inbox.reset(owner);
    assert.deepEqual(feedback.list(owner), []);
    assert.equal(feedback.submitRating(owner, second), "refused");
    assert.equal(feedback.operatorReport("2026-12-13").rated, 0);
  } finally { db.close(); }
});

test("explicit feedback leaves the store after the 30-day retention bound", () => {
  let now = Date.parse("2026-12-13T00:00:00Z");
  const { db, inbox, feedback } = setup(() => now);
  try {
    assert.equal(feedback.submitRating(owner, rating), "stored");
    now += 30 * DAY;
    inbox.enabled(owner);
    assert.deepEqual(feedback.list(owner), []);
  } finally { db.close(); }
});
