import assert from "node:assert/strict";
import test from "node:test";
import { DraftRequestKeys, runProof } from "../apps/web/src/live/workspace.js";

// U67 — the web client holds one request key per draft request. A retry of the same draft after an unknown
// answer reuses it (so the gateway returns the first draft); a definite answer or a changed draft starts a new one.
type Fetch = typeof fetch;
const answer = (status: number, json: unknown): Fetch => async () => Response.json(json, { status });
const DRAFT = { to: ["kim@example.edu"], subject: "Re: 기말 과제 안내", body: "교수님, 질문이 있습니다.", threadId: "t1",
  citedSources: [{ messageId: "m1", sourceHash: "h1" }] };
const lost: Fetch = async () => { throw new TypeError("network connection lost"); };

test("U67: an unknown answer keeps the key for the same draft; done, a refusal or an edit mints a new one", async () => {
  const keys = new DraftRequestKeys();
  const k1 = keys.keyFor(DRAFT);
  assert.match(k1, /^[0-9a-f-]{36}$/);
  keys.settle(await runProof("professor-draft", { ...DRAFT, requestKey: k1 }, lost));
  assert.equal(keys.keyFor({ ...DRAFT }), k1, "a retry of the same draft reuses the key");
  keys.settle(await runProof("professor-draft", {}, answer(409, { status: "refused", code: "draft_in_progress" })));
  assert.equal(keys.keyFor(DRAFT), k1, "still in progress: the first request may yet finish");
  assert.notEqual(keys.keyFor({ ...DRAFT, body: "고친 본문" }), k1, "an edited draft is a new request");
  const k2 = keys.keyFor(DRAFT);
  keys.settle(await runProof("professor-draft", {}, answer(200, { status: "ok", draftKey: "d", remoteDraftId: "r", status_: "active" })));
  assert.notEqual(keys.keyFor(DRAFT), k2, "after a definite answer the next submit is a new draft");
  const k3 = keys.keyFor(DRAFT);
  keys.settle(await runProof("professor-draft", {}, answer(409, { status: "refused", code: "citation_not_read" })));
  assert.notEqual(keys.keyFor(DRAFT), k3);
});

test("U67: the draft's unknown and in-progress answers say a retry will not make a second draft", async () => {
  const unknown = await runProof("professor-draft", { ...DRAFT, requestKey: "k" }, lost);
  assert.equal(unknown.status, "failed");
  assert.equal(unknown.status === "failed" && unknown.unknown, true);
  assert.match(unknown.status === "failed" ? unknown.reason : "", /다시 시도해도 초안은 하나만/);
  const busy = await runProof("professor-draft", {}, answer(409, { status: "refused", code: "draft_in_progress" }));
  assert.deepEqual(busy, { status: "failed", unknown: true,
    reason: "같은 초안 요청이 아직 끝나지 않았어요. 잠시 뒤 다시 시도해도 초안은 하나만 남아요." });
  const reused = await runProof("professor-draft", {}, answer(409, { status: "refused", code: "request_key_reused" }));
  assert.deepEqual(reused, { status: "failed", reason: "이전 요청과 내용이 달라 처리하지 않았어요. 다시 시도해 주세요." });
});
