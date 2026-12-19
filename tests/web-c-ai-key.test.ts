// DP04.2: option C's 설정 · AI 모델 연결 pane (the student's own SSU gateway key). The key is typed once into a password
// field and never rendered back; each gateway state is named honestly; credits use the LCD meter only when known.
import assert from "node:assert/strict";
import test from "node:test";
import { AI_NOT_READY, AI_PREVIEW, aiKeyHTML, settleSend, type AiKeyState } from "../apps/web/src/options/c/ai-key.js";

const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const models = ["deepseek-v4.1-flash", "glm-5.3-flash"];

test("until the gateway key API is wired, live says so and the field cannot send", () => {
  const h = aiKeyHTML(AI_NOT_READY);
  assert.match(text(h), /준비 중/);
  assert.match(h, /type="password"[^>]*disabled/);
  assert.match(h, /type="submit" disabled/);
  assert.match(text(h), /ssu\.factchat\.bot/);
  assert.match(text(h), /내 계정에서 차감/);
});

test("a key entry is a password field without autocomplete, and a connected key is never echoed", () => {
  const none = aiKeyHTML({ status: "none" });
  assert.match(none, /type="password" autocomplete="off"/);
  assert.doesNotMatch(none, /\svalue=/);
  const on = aiKeyHTML({ status: "connected", models, credits: { remaining: 1200, quota: 5000, renews: "2026-10-01" } });
  assert.doesNotMatch(on, /type="password"/); // presence and status only
  assert.match(text(on), /값은 다시 표시하지 않아요/);
  assert.match(text(on), /deepseek-v4\.1-flash \/ glm-5\.3-flash/);
  assert.match(on, /data-ai="plan"/); // the student's own model and reasoning level are chosen, not pinned (owner 2026-12-19)
  assert.match(on, /role="meter"[^>]*aria-valuenow="24"/);
  assert.match(text(on), /1,200 \/ 5,000 크레딧/);
  assert.match(text(on), /마스킹 5크레딧 \+ 토큰/);
  assert.match(text(on), /키 바꾸기/); assert.match(text(on), /연결 끊기/);
});

test("every gateway outcome is named, and unknown credits are never drawn as a number", () => {
  const cases: [AiKeyState, RegExp, boolean][] = [
    [{ status: "invalid", reason: null }, /키 확인 실패/, true],
    [{ status: "reauth_required" }, /키 취소됨.*새 키를 등록/, true],
    [{ status: "unreachable" }, /확인 못 함.*등록한 키는 그대로.*다시 확인/, false],
    [{ status: "no_answer" }, /확인 못 함.*키가 등록됐는지 확인하지 못했어요.*다시 확인/, true],
    [{ status: "checking" }, /확인 중/, false],
    [{ status: "budget_wait", models, credits: { remaining: 0, quota: 5000, renews: "2026-10-01" } }, /크레딧 소진.*2026-10-01에 다시 채워져요/, false],
  ];
  for (const [s, re, form] of cases) {
    const h = aiKeyHTML(s);
    assert.match(text(h), re, s.status);
    assert.equal(/type="password"/.test(h), form, s.status);
  }
  const unknown = aiKeyHTML({ status: "connected", models, credits: null });
  assert.doesNotMatch(unknown, /role="meter"/);
  assert.match(text(unknown), /남은 크레딧 모름/);
  const noQuota = aiKeyHTML({ status: "connected", models, credits: { remaining: 10, quota: null, renews: null } });
  assert.doesNotMatch(noQuota, /role="meter"/);
  assert.match(text(noQuota), /한도 정보 없음/);
});

test("the preview pane is marked synthetic", () => {
  assert.match(text(aiKeyHTML(AI_PREVIEW, true)), /미리보기 · 합성/);
});

// live/ai-key.ts: the thin client for the student gateway-key routes (BK11 #959). Pane-local state; the key leaves
// the browser once, in the POST body, and never comes back in a state.
import { disconnectAiKey, readAiKey, sendAiKey } from "../apps/web/src/live/ai-key.js";
const KEY = "synthetic-test-key-0000";
function fake(status: number, body: unknown, seen: { url: string; init: RequestInit }[] = []): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => { seen.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }); }) as typeof fetch;
}

test("the client sends the key once as the only body field and returns only the server's view", async () => {
  const seen: { url: string; init: RequestInit }[] = [];
  const ok = { status: "connected", models: ["deepseek-v4.1-flash", "glm-5.3-flash"], credits: { remaining: 4000, quota: 5000, renews: "2026-10-01" } };
  const s = await sendAiKey(KEY, fake(200, ok, seen));
  assert.equal(seen[0]?.url, "/api/student/ai-key");
  assert.equal(seen[0]?.init.method, "POST");
  assert.equal(seen[0]?.init.credentials, "same-origin");
  assert.deepEqual(JSON.parse(String(seen[0]?.init.body)), { key: KEY });
  assert.deepEqual(s, ok);
  assert.doesNotMatch(JSON.stringify(s), new RegExp(KEY));
  assert.doesNotMatch(aiKeyHTML(s), new RegExp(KEY));
  // a server that echoed the key back is not a valid view: never shown
  const echoed = await readAiKey(fake(200, { status: "connected", models: [], credits: null, key: KEY }));
  assert.doesNotMatch(JSON.stringify(echoed), new RegExp(KEY));
});

