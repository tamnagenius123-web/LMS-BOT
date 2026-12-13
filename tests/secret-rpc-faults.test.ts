import assert from "node:assert/strict";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { ModelFault, type ModelRequest, type ModelResult } from "../packages/contracts/src/model.js";
import { unwrapDomainReply } from "../packages/contracts/src/domain-paid.js";
import { CourseNotes } from "../packages/vault/src/course-notes.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { TaskTelemetry, taskRunTenant } from "../packages/vault/src/task-telemetry.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { courseKeyOf, TimetableStore } from "../workers/collector/src/timetable.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import { paidReply } from "../workers/gateway/src/durable/domain-paid-funding.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import type { SqlPort } from "../packages/vault/src/sql.js";
import { capturing, failureCause } from "../workers/gateway/src/task-run-recorder.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";
import { authorityFixture } from "./gateway-authority-fixture.js";
import { sourceDetailFixture } from "./student-source-detail-fixture.js";

// TF01 fault classes across the per-user secret Durable Object RPC. Workers RPC serializes a thrown error like
// structuredClone: the message survives, but a subclass and its `code` do not. This seam runs the real
// UserSecretAuthority method (only its internal model call is synthetic) and passes the outcome through
// structuredClone, so a fault class that only survives in-process is caught here.
type Secret = Record<string, unknown>;
function acrossRpc(t: test.TestContext, secret: object, method: string, inner: (request: ModelRequest) => Promise<ModelResult>) {
  const target = secret as Secret;
  const mock = t.mock.method.bind(t.mock) as unknown as (object: Secret, name: string, impl: (...args: never[]) => unknown) => unknown;
  // The private model step inside the Durable Object; everything around it (authorization, reply shape) is real.
  mock(target, "generateStudentModel", async (_use: string, _t: string, _u: string, request: ModelRequest) => inner(request));
  const real = (target[method] as (...args: unknown[]) => Promise<unknown>).bind(secret);
  mock(target, method, async (...args: unknown[]) => {
    let value: unknown;
    try { value = await real(...args); } catch (error) { throw structuredClone(error); }
    return structuredClone(value);
  });
}
const settled = (req: ModelRequest, text: string): ModelResult => ({ provider: "openai", model: "fixture-model", effort: req.effort, text,
  receipt: { providerRequestId: "fixture", inputTokens: 10, outputTokens: 4, accountedUSD: 0.5, accounting: "conservative-upper-bound" },
  settled: { route: "openai-api-key", settledUSD: 0.004, native: null, inputTokens: 10, outputTokens: 4 } });

async function draftFixture(t: test.TestContext) {
  const term = "2099-1", courseCode = "SYN", section = "01", courseId = courseKeyOf(term, courseCode, section);
  const f = await sourceDetailFixture(courseId, "assignment"); t.after(f.close);
  const timetable = new TimetableStore(f.vault, { now: () => "2099-01-01T00:00:00Z", release: "fixture" });
  await timetable.sync({ ...f.owner, term, syncId: crypto.randomUUID(),
    capture: { sourceLocator: "fixture:course", records: [{ courseCode, section, title: "Synthetic", meetings: [] }] },
    mappings: [{ term, courseCode, section, service: "canvas", sourceId: "canvas/course" }] });
  f.env.STUDENT_OVERVIEW = timetableOverviewPort(timetable, term);
  const secret = f.env.USER_SECRET!.get(f.env.USER_SECRET!.idFromName(await authorityName("secret", f.owner.tenantId)));
  t.mock.method(secret, "assignmentDraftReady", async () => true);
  const intent = { courseId, assignment: { artifactId: f.source.artifactId, revisionId: f.source.revisionId } };
  const runs = () => new TaskTelemetry(f.authorities.state.sql).history(taskRunTenant(f.owner));
  const causes = () => runs().map(r => r.failureCause);
  const send = (requestId: string) => f.request("/api/student/assignment-drafts", { ...intent, requestId });
  return { secret, runs, causes, send, owner: f.owner.tenantId };
}

test("an assignment draft provider fault crosses the secret RPC as provider_error", async t => {
  const { secret, causes, send } = await draftFixture(t);
  acrossRpc(t, secret, "generateAssignmentDraft", async () => { throw new ModelFault("provider_failed", "upstream 500"); });
  assert.equal((await send("rpc-provider")).status, 503);
  assert.deepEqual(causes(), ["provider_error"]);
});

test("an assignment draft invalid-output fault crosses the secret RPC as parse_error", async t => {
  const { secret, causes, send } = await draftFixture(t);
  acrossRpc(t, secret, "generateAssignmentDraft", async () => { throw new ModelFault("invalid_output", "no output"); });
  assert.equal((await send("rpc-output")).status, 503);
  assert.deepEqual(causes(), ["parse_error"]);
});

test("a refusal before dispatch still crosses the secret RPC as a refusal and records nothing", async t => {
  const { secret, causes, send } = await draftFixture(t);
  acrossRpc(t, secret, "generateAssignmentDraft", async () => { throw new ModelFault("budget_wait", "daily cap reached"); });
  assert.equal((await send("rpc-budget")).status, 503);
  assert.deepEqual(causes(), []);
});

test("a settled result crosses the secret RPC with its cost, so an unusable draft records it", async t => {
  const { secret, runs, send } = await draftFixture(t);
  acrossRpc(t, secret, "generateAssignmentDraft", async req => settled(req, "not json"));
  assert.equal((await send("rpc-settled")).status, 503);
  assert.deepEqual(runs().map(r => [r.failureCause, r.settledUSD]), [["parse_error", 0.004]]);
});

