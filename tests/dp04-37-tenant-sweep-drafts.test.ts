// DP04.37 check 1, slice 3c: assignment drafts. Two students over the source-detail fixture (real gateway handler,
// in-memory vault, synthetic collected assignment; the student's own model route is a fake RPC). A generates a draft and
// saves it as a course note; B, enrolled in the same course, aims A's assignment pin and A's draft hash and pin at every
// assignment-draft operation and must get the answer for an id that does not exist. A's draft and note are unchanged.
import assert from "node:assert/strict";
import test from "node:test";
import type { ModelRequest, ModelResult } from "../packages/contracts/src/model.js";
import { courseKeyOf, TimetableStore } from "../workers/collector/src/timetable.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import { asRpc } from "./secret-rpc.js";
import { DETAIL_BODY, sourceDetailFixture } from "./student-source-detail-fixture.js";

const route = "/api/student/assignment-drafts";

test("DP04.37 (1) assignment drafts: B aiming A's assignment and draft gets the missing-id answer; A's draft is unchanged", async t => {
  const term = "2099-1", courseCode = "SYN", section = "01", courseId = courseKeyOf(term, courseCode, section);
  const f = await sourceDetailFixture(courseId, "assignment"); t.after(f.close);
  const timetable = new TimetableStore(f.vault, { now: () => "2099-01-01T00:00:00Z", release: "fixture" });
  const enroll = (owner: { tenantId: string; userId: string }) => timetable.sync({ ...owner, term, syncId: crypto.randomUUID(),
    capture: { sourceLocator: "fixture:course", records: [{ courseCode, section, title: "Synthetic", meetings: [] }] },
    mappings: [{ term, courseCode, section, service: "canvas", sourceId: "canvas/course" }] });
  await enroll(f.owner);
  f.env.STUDENT_OVERVIEW = timetableOverviewPort(timetable, term);
  const b = await f.connect(true, "synthetic-peer"); assert.ok(b);
  const bTenant = "app:" + b.slice(b.indexOf("=") + 1, b.indexOf("=") + 33);
  await enroll({ tenantId: bTenant, userId: bTenant });

  // A's own model route: a fake RPC on each student's secret authority, ready and answering from the original's text.
  const text = "기말고사 안내", start = DETAIL_BODY.indexOf(text);
  for (const tenant of [f.owner.tenantId, bTenant]) {
    const secret = f.env.USER_SECRET!.get(f.env.USER_SECRET!.idFromName(await authorityName("secret", tenant)));
    t.mock.method(secret, "assignmentDraftReady", async () => true);
    t.mock.method(secret, "generateAssignmentDraft", asRpc(async (_t: string, _u: string, req: ModelRequest): Promise<ModelResult> => ({
      provider: "openai", model: "fixture", effort: req.effort,
      text: JSON.stringify({ body: "Synthetic draft only.", evidence: [{ start, end: start + text.length, text }] }),
      receipt: { providerRequestId: "fixture", inputTokens: 1, outputTokens: 1, accountedUSD: 0.01, accounting: "conservative-upper-bound" } })));
  }
  const assignment = { artifactId: f.source.artifactId, revisionId: f.source.revisionId };
  const generated = await f.request(route, { requestId: "a-1", courseId, assignment });
  assert.equal(generated.status, 200);
  const draft = await generated.json() as { draftHash: string; draft: { artifactId: string; revisionId: string } };
  const exact = { courseId, assignment, draftHash: draft.draftHash, draft: draft.draft };
  const saved = await (await f.request(route + "/confirm", { ...exact, requestId: "a-2" })).json();
  const aView = async () => [await (await f.request(route + "/read", { ...exact, requestId: "a-r" })).json(),
    await (await f.request("/api/student/course-notes", { requestId: "a-n", courseId, action: "list" })).json()];
  const before = await aView();
  assert.ok(saved.note, "A's draft is saved as A's note");

  const answer = async (body: object, path = route) => { const r = await f.request(path, body, b); return { status: r.status, body: await r.text() }; };
  const same = async (label: string, withA: object, missing: object, path = route) => {
    const theirs = await answer(withA, path), none = await answer(missing, path);
    await t.test(`${label} (${theirs.status})`, () => assert.deepEqual(theirs, none, label));
  };
  const missingPin = { artifactId: assignment.artifactId.replace(/[^/]+$/, "missing-item"), revisionId: "0".repeat(64) };
  const missingHash = "1".repeat(64);
  await same("generate: A's assignment pin", { requestId: "b-1", courseId, assignment }, { requestId: "b-2", courseId, assignment: missingPin });
  for (const op of ["/read", "/confirm", "/refine"]) {
    // /refine takes no draft pin (its schema is strict), /read and /confirm may carry one: same shape on both sides.
    const pin = op === "/refine" ? {} : { draft: draft.draft };
    await same(`${op}: A's assignment pin and draft hash`, { requestId: "b" + op, courseId, assignment, draftHash: draft.draftHash, ...pin },
      { requestId: "b" + op + "x", courseId, assignment, draftHash: missingHash, ...pin }, route + op);
  }
  await same("/read: A's draft hash with a missing assignment", { requestId: "b-r", courseId, assignment: missingPin, draftHash: draft.draftHash },
    { requestId: "b-r2", courseId, assignment: missingPin, draftHash: missingHash }, route + "/read");
  await t.test("A's draft and note are unchanged", async () => assert.deepEqual(await aView(), before));
});
