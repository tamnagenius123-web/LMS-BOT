import assert from "node:assert/strict";
import test from "node:test";
import type { ResponseLogEntry } from "../packages/contracts/src/exam-prep.js";
import type { LearnerEntryData } from "../packages/contracts/src/learner-memory.js";
import type { Decision, DecisionPort, DecisionRequest } from "../packages/contracts/src/model.js";
import type { StudyCandidate, StudyDeadline } from "../packages/contracts/src/study-plan.js";
import { feasiblePlanGate, planStudy, topicMastery } from "../packages/core/src/study-plan.js";
import { responseEntry, validatedItemsFor } from "./exam-items-fixture.js";

// SK06 — study-plan ordering through the Decider facade. Synthetic signals; fake DecisionPort.
const receipt = { providerRequestId: "d", inputTokens: 1, outputTokens: 1, accountedUSD: 0.0001, accounting: "conservative-upper-bound" as const };
const log = (topic: string, outcome: ResponseLogEntry["outcome"], answeredAt = "2026-11-29T10:00:00+09:00"): ResponseLogEntry =>
  responseEntry({ itemId: `x/${topic}/${outcome}/${answeredAt}`, outcome, answeredAt, topic, kind: "quiz" });
const mastery = (logs: ResponseLogEntry[]) => topicMastery(logs, validatedItemsFor(logs));
const withLogs = (logs: ResponseLogEntry[]) => ({ ...base, logs, items: validatedItemsFor(logs) });
const candidates: StudyCandidate[] = [
  { id: "graphs", topic: "graph search", courseKey: "CS201", syllabusOrder: 2 },
  { id: "sorting", topic: "sorting", courseKey: "CS201", syllabusOrder: 1 },
  { id: "limits", topic: "limits", courseKey: "MATH101", syllabusOrder: 1 },
];
const deadlines: StudyDeadline[] = [
  { courseKey: "MATH101", date: "2026-12-02", eventKey: "e-math", status: "confirmed" },
  { courseKey: "CS201", date: "2026-11-01", eventKey: "e-past", status: "confirmed" },
  { courseKey: "CS201", date: "2026-12-01", eventKey: "e-proposed", status: "proposed" },
];
const entry = (statement: string, lifecycle: LearnerEntryData["lifecycle"]) =>
  ({ statement, lifecycle, scope: { kind: "course", courseKey: "CS201" } }) as Pick<LearnerEntryData, "statement" | "lifecycle" | "scope">;
const memory = [entry("Prefers worked examples before quizzes", "confirmed"), entry("Struggles with recursion", "proposed")];

class FakeDecider implements DecisionPort {
  readonly requests: DecisionRequest[] = [];
  constructor(private readonly pick: (r: DecisionRequest) => string) {}
  async choose(request: DecisionRequest): Promise<Decision> {
    this.requests.push(request);
    return { choiceId: this.pick(request), rationale: "r", receipt };
  }
}
const base = { tenantId: "tenant-a", runId: "run-1", today: "2026-11-30", candidates, deadlines, memory };

test("topic mastery counts outcomes per topic and keeps the latest answer time", () => {
  assert.deepEqual(mastery([log("sorting", "correct"), log("sorting", "incorrect", "2026-11-30T09:00:00+09:00"), log("sorting", "skipped")]), [
    { topic: "sorting", attempts: 3, correct: 1, incorrect: 1, skipped: 1, accuracy: 0.5, lastAnsweredAt: "2026-11-30T09:00:00+09:00" }]);
});

test("the Decider orders every candidate over mastery, upcoming confirmed deadlines and confirmed memory only", async () => {
  const port = new FakeDecider(r => r.choices[r.choices.length - 1]!.id);
  const plan = await planStudy(withLogs([log("graph search", "incorrect"), log("sorting", "correct")]), { port });
  assert.equal(plan.status, "decided");
  assert.deepEqual(plan.order.map(s => s.candidateId), ["graphs", "sorting", "limits"]);
  assert.equal(plan.basis, "mastery+deadlines+memory");
  assert.equal(port.requests.length, 2, "the last remaining candidate needs no decision");
  assert.deepEqual(port.requests.map(r => r.requestId), ["run-1/plan-0", "run-1/plan-1"]);
  const state = port.requests[0]!.state as { candidates: { id: string; mastery: unknown; nextDeadline: unknown }[]; confirmedMemory: unknown[] };
  assert.deepEqual(state.candidates.find(c => c.id === "graphs")!.mastery, { attempts: 1, correct: 0, incorrect: 1, skipped: 0, accuracy: 0, lastAnsweredAt: "2026-11-29T10:00:00+09:00" });
  assert.equal(state.candidates.find(c => c.id === "graphs")!.nextDeadline, null, "past and proposed events are not deadlines");
  assert.deepEqual(state.candidates.find(c => c.id === "limits")!.nextDeadline, { date: "2026-12-02", eventKey: "e-math" });
  assert.deepEqual(state.confirmedMemory, [{ statement: "Prefers worked examples before quizzes", scope: { kind: "course", courseKey: "CS201" } }]);
  assert.equal(plan.order[0]!.decision?.rationale, "r");
});

