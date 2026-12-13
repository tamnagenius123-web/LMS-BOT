// localStorage adapter. Prefix lms-bot.v1., the one-time idempotent move off the retired 「조간」 prefix,
// a write-failure warning, persisted board / notes / option / motion, and storage-event sync.
// Live mode (DP03.2) keeps the student's own data under lms-bot.v1.live. so the synthetic preview's edits never reach
// the normal URL (and back); option, theme and motion stay shared under lms-bot.v1. (the `prefs` store argument).
// DP03.3: the onboarding record lives under <prefix>onboarding (preview lms-bot.v1.onboarding, live
// lms-bot.v1.live.onboarding), guarded by core/onboarding/flow.ts isOnboardingRecord; its store falls back to
// sessionStorage and then to the page's memory (tieredStorage), so a blocked localStorage only costs a replay.
// DOM-free: callers pass a StorageLike (window.localStorage in the app, a fake in tests).
import type { LiveConnection } from "./types.js";
import type { AppState, BoardDoc, MaterialRecord, MotionPref, NoteDoc, OptionId, Scope, ThemePref } from "./types.js";
import { OPTION_IDS } from "./actions.js";
import { isOnboardingRecord } from "./onboarding/flow.js";

export const PREFIX = "lms-bot.v1.";
/** The normal URL's user data (board, notes, materials, marks, agent decisions). */
export const LIVE_PREFIX = "lms-bot.v1.live.";
/** Option d's inline ghost suggestion, as an AppState.passed id. */
export const PASSED_GHOST_HINT = "d.ghost-hint";
/** Where option d kept that choice per tab before agent.passed existed (sessionStorage, value "1"). */
export const LEGACY_GHOST_KEY = "lms-bot.v1.d.ghost-passed";
/** Keys written before 2026-11-29 use the retired 「조간」 prefix. */
export const LEGACY_PREFIX = "lms-bot.edition.v1.";
export const WARN_WRITE = "브라우저에 저장할 수 없습니다. 현재 탭에서만 이용할 수 있으며 새로고침하면 변경 내용이 사라집니다.";
export const WARN_BLOCKED = "브라우저가 로컬 저장을 제한하고 있습니다. 자료는 현재 탭에서만 유지됩니다.";
export const WARN_CORRUPT = "일부 저장 자료를 읽지 못했습니다. 해당 자료는 브라우저 저장소에 보존했습니다.";

// ---------- U111: the normal URL's data belongs to one verified account ----------
// A shared computer must not show one student's board, notes or onboarding record to the next. Each verified account
// keeps its data under lms-bot.v1.live.<tag>., where the tag is SHA-256 of this browser's random salt and the login id:
// no key or value contains the login id. It does not hide it: the salt sits in the same storage, so someone with local
// access can recover the 학번 by trying them, which is acceptable because the namespace holds that same student's own
// data. Until the page knows a verified account it reads and writes nothing kept (a memory-only store). Another account's
// namespace is set aside, not cleared; on a shared computer 로그아웃 (sign-out.ts forgetThisBrowser) is what erases.
const SALT_KEY = LIVE_PREFIX + "salt", BOUND_KEY = LIVE_PREFIX + "bound";
const ACCOUNT_KEY = /^t-[0-9a-f]{16}\./;
const hex = (bytes: Uint8Array) => [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");
/** Where one account's data lives. */
export const accountPrefix = (tag: string) => LIVE_PREFIX + tag + ".";
/** The tag for `loginId` in this browser (the salt is made once and kept beside the data). */
export async function accountTag(storage: StorageLike, loginId: string): Promise<string> {
  let salt = storage.getItem(SALT_KEY);
  if (!salt || !/^[0-9a-f]{32}$/.test(salt)) { salt = hex(crypto.getRandomValues(new Uint8Array(16))); storage.setItem(SALT_KEY, salt); }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + "\n" + loginId));
  return "t-" + hex(new Uint8Array(digest)).slice(0, 16);
}
/** Keys kept under lms-bot.v1.live. before accounts were told apart. The first account bound in this browser adopts them
 *  (it is almost always the student who wrote them); after that any such key is dropped, never handed to a later account.
 *  Idempotent. Returns how many keys moved. */
export function adoptUnboundLive(storages: StorageLike[], tag: string): number {
  const first = storages[0];
  const adopt = first ? first.getItem(BOUND_KEY) === null : false;
  let moved = 0;
  for (const storage of storages) {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i), rest = key?.startsWith(LIVE_PREFIX) ? key.slice(LIVE_PREFIX.length) : null;
      if (key && rest !== null && !ACCOUNT_KEY.test(rest) && key !== SALT_KEY && key !== BOUND_KEY) keys.push(key);
    }
    for (const key of keys) {
      const target = accountPrefix(tag) + key.slice(LIVE_PREFIX.length), value = storage.getItem(key);
      if (adopt && value !== null && storage.getItem(target) === null) { storage.setItem(target, value); moved++; }
      storage.removeItem(key);
    }
  }
  first?.setItem(BOUND_KEY, "1");
  return moved;
}
/** Whose data the page may show, from the connection read: a verified connection binds its account; any other answer
 *  about the session (signed out, refused, needs action, failed) shows none; no answer yet, an unreadable one, or a
 *  school that could not be asked proves no other student, so the current binding stays. */
