import assert from "node:assert/strict";
import test from "node:test";
import { dailyCapNodes, dailyCapStop, ownKeyRefusedNodes, ownKeyStop } from "../apps/web/src/live/session-expired.js";

// U113: the web reads the gateway's two refusals before dispatch and words them; neither promises a new paid call.
class El extends EventTarget {
  href = ""; textContent = ""; disabled = false; isConnected = true;
  constructor(readonly tag: string) { super(); }
  closest() { return null; }
}
const doc = { createElement: (tag: string) => new El(tag), defaultView: { setTimeout: () => 0 } } as unknown as Document;
const words = (nodes: (string | HTMLElement)[]) => nodes.map(n => typeof n === "string" ? n : n.textContent).join("");

test("U113: a 429 daily_cap_reached is the cap with the counter's reset instant, never an own-key wait", async () => {
  const capped = Response.json({ code: "daily_cap_reached", resetsAt: "2026-12-14T15:00:00.000Z" }, { status: 429 });
  assert.equal(await ownKeyStop(capped), null, "the cap is not an own-key wait");
  const stop = await dailyCapStop(capped);
  assert.deepEqual(stop, { resetsAt: "2026-12-14T15:00:00.000Z" });
  const retry = new El("button") as unknown as HTMLButtonElement;
  const line = words(dailyCapNodes(doc, stop!, retry));
  assert.equal(line, "오늘 쓸 수 있는 AI 사용 한도에 닿았어요. 이번 요청은 보내지 않아 요금이 없어요 · 한도는 2026년 12월 15일(화) 00:00 KST에 다시 채워져요.");
  assert.doesNotMatch(line, /새 유료 호출|다시 시도/);
  assert.equal(retry.disabled, true, "nothing changes before the reset, so the button stays off");
  for (const bad of [{ code: "daily_cap_reached" }, { code: "daily_cap_reached", resetsAt: "tomorrow" }, { code: "ai_generation_wait", resetsAt: "2026-12-14T15:00:00.000Z" }])
    assert.equal(await dailyCapStop(Response.json(bad, { status: 429 })), null);
  assert.equal(await dailyCapStop(Response.json({ code: "daily_cap_reached", resetsAt: "2026-12-14T15:00:00.000Z" }, { status: 503 })), null);
});

test("U113: a 424 key_missing points to 키 설정 and says nothing was sent", async () => {
  const stop = await ownKeyStop(Response.json({ code: "ai_key_refused", reason: "key_missing" }, { status: 424 }));
  assert.deepEqual(stop, { reason: "key_missing" });
  const retry = new El("button") as unknown as HTMLButtonElement;
  const nodes = ownKeyRefusedNodes(doc, stop!, retry);
  assert.equal(words(nodes), "AI 키가 아직 등록되지 않았어요. 키 설정에서 숭실대 게이트웨이 키를 등록하면 만들 수 있어요. 이번 요청은 보내지 않았어요. 키 설정 열기");
  assert.equal((nodes.at(-1) as unknown as El).href, "#settings");
  assert.equal(retry.disabled, true);
});
