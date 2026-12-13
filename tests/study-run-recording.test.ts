import assert from "node:assert/strict";
import test from "node:test";
import { ModelFault, type ModelPort } from "../packages/contracts/src/model.js";
import type { StudentCollectionAuthority } from "../packages/contracts/src/student-collection.js";
import type { TaskRunInput } from "../packages/vault/src/task-telemetry.js";
import { studyService } from "../workers/study/src/index.js";
import { runStudyDraftsAfterCollection } from "../workers/gateway/src/collection-study-drafts.js";
import { studentCollectionFixture } from "./student-collection-fixture.js";
import { studentCollectionAuthority } from "../workers/gateway/src/student-collection-authority.js";

// TF01 hook for TF02: each study build writes one run record under the build run id
// the draft carries, so the student can rate that result through the feedback route.
const model = (usd: number, fault?: ModelFault): ModelPort => ({ async generate(request) {
  if (fault) throw fault;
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
  return { provider: "openai", model: "fixture-model", effort: request.effort, text: JSON.stringify(value),
    receipt: { providerRequestId: "provider-account-secret-" + request.requestId, inputTokens: 1, outputTokens: 1, accountedUSD: usd, accounting: "conservative-upper-bound" } };
} });

async function round(port: ModelPort, status?: number) {
  const f = studentCollectionFixture();
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const receipt = (await (await f.request("/api/student/collect", cookie, {})).json()).collection.result;
  const runs: TaskRunInput[] = [];
  const study = { fetch: (request: Request) => status ? Promise.resolve(new Response(null, { status }))
    : studyService.fetch(request, { VAULT: f.env.VAULT, MODEL: port }) };
  const base = { study, bucket: f.env.VAULT!, owner, receipt, ready: async () => true, authorize: async () => {},
    authority: { ...owner, generation: 1, sessionDigest: "a".repeat(64) } as StudentCollectionAuthority,
    overview: { readOverview: async () => ({ ...owner, ...await (await f.request("/api/student/overview", cookie)).json() }) },
    recordRun: async (run: TaskRunInput) => { runs.push(run); } };
  await runStudyDraftsAfterCollection(base);
  return { f, cookie, owner, runs, again: () => runStudyDraftsAfterCollection(base) };
}

test("each study build records exactly one run under its build run id, and a replayed round records nothing new", async t => {
  const { f, cookie, runs, again } = await round(model(0.01)); t.after(f.close);
  assert.equal(runs.length, 2, "one run per built course");
  const drafts = (await (await f.request("/api/student/study-drafts", cookie, { action: "list", requestId: "runs" })).json()).drafts;
  assert.deepEqual(new Set(runs.map(r => r.attemptId)), new Set(drafts.map((d: { runId: string }) => d.runId)));
  for (const run of runs) {
    assert.equal(run.outcome, "success"); assert.equal(run.failureCause, null);
    assert.equal(run.taskType, "study-page"); assert.equal(run.model, "fixture-model"); assert.equal(run.route, null);
    assert.ok(run.settledUSD === null, "the fixture model attaches no settled receipt, so the cost is unknown"); assert.ok(Number.isSafeInteger(run.durationMs));
    assert.ok(!JSON.stringify(run).includes("provider-account-secret"), "no provider receipt ids");
  }
  await again();
  assert.equal(runs.length, 2, "a completed build is not recorded twice");
});

test("a budget wait records a failure without cost and an unknown study outcome records an unknown cost", async t => {
  const wait = await round(model(0.01, new ModelFault("budget_wait", "daily cap reached"))); t.after(wait.f.close);
  assert.ok(wait.runs.length > 0);
  for (const run of wait.runs) assert.deepEqual([run.outcome, run.failureCause, run.settledUSD, run.model, /#wait\//.test(run.attemptId)],
    ["failure", "policy_refusal", 0, null, true]);
  const unknown = await round(model(0.01), 503); t.after(unknown.f.close);
  assert.ok(unknown.runs.length > 0);
  // TF01.3: an unknown outcome's cost is unknown (null, held by its day's claim on the run's receipts), never zero.
  for (const run of unknown.runs) assert.deepEqual([run.outcome, run.failureCause, run.settledUSD, /#unknown\//.test(run.attemptId)],
    ["failure", "unknown_outcome", null, true]);
  // It claims its run's receipts for its own day, the wait in the same run claims none (it dispatched nothing).
  for (const run of unknown.runs) assert.deepEqual([run.logicalRun, run.paidRequests],
    [run.attemptId.split("#")[0], [run.attemptId.split("#")[0] + "/*@" + run.day]]);
  for (const run of wait.runs) assert.equal(run.paidRequests, undefined);
});

test("end to end: a collection round records the run in the runtime and the student rates the draft with 200; others cannot", async t => {
  const f = studentCollectionFixture(); t.after(f.close);
  const cookie = await f.connect(), owner = await f.owner(cookie);
  const secrets = f.env.USER_SECRET!;
  f.env.USER_SECRET = { ...secrets, get(id) {
    const secret = secrets.get(id);
    return new Proxy(secret, { get(target, key) {
      if (key === "domainPaidReady") return async (a: StudentCollectionAuthority, action: string) =>
        action === "study-page-builder.build" && await studentCollectionAuthority(f.env).current(a);
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    } });
  } };
  f.env.STUDY = { fetch: request => studyService.fetch(request, { VAULT: f.env.VAULT, MODEL: model(0.02) }) };
  assert.equal((await (await f.request("/api/student/collect", cookie, {})).json()).collection.status, "committed");
  const [draft] = (await (await f.request("/api/student/study-drafts", cookie, { action: "list", requestId: "e2e" })).json()).drafts;
  const submission = { requestId: crypto.randomUUID(), runId: draft.runId, rating: "up", reasons: [], freeText: null, purposeContext: null, inputFormat: "none" };
  const rated = await f.request("/api/student/feedback", cookie, { kind: "rate", submission });
  assert.equal(rated.status, 200);
  assert.deepEqual(await rated.json(), { result: "stored" });
  const runtime = f.env.USER_RUNTIME!.get(f.env.USER_RUNTIME!.idFromName("gateway"));
  const listed = await runtime.studentFeedback(owner, { kind: "list" });
  const context = (listed.value as { records: { runContext: { taskType: string; model: string | null } }[] }).records[0]!.runContext;
  assert.deepEqual([context.taskType, context.model], ["study-page", "fixture-model"]);
  const peer = { tenantId: "app:" + "e".repeat(32), userId: "app:" + "e".repeat(32) };
  const refused = await runtime.studentFeedback(peer, { kind: "rate", submission: { ...submission, requestId: crypto.randomUUID() } });
  assert.equal(refused.status, 403);
  assert.ok(!JSON.stringify(refused.value).includes("study-page"));
});

test("TF01.3: study model request ids stay the paid counter's replay key, byte-for-byte; a replayed round sends none", async t => {
  const seen: string[] = [], base = model(0.01);
  const { f, again } = await round({ generate: request => { seen.push(request.requestId); return base.generate(request); } }); t.after(f.close);
  assert.ok(seen.length > 0);
  for (const id of seen) assert.match(id, /^[a-f0-9]{64}$/, "a plain hash of the run, cache key and payload, never re-keyed");
  const before = seen.length;
  await again();
  assert.equal(seen.length, before, "a completed round is not sent to the model again");
});
