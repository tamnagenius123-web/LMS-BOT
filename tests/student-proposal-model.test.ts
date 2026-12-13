import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { ModelRequest } from "../packages/contracts/src/model.js";
import { ConnectionService } from "../packages/providers/src/connection-service.js";
import { TERRA_MODEL, TERRA_PRICING } from "../packages/providers/src/terra.js";
import { masterKeyFromEnv } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { registerStudentProposalPolicy } from "../workers/gateway/src/durable/student-proposal-model.js";
import { UserSecretAuthority } from "../workers/gateway/src/durable/user-secret.js";
import { unwrapped } from "./secret-rpc.js";

function fixture(t: TestContext) {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  const owner = "app:" + "c".repeat(32), other = "app:" + "d".repeat(32);
  const env = { LMS_BOT_MASTER_KEY: Buffer.alloc(32, 1).toString("base64") };
  const keys = new ProviderCredentialVault(sql, masterKeyFromEnv(env, "LMS_BOT_MASTER_KEY", "v1"));
  const routes = new ConnectionService(sql, { credentials: keys, checks: { async check() { return null; } } });
  const ref = { tenantId: owner, userId: owner, connectionId: "fixture" };
  keys.store(ref, { kind: "openai-api-key", apiKey: "synthetic-owner-key" });
  routes.registerConnection({ ...ref, provider: "openai", credentialKind: "api-key", secretRef: "fixture",
    credentialVersion: 1, status: "active", routeRevision: 0, pricingRevision: "fixture-rates", capabilityObservations: {} });
  assert.equal(routes.switchRoute(owner, owner, "generation", ref.connectionId).status, "switched");
  const policy = { capUSD: 0.25, generationUSD: 0.05, connectionId: ref.connectionId, credentialVersion: 1,
    routeRevision: 1, model: TERRA_MODEL, priceRevision: "fixture-rates", inputUpperPerMillion: TERRA_PRICING.inputUpperPerMillion,
    outputPerMillion: TERRA_PRICING.outputPerMillion, startsAtMs: Date.now() - 60_000, endsAtMs: Date.now() + 60_000 } as const;
  let sends = 0, counts = 0;
  const hooks = { afterCount() {}, async paid(): Promise<Response> {
    return Response.json({ id: "fixture-response", model: TERRA_MODEL, status: "completed", usage: { input_tokens: 10, output_tokens: 4 },
      output: [{ type: "message", content: [{ type: "output_text", text: "synthetic proposal" }] }] });
  } };
  const secret = new UserSecretAuthority(sql, env, async tenant => tenant === owner, async url => {
    if (String(url).endsWith("/input_tokens")) { counts++; hooks.afterCount(); return Response.json({ input_tokens: 10 }); }
    assert.equal(String(url), "https://api.openai.com/v1/responses");
    assert.deepEqual(sql.rows("SELECT tenant,route,status FROM paid_receipts ORDER BY created_at DESC LIMIT 1").map(row => ({ ...row })),
      [{ tenant: owner, route: "generation", status: "reserved" }]);
    sends++; return hooks.paid();
  });
  const request: ModelRequest = { tenantId: owner, requestId: "job/summary-0", task: "summary-notes", effort: "medium",
    input: "synthetic lesson", instructions: "Summarize", maxOutputTokens: 30 };
  const run = () => unwrapped(secret.generateStudentProposal(owner, owner, request));
  return { owner, other, secret, keys, ref, sql, policy, hooks, request, run, calls: () => [counts, sends] };
}

test("only explicit current app funding opens generation and the shared owner ledger admits the paid stage once", async t => {
  const f = fixture(t);
  await assert.rejects(f.run());
  registerStudentProposalPolicy(f.sql, f.owner, f.policy);
  await assert.rejects(unwrapped(f.secret.generateStudentProposal(f.owner, f.other, f.request)));
  await assert.rejects(unwrapped(f.secret.generateStudentProposal(f.other, f.other, f.request)));
  await assert.rejects(unwrapped(f.secret.generateStudentProposal(f.owner, f.owner, { ...f.request, task: "daily-chat" })));
  registerStudentProposalPolicy(f.sql, f.owner, { ...f.policy, priceRevision: "other" });
  await assert.rejects(f.run());
  registerStudentProposalPolicy(f.sql, f.owner, { ...f.policy, startsAtMs: 0, endsAtMs: 1 });
  await assert.rejects(f.run());
  assert.deepEqual(f.calls(), [0, 0]);
  registerStudentProposalPolicy(f.sql, f.owner, f.policy);
  const result = await f.run();
  assert.equal(result.text, "synthetic proposal");
  await assert.rejects(f.run());
  assert.equal(f.calls()[1], 1);
  const [receipt] = new SqlitePaidCounter(f.sql, f.owner, () => "unused").receipts();
  assert.equal(receipt!.status, "settled");
  assert.equal(receipt!.accountedUSD, result.receipt.accountedUSD);
  assert.equal(receipt!.route, "generation");
  registerStudentProposalPolicy(f.sql, f.owner, { ...f.policy, generationUSD: 0.000001 });
  await assert.rejects(unwrapped(f.secret.generateStudentProposal(f.owner, f.owner, { ...f.request, requestId: "job-2" })));
  assert.equal(f.calls()[1], 1);
});

