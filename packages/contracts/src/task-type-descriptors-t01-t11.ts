import type { TaskTypeManifest } from "./task-type-manifest.js";

// Descriptive metadata only. This is not an implementation or an authority grant.
// Operational access details are deliberately outside this bounded description.
// Fan-out and fan-in describe static templates, not runtime graph expansion.
export const COLLECTION: TaskTypeManifest = {
  schemaVersion: 1,
  manifestVersion: "1.0.0",
  taskType: "collection",
  inputs: [
    "already user-authorized scope",
    "declared courses and source pages",
  ],
  evidencePrerequisites: [
    "scope associated with the user and course",
    "source identity",
    "pagination or cursor state",
    "source revision or observed content hash",
  ],
  stages: [
    {
      stageId: "inventory",
      description: "Inventory sources within the already user-authorized scope",
      execution: "deterministic",
      dependsOn: [],
    },
    {
      stageId: "enumerate",
      description: "Describe bounded course and page branches",
      execution: "deterministic",
      dependsOn: ["inventory"],
    },
    {
      stageId: "observe",
      description: "Observe the selected source pages within the declared scope",
      execution: "deterministic",
      dependsOn: ["enumerate"],
    },
    {
      stageId: "normalize",
      description: "Normalize observed source content",
      execution: "deterministic",
      dependsOn: ["observe"],
    },
    {
      stageId: "revision-diff",
      description: "Compare observed revisions",
      execution: "deterministic",
      dependsOn: ["normalize"],
    },
    {
      stageId: "completeness",
      description: "Fan in page outcomes and verify declared scope completeness",
      execution: "deterministic",
      dependsOn: ["revision-diff"],
    },
    {
      stageId: "readback",
      description: "Read back stored evidence and source references",
      execution: "deterministic",
      dependsOn: ["completeness"],
    },
  ],
  pluginConnections: ["Collector", "vault", "R2", "SQLite/FTS"],
  effortProfile: "Low",
  permittedExecutors: ["registered deterministic stages"],
  humanGates: ["user confirmation when needed to continue the selected scope"],
  retrySemantics: {
    retry: "Retry a failed page independently against the same source identity and cursor; retain successful pages",
    idempotency: "Preserve successful page outcomes and source revision identities",
  },
  outputContracts: ["source-linked evidence", "explicit page outcomes"],
  observableCompletion: [
    "all declared pages are accounted for, including explicit unavailable and failed records",
    "each stored evidence artifact has source identity and revision",
    "a partial inventory is partial, not complete",
  ],
  actionGatewayInteraction: "Existing gateway authority applies; this descriptor grants none",
  bk04Interaction: "Existing BK04 rules apply; this descriptor grants no paid admission",
};

export const LIVE_VERIFICATION: TaskTypeManifest = {
  schemaVersion: 1,
  manifestVersion: "1.0.0",
  taskType: "live-verification",
  inputs: [
    "approved product normal user flow",
    "scope and input references for comparison",
  ],
  evidencePrerequisites: [
    "same course and source revisions",
    "same recording hash where relevant",
    "same assignment prompt and task scope where relevant",
  ],
  stages: [
    {
      stageId: "input-lock",
      description: "Identify comparable input scope and references",
      execution: "deterministic",
      dependsOn: [],
    },
    {
      stageId: "baseline",
      description: "Record the manual baseline observation",
      execution: "deterministic",
      dependsOn: ["input-lock"],
    },
    {
      stageId: "observation",
      description: "Record observed results from the approved product normal user flow",
      execution: "deterministic",
      dependsOn: ["input-lock"],
    },
    {
      stageId: "receipts",
      description: "Record available stage receipts and intervention points",
      execution: "deterministic",
      dependsOn: ["observation"],
    },
    {
      stageId: "readback",
      description: "Independently read back stored artifacts and observed measurements",
      execution: "deterministic",
      dependsOn: ["receipts"],
    },
    {
      stageId: "compare",
      description: "Compare baseline and observed readback, retaining missing measurements",
      execution: "deterministic",
      dependsOn: ["baseline", "readback"],
    },
    {
      stageId: "assessment",
      description: "Present the comparison for user assessment",
      execution: "deterministic",
      dependsOn: ["compare"],
    },
  ],
  pluginConnections: ["receipt store", "independent verifier"],
  effortProfile: "High",
  permittedExecutors: ["registered deterministic stages"],
  humanGates: ["user assessment and acceptance"],
  retrySemantics: {
    retry: "Restart invalid comparisons as new observations; keep failed runs in the denominator and missing measurements missing",
    idempotency: "Keep each observation distinct and retain its outcome",
  },
  outputContracts: ["comparison with observed outcomes"],
  observableCompletion: [
    "comparison contains actual stage timings, intervention points, artifact outcomes, settled cost and unresolved failures",
    "synthetic fixture evidence cannot replace the commissioned actual comparison",
  ],
  actionGatewayInteraction: "Existing gateway authority applies; this descriptor grants none",
  bk04Interaction: "Existing BK04 rules apply; this descriptor grants no paid admission",
};
