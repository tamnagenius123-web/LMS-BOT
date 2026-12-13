import type { TaskTypeManifest } from "./task-type-manifest.js";

// Static descriptions; they grant no execution, authorization, or paid admission.
// Dynamic fan-out stages describe templates, not runtime graph expansion.
export const NOTICE_CALENDAR: TaskTypeManifest = {
  schemaVersion: 1,
  manifestVersion: "1.0.0",
  taskType: "notice-calendar-extraction",
  inputs: ["notices", "course identity"],
  evidencePrerequisites: [
    "exact notice body",
    "course identity",
    "publication time",
    "extracted date expressions",
    "timezone assumptions",
    "source revision",
  ],
  stages: [
    { stageId: "acquire", description: "Acquire source notices and fan out per notice", execution: "deterministic", dependsOn: [] },
    { stageId: "normalize", description: "Normalize full notice bodies", execution: "deterministic", dependsOn: ["acquire"] },
    { stageId: "classify", description: "Classify each notice", execution: "reasoning", dependsOn: ["normalize"] },
    { stageId: "extract", description: "Extract events", execution: "reasoning", dependsOn: ["classify"] },
    { stageId: "match", description: "Match source identity", execution: "reasoning", dependsOn: ["extract"] },
    { stageId: "validate", description: "Validate dates and times", execution: "deterministic", dependsOn: ["match"] },
    { stageId: "candidate", description: "Generate source-linked candidates", execution: "deterministic", dependsOn: ["validate"] },
    { stageId: "deduplicate", description: "Fan in notice candidates to resolve duplicates and conflicts", execution: "deterministic", dependsOn: ["candidate"] },
    { stageId: "calendar-action", description: "Perform only authorized calendar actions", execution: "deterministic", dependsOn: ["deduplicate"] },
    { stageId: "readback", description: "Read back authorized external mutations", execution: "deterministic", dependsOn: ["calendar-action"] },
  ],
  pluginConnections: [
    "Collector",
    "Digest",
    "Browser Agent",
    "explicitly selected Gmail",
    "Google Calendar",
    "DecisionPort",
    "action gateway",
  ],
  effortProfile: "Medium",
  permittedExecutors: [
    "registered deterministic stages",
    "registered reasoning stages",
  ],
  humanGates: [
    "ambiguous dates",
    "conflicting deadlines",
    "uncertain cancellations",
    "calendar actions outside enabled synchronization policy",
  ],
  retrySemantics: {
    retry: "Retry extraction without reacquiring unchanged evidence",
    idempotency:
      "Stable calendar identities; reconcile uncertain writes before retry",
  },
  outputContracts: [
    "source-linked event candidate",
    "source-linked explicit no-event result",
    "video-derived cancellation candidate until its course event relationship is reconciled",
  ],
  observableCompletion: [
    "candidate or no-event result is source-linked",
    "every authorized mutation has an external event ID and readback",
  ],
  actionGatewayInteraction:
    "Calendar mutation requires existing gateway authorization",

  bk04Interaction:
    "Paid reasoning requires existing BK04 admission",
};

export const STUDY_PAGE: TaskTypeManifest = {
  schemaVersion: 1,
  manifestVersion: "1.0.0",
  taskType: "study-page",
  inputs: ["course inventory", "scoped notebook"],
  evidencePrerequisites: [
    "exact course materials",
    "notebook-unit mapping",
    "source revision set",
    "house-format revision",
    "relevant confirmed learner preferences",
  ],
  stages: [
    { stageId: "inventory", description: "Inventory course evidence", execution: "deterministic", dependsOn: [] },
    { stageId: "evidence-pack", description: "Build scoped evidence pack", execution: "deterministic", dependsOn: ["inventory"] },
    { stageId: "outline", description: "Generate outline", execution: "reasoning", dependsOn: ["evidence-pack"] },
    { stageId: "unit-fan-out", description: "Template for dynamic fan-out by notebook unit and source dependencies", execution: "deterministic", dependsOn: ["outline"] },
    { stageId: "synthesize", description: "Synthesize source-grounded units", execution: "reasoning", dependsOn: ["unit-fan-out"] },
    { stageId: "unit-verify", description: "Verify each dynamically scoped notebook unit", execution: "deterministic", dependsOn: ["synthesize"] },
    { stageId: "assemble", description: "Fan in verified units for assembly", execution: "deterministic", dependsOn: ["unit-verify"] },
    { stageId: "integrity", description: "Verify citations and integrity", execution: "deterministic", dependsOn: ["assemble"] },
    { stageId: "publish", description: "Publish the verified revision with approval where required", execution: "deterministic", dependsOn: ["integrity"] },
  ],
  pluginConnections: [
    "Study Worker",
    "Neural Wiki",
    "RAG",
    "document/PDF tools",
    "Python kernel",
    "house-format study-page skill",
  ],
  effortProfile: "High",
  permittedExecutors: [
    "registered deterministic stages",
    "registered reasoning stages",
  ],
  humanGates: ["publication approval where required; user may continue reading a draft"],
  retrySemantics: {
    retry: "Retry failed units only",
    idempotency:
      "Source changes invalidate affected descendants only",
  },
  outputContracts: ["study-page draft", "committed final revision"],
  observableCompletion: [
    "all required notebook units exist with complete source coverage",
    "citations resolve",
    "house format passes",
    "server-side reading progress is readable",
    "final revision is committed",
  ],
  actionGatewayInteraction:
    "Publication follows existing approval and gateway authority",

  bk04Interaction:
    "Paid synthesis requires existing BK04 admission",
};

