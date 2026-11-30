---
x-lms-scope: excluded
---
LMS-BOT — Astra Round 5 Research & Design Delta

Commission accepted Round 5 · 30 November 2026

Design authority: Astra Pro
Implementation counterpart: Muse
Repository: tamnagenius123-web/LMS-BOT
Scope: T0 task taxonomy and effort-policy completion; T1 Lean proof-to-build bridge; T2 routing-registry deepening; T3 purpose-built orchestration harness.

§0 — Verdict summary

| Commission | Verdict | Principal decision |
|---|---|---|
| T0 — Task taxonomy | ADOPT | Eleven task types become complete, independently verifiable task contracts. |
| T0 — Effort policy | ADOPT WITH CHANGES | Deterministic five-level policy, evidence-based escalation, hard flash-Max constraint and paid admission. |
| T1 — FM07 proof-to-build bridge | ADOPT WITH CHANGES | Keep claims.json as the sole registry; introduce CI-verified conformance certificates and implementation-drift detection. |
| T2a — Task-specific capability | ADOPT | Capability evidence is scoped to the eleven task types and their declared sub-shapes. |
| T2b — Effort-variant preservation | ADOPT | Exact-effort evidence is the default requirement; cross-effort evidence needs a validated calibration. |
| T2c — Expected cost | ADOPT | Estimate the cost of completing a task, including retries and cache operations, rather than ranking by price sum alone. |
| T2d — Image billing | ADOPT WITH CHANGES | Separate modality billing profile, with admission prohibited when exposure cannot be bounded. |
| T3 — Own-harness framework | ADOPT | Build a native orchestration and execution framework within the five Workers and packages/core; borrow patterns, not framework dependencies. |

0.1 The central architectural decision

LMS-BOT will have one native execution framework with four independently governed subsystems:

Task execution: task contracts, DAGs, checkpoints, dependencies and recovery.

Reasoning policy: task-specific difficulty, effort selection and budget admission.

Executor and model assignment: capability matching, evidence-qualified routing and controlled dispatch.

Verification: formal claims, executable conformance, artifact readback and task acceptance.

The Decider remains a fifth, separate decision authority for genuine ambiguity.

The task graph may request a decision. It cannot turn that request into authorization. The model router may recommend a model. It cannot create a paid reservation. The executor router may assign a browser agent. It cannot grant the agent a new browser permission.

0.2 Boundary confirmations

The following are preserved without redesign:

Five Workers only.

Gateway UserRuntimeDO and packages/core own orchestration.

Per-user isolation.

Neural Wiki is canonical for learner state; course evidence remains authoritative for course facts.

Perplexity perplexity/pplx-decider-v1.3 through OpenRouter Decisions API remains the only in-service Decider.

US$5/user/day shared paid ceiling, reserve → settle, unknown outcomes retaining the full reserve bound.

Drafts-only for assignment, professor-email and other submission workflows.

Lean v4.19.0 and contributor dhkim0066 retain their existing assignment.

CI merge rule remains ci + policy green.

decisions/rows/ remains the write source; decisions.tsv remains a generated read-only index.

The routing registry remains the sole model catalog.

The owner's restrictive-license rule remains in force.

No LangGraph, Temporal, Restate, Inngest or other orchestration framework is adopted as a dependency.

0.3 Tracker deferral

Four coordination questions are expressly outside this commission:

| Deferred question | Interface designed here |
|---|---|
| Claim-state vocabulary and fencing/lease semantics | CoordinationPort |
| CPM + descendant-weighted bottleneck priority | BottleneckSignalPort |
| Ready-frontier computation and signalling | ReadyFrontierPort |
| Single-writer ledger serialization | Existing decisions-row/index boundary; no new mechanism |

The Agent Workroom tracker commission owns the first three. The fourth is already governed by the owner's ratified hybrid. This memo will not introduce a competing implementation.

---

§1 — T0: Complete task taxonomy and computable effort policy
1.1 The task contract

Every substantive user request must first resolve to a TaskEnvelope.

The taxonomy is not merely a list of labels. Each type defines the minimum evidence, execution graph, required capabilities, retry boundary, human gate and observable completion condition.

The contract has two levels:

Task type: identifies the user's intended work.

Task stage: identifies one independently executable and verifiable operation.

A task may contain multiple types. Those types become linked child tasks under one parent request; they do not get collapsed into an invented hybrid type.

Canonical task envelope

| Field | Requirement |
|---|---|
| taskId | Stable logical identity |
| tenantId | Trusted tenant binding |
| taskType | Registered taxonomy identifier |
| taskTypeVersion | Exact contract revision |
| parentTaskId | Optional parent request |
| courseScope | Course and semester when relevant |
| sourceRefs | Exact evidence revisions |
| inputRefs | Immutable input artifacts |
| outputContracts | Required artifact types |
| deadline | Explicit deadline or unknown |
| difficultyEvidence | Measured difficulty record |
| stakes | Declared policy classification |
| reversibility | Operation reversibility |
| humanGates | Required user decisions |
| effortPolicyRef | ER02 revision |
| executorPolicyRef | Executor policy revision |
| verificationPolicyRef | Required verification |
| budgetReservationRefs | BK04 reservations |
| taskGraphRef | DAG identity |
| completionReceipt | Final observable result |

The executing model cannot populate authoritative difficulty, stakes, authorization or budget fields by assertion. These must be produced by trusted classification code, user input, source evidence or verified task history.

1.2 Eleven-type taxonomy

The following eleven types are the canonical first taxonomy. Their sub-shapes are part of their contracts, not separate invented taxonomy families.

T-01 — Collection

Pipeline

authenticate → inventory → enumerate → acquire → normalize → revision-diff → verify completeness → publish evidence

Shape: chain followed by bounded fan-out across courses and source pages, then fan-in completeness verification.

Connections: Collector, Browser Agent, LMS session, Canvas/LearningX APIs, vault, R2, SQLite/FTS.

Evidence required: authenticated tenant/course scope, source identity, pagination/cursor state, source revision or observed content hash.

Retry: read-only requests retry against the same source identity and cursor. A failed page is retried independently. Successful pages are retained. Reauthentication never silently retries with an expired or different account.

Human gate: smartID takeover and any required reauthentication.

Completion: all declared pages for the selected scope are accounted for, including explicit unavailable/failed records; every published evidence artifact has a source identity and revision.

A partially collected seven-course inventory is partial, not complete.

T-02 — Transcription

This type has two materially different sub-shapes under boundary item 13.

| Sub-shape | Pipeline | Provider | Completion |
|---|---|---|---|
| lecture-stt | Media acquisition → extraction → chunking → MAI transcription → overlap reconciliation → timestamp/diarization verification | Pinned MAI/OpenRouter lecture profile | All chunks reconciled, word timestamps and required diarization fields checked, final transcript read back |
| general-transcription | Input validation → audio normalization → provider capability check → transcription → optional stitching → artifact readback | Per-connection transcription capability | Output satisfies the requested transcription contract and provider-specific receipt is reconciled |

Connections: Media Worker, R2, Python/media tools, SpeechPort, paid counter.

Evidence: source audio hash, duration, encoding, chunk manifest, selected speech capability, exact provider profile.

Retry: retry failed chunks only. An uncertain paid request must first be reconciled. Never duplicate a completed chunk merely because the aggregate task failed.

Human gate: explicit recording consent where capture is involved; correction where the transcript is materially uncertain.

Important distinction: general transcription availability does not make a provider eligible for the lecture-stt pipeline. The latter has a stricter timestamp and diarization contract.

T-03 — Notice and calendar extraction

Pipeline

notice acquisition → full-body normalization → classification → event extraction → source matching → date/time validation → candidate generation → deduplication → authorized calendar action → readback

Shape: chain with fan-out by notice, fan-in for duplicate/conflict resolution.

Connections: Collector, Digest, Browser Agent, Gmail where explicitly selected, Google Calendar, DecisionPort, action gateway.

Evidence: exact notice body, course identity, publication time, extracted date expressions, timezone assumptions, source revision.

Retry: extraction can retry without reacquiring unchanged evidence. Calendar writes use stable idempotency identities. Uncertain writes are reconciled before retry.

Human gate: ambiguous dates, conflicting deadlines, uncertain cancellations and any calendar action outside an enabled synchronization policy.

Completion: event candidate or explicit no-event result is source-linked; every authorized calendar mutation has an external event ID and readback.

A cancellation mentioned only in a lecture transcript remains a video-derived candidate until source reconciliation establishes its relationship to the course event.

