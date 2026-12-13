import assert from "node:assert/strict";
import test from "node:test";
import { WORKSPACE_SCOPE_URIS } from "../packages/contracts/src/workspace-connection.js";
import { origin, setup, tokenA, tokenB } from "./workspace-gateway-fixture.js";

const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64url");
const thread = { id: "t1", messages: [{ id: "m1", threadId: "t1", internalDate: "1765584000000", payload: { mimeType: "text/plain",
  headers: [{ name: "From", value: "Prof. Kim <kim@example.edu>" }, { name: "Subject", value: "기말 과제 안내" }],
  body: { data: b64("12월 20일까지 제출하세요.") } } }] };

// A fake Gmail: the one thread, and a draft store. Anything else is an error.
function gmailApi(calls: { method: string; path: string }[]) {
  return (url: URL, init: RequestInit) => {
    calls.push({ method: init.method ?? "GET", path: url.pathname });
    if (url.pathname === "/gmail/v1/users/me/threads/t1") return Response.json(thread);
    if (url.pathname.startsWith("/gmail/v1/users/me/threads/")) return Response.json({ error: { status: "NOT_FOUND" } }, { status: 404 });
    if (url.pathname === "/gmail/v1/users/me/drafts" && init.method === "POST") return Response.json({ id: "r-draft-1", message: { id: "m9", threadId: "t1" } });
    return Response.json({ error: { status: "UNEXPECTED" } }, { status: 500 });
  };
}
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  ({ method: "POST", body: JSON.stringify(body), headers: { origin, "content-type": "application/json", ...headers } });

test("reading the selected thread and drafting from it records real receipts that make the status verified", async () => {
  const calls: { method: string; path: string }[] = [];
  const s = await setup({ api: gmailApi(calls) });
  try {
    await s.connected();
    const read = await s.call("/api/student/workspace/proof/gmail-read", tokenA, post("", { threadId: "t1" }));
    assert.equal(read.status, 200);
    const sources = await read.json();
    assert.equal(sources.threadId, "t1");
    assert.equal(sources.messages.length, 1);
    assert.equal(sources.messages[0].senderAddress, "kim@example.edu");
    assert.equal(sources.messages[0].body, undefined); // source records only; the body is not echoed
    const { messageId, sourceHash } = sources.messages[0];
    const draft = await s.call("/api/student/workspace/proof/professor-draft", tokenA, post("", {
      to: ["kim@example.edu"], subject: "기말 과제 문의", body: "교수님, 질문이 있습니다.", threadId: "t1", citedSources: [{ messageId, sourceHash }], requestKey: "00000000-0000-4000-8000-000000000001" }));
    assert.equal(draft.status, 200);
    assert.equal((await draft.json()).remoteDraftId, "r-draft-1");
    const status = await (await s.call("/api/student/workspace-proof")).json();
    const byOp = Object.fromEntries(status.operations.map((o: { operation: string }) => [o.operation, o]));
    assert.equal(byOp.gmailRead.status, "verified");
    assert.equal(byOp.gmailRead.remoteId, "t1");
    assert.equal(byOp.professorDraft.status, "verified");
    assert.equal(byOp.professorDraft.remoteId, "r-draft-1");
    assert.equal(byOp.driveUpload.status, "missing");
    assert.deepEqual(calls.map(c => `${c.method} ${c.path}`), ["GET /gmail/v1/users/me/threads/t1", "POST /gmail/v1/users/me/drafts"]);
    assert.equal(calls.some(c => /send/.test(c.path)), false);
    // Another owner sees none of it and cannot cite A's sources.
    assert.equal((await s.statuses(tokenB)).gmailRead, "missing/not_connected");
  } finally { s.close(); }
});

test("a draft may cite only messages its owner read; failures and refusals record nothing", async () => {
  const calls: { method: string; path: string }[] = [];
  const s = await setup({ api: gmailApi(calls) });
  try {
    await s.connected(); await s.connected(tokenB);
    const read = await (await s.call("/api/student/workspace/proof/gmail-read", tokenA, post("", { threadId: "t1" }))).json();
    const cite = { messageId: read.messages[0].messageId, sourceHash: read.messages[0].sourceHash };
    const draft = { to: ["kim@example.edu"], subject: "문의", body: "본문", threadId: "t1", citedSources: [cite], requestKey: "00000000-0000-4000-8000-000000000001" };
    const foreign = await s.call("/api/student/workspace/proof/professor-draft", tokenB, post("", draft));
    assert.equal(foreign.status, 409);
    assert.deepEqual(await foreign.json(), { status: "refused", code: "citation_not_read" });
    const missing = await s.call("/api/student/workspace/proof/gmail-read", tokenB, post("", { threadId: "t404" }));
    assert.equal(missing.status, 502);
    assert.deepEqual(await missing.json(), { status: "failed", googleStatus: 404 });
    assert.equal((await s.statuses(tokenB)).gmailRead, "missing/no_receipt");
    assert.equal((await s.statuses(tokenB)).professorDraft, "missing/no_receipt");
    assert.equal(calls.filter(c => c.path.endsWith("/drafts")).length, 0);
  } finally { s.close(); }
});

