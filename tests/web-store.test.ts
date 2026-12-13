import assert from "node:assert/strict";
import test from "node:test";
import { applyBoardOp, DEFAULT_OPTION, initialState, liveInitialState } from "../apps/web/src/core/actions.js";
import { demoFixtures } from "../apps/web/src/core/fixtures.js";
import { freshRecord } from "../apps/web/src/core/onboarding/flow.js";
import {
  createStore, importLegacyPassed, LEGACY_GHOST_KEY, LEGACY_PREFIX, LIVE_PREFIX, loadState, migrateLegacy, PASSED_GHOST_HINT, persist, PREFIX, saveRecord,
  syncFromStorage, tieredStorage, WARN_CORRUPT, WARN_WRITE, type StorageLike,
} from "../apps/web/src/core/store.js";
import type { OnboardingRecord } from "../apps/web/src/core/types.js";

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

// ---------- DP03.3 onboarding record ----------
const ONB: OnboardingRecord = { ...freshRecord(1_764_000_000_000), step: "video", example: { pick: "next-week", boarded: false } };

test("onboarding: lms-bot.v1.onboarding (preview) and lms-bot.v1.live.onboarding (live) load, persist and never see each other", () => {
  const storage = new MemoryStorage(), warnings: string[] = [], warn = (w: string) => warnings.push(w);
  const preview = createStore(storage, warn), liveStore = createStore(storage, warn, LIVE_PREFIX);
  assert.equal(initialState(demoFixtures).onboarding, null, "null = never started");
  assert.equal(liveInitialState().onboarding, null);
  persist(preview, { ...initialState(demoFixtures), onboarding: ONB }, ["onboarding"]);
  assert.deepEqual([...storage.map.keys()], [PREFIX + "onboarding"]);
  assert.deepEqual(JSON.parse(storage.getItem(PREFIX + "onboarding")!), ONB);
  assert.deepEqual(loadState(preview, initialState(demoFixtures), warn).onboarding, ONB);
  assert.equal(loadState(liveStore, liveInitialState(), warn, preview).onboarding, null, "the preview's record is not the live one");
  const liveRec = { ...ONB, step: "gate" as const, exit: "connect" as const };
  persist(liveStore, { ...liveInitialState(), onboarding: liveRec }, ["onboarding"], preview);
  assert.deepEqual(JSON.parse(storage.getItem(LIVE_PREFIX + "onboarding")!), liveRec);
  assert.deepEqual(loadState(liveStore, liveInitialState(), warn, preview).onboarding, liveRec);
  assert.deepEqual(loadState(preview, initialState(demoFixtures), warn).onboarding, ONB, "and the other way round");
  persist(preview, { ...initialState(demoFixtures), onboarding: ONB }, ["board"]);
  assert.deepEqual(warnings, []);
});

test("onboarding: a corrupt record is preserved, warned about once and read as null; a later write replaces it", () => {
  for (const raw of ["{not json", JSON.stringify({ ...ONB, password: "x" }), JSON.stringify({ ...ONB, step: "intro" }), JSON.stringify({ ...ONB, loginId: "test-student" })]) {
    const storage = new MemoryStorage(), warnings: string[] = [];
    storage.setItem(PREFIX + "onboarding", raw);
    const store = createStore(storage, w => warnings.push(w));
    const s = loadState(store, initialState(demoFixtures), w => warnings.push(w));
    assert.equal(s.onboarding, null, raw);
    assert.deepEqual(warnings, [WARN_CORRUPT], raw);
    persist(store, s, ["onboarding"]);
    assert.equal(storage.getItem(PREFIX + "onboarding"), raw, "nothing to write: the corrupt value stays for inspection");
    persist(store, { ...s, onboarding: ONB }, ["onboarding"]);
    assert.deepEqual(JSON.parse(storage.getItem(PREFIX + "onboarding")!), ONB);
  }
});

test("onboarding: another tab's write syncs the record under the 'onboarding' scope; the key must match exactly", () => {
  const storage = new MemoryStorage(), warn = () => {};
  const preview = createStore(storage, warn), liveStore = createStore(storage, warn, LIVE_PREFIX);
  const base = initialState(demoFixtures), done = { ...ONB, step: "done" as const, completed: true };
  storage.setItem(PREFIX + "onboarding", JSON.stringify(done));
  const r = syncFromStorage(preview, base, PREFIX + "onboarding", initialState(demoFixtures), warn);
  assert.deepEqual([r?.scopes, r?.state.onboarding], [["onboarding"], done]);
  storage.setItem(LIVE_PREFIX + "onboarding", JSON.stringify(done));
  assert.equal(syncFromStorage(preview, base, LIVE_PREFIX + "onboarding", initialState(demoFixtures), warn), null, "a preview tab reads 'live.onboarding': not its key");
  assert.equal(syncFromStorage(liveStore, liveInitialState(), PREFIX + "onboarding", liveInitialState(), warn, preview), null, "a live tab ignores the preview record");
  assert.deepEqual(syncFromStorage(liveStore, liveInitialState(), LIVE_PREFIX + "onboarding", liveInitialState(), warn, preview)?.state.onboarding, done);
  assert.equal(syncFromStorage(preview, base, PREFIX + "onboardingx", initialState(demoFixtures), warn), null);
  const cleared = syncFromStorage(preview, { ...base, onboarding: done }, null, initialState(demoFixtures), warn);
  assert.ok(cleared?.scopes.includes("onboarding"), "storage cleared elsewhere reloads the record too");
});

test("onboarding: blocked localStorage falls back to sessionStorage, then to this page's memory, without a write warning", () => {
  class Blocked extends MemoryStorage {
    override getItem(): string | null { throw new Error("SecurityError"); }
    override setItem(): void { throw new Error("SecurityError"); }
    override key(): string | null { throw new Error("SecurityError"); }
  }
  const session = new MemoryStorage(), warnings: string[] = [], warn = (w: string) => warnings.push(w);
  const viaSession = createStore(tieredStorage(new FullStorage(), session), warn, LIVE_PREFIX);
  persist(viaSession, { ...liveInitialState(), onboarding: ONB }, ["onboarding"]);
  assert.deepEqual(JSON.parse(session.getItem(LIVE_PREFIX + "onboarding")!), ONB, "quota or a blocked write: the tab's sessionStorage keeps it");
  assert.deepEqual(loadState(viaSession, liveInitialState(), warn).onboarding, ONB, "reads follow the writes");
  const memory = createStore(tieredStorage(new Blocked(), null), warn);
  persist(memory, { ...initialState(demoFixtures), onboarding: ONB }, ["onboarding"]);
  assert.deepEqual(loadState(memory, initialState(demoFixtures), warn).onboarding, ONB, "both blocked: the page's memory");
  const neither = createStore(tieredStorage(null, null), warn);
  assert.equal(neither.set("onboarding", "1"), true);
  assert.equal(neither.get("onboarding"), "1");
  assert.deepEqual(warnings, [], "the fallback is silent (core already warned that storage is blocked)");
  const local = new MemoryStorage(), ok = createStore(tieredStorage(local, session), warn);
  ok.set("onboarding", "2");
  assert.equal(local.getItem(PREFIX + "onboarding"), "2", "a working localStorage is used first");
});