export function liveAccount(connection: LiveConnection): { kind: "bind"; loginId: string } | { kind: "unbind" } | { kind: "keep" } {
  if (connection === null || connection === "unavailable") return { kind: "keep" };
  if (connection.state !== "connected" || !connection.loginId) return { kind: "unbind" };
  if (connection.verification.status === "verified") return { kind: "bind", loginId: connection.loginId };
  return connection.verification.status === "unavailable" ? { kind: "keep" } : { kind: "unbind" };
}

export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Copy each legacy key to the new prefix when the new key is absent, then drop the legacy key.
 *  Idempotent: a second run finds no legacy keys and changes nothing. Returns how many keys moved.
 *  The key list is read once before any write: browsers may reorder key(i) after each setItem/removeItem. */
export function migrateLegacy(storage: StorageLike): number {
  let moved = 0;
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) { const key = storage.key(i); if (key?.startsWith(LEGACY_PREFIX)) keys.push(key); }
  for (const key of keys) {
    const next = PREFIX + key.slice(LEGACY_PREFIX.length);
    if (storage.getItem(next) === null) {
      const value = storage.getItem(key);
      if (value !== null) { storage.setItem(next, value); moved++; }
    }
    storage.removeItem(key);
  }
  return moved;
}

/** A StorageLike over a Map: the page's memory, for this page's life only. */
function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    key: i => [...map.keys()][i] ?? null,
    getItem: k => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
  };
}
/** The first of `tiers` that works (localStorage, then sessionStorage), then the page's memory. A tier that throws once
 *  is dropped for the rest of the page, so reads follow the writes. Never throws. */
export function tieredStorage(...tiers: (StorageLike | null)[]): StorageLike {
  const live = [...tiers.filter((t): t is StorageLike => t !== null), memoryStorage()];
  const run = <T>(op: (s: StorageLike) => T): T => {
    for (;;) {
      try { return op(live[0]!); } catch (e) { if (live.length === 1) throw e; live.shift(); }
    }
  };
  return {
    get length() { return run(s => s.length); },
    key: i => run(s => s.key(i)),
    getItem: k => run(s => s.getItem(k)),
    setItem: (k, v) => run(s => s.setItem(k, v)),
    removeItem: k => run(s => s.removeItem(k)),
  };
}

export interface Store {
  readonly available: boolean;
  /** The key prefix this store reads and writes (PREFIX or LIVE_PREFIX). */
  readonly prefix: string;
  get(key: string): string | null;
  /** Writes (or removes with null); on failure warns once per call and returns false. */
  set(key: string, value: string | null): boolean;
  keys(prefix: string): string[];
}
export function createStore(storage: StorageLike | null, warn: (message: string) => void, prefix: string = PREFIX): Store {
  return {
    available: storage !== null,
    prefix,
    get(key) { try { return storage ? storage.getItem(prefix + key) : null; } catch { return null; } },
    set(key, value) {
      try {
        if (!storage) throw new Error("storage");
        if (value === null) storage.removeItem(prefix + key); else storage.setItem(prefix + key, value);
        return true;
      } catch { warn(WARN_WRITE); return false; }
    },
    keys(sub) {
      const out: string[] = [];
      try {
        if (!storage) return out;
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          if (k?.startsWith(prefix + sub)) out.push(k.slice(prefix.length));
        }
      } catch { /* blocked storage reads as empty */ }
      return out;
    },
  };
}

// ---------- guards (validation only at this boundary) ----------
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === "string");
const isNumArr = (v: unknown): v is number[] => Array.isArray(v) && v.every(x => Number.isInteger(x));
function parse(raw: string | null): unknown { if (raw === null) return undefined; try { return JSON.parse(raw); } catch { return null; } }
export function isRecordEntry(v: unknown, id: string): v is MaterialRecord {
  return isObj(v) && v.id === id && isObj(v.material) && Number.isFinite(v.created)
    && typeof v.material.course === "string" && typeof v.material.title === "string" && typeof v.material.body === "string";
}
function isBoard(v: unknown): v is BoardDoc {
  return isObj(v) && typeof v.id === "string" && Array.isArray(v.items) && Array.isArray(v.frames) && Array.isArray(v.arrows)
    && v.items.every(it => isObj(it) && typeof it.id === "string" && Number.isFinite(it.x) && Number.isFinite(it.y));
}
function isNote(v: unknown, id: string): v is NoteDoc {
  return isObj(v) && v.id === id && typeof v.title === "string" && Array.isArray(v.blocks) && v.blocks.every(b => isObj(b) && typeof b.id === "string" && typeof b.type === "string");
}
const THEMES: readonly ThemePref[] = ["system", "light", "dark"];
const MOTIONS: readonly MotionPref[] = ["system", "reduced"];

