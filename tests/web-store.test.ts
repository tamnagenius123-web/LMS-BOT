import assert from "node:assert/strict";
import test from "node:test";
import { applyBoardOp, DEFAULT_OPTION, initialState, liveInitialState } from "../apps/web/src/core/actions.js";
import { demoFixtures } from "../apps/web/src/core/fixtures.js";
import {
  createStore, importLegacyPassed, LEGACY_GHOST_KEY, LEGACY_PREFIX, LIVE_PREFIX, loadState, migrateLegacy, PASSED_GHOST_HINT, persist, PREFIX, saveRecord,
  syncFromStorage, WARN_CORRUPT, WARN_WRITE, type StorageLike,
} from "../apps/web/src/core/store.js";

class MemoryStorage implements StorageLike {
  map = new Map<string, string>();
  get length() { return this.map.size; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
  removeItem(k: string) { this.map.delete(k); }
}
class FullStorage extends MemoryStorage {
  override setItem(): void { throw new Error("QuotaExceededError"); }
  override removeItem(): void { throw new Error("QuotaExceededError"); }
}

test("everything is written under lms-bot.v1. and reads back", () => {
  const storage = new MemoryStorage(), warnings: string[] = [];
  const store = createStore(storage, w => warnings.push(w));
  const base = initialState(demoFixtures);
  const s = { ...base, prefs: { option: "c" as const, theme: "dark" as const, motion: "reduced" as const },
    board: applyBoardOp(base.board, { op: "move", id: "b1", x: 200, y: 208 }), todosDone: ["t2"], inboxDone: { i1: "seen" as const } };
  persist(store, s, ["prefs", "board", "todos", "inbox", "notes"]);
  assert.ok([...storage.map.keys()].every(k => k.startsWith(PREFIX)));
  const back = loadState(store, initialState(demoFixtures), w => warnings.push(w));
  assert.deepEqual(back.prefs, s.prefs);
  assert.deepEqual(back.board.items.find(i => i.id === "b1")?.x, 200);
  assert.deepEqual([back.todosDone, back.inboxDone], [["t2"], { i1: "seen" }]);
  assert.equal(Object.keys(back.notes).length, demoFixtures.notes.length);
  assert.deepEqual(warnings, []);
});

test("the retired prefix moves once; a second run changes nothing and never overwrites newer keys", () => {
  const storage = new MemoryStorage();
  storage.setItem(LEGACY_PREFIX + "record.a1", "{\"old\":1}");
  storage.setItem(LEGACY_PREFIX + "marks.a1", "[\"p0\"]");
  storage.setItem(LEGACY_PREFIX + "current", "a1");
  storage.setItem(PREFIX + "current", "newer");
  storage.setItem("other.app", "keep");
  assert.equal(migrateLegacy(storage), 2);
  const after = new Map(storage.map);
  assert.equal(storage.getItem(PREFIX + "current"), "newer");
  assert.equal(storage.getItem(PREFIX + "marks.a1"), "[\"p0\"]");
  assert.ok(![...storage.map.keys()].some(k => k.startsWith(LEGACY_PREFIX)));
  assert.equal(migrateLegacy(storage), 0);
  assert.deepEqual(storage.map, after);
});

test("a storage that throws warns, reports failure, and leaves the app usable", () => {
  const warnings: string[] = [];
  const store = createStore(new FullStorage(), w => warnings.push(w));
  assert.equal(store.set("ui", "b"), false);
  assert.deepEqual(warnings, [WARN_WRITE]);
  const record = { id: "x1", created: 1, material: { course: "과목", title: "제목", kind: "notice" as const, body: "본문" } };
  assert.equal(saveRecord(store, record), false);
  const blocked = createStore(null, w => warnings.push(w));
  assert.equal(blocked.available, false);
  assert.equal(blocked.get("ui"), null);
  assert.equal(loadState(blocked, initialState(demoFixtures), w => warnings.push(w)).prefs.option, DEFAULT_OPTION, "blocked storage falls back to the default option");
});

test("malformed values keep their keys, warn once, and fall back to the seed", () => {
  const storage = new MemoryStorage(), warnings: string[] = [];
  storage.setItem(PREFIX + "board.main", "{not json");
  storage.setItem(PREFIX + "record.r1", JSON.stringify({ id: "other", material: {}, created: 1 }));
  const store = createStore(storage, w => warnings.push(w));
  const s = loadState(store, initialState(demoFixtures), w => warnings.push(w));
  assert.deepEqual(s.board, demoFixtures.board);
  assert.equal(s.materials.length, 0);
  assert.deepEqual(warnings, [WARN_CORRUPT]);
  assert.equal(storage.getItem(PREFIX + "board.main"), "{not json");
});

test("another tab's write syncs only the slice it touched; tab-only materials survive a clear", () => {
  const storage = new MemoryStorage(), store = createStore(storage, () => {});
  const base = initialState(demoFixtures);
  storage.setItem(PREFIX + "board.main", JSON.stringify(applyBoardOp(base.board, { op: "remove", ids: ["s3"] })));
  const r = syncFromStorage(store, base, PREFIX + "board.main", initialState(demoFixtures), () => {});
  assert.deepEqual(r?.scopes, ["board"]);
  assert.ok(!r?.state.board.items.some(i => i.id === "s3"));
  assert.equal(syncFromStorage(store, base, "unrelated", base, () => {}), null);
  const tabOnly = { id: "u1", created: 2, material: { course: "과목", title: "임시", kind: "notice" as const, body: "본문" } };
  const cleared = syncFromStorage(store, { ...base, materials: [tabOnly], unsaved: ["u1"] }, null, initialState(demoFixtures), () => {});
  assert.deepEqual(cleared?.state.materials.map(m => m.id), ["u1"]);
});

test("marks for a material that could not be saved stay in the tab", () => {
  const storage = new MemoryStorage(), store = createStore(storage, () => {});
  const rec = { id: "u2", created: 3, material: { course: "과목", title: "임시", kind: "notice" as const, body: "본문" } };
  persist(store, { ...initialState(demoFixtures), materials: [rec], unsaved: ["u2"], marks: { u2: ["p0"] }, published: ["u2"] }, ["materials"]);
  assert.equal(storage.getItem(PREFIX + "marks.u2"), null);
});

/** Chromium's localStorage key(i) order is hash-based and shifts after every write (verifier V-F03).
 *  This fake reorders its keys by a hash salted with a write counter, so index walks see a new order each time. */
class ShufflingStorage extends MemoryStorage {
  writes = 0;
  override key(i: number) {
    const h = (k: string) => [...`${k}#${this.writes}`].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 7);
    return [...this.map.keys()].sort((x, y) => h(x) - h(y))[i] ?? null;
  }
  override setItem(k: string, v: string) { this.writes++; super.setItem(k, v); }
  override removeItem(k: string) { this.writes++; super.removeItem(k); }
}

