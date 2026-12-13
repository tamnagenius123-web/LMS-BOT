import assert from "node:assert/strict";
import test from "node:test";
import { ROUTES, type ModelPort, type ModelRequest, type ModelResult } from "../packages/contracts/src/model.js";
import type { StudentCollectionAuthority } from "../packages/contracts/src/student-collection.js";
import { BAZE_CREDITS_URL } from "../packages/providers/src/baze-credits.js";
import { BAZE_CHAT_URL } from "../packages/providers/src/baze.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { TaskTelemetry, type TaskRunInput } from "../packages/vault/src/task-telemetry.js";
import { DomainPaidFunding } from "../workers/gateway/src/durable/domain-paid-funding.js";
import { UserSecretAuthority } from "../workers/gateway/src/durable/user-secret.js";
import { runStudyDraftsAfterCollection } from "../workers/gateway/src/collection-study-drafts.js";
import { studyService } from "../workers/study/src/index.js";
import { studyCostSummary } from "../workers/study/src/study-cost.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";
import { unwrapped } from "./secret-rpc.js";

// MR05 → TF01: a rated study run shows what it cost. The settled BK04 receipt stays inside the secret DO;
// only the derived observation (route, settled USD, native credits, tokens) crosses. No live paid call.
const owner = "app:" + "8".repeat(32);
const env = { LMS_BOT_MASTER_KEY: Buffer.alloc(32, 4).toString("base64") };
const STUDENT_KEY = "synthetic-own-key-cost-01";

function baze(t: test.TestContext) {
  const db = nodeSqlitePort(); t.after(db.close);
  const http: typeof fetch = async (input, init) => {
    const url = String(input), body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : null;
    if (url === BAZE_CREDITS_URL) return Response.json({ object: "credit_balance",
      monthly_allocated: { quota: 10000, used: 15, remaining: 9985, renewal_date: "2027-01-01T00:00:00+09:00" }, total: { quota: 10000, used: 15, remaining: 9985 } });
    if (url !== BAZE_CHAT_URL) return new Response("{}", { status: 404 });
    return Response.json({ id: "fixture-chatcmpl", object: "chat.completion", model: body!.model, metadata: null, moderation: null,
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "{}" } }],
      usage: { prompt_tokens: 55, completion_tokens: 573, completion_tokens_details: { reasoning_tokens: 89 } } });
  };
  const secret = new UserSecretAuthority(db.sql, env, async t => t === owner, http);
  const funding = () => new DomainPaidFunding(db.sql, env, owner, () => true, async () => true, http);
  return { db, secret, funding };
}
const request = (over: Partial<ModelRequest> = {}): ModelRequest => ({ tenantId: owner, requestId: "study-cost-1",
  task: "study-outline", effort: ROUTES["study-outline"], instructions: "Outline.", input: "{}", maxOutputTokens: 900, ...over });

test("a study model call over the student's BAZE gateway carries the settled route and credits from its BK04 receipt", async t => {
  const f = baze(t);
  await f.secret.studentAiKeyConnect(owner, owner, STUDENT_KEY);
  const result = await f.funding().generate("study-page-builder.build", request());
  const [receipt] = f.db.sql.rows("SELECT accounted_usd, native_amount, native_unit, status FROM paid_receipts");
  assert.equal(receipt!.status, "settled");
  assert.deepEqual(result.settled, { route: "ssu-baze", settledUSD: Number(receipt!.accounted_usd),
    native: { amount: Number(receipt!.native_amount), unit: String(receipt!.native_unit) }, inputTokens: 55, outputTokens: 573 });
  const crossing = JSON.stringify(result.settled);
  for (const secret of [STUDENT_KEY, "student-ssu-baze", "fixture-chatcmpl"]) assert.ok(!crossing.includes(secret), "no key material or account ids");
});

const call = (settled: ModelResult["settled"] | undefined) => ({ task: "study-unit" as const, effort: "medium", accountedUSD: 0.5, ...(settled ? { settled } : {}) });
const ssu = (usd: number) => ({ route: "ssu-baze" as const, settledUSD: usd, native: { amount: usd * 1000, unit: "credits" }, inputTokens: 1, outputTokens: 2 });

test("the study cost summary shows route and settled cost, 유료 호출 없음 without a paid call, and 모름 (never zero) for a missing receipt", () => {
  assert.deepEqual(studyCostSummary({ model: "m", calls: [call(ssu(0.01)), call(ssu(0.02))], accountedUSD: 1 }),
    { route: "ssu-baze", routeNote: null, model: "m", accountedUSD: 0.03, costNote: null });
  assert.deepEqual(studyCostSummary({ model: "", calls: [], accountedUSD: 0 }),
    { route: null, routeNote: "유료 호출 없음", model: null, accountedUSD: 0, costNote: "유료 호출 없음" });
  assert.deepEqual(studyCostSummary({ model: "m", calls: [call(ssu(0.01)), call(undefined)], accountedUSD: 1 }),
    { route: "ssu-baze", routeNote: null, model: "m", accountedUSD: null, costNote: "모름" });
  assert.deepEqual(studyCostSummary({ model: "m", calls: [call(undefined)], accountedUSD: 0.5 }),
    { route: null, routeNote: "모름", model: "m", accountedUSD: null, costNote: "모름" });
});

