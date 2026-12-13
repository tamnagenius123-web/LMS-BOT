import assert from "node:assert/strict";
import test from "node:test";
import { parseStudyDeck, readStudyDeck } from "../apps/web/src/live/study-deck.js";

const draft = { artifactId: "study-page/ds/week-08", revisionId: "rev-1" };
const ok = { status: "ok", draft, deck: { template: "minimal-report", slides: [{ id: "cover" }], sources: [] }, html: "<!doctype html><html></html>" };

test("DP04.13 client: a deck is accepted only for the pinned draft, with slides, sources and a whole HTML document", () => {
  assert.equal(parseStudyDeck(ok, draft)?.status, "ok");
  for (const bad of [
    { ...ok, draft: { ...draft, revisionId: "rev-2" } }, { ...ok, draft: null }, { ...ok, deck: { slides: [], sources: [] } },
    { ...ok, deck: { slides: [{}] } }, { ...ok, html: "<p>fragment</p>" }, { ...ok, html: 3 }, { ...ok, status: "refused" }, null,
  ]) assert.equal(parseStudyDeck(bad, draft), null, JSON.stringify(bad));
});

test("DP04.13 client: every agreed refusal has its own honest Korean line; the request pins the draft", async () => {
  const answer = (status: number): typeof fetch => async () => Response.json({ status: "x" }, { status });
  const reason = async (f: typeof fetch) => { const r = await readStudyDeck(draft, f); assert.equal(r.status, "failed"); return r.status === "failed" ? r.reason : ""; };
  assert.deepEqual(await readStudyDeck(draft, answer(401)), { status: "session_expired" }); // DP04.27: the shared expired state
  assert.match(await reason(answer(403)), /만들 수 없어요/);
  assert.match(await reason(answer(404)), /찾지 못했어요/);
  assert.match(await reason(answer(409)), /학습 페이지가 바뀌었어요/);
  assert.match(await reason(answer(422)), /근거가 있는 내용이 없어/);
  assert.match(await reason(answer(503)), /잠시 뒤/);
  assert.match(await reason(async () => Response.json({ ...ok, draft: { ...draft, revisionId: "other" } })), /읽지 못했어요/);
  assert.match(await reason(async () => { throw new TypeError("offline"); }), /네트워크/);
  const sent: { url: string; init: RequestInit }[] = [];
  const r = await readStudyDeck(draft, async (url, init) => { sent.push({ url: String(url), init: init! }); return Response.json(ok); });
  assert.equal(r.status, "ok");
  assert.equal(sent[0]!.url, "/api/student/study-deck");
  const body = JSON.parse(String(sent[0]!.init.body));
  assert.deepEqual(body.draft, draft);
  assert.match(body.requestId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(Object.keys(body).sort(), ["draft", "requestId"]);
});
