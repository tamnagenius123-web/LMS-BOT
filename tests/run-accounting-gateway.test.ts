import assert from "node:assert/strict";
import test from "node:test";
import { ModelFault, type ModelRequest } from "../packages/contracts/src/model.js";
import { BAZE_CREDITS_URL } from "../packages/providers/src/baze-credits.js";
import { BAZE_CHAT_URL } from "../packages/providers/src/baze.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { linkPaidRequests, paidReceiptRow } from "../packages/vault/src/paid-request-links.js";
import { parseRunHistory } from "../packages/vault/src/run-history.js";
import { hashValue } from "../packages/core/src/collection.js";
import { courseKeyOf, TimetableStore } from "../workers/collector/src/timetable.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import { billingDay } from "../workers/gateway/src/durable/student-payer-binding.js";
import { UserSecretAuthority } from "../workers/gateway/src/durable/user-secret.js";
import gateway from "../workers/gateway/src/index.js";
import { asRpc, unwrapped } from "./secret-rpc.js";
import { DETAIL_ORIGIN, sourceDetailFixture } from "./student-source-detail-fixture.js";

// TF01.2 wiring: the secret DO links every receipt a student generation opened to its request id, whatever the
// outcome; a recorded attempt carries the request ids it dispatched and its logical run; the run-history read asks
// the ledger about unsettled requests and appends the answer, so an unknown outcome reconciles once it is settled.

test("the secret ledger links a generation's receipt to its request id, settled or failed, and reports only derived states", async t => {
  const owner = "app:" + "7".repeat(32), env = { LMS_BOT_MASTER_KEY: Buffer.alloc(32, 3).toString("base64") };
  const db = nodeSqlitePort(); t.after(db.close);
  let chatStatus = 200;
  const http: typeof fetch = async (input, init) => {
    const url = String(input), body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : null;
    if (url === BAZE_CREDITS_URL) return Response.json({ object: "credit_balance",
      monthly_allocated: { quota: 10000, used: 15, remaining: 9985, renewal_date: "2027-01-01T00:00:00+09:00" }, total: { quota: 10000, used: 15, remaining: 9985 } });
    if (url !== BAZE_CHAT_URL) return new Response("{}", { status: 404 });
    if (chatStatus !== 200) return Response.json({ error: { message: "fixture" } }, { status: chatStatus });
    return Response.json({ id: "fixture-chatcmpl", object: "chat.completion", model: body!.model, metadata: null, moderation: null,
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "fixture draft" } }],
      usage: { prompt_tokens: 55, completion_tokens: 573, completion_tokens_details: { reasoning_tokens: 89 } } });
  };
  const secret = new UserSecretAuthority(db.sql, env, async x => x === owner, http);
  const request = (requestId: string): ModelRequest => ({ tenantId: owner, requestId, task: "summary-notes", effort: "medium",
    instructions: "Summarize.", input: "fixture lecture", maxOutputTokens: 900 });
  await unwrapped(secret.generateStudentProposal(owner, owner, request("refused-no-key"))).catch(() => undefined);
  assert.deepEqual(await secret.paidRequestStates(owner, owner, ["refused-no-key"]), [], "a refusal before any receipt links nothing");
  await secret.studentAiKeyConnect(owner, owner, "synthetic-own-key-0001");
  await unwrapped(secret.generateStudentProposal(owner, owner, request("ok-1")));
  chatStatus = 500;
  await unwrapped(secret.generateStudentProposal(owner, owner, request("fails-1"))).catch(() => undefined);
  const states = await secret.paidRequestStates(owner, owner, ["ok-1", "fails-1", "never-sent"]);
  // A 500 after dispatch leaves the counter's receipt unknown at its full bound: the request stays held, never settled.
  assert.deepEqual(states, [{ requestId: "ok-1", state: "settled", usd: 0.0057041 }, { requestId: "fails-1", state: "held", usd: 0.011023 }]);
  assert.ok(states.every(s => Object.keys(s).sort().join() === "requestId,state,usd"), "no reservation, connection or receipt leaves");
  await assert.rejects(secret.paidRequestStates("app:" + "8".repeat(32), owner, ["ok-1"]), "another tenant cannot ask");
});