/** Reads everything persisted into `base` (a fresh initialState). Malformed values keep their keys and warn.
 *  `prefs` is where option, theme and motion live (the same store in preview; the shared one in live).
 *  `onboarding` is where the onboarding record lives (the same prefix as `store`, over tieredStorage in the app). */
export function loadState(store: Store, base: AppState, warn: (message: string) => void, prefs: Store = store, onboarding: Store = store): AppState {
  const s = structuredClone(base);
  let corrupt = false;
  const read = <T>(key: string, guard: (v: unknown) => v is T, from: Store = store): T | undefined => {
    const v = parse(from.get(key));
    if (v === undefined) return undefined;
    if (guard(v)) return v;
    corrupt = true; return undefined;
  };
  for (const key of store.keys("record.")) {
    const id = key.slice("record.".length), v = parse(store.get(key));
    if (isRecordEntry(v, id)) s.materials.push(v); else corrupt = true;
  }
  for (const m of s.materials) {
    const marks = read("marks." + m.id, isStrArr);
    if (marks) s.marks[m.id] = marks;
    if (store.get("published." + m.id) === m.id) s.published.push(m.id);
  }
  const option = prefs.get("ui");
  if (option && (OPTION_IDS as readonly string[]).includes(option)) s.prefs.option = option as OptionId;
  const theme = prefs.get("theme"), motion = prefs.get("motion");
  if (theme && (THEMES as readonly string[]).includes(theme)) s.prefs.theme = theme as ThemePref;
  if (motion && (MOTIONS as readonly string[]).includes(motion)) s.prefs.motion = motion as MotionPref;
  const board = read("board.main", isBoard);
  if (board) s.board = board;
  for (const id of Object.keys(s.notes)) {
    const note = read("note." + id, (v): v is NoteDoc => isNote(v, id));
    if (note) s.notes[id] = note;
  }
  const done = read("inbox.done", (v): v is AppState["inboxDone"] => isObj(v) && Object.values(v).every(x => x === "seen" || x === "board" || x === "note"));
  if (done) s.inboxDone = done;
  const todos = read("todos.done", isStrArr);
  if (todos) s.todosDone = todos;
  const cands = read("calendar.confirmed", (v): v is AppState["candidates"] => isObj(v) && Object.values(v).every(x => isObj(x) && typeof x.label === "string"));
  if (cands) s.candidates = cands;
  const plan = read("plan", (v): v is AppState["plan"] => isObj(v) && Object.values(v).every(x => isObj(x) && Number.isFinite(x.start) && (x.who === "me" || x.who === "agent")));
  if (plan) s.plan = plan;
  const study = read("study", (v): v is AppState["study"] => isObj(v) && isNumArr(v.read) && isNumArr(v.checked) && (v.confirmedHash === null || typeof v.confirmedHash === "string"));
  if (study) s.study = study;
  const decided = read("agent.decided", isStrArr);
  if (decided) s.decided = decided;
  const passed = read("agent.passed", isStrArr);
  if (passed) s.passed = passed;
  s.onboarding = read("onboarding", isOnboardingRecord, onboarding) ?? null;
  if (corrupt) warn(WARN_CORRUPT);
  return s;
}

/** Writes the slices a change touched. Materials that could not be saved stay tab-only. A null onboarding record writes
 *  nothing (a corrupt stored one stays for inspection until the next real record replaces it). */
export function persist(store: Store, s: AppState, scopes: Scope[], prefs: Store = store, onboarding: Store = store): void {
  const has = (x: Scope) => scopes.includes(x);
  if (has("prefs")) { prefs.set("ui", s.prefs.option); prefs.set("theme", s.prefs.theme); prefs.set("motion", s.prefs.motion); }
  if (has("board")) store.set("board.main", JSON.stringify(s.board));
  if (has("notes")) for (const n of Object.values(s.notes)) store.set("note." + n.id, JSON.stringify(n));
  if (has("inbox")) store.set("inbox.done", JSON.stringify(s.inboxDone));
  if (has("todos")) store.set("todos.done", JSON.stringify(s.todosDone));
  if (has("calendar")) store.set("calendar.confirmed", JSON.stringify(s.candidates));
  if (has("plan")) store.set("plan", JSON.stringify(s.plan));
  if (has("study")) store.set("study", JSON.stringify(s.study));
  if (has("agent")) { store.set("agent.decided", JSON.stringify(s.decided)); store.set("agent.passed", JSON.stringify(s.passed)); }
  if (has("onboarding") && s.onboarding) onboarding.set("onboarding", JSON.stringify(s.onboarding));
  if (has("materials")) for (const m of s.materials) {
    if (s.unsaved.includes(m.id)) continue;
    const marks = JSON.stringify(s.marks[m.id] ?? []);
    if (store.get("marks." + m.id) !== marks) store.set("marks." + m.id, marks);
    const pub = s.published.includes(m.id) ? m.id : null;
    if (store.get("published." + m.id) !== pub) store.set("published." + m.id, pub);
  }
}
export function saveRecord(store: Store, record: MaterialRecord): boolean { return store.set("record." + record.id, JSON.stringify(record)); }
export function deleteRecord(store: Store, id: string): boolean {
  if (!store.set("record." + id, null)) return false;
  store.set("marks." + id, null); store.set("published." + id, null);
  return true;
}