T-04 — Study-page generation

Pipeline

course inventory → scoped evidence pack → outline → unit fan-out → source-grounded synthesis → unit verification → fan-in assembly → citation/integrity verification → publication

Shape: fan-out/fan-in with source dependencies.

Connections: Study Worker, Neural Wiki, RAG, documents/PDF tools, Python kernel, house-format study-page skill.

Evidence: exact course materials, notebook-unit mapping, source revision set, house-format revision, relevant confirmed learner preferences.

Retry: retry failed units only. A source change invalidates affected descendants, not every unrelated notebook unit.

Human gate: publication approval where required; the user can continue reading a draft.

Completion: all required notebook units exist, citations resolve, house format passes, server-side reading progress is readable, and the final revision is committed.

A generated summary with missing source coverage is not a complete study page.

T-05 — Essay drafting

Pipeline

assignment prompt → requirement extraction → five-work inventory → evidence acquisition → independent work analysis → claim matrix → thesis proposal → section drafting → integrated argument → citation verification → humanization → document QA

Shape: chain, five-way evidence fan-out, fan-in synthesis, then sequential revision.

Connections: Exa/research tools, document parser, RAG, Documents skill, HZ humanizer, VS speech style, Python word/page checks.

Evidence: assignment prompt, five set-work identities, relevant passages, citation metadata, required length and format.

Retry: failed research sources are isolated. Section revision invalidates affected synthesis and downstream checks. Missing works cannot be substituted silently.

Human gate: thesis direction and final draft review. Submission remains the user's act.

Completion: 4–6 page draft meets structural requirements, every substantive source-dependent claim has traceable evidence, citations resolve, and the artifact opens in the intended document format.

The humanizer cannot introduce personal experience or unsupported claims.

T-06 — Presentation building

Pipeline

brief → requirements → source inventory → narrative outline → slide graph → asset plan → image/diagram production → HTML assembly → preview → independent visual/content QA → requested exports → export readback

Shape: multi-branch DAG, followed by integration and verification.

Connections: Slides skill, HTML authoring, image-generation port, browser preview, Python/Node tools, Documents skill, Drive/Slides when authorized.

Evidence: assignment rubric, audience, source materials, slide count/length, visual identity and required deliverables.

Retry: rebuild failed slides/assets independently; preserve completed branches. A failed optional image cannot invalidate a text-first deck.

Human gate: narrative approval, rehearsal and final artifact approval.

Completion: HTML reference deck passes quality checks; requested Slides/PPTX exports have conversion-loss reports and actual readback.

HTML remains the authoring reference. Slides remains the collaboration target. PPTX remains export-only.

---

T-07 — Problem-set solving with drawn artefacts

Pipeline

problem ingestion → notation extraction → formal representation → independent solution → deterministic validation → vector diagram generation → explanation → independent review → answer draft

Shape: chain plus independent solution-verification lane.

Connections: Python kernel, SVG/LaTeX, Documents/PDF tools, source retrieval, relevant course notation materials.

Evidence: exact problem statement, professor notation specification, permitted conventions, source material and any supplied worked examples.

Retry: a notation failure returns to diagram generation; a mathematical failure invalidates dependent explanations. Do not patch the diagram to hide an incorrect solution.

Human gate: notation confirmation if the professor's convention is incomplete; final answer review.

Completion: solution is internally consistent, diagram structure matches the formal representation, and notation conforms to the specified course convention.

Generative raster imagery is not an authoritative representation of a syntax tree or mathematical structure.

T-08 — Spreadsheet modelling

Pipeline

workbook specification → input validation → convention extraction → independent numerical reference → workbook structure → formula generation → recalculation → reference comparison → stress tests → final workbook QA

Shape: parallel independent reference calculation and workbook construction, then fan-in numerical verification.

Connections: Python kernel, Spreadsheet skill, XLSX/Google Sheets adapters, Documents methodology report.

Evidence: instrument inputs, market data, curve conventions, interpolation, day-count, compounding and payment schedules.

Retry: recalculate only affected dependencies. Market-input changes invalidate dependent valuations. A failed reference comparison blocks the result.

Human gate: approval of economic assumptions and final workbook.

Completion: formulas are preserved as formulas, recalculation succeeds, independent calculations agree within a declared tolerance, and assumptions are documented.

A workbook that merely opens is not a verified financial model.

T-09 — Professor-email drafting

Pipeline

selected context → recipient validation → purpose extraction → evidence pack → draft → style transformation → factual validation → Gmail draft creation → readback

Shape: chain.

Connections: selected Gmail threads, Neural Wiki, VS, HZ, Gmail draft API.

Evidence: recipient identity, relevant course context, actual dates/facts and the user's requested purpose.

Retry: a draft-write retry first reconciles the prior draft ID and body hash. No blind duplicate creation.

Human gate: user reviews and sends.

Completion: the exact draft exists in the user's Gmail account and its recipient/body are read back successfully.

The executor has no send capability.

T-10 — Recording and rolling transcription

Pipeline

explicit consent → device capture → chunk identity → upload → durable commit → MAI transcription → rolling display → overlap reconciliation → final stitch → correction → study handoff

Shape: chunk-level chain with bounded fan-out over committed chunks.

Connections: web/mobile capture, Gateway, Media Worker, R2, MAI SpeechPort, Study Worker.

Evidence: recording consent, session identity, chunk sequence, audio hashes, device timestamps and transcription profile.

Retry: retry only uncommitted or failed chunks. Reconnect resumes from acknowledged chunk sequence. Uncertain provider settlement is reconciled.

Human gate: explicit start/stop, and transcript correction.

Completion: original audio, chunk manifest and final transcript are independently readable and linked by provenance.

GPT-Live paid admission remains closed.

T-11 — Live verification

Pipeline

input lock → manual baseline → service execution → stage receipts → independent artifact readback → timing/cost reconciliation → comparison → user assessment

Shape: paired execution and fan-in comparison.

Connections: real owner/contributor accounts, all relevant Workers, browser agent, receipt store, paid counter and independent verifier.

Evidence: same course, source revisions, recording hash, assignment prompt and task scope.

Retry: invalid input comparisons are restarted as new observations. Failed runs remain in the denominator. Missing measurements stay missing.

Human gate: real account participation and owner/contributor acceptance.

Completion: the comparison contains actual stage timings, intervention points, artifact outcomes, settled cost and unresolved failures.

Synthetic fixtures may test individual contracts, but cannot replace the commissioned live comparison.

1.3 Admission of future task types

A future type is admitted through a versioned TaskTypeManifest, reviewed independently of the executing agent. The manifest must specify its inputs, evidence prerequisites, typed stages, plugin connections, effort profile, permitted executors, human gates, retry semantics, output contracts and observable completion. It must also declare its interaction with the action gateway and BK04. Attendance is the worked example: attendance-read and attendance-notify remain separate existing operations, while attendance-execute is admitted as a distinct type only under U34's already-decided semantics—one user opt-in per course/semester, quiet execution thereafter, and renewed confirmation on disagreement or ambiguity. It is not added as a twelfth type in this commission.

1.4 Classification failure and multi-type requests

Classification is deterministic-first.

Match explicit task language and registered task contracts.

Resolve known course/artifact references.

Identify required evidence and requested outputs.

Produce a classification record with confidence and unresolved fields.

If ambiguity remains between predefined alternatives, invoke the pinned Decider.

If the Decider is unavailable or refuses, request the smallest necessary user clarification.

The Decider does not invent new task types. It chooses among supplied alternatives.

For multi-type requests, construct a parent task with typed children and explicit dependencies. A presentation request containing an application, slide deck and reflection becomes three deliverable branches with a shared brief and final integration stage.

If mandatory evidence cannot be acquired, the task becomes blocked_source or awaiting_user. It does not proceed by manufacturing source facts.

1.5 Computable five-level effort policy

The effort policy is a pure deterministic function over a versioned input record.

Owner's ladder

| Level | Budget | Ordinal |
|---|---|---|
| Low | 8K | 0 |
| Medium | 16K | 1 |
| High | 64K | 2 |
| XHigh | 96K | 3 |
| Max | 128K | 4 |

The budget is the requested reasoning allowance, not a promise that a provider exposes an identical token control.

Base effort by task type

