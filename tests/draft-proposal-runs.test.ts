import assert from "node:assert/strict";
import test from "node:test";
import gateway from "../workers/gateway/src/index.js";
import type { ModelRequest, ModelResult } from "../packages/contracts/src/model.js";
import { assignmentDraftSchema } from "../packages/contracts/src/student-assignment-draft.js";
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

// TF02 for assignment drafts and agent proposals: each generation (and each refine) is one TF01 run with its
// settled cost (unknown stays unknown), the route returns its runId additively, the owner can rate it, nobody
// else can, and a replayed generation records nothing new.
const settled = (usd: number) => ({ route: "openai-api-key" as const, settledUSD: usd, native: null, inputTokens: 10, outputTokens: 4 });
const peer = { tenantId: "app:" + "f".repeat(32), userId: "app:" + "f".repeat(32) };
const rate = (runId: string) => ({ kind: "rate" as const, submission: { requestId: crypto.randomUUID(), runId, rating: "up",
  reasons: [], freeText: null, purposeContext: "assignment", inputFormat: "none" } });

test("an assignment draft and its refine are each a ratable run with their own runId; replay records nothing new", async t => {
  const term = "2099-1", courseCode = "SYN", section = "01", courseId = courseKeyOf(term, courseCode, section);
  const f = await sourceDetailFixture(courseId, "assignment"); t.after(f.close);
  const timetable = new TimetableStore(f.vault, { now: () => "2099-01-01T00:00:00Z", release: "fixture" });
  await timetable.sync({ ...f.owner, term, syncId: crypto.randomUUID(),
    capture: { sourceLocator: "fixture:course", records: [{ courseCode, section, title: "Synthetic", meetings: [] }] },
    mappings: [{ term, courseCode, section, service: "canvas", sourceId: "canvas/course" }] });
  f.env.STUDENT_OVERVIEW = timetableOverviewPort(timetable, term);
  const secret = f.env.USER_SECRET!.get(f.env.USER_SECRET!.idFromName(await authorityName("secret", f.owner.tenantId)));
  t.mock.method(secret, "assignmentDraftReady", async () => true);
  const text = "기말고사 안내", start = DETAIL_BODY.indexOf(text);
  let call = 0;
  t.mock.method(secret, "generateAssignmentDraft", asRpc(async (_t: string, _u: string, req: ModelRequest): Promise<ModelResult> => {
    call += 1;
    return { provider: "openai", model: "fixture-model", effort: req.effort,
      text: JSON.stringify({ body: call === 1 ? "First draft." : "Refined draft.", evidence: [{ start, end: start + text.length, text }] }),
      receipt: { providerRequestId: "fixture", inputTokens: 10, outputTokens: 4, accountedUSD: 0.5, accounting: "conservative-upper-bound" },
      ...(call === 1 ? { settled: settled(0.004) } : {}) };
  }));
  const route = "/api/student/assignment-drafts", intent = { courseId, assignment: { artifactId: f.source.artifactId, revisionId: f.source.revisionId } };
  const generated = await f.request(route, { ...intent, requestId: "draft-1" });
  assert.equal(generated.status, 200);
  const draft = await generated.json();
  assert.equal(draft.runId, "assignment-draft:" + draft.draftHash);
  assert.ok(assignmentDraftSchema.safeParse(draft).success, "the additive runId keeps the web client's strict parse");
  assert.deepEqual(await (await f.request(route, { ...intent, requestId: "draft-1" })).json(), draft, "replay returns the same draft");
  const runtime = f.env.USER_RUNTIME!.get(f.env.USER_RUNTIME!.idFromName("gateway"));
  const history = () => new TaskTelemetry(f.authorities.state.sql).history(taskRunTenant(f.owner));
  assert.deepEqual(history().map(r => [r.attemptId, r.taskType, r.route, r.model, r.settledUSD]),
    [[draft.runId, "assignment-draft", "openai-api-key", "fixture-model", 0.004]], "one run; replay records nothing new");

  const refine = await f.request(route + "/refine", { ...intent, requestId: "refine-1", draftHash: draft.draftHash });
  assert.equal(refine.status, 200);
  const { first, refined } = await refine.json();
  assert.equal(first.runId, draft.runId);
  assert.equal(refined.runId, "assignment-draft:" + refined.draftHash);
  assert.notEqual(refined.runId, first.runId);
  const refinedRun = history().find(r => r.attemptId === refined.runId)!;
  assert.equal(refinedRun.settledUSD, null, "a refine without a settled receipt is unknown, never zero");

  for (const runId of [draft.runId, refined.runId]) {
    const owned = await runtime.studentFeedback(f.owner, rate(runId));
    assert.deepEqual([owned.status, owned.value], [200, { result: "stored" }]);
    const foreign = await runtime.studentFeedback(peer, rate(runId));
    assert.equal(foreign.status, 403);
    assert.ok(!JSON.stringify(foreign.value).includes("assignment-draft"));
  }
});

