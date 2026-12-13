// U113: an assignment draft that cannot start says why. At the daily cap the refusal is typed from the paid counter to
// the route (429 daily_cap_reached with the counter's own next day start); with no AI key saved the route says so
// (424 key_missing). Both are refused before any paid call, which is what lets the student be told nothing was charged.
import assert from "node:assert/strict";
import test from "node:test";
import { courseKeyOf, TimetableStore } from "../workers/collector/src/timetable.js";
import { timetableOverviewPort } from "../workers/collector/src/student-timetable-overview.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import { DailyCapReached, ModelFault } from "../packages/contracts/src/model.js";
import { unwrapDomainReply } from "../packages/contracts/src/domain-paid.js";
import { paidReply } from "../workers/gateway/src/durable/domain-paid-funding.js";
import { billingDay, nextBillingDayStart } from "../workers/gateway/src/durable/student-payer-binding.js";
import { SqlitePaidCounter } from "../packages/vault/src/paid-counter.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { sourceDetailFixture } from "./student-source-detail-fixture.js";

test("the paid counter refuses today's spend over the cap as DailyCapReached, before the call is made", async () => {
  const { sql } = nodeSqlitePort();
  const counter = new SqlitePaidCounter(sql, "tenant-a", () => "2026-12-14", { capUSD: 1, now: () => 1 });
  let calls = 0;
  await counter.run(0.9, async () => { calls++; return { value: "first", accountedUSD: 0.9 }; });
  await assert.rejects(counter.run(0.5, async () => { calls++; return { value: "second", accountedUSD: 0.5 }; }),
    (error: unknown) => error instanceof DailyCapReached && error.code === "budget_wait");
  assert.equal(calls, 1, "the refused call was never dispatched");
});

test("the cap keeps its type across the Workers RPC reply, and every other refusal stays a plain budget_wait", async () => {
  const capped = await paidReply(async () => { throw new DailyCapReached(); });
  assert.deepEqual(capped, { ok: false, code: "daily_cap_reached" });
  assert.throws(() => unwrapDomainReply(capped), (error: unknown) => error instanceof DailyCapReached);
  const plain = await paidReply(async () => { throw new ModelFault("budget_wait", "route frozen"); });
  assert.deepEqual(plain, { ok: false, code: "budget_wait" });
  assert.throws(() => unwrapDomainReply(plain), (error: unknown) => error instanceof ModelFault && !(error instanceof DailyCapReached));
});

test("resetsAt is the first instant the paid counter's own billing day changes", () => {
  for (const now of [Date.parse("2026-12-13T22:40:00Z"), Date.parse("2026-12-14T14:59:59.999Z"), Date.parse("2026-12-14T15:00:00Z")]) {
    const at = Date.parse(nextBillingDayStart(now));
    assert.notEqual(billingDay.format(at), billingDay.format(now), "a new billing day has begun at resetsAt");
    assert.equal(billingDay.format(at - 1), billingDay.format(now), "and not one millisecond earlier");
  }
  assert.equal(nextBillingDayStart(Date.parse("2026-12-13T22:40:00Z")), "2026-12-14T15:00:00.000Z", "Asia/Seoul midnight today");
});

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
const noDraft = async (f: Awaited<ReturnType<typeof fixture>>) =>
  assert.ok(!(await f.vault.listHeads(f.owner.tenantId)).some(ref => ref.artifactId.startsWith("assignment-draft/")));

test("a draft refused at the daily cap answers 429 daily_cap_reached with the counter's next day start", async t => {
  const f = await fixture(); t.after(f.close);
  t.mock.method(f.secret, "assignmentDraftReady", async () => true);
  t.mock.method(f.secret, "generateAssignmentDraft", async () => ({ ok: false, code: "daily_cap_reached" }));
  const before = Date.now();
  const response = await f.request(route, { ...f.intent, requestId: "capped" });
  assert.equal(response.status, 429);
  const body = await response.json();
  assert.deepEqual(Object.keys(body).sort(), ["code", "resetsAt"]);
  assert.equal(body.code, "daily_cap_reached");
  assert.ok([nextBillingDayStart(before), nextBillingDayStart(Date.now())].includes(body.resetsAt));
  await noDraft(f);
});

test("with no AI key saved and no other funding the draft is refused as key_missing, never sent to a model", async t => {
  const f = await fixture(); t.after(f.close);
  t.mock.method(f.secret, "assignmentDraftReady", async () => false);
  t.mock.method(f.secret, "studentAiKeyView", async () => ({ status: "none" }));
  const generate = t.mock.method(f.secret, "generateAssignmentDraft", async () => { throw new Error("must not be called"); });
  const response = await f.request(route, { ...f.intent, requestId: "no-key" });
  assert.equal(response.status, 424);
  assert.deepEqual(await response.json(), { code: "ai_key_refused", reason: "key_missing" });
  assert.equal(generate.mock.callCount(), 0);
  await noDraft(f);
});

test("a saved key that is not usable right now is not called missing: the route keeps its 503", async t => {
  const f = await fixture(); t.after(f.close);
  t.mock.method(f.secret, "assignmentDraftReady", async () => false);
  t.mock.method(f.secret, "studentAiKeyView", async () => ({ status: "connected", models: [], credits: null }));
  assert.equal((await f.request(route, { ...f.intent, requestId: "saved-key" })).status, 503);
});