| Type | Base | Reason |
|---|---|---|
| Collection | Low | Mostly deterministic acquisition and completeness checking |
| Transcription | Low / STT-only | Speech inference is governed by SpeechPort, not reasoning effort |
| Notice/calendar extraction | Medium | Requires interpretation and conflict resolution |
| Study-page generation | High | Multi-source synthesis and citation verification |
| Essay drafting | High | Argument construction across multiple works |
| Presentation building | High | Narrative, content, assets and integrated QA |
| Problem-set solving | High | Formal solution and notation validation |
| Spreadsheet modelling | High | Numerical correctness and independent calculation |
| Professor-email drafting | Medium | Bounded factual context and tone |
| Recording/rolling transcription | Low / STT-only | Chunk transcription and reconciliation |
| Live verification | High | Cross-run evidence interpretation and comparison |

A task stage may have a different budget from its parent task. Deterministic stages do not acquire paid reasoning calls merely because the parent is classified High.

Input signals and evidence

| Signal | Values | Trusted evidence |
|---|---|---|
| taskType | Eleven registered types and sub-shapes | TaskTypeManifest |
| difficulty | routine / standard / hard / unresolved | Task-specific benchmark profile, source count, operation complexity and verified failure history |
| stakes | low / medium / high | Task policy and user-visible consequence |
| reversibility | reversible / recoverable / externally consequential | Action manifest and recovery contract |
| deadlinePressure | normal / near / urgent / overdue | Trusted task deadline and current time |
| evidenceCompleteness | complete / partial / conflicted / missing-critical | Evidence pack and provenance checks |
| failureHistory | none / one substantive failure / repeated substantive failure | Stage receipts and independent verifier |
| sourceConflict | none / material conflict | Source reconciliation result |
| modelFamily | flash / standard / other registered family | BK10 model metadata |
| effortSupport | supported levels | Provider conformance record |

An executing model cannot self-report a successful verification, declare its own task hard, or assign itself high stakes.

Deterministic mapping

Define:

B(t): ordinal base level for task type t.
D: difficulty adjustment.
S: stakes adjustment.
R: reversibility adjustment.
E: evidence-conflict adjustment.
F: verified failure adjustment.

The selected level is:

L = min(4, max(0, B(t) + D + S + R + E + F))

The adjustments are:

| Signal | Condition | Adjustment |
|---|---|---|
| Difficulty | Routine | 0 |
| Difficulty | Standard | 0 |
| Difficulty | Hard, independently evidenced | +1 |
| Difficulty | Unresolved | Block if critical; otherwise +1 |
| Stakes | Low | 0 |
| Stakes | Medium | 0 |
| Stakes | High | +1 |
| Reversibility | Reversible | 0 |
| Reversibility | Recoverable | 0 |
| Reversibility | Externally consequential | +1 |
| Evidence | Complete | 0 |
| Evidence | Partial but usable | +1 |
| Evidence | Material conflict | +1 |
| Evidence | Missing-critical | Block |
| Failure | None | 0 |
| Failure | One substantive failure | +1 |
| Failure | Two or more substantive failures | +2 |

A transient network failure, authentication expiry, rate limit, cancellation or provider outage is not a substantive reasoning failure.

The sourceConflict adjustment is applied once per stage, not once for every conflicting source.

Hard-work classification

A stage is hard=true when at least one of these is independently established:

Its task-specific capability requirement exceeds the standard tier.

Its benchmark/evaluation contract identifies it as a hard case.

It requires high-stakes numerical or formal verification.

Two substantive reasoning/verification attempts have failed.

A required cross-source reconciliation exceeds the registered standard complexity threshold.

The final threshold for quantitative complexity must be recorded in ER02's policy revision, not selected by the model during execution.

Flash rule:

hard ∧ flash ⇒ L = Max

If the flash model does not support Max, it is excluded.

No lower effort is accepted as a substitute.

Escalation and de-escalation

Escalation occurs when a new verified signal increases the computed ordinal level.

De-escalation is deliberately harder:

A successful verification does not immediately lower effort on the current stage.

A retry may return to its base level only if the previous failure was classified as non-substantive.

A subsequent task instance may use a lower level after two independently successful ordinary runs and no unresolved regression.

A model's assertion that it has become confident cannot lower effort.

Deadline pressure does not lower required effort.

Deadline pressure affects queue priority and progressive delivery. It is not a quality discount.

Budget admission

After effort selection:

Resolve compatible provider/model candidates through BK10.

Resolve task-specific capability evidence through T2a.

Resolve effort-variant eligibility through T2b.

Estimate task-stage exposure through T2c.

Request BK04 reservation.

Dispatch only after reservation succeeds.

If the required level cannot be reserved, the stage becomes waiting_budget.

The system may continue deterministic operations and deliver an already verified usable draft. It may not silently reduce the effort level.

Route sub-budgets remain partitions of the single US$5 ceiling.

Model-effective-effort receipt

EffortExecutionReceipt must contain:

taskId
stageId
taskType
taskTypeVersion
effortPolicyRevision
baseLevel
requestedLevel
computedLevel
hardWork
escalationSignals
deescalationEvidence
modelId
routeId
benchmarkEvidenceRef
benchmarkEffortVariant
providerEffortRequested
providerEffortApplied
providerEffectiveEffort
providerEffectiveEffortObserved
inputTokenCount
outputTokenCount
cacheReadTokens
cacheWriteTokens
retryCount
reservationId
estimatedCost
settledCost
outcome
providerRequestId

providerEffectiveEffortObserved=false is an honest state when the provider does not report effective effort. The receipt must not infer actual reasoning effort from the requested setting.

Relationship to T2b

The effort policy does not independently decide whether a benchmark measured at Low is adequate evidence for a High assignment.

It calls the T2b compatibility function:

isEvidenceEligible(model, taskClass, measuredVariant, requestedLevel, calibrationRevision)

A false result excludes that model from automatic assignment. This is mandatory even if the model's overall AA score exceeds the tier threshold.

ER01/ER02 compatibility

The design fits the registered stubs:

ER01 receives the five-level schema, provider mapping and effective-effort receipt.

ER02 receives base task budgets, evidence/stakes/failure escalation, hard-work classification and flash-Max enforcement.

No change to their registered intent is required.

---

§2 — T1: FM07 Lean proof-to-build bridge
2.1 Verdict: keep the registered artifact forms

FM07 already defines the required bridge:

formal/claims.json + Lean proof + named conformance fixture + implementation[].

The bridge must make the invariant usable by CI without requiring Lean to run on every ordinary TypeScript change.

The mechanism is a two-stage trust pipeline:

Proof certification: Lean CI verifies the formal source and produces a certificate.

Build conformance: ordinary CI validates the certificate, implementation digest and named conformance fixture against the changed production modules.

This is not theorem extraction. It is verified model plus executable implementation conformance.

2.2 Certificate design

Introduce a versioned FormalClaimCertificate as a CI-produced artifact.

Required fields:

| Field | Purpose |
|---|---|
| certificateVersion | Certificate schema version |
| claimId | Stable invariant identity |
| claimRevision | Statement revision |
| statementHash | Exact Lean proposition identity |
| proofName | Exact theorem declaration |
| modelPath | Lean source path |
| modelSha256 | Model digest |
| modelDependencies | Exact dependency digests |
| sourceManifestHash | Source registry revision |
| leanToolchain | leanprover/lean4:v4.19.0 |
| transitiveAxioms | Full audited axiom set |
| sorryFree | Explicit structural result |
| formalCheckRunId | Proof CI execution identity |
| formalCheckCommit | Exact proof commit |
| implementationPaths | Modules constrained by the claim |
| implementationDigest | Digest of the normalized implementation path set |
| fixturePath | Named conformance fixture |
| fixtureHash | Exact fixture revision |
| conformanceState | Current conformance state |
| generatedAt | Certificate generation time |

The certificate is a build artifact derived from the registry and formal CI. It does not replace claims.json as the registry of record.

The build consumes the certificate only when its hashes and states match the current commit.

2.3 Single registry of record

Retain:

formal/claims.json

Do not introduce a competing invariants.json.

The existing four entries migrate as follows:

| Claim | Current state | Bridge treatment |
|---|---|---|
| canonical_memory_consumption_safe | model-checked, conformance not-run | Remains proved-in-model only |
| promotion_preserves_boundary | model-checked, conformance not-run | Remains proved-in-model only |
| governed_execution_preserves_exposure | model-checked, observed-budget-subset-with-gaps | Conformance partial; not load-bearing |
| indexed_retrieval_refines_reference | deferred-optional, no statement/proof/model | Excluded from the bridge |

A claim ID survives a statement edit, but the statement hash and revision change. A materially different invariant receives a new claim ID rather than rewriting the historical meaning of the old one.

