import assert from "node:assert/strict";
import test from "node:test";
import { WorkspaceAuthority } from "../workers/gateway/src/durable/workspace-authority.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { origin, setup, tokenA } from "./workspace-gateway-fixture.js";

// U133: a Google connection knows which Google account it is (the ID token's subject, kept only as a per-owner hash).
// Receipts belong to the account that made them; a different account starts fresh and the pane is told; a connection
// that names no account (made before U133) is unconfirmed and refuses to run anything until it reconnects.
const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64url");
const thread = { id: "t1", messages: [{ id: "m1", threadId: "t1", internalDate: "1765584000000", payload: { mimeType: "text/plain",
  headers: [{ name: "From", value: "Prof. Kim <kim@example.edu>" }, { name: "Subject", value: "기말 과제 안내" }],
  body: { data: b64("12월 20일까지 제출하세요.") } } }] };
const gmail = (calls: string[]) => (url: URL) => {
  calls.push(url.pathname);
  return url.pathname === "/gmail/v1/users/me/threads/t1" ? Response.json(thread) : Response.json({ error: { status: "UNEXPECTED" } }, { status: 500 });
};
const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body), headers: { origin, "content-type": "application/json" } });
const proof = async (s: Awaited<ReturnType<typeof setup>>) => (await s.call("/api/student/workspace-proof")).json() as Promise<{ account?: string }>;

test("red: connecting a different Google account after a disconnect is said, and it starts with no receipts", async () => {
  const calls: string[] = [];
  const s = await setup({ api: gmail(calls) });
  try {
    await s.connected();
    assert.equal((await s.call("/api/student/workspace/proof/gmail-read", tokenA, post({ threadId: "t1" }))).status, 200);
    assert.equal((await s.statuses()).gmailRead, "verified/receipt");
    assert.equal((await proof(s)).account, undefined, "the first account is not a change");
    assert.equal((await s.call("/api/student/workspace/disconnect", tokenA, { method: "POST", headers: { origin } })).status, 200);
    s.as("test-google-subject-B");
    await s.connected();
    assert.equal((await proof(s)).account, "changed");
    assert.equal((await s.statuses()).gmailRead, "missing/no_receipt");
    assert.equal((await s.call("/api/student/workspace/proof/gmail-read", tokenA, post({ threadId: "t1" }))).status, 200);
    assert.equal((await s.statuses()).gmailRead, "verified/receipt", "the new account's own run counts");
    // Reconnecting the same account again is not a change.
    await s.connected();
    assert.equal((await proof(s)).account, undefined);
  } finally { s.close(); }
});

test("red: a connection that names no Google account is unconfirmed and runs nothing until it reconnects", async () => {
  const calls: string[] = [];
  const s = await setup({ api: gmail(calls) });
  try {
    s.as(null);
    await s.connected();
    assert.equal((await proof(s)).account, "unconfirmed");
    const run = await s.call("/api/student/workspace/proof/gmail-read", tokenA, post({ threadId: "t1" }));
    assert.equal(run.status, 409);
    assert.deepEqual(await run.json(), { status: "refused", code: "account_unknown" });
    assert.deepEqual(calls, [], "nothing reaches Google for an unknown account");
    s.as("test-google-subject-A");
    await s.connected();
    assert.equal((await proof(s)).account, undefined, "after one reconnect the account is known");
    assert.equal((await s.call("/api/student/workspace/proof/gmail-read", tokenA, post({ threadId: "t1" }))).status, 200);
  } finally { s.close(); }
});

test("red: receipts recorded before accounts were known belong to no account and are never shown as this one's", async () => {
  const db = nodeSqlitePort();
  try {
    // The table as the constructor before U133 made it, with one receipt in it.
    db.sql.run(`CREATE TABLE workspace_proof_receipts (
      tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, operation TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('real', 'synthetic')), recorded_at INTEGER NOT NULL,
      remote_id TEXT NOT NULL)`);
    db.sql.run(`INSERT INTO workspace_proof_receipts VALUES ('t', 'u', 'gmailRead', 'synthetic', 1, 'legacy-thread')`);
    const env = { LMS_BOT_MASTER_KEY: Buffer.alloc(32, 3).toString("base64") };
    for (let i = 0; i < 2; i++) { // the column is added once; a second construction leaves the table as it is
      const authority = new WorkspaceAuthority(db.sql, env, async () => {});
      assert.deepEqual((await authority.workspaceRecord("t", "u")).receipts, []);
    }
    assert.deepEqual(db.sql.rows("SELECT remote_id, account_key FROM workspace_proof_receipts")
      .map(r => [r.remote_id, r.account_key]), [["legacy-thread", null]], "the legacy row is kept, with no account");
  } finally { db.close(); }
});