test("TF01 keeps an unknown cost unknown in the run history and out of the settled sum", () => {
  const db = nodeSqlitePort();
  try {
    const telemetry = new TaskTelemetry(db.sql);
    const base = { taskType: "study-page", outcome: "success" as const, failureCause: null, route: "ssu-baze", model: "m", durationMs: 1, day: "2026-12-13" };
    telemetry.record("u", { ...base, attemptId: "a", settledUSD: 0.02 });
    telemetry.record("u", { ...base, attemptId: "b", settledUSD: null });
    assert.equal(telemetry.record("u", { ...base, attemptId: "b", settledUSD: null }), "already-recorded");
    assert.deepEqual(telemetry.history("u").map(r => r.settledUSD), [0.02, null]);
    const rollup = telemetry.dailyRollup("u", "2026-12-13");
    assert.equal(rollup.settledUSD, 0.02);
    assert.equal(rollup.unknownCost, 1);
  } finally { db.close(); }
});

const studyModel = (settled: boolean): ModelPort => ({ async generate(request) {
  const payload = JSON.parse(request.input);
  let value: unknown = { title: "Study draft", overview: "Summary" };
  if (request.task === "study-outline") value = { units: [{ unitId: "one", header: "Evidence",
    memberArtifactIds: payload.members.map((m: { artifactId: string }) => m.artifactId), expectedSelfTest: 0, expectedCheckpoints: 0 }] };
  if (request.task === "study-unit") {
    const source = payload.sources[0];
    value = { cue: "Review", blocks: [{ kind: "body", text: "Review the reading", locator: source.locator,
      evidence: { artifactId: source.artifactId, revisionId: source.revisionId, anchor: { kind: "body" } } }],
      summary: "Summary", readCheck: "Ready?", selfTest: [], checkpoints: [], markers: [] };
  }
  return { provider: "ssu-baze", model: "deepseek-v4.1-flash", effort: request.effort, text: JSON.stringify(value),
    receipt: { providerRequestId: "p", inputTokens: 1, outputTokens: 1, accountedUSD: 0.9, accounting: "conservative-upper-bound" },
    ...(settled ? { settled: ssu(0.01) } : {}) };
} });

test("a collection round records the settled route and cost on the TF01 run, or an unknown cost when a receipt is missing", async t => {
  for (const settled of [true, false]) {
    const f = studentCollectionFixture(); t.after(f.close);
    const cookie = await f.connect(), o = await f.owner(cookie);
    const receipt = (await (await f.request("/api/student/collect", cookie, {})).json()).collection.result;
    const runs: TaskRunInput[] = [];
    await runStudyDraftsAfterCollection({ owner: o, receipt, bucket: f.env.VAULT!, ready: async () => true, authorize: async () => {},
      study: { fetch: (r: Request) => studyService.fetch(r, { VAULT: f.env.VAULT, MODEL: studyModel(settled) }) },
      authority: { ...o, generation: 1, sessionDigest: "a".repeat(64) } as StudentCollectionAuthority,
      overview: { readOverview: async () => ({ ...o, ...await (await f.request("/api/student/overview", cookie)).json() }) },
      recordRun: async run => { runs.push(run); } });
    assert.ok(runs.length > 0);
    for (const run of runs) {
      assert.equal(run.outcome, "success");
      if (settled) { assert.equal(run.route, "ssu-baze"); assert.ok(run.settledUSD !== null && Math.abs(run.settledUSD - 0.03) < 1e-9); }
      else { assert.equal(run.route, null); assert.equal(run.settledUSD, null, "a missing receipt is unknown, never zero"); }
    }
  }
});

test("a student proposal call over the BAZE gateway also carries its settled cost; no receipt crosses", async t => {
  const f = baze(t);
  await f.secret.studentAiKeyConnect(owner, owner, STUDENT_KEY);
  const result = await unwrapped(f.secret.generateStudentProposal(owner, owner,
    request({ requestId: "proposal-cost-1", task: "summary-notes", effort: ROUTES["summary-notes"] })));
  const [receipt] = f.db.sql.rows("SELECT accounted_usd, native_amount FROM paid_receipts");
  assert.equal(result.settled?.route, "ssu-baze");
  assert.equal(result.settled?.settledUSD, Number(receipt!.accounted_usd));
  assert.equal(result.settled?.native?.amount, Number(receipt!.native_amount));
  assert.ok(!JSON.stringify(result.settled).includes(STUDENT_KEY));
});