units.json remains the roadmap source of truth. The claim records reference FM units; they do not reproduce unit state or predecessor graphs.

The FM mapping is:

FM unit → claimId → Lean declaration → conformance fixture → implementation[]

2.4 Preventing hidden sorry

The formal certification step must reject:

Direct sorryAx dependencies.

Transitive declarations containing unresolved proof obligations.

Unapproved custom axioms.

Missing theorem declarations.

Theorem names that resolve to a different proposition.

A mismatch between committed model hash and certificate hash.

A missing or stale dependency hash.

A proof carrying sorry is classified WIP-with-sorry.

It cannot receive a checked certificate.

The CI build consumer does not trust a handwritten sorryFree: true field. It trusts only the certificate produced by the pinned formal-check workflow.

2.5 TypeScript consumption

Each claim has a named conformance fixture.

The fixture executes against the production modules listed in implementation[], using shared trace schemas and the actual implementation boundary.

For example:

governed_execution_preserves_exposure

uses:

packages/core/src/action-gateway.ts

packages/vault/src/paid-counter.ts

tests/formal-conformance/budget-traces.json

The fixture compares the implementation's observable trace with the formal model's allowed behavior.

Conformance receipt

FormalConformanceReceipt:

claimId
claimRevision
statementHash
modelSha256
implementationDigest
fixturePath
fixtureHash
productionModulePaths
testRunId
commitSha
observedTraceCount
matchedTraceCount
mismatchCount
excludedTraceCount
knownGaps
status
executedAt

A result cannot claim complete conformance while excluded traces or known gaps remain unclassified.

2.6 CI change behavior

| Change | CI behavior | Reason |
|---|---|---|
| Lean model changes | Run formal proof verification; regenerate certificate | Proposition/proof may have changed |
| Statement/source manifest changes | Reverify hashes and theorem identity | Certificate may no longer represent the committed source |
| implementation[] module changes | Recompute implementation digest and run its conformance fixture | Production behavior may have drifted |
| Fixture changes | Run fixture validation and require review of the new fixture | Tests must not silently weaken |
| Claim metadata changes | Validate schema, provenance and source hashes | Prevent certificate manipulation |
| Unrelated TypeScript module changes | No Lean or unrelated formal fixture run | Avoid unnecessary execution |

The implementation-digest check is necessary because the embedded formal checker is described as checking distribution, statement/source hashes, theorem identities and axioms. Those checks alone do not establish that a changed TypeScript module still conforms.

This is the one additional mechanism needed to make FM07 operational.

Merge behavior:

A code change that invalidates a claim currently relied upon by the build fails ci.

A fixture failure fails ci.

A stale formal source hash fails ci when the claim is being represented as checked.

A claim that has not been promoted to build-load-bearing remains informational and does not block unrelated product behavior.

policy remains structural; it does not calculate theorem assurance.

2.7 Promotion-state machine

The promotion states describe proof-to-code assurance, not roadmap completion.

| State | Meaning | Build permission |
|---|---|---|
| WIP-with-sorry | Formal statement/proof contains unresolved obligations | No reliance |
| proved-in-model | Lean proof verified, but no qualifying conformance | Informational only |
| conformance-pending | Fixture exists but has not run | No reliance |
| observed-conformance-with-gaps | Some traces match; known gaps remain | No load-bearing reliance |
| proved-and-conformant | Required fixture passes under the approved assurance policy | Eligible for owner-approved promotion |
| load-bearing-approved | Owner-approved proof class and assurance level | Build may rely on the claim |
| stale-by-hash-drift | Relevant source, implementation or fixture digest changed | Reliance suspended |
| statement-ahead-of-code | New invariant exists before the implementation contract is complete | No reliance |
| code-ahead-of-proof | Implementation exists before the proof | Ordinary tested code; no theorem-backed claim |

The owner-reserved proof-class decision remains a separate input to promotion.

proved-and-conformant does not automatically mean load-bearing-approved.

A claim cannot be made load-bearing merely because a developer wants the compiler to use it.

2.8 FM07 open questions

(a) Promotion rule — ADOPT WITH OWNER PLUG-IN

Require a verified Lean certificate, exact implementation digest, successful named conformance fixture and approved claim class.

The owner selects which classes may become load-bearing and at what assurance level.

____ — owner decision reserved in C13 §8.

The reversal condition is deterministic Lean-to-TypeScript extraction shown sound for a specific claim class. No such evidence is supplied in this packet; therefore the fixture requirement remains.

(b) Fixture authorship — HAND-WRITTEN FIRST, GENERATED CONDITIONAL

Hand-written fixtures remain canonical.

Generated fixtures may be adopted for a claim class only when they reproduce both the existing budget fixture's observed matches and its recorded gaps.

The test must compare:

Trace identities.

Expected transitions.

Actual production outputs.

Match/mismatch classifications.

Excluded trace classifications.

Known gaps.

Matching only successful traces is insufficient.

(c) Change trigger — IMPLEMENTATION DIGEST REQUIRED

The current description of formal.mjs does not establish that TypeScript implementation drift is covered.

Add the implementation digest to the certificate and have ordinary CI recompute it.

No separate webhook or agent notification mechanism is needed. A changed implementation path causes the relevant conformance fixture to run; a mismatch fails ci.

2.9 Division of labour

| Actor | Responsibility |
|---|---|
| dhkim0066 proof lane | Lean model, theorem, assumptions, proof, statement and source revision |
| Formal CI | Proof checking, sorry detection, hash validation, certificate generation |
| Implementation lane | Production TypeScript changes and named fixture conformance |
| Ordinary CI | Certificate validity, implementation digest and fixture execution |
| Human reviewer | Statement adequacy, model assumptions, scope of implementation constraint and owner approval of load-bearing class |

FM02/FM03 action and budget claims can use trace fixtures because their state transitions are observable.

FM04 memory claims require deletion-generation and source-eligibility readback.

FM05 promotion claims require grade, evaluator and grant provenance.

FM06 retrieval remains optional and cannot claim exact retrieval equivalence from a heuristic ranking fixture.

---

§3 — T2: Deepening the BK10 routing registry
3.1 Common routing premise

The registry is already merged and is the sole model catalog.

The settled catalog is:

145 BAZE models.

4 OpenAI API models.

4 Anthropic API models.

2 OpenRouter entries.

155 total entries.

85 BAZE models with a pricing block.

69 with complete USD input/output cards.

60 with no pricing block.

The pin is:

BAZE_CATALOG_REVISION = d7defae3f674ec55f4e10bef3baeddce1c0f7a935efd7ff574153120db6f2286

Re-measure monthly and immediately when an assignment depends on exact membership.

Chat defaults remain:

OpenAI: gpt-6.1-terra, Medium.

Anthropic: claude-sonnet-5-5, Medium.

The Sonnet pin is retained on the owner's per-task-total-cost rationale. Cache read/write and retries must be counted. The registry's existing AA thresholds remain part of the baseline, but do not substitute for task-specific capability evidence.

The four gaps are separate mechanisms.

3.2 T2a — Task-specific capability profiles
ADOPT
Mechanism

Replace the single generic Intelligence Index as the sole capability signal with a TaskCapabilityProfile.

The profile is keyed by T0's exact task type and sub-shape.

Examples:

essay-drafting
problem-set-solving
spreadsheet-modelling
lecture-stt
general-transcription
presentation-building

No separate parallel task-class taxonomy is created.

Evidence hierarchy

Artificial Analysis benchmark evidence for the exact task class.

Independently measured LMS-BOT benchmark evidence using fixed fixtures.

Matched real-task completion evidence, with explicit task and provider revisions.

Owner-pinned route, only where an existing owner directive explicitly establishes the default.

A general benchmark cannot establish a specialized capability without a validated relationship.

For example, a model's coding score cannot establish financial spreadsheet correctness.

Registry exposure

TaskCapabilityEvidence contains:

taskType
taskTypeVersion
subShape
benchmarkName
benchmarkVersion
benchmarkSource
score
sampleCount
evaluationSetHash
measuredEffortVariant
modelId
providerRoute
modelRevision
observedAt
confidenceInterval
evidenceStatus

Possible statuses:

measured, calibrated, owner-pinned, unmeasured, stale, rejected.

Missing evidence policy

A model without evidence for the required task class is excluded from automatic assignment.

The system may produce an explicit no-qualified-model result or use an already-authorized owner-pinned default where its scope permits.

It may not borrow another task class's evidence.

This is particularly important given that only 24 of the 69 priced BAZE models have a published AA Intelligence Index.

