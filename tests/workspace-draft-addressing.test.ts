import assert from "node:assert/strict";
import test from "node:test";
import { draftAddressing } from "../apps/web/src/options/c/workspace.js";

// U85 — a professor draft from a Gmail thread is addressed to the newest mail the student did not send, and cites at
// most the gateway's 20 sources: the newest messages, always including the one being replied to.
const mail = (n: number, fromSelf: boolean | undefined, senderAddress = fromSelf ? "me@example.com" : "prof.kim@example.edu") =>
  ({ messageId: "m" + n, sourceHash: "h" + n, senderAddress, subject: "기말 과제 " + n, ...(fromSelf === undefined ? {} : { fromSelf }) });
const ids = (cited: { messageId: string }[]) => cited.map(c => c.messageId);

test("U85: when the student wrote the last mail, the draft goes to the professor's newest mail, not the student", () => {
  const thread = [mail(1, false), mail(2, true), mail(3, false, "ta@example.edu"), mail(4, true)];
  const a = draftAddressing(thread);
  assert.equal(a.replyTo?.senderAddress, "ta@example.edu");
  assert.equal(a.replyTo?.messageId, "m3");
  assert.deepEqual(ids(a.cited), ["m1", "m2", "m3", "m4"]);
});

test("U85: with no mail the student did not send, or an unknown sender, no recipient is guessed", () => {
  assert.equal(draftAddressing([mail(1, true), mail(2, true)]).replyTo, null);
  // a record read before U85 has no label data: unknown is never taken for the professor
  assert.equal(draftAddressing([mail(1, undefined), mail(2, true)]).replyTo, null);
  assert.equal(draftAddressing([mail(1, false), mail(2, undefined)]).replyTo?.messageId, "m1");
});

test("U85: a thread longer than 20 mails cites the 20 newest, swapping in the replied-to mail for the oldest of them", () => {
  const long = Array.from({ length: 25 }, (_, i) => mail(i + 1, i + 1 === 3 ? false : true));
  const a = draftAddressing(long);
  assert.equal(a.replyTo?.messageId, "m3");
  assert.equal(a.cited.length, 20);
  assert.deepEqual(ids(a.cited), ["m3", ...Array.from({ length: 19 }, (_, i) => "m" + (i + 7))]);
  const recent = Array.from({ length: 30 }, (_, i) => mail(i + 1, i % 2 === 0));
  const b = draftAddressing(recent);
  assert.deepEqual(ids(b.cited), Array.from({ length: 20 }, (_, i) => "m" + (i + 11)));
  assert.equal(b.replyTo?.messageId, "m30");
  assert.deepEqual(draftAddressing(recent).cited, b.cited, "deterministic");
  assert.deepEqual(b.cited[0], { messageId: "m11", sourceHash: "h11" }, "a citation carries only the id and hash");
});
