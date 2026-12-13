// DP04.27: a generation the student's own AI key cannot pay for (the provider rejected or revoked the key, or the
// gateway's own key check refused it) is answered as the key's problem: 424 {code:"ai_key_refused", reason}, never the
// generic 503 that tells the student to retry. No draft is stored and nothing of the key or the model text is disclosed.
import assert from "node:assert/strict";
import test from "node:test";
import { courseKeyOf, TimetableStore } from "../workers/collector/src/timetable.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import { ModelFault } from "../packages/contracts/src/model.js";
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

for (const reason of ["reauth_required", "budget_wait"] as const) {
  test(`an assignment draft refused by the student's own key (${reason}) names the key, not a retry`, async t => {
    const f = await fixture(); t.after(f.close);
    t.mock.method(f.secret, "assignmentDraftReady", async () => true);
    const remote = t.mock.method(f.secret, "generateAssignmentDraft", asRpc(async () => { throw new ModelFault(reason, "synthetic key refusal"); }));
    const response = await f.request(route, { ...f.intent, requestId: "key-" + reason });
    assert.equal(response.status, 424);
    assert.deepEqual(await response.json(), { code: "ai_key_refused", reason });
    assert.equal(remote.mock.callCount(), 1);
    assert.ok(!(await f.vault.listHeads(f.owner.tenantId)).some(ref => ref.artifactId.startsWith("assignment-draft/")));
  });
}