Transcription split

lecture-stt: measured MAI/OpenRouter lecture profile only.

general-transcription: per-connection capability and measured provider behavior.

The latter cannot inherit the former's timestamp/diarization evidence.

Closure measurement

Run a blinded, fixed task suite per class. Compare actual output against independently adjudicated ground truth.

A profile closes only when its declared evidence can predict the relevant acceptance result within a predeclared tolerance.

____ — sample size and class-specific acceptance thresholds must be specified by the benchmark protocol before automatic routing is enabled.

3.3 T2b — Effort-variant preservation
ADOPT
Mechanism

Benchmark effort is part of the evidence identity.

The registry must never store an AA score without the exact effort variant used to obtain it.

The assignment function consumes:

requestedLevel + benchmarkEffortVariant + modelEffortCapabilities

Compatibility policy

Default: same-variant evidence only.

A model measured at Medium cannot automatically inherit a High-effort capability score.

Cross-variant assignment is allowed only through an explicit calibration record containing:

Same model identity.

Same benchmark family and version.

Paired evaluations at both effort settings.

Sample size.

Performance delta.

Uncertainty interval.

Calibration revision.

Approval status.

A calibration cannot be extrapolated to a different task class without separate evidence.

Registry exposure

EffortCompatibilityRecord:

modelId
taskType
measuredVariant
requestedLevel
providerEffortMapping
calibrationId
calibrationHash
observedDelta
uncertainty
status

Assignment rule

If evidence exists only at a lower variant:

Exclude the model from automatic assignment at the higher level.

Search for another compatible candidate.

If none exists, escalate or wait.

Do not silently substitute a lower effort.

The hard-work flash-Max rule from T0 applies before this compatibility check.

Closure measurement

A regression suite must deliberately present:

Same-model/same-variant evidence.

Lower-variant evidence.

Higher-variant evidence.

Invalid cross-model calibration.

Stale calibration.

Flash model with insufficient effort support.

The assignment function must accept only the valid cases.

3.4 T2c — Expected cost per task shape
ADOPT
Mechanism

Replace the input-plus-output price sum as the assignment decision key with expected cost per completed task.

The old sum remains available for display and basic price comparison.

A task's expected cost includes:

Input tokens.

Output tokens.

Cache reads.

Cache writes.

Retry count.

Provider-specific charges.

Expected unsuccessful attempts.

Relevant modality usage.

The owner's Sonnet rationale requires this distinction: a more capable model can cost less per completed task even when its list price is unchanged.

Measured distribution

The primary measurement source is BK04 paid-counter receipts.

For every completed or failed task stage, record:

Task class and sub-shape.

Model and route.

Input/output token counts.

Cache read/write units.

Retry attempts.

Settled native cost.

Successful completion or failure.

Price profile revision.

The estimator groups receipts by task type, model, route and effort variant.

A model with no adequate receipt history uses a conservative sourced estimate or remains excluded from automatic cost-based selection.

Estimator

For candidate model m and task class t:

E[C_{m,t}] = E[C_input + C_output + C_cache + C_retries + C_other]

The estimate is cost per accepted completion, not cost per successful API call.

For safety, admission uses a conservative upper-bound estimate rather than the mean alone.

The exact estimator—quantile or other calibrated bound—is a versioned policy. The design recommends a rolling upper-quantile estimate with a minimum evidence count, not an unsupported universal percentile.

Error correction

Compare predicted cost with actual settled cost.

Track:

Mean absolute error.

Upper-tail underestimation.

Retry prediction error.

Cache-cost prediction error.

Model/profile drift.

When underestimation exceeds the registered tolerance, the model's estimate becomes stale and its reserve estimate is increased or automatic assignment suspended.

Counter integration

T2c estimates; BK04 admits and settles.

The flow is:

task estimate → conservative exposure bound → BK04 reserve → provider execution → authoritative settlement → estimator feedback

No second counter is introduced.

Gateway deducted_credit remains the settlement authority for BAZE.

C20 owns the exact BAZE conversion/fee arithmetic. This commission does not reconstruct it.

Closure measurement

Use held-out task receipts.

The estimator must demonstrate that its conservative reservation covers actual settled exposure at the predeclared confidence/coverage level.

____ — exact minimum receipt count and tolerated underestimation rate by task class.

3.5 T2d — Image-modality billing
ADOPT WITH CHANGES
Mechanism

Image generation receives its own ImageBillingProfile, not a text token profile.

The unit of account is provider-native.

Possible billing dimensions include:

Number of generated images.

Resolution.

Quality tier.

Input/reference-image processing.

Provider-specific additional usage.

These are possible dimensions, not claims that the current BAZE model exposes each one.

Profile

ImageBillingProfile:

modelId
providerRoute
catalogRevision
billingUnit
qualityDimension
resolutionDimension
referenceImageBilling
unitPrice
currency
pricingSource
maximumRequestExposure
settlementField
observedAt
profileRevision
status

The current gpt-image-2.5-sunburst entry remains unpriced and without an AA Intelligence Index.

Therefore it cannot enter automatic paid assignment.

If its maximum billable exposure cannot be determined before dispatch, BK04 refuses admission.

A user or owner preference does not waive the cap.

A verified zero-price model may be eligible only after its zero-price status and provider billing behavior are measured.

Capability evidence

Image quality is not ranked using a text-model AA Intelligence Index.

Use a separate image evaluation suite:

Prompt adherence.

Composition.

Text rendering where applicable.

Artifact resolution.

Visual consistency.

Output usability in the intended target.

An owner-pinned model may be used only when a valid cost profile and reservation bound exist. Owner preference cannot substitute for billing evidence.

Closure measurement

One bounded synthetic image request must produce:

Exact model identity.

Request parameters.

Native billing units.

Pre-dispatch reservation.

Actual gateway settlement.

R2 artifact hash.

Paid-counter reconciliation.

Until then, the route remains manually gated or unavailable for paid product dispatch.

---

§4 — T3: Purpose-built LMS-BOT harness
4.1 Design decision
ADOPT

Build the harness natively inside:

packages/contracts
packages/core
workers/gateway
workers/collector
workers/media
workers/digest
workers/study

The Gateway is the orchestration authority. The other Workers expose domain execution ports.

The harness is not an agent framework installed into LMS-BOT. It is the product's own execution substrate, with explicit state ownership, authorization, budget admission and verification.

The distinction matters because LMS-BOT has constraints that generic agent frameworks do not automatically satisfy:

One isolated environment per student.

A shared $5/day paid ceiling.

School credentials and authenticated browser sessions.

Explicit external-action permissions.

A canonical learner memory with deletion and confirmation semantics.

Multiple model providers with effort-specific evidence.

Durable artifacts and auditable task completion.

4.2 Component architecture

Task Intake & Classification

TaskTypeManifest · evidence prerequisites · parent/child requests

Task Graph Engine

DAG · checkpoints · task state · recovery · dependency contract

Effort Policy

T0 + ER01/ER02

Executor Router

Capability and scope

Model Router

BK10 + MR policies

Budget Admission

BK04 reserve/settle

Action Gateway

Authorization · audit · effect identity · dispatch

Five-Worker Execution Plane

Domain execution and artifact production

Verification Plane

Deterministic assertions · independent lanes · formal conformance · receipts

4.3 Component contracts

A. Task Graph Engine

Owns:

Task graph identity.

Stage definitions.

Dependency declarations.

Checkpoint references.

Product-runtime task transitions.

Resume and recovery requests.

Completion aggregation.

Must never:

Select a model independently of the routing policy.

Create provider reservations.

Grant external-action permissions.

Treat a completed model response as task completion.

Bypass the verification plane.

Proposed interface:

TaskGraphPort.create / load / transition / checkpoint / resume / complete

The coordination semantics are deferred through the interfaces below.

B. Effort Policy

Consumes:

TaskTypeManifest.

Evidence completeness.

Difficulty record.

Stakes and reversibility.

Failure history.

Deadline.

T2b effort compatibility.

BK10 capability profile.

Produces an EffortDecision and its receipt.

It cannot execute a provider request or change BK04's counter.

C. Executor Router

Consumes:

Stage contract.

Required capability.

Tenant scope.

Allowed permissions.

Artifact contract.

Runtime availability.

Produces an ExecutorAssignment.

Executor types remain:

Main agent.

Spawned subagent lane.

Browser agent.

Python kernel.

Deterministic plugin.

Restricted Decider.

It cannot widen the manifest's capabilities.

D. Model Router

Consumes the single BK10 registry plus:

