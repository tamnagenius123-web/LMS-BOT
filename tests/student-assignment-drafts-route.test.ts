import assert from "node:assert/strict";
import test from "node:test";
import { courseKeyOf, TimetableStore } from "../workers/collector/src/timetable.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import type { ModelRequest, ModelResult } from "../packages/contracts/src/model.js";
import { sourceDetailFixture, DETAIL_BODY } from "./student-source-detail-fixture.js";
import { asRpc } from "./secret-rpc.js";

const route = "/api/student/assignment-drafts";
async function fixture(kind: "notice" | "assignment" = "assignment") {
  const term = "2099-1", courseCode = "SYN", section = "01", courseId = courseKeyOf(term, courseCode, section);
  const f = await sourceDetailFixture(courseId, kind);
  const timetable = new TimetableStore(f.vault, { now: () => "2099-01-01T00:00:00Z", release: "fixture" });
  const enroll = (sourceId: string) => timetable.sync({ ...f.owner, term, syncId: crypto.randomUUID(),
    capture: { sourceLocator: "fixture:course", records: [{ courseCode, section, title: "Synthetic", meetings: [] }] },
    mappings: [{ term, courseCode, section, service: "canvas", sourceId }] });
  await enroll("canvas/course");
  f.env.STUDENT_OVERVIEW = timetableOverviewPort(timetable, term);
  const secret = f.env.USER_SECRET!.get(f.env.USER_SECRET!.idFromName(await authorityName("secret", f.owner.tenantId)));
  const intent = { courseId, assignment: { artifactId: f.source.artifactId, revisionId: f.source.revisionId } };
  return { ...f, enroll, secret, intent };
}

test("an owned assignment draft is generated once, read by hash and explicitly saved as a course note", async t => {
  const f = await fixture(); t.after(f.close);
  const intent = { ...f.intent, requestId: "generate-1" };
  assert.equal((await f.request(route, intent, "")).status, 401);
  assert.equal((await f.request(route + "/submit", intent)).status, 404);
  assert.equal((await f.request(route, { ...intent, userId: "untrusted" })).status, 400);
  // U113: no key saved and no other funding: the real key state says none, so the draft says so instead of a 503.
  const unfunded = await f.request(route, { ...intent, requestId: "no-funding" });
  assert.equal(unfunded.status, 424);
  assert.deepEqual(await unfunded.json(), { code: "ai_key_refused", reason: "key_missing" });
  const ready = t.mock.method(f.secret, "assignmentDraftReady", async () => true);
  const text = "기말고사 안내", start = DETAIL_BODY.indexOf(text);
  const remote = t.mock.method(f.secret, "generateAssignmentDraft", asRpc(async (tenant: string, user: string, req: ModelRequest): Promise<ModelResult> => {
    assert.equal(tenant, f.owner.tenantId); assert.equal(user, f.owner.userId); assert.equal(req.task, "form-draft");
    assert.ok(f.db.sql.rows("SELECT * FROM action_audit WHERE outcome='allowed'").length);
    return { provider: "openai", model: "fixture", effort: req.effort, text: JSON.stringify({
      body: "Synthetic draft only.", evidence: [{ start, end: start + text.length, text }] }),
      receipt: { providerRequestId: "fixture", inputTokens: 10, outputTokens: 4, accountedUSD: 0.01, accounting: "conservative-upper-bound" } };
  }));
  const response = await f.request(route, intent); assert.equal(response.status, 200);
  const draft = await response.json();
  assert.equal(draft.body, "Synthetic draft only.");
  assert.equal(draft.evidence[0].text, DETAIL_BODY.slice(draft.evidence[0].start, draft.evidence[0].end));
  ready.mock.mockImplementation(async () => false);
  assert.deepEqual(await (await f.request(route, intent)).json(), draft);
  const exact = { ...f.intent, draftHash: draft.draftHash };
  assert.deepEqual(await (await f.request(route + "/read", exact)).json(), draft);
  assert.notEqual((await f.request(route + "/read", { ...exact, draft: { ...draft.draft, revisionId: "wrong" } })).status, 200);
  assert.equal((await f.request(route + "/confirm", { ...exact, draftHash: "1".repeat(64) })).status, 404);
  const confirm = await f.request(route + "/confirm", exact); assert.equal(confirm.status, 200);
  const saved = await confirm.json(); assert.equal(saved.note.body, draft.body);
  assert.deepEqual(await (await f.request(route + "/confirm", exact)).json(), saved);
  const other = await f.connect(true, "fixture-peer"); assert.ok(other);
  assert.notEqual((await f.request(route + "/read", exact, other)).status, 200);
  await f.enroll("other-source");
  assert.equal((await f.request(route + "/confirm", exact)).status, 404);
  assert.equal(remote.mock.callCount(), 1);
  const audit = JSON.stringify(f.db.sql.rows("SELECT * FROM action_audit"));
  assert.equal(audit.includes(draft.body), false);
  assert.equal(audit.includes(text), false);
});

test("a binding withdrawn while the model is running cannot publish or disclose a draft", async t => {
  const f = await fixture(); t.after(f.close);
  t.mock.method(f.secret, "assignmentDraftReady", async () => true);
  const remote = t.mock.method(f.secret, "generateAssignmentDraft", asRpc(async () => {
    await f.enroll("different-section");
    return { text: JSON.stringify({ body: "private generated fixture", evidence: [{ start: 0, end: 1, text: DETAIL_BODY[0] }] }) };
  }));
  const requestId = "interrupted";
  const denied = await f.request(route, { ...f.intent, requestId });
  assert.equal(denied.status, 404);
  assert.doesNotMatch(await denied.text(), /private generated fixture/);
  assert.ok(!(await f.vault.listHeads(f.owner.tenantId)).some(ref => ref.artifactId.startsWith("assignment-draft/")));
  await f.enroll("canvas/course");
  const retry = await f.request(route, { ...f.intent, requestId });
  assert.equal(retry.status, 409);
  assert.equal(remote.mock.callCount(), 1);
});

test("a collected notice cannot fund an assignment draft", async t => {
  const f = await fixture("notice"); t.after(f.close);
  assert.equal((await f.request(route, f.intent)).status, 404);
});
