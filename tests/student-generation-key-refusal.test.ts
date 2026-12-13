// DP04.27: a generation refused because of the student's own AI key (the provider path rejected or revoked it, or the
// gateway's key check found it missing or replaced: ModelFault reauth_required) is answered as the key's problem,
// 424 {code:"ai_key_refused", reason}, never the generic 503 that tells the student to retry. No draft is stored.
import assert from "node:assert/strict";
import test from "node:test";
import { courseKeyOf, TimetableStore } from "../workers/collector/src/timetable.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import gateway from "../workers/gateway/src/index.js";
import { ModelFault } from "../packages/contracts/src/model.js";
import { CourseNotes } from "../packages/vault/src/course-notes.js";
import { SqliteAudit } from "../packages/vault/src/sql-audit.js";
import { r2ObjectStore } from "../workers/collector/src/r2-object-store.js";
import { fakeR2Bucket } from "./fake-r2-bucket.js";
import { authorityFixture } from "./gateway-authority-fixture.js";
import { sourceDetailFixture } from "./student-source-detail-fixture.js";
import { asRpc } from "./secret-rpc.js";

const route = "/api/student/assignment-drafts";
async function fixture() {
  const term = "2099-1", courseCode = "SYN", section = "01", courseId = courseKeyOf(term, courseCode, section);
  const f = await sourceDetailFixture(courseId, "assignment");
  const timetable = new TimetableStore(f.vault, { now: () => "2099-01-01T00:00:00Z", release: "fixture" });
  await timetable.sync({ ...f.owner, term, syncId: crypto.randomUUID(),
    capture: { sourceLocator: "fixture:course", records: [{ courseCode, section, title: "Synthetic", meetings: [] }] },
    mappings: [{ term, courseCode, section, service: "canvas", sourceId: "canvas/course" }] });
  f.env.STUDENT_OVERVIEW = timetableOverviewPort(timetable, term);
  const secret = f.env.USER_SECRET!.get(f.env.USER_SECRET!.idFromName(await authorityName("secret", f.owner.tenantId)));
  return { ...f, secret, intent: { courseId, assignment: { artifactId: f.source.artifactId, revisionId: f.source.revisionId } } };
}

test("an assignment draft refused by the student's own key (revoked or rejected) names the key, not a retry", async t => {
  const f = await fixture(); t.after(f.close);
  t.mock.method(f.secret, "assignmentDraftReady", async () => true);
  const remote = t.mock.method(f.secret, "generateAssignmentDraft", asRpc(async () => {
    throw new ModelFault("reauth_required", "BAZE HTTP 401: key revoked or invalid; reconnect required");
  }));
  const response = await f.request(route, { ...f.intent, requestId: "key-revoked" });
  assert.equal(response.status, 424);
  assert.deepEqual(await response.json(), { code: "ai_key_refused", reason: "reauth_required" });
  assert.equal(remote.mock.callCount(), 1);
  assert.ok(!(await f.vault.listHeads(f.owner.tenantId)).some(ref => ref.artifactId.startsWith("assignment-draft/")));
});

test("budget_wait does not name the key: it also stands for every refusal before dispatch, so it stays 503", async t => {
  const f = await fixture(); t.after(f.close);
  t.mock.method(f.secret, "assignmentDraftReady", async () => true);
  t.mock.method(f.secret, "generateAssignmentDraft", asRpc(async () => { throw new ModelFault("budget_wait", "daily cap reached"); }));
  assert.equal((await f.request(route, { ...f.intent, requestId: "budget" })).status, 503);
});

// BK11.1: the three own-key outcomes the student can act on, as the secret Durable Object's typed reply carries them
// (credits_exhausted / rate_limited from the gateway's 402 / 429, paid_call_active from another tab's generation).
// Credits used up is the key's problem (424, no retry); the other two are a bounded wait (429 + retryAfterSeconds).
const OUTCOMES = [
  { code: "credits_exhausted", status: 424, body: { code: "ai_key_refused", reason: "credits_exhausted" } },
  { code: "rate_limited", status: 429, body: { code: "ai_generation_wait", reason: "rate_limited", retryAfterSeconds: 60 } },
  { code: "paid_call_active", status: 429, body: { code: "ai_generation_wait", reason: "busy_elsewhere", retryAfterSeconds: 20 } },
] as const;

for (const outcome of OUTCOMES) {
  test(`an assignment draft stopped by ${outcome.code} says which, not one generic retry`, async t => {
    const f = await fixture(); t.after(f.close);
    t.mock.method(f.secret, "assignmentDraftReady", async () => true);
    t.mock.method(f.secret, "generateAssignmentDraft", async () => ({ ok: false, code: outcome.code }));
    const response = await f.request(route, { ...f.intent, requestId: "outcome-" + outcome.code });
    assert.equal(response.status, outcome.status);
    assert.deepEqual(await response.json(), outcome.body);
    assert.ok(!(await f.vault.listHeads(f.owner.tenantId)).some(ref => ref.artifactId.startsWith("assignment-draft/")));
  });
}

/** The agent-proposals route (note summary, board quiz) over a saved course note, as draft-proposal-failures.test.ts. */
async function proposalFixture(t: test.TestContext) {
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
  const send = (requestId: string, kind: "note-summary" | "board-quiz") => gateway.fetch(new Request(origin + "/api/student/agent/proposals",
    { method: "POST", headers: { origin, cookie },
      body: JSON.stringify({ requestId, kind, courseKey, sourceId: "note:" + note.noteId + ":" + note.revisionId }) }), env);
  return { secret, send };
}

for (const kind of ["note-summary", "board-quiz"] as const) {
  test(`an agent proposal (${kind}) refused by the student's own key names the key, not a retry`, async t => {
    const { secret, send } = await proposalFixture(t);
    t.mock.method(secret, "generateStudentProposal", asRpc(async () => {
      throw new ModelFault("reauth_required", "BAZE HTTP 401: key revoked or invalid; reconnect required");
    }));
    const response = await send("key-" + kind, kind);
    assert.equal(response.status, 424);
    assert.deepEqual(await response.json(), { code: "ai_key_refused", reason: "reauth_required" });
  });
}

for (const outcome of OUTCOMES) {
  test(`an agent proposal stopped by ${outcome.code} says which, not one generic retry`, async t => {
    const { secret, send } = await proposalFixture(t);
    t.mock.method(secret, "generateStudentProposal", async () => ({ ok: false, code: outcome.code }));
    const response = await send("outcome-" + outcome.code, "board-quiz");
    assert.equal(response.status, outcome.status);
    assert.deepEqual(await response.json(), outcome.body);
  });
}