test("an agent proposal is one ratable run with its runId; a replay is refused and records nothing new", async t => {
  const tenant = "app:" + "a".repeat(32), courseKey = "test-course";
  const origin = "https://gateway.fixture.invalid", cookie = "__Host-lms-session=" + "b".repeat(43);
  const f = authorityFixture(); t.after(f.close);
  const bucket = fakeR2Bucket(), objects = r2ObjectStore(bucket);
  const notes = await CourseNotes.forCourse(objects, tenant, tenant, courseKey);
  const note = await notes.write({ action: "create", requestId: "seed", context: "a".repeat(64), courseId: courseKey,
    title: "Synthetic title", body: "Synthetic exclusive note text." }, async () => {});
  assert.ok(note);
  const sourceId = "note:" + note.noteId + ":" + note.revisionId;
  const env = { ...f.env, VAULT: bucket, AUDIT: new SqliteAudit(f.state.sql),
    APP_SESSIONS: { async readSession() { return { tenantId: tenant, userId: tenant, studentMemoryVerified: true,
      enabledCapabilities: ["read-source"], revokedAt: null, expiresAt: "2099-01-01T00:00:00Z" }; } },
    STUDENT_OVERVIEW: { async readOverview() { return { tenantId: tenant, userId: tenant, status: "ready",
      updatedAt: null, courses: [{ id: courseKey, name: "fixture", schedule: null, room: null }] }; } } };
  const secret = f.env.USER_SECRET.get(f.env.USER_SECRET.idFromName(await authorityName("secret", tenant)));
  t.mock.method(secret, "studentProposalReady", async () => true);
  t.mock.method(secret, "generateStudentProposal", asRpc(async (_s: string, _u: string, req: ModelRequest): Promise<ModelResult> => ({
    provider: "openai", model: "fixture-model", effort: req.effort,
    text: req.task === "summary-notes" ? JSON.stringify([{ text: "grounded point", sources: [0] }])
      : JSON.stringify([{ kind: "quiz", prompt: "q?", answer: "exclusive", topic: "t", choices: ["inclusive", "exclusive"], correctChoice: 1, sources: [0] }]),
    receipt: { accountedUSD: 0.5, accounting: "conservative-upper-bound", providerRequestId: "fixture", inputTokens: 10, outputTokens: 3 },
    settled: settled(0.002) })));
  const send = () => gateway.fetch(new Request(origin + "/api/student/agent/proposals", { method: "POST", headers: { origin, cookie },
    body: JSON.stringify({ requestId: "proposal-1", kind: "board-quiz", courseKey, sourceId }) }), env);
  const response = await send();
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.proposal.kind, "board-quiz");
  assert.match(body.runId, /^proposal:[a-f0-9]{64}$/);
  const owner = { tenantId: tenant, userId: tenant };
  // SK05.3: the route saved the quiz's validated item in the student's store; the card names it without its answer.
  const card = body.proposal.steps[0];
  assert.equal("answer" in card.item || "correctChoice" in card.item, false);
  const attempt = await f.runtime.quizAnswer(owner, { quizId: card.quizId, itemId: card.item.id, itemRevision: card.item.revision,
    sourceRevision: card.item.sourceRevision, choice: 1, hintShown: false, attemptKey: "k-1" });
  assert.equal(attempt.status === "admitted" && attempt.reveal.outcome, "correct");
  const history = () => new TaskTelemetry(f.state.sql).history(taskRunTenant(owner));
  assert.deepEqual(history().map(r => [r.attemptId, r.taskType, r.route, r.settledUSD]), [[body.runId, "agent-proposal", "openai-api-key", 0.004]]);
  assert.equal((await send()).status, 409);
  assert.equal(history().length, 1, "a replayed generation records no second run");
  const runtime = f.runtime;
  assert.equal((await runtime.studentFeedback(owner, rate(body.runId))).status, 200);
  assert.equal((await runtime.studentFeedback(peer, rate(body.runId))).status, 403);
});