test("with no response data the plan says it runs on deadlines and syllabus order", async () => {
  const plan = await planStudy(withLogs([]), { port: new FakeDecider(r => r.choices[0]!.id) });
  assert.equal(plan.basis, "deadlines+syllabus-order");
  assert.match(plan.notice ?? "", /no exam-prep results yet/);
});

test("a missing Decider or a choice outside the remaining candidates falls closed to the user's choice", async () => {
  const none = await planStudy(withLogs([]), { port: null });
  assert.deepEqual([none.status, none.reason, none.order.length], ["user_choice_required", "decider_unavailable", 0]);
  let n = 0;
  const bad = await planStudy(withLogs([]), { port: new FakeDecider(r => (n++ === 0 ? r.choices[0]!.id : "graphs-again")) });
  assert.deepEqual([bad.status, bad.reason, bad.order.length], ["user_choice_required", "invalid_choice", 1]);
  assert.equal(bad.remaining.length, 2);
});

// SK06.1 (memo SK06.N1): cold-start next study and the FeasiblePlanGate.
const page = (id: string, week: string) => ({ artifactId: `study-page/${id}`, revisionId: "r1", title: `${id} 복습`, weekKey: week });
const cited: StudyCandidate[] = candidates.map(c => ({ ...c, evidence: page(c.id, `2026-W4${c.syllabusOrder}`) }));
const cold = { ...base, candidates: cited, logs: [], items: [], memory: [], deadlinesFresh: true };

test("SK06.1: each entry shows its nearest upcoming deadline (confirmed, else a labelled candidate), never a past one, and cites its study page", async () => {
  const plan = await planStudy(cold, { port: null });
  assert.deepEqual([plan.status, plan.reason, plan.basis, plan.deadlines, plan.timeBox], ["user_choice_required", "decider_unavailable", "deadlines+syllabus-order", "known", null]);
  assert.deepEqual(plan.remaining.map(e => [e.id, e.deadline?.date ?? null, e.deadline?.status ?? null]),
    [["limits", "2026-12-02", "confirmed"], ["sorting", "2026-12-01", "candidate"], ["graphs", "2026-12-01", "candidate"]]);
  assert.ok(plan.remaining.every(e => e.evidence?.artifactId.startsWith("study-page/")), "every action cites its study page");
  assert.ok(plan.remaining.every(e => e.deadline === null || e.deadline.eventKey !== "e-past"), "the past deadline is never attached");
  assert.deepEqual(feasiblePlanGate(plan, cold), []);
});

test("SK06.1: a stale calendar read makes deadlines unknown; the order falls back to week order and no deadline is shown", async () => {
  const stale = { ...cold, deadlinesFresh: false };
  const plan = await planStudy(stale, { port: null });
  assert.equal(plan.deadlines, "unknown");
  assert.deepEqual(plan.remaining.map(e => [e.id, e.deadline]), [["limits", null], ["sorting", null], ["graphs", null]]);
  assert.deepEqual(feasiblePlanGate(plan, stale), []);
});

test("SK06.1 FeasiblePlanGate refuses a weakness with no responses, an action after its deadline, invented availability and stale deadlines shown as known", async () => {
  const plan = await planStudy(cold, { port: null });
  const first = plan.remaining[0]!;
  assert.match(feasiblePlanGate({ ...plan, basis: "mastery+deadlines+memory" }, cold).join("\n"), /weakness .*no responses/);
  assert.match(feasiblePlanGate({ ...plan, remaining: [{ ...first, deadline: { date: "2026-11-01", eventKey: "e-past", status: "confirmed" } }] }, cold).join("\n"),
    /after its deadline/);
  assert.match(feasiblePlanGate({ ...plan, timeBox: { minutes: 50 } }, cold).join("\n"), /availability/);
  assert.match(feasiblePlanGate(plan, { ...cold, deadlinesFresh: false }).join("\n"), /stale/);
  assert.match(feasiblePlanGate({ ...plan, remaining: [{ ...first, evidence: undefined }] }, cold).join("\n"), /cites no study page/);
});
