import assert from "node:assert/strict";
import test from "node:test";
import { DraftRequestKeys, runProof } from "../apps/web/src/live/workspace.js";

// U93 — a Google 5xx on a Workspace write (the gateway's 502 with googleStatus ≥ 500) may have happened at Google, so it
// is an unknown outcome, never a refusal; a 429 is definite (Google did not do it) and says to wait and try again.
type Fetch = typeof fetch;
const google = (googleStatus: number): Fetch => async () => Response.json({ status: "failed", googleStatus }, { status: 502 });
const UNKNOWN = "응답을 받지 못해 Google에서 실행됐는지 알 수 없어요. 기록된 상태를 다시 읽었어요.";
const UNKNOWN_DRAFT = "응답을 받지 못해 Gmail에 초안이 만들어졌는지 알 수 없어요. 기록된 상태를 다시 읽었어요. 같은 내용으로 다시 시도해도 초안은 하나만 남아요.";
const BUSY = "Google에 요청이 몰려 잠시 처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.";

test("U93: a Google 5xx on any write is an unknown outcome with the unknown wording", async () => {
  for (const googleStatus of [500, 502, 503, 504]) {
    assert.deepEqual(await runProof("professor-draft", {}, google(googleStatus)), { status: "failed", reason: UNKNOWN_DRAFT, unknown: true });
    for (const kind of ["drive-upload", "calendar-event"] as const)
      assert.deepEqual(await runProof(kind, {}, google(googleStatus)), { status: "failed", reason: UNKNOWN, unknown: true }, `${kind} ${googleStatus}`);
  }
});

test("U93: a Google 429 is definite and says to wait; a 4xx refusal is unchanged; a read is never unknown", async () => {
  for (const kind of ["professor-draft", "drive-upload", "calendar-event", "gmail-read"] as const)
    assert.deepEqual(await runProof(kind, {}, google(429)), { status: "failed", reason: BUSY }, kind);
  assert.deepEqual(await runProof("drive-upload", {}, google(403)), { status: "failed", reason: "Google이 요청을 거절했어요 (HTTP 403)." });
  const read = await runProof("gmail-read", {}, google(503));
  assert.equal(read.status === "failed" ? read.unknown : "done", undefined, "a read changes nothing at Google, so its outcome is never unknown");
});

test("U93: after a Google 5xx the same draft keeps its request key, so a retry cannot make a second draft", async () => {
  const keys = new DraftRequestKeys(), draft = { to: ["kim@example.edu"], subject: "s", body: "b", threadId: "t1", citedSources: [] };
  const k1 = keys.keyFor(draft);
  keys.settle(await runProof("professor-draft", { ...draft, requestKey: k1 }, google(503)));
  assert.equal(keys.keyFor(draft), k1);
  keys.settle(await runProof("professor-draft", { ...draft, requestKey: k1 }, google(429)));
  assert.notEqual(keys.keyFor(draft), k1, "a 429 is definite: Google did not create it, so the next submit is a new request");
});
