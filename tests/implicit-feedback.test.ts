import assert from "node:assert/strict";
import test from "node:test";
import { FeedbackSession } from "../apps/web/src/feedback-session.js";
import { FeedbackInteraction } from "../apps/web/src/feedback.js";
import { FeedbackInbox } from "../packages/vault/src/feedback-inbox.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";

const owner = { tenantId: "fixture-campus", userId: "fixture-student" };
const peer = { ...owner, userId: "fixture-peer" };

test("feedback is off by default; a study exposure transfers only bounded named counts", () => {
  const db = nodeSqlitePort();
  try {
    const inbox = new FeedbackInbox(db.sql);
    assert.equal(inbox.issue(owner, "study"), null);
    inbox.setEnabled(owner, true);
    const exposure = inbox.issue(owner, "study")!;
    const interaction = new FeedbackInteraction(exposure);
    for (const surface of ["credential", "connection", "takeover", "schedule"]) {
      interaction.observe(surface, "source", "activate");
    }
    interaction.observe("study", "fixture-private-text", "activate");
    interaction.observe("study", "source", "fixture-raw-key");
    for (let i = 0; i < 300; i++) interaction.observe("study", "source", "activate");
    interaction.observe("study", "read-mark", "undo");
    const summary = interaction.finish();
    assert.deepEqual(summary, { version: 1, exposureId: exposure.id, counts: [
      { control: "read-mark", signal: "undo", count: 1 },
      { control: "source", signal: "activate", count: 255 },
    ] });
    assert.equal(interaction.finish(), null);
    assert.equal(inbox.accept(peer, summary), "refused");
    const otherTenant = { ...owner, tenantId: "fixture-other-campus" };
    inbox.setEnabled(peer, true);
    inbox.setEnabled(otherTenant, true);
    assert.equal(inbox.accept(peer, summary), "refused");
    assert.equal(inbox.accept(otherTenant, summary), "refused");
    assert.equal(inbox.accept(owner, summary), "stored");
    assert.equal(inbox.accept(owner, { ...summary, counts: [...summary!.counts].reverse() }), "duplicate");
    assert.equal(inbox.accept(owner, { ...summary, counts: [summary!.counts[1]] }), "conflict");
    const [row] = db.sql.rows("SELECT summary FROM feedback_exposure WHERE id = ?", exposure.id);
    assert.deepEqual(JSON.parse(String(row!.summary)), summary);
  } finally { db.close(); }
});

test("an off or superseded interaction sends no feature, raw events, or pending summary", async () => {
  const commands: object[] = [];
  const exposure = { id: "badc0fee-0000-4000-a000-000000000001", surface: "study" };
  let resolve!: (value: unknown) => void;
  const client = new FeedbackSession(payload => {
    commands.push(payload);
    return new Promise(done => { resolve = done; });
  });
  await client.enter("study");
  client.observe("study", "source", "activate");
  client.leave();
  assert.deepEqual(commands, []);
  client.enable(true);
  await client.enter("takeover");
  const late = client.enter("study");
  client.enable(false);
  client.enable(true);
  resolve(exposure);
  await late;
  client.observe("study", "source", "activate");
  client.leave();
  assert.deepEqual(commands, [{ kind: "exposure", surface: "study" }]);
});

test("an expired exposure cannot store or replay a summary", () => {
  const db = nodeSqlitePort();
  let now = 0;
  try {
    const inbox = new FeedbackInbox(db.sql, () => now);
    inbox.setEnabled(owner, true);
    const capture = new FeedbackInteraction(inbox.issue(owner, "study"));
    capture.observe("study", "source", "activate");
    const summary = capture.finish();
    assert.equal(inbox.accept(owner, summary), "stored");
    now = 30 * 24 * 60 * 60 * 1000;
    assert.equal(inbox.accept(owner, summary), "refused");
    assert.equal(db.sql.rows("SELECT id FROM feedback_exposure").length, 0);
  } finally { db.close(); }
});

test("ingestion rejects raw payloads, unrelated surfaces, and replay after opt-out", () => {
  const db = nodeSqlitePort();
  try {
    const inbox = new FeedbackInbox(db.sql);
    inbox.setEnabled(owner, true);
    const exposure = inbox.issue(owner, "schedule")!;
    const interaction = new FeedbackInteraction(exposure);
    interaction.observe("schedule", "source", "activate");
    const summary = interaction.finish()!;
    const item = summary.counts[0]!;
    for (const raw of [
      { ...summary, typedText: "fixture" }, { ...summary, tenantId: "fixture" },
      { ...summary, counts: [{ ...item, x: 10 }] }, { ...summary, counts: [{ ...item, count: 256 }] },
      { ...summary, counts: [{ ...item, control: "read-mark" }] },
      { ...summary, counts: [item, item] }, { ...summary, counts: [] },
    ]) assert.equal(inbox.accept(owner, raw), "invalid");
    assert.equal(db.sql.rows("SELECT summary FROM feedback_exposure WHERE id = ?", exposure.id)[0]!.summary, null);
    inbox.setEnabled(owner, false);
    assert.equal(inbox.accept(owner, summary), "refused");
    inbox.setEnabled(owner, true);
    assert.equal(inbox.accept(owner, summary), "refused");
    const pending = new FeedbackInteraction(inbox.issue(owner, "schedule")!);
    pending.observe("schedule", "source", "activate");
    pending.discard();
    assert.equal(pending.finish(), null);
  } finally { db.close(); }
});
