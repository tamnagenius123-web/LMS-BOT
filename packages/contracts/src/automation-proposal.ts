// Automation proposals (AU01; PRIME memo section 6.3). Repeated manual
// behavior can only produce a proposal. A proposal becomes an
// automation registration (FO01 application object
// "automation_registration") only when the student confirms the exact
// registration hash of that proposal revision. Any edit makes a new
// revision with a new hash, which needs its own confirmation. Nothing
// here schedules or dispatches; binding a registration to the
// scheduler and gateway is AU02.

/** Released trigger templates. A proposal may name only these. */
export const AUTOMATION_TRIGGERS = ["new-notice", "new-assignment", "weekly"] as const;
export type AutomationTrigger = (typeof AUTOMATION_TRIGGERS)[number];

/** Released action templates: action ID and the parameter names it accepts. */
export const AUTOMATION_ACTIONS: Readonly<Record<string, readonly string[]>> = {
  "notice.summarize": ["language"],
  "assignment.draft-outline": ["length"],
  "notebook.append": ["section"],
};

export interface AutomationScope {
  readonly courseId: string | null;
  readonly notebookId: string | null;
}

/** One completed or abandoned manual sequence the student performed. */
export interface ManualSequence {
  readonly tenantId: string;
  readonly userId: string;
  readonly sessionId: string;
  readonly sequenceId: string;
  readonly completedAt: string | null;
  readonly trigger: AutomationTrigger;
  readonly scope: AutomationScope;
  readonly actions: readonly AutomationAction[];
}

export interface AutomationAction {
  readonly actionId: string;
  readonly params: Readonly<Record<string, string>>;
}

/** The fields the student sees and the hash binds (memo section 6.3 list). */
export interface AutomationTerms {
  readonly trigger: AutomationTrigger;
  readonly scope: AutomationScope;
  readonly actions: readonly AutomationAction[];
  readonly allowedVariants: readonly string[];
  readonly maxRunsPerWeek: number;
  readonly maxPaidCallsPerRun: number;
  readonly expiresAt: string;
  readonly postconditions: readonly string[];
  /** Fixed: an unknown external outcome is reconciled before any retry (OR03). */
  readonly onUnknownOutcome: "reconcile-before-retry";
}

export interface AutomationProposal {
  readonly tenantId: string;
  readonly userId: string;
  readonly proposalId: string;
  readonly revision: number;
  readonly terms: AutomationTerms;
  /** The manual sequences that motivated the proposal (traceable origin). */
  readonly evidenceSequenceIds: readonly string[];
  /** SHA-256 over the canonical binding of tenant, user, proposal, revision and terms. */
  readonly registrationHash: string;
}

/** The student's answer on the Enable / Edit / Dismiss card. */
export type ProposalDecision =
  | { readonly kind: "enable"; readonly proposalId: string; readonly revision: number; readonly registrationHash: string }
  | { readonly kind: "dismiss"; readonly proposalId: string; readonly revision: number };

export interface AutomationRegistration {
  readonly proposal: AutomationProposal;
  readonly confirmedByUserId: string;
  readonly confirmedAt: string;
  readonly registrationHash: string;
}

export type ConfirmationRefusal =
  | "wrong-user" | "wrong-proposal" | "stale-revision" | "hash-mismatch" | "expired" | "not-released" | "dismissed";

/** Detection thresholds (PRIME memo section 6.3 example, recorded in the AU01 decision row). */
export const DETECTION = { minSequences: 3, minSessions: 2 } as const;

/** Conservative terms a detected proposal starts from; the student may edit them. */
export const PROPOSAL_DEFAULTS = { maxRunsPerWeek: 7, maxPaidCallsPerRun: 0, expiresAfterDays: 30, postconditions: ["readback"] } as const;
