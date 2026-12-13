// DP04.32: the browser half of sign-out (apps/web/src/sign-out.ts) without a browser. The Chromium proof is
// tests/sign-out-chromium.mjs. Headless Chromium under automation never restores pages from the back-forward cache
// (BackForwardCacheDisabledForDelegate), so the restore guard is pinned here with a synthetic pageshow.
import assert from "node:assert/strict";
import test from "node:test";
import { ACCOUNT_CHANGED_EVENT, ACCOUNT_CHANNEL, ACCOUNT_STORAGE_KEY } from "../apps/web/src/live/account-signal.js";
import { forgetThisBrowser, guardRestoredPages, leaveSignedOut, requestSignOut } from "../apps/web/src/sign-out.js";

class Store {
  map = new Map<string, string>();
  constructor(entries: Record<string, string>) { for (const [k, v] of Object.entries(entries)) this.map.set(k, v); }
  get length() { return this.map.size; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}
function fakeWindow() {
  const posted: { name: string; data: unknown }[] = [], events: string[] = [], listeners = new Map<string, ((e: unknown) => void)[]>();
  const nav: string[] = [];
  class Channel { constructor(readonly name: string) {} postMessage(data: unknown) { posted.push({ name: this.name, data }); } close() {} }
  const body = { children: 3, replaceChildren() { this.children = 0; } };
  const win = {
    localStorage: new Store({ "lms-bot.v1.ui": "c", "lms-bot.v1.live.onboarding": "{}", "lms-bot.v1.live.notes": "합성 학생 메모",
      "other-app.key": "kept" }),
    sessionStorage: new Store({ "lms-bot.v1.live.draft": "합성 초안", "unrelated": "kept" }),
    BroadcastChannel: Channel,
    document: { body, dispatchEvent(e: Event) { events.push(e.type); return true; } },
    location: { replace(url: string) { nav.push("replace " + url); }, reload() { nav.push("reload"); } },
    addEventListener(type: string, f: (e: unknown) => void) { listeners.set(type, [...(listeners.get(type) ?? []), f]); },
  };
  return { win: win as unknown as Window, raw: win, posted, events, nav, body,
    fire: (type: string, e: unknown) => (listeners.get(type) ?? []).forEach(f => f(e)) };
}

test("the server's answer decides: 200 signed out, 503 signed out here but unconfirmed, anything else failed", async () => {
  const sent: RequestInit[] = [];
  const answer = (status: number) => (async (url: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(url, "/api/student/sign-out"); sent.push(init!); return new Response("{}", { status }); }) as typeof fetch;
  assert.equal(await requestSignOut(answer(200), "this"), "signed_out");
  assert.equal(await requestSignOut(answer(503), "all"), "unconfirmed");
  for (const status of [400, 401, 403, 405, 500]) assert.equal(await requestSignOut(answer(status), "this"), "failed");
  assert.equal(await requestSignOut((async () => { throw new TypeError("offline"); }) as typeof fetch, "this"), "failed");
  assert.deepEqual(sent.slice(0, 2).map(init => [init.method, init.credentials, init.body]),
    [["POST", "same-origin", '{"scope":"this"}'], ["POST", "same-origin", '{"scope":"all"}']]);
});

test("forgetting this browser removes every lms-bot.v1. key, keeps other origins' keys, and tells the other tabs", () => {
  const f = fakeWindow();
  forgetThisBrowser(f.win);
  assert.deepEqual([...f.raw.localStorage.map.keys()].sort(), [ACCOUNT_STORAGE_KEY, "other-app.key"].sort());
  assert.deepEqual([...f.raw.sessionStorage.map.keys()], ["unrelated"]);
  assert.equal(f.posted.length, 1); assert.equal(f.posted[0]!.name, ACCOUNT_CHANNEL);
  assert.equal(typeof f.posted[0]!.data, "number", "the channel carries an opaque counter, no identifier");
  assert.deepEqual(f.events, [ACCOUNT_CHANGED_EVENT]);
});

test("leaving empties the page first, then replaces it so Back has no entry holding it", () => {
  const f = fakeWindow();
  leaveSignedOut(f.win);
  assert.equal(f.body.children, 0); assert.deepEqual(f.nav, ["replace /"]);
});

// DP04.53: the restore guard reloads only when the account changed while the page was hidden. Any other restore follows
// docs/design/ui/v3/LIVE.md §6 (re-read the connection, keep the parked course-notes draft), so it must not reload.
test("a page restored after this browser signed out while it was hidden is loaded again", () => {
  const f = fakeWindow();
  guardRestoredPages(f.win);
  f.fire("pagehide", { persisted: true });
  forgetThisBrowser(f.win); // another tab of this browser signed out
  f.fire("pageshow", { persisted: true }); assert.deepEqual(f.nav, ["reload"]);
});

test("a page restored with the same account under it is left alone, and so is an ordinary show", () => {
  const f = fakeWindow();
  guardRestoredPages(f.win);
  f.fire("pageshow", { persisted: false }); assert.deepEqual(f.nav, []);
  f.fire("pagehide", { persisted: true });
  f.fire("pageshow", { persisted: true }); assert.deepEqual(f.nav, []);
  // a sign-out before this page was hidden (the epoch already read at pagehide) does not reload it on every later restore
  forgetThisBrowser(f.win);
  f.fire("pagehide", { persisted: true });
  f.fire("pageshow", { persisted: true }); assert.deepEqual(f.nav, []);
});

test("a restored page whose account signal cannot be read is loaded again (fail closed)", () => {
  const f = fakeWindow();
  guardRestoredPages(f.win);
  f.fire("pagehide", { persisted: true });
  Object.defineProperty(f.raw, "localStorage", { get() { throw new Error("SecurityError: storage blocked"); } });
  f.fire("pageshow", { persisted: true }); assert.deepEqual(f.nav, ["reload"]);
});
