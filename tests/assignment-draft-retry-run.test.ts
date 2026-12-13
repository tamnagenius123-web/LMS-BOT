import assert from "node:assert/strict";
import test from "node:test";
import { ModelFault, type ModelRequest, type ModelResult } from "../packages/contracts/src/model.js";
import { hashValue } from "../packages/core/src/collection.js";
import { parseRunHistory } from "../packages/vault/src/run-history.js";
import { courseKeyOf, TimetableStore } from "../workers/collector/src/timetable.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import gateway from "../workers/gateway/src/index.js";
import { asRpc } from "./secret-rpc.js";
import { DETAIL_BODY, DETAIL_ORIGIN, sourceDetailFixture } from "./student-source-detail-fixture.js";

// TF01.3: a failed assignment draft is retried by the student as a new request in the same logical run. The spent
// request is never sent to the model again (never charged twice); the retry names it with `retryOf`.
test("a student retry after a failed draft opens a new request in the same logical run; the spent request is never re-sent", async t => {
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
  let calls = 0;
  t.mock.method(secret, "generateAssignmentDraft", asRpc(async (_t: string, _u: string, req: ModelRequest): Promise<ModelResult> => {
    calls += 1;
    if (calls === 1) throw new ModelFault("provider_failed", "upstream 500");
    return { provider: "openai", model: "fixture-model", effort: req.effort,
      text: JSON.stringify({ body: "Draft.", evidence: [{ start, end: start + text.length, text }] }),
      receipt: { providerRequestId: "fixture", inputTokens: 10, outputTokens: 4, accountedUSD: 0.5, accounting: "conservative-upper-bound" },
      settled: { route: "openai-api-key", settledUSD: 0.004, native: null, inputTokens: 10, outputTokens: 4 } };
  }));
  const route = "/api/student/assignment-drafts", intent = { courseId, assignment: { artifactId: f.source.artifactId, revisionId: f.source.revisionId } };
  assert.equal((await f.request(route, { ...intent, requestId: "first-1" })).status, 503);
  assert.equal((await f.request(route, { ...intent, requestId: "first-1" })).status, 409, "the spent request is refused, not re-sent");
  assert.equal(calls, 1);
  assert.equal((await f.request(route, { ...intent, requestId: "first-1", retryOf: "first-1" })).status, 400, "a retry names another request");
  const retried = await f.request(route, { ...intent, requestId: "retry-2", retryOf: "first-1" });
  assert.equal(retried.status, 200);
  assert.equal(calls, 2);
  const logical = "assignment-draft-request:" + await hashValue([f.owner.userId, "first-1", null]);
  assert.deepEqual(f.authorities.state.sql.rows("SELECT outcome, logical_run FROM task_runs ORDER BY rowid").map(r => [r.outcome, r.logical_run]),
    [["failure", logical], ["success", logical]]);
  const runs = await gateway.fetch(new Request(DETAIL_ORIGIN + "/api/student/runs", { headers: { cookie: f.cookie } }), f.env);
  const view = parseRunHistory(await runs.json())!;
  assert.equal(view.runs.length, 1, "one logical run");
  assert.deepEqual(view.runs[0]!.attempts.map(a => [a.outcome, a.failureCause]), [["failure", "provider_error"], ["success", null]]);
  assert.equal(view.runs[0]!.outcome, "success");
});