test("every route outcome maps to an honest pane state", async () => {
  assert.deepEqual(await readAiKey(fake(200, { status: "none" })), { status: "none" });
  assert.equal((await readAiKey(fake(401, { status: "sign_in_required" }))).status, "not-ready");
  assert.equal((await readAiKey(fake(403, { status: "forbidden" }))).status, "not-ready");
  assert.equal((await readAiKey(fake(404, { status: "not_found" }))).status, "not-ready");
  // U112: the gateway's own answer that BAZE could not be reached is `unreachable`; our server not answering (5xx, a
  // malformed body, a transport failure) is `no_answer`: whether a key is stored is then unknown
  assert.deepEqual(await readAiKey(fake(200, { status: "unreachable" })), { status: "unreachable" });
  assert.equal((await readAiKey(fake(503, { status: "unavailable" }))).status, "no_answer");
  assert.equal((await readAiKey(fake(200, { status: "connected", credits: "lots" }))).status, "no_answer"); // malformed
  assert.equal((await sendAiKey(KEY, fake(400, { status: "bad_request" }))).status, "invalid");
  assert.equal((await readAiKey((async () => { throw new TypeError("offline"); }) as typeof fetch)).status, "no_answer");
  const seen: { url: string; init: RequestInit }[] = [];
  assert.deepEqual(await disconnectAiKey(fake(200, { status: "none" }, seen)), { status: "none" });
  assert.equal(seen[0]?.url, "/api/student/ai-key/disconnect");
  assert.equal(seen[0]?.init.body, undefined);
});

// U112: the pane always says what is connected. A sent key's answer stands only when it connected; a refused or
// unanswered one re-reads the stored key (GET) instead of inferring it, and says "kept" only when a key is known.
const CONNECTED: AiKeyState = { status: "connected", models, credits: null };
test("a connected answer stands and says whether it replaced a key", async () => {
  let reads = 0; const read = async () => { reads++; return CONNECTED; };
  const first = await settleSend(CONNECTED, read, false);
  assert.equal(reads, 0);
  assert.match(text(aiKeyHTML(first.state, false, first.note)), /연결됨.*키를 연결했어요/);
  const rotated = await settleSend(CONNECTED, read, true);
  assert.match(text(aiKeyHTML(rotated.state, false, rotated.note)), /새 키로 바꿨어요 · 이전 키는 더 쓰지 않아요/);
});

test("a refused or unanswered new key re-reads the stored key and names it", async () => {
  const cases: [AiKeyState, AiKeyState, RegExp, boolean][] = [
    [{ status: "invalid", reason: null }, CONNECTED, /연결됨.*게이트웨이가 새 키를 받지 않았어요 · 이전 키는 그대로 연결돼 있어요/, false],
    [{ status: "unreachable" }, CONNECTED, /연결됨.*새 키를 확인하지 못했어요 · 이전 키는 그대로 연결돼 있어요/, false],
    [{ status: "no_answer" }, { status: "unreachable" }, /확인 못 함.*새 키를 확인하지 못했어요 · 이전 키는 그대로 등록돼 있어요/, false],
    [{ status: "unreachable" }, { status: "none" }, /키 없음.*새 키를 확인하지 못했어요 · 키는 등록되지 않았어요/, true],
    [{ status: "invalid", reason: "키 형식을 확인해 주세요 · 공백 없이 8자 이상이에요" }, { status: "none" }, /키 없음.*키 형식을 확인해 주세요.*키는 등록되지 않았어요/, true],
    [{ status: "no_answer" }, { status: "no_answer" }, /확인 못 함.*새 키를 확인하지 못했어요 · 지금 등록된 키도 확인하지 못했어요.*다시 확인/, true],
  ];
  for (const [sent, stored, re, form] of cases) {
    let reads = 0;
    const r = await settleSend(sent, async () => { reads++; return stored; }, true);
    assert.equal(reads, 1, `${sent.status} → re-read`);
    const t = text(aiKeyHTML(r.state, false, r.note));
    assert.match(t, re, `${sent.status} then ${stored.status}`);
    assert.equal(/type="password"/.test(aiKeyHTML(r.state, false, r.note)), form, `${sent.status} then ${stored.status}`);
    if (stored.status === "none" || stored.status === "no_answer") assert.doesNotMatch(t, /그대로/, "kept only when a key is known");
  }
  // an expired session keeps its own answer (the pane puts the key back for the retry); nothing is re-read
  let reads = 0;
  const expired = await settleSend({ status: "session_expired" }, async () => { reads++; return CONNECTED; }, true);
  assert.equal(reads, 0); assert.equal(expired.state.status, "session_expired"); assert.equal(expired.note, null);
});