// An unexpected (non-ModelFault) error inside the Durable Object is a refusal only while no paid call can have
// reached the provider. The DO's own ledger decides: a reservation that is not a proven-unsent attempt may have
// been dispatched, so its run is recorded as unknown_outcome with an unknown cost.
const ledger = (secret: object, owner: string) => new SqlitePaidCounter((secret as { sql: SqlPort }).sql, owner,
  () => "2099-01-01", { capUSD: 2, subBudgetsUSD: { generation: 1 } });

test("an unexpected error after a paid call was reserved crosses the secret RPC as unknown_outcome", async t => {
  const { secret, runs, send, owner } = await draftFixture(t);
  acrossRpc(t, secret, "generateAssignmentDraft", async () => ledger(secret, owner).run(0.01, async () => {
    throw new TypeError("provider body parser bug");
  }));
  assert.equal((await send("rpc-post-dispatch")).status, 503);
  assert.deepEqual(runs().map(r => [r.outcome, r.failureCause, r.settledUSD]), [["failure", "unknown_outcome", null]]);
});

test("an unexpected error before any paid reservation is still a refusal and records nothing", async t => {
  const { secret, causes, send } = await draftFixture(t);
  acrossRpc(t, secret, "generateAssignmentDraft", async () => { throw new Error("secret authority unbound"); });
  assert.equal((await send("rpc-pre-dispatch")).status, 503);
  assert.deepEqual(causes(), []);
});

test("an unexpected error after a proven-unsent reservation is still a refusal and records nothing", async t => {
  const { secret, causes, send, owner } = await draftFixture(t);
  acrossRpc(t, secret, "generateAssignmentDraft", async () => {
    await ledger(secret, owner).runAuthorizedRoutedAttempt({ route: "generation", connectionId: "fixture", credentialVersion: 1,
      attemptId: "unsent-1", requestDigest: "digest-1" }, 0.01, async () => false, async () => ({ value: null, accountedUSD: 0.01 }))
      .catch(() => {});
    throw new Error("late local error");
  });
  assert.equal((await send("rpc-unsent")).status, 503);
  assert.deepEqual(causes(), []);
});

test("only the outcome code crosses the boundary for a post-dispatch error", async () => {
  const reply = structuredClone(await paidReply(async () => { throw new Error("detail text"); }, () => true));
  assert.deepEqual(reply, { ok: false, code: "outcome_unknown" });
  const refused = structuredClone(await paidReply(async () => { throw new Error("detail text"); }, () => false));
  assert.deepEqual(refused, { ok: false, code: "budget_wait" });
});

test("an agent proposal provider fault crosses the secret RPC as provider_error", async t => {
  const tenant = "app:" + "a".repeat(32), courseKey = "test-course";
  const origin = "https://gateway.fixture.invalid", cookie = "__Host-lms-session=" + "b".repeat(43);
  const f = authorityFixture(); t.after(f.close);
  const bucket = fakeR2Bucket();
  const notes = await CourseNotes.forCourse(r2ObjectStore(bucket), tenant, tenant, courseKey);
  const note = await notes.write({ action: "create", requestId: "seed", context: "a".repeat(64), courseId: courseKey,
    title: "Synthetic title", body: "Synthetic exclusive note text." }, async () => {});
  assert.ok(note);
  const env = { ...f.env, VAULT: bucket, AUDIT: new SqliteAudit(f.state.sql),
    APP_SESSIONS: { async readSession() { return { tenantId: tenant, userId: tenant, studentMemoryVerified: true,
      enabledCapabilities: ["read-source"], revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" }; } },
    STUDENT_OVERVIEW: { async readOverview() { return { tenantId: tenant, userId: tenant, status: "ready",
      updatedAt: null, courses: [{ id: courseKey, name: "fixture", schedule: null, room: null }] }; } } };
  const secret = f.env.USER_SECRET.get(f.env.USER_SECRET.idFromName(await authorityName("secret", tenant)));
  t.mock.method(secret, "studentProposalReady", async () => true);
  acrossRpc(t, secret, "generateStudentProposal", async () => { throw new ModelFault("provider_failed", "upstream"); });
  const response = await gateway.fetch(new Request(origin + "/api/student/agent/proposals", { method: "POST", headers: { origin, cookie },
    body: JSON.stringify({ requestId: "rpc-proposal", kind: "board-quiz", courseKey, sourceId: "note:" + note.noteId + ":" + note.revisionId }) }), env);
  assert.notEqual(response.status, 200);
  const runs = new TaskTelemetry(f.state.sql).history(taskRunTenant({ tenantId: tenant, userId: tenant }));
  assert.deepEqual(runs.map(r => r.failureCause), ["provider_error"]);
});

test("every typed secret reply keeps each fault class through structuredClone (study, notebook, draft, proposal)", async () => {
  const expected = { provider_failed: "provider_error", invalid_output: "parse_error", reauth_required: "policy_refusal" } as const;
  for (const [code, cause] of Object.entries(expected)) {
    const reply = structuredClone(await paidReply(async () => { throw new ModelFault(code as keyof typeof expected, "detail text"); }));
    assert.deepEqual(reply, { ok: false, code }, "no message text crosses the boundary");
    const run = capturing({ generate: async () => unwrapDomainReply(reply) });
    const error = await run.port.generate({} as ModelRequest).then(() => null, (e: unknown) => e);
    assert.equal(failureCause(error, run), cause);
  }
});