T2a task capability evidence.

T2b effort compatibility.

T2c expected cost.

User connection availability.

Provider status.

Task deadline.

Produces an assignment proposal, not a dispatch authorization.

The pinned Decider is not in this candidate list.

E. Budget Admission

Uses BK04 exclusively.

It accepts a model/image/STT cost estimate and returns:

reserved | refused | waiting_budget | unknown

It cannot alter the estimate's source or settle an amount without provider evidence.

F. Action Gateway

Remains the only route for externally consequential actions.

Before dispatch it verifies:

Tenant.

Current grant.

Capability.

Task/stage identity.

Idempotency identity.

Required approval.

Applicable reservation.

Current credential version.

After dispatch it reconciles the effect and records the result.

G. Verification Plane

Separates producer and verifier.

It owns:

Artifact assertions.

Independent readback.

Hash and provenance validation.

Mathematical/reference checks.

Formal conformance receipts.

Acceptance status.

A producer cannot certify its own output by returning success=true.

4.4 Coordination deferral interfaces

The Task Graph Engine must expose four ports, but it does not define their algorithms.

| Port | Required product contract | Deferred semantics |
|---|---|---|
| CoordinationPort | Claim request/result, generation, ownership reference and lifecycle event | Claim states, fencing and lease rules |
| BottleneckSignalPort | Graph snapshot and ranked blocking signal | Exact CPM and descendant-weighting formula |
| ReadyFrontierPort | Graph revision, ready-set result and frontier event | Exact readiness predicate and event semantics |
| LedgerProjectionPort | Write/read decision-row references and generated-index revision | No new writer: the ratified rows/TSV architecture governs |

The product runtime consumes these ports through versioned interfaces. It must not embed a temporary claim-state vocabulary or a competing bottleneck score while the tracker commission is pending.

The measured BA03.1 case is 62 blocked descendants, not the approximately 75 figure repeated in the original Round 4 response.

4.5 Product task state versus coordination state

These are different concepts.

The product runtime owns task lifecycle:

created → classified → planned → admitted → running → verifying → awaiting_user/completed

It also owns failure and waiting states such as:

waiting_budget, waiting_dependency, awaiting_auth, blocked_source, failed, cancelled.

The tracker supplies coordination information about ownership, claims and readiness. It does not replace the product task lifecycle.

A task may be running while its current stage has an active claim. A task may be waiting_dependency while the coordination system reports no ready work. These are related records, not interchangeable enums.

4.6 Native framework versus borrowed patterns

No dependency is adopted in this section.

| Reference | Pattern worth borrowing | Native LMS-BOT implementation | Disposition |
|---|---|---|---|
| LangGraph | Typed graph nodes, state transitions, conditional edges | TaskGraphPort and versioned stage contracts | ADAPT |
| Temporal | Durable execution, activity identity, recovery and effect reconciliation | RuntimeDO checkpoints and idempotent action records | ADAPT |
| Restate | Durable promises and explicit side-effect handling | Action gateway receipts and effect reconciliation | ADAPT |
| Inngest | Event-driven functions and resumable execution | Typed Worker operation events and checkpointed tasks | ADAPT |
| Cloudflare Durable Objects | Single-owner state and transactional coordination | Existing per-user DO ownership | ADOPT AS PLATFORM PRIMITIVE |
| Trigger.dev | Observable task runs, retries and execution history | Task receipts and stage history | ADAPT |
| Generic autonomous-agent frameworks | Tool calling and delegated execution | Reimplement only the needed capability boundary | REJECT AS DEPENDENCY |

The owner has explicitly decided that the orchestration system is purpose-built.

This is not a claim that the references are technically inferior. They solve broader problems and may carry runtime, state or authorization assumptions that are inappropriate for this specific service.

Build-native elements without a direct dependency

Tenant-bound task contracts.

Effort-to-benchmark compatibility.

The unified paid admission policy.

Model assignment with per-task evidence.

Formal-claim consumption.

Course-evidence authority.

Human approval and draft-only action boundaries.

Neural Wiki lifecycle integration.

Product-specific artifact completion contracts.

These are the service's own governing semantics.

4.7 Plugin contract and capability non-expansion

A new plugin is admitted through a versioned TaskPluginManifest.

Required fields:

| Field | Requirement |
|---|---|
| pluginId | Stable identity |
| pluginVersion | Immutable revision |
| taskTypes | Supported task types |
| inputContract | Required inputs and schemas |
| outputContract | Output artifact schemas |
| stages | Typed operations and dependencies |
| requiredCapabilities | Exact permission requirements |
| allowedExecutors | Permitted executor classes |
| effortProfile | T0 effort-policy reference |
| modelRequirements | Task capability and variant requirements |
| budgetProfile | BK04 estimate source |
| humanGates | Mandatory user actions |
| verificationContract | Required assertions and fixtures |
| retryPolicy | Idempotency and uncertainty behavior |
| failureContract | Typed failure outcomes |
| provenance | Source, owner and revision |

Non-expansion invariant

Let:

C_p = capabilities declared by the plugin.
C_g = capabilities granted by the trusted gateway.
C_t = capabilities permitted for the current task.
C_r = capabilities allowed by runtime policy.

Then:

C_effective = C_p ∩ C_g ∩ C_t ∩ C_r

A plugin can narrow its requirements. It cannot enlarge the effective grant.

Similarly:

A plugin cannot call the provider without a BK04 reservation.

A plugin cannot modify its own verification policy.

A plugin cannot alter the Decider pin.

A plugin cannot create a new provider connection.

A plugin cannot change the daily cap.

A plugin cannot grant itself submission or sending authority.

FM05's rule is generalized: a grade or plugin declaration can narrow a grant, never create one.

4.8 Internal-systems declaration contract

The Source 5 inventory is not an unstructured list of features. Every algorithm or design system must declare its behavior to the harness.

InternalSystemManifest:

systemId
classification: algorithm / design / optimization
ownerModule
inputSchema
outputSchema
invariants
requiredEvidence
executorProfile
modelRequirements
effortPolicyRef
budgetPolicyRef
failureSemantics
retrySemantics
verificationContract
formalClaimRefs
implementationPaths
humanGate
version
provenance

This is an integration declaration. It does not replace the internal-system inventory or the individual proceeding contracts.

Inventory validation

| Inventory item | Declaration fit | Framework change required? |
|---|---|---|
| G-A1 Expected-cost estimation | Model-routing subsystem | No |
| G-A2 Task capability profiles | Model-routing subsystem | No |
| G-A3 Effort compatibility | Effort/model policy | No |
| G-A4 Protected hybrid retrieval | Retrieval plugin with mandatory evidence-group contract | No, provided retrieval output supports protected-group receipts |
| G-A5 Transcript–textbook alignment | Media/Study algorithm plugin | No |
| G-A6 Lecture highlight selection | Media analysis plugin | No |
| G-A7 Learner-memory projection | Knowledge subsystem plugin | No |
| G-A8 Weakness inference | Study/Neural Wiki proposal plugin | No |
| G-A9 Multi-paper evidence synthesis | Research/Study plugin | No |
| G-D1 Durable task DAG | Native harness core | No; this is the framework itself |
| G-D2 Dynamic thinking effort | Effort policy | No |
| G-D3 Executor routing | Executor registry | No |
| G-D4 Decider facade | Restricted decision plugin | No |
| G-D5 Browser runtime | Browser executor | No |
| G-D6 RSI/configuration tuning | Refinement lifecycle plugin | No |
| G-D7 Lean bridge | Formal verification subsystem | No |
| G-D8 Attendance | Future typed task plugin under U33/U33a/U34 | No; requires its own authorization manifest |
| G-D9 Video-only announcements | Digest reconciliation plugin | No |
| G-D10 Student skills | Task plugin and artifact lifecycle | No |
| G-D11 Telemetry/feedback | Event and feedback plugin | No |
| G-O1 Rolling transcription | Media processing optimization | No |
| G-O2 STT measurement | Provider evaluation plugin | No |
| G-O3 Catalog reconciliation | Registry maintenance operation | No |
| G-O4 Embedding conformance | RAG provider adapter | No |
| G-O5 Workroom polling optimization | Excluded from LMS-BOT | Not applicable |
| G-O6 Roadmap telemetry | Development tooling, not product execution | No |
| G-O7 Progressive delivery | Task completion and artifact revision policy | No |

Result: the declaration shape accommodates the confirmed inventory without changing the framework.

Two qualifications:

