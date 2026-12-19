import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { hashValue } from "../packages/core/src/collection.js";
import { MemoryObjectStore } from "../packages/vault/src/memory-object-store.js";
import { origin, setup, tokenA, tokenB } from "./workspace-gateway-fixture.js";

// U95 — Google 403s through the real gateway: full Drive storage and a rate limit stay worded failures that now carry a
// typed googleReason; a missing scope marks only that operation's scope not granted, so the status read offers
// reconnecting for it while the other operations keep working. Synthetic Google only.
const A = "app:" + "a".repeat(32);
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body), headers: { origin, "content-type": "application/json" } });
const b64 = (t: string) => Buffer.from(t).toString("base64url");
const STORAGE = { error: { code: 403, message: "The user's Drive storage quota has been exceeded.", errors: [{ domain: "usageLimits", reason: "storageQuotaExceeded" }] } };
const RATE = { error: { code: 403, message: "User rate limit exceeded.", errors: [{ domain: "usageLimits", reason: "userRateLimitExceeded" }] } };
const SCOPE = { error: { code: 403, message: "Request had insufficient authentication scopes.", status: "PERMISSION_DENIED",
  details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }] } };

const FOLDERS = new Set(["f1"]);
test("U95: storage full and rate limit carry googleReason; a missing scope marks only that scope not granted", async () => {
  const objects = new MemoryObjectStore(), bytes = new Uint8Array([82, 73, 70, 70, 1, 2]), revisionId = sha(bytes);
  await objects.put(`student-recording-audio/${await hashValue(["student-recording-owner", A, A])}/${revisionId}`, bytes);
  let upload: unknown = STORAGE, drafts: unknown = SCOPE;
  const s = await setup({ objects, api: url => {
    // U131: the destination folder is read before any upload.
    const folder = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname)?.[1];
    if (folder && FOLDERS.has(folder)) return Response.json({ id: folder, name: "LMS-BOT", mimeType: "application/vnd.google-apps.folder", parents: ["root"] });
    if (url.pathname === "/drive/v3/files") return Response.json({ files: [] });
    if (url.pathname === "/upload/drive/v3/files") return Response.json(upload, { status: 403 });
    if (url.pathname === "/gmail/v1/users/me/threads/t1") return Response.json({ id: "t1", messages: [{ id: "m1", threadId: "t1", internalDate: "1765584000000",
      payload: { mimeType: "text/plain", headers: [{ name: "From", value: "Kim <kim@example.edu>" }, { name: "Subject", value: "안내" }], body: { data: b64("본문") } } }] });
    if (url.pathname === "/gmail/v1/users/me/drafts") return Response.json(drafts, { status: 403 });
    return Response.json({ error: { status: "NOT_FOUND" } }, { status: 404 });
  } });
  try {
    await s.connected(); await s.connected(tokenB);
    const drive = async () => { const r = await s.call("/api/student/workspace/proof/drive-upload", tokenA, post({ revisionId, folderId: "f1" })); return [r.status, await r.json()]; };
    assert.deepEqual(await drive(), [502, { status: "failed", googleStatus: 403, googleReason: "storage_full" }]);
    upload = RATE;
    assert.deepEqual(await drive(), [502, { status: "failed", googleStatus: 403, googleReason: "rate_limited" }]);
    const text = JSON.stringify(await drive());
    assert.doesNotMatch(text, /exceeded|quota/i, "Google's message text never leaves the gateway");

    const read = await (await s.call("/api/student/workspace/proof/gmail-read", tokenA, post({ threadId: "t1" }))).json();
    const draft = await s.call("/api/student/workspace/proof/professor-draft", tokenA, post({ to: ["kim@example.edu"], subject: "s", body: "b",
      threadId: "t1", citedSources: [{ messageId: read.messages[0].messageId, sourceHash: read.messages[0].sourceHash }],
      requestKey: "0f1e2d3c-4b5a-4987-8a7b-6c5d4e3f2a1b" }));
    assert.deepEqual([draft.status, await draft.json()], [409, { status: "refused", code: "scope_not_granted" }]);
    const statuses = await s.statuses();
    assert.equal(statuses.professorDraft, "missing/scope_not_granted", "the missing scope is now visible as not granted");
    assert.equal(statuses.gmailRead, "verified/receipt", "the other operations keep their grant");
    assert.equal(statuses.driveUpload, "missing/no_receipt");
    assert.equal((await s.statuses(tokenB)).professorDraft, "missing/no_receipt", "another owner's grant is untouched");
    // a plain 403 without a known reason stays a worded failure and marks nothing
    drafts = { error: { code: 403, status: "PERMISSION_DENIED" } };
    await s.connected();
    const again = await s.call("/api/student/workspace/proof/professor-draft", tokenA, post({ to: ["kim@example.edu"], subject: "s", body: "b",
      threadId: "t1", citedSources: [{ messageId: read.messages[0].messageId, sourceHash: read.messages[0].sourceHash }],
      requestKey: "9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d" }));
    assert.deepEqual([again.status, await again.json()], [502, { status: "failed", googleStatus: 403 }]);
    assert.equal((await s.statuses()).professorDraft, "missing/no_receipt");
  } finally { s.close(); }
});
