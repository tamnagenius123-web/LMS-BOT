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
  const all: { name: string; onmessage: ((e: { data: unknown }) => void) | null }[] = [];
  class Channel {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    constructor(readonly name: string) { all.push(this); }
    postMessage(data: unknown) { for (const c of all) if (c !== this && c.name === this.name) c.onmessage?.({ data }); }
  }
  return () => ({ BroadcastChannel: Channel, addEventListener() {}, localStorage: null }) as unknown as Window;
}

test("a fingerprint never carries the login id, and a failed read names no account", () => {
  const f = accountFingerprint(view("connected", "test-student"));
  assert.ok(f && !f.includes("test-student"));
  assert.notEqual(f, accountFingerprint(view("connected", "test-student-2")));
  assert.equal(accountFingerprint({ kind: "unavailable" }), null);
  assert.equal(accountFingerprint({ kind: "sign_in_required" }), "sign_in_required");
});

test("another tab that reads a different account makes this tab re-read once; the same account does nothing", async () => {
  const win = tabs();
  let aHeard = 0, bHeard = 0, bRead: ConnectionRead = view("connected", "test-student");
  const a = bindAccountSignal(win(), () => aHeard++), b = bindAccountSignal(win(), () => bHeard++);
  const readA = a.watch(async () => view("connected", "test-student")), readB = b.watch(async () => bRead);
  await readA(); await readB();
  assert.deepEqual([aHeard, bHeard], [0, 0]);
  bRead = view("unconnected", null); await readB(); // 연결 해제 in tab B
  assert.equal(aHeard, 1);
  bRead = { kind: "unavailable" }; await readB(); // a network failure says nothing about the account
  assert.equal(aHeard, 1);
  assert.equal(bHeard, 0);
});

const respond = (status: number, body: unknown = {}) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

test("a 401 on sending a key is an expired session; a 401 on opening the pane stays signed-out", async () => {
  assert.deepEqual(await sendAiKey("synthetic-test-key-0000", respond(401)), { status: "session_expired" });
  assert.equal((await readAiKey(respond(401))).status, "not-ready");
});

test("the expired refusal says so in Korean, offers sign-in and a retry form, and echoes no key", () => {
  const h = aiKeyHTML({ status: "session_expired" }), text = h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  assert.match(text, /로그인 만료/);
  assert.match(text, /로그인이 만료돼 키를 보내지 못했어요/);
  assert.match(h, /data-ai="signin"[^>]*>다시 로그인/);
  assert.match(h, /type="password"/);
  assert.doesNotMatch(h, /type="password"[^>]*disabled/);
  assert.doesNotMatch(h, /\svalue=/);
  assert.doesNotMatch(text, /오류가 발생/);
});