The exact draft C13/C20 and other C-contract texts not embedded in Source 5 remain unavailable. This validation uses only the load-bearing inventory and contract summaries actually supplied.

A future plugin that requires a new execution primitive, such as a new privileged external-effect class, requires a framework change and a new authority review. It cannot be accommodated merely by adding a manifest field.

4.9 Self-application to the development workflow

The product harness and the development harness share principles, not credentials or state.

| Component | Development workflow | Product runtime |
|---|---|---|
| Task DAG | Yes, as a contract | Yes |
| Effort policy | Optional research/implementation planning | Yes, with paid admission |
| Executor registry | Yes, with development-agent capabilities | Yes, with product capabilities |
| Independent verification | Yes | Yes |
| Artifact provenance | Yes | Yes |
| User credential access | Never inherited from product runtime | Per-user, authorized |
| Paid counter | Development environment's own controls | BK04 |
| Decider | Existing development workflow policy | Pinned in-service Decider |
| Tracker claim/frontier semantics | Deferred to tracker commission | Same plug-in boundary |

The development harness must not inherit LMS credentials or user memory.

The product runtime must not inherit repository write privileges.

Build-workflow lessons retained

Claim and frontier interfaces should be exposed, but their semantics await the tracker.

Independent verification is already justified by the dropped-file incident.

The decision ledger follows decisions/rows/ → CI-generated decisions.tsv.

The CI merge gate remains ci + policy.

The formal bridge supplies proof-backed constraints to production code; it does not replace ordinary CI.

---

§5 — Unit-ready roadmap breakdown
5.1 Registration principles

The existing version ladder continues. This memo does not alter the v0.1.0–v1.0.0 history.

The following units are proposed for registration. IDs are checked against the supplied board revision 93 snapshot, not a fresh live-board readback.

Three rules apply:

An existing registered unit is never silently renamed or repurposed.

A design unit may precede implementation, but its completion cannot be reported as implementation completion.

A unit whose semantics depend on the tracker commission remains held until the tracker answer lands.

5.2 T0 — Task and effort contracts
ER01 / ER02 intent preserved

| Proposed unit | Version | Predecessors | Scope |
|---|---|---|---|
| TX01 — Canonical task taxonomy and per-type contracts | v1.1.0 | Existing task contracts, BA02 | Register the eleven task types, transcription sub-shapes, evidence prerequisites, stage graphs, retry/idempotency behavior, human gates and observable completion contracts. Include the future-type admission rule. |
| ER01 — Five-level thinking-budget contract | v1.2.0 | BK10, BK04 | Register the five owner-defined budgets, provider-effort mapping, effective-effort reporting, hard-work/flash compatibility interface and receipt schema. Preserve the existing registered intent. |
| ER02 — Deterministic effort policy | v1.2.0 | ER01, TX01, OR01 | Implement the evidenced signal function, base task levels, escalation/de-escalation, hard-work classification, flash-Max enforcement and BK04 admission behavior. |

TX01 is a proposed new identifier. It must be collision-checked before registration.

ER01/ER02 are already described as collision-free in Source 2b but are not yet registered at revision 93. Their registration must remain a separate board operation.

5.3 T1 — FM07 bridge

| Proposed unit | Version | Predecessors | Scope |
|---|---|---|---|
| FM07.1 — Formal claim certificate and registry conformance | v1.0.0 | FM01.1, FM01.2, FM07 | Extend claims.json with the versioned certificate and conformance metadata; produce the certificate through formal CI; reject sorry-bearing, hash-stale and unverified theorem identities. |
| FM07.2 — Implementation-drift and conformance gate | v1.0.0 | FM07.1, FM02, FM03.1 | Bind each claim's implementation digest and fixture hash; execute the named fixture on affected TypeScript changes; fail ci on stale or failed load-bearing claims. |
| FM07.3 — Proof-lag reporting and promotion policy | v1.0.0 | FM07.1, FM07.2, FM05 | Implement the honest lag states, PR/roadmap claim restrictions, escalation and owner-approved claim-class promotion interface. |

The FM07.1–FM07.3 suffixes are proposed identifiers. They require collision checking against any subsequent FM registration.

The formal contributor's proof assignment remains unchanged.

5.4 T2 — Model-routing deepening

| Proposed unit | Version | Predecessors | Scope |
|---|---|---|---|
| MR03 — Task-specific capability evidence | v1.2.0 | BK10, TX01 | Add per-task evidence records, benchmark identity, measured coverage, provenance, calibration and automatic-assignment refusal for unsupported task classes. |
| MR04 — Effort-variant compatibility | v1.2.0 | MR03, ER01 | Preserve measured effort variants through assignment; require same-variant evidence or a validated paired calibration. |
| MR05 — Expected cost per task | v1.2.0 | BK04, BK09.1, BK09.2, MR03, ER02 | Build receipt-fed task cost estimates including cache reads/writes, retries and actual model price revisions; reserve through BK04 and reconcile actual provider settlements. |
| MR06 — Image billing profile and admission | v1.4.0 | BK04, BK10, IM01 | Define image-native billing units, maximum exposure, quality evidence and paid-counter admission; refuse unpriced models from automatic paid assignment. |

These identifiers are absent from the supplied revision 93 board inventory, but must be rechecked immediately before registration.

MR05 must not absorb C20's conversion/fee-order determination. It consumes the gateway's authoritative settlement.

5.5 T3 — Own-harness framework

| Proposed unit | Version | Predecessors | Scope |
|---|---|---|---|
| OR05 — Native harness component contracts | v1.1.0 | OR01, TX01, ER01, ER02, MR01, MR02 | Define the product-native interfaces for graph execution, effort policy, model assignment, executor assignment, budget admission and verification. |
| OR06 — Task plugin manifest and admission | v1.3.0 | OR05, FM05, AR01 | Implement the versioned plugin manifest, capability intersection, verification requirements and non-expansion checks. |
| OR07 — Internal-system declaration registry | v1.3.0 | OR06, FM07.1 | Register G-A, G-D and G-O systems using the validated InternalSystemManifest; preserve their own proceeding contracts and formal-claim references. |
| OR08 — Harness runtime integration | v1.3.0 | OR05, OR06, OR02, OR03, OR04 | Integrate the native contracts with UserRuntimeDO and the five Workers, with durable task transitions and independent readback. |
| OR09 — Development/product harness boundary | v1.3.0 | OR05, OR07 | Establish separate development and product executor profiles, artifact namespaces, credentials and state ownership. |

OR05–OR09 are new proposed units. Their predecessors refer to the Round 4 OR family and existing board contracts.

5.6 Explicitly held units

The following are not registered by this commission:

| Item | Reason for hold |
|---|---|
| AR02 — Claim/lease semantics | Tracker commission owns the vocabulary and fencing semantics |
| AR03 — Bottleneck and ready-frontier semantics | Tracker commission owns CPM, descendant weighting and frontier computation |
| Any new decision-ledger writer unit | Owner-ratified rows/index mechanism already governs |
| A replacement model registry | BK10 is the sole catalog |
| A new orchestration Worker | Explicitly prohibited |
| A second paid counter | BK04 is authoritative |

AR04 independent verification remains eligible for registration because it is a product/build verification mechanism, not one of the deferred coordination algorithms.

5.7 Dependency graph

The intended implementation order is:

TX01: Task taxonomy
ER01: Effort contract
ER02: Effort policy
MR03: Task capability
MR04: Effort compatibility
MR05: Expected cost
MR06: Image billing
OR01: Task graph contracts
OR05: Harness contracts
FM07.1: Claim certificate
FM07.2: Conformance gate
FM07.3: Promotion/lag
OR06: Plugin admission
OR07: Internal-system registry
OR08: Runtime integration
OR09: Harness separation
OR02: DAG scheduler
OR03: Recovery
OR04: Verification

The graph is a proposed dependency representation, not a claim that these units have been registered.

5.8 Required pstack evidence

Every implementation unit must provide:

Architected types and contracts before implementation.

A meaningful red test before the positive implementation test.

A prove-it-works readback from the actual consumer.

Blast-radius analysis.

A decisions/rows/ entry for behavior-changing decisions.

Actual failure-path evidence.

A precise distinction between locally tested, CI-tested and live-verified behavior.

A model-generated implementation report cannot substitute for the consumer readback.

---

§6 — Deferral and dependency impact
6.1 Tracker-owned coordination semantics

The tracker commission's result is a required integration input.

