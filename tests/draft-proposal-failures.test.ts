import assert from "node:assert/strict";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import { ModelFault, type ModelRequest, type ModelResult } from "../packages/contracts/src/model.js";
import { CourseNotes } from "../packages/vault/src/course-notes.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { TaskTelemetry, taskRunTenant } from "../packages/vault/src/task-telemetry.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { courseKeyOf, TimetableStore } from "../workers/collector/src/timetable.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";
import { authorityFixture } from "./gateway-authority-fixture.js";
import { sourceDetailFixture, DETAIL_BODY } from "./student-source-detail-fixture.js";
import { asRpc } from "./secret-rpc.js";

// TF01 failure runs for assignment drafts and agent proposals: a generation that fails after admission and after
// reaching the model records exactly one failed run with its reason class (no prompt or student text); a request
// refused before any model call records nothing; a replay records nothing new.
const reply = (req: ModelRequest, text: string, settled = true): ModelResult => ({ provider: "openai", model: "fixture-model", effort: req.effort, text,
  receipt: { providerRequestId: "fixture", inputTokens: 10, outputTokens: 4, accountedUSD: 0.5, accounting: "conservative-upper-bound" },
  ...(settled ? { settled: { route: "openai-api-key" as const, settledUSD: 0.004, native: null, inputTokens: 10, outputTokens: 4 } } : {}) });

async function draftFixture(t: test.TestContext) {
  const term = "2099-1", courseCode = "SYN", section = "01", courseId = courseKeyOf(term, courseCode, section);
  const f = await sourceDetailFixture(courseId, "assignment"); t.after(f.close);
  const timetable = new TimetableStore(f.vault, { now: () => "2099-01-01T00:00:00Z", release: "fixture" });
  await timetable.sync({ ...f.owner, term, syncId: crypto.randomUUID(),
    capture: { sourceLocator: "fixture:course", records: [{ courseCode, section, title: "Synthetic", meetings: [] }] },
    mappings: [{ term, courseCode, section, service: "canvas", sourceId: "canvas/course" }] });
  f.env.STUDENT_OVERVIEW = timetableOverviewPort(timetable, term);
  const secret = f.env.USER_SECRET!.get(f.env.USER_SECRET!.idFromName(await authorityName("secret", f.owner.tenantId)));
  const intent = { courseId, assignment: { artifactId: f.source.artifactId, revisionId: f.source.revisionId } };
  const history = () => new TaskTelemetry(f.authorities.state.sql).history(taskRunTenant(f.owner));
  const dump = () => JSON.stringify(f.authorities.state.sql.rows("SELECT * FROM task_runs"));
  return { f, secret, intent, history, dump, route: "/api/student/assignment-drafts" };
}

test("a draft whose model call fails records exactly one failed run without text, and its replay records nothing", async t => {
  const { f, secret, intent, history, dump, route } = await draftFixture(t);
  t.mock.method(secret, "assignmentDraftReady", async () => true);
  const remote = t.mock.method(secret, "generateAssignmentDraft", asRpc(async () => { throw new ModelFault("provider_failed", "upstream 500"); }));
  assert.equal((await f.request(route, { ...intent, requestId: "fails-1" })).status, 503);
  const runs = history();
  assert.equal(runs.length, 1);
  assert.deepEqual([runs[0]!.taskType, runs[0]!.outcome, runs[0]!.failureCause, runs[0]!.settledUSD], ["assignment-draft", "failure", "provider_error", null]);
  assert.match(runs[0]!.attemptId, /^assignment-draft-attempt:[a-f0-9]{64}$/);
  for (const text of [DETAIL_BODY.slice(0, 20), "upstream 500", "Write a Korean assignment draft"]) assert.ok(!dump().includes(text));
  assert.notEqual((await f.request(route, { ...intent, requestId: "fails-1" })).status, 200);
  assert.equal(remote.mock.callCount(), 1);
  assert.equal(history().length, 1, "a replay records nothing new");
});

test("a draft whose model output is unusable records a parse_error run with the settled cost", async t => {
  const { f, secret, intent, history, route } = await draftFixture(t);
  t.mock.method(secret, "assignmentDraftReady", async () => true);
  t.mock.method(secret, "generateAssignmentDraft", asRpc(async (_t: string, _u: string, req: ModelRequest) => reply(req, "not json")));
  assert.equal((await f.request(route, { ...intent, requestId: "bad-output" })).status, 503);
  assert.deepEqual(history().map(r => [r.outcome, r.failureCause, r.settledUSD]), [["failure", "parse_error", 0.004]]);
});

test("a refusal before any model call records nothing", async t => {
  const { f, secret, intent, history, route } = await draftFixture(t);
  // U113: no key saved and no other funding is named as such (424 key_missing); still refused before any model call.
  assert.equal((await f.request(route, { ...intent, requestId: "no-funding" })).status, 424);
  t.mock.method(secret, "assignmentDraftReady", async () => true);
  t.mock.method(secret, "generateAssignmentDraft", asRpc(async () => { throw new ModelFault("budget_wait", "daily cap reached"); }));
  assert.equal((await f.request(route, { ...intent, requestId: "budget" })).status, 503);
  assert.deepEqual(history(), []);
});

test("a proposal whose model call fails records one failed run; the replay is refused and records nothing", async t => {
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
  const remote = t.mock.method(secret, "generateStudentProposal", asRpc(async (_s: string, _u: string, req: ModelRequest) => {
    if (req.task === "exam-prep") throw new ModelFault("provider_failed", "upstream");
    return reply(req, JSON.stringify([{ text: "grounded point", sources: [0] }]));
  }));
  const send = () => gateway.fetch(new Request(origin + "/api/student/agent/proposals", { method: "POST", headers: { origin, cookie },
    body: JSON.stringify({ requestId: "proposal-fails", kind: "board-quiz", courseKey, sourceId: "note:" + note.noteId + ":" + note.revisionId }) }), env);
  assert.notEqual((await send()).status, 200);
  const history = () => new TaskTelemetry(f.state.sql).history(taskRunTenant({ tenantId: tenant, userId: tenant }));
  assert.deepEqual(history().map(r => [r.taskType, r.outcome, r.failureCause, r.settledUSD, /^proposal:[a-f0-9]{64}$/.test(r.attemptId)]),
    [["agent-proposal", "failure", "provider_error", null, true]]);
  assert.ok(!JSON.stringify(f.state.sql.rows("SELECT * FROM task_runs")).includes("Synthetic exclusive"));
  const calls = remote.mock.callCount();
  assert.equal((await send()).status, 409);
  assert.equal(remote.mock.callCount(), calls);
  assert.equal(history().length, 1);
});