test("selection or credential withdrawal after counting prevents the billed request", async t => {
  const f = fixture(t);
  registerStudentProposalPolicy(f.sql, f.owner, f.policy);
  f.hooks.afterCount = () => f.keys.revoke(f.ref);
  await assert.rejects(f.run());
  assert.deepEqual(f.calls(), [1, 0]);
});

test("assignment drafting requires a separate opt-in, fixes the task, and charges the existing generation partition once", async t => {
  const f = fixture(t);
  const task = { ...f.request, requestId: "assignment-1", task: "form-draft" as const };
  const draft = () => unwrapped(f.secret.generateAssignmentDraft(f.owner, f.owner, task));
  registerStudentProposalPolicy(f.sql, f.owner, f.policy);
  assert.equal(await f.secret.studentProposalReady(f.owner, f.owner), true);
  assert.equal(await f.secret.assignmentDraftReady(f.owner, f.owner), false);
  await assert.rejects(draft());
  assert.deepEqual(f.calls(), [0, 0]);
  registerStudentProposalPolicy(f.sql, f.owner, { ...f.policy, assignmentDrafts: true, generationUSD: 0.0002 });
  assert.equal(await f.secret.assignmentDraftReady(f.owner, f.owner), true);
  await assert.rejects(f.secret.assignmentDraftReady(f.owner, f.other));
  await assert.rejects(unwrapped(f.secret.generateAssignmentDraft(f.owner, f.owner, f.request)));
  await assert.rejects(unwrapped(f.secret.generateStudentProposal(f.owner, f.owner, task)));
  assert.deepEqual(f.calls(), [0, 0]);
  const result = await draft();
  await assert.rejects(draft());
  await assert.rejects(f.run()); // Request bound plus the draft's settled charge exceeds the common generation partition.
  assert.equal(f.calls()[1], 1);
  const receipts = new SqlitePaidCounter(f.sql, f.owner, () => "unused").receipts();
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0]!.route, "generation");
  assert.equal(receipts[0]!.accountedUSD, result.receipt.accountedUSD);
});

test("withdrawing assignment-only consent during token counting leaves the provider unsent and the hold at zero", async t => {
  const f = fixture(t);
  registerStudentProposalPolicy(f.sql, f.owner, { ...f.policy, assignmentDrafts: true });
  f.hooks.afterCount = () => registerStudentProposalPolicy(f.sql, f.owner, { ...f.policy, assignmentDrafts: false });
  await assert.rejects(unwrapped(f.secret.generateAssignmentDraft(f.owner, f.owner, { ...f.request, task: "form-draft" })));
  assert.deepEqual(f.calls(), [1, 0]);
  const receipts = new SqlitePaidCounter(f.sql, f.owner, () => "unused").receipts();
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0]!.status, "settled");
  assert.equal(receipts[0]!.accountedUSD, 0);
  assert.equal(await f.secret.assignmentDraftReady(f.owner, f.owner), false);
  assert.equal(await f.secret.studentProposalReady(f.owner, f.owner), true);
});

test("a definite rate limit followed by policy withdrawal settles at zero without another send", async t => {
  const f = fixture(t);
  registerStudentProposalPolicy(f.sql, f.owner, f.policy);
  f.hooks.paid = async () => {
    f.sql.run("DELETE FROM student_proposal_policy WHERE owner=?", f.owner);
    return new Response(null, { status: 429 });
  };
  await assert.rejects(f.run());
  assert.deepEqual(f.calls(), [1, 1]);
  const [receipt] = new SqlitePaidCounter(f.sql, f.owner, () => "unused").receipts();
  assert.equal(receipt!.status, "settled");
  assert.equal(receipt!.accountedUSD, 0);
});
