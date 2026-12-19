import assert from "node:assert/strict";
import test from "node:test";
import type { ModelRequest } from "../packages/contracts/src/model.js";
import { MODEL_CATALOG } from "../packages/contracts/src/model-routing.js";
import { bazePlanOptions, parseStudentModelPlan } from "../packages/contracts/src/student-model-plan.js";
import { BAZE_CREDITS_URL } from "../packages/providers/src/baze-credits.js";
import { BAZE_MODELS_URL } from "../packages/providers/src/baze-models.js";
import { BAZE_CHAT_URL } from "../packages/providers/src/baze.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { UserSecretAuthority } from "../workers/gateway/src/durable/user-secret.js";
import { unwrapped } from "./secret-rpc.js";

// Owner 2026-12-19: the SSU gateway pins neither the model nor the
// reasoning level; the student chooses both per task tier, from the
// models their own key's /models list grants, and the choice is what
// the request carries.
const owner = "app:" + "8".repeat(32);
const env = { LMS_BOT_MASTER_KEY: Buffer.alloc(32, 5).toString("base64") };
const KEY = "synthetic-plan-key-0001";

function fixture(t: test.TestContext, granted: string[] | null) {
  const db = nodeSqlitePort(); t.after(db.close);
  const chats: Record<string, unknown>[] = [];
  const http: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url === BAZE_CREDITS_URL) return Response.json({ total: { quota: 10000, remaining: 9000 } });
    if (url === BAZE_MODELS_URL) return granted ? Response.json({ object: "list", data: granted.map(id => ({ id, object: "model", type: "llm" })) })
      : new Response("{}", { status: 503 });
    if (url !== BAZE_CHAT_URL) return new Response("{}", { status: 404 });
    const body = JSON.parse(String(init!.body)) as Record<string, unknown>;
    chats.push(body);
    return Response.json({ id: "plan-chatcmpl", object: "chat.completion", model: body.model,
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "draft" } }],
      usage: { prompt_tokens: 40, completion_tokens: 80 } });
  };
  const secret = new UserSecretAuthority(db.sql, env, async t => t === owner, http);
  return { secret, chats };
}
const request = (over: Partial<ModelRequest>): ModelRequest => ({ tenantId: owner, requestId: "plan-1",
  task: "summary-notes", effort: "medium", instructions: "Summarize.", input: "lecture", maxOutputTokens: 600, ...over });

test("the plan starts at the owner pin and offers only priced models the key's own list grants", async t => {
  const f = fixture(t, ["claude-sonnet-5-5", "gpt-6-luna", "grok-4.7", "deepseek-v4.1-flash", "glm-5.3-flash", "not-in-catalog"]);
  await f.secret.studentAiKeyConnect(owner, owner, KEY);
  const view = await f.secret.studentModelPlanView(owner, owner);
  assert.equal(view.source, "default");
  assert.equal(view.availability, "key");
  assert.deepEqual(view.plan.low, { modelId: "glm-5.3-flash", reasoning: "high" });
  assert.deepEqual(view.options.map(o => o.modelId), ["claude-sonnet-5-5", "deepseek-v4.1-flash", "glm-5.3-flash", "gpt-6-luna", "grok-4.7"]);
  assert.equal(view.options.find(o => o.modelId === "grok-4.7")!.reasoning, false);
  assert.ok(view.tasks.medium.includes("form-draft") && view.tasks.high.includes("study-outline") && view.tasks.low.includes("daily-chat"));
});

test("a chosen model and reasoning level are what the gateway request carries", async t => {
  const f = fixture(t, ["claude-sonnet-5-5", "gpt-6-luna", "grok-4.7", "deepseek-v4.1-flash"]);
  await f.secret.studentAiKeyConnect(owner, owner, KEY);
  const saved = await f.secret.studentModelPlanSet(owner, owner, {
    low: { modelId: "grok-4.7", reasoning: null },
    medium: { modelId: "gpt-6-luna", reasoning: "low" },
    high: { modelId: "claude-sonnet-5-5", reasoning: "medium" },
  });
  assert.equal(saved!.source, "student");
  const medium = await unwrapped(f.secret.generateStudentProposal(owner, owner, request({})));
  assert.equal(medium.model, "gpt-6-luna");
  assert.equal(f.chats[0]!.reasoning_effort, "low");
  const view = await f.secret.studentAiKeyView(owner, owner);
  assert.deepEqual(view.status === "connected" && view.models, ["claude-sonnet-5-5", "gpt-6-luna", "grok-4.7"]);
});

test("a plan the key cannot use is refused and the stored plan stays", async t => {
  const f = fixture(t, ["gpt-6-luna", "deepseek-v4.1-flash", "glm-5.3-flash"]);
  await f.secret.studentAiKeyConnect(owner, owner, KEY);
  const pin = { low: { modelId: "glm-5.3-flash", reasoning: "high" }, medium: { modelId: "deepseek-v4.1-flash", reasoning: "high" } };
  for (const bad of [
    { ...pin, high: { modelId: "claude-opus-5-5", reasoning: "high" } }, // priced, but not granted to this key
    { ...pin, high: { modelId: "gpt-6-luna", reasoning: "max" } },
    { ...pin, high: { modelId: "gpt-6-luna", reasoning: null } }, // gpt-6-luna takes a level
    { ...pin, high: { modelId: "gpt-6-luna", reasoning: "low", extra: 1 } },
    pin, // a tier missing
  ]) assert.equal(await f.secret.studentModelPlanSet(owner, owner, bad), null);
  assert.equal((await f.secret.studentModelPlanView(owner, owner)).source, "default");
});

test("a model without reasoning control is sent without reasoning_effort; an unread list falls back to the catalog", async t => {
  const f = fixture(t, null);
  await f.secret.studentAiKeyConnect(owner, owner, KEY);
  const view = await f.secret.studentModelPlanView(owner, owner);
  assert.equal(view.availability, "catalog");
  assert.deepEqual(view.options, bazePlanOptions(MODEL_CATALOG, null));
  assert.ok(await f.secret.studentModelPlanSet(owner, owner, {
    low: { modelId: "glm-5.3-flash", reasoning: "high" }, medium: { modelId: "grok-4.7", reasoning: null },
    high: { modelId: "deepseek-v4.1-flash", reasoning: "high" } }));
  await unwrapped(f.secret.generateStudentProposal(owner, owner, request({ requestId: "plan-2" })));
  assert.equal(f.chats[0]!.model, "grok-4.7");
  assert.equal(Object.hasOwn(f.chats[0]!, "reasoning_effort"), false);
  assert.equal(parseStudentModelPlan({ low: null, medium: null, high: null }, view.options), null);
});
