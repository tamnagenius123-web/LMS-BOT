// U111: the normal URL's own data (board, notes, materials, marks, agent decisions, the onboarding record) is kept per
// verified account in this browser, under an opaque tag; a shared computer never shows one student's work to the next.
import assert from "node:assert/strict";
import test from "node:test";
import { liveInitialState } from "../apps/web/src/core/actions.js";
import { accountPrefix, accountTag, adoptUnboundLive, createStore, LIVE_PREFIX, liveAccount, loadState, persist,
  type StorageLike } from "../apps/web/src/core/store.js";
import type { StudentConnectionView } from "../apps/web/src/student-connect.js";

function memory(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, get length() { return map.size; }, key: i => [...map.keys()][i] ?? null, getItem: k => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, String(v)); }, removeItem: k => { map.delete(k); } };
}
const quiet = () => {};
const view = (patch: Partial<StudentConnectionView> = {}): StudentConnectionView => ({ state: "connected", loginId: "synthetic-a",
  credential: "sealed", verification: { status: "verified", reason: null }, collection: { status: "committed", reason: null },
  updatedAt: null, ...patch });
const withSticky = (text: string) => {
  const s = liveInitialState();
  return { ...s, board: { ...s.board, items: [{ id: "st-1", type: "sticky" as const, x: 0, y: 0, color: "mint" as const, text, rot: 0, by: "student" as const }] } };
};
const boardText = (state: ReturnType<typeof liveInitialState>) => state.board.items.map(item => "text" in item ? item.text : "").join("|");
const read = (storage: StorageLike, tag: string) => loadState(createStore(storage, quiet, accountPrefix(tag)), liveInitialState(), quiet);

test("one account's board is kept under its own tag: another account reads none of it, the same account reads all", async () => {
  const storage = memory();
  const a = await accountTag(storage, "synthetic-a"), b = await accountTag(storage, "synthetic-b");
  assert.notEqual(a, b);
  assert.equal(await accountTag(storage, "synthetic-a"), a, "the same login gives the same tag in this browser");
  persist(createStore(storage, quiet, accountPrefix(a)), withSticky("A의 메모"), ["board"]);
  assert.equal(boardText(read(storage, b)), "", "student B sees nothing of A's board");
  assert.equal(boardText(read(storage, a)), "A의 메모", "student A gets their board back");
});

test("no key or value ever holds the login id", async () => {
  const storage = memory();
  const tag = await accountTag(storage, "synthetic-login-20261234");
  persist(createStore(storage, quiet, accountPrefix(tag)), withSticky("메모"), ["board", "notes", "agent"]);
  for (const [key, value] of storage.map) {
    assert.doesNotMatch(key, /synthetic-login|20261234/);
    assert.doesNotMatch(value, /synthetic-login|20261234/);
  }
  assert.match(tag, /^t-[0-9a-f]{16}$/);
});

test("data kept before accounts were told apart goes to the first account bound here, and never to a later one", async () => {
  const storage = memory();
  storage.setItem(LIVE_PREFIX + "board.main", JSON.stringify(withSticky("예전 메모").board));
  storage.setItem(LIVE_PREFIX + "onboarding", JSON.stringify({ v: 1 }));
  const a = await accountTag(storage, "synthetic-a"), b = await accountTag(storage, "synthetic-b");
  assert.equal(adoptUnboundLive([storage], a), 2);
  assert.equal(boardText(read(storage, a)), "예전 메모");
  assert.equal(storage.getItem(LIVE_PREFIX + "board.main"), null, "the unbound copy is gone");
  // a stray unbound key written later (an older tab) is dropped, not handed to the next account
  storage.setItem(LIVE_PREFIX + "board.main", JSON.stringify(withSticky("다른 탭").board));
  assert.equal(adoptUnboundLive([storage], b), 0);
  assert.equal(boardText(read(storage, b)), "");
  assert.equal(storage.getItem(LIVE_PREFIX + "board.main"), null);
  assert.equal(adoptUnboundLive([storage], a), 0, "idempotent");
  assert.equal(boardText(read(storage, a)), "예전 메모");
});

test("which account the page may show: only a verified connection binds; an unreadable answer changes nothing", () => {
  assert.deepEqual(liveAccount(view()), { kind: "bind", loginId: "synthetic-a" });
  for (const unverified of [view({ state: "unconnected", loginId: null }),
    view({ state: "unconnected", loginId: null, credential: "absent", verification: { status: "unavailable", reason: null } }), view({ verification: { status: "rejected", reason: "x" } }),
    view({ state: "needs_user_action", verification: { status: "needs_user_action", reason: null } }), view({ state: "failed" })])
    assert.deepEqual(liveAccount(unverified), { kind: "unbind" }, JSON.stringify(unverified));
  assert.deepEqual(liveAccount("unavailable"), { kind: "keep" }, "a failed read proves no other student");
  assert.deepEqual(liveAccount(null), { kind: "keep" }, "still reading");
  assert.deepEqual(liveAccount(view({ verification: { status: "unavailable", reason: null } })), { kind: "keep" },
    "the school could not be asked: still this session's student");
});
