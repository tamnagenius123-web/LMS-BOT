// U110: the live source says whether what was read at an epoch still speaks for this account, so 원문 보기 can be kept
// across a hidden tab and shown again only once the resume read names the same account.
import assert from "node:assert/strict";
import test from "node:test";
import { createLiveSource } from "../apps/web/src/live/source.js";
import type { ConnectionRead } from "../apps/web/src/student-connect.js";

const view = (loginId: string | null) => ({ kind: "view", view: { state: "connected", loginId, credential: "sealed",
  verification: { status: "unavailable", reason: null }, collection: { status: "not_started", reason: null }, updatedAt: null } }) as ConnectionRead;
function sourceWith(first: ConnectionRead) {
  const answers: ConnectionRead[] = [first];
  const source = createLiveSource({} as HTMLElement, async () => answers.shift() ?? { kind: "unavailable" }, undefined,
    async () => ({ status: "unavailable" }));
  return { source, next: (read: ConnectionRead) => answers.push(read) };
}

test("a hide is held until the resume read names the same account, then the earlier read is the same account's", async () => {
  const { source, next } = sourceWith(view("student-a"));
  await source.load();
  assert.equal(source.continuity(0), "same", "nothing cleared yet");
  source.suspend(true);
  assert.equal(source.continuity(0), "held");
  next(view("student-a"));
  source.resume(); await new Promise(r => setImmediate(r));
  assert.equal(source.continuity(0), "same");
});

test("another account, a sign-out or an account with no login id on return is a change", async () => {
  for (const back of [view("student-b"), { kind: "sign_in_required" } as ConnectionRead]) {
    const { source, next } = sourceWith(view("student-a"));
    await source.load();
    source.suspend(true); next(back);
    source.resume(); await new Promise(r => setImmediate(r));
    assert.equal(source.continuity(0), "changed", JSON.stringify(back));
  }
  const { source } = sourceWith(view(null));
  await source.load();
  source.suspend(true);
  assert.equal(source.continuity(0), "changed", "nothing to confirm against is never held");
});

test("a failed resume read keeps it held; pagehide, a refresh or an account change is a change", async () => {
  const { source, next } = sourceWith(view("student-a"));
  await source.load();
  source.suspend(true); next({ kind: "unavailable" });
  source.resume(); await new Promise(r => setImmediate(r));
  assert.equal(source.continuity(0), "held", "an unreadable answer never confirms");
  source.suspend(true); source.suspend();
  assert.equal(source.continuity(0), "changed", "pagehide after the hide");
  const other = sourceWith(view("student-a"));
  await other.source.load();
  other.source.account("changing");
  assert.equal(other.source.continuity(0), "changed");
});
