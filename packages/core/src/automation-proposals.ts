import { createHash } from "node:crypto";
import {
  AUTOMATION_ACTIONS, AUTOMATION_TRIGGERS, DETECTION, PROPOSAL_DEFAULTS,
  type AutomationProposal, type AutomationRegistration, type AutomationTerms, type ConfirmationRefusal,
  type ManualSequence, type ProposalDecision,
} from "../../contracts/src/automation-proposal.js";

// Automation proposals (AU01; PRIME memo section 6.3). The detector
// turns repeated manual work into proposals and nothing else: it never
// returns a registration, never writes a learner memory claim and never
// schedules. A registration exists only after the student confirms the
// exact registration hash of the current revision, and the scheduler
// list re-derives that hash, so terms changed after confirmation are
// never schedulable.

const DAY_MS = 24 * 60 * 60 * 1000;

function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
    entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return "{" + entries.map(([k, v]) => JSON.stringify(k) + ":" + canonical(v)).join(",") + "}";
  }
  return JSON.stringify(value);
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export function registrationHash(p: Omit<AutomationProposal, "registrationHash" | "evidenceSequenceIds">): string {
  return sha256(canonical({ tenantId: p.tenantId, userId: p.userId, proposalId: p.proposalId, revision: p.revision, terms: p.terms }));
}

function released(terms: Pick<AutomationTerms, "trigger" | "actions">): boolean {
  if (!(AUTOMATION_TRIGGERS as readonly string[]).includes(terms.trigger) || terms.actions.length === 0) return false;
  return terms.actions.every(action => {
    const allowed = Object.hasOwn(AUTOMATION_ACTIONS, action.actionId) ? AUTOMATION_ACTIONS[action.actionId] : undefined;
    return allowed !== undefined && Object.keys(action.params).every(name => allowed.includes(name));
  });
}

function sealed(p: Omit<AutomationProposal, "registrationHash">): AutomationProposal {
  return { ...p, registrationHash: registrationHash(p) };
}

export function detectAutomationProposals(sequences: readonly ManualSequence[], nowMs: number): AutomationProposal[] {
  const groups = new Map<string, ManualSequence[]>();
  for (const s of sequences) {
    if (s.completedAt === null || !released(s)) continue;
    const key = canonical([s.tenantId, s.userId, s.trigger, s.scope, s.actions]);
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const proposals: AutomationProposal[] = [];
  for (const [key, group] of groups) {
    const sessions = new Set(group.map(s => s.sessionId));
    if (group.length < DETECTION.minSequences || sessions.size < DETECTION.minSessions) continue;
    const first = group[0]!;
    proposals.push(sealed({
      tenantId: first.tenantId, userId: first.userId, proposalId: "auto-" + sha256(key).slice(0, 16), revision: 1,
      terms: {
        trigger: first.trigger, scope: first.scope, actions: first.actions, allowedVariants: [],
        maxRunsPerWeek: PROPOSAL_DEFAULTS.maxRunsPerWeek, maxPaidCallsPerRun: PROPOSAL_DEFAULTS.maxPaidCallsPerRun,
        expiresAt: new Date(nowMs + PROPOSAL_DEFAULTS.expiresAfterDays * DAY_MS).toISOString(),
        postconditions: [...PROPOSAL_DEFAULTS.postconditions], onUnknownOutcome: "reconcile-before-retry",
      },
      evidenceSequenceIds: group.map(s => s.sequenceId).sort(),
    }));
  }
  return proposals.sort((a, b) => (a.proposalId < b.proposalId ? -1 : a.proposalId > b.proposalId ? 1 : 0));
}

// Edit on the card: any change is a new revision with a new hash.
export function editProposal(p: AutomationProposal, change: Partial<Omit<AutomationTerms, "onUnknownOutcome">>): AutomationProposal {
  const terms: AutomationTerms = { ...p.terms, ...change, onUnknownOutcome: "reconcile-before-retry" };
  if (!released(terms)) throw new Error("the edited automation is not a released template");
  return sealed({ ...p, revision: p.revision + 1, terms });
}

export type Confirmation =
  | { readonly ok: true; readonly registration: AutomationRegistration }
  | { readonly ok: false; readonly reason: ConfirmationRefusal };

// `principal` is the authenticated student, never a value the agent supplies.
export function confirmProposal(
  p: AutomationProposal, decision: ProposalDecision, principal: { readonly tenantId: string; readonly userId: string }, nowMs: number,
): Confirmation {
  const refuse = (reason: ConfirmationRefusal): Confirmation => ({ ok: false, reason });
  if (principal.tenantId !== p.tenantId || principal.userId !== p.userId) return refuse("wrong-user");
  if (decision.proposalId !== p.proposalId) return refuse("wrong-proposal");
  if (decision.revision !== p.revision) return refuse("stale-revision");
  if (decision.kind === "dismiss") return refuse("dismissed");
  if (!released(p.terms)) return refuse("not-released");
  if (decision.registrationHash !== p.registrationHash || registrationHash(p) !== p.registrationHash) return refuse("hash-mismatch");
  if (nowMs >= Date.parse(p.terms.expiresAt)) return refuse("expired");
  return {
    ok: true,
    registration: { proposal: p, confirmedByUserId: principal.userId, confirmedAt: new Date(nowMs).toISOString(), registrationHash: p.registrationHash },
  };
}

// What a scheduler may pin (AU02 consumes this): confirmed, unexpired,
// and the confirmed hash still re-derives from the terms it carries.
export function schedulableRegistrations(registrations: readonly AutomationRegistration[], nowMs: number): AutomationRegistration[] {
  return registrations.filter(r =>
    r.confirmedByUserId === r.proposal.userId && r.confirmedAt !== "" && released(r.proposal.terms)
    && r.registrationHash === r.proposal.registrationHash && registrationHash(r.proposal) === r.registrationHash
    && nowMs < Date.parse(r.proposal.terms.expiresAt));
}
