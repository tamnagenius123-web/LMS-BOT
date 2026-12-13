// DP04.19: option C session and account lifecycle. The cross-tab account signal (live/account-signal.ts) and the AI key
// pane's refusal for an expired session (live/ai-key.ts, options/c/ai-key.ts). The Chromium proof is
// tests/c-session-lifecycle-chromium.mjs; these pin the same behaviour without a browser.
import assert from "node:assert/strict";
import test from "node:test";
import { accountFingerprint, bindAccountSignal } from "../apps/web/src/live/account-signal.js";
import { readAiKey, sendAiKey } from "../apps/web/src/live/ai-key.js";
import { aiKeyHTML } from "../apps/web/src/options/c/ai-key.js";
import type { ConnectionRead } from "../apps/web/src/student-connect.js";

const view = (state: "connected" | "unconnected", loginId: string | null): ConnectionRead => ({ kind: "view", view: {
  state, loginId, credential: state === "connected" ? "sealed" : "absent", verification: { status: "verified", reason: null },
  collection: { status: "not_started", reason: null }, updatedAt: null } } as ConnectionRead);

/** Tabs of one origin: every BroadcastChannel of a name hears the others' messages (never its own). */
function tabs() {
  const all: { name: string; onmessage: ((e: { data: unknown }) => void) | null }[] = [], sent: unknown[] = [];
  class Channel {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    constructor(readonly name: string) { all.push(this); }
    postMessage(data: unknown) { sent.push(data); for (const c of all) if (c !== this && c.name === this.name) c.onmessage?.({ data }); }
  }
  const win = () => { const focus: (() => void)[] = [];
    return { BroadcastChannel: Channel, addEventListener(type: string, f: () => void) { if (type === "focus") focus.push(f); }, localStorage: null,
      focus: () => focus.forEach(f => f()) } as unknown as Window & { focus(): void }; };
  return { win, sent };
}
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

test("a tab's own fingerprint names the account; the channel never carries it", async () => {
  assert.notEqual(accountFingerprint(view("connected", "test-student")), accountFingerprint(view("connected", "test-student-2")));
  assert.equal(accountFingerprint({ kind: "unavailable" }), null);
  const { win, sent } = tabs();
  const a = bindAccountSignal(win(), async () => view("connected", "test-student"), () => undefined);
  await a.watch(async () => view("connected", "test-student"))();
  assert.ok(sent.length > 0 && sent.every(m => typeof m === "number"), JSON.stringify(sent));
});

test("another tab that reads a different account makes this tab drop and re-read once; the same account does nothing", async () => {
  const { win } = tabs();
  let server: ConnectionRead = view("connected", "test-student"), aHeard = 0, bHeard = 0;
  const a = bindAccountSignal(win(), async () => server, () => aHeard++), b = bindAccountSignal(win(), async () => server, () => bHeard++);
  const readA = a.watch(async () => server), readB = b.watch(async () => server);
  await readA(); await readB(); await tick();
  assert.deepEqual([aHeard, bHeard], [0, 0]);
  server = view("unconnected", null); await readB(); await tick(); // 연결 해제 in tab B
  assert.deepEqual([aHeard, bHeard], [1, 0]);
  server = { kind: "unavailable" }; await readB(); await tick(); // a network failure says nothing about the account
  assert.equal(aHeard, 1);
});

test("focus re-checks the account: a change made in another browser is caught", async () => {
  const { win } = tabs();
  let server: ConnectionRead = view("connected", "test-student"), heard = 0;
  const w = win(), a = bindAccountSignal(w, async () => server, () => heard++);
  await a.watch(async () => server)();
  w.focus(); await tick();
  assert.equal(heard, 0);
  server = view("connected", "test-student-2");
  w.focus(); await tick();
  assert.equal(heard, 1);
});

const respond = (status: number, body: unknown = {}) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

test("a 401 on sending a key is an expired session; a 401 on opening the pane stays signed-out", async () => {
  assert.deepEqual(await sendAiKey("synthetic-test-key-0000", respond(401)), { status: "session_expired" });
  assert.equal((await readAiKey(respond(401))).status, "not-ready");
});

test("the expired refusal says so in Korean, offers sign-in and a retry form, and echoes no key", () => {
  const h = aiKeyHTML({ status: "session_expired" }), text = h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  assert.match(text, /로그인 만료/);
  assert.match(text, /로그인이 만료되었어요 · 키는 보내지 않았어요/);
  assert.match(h, /data-ai="signin"[^>]*>다시 로그인/);
  assert.match(h, /type="password"/);
  assert.doesNotMatch(h, /type="password"[^>]*disabled/);
  assert.doesNotMatch(h, /\svalue=/);
  assert.doesNotMatch(text, /오류가 발생/);
});