test("operations refuse without a client, a session, a grant, the same origin or a valid body", async () => {
  const off = await setup({ configured: false });
  try {
    const r = await off.call("/api/student/workspace/proof/gmail-read", tokenA, post("", { threadId: "t1" }));
    assert.equal(r.status, 503);
    assert.deepEqual(await r.json(), { status: "unavailable", reason: "oauth_app_not_configured" });
  } finally { off.close(); }
  const calls: { method: string; path: string }[] = [];
  const s = await setup({ api: gmailApi(calls), granted: () => WORKSPACE_SCOPE_URIS.drive });
  try {
    const notConnected = await s.call("/api/student/workspace/proof/gmail-read", tokenA, post("", { threadId: "t1" }));
    assert.deepEqual([notConnected.status, await notConnected.json()], [409, { status: "refused", code: "no_connection" }]);
    await s.connected();
    const ungranted = await s.call("/api/student/workspace/proof/gmail-read", tokenA, post("", { threadId: "t1" }));
    assert.deepEqual([ungranted.status, await ungranted.json()], [409, { status: "refused", code: "scope_not_granted" }]);
    const path = "/api/student/workspace/proof/professor-draft";
    const good = { to: ["kim@example.edu"], subject: "s", body: "b", threadId: "t1", citedSources: [{ messageId: "m1", sourceHash: "h" }], requestKey: "00000000-0000-4000-8000-000000000001" };
    for (const bad of [{ ...good, subject: "a\r\nBcc: x@evil.test" }, { ...good, citedSources: [] }, { ...good, send: true },
      { ...good, to: [] }, { ...good, threadId: "../x" }])
      assert.equal((await s.call(path, tokenA, post("", bad))).status, 400);
    assert.equal((await s.call(path, tokenA, post("", good, { origin: "https://evil.test" }))).status, 403);
    assert.equal((await s.call(path, tokenA, { ...post("", good), headers: { origin, "content-type": "text/plain" } })).status, 415);
    assert.equal((await s.call(path, tokenA, { method: "GET" })).status, 405);
    assert.equal((await s.call(path, "", post("", good, { cookie: "" }))).status, 401);
    assert.equal(calls.length, 0);
  } finally { s.close(); }
});

// U65: a grant the student revoked in Google answers 401 on a call. That marks the connection reauth_required and the
// action says reconnect (409 reauth_required), instead of a bare Google HTTP status; later actions refuse without a call.
// Any other Google failure keeps its worded failure (502 with the status) and leaves the connection active.
test("a Google 401 on a call marks the connection reauth_required; other Google failures do not", async () => {
  const calls: { method: string; path: string }[] = [];
  let revoked = false;
  const s = await setup({ api: (url: URL, init: RequestInit) => {
    if (revoked) { calls.push({ method: init.method ?? "GET", path: url.pathname }); return Response.json({ error: { status: "UNAUTHENTICATED" } }, { status: 401 }); }
    if (url.pathname === "/gmail/v1/users/me/threads/t-busy") { calls.push({ method: "GET", path: url.pathname }); return Response.json({ error: { status: "UNAVAILABLE" } }, { status: 503 }); }
    return gmailApi(calls)(url, init);
  } });
  try {
    await s.connected(); await s.connected(tokenB);
    const busy = await s.call("/api/student/workspace/proof/gmail-read", tokenA, post("", { threadId: "t-busy" }));
    assert.equal(busy.status, 502, "another Google failure stays a worded failure");
    assert.equal((await busy.json()).googleStatus, 503);
    assert.equal((await s.statuses()).gmailRead, "missing/no_receipt", "and the connection stays active");

    revoked = true;
    const read = await s.call("/api/student/workspace/proof/gmail-read", tokenA, post("", { threadId: "t1" }));
    assert.equal(read.status, 409);
    assert.deepEqual(await read.json(), { status: "refused", code: "reauth_required" });
    assert.equal((await s.statuses()).gmailRead, "missing/reauth_required", "the connection now says reconnect");
    const before = calls.length;
    const again = await s.call("/api/student/workspace/proof/gmail-read", tokenA, post("", { threadId: "t1" }));
    assert.equal(again.status, 409);
    assert.equal((await again.json()).code, "reauth_required");
    assert.equal(calls.length, before, "no Google call after the connection is marked");
    assert.equal((await s.statuses(tokenB)).gmailRead, "missing/no_receipt", "another owner's connection is untouched");
  } finally { s.close(); }
});