| Topic | What this memo defines | What remains deferred | What changes when the tracker lands |
|---|---|---|---|
| Claim states/fencing | Product-runtime claim interface | State vocabulary, lease and generation rules | CoordinationPort implementation and OR08 integration |
| Bottleneck priority | Product-runtime bottleneck input/output contract | Exact CPM and descendant-weighting function | BottleneckSignalPort implementation; AR03 registration |
| Ready frontier | Product-runtime readiness subscription | Ready-set predicate and signalling semantics | ReadyFrontierPort implementation; AR03 registration |
| Ledger serialization | Existing row-write/index-read boundary | No outstanding mechanism design | No new unit; adapt consumers only if tracker exposes a necessary compatible interface |

The first three are provisional only at their interface adapters. The task graph, effort policy, task completion semantics and authorization model do not depend on a particular tracker algorithm.

The fourth is not an open design question. decisions/rows/ is the write source and decisions.tsv is generated by CI. Any tracker proposal that attempts to replace this must be rejected or brought back as an explicit owner decision.

6.2 ER01/ER02 registration

The stubs are design obligations, not implementation evidence.

ER01 remains the five-level contract.

ER02 remains the deterministic policy.

This memo fills their design content.

Registration must still occur through the roadmap.

Their acceptance requires the specified fixtures and receipts.

No stub scope change is needed.

6.3 FM07 owner-reserved decision

The promotion-state mechanism is designed, but the owner has reserved the proof-class and assurance decision.

____ — which formal claim classes may become build-load-bearing, and at what assurance level.

Until this is resolved:

Certificates may be generated.

Conformance fixtures may run.

Proof status may be reported honestly.

Build-load-bearing promotion remains disabled for classes without owner approval.

This is not a blocker to the scaffold or initial conformance work.

6.4 BK09.2 and C20

The cost estimator consumes the BAZE gateway's actual settlement fields.

It does not determine the internal arithmetic order of USD conversion, fee application and rounding.

That question belongs to C20.

If C20 changes the interpretation of deducted_credit or the meaning of its supporting fields, MR05 must update its normalization adapter, but it must not establish an independent settlement authority.

6.5 BK10 catalog maintenance

The catalog counts and pin are settled.

The routing deepening work consumes the current pin. It does not create a second catalog.

Monthly remeasurement and immediate re-pin for decisions depending on exact membership remain the existing registry maintenance rule.

§7 — Blanks

The following items could not be determined from the embedded source material. They are deliberately preserved as blanks.

| ID | Blank | Why it remains blank | Exact closure evidence |
|---|---|---|---|
| B01 | Task-specific hard-work quantitative complexity thresholds | Owner's hard-work concept is established, but numeric complexity cutoffs are not supplied | Approved ER02 policy table and boundary fixtures |
| B02 | Provider-specific mapping from 8K/16K/64K/96K/128K to actual model effort controls | The owner defines budgets, not the exact mapping for every model | Per-model provider conformance receipts |
| B03 | Whether a provider exposes its actual effective reasoning effort | Not established for every registered model | Provider response/readback evidence |
| B04 | Minimum benchmark sample size by task class | No class-specific statistical acceptance protocol is embedded | Benchmark protocol with sample and uncertainty criteria |
| B05 | Exact confidence/coverage requirement for cost reservation estimation | The cost estimator design is specified, but its accepted underestimation rate is not | Owner-approved cost-risk policy and held-out receipts |
| B06 | Minimum cost-receipt history before automatic task-cost estimation | No minimum count is supplied | Empirical estimator calibration |
| B07 | Image billing units for gpt-image-2.5-sunburst | Registry marks it unpriced; gateway-native billing dimensions are not supplied | Exact model billing card and paired settlement receipt |
| B08 | Image quality benchmark thresholds | No validated image acceptance suite is embedded | Owner-approved image fixture suite and measured results |
| B09 | FM07 load-bearing proof classes and assurance levels | Reserved by C13 §8 | Explicit owner ruling |
| B10 | Whether deterministic Lean-to-TypeScript extraction can be sound for any claim class | No such evidence is embedded | Reproducible extraction proof and budget-fixture equivalence |
| B11 | Exact sorry inspection API used by the current formal checker | The requirement is clear, but the checker implementation is not embedded | Source readback of scripts/ci/formal.mjs and Lean declaration traversal |
| B12 | Whether implementationDigest can be integrated into the existing certificate schema without a version migration | Existing claims contain implementation paths but not their digest | Current schema and formal CI implementation readback |
| B13 | Exact formal conformance fixture schema beyond the named budget fixture | Only the registered fixture path and observed status are supplied | tests/formal-conformance/ source and actual test consumers |
| B14 | Current board collisions for proposed FM07.1–FM07.3 and TX01 | Source snapshot is revision 93; no later collision sweep is embedded | Live units.json readback immediately before registration |
| B15 | Exact TaskTypeManifest schema already present in any implementation branch | The commission provides the required conceptual contract, not a complete codebase inventory | Repository implementation readback |
| B16 | Tracker's eventual claim/frontier/bottleneck port schema | Separate commission pending | Landed tracker contract |
| B17 | Whether any tracker change requires an adapter version bump | Depends on its eventual contract | Tracker integration review |
| B18 | Full C13 §8 text and the detailed proceeding contracts from INTERNAL_SYSTEMS_LISTUP.md | Source 5 explicitly says the full contract text is on the package shelf, not embedded | Exact C13/C20 source readback |
| B19 | Per-type deadline-priority weights | Deadline pressure is a scheduling signal; actual task priority weights are not established | Approved policy and observed scheduling comparison |
| B20 | Exact minimum evidence pack for a task classified as blocked_source versus awaiting_user | General behavior is specified, but all task-specific missing-source mappings are not | Eleven-type conformance fixtures |
| B21 | Task-specific provider failure/retry budgets | Retry identities and uncertainty rules are specified, not numeric retry maxima | Provider-specific failure measurements and approved limits |
| B22 | Native harness event retention period | The task receipt architecture does not establish a retention duration | Privacy/retention decision and storage policy |
| B23 | Exact internal-system declarations for all inventory items | Source 5 embeds the definitive inventory head but not all C-contract implementation details | Full inventory and proceeding-contract readback |
| B24 | Formal model and fixture treatment for G-A8/G-A9 | Their research problems are identified, but their mathematical models are not yet specified | Separate theorem and evidence contracts |
| B25 | Whether an image-generation route can expose a conservative maximum charge before dispatch | Existing live usage is not proof of pre-dispatch bounded exposure | Gateway pricing and maximum-request receipt |

7.1 Explicit non-blanks

These are settled and must not reappear as open questions:

The Decider identity and version.

The $5/user/day cap.

The five-Worker architecture.

The single model catalog.

The BAZE catalog counts and pin.

The owner-pinned Terra and Sonnet 5-5 chat defaults.

The lecture-stt/general-transcription capability distinction.

Attendance opt-in semantics.

The decision-row/index architecture.

The prohibition on adopting an external orchestration framework as a dependency.

The prohibition on copying restrictive-license implementations.

The Lean v4.19.0 toolchain and assigned contributor.

The ER01/ER02 intended scopes.

---

Final design judgment

Round 5 establishes the missing foundation between the service's model catalog, task definitions, executable graph and formally verified behavior.

The most important outcome is the separation of three things that are often confused:

A model can be capable without being authorized.

A task can be planned without being executable.

A theorem can be proved without yet constraining production code.

The architecture must preserve all three distinctions.

The recommended implementation sequence is:

1. Land TX01, ER01 and ER02 as complete contracts.
2. Land MR03 and MR04 before allowing broader automatic task-specific model assignment.
3. Build MR05 on BK04 receipts, without reopening C20.
4. Land FM07.1 and FM07.2, initially making only fully conformant, owner-approved claims load-bearing.
5. Build OR05–OR08 around the native five-Worker execution base.
6. Integrate the tracker-owned coordination ports only after its separate commission lands.

The result should be a service where a student's request becomes a measurable, recoverable and evidence-governed workflow—not merely a series of model calls.

No code has been implemented, no Lean theorem has been newly proved, no PR has been opened and no deployment has been performed by this memo.

Source basis: the Round 5 metaprompt and its embedded Sources 1–5, including the FM07 registration, complete Round 4 audit, BK10 settled premises, harness constraints and internal-systems inventory.

Implementation handoff: Muse can begin TX01, ER01/ER02, MR03/MR04 and FM07.1 as independently claimable design/implementation work, subject to the stated predecessor and board-collision checks. The four tracker-owned coordination mechanisms and the owner-reserved proof-class decision must remain outside those claims until their respective evidence arrives.
