import assert from "node:assert/strict";
import test from "node:test";
import gateway, { type GatewayEnv } from "../workers/gateway/src/index.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { CourseNotes } from "../packages/vault/src/course-notes.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";
import { authorityFixture } from "./gateway-authority-fixture.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import type { ModelRequest, ModelResult } from "../packages/contracts/src/model.js";
import { encodeStudentProposalSource } from "../packages/contracts/src/student-proposal-source.js";
import { courseKeyOf, TimetableStore } from "../workers/collector/src/timetable.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import { sourceDetailFixture } from "./student-source-detail-fixture.js";
import { asRpc } from "./secret-rpc.js";

const tenant = "app:" + "a".repeat(32), courseKey = "test-course";
const origin = "https://gateway.fixture.invalid", cookie = "__Host-lms-session=" + "b".repeat(43);
const send = (env: GatewayEnv, input: object, headers = { origin, cookie }) =>
  gateway.fetch(new Request(origin + "/api/student/agent/proposals", { method: "POST", headers,
    body: JSON.stringify({ requestId: "fixture-proposal", kind: "note-summary", courseKey, ...input }) }), env);

test("only the authenticated enrolled owner can ask about an exact revision of a stored course note", async t => {
  const { sql, close } = nodeSqlitePort(); t.after(close);
  let enrolled = true, user = tenant, verified = true;
  const bucket = fakeR2Bucket(), env = { VAULT: bucket, AUDIT: new SqliteAudit(sql),
    APP_SESSIONS: { async readSession() { return { tenantId: user, userId: user, studentMemoryVerified: verified,
      enabledCapabilities: ["read-source"], revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" }; } },
    STUDENT_OVERVIEW: { async readOverview() { return { tenantId: user, userId: user, status: "ready",
      updatedAt: "2099-01-01T00:00:00Z", courses: enrolled ? [{ id: courseKey, name: "Fixture", schedule: null, room: null }] : [] }; } } };
  const notes = await CourseNotes.forCourse(r2ObjectStore(bucket), tenant, tenant, courseKey);
  const note = await notes.write({ action: "create", requestId: "note", context: "a".repeat(64), courseId: courseKey,
    title: "Fixture note", body: "Synthetic private material" }, async () => {});
  assert.ok(note);
  const input = { sourceId: "note:" + note.noteId + ":" + note.revisionId };
  assert.equal((await send(env, input, { origin, cookie: "" })).status, 401);
  assert.equal((await send(env, input, { origin: "https://foreign.fixture.invalid", cookie })).status, 403);
  assert.equal((await send(env, { ...input, userId: tenant })).status, 400);
  const unavailable = await send(env, input);
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).code, "agent_unavailable");
  enrolled = false;
  assert.equal((await send(env, { ...input, requestId: "no-course" })).status, 404);
  enrolled = true; user = "app:" + "c".repeat(32);
  assert.equal((await send(env, { ...input, requestId: "other" })).status, 404);
  user = tenant;
  assert.equal((await send(env, { sourceId: "note:" + note.noteId + ":" + "1".repeat(64), requestId: "stale" })).status, 409);
  verified = false;
  assert.ok([401, 403].includes((await send(env, input)).status));
  assert.equal(JSON.stringify(sql.rows("SELECT * FROM action_audit")).includes("Synthetic private"), false);
});

test("owner proposals audit before generation, replay without another call, and recheck the source for each quiz stage", async t => {
  const f = authorityFixture(); t.after(f.close);
  const bucket = fakeR2Bucket(), objects = r2ObjectStore(bucket);
  const notes = await CourseNotes.forCourse(objects, tenant, tenant, courseKey);
  const note = await notes.write({ action: "create", requestId: "seed", context: "a".repeat(64), courseId: courseKey,
    title: "Synthetic title", body: "Synthetic exclusive note text." }, async () => {});
  assert.ok(note);
  const sourceId = "note:" + note.noteId + ":" + note.revisionId;
  const audit = new SqliteAudit(f.state.sql);
  let enrolled = true, withdraw = false;
  const env = { ...f.env, VAULT: bucket, AUDIT: audit,
    APP_SESSIONS: { async readSession() { return { tenantId: tenant, userId: tenant, studentMemoryVerified: true,
      enabledCapabilities: ["read-source"], revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" }; } },
    STUDENT_OVERVIEW: { async readOverview() { return { tenantId: tenant, userId: tenant, status: "ready",
      updatedAt: null, courses: enrolled ? [{ id: courseKey, name: "fixture", schedule: null, room: null }] : [] }; } } };
  const calls: string[] = [];
  const secret = f.env.USER_SECRET.get(f.env.USER_SECRET.idFromName(await authorityName("secret", tenant)));
  const missing = await send(env, { sourceId, requestId: "no-funding" });
  assert.equal(missing.status, 503);
  assert.deepEqual(await missing.json(), { code: "agent_unavailable", retryable: true });
  t.mock.method(secret, "studentProposalReady", async () => true);
  const successfulModel = asRpc(async (scope: string, user: string, req: ModelRequest): Promise<ModelResult> => {
    assert.equal(scope, tenant); assert.equal(user, tenant);
    assert.ok(f.state.sql.rows("SELECT * FROM action_audit WHERE outcome='allowed'").length);
    calls.push(req.task);
    if (withdraw) enrolled = false;
    const text = req.task === "summary-notes" ? JSON.stringify([{ text: "grounded point", sources: [0] }])
      // SK05.2: the quiz is answerable from the note's own text, so the ItemValidityGate offers it
      : JSON.stringify([{ kind: "quiz", prompt: "fixture question?", answer: "exclusive", topic: "fixture",
        choices: ["inclusive", "exclusive"], correctChoice: 1, sources: [0] }]);
    return { provider: "openai", model: "fixture", effort: req.effort, text,
      receipt: { accountedUSD: 0.01, accounting: "conservative-upper-bound", providerRequestId: "fixture",
        inputTokens: 10, outputTokens: 3 } };
  });
  const remote = t.mock.method(secret, "generateStudentProposal", successfulModel);
  const before = await objects.list("");
  const response = await send(env, { sourceId, kind: "board-quiz" });
  assert.equal(response.status, 200);
  const { proposal } = await response.json();
  assert.equal(proposal.kind, "board-quiz");
  assert.deepEqual(proposal.steps.map((step: { sourceId: string }) => step.sourceId), [sourceId]);
  assert.deepEqual(calls, ["summary-notes", "exam-prep"]);
  const history = await gateway.fetch(new Request(origin + "/api/student/tasks", { headers: { cookie } }), env);
  assert.equal(history.status, 200);
  const { tasks } = await history.json();
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].outcome, "succeeded");
  assert.equal(tasks[0].costUSD, 0.02);
  assert.deepEqual(tasks[0].receipts.map((r: { stageId: string }) => r.stageId), ["summary-notes", "exam-prep"]);
  assert.deepEqual(await objects.list(""), before);
  assert.equal((await send(env, { sourceId, kind: "board-quiz" })).status, 409);
  assert.equal(calls.length, 2);
  withdraw = true;
  const revoked = await send(env, { sourceId, kind: "board-quiz", requestId: "withdraw-during-summary" });
  assert.equal(revoked.status, 404);
  assert.equal((await revoked.json()).proposal, undefined);
  assert.deepEqual(calls, ["summary-notes", "exam-prep", "summary-notes"]);
  const records = JSON.stringify(f.state.sql.rows("SELECT * FROM action_audit"));
  for (const sensitive of [note.body, note.title, sourceId, "grounded point", "fixture question?"])
    assert.equal(records.includes(sensitive), false);
  enrolled = true;
  remote.mock.mockImplementation(async () => { throw new Error("unknown generation outcome"); });
  const unknown = await send(env, { sourceId, requestId: "no-receipt" });
  assert.equal(unknown.status, 503);
  assert.deepEqual(await unknown.json(), { code: "agent_unavailable" });
  const replay = await send(env, { sourceId, requestId: "no-receipt" });
  assert.equal(replay.status, 409);
  assert.equal((await replay.json()).retryable, undefined);
  remote.mock.mockImplementation(asRpc(async (_scope, _user, req: ModelRequest) => ({
    provider: "openai", model: "fixture", effort: req.effort, text: "not-json",
    receipt: { accountedUSD: 0, accounting: "conservative-upper-bound", providerRequestId: "fixture", inputTokens: 1, outputTokens: 1 }
  })));
  const failed = await send(env, { sourceId, requestId: "bad-output" });
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), { code: "invalid_output", retryOf: "bad-output" });

  const retry = (id: string, prior: string, kind = "note-summary") => send(env, { sourceId, kind, requestId: id, retryOf: prior });
  for (const prior of ["missing", "no-receipt", "fixture-proposal"])
    assert.equal((await retry("retry-" + prior, prior)).status, 409);
  assert.equal((await retry("wrong-kind", "bad-output", "board-quiz")).status, 409);
  const secondFailure = await retry("bad-output-2", "bad-output");
  assert.deepEqual(await secondFailure.json(), { code: "invalid_output", retryOf: "bad-output-2" });
  assert.equal((await retry("spent-root", "bad-output")).status, 409);
  withdraw = false;
  remote.mock.mockImplementation(successfulModel);
  const siblings = await Promise.all([retry("retry-a", "bad-output-2"), retry("retry-b", "bad-output-2")]);
  assert.deepEqual(siblings.map(r => r.status).sort(), [200, 409]);
  const { runId } = await siblings.find(r => r.status === 200)!.json();
  const attempts = f.state.sql.rows("SELECT attempt_id, outcome FROM task_runs WHERE logical_run=(SELECT logical_run FROM task_runs WHERE attempt_id=?) ORDER BY rowid", runId);
  assert.deepEqual(attempts.map(a => a.outcome), ["failure", "failure", "success"]);
});

