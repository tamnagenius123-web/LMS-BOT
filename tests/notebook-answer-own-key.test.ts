import assert from "node:assert/strict";
import test from "node:test";
import { ModelFault, type ModelRequest } from "../packages/contracts/src/model.js";
import { unwrapDomainReply } from "../packages/contracts/src/domain-paid.js";
import { BAZE_CREDITS_URL } from "../packages/providers/src/baze-credits.js";
import { BAZE_CHAT_URL } from "../packages/providers/src/baze.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { UserSecretAuthority } from "../workers/gateway/src/durable/user-secret.js";
import { notebookAnswerModel } from "../workers/gateway/src/student-notebooks.js";

// MY07.3 production wiring: notebook answers are generated on the student's OWN SSU gateway key (BK11 BYOK) through
// the Secret DO. The fake gateway answers in the measured response shape; no live paid call is made.
const owner = "app:" + "8".repeat(32);
const env = { LMS_BOT_MASTER_KEY: Buffer.alloc(32, 5).toString("base64") };
const STUDENT_KEY = "synthetic-notebook-key-0001";
const ANSWER = JSON.stringify({ sentences: [{ text: "기말고사는 목요일이에요.", citations: [{ passage: "P1", quote: "기말고사는 목요일입니다." }] }] });

function fixture(t: test.TestContext) {
  const db = nodeSqlitePort(); t.after(db.close);
  const chats: Record<string, unknown>[] = [];
  let status = 200;
  const http: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url === BAZE_CREDITS_URL) return Response.json({ object: "credit_balance",
      monthly_allocated: { quota: 10000, used: 0, remaining: 10000, renewal_date: "2027-01-01T00:00:00+09:00" },
      total: { quota: 10000, used: 0, remaining: 10000 } });
    if (url !== BAZE_CHAT_URL) return new Response("{}", { status: 404 });
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    chats.push(body);
    if (status !== 200) return Response.json({ error: { message: "fixture" } }, { status });
    return Response.json({ id: "fixture", object: "chat.completion", model: body.model, metadata: null, moderation: null,
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: ANSWER } }],
      usage: { prompt_tokens: 120, completion_tokens: 300, completion_tokens_details: { reasoning_tokens: 80 } } });
  };
  const secret = new UserSecretAuthority(db.sql, env, async t => t === owner, http);
  const namespace = { idFromName: (name: string) => ({ toString: () => name }), get: () => secret };
  return { secret, namespace, chats, setStatus: (s: number) => { status = s; } };
}
const request = (over: Partial<ModelRequest> = {}): ModelRequest => ({ tenantId: owner, requestId: "nb-1", task: "notebook-answer",
  effort: "medium", instructions: "Answer from passages.", input: "{}", maxOutputTokens: 900, ...over });

test("the Secret DO generates notebook answers only on the student's own key and only for the notebook task", async t => {
  const f = fixture(t);
  assert.equal(await f.secret.notebookAnswerReady(owner, owner), false, "no own key: no route");
  assert.deepEqual(await f.secret.generateNotebookAnswer(owner, owner, request()), { ok: false, code: "budget_wait" });
  assert.equal(f.chats.length, 0);
  await f.secret.studentAiKeyConnect(owner, owner, STUDENT_KEY);
  assert.equal(await f.secret.notebookAnswerReady(owner, owner), true);
  const reply = await f.secret.generateNotebookAnswer(owner, owner, request());
  assert.ok(reply.ok);
  assert.equal(reply.value.provider, "ssu-baze");
  assert.equal(reply.value.text, ANSWER);
  assert.equal(f.chats[0]!.reasoning_effort, "high");
  assert.equal(f.chats[0]!.max_tokens, 900 + 4096, "BK11 reasoning headroom on top of the answer budget");
  // Another task cannot ride the notebook route.
  assert.deepEqual(await f.secret.generateNotebookAnswer(owner, owner, request({ requestId: "nb-2", task: "summary-notes" })),
    { ok: false, code: "invalid_input" });
  // BK11.1: 402 / 429 cross the reply as their typed reasons; unwrapped they are still budget_wait, so the notebook's
  // verified-passages fallback is unchanged.
  for (const [status, code, fault] of [[402, "credits_exhausted", "budget_wait"], [429, "rate_limited", "budget_wait"],
    [401, "reauth_required", "reauth_required"]] as const) {
    f.setStatus(status);
    const refused = await f.secret.generateNotebookAnswer(owner, owner, request({ requestId: "nb-" + status }));
    assert.deepEqual(refused, { ok: false, code });
    assert.throws(() => unwrapDomainReply(refused), (e: unknown) => e instanceof ModelFault && e.code === fault);
  }
});

test("the gateway answer model is null without an own key and carries refusals as model faults", async t => {
  const f = fixture(t);
  const resolve = notebookAnswerModel(f.namespace as never);
  assert.equal(await resolve({ tenantId: owner, userId: owner }), null);
  assert.equal(await notebookAnswerModel(undefined)({ tenantId: owner, userId: owner }), null);
  assert.equal(await resolve({ tenantId: "ssu", userId: "legacy" }), null, "only app tenants have a Secret DO payer");
  await f.secret.studentAiKeyConnect(owner, owner, STUDENT_KEY);
  const model = await resolve({ tenantId: owner, userId: owner });
  assert.ok(model);
  assert.equal((await model.generate(request({ requestId: "nb-gw" }))).text, ANSWER);
  f.setStatus(402);
  await assert.rejects(model.generate(request({ requestId: "nb-gw-402" })), { name: "Error", code: "budget_wait" });
});