test("the legacy move visits every key in one run even when the storage reorders keys after each write", () => {
  const storage = new ShufflingStorage();
  const legacy = ["record.old1", "marks.old1", "published.old1", "record.old2", "marks.old2", "theme", "ui", "custom.unknown",
    ...Array.from({ length: 32 }, (_, i) => `record.bulk${i}`)];
  for (const k of legacy) storage.setItem(LEGACY_PREFIX + k, JSON.stringify(k));
  storage.setItem("other.app", "keep");
  assert.equal(migrateLegacy(storage), legacy.length, "every legacy key moves on the first load");
  assert.deepEqual([...storage.map.keys()].filter(k => k.startsWith(LEGACY_PREFIX)), [], "nothing is left for a later load");
  for (const k of legacy) assert.equal(storage.getItem(PREFIX + k), JSON.stringify(k), k);
  // A record and its read marks move together, so a later tick cannot strand (and then delete) the old marks.
  assert.equal(storage.getItem(PREFIX + "marks.old1"), JSON.stringify("marks.old1"));
  assert.equal(storage.getItem("other.app"), "keep");
  assert.equal(migrateLegacy(storage), 0);
});

test("passed suggestions persist as agent.passed, read back, and sync from another tab", () => {
  const storage = new MemoryStorage(), store = createStore(storage, () => {});
  const s = { ...initialState(demoFixtures), passed: ["d.ghost-hint"] };
  persist(store, s, ["agent"]);
  assert.equal(storage.getItem(PREFIX + "agent.passed"), JSON.stringify(["d.ghost-hint"]));
  assert.deepEqual(loadState(store, initialState(demoFixtures), () => {}).passed, ["d.ghost-hint"]);
  storage.setItem(PREFIX + "agent.passed", JSON.stringify(["d.ghost-hint", "x"]));
  const r = syncFromStorage(store, s, PREFIX + "agent.passed", initialState(demoFixtures), () => {});
  assert.deepEqual([r?.scopes, r?.state.passed], [["agent"], ["d.ghost-hint", "x"]]);
});

