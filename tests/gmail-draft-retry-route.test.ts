import assert from "node:assert/strict";
import test from "node:test";
import { origin, setup, tokenA } from "./workspace-gateway-fixture.js";

// U67 — the professor-draft route carries the client's request key to the draft service, so a retry after
// an unknown answer gets the first draft back and Gmail is asked to create only once. Synthetic Gmail only.
const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64url");
const thread = { id: "t1", messages: [{ id: "m1", threadId: "t1", internalDate: "1765584000000", payload: { mimeType: "text/plain",
  headers: [{ name: "From", value: "Prof. Kim <kim@example.edu>" }, { name: "Subject", value: "기말 과제 안내" }],
  body: { data: b64("12월 20일까지 제출하세요.") } } }] };
function gmailApi(calls: string[]) {
  let seq = 0;
  return (url: URL, init: RequestInit) => {
    calls.push(`${init.method ?? "GET"} ${url.pathname}`);
    if (url.pathname === "/gmail/v1/users/me/threads/t1") return Response.json(thread);
    if (url.pathname === "/gmail/v1/users/me/drafts" && init.method === "POST") return Response.json({ id: `r-draft-${++seq}`, message: { id: "m9", threadId: "t1" } });
    return Response.json({ error: { status: "UNEXPECTED" } }, { status: 500 });
  };
}
const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body), headers: { origin, "content-type": "application/json" } });
const PATH = "/api/student/workspace/proof/professor-draft";

test("U67: the same request key twice yields the first draft and one Gmail create; a new key a new draft", async () => {
  const calls: string[] = [];
  const s = await setup({ api: gmailApi(calls) });
  try {
    await s.connected();
    const read = await (await s.call("/api/student/workspace/proof/gmail-read", tokenA, post({ threadId: "t1" }))).json();
    const draft = { to: ["kim@example.edu"], subject: "Re: 기말 과제 안내", body: "교수님, 질문이 있습니다.", threadId: "t1",
      citedSources: [{ messageId: read.messages[0].messageId, sourceHash: read.messages[0].sourceHash }],
      requestKey: "0f1e2d3c-4b5a-4987-8a7b-6c5d4e3f2a1b" };
    const first = await s.call(PATH, tokenA, post(draft));
    const retry = await s.call(PATH, tokenA, post(draft));
    assert.equal(first.status, 200);
    assert.equal(retry.status, 200);
    const a = await first.json(), b = await retry.json();
    // A made draft answers "ok": a success read as a failure would send the student to retry.
    assert.equal(a.status, "ok");
    assert.equal(b.status, "ok");
    assert.equal(b.draftKey, a.draftKey);
    assert.equal(b.remoteDraftId, "r-draft-1");
    assert.equal(calls.filter(c => c === "POST /gmail/v1/users/me/drafts").length, 1);
    const changed = await s.call(PATH, tokenA, post({ ...draft, body: "다른 본문" }));
    assert.deepEqual([changed.status, await changed.json()], [409, { status: "refused", code: "request_key_reused" }]);
    const fresh = await (await s.call(PATH, tokenA, post({ ...draft, requestKey: "9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d" }))).json();
    assert.equal(fresh.remoteDraftId, "r-draft-2");
    assert.equal(calls.some(c => /send/.test(c)), false);
  } finally { s.close(); }
});

test("U67: a draft request without a well-formed request key is refused before any Google call", async () => {
  const calls: string[] = [];
  const s = await setup({ api: gmailApi(calls) });
  try {
    await s.connected();
    const good = { to: ["kim@example.edu"], subject: "s", body: "b", threadId: "t1", citedSources: [{ messageId: "m1", sourceHash: "h" }] };
    for (const requestKey of [undefined, "", "short", "x".repeat(200), "../../etc", 42])
      assert.equal((await s.call(PATH, tokenA, post({ ...good, requestKey }))).status, 400, String(requestKey));
    assert.equal(calls.length, 0);
  } finally { s.close(); }
});