test("generating from a collected notice requires its exact current revision and the owner's section binding", async t => {
  const term = "2099-1", code = "SYN-A", section = "01", courseKey = courseKeyOf(term, code, section);
  const f = await sourceDetailFixture(courseKey); t.after(f.close);
  const timetable = new TimetableStore(f.vault, { now: () => "2099-01-01T00:00:00Z", release: "fixture" });
  const enroll = (sourceId: string) => timetable.sync({ ...f.owner, term, syncId: crypto.randomUUID(),
    capture: { sourceLocator: "fixture:course", records: [{ courseCode: code, section, title: "Synthetic", meetings: [] }] },
    mappings: [{ term, courseCode: code, section, service: "canvas", sourceId }] });
  await enroll("canvas/course");
  f.env.STUDENT_OVERVIEW = timetableOverviewPort(timetable, term);
  const secret = f.env.USER_SECRET!.get(f.env.USER_SECRET!.idFromName(await authorityName("secret", f.owner.tenantId)));
  t.mock.method(secret, "studentProposalReady", async () => true);
  const remote = t.mock.method(secret, "generateStudentProposal", asRpc(async (_t: string, _u: string, req: ModelRequest): Promise<ModelResult> => ({
    provider: "openai", model: "synthetic", effort: req.effort, text: JSON.stringify([{ text: "Grounded", sources: [0] }]),
    receipt: { providerRequestId: "fixture", inputTokens: 1, outputTokens: 1, accountedUSD: 0.001, accounting: "conservative-upper-bound" },
  })));
  const path = "/api/student/agent/proposals";
  const sourceId = encodeStudentProposalSource({ kind: "notice", ...f.source });
  const intent = { courseKey, kind: "note-summary", sourceId };
  const response = await f.request(path, intent);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).proposal.steps[0].sourceId, sourceId);
  await enroll("foreign-binding");
  assert.equal((await f.request(path, intent)).status, 404);
  await enroll("canvas/course");
  await f.collect("Synthetic changed body.");
  assert.equal((await f.request(path, intent)).status, 404);
  assert.equal(remote.mock.callCount(), 1);
});