/** One-time import of option d's tab-scoped choice (LEGACY_GHOST_KEY = "1") into AppState.passed. Returns the new
 *  state, or null when there is nothing to import (absent, blocked, or already imported). */
export function importLegacyPassed(session: Pick<StorageLike, "getItem"> | null, s: AppState): AppState | null {
  let raw: string | null = null;
  try { raw = session?.getItem(LEGACY_GHOST_KEY) ?? null; } catch { return null; }
  if (raw !== "1" || s.passed.includes(PASSED_GHOST_HINT)) return null;
  return { ...s, passed: [...s.passed, PASSED_GHOST_HINT] };
}

/** Applies a storage event from another tab. Returns the scopes to refresh, or null when the key is not ours
 *  (a live tab ignores preview keys and the other way round; option, theme and motion come from `prefs`). */
export function syncFromStorage(store: Store, s: AppState, key: string | null, base: AppState, warn: (m: string) => void, prefs: Store = store, onboarding: Store = store): { state: AppState; scopes: Scope[] } | null {
  if (key === null) {
    // Storage cleared elsewhere: reload from the empty store, keep tab-only materials.
    const fresh = loadState(store, base, warn, prefs, onboarding);
    const keep = s.materials.filter(m => s.unsaved.includes(m.id));
    return { state: { ...fresh, review: s.review, handoff: s.handoff, materials: [...fresh.materials, ...keep], unsaved: keep.map(m => m.id) },
      scopes: ["materials", "board", "notes", "inbox", "todos", "calendar", "plan", "study", "prefs", "agent", "onboarding"] };
  }
  const pk = key.startsWith(prefs.prefix) ? key.slice(prefs.prefix.length) : null;
  if (pk === "ui" || pk === "theme" || pk === "motion") return { state: { ...s, prefs: loadState(store, base, warn, prefs).prefs }, scopes: ["prefs"] };
  if (!key.startsWith(store.prefix)) return null;
  const k = key.slice(store.prefix.length);
  const fresh = loadState(store, base, warn, prefs, onboarding);
  const keepUnsaved = (list: MaterialRecord[]) => [...list, ...s.materials.filter(m => s.unsaved.includes(m.id))];
  if (k.startsWith("record.") || k.startsWith("marks.") || k.startsWith("published."))
    return { state: { ...s, materials: keepUnsaved(fresh.materials), marks: { ...fresh.marks, ...Object.fromEntries(s.unsaved.map(id => [id, s.marks[id] ?? []])) }, published: [...fresh.published, ...s.published.filter(id => s.unsaved.includes(id))] }, scopes: ["materials"] };
  if (k === "board.main") return { state: { ...s, board: fresh.board }, scopes: ["board"] };
  if (k.startsWith("note.")) return { state: { ...s, notes: fresh.notes }, scopes: ["notes"] };
  if (k === "inbox.done") return { state: { ...s, inboxDone: fresh.inboxDone }, scopes: ["inbox"] };
  if (k === "todos.done") return { state: { ...s, todosDone: fresh.todosDone }, scopes: ["todos"] };
  if (k === "calendar.confirmed") return { state: { ...s, candidates: fresh.candidates }, scopes: ["calendar"] };
  if (k === "plan") return { state: { ...s, plan: fresh.plan }, scopes: ["plan"] };
  if (k === "study") return { state: { ...s, study: fresh.study }, scopes: ["study"] };
  if (k === "agent.decided") return { state: { ...s, decided: fresh.decided, proposals: s.proposals.filter(p => !fresh.decided.includes(p.id)) }, scopes: ["agent"] };
  if (k === "agent.passed") return { state: { ...s, passed: fresh.passed }, scopes: ["agent"] };
  // Exact key: a preview tab sees the live record as "live.onboarding", which is not its own.
  if (k === "onboarding") return { state: { ...s, onboarding: fresh.onboarding }, scopes: ["onboarding"] };
  return null;
}