test("an assignment draft whose outcome is unknown stays held in the run history until the ledger settles it", async t => {
  const term = "2099-1", courseCode = "SYN", section = "01", courseId = courseKeyOf(term, courseCode, section);
  const f = await sourceDetailFixture(courseId, "assignment"); t.after(f.close);
  const timetable = new TimetableStore(f.vault, { now: () => "2099-01-01T00:00:00Z", release: "fixture" });
  await timetable.sync({ ...f.owner, term, syncId: crypto.randomUUID(),
    capture: { sourceLocator: "fixture:course", records: [{ courseCode, section, title: "Synthetic", meetings: [] }] },
    mappings: [{ term, courseCode, section, service: "canvas", sourceId: "canvas/course" }] });
  f.env.STUDENT_OVERVIEW = timetableOverviewPort(timetable, term);
  const shard = await authorityName("secret", f.owner.tenantId);
  const secret = f.env.USER_SECRET!.get(f.env.USER_SECRET!.idFromName(shard));
  const ledger = f.authorities.secretStores.get(shard)?.sql ?? (await secret.usage(f.owner.tenantId, f.owner.userId, "2099-01-01"),
    f.authorities.secretStores.get(shard)!.sql);
  const counter = new SqlitePaidCounter(ledger, f.owner.tenantId, () => billingDay.format(Date.now()));
  t.mock.method(secret, "assignmentDraftReady", async () => true);
  // The ledger side of a paid call whose transport outcome is unknown: its receipt stays held at the full bound.
  t.mock.method(secret, "generateAssignmentDraft", asRpc(async (_t: string, _u: string, req: ModelRequest) => {
    const before = paidReceiptRow(ledger, f.owner.tenantId);
    await counter.run(0.05, async () => { throw new ModelFault("provider_failed", "transport outcome unknown"); }).catch(() => undefined);
    linkPaidRequests(ledger, f.owner.tenantId, req.requestId, before);
    throw new ModelFault("provider_failed", "transport outcome unknown");
  }));
  const intent = { courseId, assignment: { artifactId: f.source.artifactId, revisionId: f.source.revisionId } };
  assert.equal((await f.request("/api/student/assignment-drafts", { ...intent, requestId: "unknown-1" })).status, 503);
  const runtimeSql = f.authorities.state.sql;
  const [attempt] = runtimeSql.rows("SELECT attempt_id, logical_run FROM task_runs");
  const request = await hashValue([f.owner.userId, "unknown-1", null]);
  assert.deepEqual([attempt!.attempt_id, attempt!.logical_run],
    ["assignment-draft-attempt:" + request, "assignment-draft-request:" + request], "the attempt carries its logical run");
  assert.equal(runtimeSql.rows("SELECT 1 FROM task_run_requests").length, 1, "and the one request id it dispatched");
  const read = async () => {
    const response = await gateway.fetch(new Request(DETAIL_ORIGIN + "/api/student/runs", { headers: { cookie: f.cookie } }), f.env);
    assert.equal(response.status, 200);
    const text = await response.text();
    for (const correlator of ["assignment-draft-request:", "assignment-draft-attempt:", request]) assert.ok(!text.includes(correlator));
    return parseRunHistory(JSON.parse(text))!;
  };
  let view = await read();
  assert.deepEqual(view.runs[0]!.attempts.map(a => [a.failureCause, a.settledUSD, a.heldUSD]), [["provider_error", null, 0.05]]);
  assert.deepEqual([view.today.heldUSD, view.today.totalUSD, view.today.reconciliation], [0.05, 0.05, "reconciled"]);
  counter.settleReceipt(counter.receipts()[0]!.reservationId, 0.03);
  view = await read();
  assert.deepEqual(view.runs[0]!.attempts.map(a => [a.failureCause, a.settledUSD, a.heldUSD]), [["provider_error", 0.03, 0]]);
  assert.deepEqual([view.today.settledUSD, view.today.heldUSD, view.today.totalUSD, view.today.reconciliation], [0.03, 0, 0.03, "reconciled"]);
  await read();
  assert.deepEqual(runtimeSql.rows("SELECT state, usd FROM task_run_settlements ORDER BY rowid").map(r => [r.state, r.usd]),
    [["held", 0.05], ["settled", 0.03]], "repeated reads append nothing; the hold stays on record");
});
