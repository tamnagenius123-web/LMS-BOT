// DP04.2: option C's 설정 · AI 모델 연결 pane (the student's own SSU gateway key). The key is typed once into a password
// field and never rendered back; each gateway state is named honestly; credits use the LCD meter only when known.
import assert from "node:assert/strict";
import test from "node:test";
import { AI_NOT_READY, AI_PREVIEW, aiKeyHTML, type AiKeyState } from "../apps/web/src/options/c/ai-key.js";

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
  assert.match(text(on), /deepseek-v4\.1-flash \/ glm-5\.3-flash · 추론 높음/);
  assert.match(on, /role="meter"[^>]*aria-valuenow="24"/);
  assert.match(text(on), /1,200 \/ 5,000 크레딧/);
  assert.match(text(on), /마스킹 5크레딧 \+ 토큰/);
  assert.match(text(on), /키 바꾸기/); assert.match(text(on), /연결 끊기/);
});

test("every gateway outcome is named, and unknown credits are never drawn as a number", () => {
  const cases: [AiKeyState, RegExp, boolean][] = [
    [{ status: "invalid", reason: null }, /키 확인 실패/, true],
    [{ status: "reauth_required" }, /키 취소됨.*새 키를 등록/, true],
    [{ status: "unreachable" }, /확인 못 함.*등록한 키는 그대로/, false],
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
