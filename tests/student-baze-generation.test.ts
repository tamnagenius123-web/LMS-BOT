import assert from "node:assert/strict";
import test from "node:test";
import { ModelFault, type ModelRequest } from "../packages/contracts/src/model.js";
import { BAZE_CREDITS_URL } from "../packages/providers/src/baze-credits.js";
import { BAZE_CHAT_URL } from "../packages/providers/src/baze.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { readPaidUsage } from "../packages/vault/src/paid-counter.js";
import { DomainPaidFunding } from "../workers/gateway/src/durable/domain-paid-funding.js";
import { billingDay } from "../workers/gateway/src/durable/student-payer-binding.js";
import { UserSecretAuthority } from "../workers/gateway/src/durable/user-secret.js";
import { unwrapped } from "./secret-rpc.js";

// BK11 — generation paid by the student's OWN gateway key. No operator
// policy or grant is registered in any test here. The fake gateway
// answers in the measured response shapes (no billing block).
const owner = "app:" + "7".repeat(32);
const env = { LMS_BOT_MASTER_KEY: Buffer.alloc(32, 3).toString("base64") };
const STUDENT_KEY = "synthetic-own-key-0001";

function fixture(t: test.TestContext) {
  const db = nodeSqlitePort(); t.after(db.close);
  const calls: { url: string; authorization: string | null; body: Record<string, unknown> | null }[] = [];
  let chatStatus = 200;
  const http: typeof fetch = async (input, init) => {
    const url = String(input), authorization = new Headers(init?.headers).get("authorization");
    const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : null;
    calls.push({ url, authorization, body });
    if (url === BAZE_CREDITS_URL) return Response.json({ object: "credit_balance",
      monthly_allocated: { quota: 10000, used: 15, remaining: 9985, renewal_date: "2027-01-01T00:00:00+09:00" },
      total: { quota: 10000, used: 15, remaining: 9985 } });
    if (url !== BAZE_CHAT_URL) return new Response("{}", { status: 404 });
    if (chatStatus !== 200) return Response.json({ error: { message: "fixture" } }, { status: chatStatus });
    return Response.json({ id: "fixture-chatcmpl", object: "chat.completion", model: body!.model, metadata: null, moderation: null,
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "fixture draft" } }],
      usage: { prompt_tokens: 55, completion_tokens: 573, completion_tokens_details: { reasoning_tokens: 89 } } });
  };
  const secret = new UserSecretAuthority(db.sql, env, async t => t === owner, http);
  const funding = () => new DomainPaidFunding(db.sql, env, owner, () => true, async () => true, http);
  return { db, calls, secret, funding, http, setChatStatus(s: number) { chatStatus = s; } };
}
const request = (over: Partial<ModelRequest> = {}): ModelRequest => ({ tenantId: owner, requestId: "own-key-1",
  task: "summary-notes", effort: "medium", instructions: "Summarize.", input: "fixture lecture", maxOutputTokens: 900, ...over });
const chats = (f: ReturnType<typeof fixture>) => f.calls.filter(c => c.url === BAZE_CHAT_URL);

test("a student proposal is generated on the student's own key with no operator policy, settled in credits", async t => {
  const f = fixture(t);
  assert.equal(await f.secret.studentProposalReady(owner, owner), false); // no key, no policy
  await f.secret.studentAiKeyConnect(owner, owner, STUDENT_KEY);
  assert.equal(await f.secret.studentProposalReady(owner, owner), true);
  const result = await unwrapped(f.secret.generateStudentProposal(owner, owner, request()));
  assert.equal(result.provider, "ssu-baze");
  assert.equal(result.model, "deepseek-v4.1-flash");
  const [chat] = chats(f);
  assert.equal(chat!.authorization, `Bearer ${STUDENT_KEY}`); // the student's own key, nobody else's
  assert.equal(chat!.body!.reasoning_effort, "high");
  assert.equal(chat!.body!.max_tokens, 900 + 4096);
  const receipts = f.db.sql.rows("SELECT route,status,connection_id,native_amount FROM paid_receipts");
  assert.deepEqual(receipts.map(r => ({ ...r })),
    [{ route: "generation", status: "settled", connection_id: "student-ssu-baze", native_amount: 5.7041 }]);
  // The BK04 per-user daily ceiling is the counter's unchanged default (no explicit cap written), reported as such (BK04.1).
  const usage = readPaidUsage(f.db.sql, owner, billingDay.format(Date.now()));
  assert.deepEqual([usage.capUSD, usage.capSource, usage.capReached], [5, "default", false]);
});

test("domain model actions run on the student's own key; disconnecting it stops them", async t => {
  const f = fixture(t);
  assert.equal(await f.funding().ready("notice-digest.classify"), false);
  await f.secret.studentAiKeyConnect(owner, owner, STUDENT_KEY);
  assert.equal(await f.funding().ready("notice-digest.classify"), true);
  assert.equal(await f.funding().ready("media-transcribe.transcribe"), false); // speech is not on the gateway key
  const result = await f.funding().generate("notice-digest.classify",
    request({ requestId: "own-key-2", task: "notice-extract", effort: "medium" }));
  assert.equal(result.model, "deepseek-v4.1-flash");
  assert.equal(chats(f).length, 1);
  await f.secret.studentAiKeyDisconnect(owner, owner);
  assert.equal(await f.funding().ready("notice-digest.classify"), false);
  await assert.rejects(f.funding().generate("notice-digest.classify",
    request({ requestId: "own-key-3", task: "notice-extract" })), (e: unknown) => e instanceof ModelFault && e.code === "budget_wait");
  assert.equal(chats(f).length, 1);
});

test("the student's exhausted credits and revoked key refuse honestly with no other route", async t => {
  const f = fixture(t);
  await f.secret.studentAiKeyConnect(owner, owner, STUDENT_KEY);
  for (const [status, code] of [[402, "budget_wait"], [401, "reauth_required"]] as const) {
    f.setChatStatus(status);
    await assert.rejects(unwrapped(f.secret.generateStudentProposal(owner, owner, request({ requestId: `refuse-${status}` }))),
      (e: unknown) => e instanceof ModelFault && e.code === code);
  }
  assert.ok(f.calls.every(c => c.url === BAZE_CREDITS_URL || c.url === BAZE_CHAT_URL)); // never Terra or another route
  const charges = f.db.sql.rows("SELECT accounted_usd FROM paid_receipts").map(r => Number(r.accounted_usd));
  assert.deepEqual(charges, [0, 0]);
});

test("a closed student connection fences generation on the own key before any dispatch", async t => {
  const f = fixture(t);
  await f.secret.studentAiKeyConnect(owner, owner, STUDENT_KEY);
  const closed = new DomainPaidFunding(f.db.sql, env, owner, () => false, async () => true, f.http);
  assert.equal(await closed.ready("notice-digest.classify"), false);
  await assert.rejects(closed.generate("notice-digest.classify", request({ requestId: "fenced", task: "notice-extract" })));
  assert.equal(chats(f).length, 0);
});