test("option d's old tab-scoped choice is imported once into the durable list", () => {
  const session = (v: string | null) => ({ getItem: (k: string) => (k === LEGACY_GHOST_KEY ? v : null) });
  const base = initialState(demoFixtures);
  const imported = importLegacyPassed(session("1"), base);
  assert.deepEqual(imported?.passed, [PASSED_GHOST_HINT]);
  assert.equal(importLegacyPassed(session("1"), imported!), null, "already imported: no change");
  assert.equal(importLegacyPassed(session(null), base), null);
  assert.equal(importLegacyPassed(null, base), null, "blocked sessionStorage");
});

test("live user data lives under its own prefix while option, theme and motion stay shared with preview", () => {
  const storage = new MemoryStorage(), warn = () => {};
  const shared = createStore(storage, warn), liveStore = createStore(storage, warn, LIVE_PREFIX);
  assert.equal(liveStore.prefix, LIVE_PREFIX);
  const previewState = { ...initialState(demoFixtures), prefs: { option: "a" as const, theme: "dark" as const, motion: "system" as const } };
  persist(shared, previewState, ["prefs", "board", "agent"]);
  const fresh = liveInitialState();
  const live = loadState(liveStore, fresh, warn, shared);
  assert.deepEqual(live.prefs, previewState.prefs, "prefs are shared");
  assert.deepEqual(live.board, fresh.board, "the preview board never reaches live");
  const mine = { ...live, board: applyBoardOp(live.board, { op: "add-item", item: { id: "s-me", type: "sticky", x: 1, y: 2, color: "mint", rot: 0, text: "내 메모", by: "student" } }), prefs: { ...live.prefs, option: "d" as const } };
  persist(liveStore, mine, ["board", "prefs"], shared);
  assert.ok(storage.getItem(LIVE_PREFIX + "board.main")?.includes("내 메모"));
  assert.equal(storage.getItem(PREFIX + "ui"), "d", "the option choice is shared");
  assert.equal(storage.getItem(LIVE_PREFIX + "ui"), null);
  assert.ok(!loadState(shared, initialState(demoFixtures), warn).board.items.some(i => i.id === "s-me"), "live edits never reach preview");
  // storage events: a preview write is not a live key; a live write and a shared pref are.
  assert.equal(syncFromStorage(liveStore, mine, PREFIX + "board.main", fresh, warn, shared), null);
  assert.equal(syncFromStorage(shared, previewState, LIVE_PREFIX + "board.main", initialState(demoFixtures), warn), null);
  assert.deepEqual(syncFromStorage(liveStore, mine, LIVE_PREFIX + "board.main", fresh, warn, shared)?.scopes, ["board"]);
  storage.setItem(PREFIX + "theme", "light");
  const prefs = syncFromStorage(liveStore, mine, PREFIX + "theme", fresh, warn, shared);
  assert.deepEqual([prefs?.scopes, prefs?.state.prefs.theme], [["prefs"], "light"]);
});
