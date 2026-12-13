import assert from "node:assert/strict";
import test from "node:test";
import { WORKSPACE_SCOPE_URIS } from "../packages/contracts/src/workspace-connection.js";
import { hashValue } from "../packages/core/src/collection.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { origin, setup, tokenA, tokenB } from "./workspace-gateway-fixture.js";

const A = "app:" + "a".repeat(32);
const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64url");

// A fake Gmail (thread list + metadata) and Drive (folder list + create). Records every URL.
function googleApi(calls: string[]) {
  const folders: { id: string; name: string }[] = [];
  return (url: URL, init: RequestInit) => {
    calls.push(`${init.method ?? "GET"} ${url.pathname}?${url.search.slice(1)}`);
    if (url.pathname === "/gmail/v1/users/me/threads") return Response.json({ threads: [{ id: "t1" }, { id: "t2" }] });
    if (url.pathname.startsWith("/gmail/v1/users/me/threads/")) {
      const from = url.pathname.endsWith("t1") ? "\"Prof. Kim\" <prof.kim@example.edu>" : "notices@example.edu";
      return Response.json({ id: "x", messages: [{ internalDate: "1765584000000", payload: { headers: [{ name: "From", value: from },
        { name: "Subject", value: "기말 과제 안내" }], body: { data: b64("본문은 요청하지 않았어요") } } }] });
    }
    if (url.pathname === "/drive/v3/files" && init.method === "POST") {
      const body = JSON.parse(String(init.body)); folders.unshift({ id: "f" + (folders.length + 1), name: body.name });
      return Response.json(folders[0]);
    }
    if (url.pathname === "/drive/v3/files") return Response.json({ files: folders });
    return Response.json({ error: { status: "UNEXPECTED" } }, { status: 500 });
  };
}
const get = (headers: Record<string, string> = {}) => ({ method: "GET", headers });
const post = (headers: Record<string, string> = { origin }) => ({ method: "POST", headers });

test("the thread picker lists subject, date and a display name or domain only, from metadata, and records nothing", async () => {
  const calls: string[] = [];
  const s = await setup({ api: googleApi(calls) });
  try {
    await s.connected();
    const response = await s.call("/api/student/workspace/pick/threads", tokenA, get());
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const text = await response.text();
    assert.deepEqual(JSON.parse(text), { status: "ok", threads: [
      { threadId: "t1", subject: "기말 과제 안내", date: "2025-12-13T00:00:00.000Z", sender: "Prof. Kim" },
      { threadId: "t2", subject: "기말 과제 안내", date: "2025-12-13T00:00:00.000Z", sender: "@example.edu" }] });
    assert.doesNotMatch(text, /prof\.kim@|notices@|본문/);
    const reads = calls.filter(c => c.includes("/threads/"));
    assert.equal(reads.length, 2);
    assert.ok(reads.every(c => c.includes("format=metadata") && !c.includes("format=full")));
    assert.ok(calls[0]!.includes("maxResults=10") && calls[0]!.includes("labelIds=INBOX"));
    assert.equal((await s.statuses()).gmailRead, "missing/no_receipt");
  } finally { s.close(); }
});

test("the folder picker lists only app folders and creates the app folder once", async () => {
  const calls: string[] = [];
  const s = await setup({ api: googleApi(calls) });
  try {
    await s.connected();
    assert.deepEqual(await (await s.call("/api/student/workspace/pick/folders", tokenA, get())).json(), { status: "ok", folders: [] });
    assert.equal(new URLSearchParams(calls[0]!.split("?")[1]).get("q"), "mimeType = 'application/vnd.google-apps.folder' and trashed = false");
    const created = await (await s.call("/api/student/workspace/pick/folders", tokenA, post())).json();
    assert.deepEqual(created, { status: "ok", folders: [{ folderId: "f1", name: "LMS-BOT 녹음" }] });
    await s.call("/api/student/workspace/pick/folders", tokenA, post());
    assert.equal(calls.filter(c => c.startsWith("POST")).length, 1, "a second create returns the existing folder");
    assert.equal((await s.call("/api/student/workspace/pick/folders", tokenA, post({}))).status, 403, "creating needs the same origin");
  } finally { s.close(); }
});

test("recordings are the owner's own stored revisions; scopes, methods and sign-in are enforced", async () => {
  const objects = new MemoryObjectStore(), rev = "a".repeat(64);
  await objects.put(`student-recording-audio/${await hashValue(["student-recording-owner", A, A])}/${rev}`, new Uint8Array([1, 2, 3]));
  const s = await setup({ configured: false, objects });
  try {
    assert.deepEqual(await (await s.call("/api/student/workspace/pick/recordings", tokenA, get())).json(),
      { status: "ok", recordings: [{ revisionId: rev, recordedAt: null, seconds: null, bytes: null }] });
    assert.deepEqual(await (await s.call("/api/student/workspace/pick/recordings", tokenB, get())).json(), { status: "ok", recordings: [] });
    assert.equal((await s.call("/api/student/workspace/pick/threads", tokenA, get())).status, 503, "no OAuth app, no Gmail picker");
    assert.equal((await s.call("/api/student/workspace/pick/threads", tokenA, post())).status, 405);
    assert.equal((await s.call("/api/student/workspace/pick/recordings", "", get({ cookie: "" }))).status, 401);
    assert.equal((await s.call("/api/student/workspace/pick/recordings", tokenA, get({ "sec-fetch-site": "cross-site" }))).status, 403);
  } finally { s.close(); }
  const drive = await setup({ api: googleApi([]), granted: () => WORKSPACE_SCOPE_URIS.drive });
  try {
    await drive.connected();
    const refused = await drive.call("/api/student/workspace/pick/threads", tokenA, get());
    assert.deepEqual([refused.status, await refused.json()], [409, { status: "refused", code: "scope_not_granted" }]);
  } finally { drive.close(); }
});
