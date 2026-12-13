import assert from "node:assert/strict";
import test from "node:test";
import type { AutomationRegistration, ManualSequence } from "../packages/contracts/src/automation-proposal.js";
import {
  confirmProposal, detectAutomationProposals, editProposal, registrationHash, schedulableRegistrations,
} from "../packages/core/src/automation-proposals.js";

const NOW = Date.parse("2026-12-13T12:00:00Z");
const student = { tenantId: "ssu", userId: "u1" };
const seq = (sequenceId: string, sessionId: string, over: Partial<ManualSequence> = {}): ManualSequence => ({
  ...student, sessionId, sequenceId, completedAt: "2026-12-10T09:00:00Z", trigger: "new-notice",
  scope: { courseId: "c-101", notebookId: null },
  actions: [{ actionId: "notice.summarize", params: { language: "ko" } }, { actionId: "notebook.append", params: { section: "week" } }],
  ...over,
});
const three = [seq("q1", "s1"), seq("q2", "s1"), seq("q3", "s2")];

function proposal() {
  const [p] = detectAutomationProposals(three, NOW);
  assert.ok(p);
  return p;
}
function enabled(p = proposal()) {
  const r = confirmProposal(p, { kind: "enable", proposalId: p.proposalId, revision: p.revision, registrationHash: p.registrationHash }, student, NOW);
  if (!r.ok) throw new Error("expected registration, got " + r.reason);
  return r.registration;
}

test("three comparable completed sequences across two sessions become one proposal", () => {
  const [p, ...rest] = detectAutomationProposals(three, NOW);
  assert.equal(rest.length, 0);
  assert.ok(p);
  assert.deepEqual(p.evidenceSequenceIds, ["q1", "q2", "q3"]);
  assert.equal(p.revision, 1);
  assert.equal(p.terms.maxPaidCallsPerRun, 0);
  assert.equal(p.terms.expiresAt, "2027-01-12T12:00:00.000Z");
  assert.match(p.registrationHash, /^[a-f0-9]{64}$/);
});

test("below the thresholds, or for incomparable or unreleased work, nothing is proposed", () => {
  assert.deepEqual(detectAutomationProposals(three.slice(0, 2), NOW), []);
  assert.deepEqual(detectAutomationProposals([seq("q1", "s1"), seq("q2", "s1"), seq("q3", "s1")], NOW), []);
  assert.deepEqual(detectAutomationProposals([...three.slice(0, 2), seq("q3", "s2", { completedAt: null })], NOW), []);
  assert.deepEqual(detectAutomationProposals([...three.slice(0, 2), seq("q3", "s2", { scope: { courseId: "c-202", notebookId: null } })], NOW), []);
  assert.deepEqual(detectAutomationProposals([...three.slice(0, 2), seq("q3", "s2", { userId: "u2" })], NOW), []);
  const unreleased = { actions: [{ actionId: "assignment.submit", params: {} }] };
  assert.deepEqual(detectAutomationProposals(three.map(s => ({ ...s, ...unreleased })), NOW), []);
  const badParam = { actions: [{ actionId: "notice.summarize", params: { recipient: "all" } }] };
  assert.deepEqual(detectAutomationProposals(three.map(s => ({ ...s, ...badParam })), NOW), []);
});

test("repeated manual behavior alone schedules nothing", () => {
  const many = Array.from({ length: 20 }, (_, i) => seq("q" + i, "s" + (i % 4)));
  const proposals = detectAutomationProposals(many, NOW);
  assert.equal(proposals.length, 1);
  assert.deepEqual(Object.keys(proposals[0]!).sort(), [
    "evidenceSequenceIds", "proposalId", "registrationHash", "revision", "tenantId", "terms", "userId",
  ]);
  assert.deepEqual(schedulableRegistrations([], NOW), []);
  const unconfirmed = { proposal: proposals[0]!, confirmedByUserId: "", confirmedAt: "", registrationHash: "" };
  assert.deepEqual(schedulableRegistrations([unconfirmed], NOW), []);
});

test("only the student's exact confirmation of that revision registers it", () => {
  const p = proposal();
  const exact = { kind: "enable" as const, proposalId: p.proposalId, revision: p.revision, registrationHash: p.registrationHash };
  const refuse = (decision: typeof exact | { kind: "dismiss"; proposalId: string; revision: number }, who = student, at = NOW) => {
    const r = confirmProposal(p, decision, who, at);
    return r.ok ? "registered" : r.reason;
  };
  assert.equal(refuse({ ...exact, registrationHash: "0".repeat(64) }), "hash-mismatch");
  assert.equal(refuse({ ...exact, revision: 2 }), "stale-revision");
  assert.equal(refuse({ ...exact, proposalId: "auto-other" }), "wrong-proposal");
  assert.equal(refuse(exact, { tenantId: "ssu", userId: "u2" }), "wrong-user");
  assert.equal(refuse(exact, { tenantId: "other", userId: "u1" }), "wrong-user");
  assert.equal(refuse(exact, student, Date.parse(p.terms.expiresAt) + 1), "expired");
  assert.equal(refuse({ kind: "dismiss", proposalId: p.proposalId, revision: 1 }), "dismissed");
  const reg = enabled(p);
  assert.equal(reg.confirmedByUserId, "u1");
  assert.equal(reg.confirmedAt, "2026-12-13T12:00:00.000Z");
  assert.deepEqual(schedulableRegistrations([reg], NOW), [reg]);
  assert.deepEqual(schedulableRegistrations([reg], Date.parse(p.terms.expiresAt) + 1), []);
});

test("an edit is a new revision that needs a new confirmation", () => {
  const p = proposal();
  const broader = editProposal(p, { scope: { courseId: null, notebookId: null } });
  assert.equal(broader.revision, 2);
  assert.notEqual(broader.registrationHash, p.registrationHash);
  const old = confirmProposal(broader, { kind: "enable", proposalId: p.proposalId, revision: 1, registrationHash: p.registrationHash }, student, NOW);
  assert.deepEqual(old, { ok: false, reason: "stale-revision" });
  const replayHash = confirmProposal(broader, { kind: "enable", proposalId: p.proposalId, revision: 2, registrationHash: p.registrationHash }, student, NOW);
  assert.deepEqual(replayHash, { ok: false, reason: "hash-mismatch" });
  assert.equal(enabled(broader).proposal.revision, 2);
  assert.throws(() => editProposal(p, { actions: [{ actionId: "assignment.submit", params: {} }] }), /not a released template/);
  assert.throws(() => editProposal(p, { trigger: "hourly" as never }), /not a released template/);
});

test("a registration whose terms changed after confirmation is never schedulable", () => {
  const reg = enabled();
  const widened: AutomationRegistration = {
    ...reg, proposal: { ...reg.proposal, terms: { ...reg.proposal.terms, maxPaidCallsPerRun: 5 } },
  };
  assert.deepEqual(schedulableRegistrations([widened], NOW), []);
  const rehashed: AutomationRegistration = {
    ...widened, proposal: { ...widened.proposal, registrationHash: registrationHash(widened.proposal) },
  };
  assert.deepEqual(schedulableRegistrations([rehashed], NOW), []);
});

test("the registration hash is deterministic and independent of key order", () => {
  const p = proposal();
  const reordered = {
    ...p, terms: { ...p.terms, actions: p.terms.actions.map(a => ({ params: { ...a.params }, actionId: a.actionId })) },
  };
  assert.equal(registrationHash(reordered), p.registrationHash);
  assert.deepEqual(detectAutomationProposals([...three].reverse(), NOW), [p]);
});