// T-05: five independent work analyses fan in to a claim matrix; this is a
// static description, not an executor, permission, or paid admission policy.
export const ESSAY_DRAFT: TaskTypeManifest = {
  schemaVersion: 1, manifestVersion: "1.0.0", taskType: "essay-draft",
  inputs: ["assignment prompt", "five set works"],
  evidencePrerequisites: ["assignment prompt", "five set-work identities", "relevant passages",
    "citation metadata", "required length and format"],
  stages: [
    { stageId: "prompt", description: "Read assignment prompt", execution: "deterministic", dependsOn: [] },
    { stageId: "requirements", description: "Extract requirements", execution: "reasoning", dependsOn: ["prompt"] },
    { stageId: "inventory", description: "Inventory the five set works", execution: "deterministic", dependsOn: ["requirements"] },
    { stageId: "evidence-1", description: "Acquire evidence for set work 1", execution: "deterministic", dependsOn: ["inventory"] },
    { stageId: "analysis-1", description: "Analyze set work 1 independently", execution: "reasoning", dependsOn: ["evidence-1"] },
    { stageId: "evidence-2", description: "Acquire evidence for set work 2", execution: "deterministic", dependsOn: ["inventory"] },
    { stageId: "analysis-2", description: "Analyze set work 2 independently", execution: "reasoning", dependsOn: ["evidence-2"] },
    { stageId: "evidence-3", description: "Acquire evidence for set work 3", execution: "deterministic", dependsOn: ["inventory"] },
    { stageId: "analysis-3", description: "Analyze set work 3 independently", execution: "reasoning", dependsOn: ["evidence-3"] },
    { stageId: "evidence-4", description: "Acquire evidence for set work 4", execution: "deterministic", dependsOn: ["inventory"] },
    { stageId: "analysis-4", description: "Analyze set work 4 independently", execution: "reasoning", dependsOn: ["evidence-4"] },
    { stageId: "evidence-5", description: "Acquire evidence for set work 5", execution: "deterministic", dependsOn: ["inventory"] },
    { stageId: "analysis-5", description: "Analyze set work 5 independently", execution: "reasoning", dependsOn: ["evidence-5"] },
    { stageId: "claim-matrix", description: "Fan in all five work analyses into a claim matrix", execution: "reasoning", dependsOn: ["analysis-1", "analysis-2", "analysis-3", "analysis-4", "analysis-5"] },
    { stageId: "thesis", description: "Propose a thesis", execution: "reasoning", dependsOn: ["claim-matrix"] },
    { stageId: "sections", description: "Draft sections", execution: "reasoning", dependsOn: ["thesis"] },
    { stageId: "argument", description: "Integrate the argument", execution: "reasoning", dependsOn: ["sections"] },
    { stageId: "citations", description: "Verify citations", execution: "deterministic", dependsOn: ["argument"] },
    { stageId: "humanize", description: "Revise expression without inventing claims", execution: "reasoning", dependsOn: ["citations"] },
    { stageId: "document-qa", description: "Check length, structure and document readback", execution: "deterministic", dependsOn: ["humanize"] },
  ],
  pluginConnections: ["Exa/research tools", "document parser", "RAG", "Documents skill", "HZ humanizer", "VS speech style", "Python word/page checks"],
  effortProfile: "High",
  permittedExecutors: ["registered deterministic stages", "registered reasoning stages"],
  humanGates: ["thesis direction", "final draft review; submission remains the user's act"],
  retrySemantics: { retry: "Isolate failed research sources; never silently substitute missing works",
    idempotency: "Section revision invalidates affected synthesis and downstream checks" },
  outputContracts: ["essay draft in the intended document format"],
  observableCompletion: ["4–6 page draft meets structural requirements",
    "every substantive source-dependent claim has traceable evidence", "citations resolve",
    "artifact opens in the intended document format", "humanizer adds no personal experience or unsupported claims"],
  actionGatewayInteraction: "Submission remains the user's act; existing action gateway authority applies",
  bk04Interaction: "Paid reasoning requires existing BK04 admission",
};
