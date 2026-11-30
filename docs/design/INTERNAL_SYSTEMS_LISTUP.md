# INTERNAL_SYSTEMS_LISTUP — Consolidated internal-systems list-up (Astra commission, audited)

Status: design record, filed 2026-11-30 per the audit's landing recommendation.

Source: Astra list-up commission answer ("LMS-BOT — Internal-Systems List-Up & Research Commission", ChatGPT session 6b0c5b8f-04c8-83ee-8381-89990369dd65, processing 11m 14s, harvested 2026-11-30). The draft judged is Muse's internal-systems list-up draft (28 items: feature inventory, algorithm inventory with file paths, architecture, and gaps against roadmap + spec).

Audit: Muse audit lane, 2026-11-30 — verdicts SOUND 6 · CORRECT-IN-PART 3 · UNSOUND 0; one citation UNVERIFIABLE (EVIRAG, flagged by Astra itself and excluded from adopted prior art). The answer proposes no silent model swap and touches neither the Decider pin nor the US$5/user/day cap.

Board state: re-based at filing — units.json revision 73 at assembly (158 units: 59 merged · 11 claimed · 79 unclaimed · 9 blocked_source); revision 77 at the post-landing correction (158 units: 62 merged · 10 claimed · 77 unclaimed · 9 blocked_source). Astra's revision-62 figures in §0 are its session-time readback.

Conventions: the text below is the commission answer, with bracketed landing amendments marked [Landing amendment], [Audit amendment], [Owner decision] or [Flag: ...]. Contracts in §3 are drafts for owner approval; none is in force. Two owner decisions are recorded in this filing (both 2026-11-30 02:42 KST): (1) G-D8 attendance registration approved with authorization semantics option (c) — written into the §1 G-D8 entry and into contract C14; (2) the BK09.2 §5.2 conversion/fee-order determination restored as an explicit contract C20 deliverable.

Not filed here: the wait-for sets in §4 (named with their gates, so the omission is visible), and the answer's §5 (recommended proceeding order) and §6 (final design judgment), which remain in the harvest record.

---

§0 — Verdict summary
0.1 Muse draft: 28-item audit

Item | Verdict | Final determination
G-A1 | CONFIRM | Task-specific expected-cost estimation
G-A2 | CONFIRM | Task-specific capability profiles
G-A3 | CONFIRM | Effort-variant-compatible model assignment
G-A4 | CONFIRM | Protected hybrid retrieval and ranking
G-A5 | CONFIRM | Transcript–textbook alignment
G-A6 | CONFIRM | Multimodal lecture-highlight selection
G-A7 | CONFIRM | Bounded learner-memory projection
G-D1 | CONFIRM | Durable task DAG orchestration
G-D2 | CONFIRM | Dynamic thinking-effort routing
G-D3 | CONFIRM | Executor registry and capability contracts
G-D4 | CONFIRM | Decider facade and invocation policy
G-D5 | CONFIRM | Browser runtime completion
G-D6 | CONFIRM | RSI and configuration-tuning lifecycle
G-D7 | CONFIRM | Lean proof-to-build bridge
G-D8 | CONFIRM | Attendance detection and execution
G-D9 | CONFIRM | Video-only announcement reconciliation
G-O1 | CONFIRM | Rolling transcription and overlap reconciliation
G-O2 | CONFIRM | STT quality/cost measurement
G-O3 | CONFIRM, narrowed | Catalog snapshot reconciliation and refresh policy
G-O4 | CONFIRM | Embedding broker conformance and batching
G-O5 | REJECT | Agent Workroom operational optimization, not LMS-BOT
G-O6 | CONFIRM | Roadmap telemetry metric refinement
G-O7 | CONFIRM | Progressive delivery and semester-aware precomputation
Commodity 1 | CONFIRM | Hosted STT and embedding models
Commodity 2 | CONFIRM | LangGraph framework
Commodity 3 | CONFIRM | Standard encryption, OAuth and calendar idempotency
Commodity 4 | CONFIRM | Basic CI affected-test selection
Commodity 5 | CONFIRM | Lean/Lake toolchain

Three corrections to Muse's draft are necessary.

G-O3 is no longer an unresolved catalog-selection problem: the current routing registry explicitly pins the newer ef0641d8... catalog revision. The historical discrepancy still deserves reconciliation evidence, but it does not justify another model registry.

G-O5 belongs to a different system. Its operational measurements cannot be used to establish an LMS-BOT product requirement.

The draft's feature inventory is incomplete as a representation of the current product direction. The newly registered SK01–SK12 student-skill family and TF01–TF02 feedback/telemetry family introduce substantial additional design and research obligations.

0.2 New items

I add four items.

ID | Classification | Title | Evidence
G-A8 | ORIGINAL-ALGORITHM | Learner mastery and weakness inference | SK05, SK07
G-A9 | ORIGINAL-ALGORITHM | Multi-paper claim agreement and evidence synthesis | SK12
G-D10 | ORIGINAL-DESIGN | Student skill execution and artifact-production architecture | SK01–SK12, GW01, GW04
G-D11 | ORIGINAL-DESIGN | Task-quality telemetry and explicit feedback integration | TF01, TF02, FB01, FB02

These are not claims that all four require bespoke machine-learning models. The requirement is to design the algorithms and system contracts that govern their behavior. Commodity libraries may be used underneath.

Repository reconciliation: I read the repository's default-branch files during this session. The latest commit returned by the commit readback is b60c2f42d08aa24f5c48dd221ec496947b434c12 (PR #186). The live roadmap file reports units.json revision 62, with 153 units: 55 merged, 9 claimed, 80 unclaimed and 9 blocked-source. This supersedes the attached revision-61 snapshot for current board-state claims.

Sources: live units.json, ROADMAP_VERSIONS.md.

[Landing note — board re-based at filing: Astra's readback above is its session-time state (units.json revision 62). At filing (2026-11-30), units.json is revision 73 with 158 units: 59 merged · 11 claimed · 79 unclaimed · 9 blocked_source (revision 77 at the post-landing correction: 62 merged · 10 claimed · 77 unclaimed · 9 blocked_source). Classifications and verdicts are unaffected.]

---

§1 — Task A: Definitive internal-systems list
1.1 ORIGINAL-ALGORITHM

G-A1 — Task-specific expected-cost estimation

Verdict: CONFIRM.

Problem: The existing cost key adds input and output price per million tokens. It cannot estimate the bill for a particular task without its expected input/output distribution.

Evidence: Source 1 §2 AL-2; packages/contracts/src/model-routing.ts; Source 5 §2.

Board: BK10 merged; new registration required.

Research boundary: Estimate expected input, output and retry consumption by task class. Actual settlement remains exclusively with BK04.

G-A2 — Task-specific capability profiles

Verdict: CONFIRM.

Problem: A general Artificial Analysis Intelligence Index cannot establish equivalent performance in Korean literary interpretation, coding, financial modelling, document extraction and other distinct tasks.

Evidence: Source 5 §2; packages/contracts/src/model-routing.ts, AaEvidence.

Board: BK10 merged; new registration required.

Research boundary: Construct task-specific evidence profiles without treating unmeasured performance as known.

G-A3 — Effort-variant-compatible model assignment

Verdict: CONFIRM.

Problem: A benchmark measured at one reasoning effort cannot automatically substantiate a model assignment at another effort.

Evidence: Source 1 §2 AL-2; Source 5 §2; packages/contracts/src/model-routing.ts.

Board: BK10 merged; new registration required.

Research boundary: Preserve the exact benchmark variant and distinguish measured, interpolated and unmeasured performance.

G-A4 — Protected hybrid and sparse retrieval ranking

Verdict: CONFIRM.

Problem: Ordinary dense similarity and rank fusion cannot guarantee that mandatory evidence groups survive candidate selection and truncation.

Evidence: Source 1 §4-A; Source 2 RAG-05, SR01, SR03 and RAG-07.

Board: RAG-05, SR03, RAG-07.

Research boundary: Candidate quotas, protected-group survival, Korean lexical retrieval, anchors, neighbors, distant links and receipt generation.

G-A5 — Offline transcript-to-textbook alignment

Verdict: CONFIRM.

Problem: Lecture recordings must be aligned to textbook passages, including uncertain transcription and possible textbook errors.

Evidence: Source 3 F4; Source 1 Appendix; Source 2 VX01–VX07 roadmap family.

Board: VX01–VX07; dedicated algorithm registration required.

Research boundary: Sequence alignment, semantic matching, structural anchors and explicit mismatch confidence.

G-A6 — Lecture highlight and screenshot selection

Verdict: CONFIRM.

Problem: The system needs a reproducible multimodal salience policy for selecting lecture moments worth revisiting.

Evidence: Source 3 F3 and §3 Inferred; packages/contracts/src/model-routing.ts, highlight-selection profile.

Board: U35–U39; VX family; dedicated algorithm registration required.

Research boundary: Fuse instructor emphasis, slide changes, announcements, examination references and transcript structure.

G-A7 — Learner-memory readable projection selection

Verdict: CONFIRM.

Problem: Confirmed learner information must be selected and compacted within strict projection budgets without silently losing canonical information.

Evidence: Source 2 MY05.1; packages/vault/src/learner-memory/projection.ts.

Board: MY05.1, MY05.2.

Research boundary: Budgeted selection, provenance preservation, deletion awareness and proposed compaction.

G-A8 — Learner mastery and weakness inference NEW

Problem: SK05 produces question-level performance records; SK07 must turn those observations into defensible weakness diagnoses and proposals for learner-memory updates.

Evidence: Source 2 SK05/SK07; docs/design/STUDENT_SKILL_LISTUP.md §7.

Board: SK05, SK07, MY01; new algorithm registration required.

Research boundary: Distinguish lack of knowledge from guessing, careless mistakes, ambiguous questions and insufficient observations.


[Landing amendment — LM-1 vocabulary: this item is recorded under the learner-memory addendum's vocabulary. Its outputs are weakness hypotheses — derived, revisable interpretations over observed assessment events — never mastery percentages. No scalar default mastery exists anywhere in the MY design, and validating a measurement model later does not by itself unlock a mastery display; any such display is a separate design decision, not a milestone of this item.]
G-A9 — Multi-paper claim agreement and evidence synthesis NEW

Problem: SK12 requires an agreement distribution across retrieved papers, without mistaking repeated citations or correlated studies for independent evidence.

Evidence: Source 2 SK12; docs/design/STUDENT_SKILL_LISTUP.md §§7–8.

Board: SK01, SK02, SK12; new algorithm registration required.

Research boundary: Atomic claims, evidence attribution, contradiction classification, study dependence and denominator-correct agreement statistics.

1.2 ORIGINAL-DESIGN

G-D1 — Durable task DAG orchestration

Verdict: CONFIRM.

Problem: The existing LangGraph graph contains only START → dispatch → END. It does not yet constitute the proposed multi-stage orchestration engine.

Evidence: Source 1 §3; packages/core/src/action-graph.ts; Source 5 R4.1 §0.1.

Board: R4 T1; new versioned units required.

Design boundary: Task contracts, typed stages, dependency management, checkpointing, recovery and independent completion verification.


[Flags: PENDING ROUND-4 FULL TEXT; RUNTIME VIEW PENDING — design depth waits on the Round 4 full text (chunks 2–6) and on runtime evidence.]
G-D2 — Dynamic thinking-effort routing

Verdict: CONFIRM.

Problem: The existing three-tier difficulty policy cannot express the five-level reasoning budget, task difficulty, stakes, deadline and evidence-based escalation described by Round 4.

Evidence: Source 1 §4-B; Source 5 R4.1 T2.

Board: BK10; R4 T2; new units required.

Design boundary: Effort selection and escalation, not model identity selection.


[Flag: PENDING ROUND-4 FULL TEXT — design depth for this item waits on the Round 4 full text (chunks 2–6).]
G-D3 — Executor routing and capability contracts

Verdict: CONFIRM.

Problem: Plugin/action registration does not provide a complete independent routing layer for main agents, subagents, browser execution and Python execution.

Evidence: Source 1 §3; packages/core/src/action-gateway.ts; Source 2 BA08, PK02–PK04.2.

Board: BA08, PK02, PK03, PK04.1, PK04.2; R4 T3.

Design boundary: Executor identity, capabilities, isolation, admission, concurrency and output contracts.


[Flags: PENDING ROUND-4 FULL TEXT; RUNTIME VIEW PENDING — design depth waits on the Round 4 full text (chunks 2–6) and on runtime evidence.]
G-D4 — Decider invocation policy and facade

Verdict: CONFIRM.

Problem: The pinned Decider route exists as a decision boundary, but packages/core/src/decider.ts is absent in the current readback.

Evidence: Source 1 §4-B; Source 2 BA07.1 and BA07.2.

Board: BA07.1 and BA07.2, both blocked_source.

Design boundary: Exact-route conformance, request/response validation, receipts, genuine-ambiguity invocation and safe unavailable behavior.

Important: No alternative model may silently replace the pinned Decider.

G-D5 — Browser runtime completion

Verdict: CONFIRM.

Problem: Admission is not execution. Driver lifecycle, takeover, scheduling and readback remain distinct implementation obligations.

Evidence: workers/gateway/src/durable/user-runtime.ts; Source 2 BA05, BA08, BA09, BA14.

Board: BA04.2, BA05, BA08, BA09, BA14 and associated BA11–BA15 units.

[RUNTIME VIEW PENDING]


[Flag: RUNTIME VIEW PENDING — finalization waits on dots' runtime reply (browser lifecycle evidence).]
G-D6 — RSI and configuration-tuning lifecycle

Verdict: CONFIRM.

Problem: Existing learner-tuning contracts do not constitute a complete proposal → independent evaluation → activation → rollback lifecycle.

Evidence: Source 2 RI01–RI04 and TR01–TR03; packages/vault/src/learner-memory/.

Board: RI01–RI04, TR01–TR03, IG02, IG03.

Design boundary: Per-user configuration and approved artifacts only. No self-modification of shared code, model assignments, permissions or daily spending limits.


[Flags: PENDING ROUND-4 FULL TEXT; RUNTIME VIEW PENDING — design depth waits on the Round 4 full text (chunks 2–6) and on runtime evidence.]
G-D7 — Lean proof-to-build bridge

Verdict: CONFIRM.

Problem: A theorem accepted by Lean is not automatically a verified guarantee about the production TypeScript implementation.

Evidence: Source 2 FM07; formal/claims.json; scripts/ci/formal.mjs.

Board: FM01.1, FM01.2, FM07.

Special research: The three FM07 delegated questions must be resolved in this commission's research and contract.

G-D8 — Attendance detection and enabled attendance execution

Verdict: CONFIRM.

Problem: The specification requires attendance-status detection based on the actual attendance marker and permits direct processing when enabled. The current inventory identifies no corresponding production implementation.

Evidence: Source 3 F3, §5 and §6; Source 1 Appendix.

Board: Unregistered — registration requires owner decision.

Reserved: The precise authorization semantics of direct attendance execution. The specification's specific permission and its general write-approval rule must be reconciled by the owner.


[Owner decision — 2026-11-30 02:42 KST: registration APPROVED and authorization semantics decided as option (c). The attendance work is registered on the board as U33 (attendance reading), U33a (attendance notification) and U34 (attendance execution), with the task cards' own numbering from .specify/specs/003-lecture-review/tasks.md. The semantics recorded in U34's scope: the user opts in once per course/semester; after that the bot performs quiet direct attendance on its own; when the attendance marker disagrees with expectation or the observed state is ambiguous, it stops and asks for that execution. This reconciles SPEC_DRAFT_v2 §6 decision 1 (direct attendance when enabled, not foregrounded) with §5 (write actions require user approval): the persistent opt-in is the approval, and the ambiguous case falls back to per-execution approval. Contract C14 in §3 below is filed with this decision written in.]
G-D9 — Video-only announcement reconciliation

Verdict: CONFIRM.

Problem: Extracting a date from a transcript is not equivalent to establishing that the instructor announced something absent from LMS notices.

Evidence: Source 3 F4; Source 1 §2 AL-7 and Appendix; Source 2 U43/U44.

Board: U43/U44; new reconciliation unit required.

Design boundary: Cross-source identity, event matching, confidence and explicit video-only tagging.

G-D10 — Student skill execution and artifact-production architecture NEW

Problem: The new student-skill family requires a coherent execution and artifact lifecycle spanning research, summaries, study materials, presentations, documents and feedback.

Evidence: Source 2 SK01–SK12; docs/design/STUDENT_SKILL_LISTUP.md.

Board: SK01–SK12, GW01, GW04, SK08.2.

[PENDING ROUND-4 FULL TEXT]

Design boundary: Reusable skill contracts, source-grounded inputs, output adapters, templates, artifact versioning and user approval.


[Flag: PENDING ROUND-4 FULL TEXT — design depth for this item waits on the Round 4 full text (chunks 2–6).]
G-D11 — Task-quality telemetry and explicit feedback architecture NEW

Problem: Technical completion, user satisfaction and actual educational usefulness are different measurements. They must not be conflated.

Evidence: Source 2 TF01, TF02, FB01, FB02; docs/design/STUDENT_SKILL_LISTUP.md §6.

Board: TF01, TF02, FB01, FB02; new integration design required.

Design boundary: Per-task outcome records, privacy minimization, explicit feedback, failure classification and quality evaluation.


[Landing amendment — title: read this item as "Task-quality telemetry and feedback integration — explicit (TF02), implicit (FB01), consent (FB02)". FB01 is the implicit-feedback ingestion channel, not an explicit-feedback surface.]

1.3 OPTIMIZATION

G-O1 — Rolling transcription and overlap reconciliation

Verdict: CONFIRM.

Problem: Current stitching does not perform overlap deduplication. The proposed rolling transcription configuration requires boundary and duplication experiments.

Evidence: Source 1 §2 AL-5/AL-6; Source 2 VX04.

Board: VX03, VX04, VX06.

G-O2 — STT quality and cost measurement

Verdict: CONFIRM.

Problem: One live conformance chunk does not establish general Korean lecture WER, diarization quality or cost distributions.

Evidence: Source 2 ST01; Source 4 v0.3.0; Source 1 §4-C.

Board: ST01 follow-up; VX family.

Measured: One 600.01-second Korean lecture chunk, $0.016694 settled, within the $0.018370 reserved bound. This is not a representative quality benchmark.

G-O3 — BAZE catalog revision reconciliation

Verdict: CONFIRM, NARROWED.

Problem: Historical sampler revisions differ, but the current model-routing registry already identifies ef0641d8... as its catalog revision.

Evidence: packages/contracts/src/model-routing.ts; Source 2 BK10.

Board: BK09.1, BK09.2, BK10.

Correction: Do not create another model catalog or reopen the owner-approved routing identity.

G-O4 — Embedding broker conformance and microbatching

[Audit amendment — G-O3 is narrowed, NOT closed. The ef0641d8 pin is real in code (packages/contracts/src/model-routing.ts:95), and no second registry is to be built. But the pinned snapshot is a membership statement that is already superseded: the 2026-11-30 detail-level re-measurement of the BAZE gateway found 85 models with a pricing block, exactly 69 with complete input+output cards and 60 with none, showed the registry header's "76 unpriced" figure to be a list-view artifact, and found live surfaces the registry does not contain (rerank qwen3-rerank, six embeddings, BAZE Decisions models). A differential re-sample is therefore already due; its vehicle is the owner-approved catalog re-pin (rules-review Q4, approved 2026-11-30 02:37 KST). At filing time that re-pin has NOT landed — verified on main: BAZE_CATALOG_REVISION is still ef0641d8…. [Correction — post-landing verification, 2026-11-30: the re-pin landed while this filing was in flight (PR #243, commit 54653726, merge 6ffa21bf), re-pinning BAZE_CATALOG_REVISION to d7defae3… from the 2026-11-30 full detail-record snapshot; the differential re-sample this amendment called due is thereby discharged. The not-landed sentence was true only of the assembly-time main snapshot (88d5aa4).] Separately, this answer silently dropped the draft G-O3's second half, the BK09.2 §5.2 conversion/fee-order determination; it is restored as an explicit C20 deliverable by owner decision (2026-11-30 02:42 KST).]

Verdict: CONFIRM.

Problem: The synthetic Qwen3 probe establishes dimensional and basic semantic conformance, not production quality, pinned-provider behavior or complete paid-counter integration.

Evidence: Source 2 RAG-03; Source 4 v0.10.0.

Board: RAG-01, RAG-02, RAG-03, RAG-04.

Measured: Six 1,024-dimensional vectors; D1 cosine similarity 0.8916; $0.00000499 reported charge. Provider identity and product-counter admission were not verified in that probe.

G-O5 — Agent Workroom polling optimization

Verdict: REJECT.

Reason: This concerns the separate Agent Workroom's agent wakeup and operational routines, not LMS-BOT's internal system. Source 1 §4-C explicitly identifies it as outside the repository's operational boundary.

Board: None in LMS-BOT.

Disposition: Keep it in the Workroom project, not the LMS-BOT internal-systems register.

G-O6 — Roadmap telemetry metric refinement

Verdict: CONFIRM.

Problem: The telemetry generator exists, but the interpretation and predictive usefulness of its bottleneck metrics can be improved.

Evidence: scripts/roadmap-progress.py; Source 1 §2 AL-9.

Board: Existing implementation; optimization registration required only if a measurable new objective is adopted.

G-O7 — Progressive delivery and semester-aware precomputation

Verdict: CONFIRM.

Problem: The system should deliver a usable first artifact before optional refinements and precompute deadline-sensitive work without wasting paid calls.

Evidence: Source 5 R4.1 T4; Source 2 GW05, SK06.

Board: Unregistered — new versioned units required.

[PENDING ROUND-4 FULL TEXT]

1.4 Commodity boundaries

[Flag: PENDING ROUND-4 FULL TEXT — design depth for this item waits on the Round 4 full text (chunks 2–6).]

All five entries remain correctly classified as COMMODITY.

Entry | Final boundary | Evidence
Hosted STT and embedding models | Use existing hosted providers; build LMS-BOT-specific adapters, gates and evaluation | Source 1 §4-D; Source 2 ST01/RAG-03
LangGraph | Adopt the framework; original work is the task-DAG policy above it | packages/core/src/action-graph.ts
Encryption, OAuth and calendar idempotency | Apply established mechanisms; retain product-specific isolation and approval contracts | Source 2 GW01/GW05
CI affected-test selection | Reuse dependency-based selection; preserve the repository's fail-closed policy | Source 1 §2 AL-10
Lean/Lake toolchain | Adopt pinned Lean 4.19.0; formalize LMS-BOT-specific invariants | Source 2 FM01.1

1.5 Disagreement ledger

Item | Difference from Muse's draft
G-O3 | The registry now pins the newer catalog revision. Research should reconcile historical provenance, not design a new registry.
G-O5 | Removed from LMS-BOT scope. It belongs to Agent Workroom.
G-A8 | New learner mastery inference problem, grounded in SK05/SK07.
G-A9 | New multi-paper agreement and evidence synthesis problem, grounded in SK12.
G-D10 | New student skill and artifact-production architecture, grounded in SK01–SK12.
G-D11 | New task-quality and feedback integration architecture, grounded in TF01/TF02.

No other original item is rejected or reclassified.

Limitations that could still change classifications:

G-D1–G-D3, G-D6, G-O7 and G-D10: [PENDING ROUND-4 FULL TEXT]. The missing R4.1 §§3–10 could establish additional decisions, implementation boundaries or duplicate work.

G-D5, G-D1, G-D3 and G-D6: [RUNTIME VIEW PENDING]. Runtime evidence may reveal already implemented browser lifecycle, scheduling, orchestration or RSI capabilities.

G-D4: exact-route conformance remains blocked at BA07.1/BA07.2.

G-D8: owner must settle the attendance execution authorization conflict.

[Landing addition — disagreement ledger] G-O3 §5.2 drop | The commission answer and contract C20 dropped the draft G-O3's BK09.2 §5.2 conversion/fee-order determination without mention. Restored as an explicit C20 deliverable by owner decision (2026-11-30 02:42 KST); see the G-O3 amendment below and contract C20 §5.
[Landing addition — disagreement ledger] G-D11 label | The item title's "explicit feedback" covers TF02 precisely; FB01 is the implicit-feedback channel and FB02 is consent/retention/opt-out. See the G-D11 amendment below.

---

§2 — Task B: Related research

Research below distinguishes three categories:

Established prior art: mechanisms with published research or maintained implementations.

Adaptation candidates: approaches worth using as foundations, subject to LMS-BOT-specific constraints.

Original contribution: the policy, combination, or guarantee that LMS-BOT must establish independently.

[Landing note: research blocks §2.10 (G-D1), §2.11 (G-D2), §2.12 (G-D3), §2.14 (G-D5), §2.15 (G-D6), §2.19 (G-D10) and §2.26 (G-O7) are NOT filed in this consolidation — they are pending, with their gates named in §4 below.]

2.1 G-A1 — Task-specific expected-cost estimation

Prior art

FrugalGPT: model cascades and cost-aware selection. Demonstrated substantial savings on its evaluated datasets, including up to 98% in one comparison. It does not supply LMS-BOT's actual task-specific bill distribution.

RouteLLM: preference-trained routing with a configurable cost/quality threshold.

RouterBench: a dataset of over 405,000 inference outcomes for evaluating routing policies.

Measured constraints

One US$5/user/day cap.

Route sub-budgets partition that cap.

Actual spend is controlled by BK04, not the routing function.

Existing price key is input price + output price, not predicted expenditure.

BK10 has 69 complete priced BAZE models in the registered 145-model BAZE catalog.

Candidates

Empirical task-class distributions: estimate expected input/output tokens, retries and context size from recorded runs. Highly interpretable, but requires sufficient observations.

Conditional cost model: predict expenditure from task type, source size, output requirements and selected model. More adaptive, but vulnerable to distribution drift.

Recommendation: Start with empirical conditional distributions and introduce a predictive model only when sufficient observations exist.

Open questions

What minimum sample count makes a task-class estimate usable?

How should uncertainty affect assignment?

How should unknown billing outcomes influence future estimates?

2.2 G-A2 — Task-specific capability profiles

Prior art

Artificial Analysis: standardized model measurements, including Intelligence Index and effort variants.

RouteLLM: preference-based task/model comparisons.

RouterBench: comparative model-routing evaluation.

Measured constraints

The current registry contains 155 entries across routes, but only 24 of the 69 priced BAZE models carry a published AA Intelligence Index.

A global index is insufficient to establish Korean literary analysis, financial calculation, OCR extraction or programming competence.

Candidates

Benchmark matrix: model × task family × effort × modality. Transparent and auditable; expensive to populate.

Empirical task-result profiles: learn from LMS-BOT evaluation outcomes. More representative of actual use; requires a protected evaluation corpus.

Recommendation: Hybrid matrix. Public benchmark evidence supplies initial priors; LMS-BOT's own evaluation evidence progressively establishes local capability.

Open questions

Which task families deserve independent evaluation?

How much evidence is needed before a profile can influence automatic assignment?

How are benchmark versions and model revisions invalidated?

2.3 G-A3 — Effort-variant-compatible assignment

Prior art

Artificial Analysis effort-specific measurements.

FrugalGPT's cost/quality cascade.

RouteLLM's threshold-based model assignment.

Measured constraints

The existing AaEvidence stores the exact benchmark variant, but the assignment function does not enforce variant compatibility.

The existing three difficulty tiers and TIER_BARS are policy thresholds, not proof that an execution effort has equivalent measured capability.

Candidates

Exact-match eligibility: only measurements at the requested effort qualify. Strong evidential discipline, but can substantially reduce the available model pool.

Compatibility graph: allow explicitly calibrated adjacent effort variants. More flexible, but introduces estimation uncertainty.

Recommendation: Exact-match as the default. Compatibility must be an explicit, measured relation, never an implicit substitution.

Open questions

Which providers expose equivalent effort semantics?

Can an effort compatibility relation be calibrated empirically?

How should models with no matching effort measurement be handled?

2.4 G-A4 — Protected hybrid retrieval

Prior art

Reciprocal Rank Fusion, SIGIR 2009: combines multiple ranked lists without requiring directly comparable scores.

SPLADE: learned sparse lexical expansion.

ColBERT: late-interaction retrieval using token-level representations.

BM25: established lexical retrieval baseline.

Measured constraints

RAG-05 requires a 64-record candidate buffer and 24-unit reranking shortlist.

Required evidence groups must survive every cutoff.

Qwen3-Embedding-8B passed a synthetic 1,024-dimensional conformance probe.

RAG-07 specifies 120 Korean queries: 30 development and 90 protected evaluation.

Embedding expenditure must use BK04.

Candidates

Dense + BM25 + RRF with mandatory evidence quotas. Easier to audit and deploy.

Dense + learned sparse retrieval + reranker with protected-group constraints. Higher potential quality, but greater evaluation and operational cost.

Recommendation: Adopt the first as the reference architecture. Compare learned sparse retrieval and reranking against it using RAG-07.

A critical distinction: protection should be enforced as a retrieval invariant, not merely encouraged through a ranking weight.

Open questions

How should evidence groups be defined and annotated?

What is the minimum acceptable group recall?

How much Korean morphological normalization is beneficial?

Can anchors and distant links improve retrieval without excessive false positives?

2.5 G-A5 — Transcript-to-textbook alignment

Prior art

WhisperX: word-level timestamp alignment and speaker diarization.

VT-SSum: lecture/video transcript segmentation using aligned slides as weak supervision.

Pisets, NAACL Industry 2025: lecture/interview-oriented speech recognition. Its reported evaluation compares WER 0.1065 against WhisperX 0.1683 in its experimental setting.

Measured constraints

LMS-BOT already produces timestamped Korean transcripts.

The ST01 evidence establishes one real lecture chunk, not general alignment quality.

Original lecture recordings must remain authoritative.

Transcript errors and textbook errors must be distinguishable.

Candidates

Hierarchical structural alignment: chapter → section → paragraph → transcript segment. More interpretable; sensitive to document structure.

Embedding-assisted sequence alignment: combine lexical overlap, semantic similarity and temporal continuity. More flexible; can produce plausible but incorrect matches.

Recommendation: Hybrid structural alignment with sequence constraints. Semantic similarity must never be sufficient by itself to establish a textbook match.

Open questions

How should a many-to-many lecture/textbook mapping be represented?

What constitutes sufficient evidence for an alignment?

How should OCR errors and ASR errors be separately attributed?

2.6 G-A6 — Lecture highlight selection

Prior art

VT-SSum: slide-aligned transcript segmentation and summarization.

Lecture2Notes: multimodal lecture processing and slide selection.

KnowVis, Findings of EMNLP 2026: slide-aligned transcript segments, visual summaries and concept graphs.

Measured constraints

Current highlight-selection is a static model-routing profile, not a selection implementation.

LMS-BOT has timestamped transcripts, but the required screenshot capture and salience-scoring implementation are not established in the inventory.

Candidates

Rule-based candidate extraction followed by model ranking. Cheap, reproducible candidate boundaries.

Multimodal salience model incorporating audio, transcript and visual changes. Potentially richer, but higher cost and more failure modes.

Recommendation: Deterministic candidate extraction first, followed by model-assisted ranking and independent screenshot/source verification.

Open questions

Which signals predict actual study usefulness?

How much screenshot density is optimal?

Should instructor emphasis and exam references receive separate categories?

What is the acceptable false-positive rate?

2.7 G-A7 — Learner-memory projection selection

Prior art

MemGPT: hierarchical memory management under context constraints.

PACMS: submodular context selection under a token budget.

What Should an Agent Remember?: separates retention from retrieval and shows why those two operations need independent evaluation.

Measured constraints

USER.md: 1,375 code points maximum.

MEMORY.md: 2,200 code points maximum.

Only confirmed learner content is eligible.

Deletions and invalidations must be respected.

Canonical learner state remains authoritative; projections are derived.

Candidates

Budgeted knapsack selection with mandatory eligibility constraints. Simple and auditable.

Submodular coverage selection with redundancy penalties. Better diversity potential, but more difficult to explain and validate.

Recommendation: Constrained selection with mandatory eligibility, provenance and coverage requirements. Compaction is a proposal, not an irreversible destructive operation.

Open questions

How should recency and confirmed importance interact?

How should conflicting confirmed preferences be represented?

What constitutes acceptable projection coverage?

2.8 G-A8 — Learner mastery inference

[Landing amendment — read §2.8 under the LM-1 framing recorded at the G-A8 entry in §1: weakness hypotheses, derived and revisable; no mastery percentages; no "unlock after validation" implication.]

Prior art

Bayesian Knowledge Tracing: models latent concept mastery through learner responses.

Deep Knowledge Tracing: uses recurrent networks over question/answer sequences.

How Deep Is Knowledge Tracing?: demonstrates that some apparent DKT advantages can be reproduced by more flexible interpretable BKT variants.

Measured constraints

SK05's response log includes per-question outcomes, topics and timestamps. The actual volume and quality of LMS-BOT learner-response data have not yet been measured.

Candidates

BKT with explicit question-to-concept mapping. Interpretable and appropriate for small datasets.

DKT or another sequential learner model. Can capture richer interactions, but needs substantially more data and validation.

Hybrid: BKT baseline plus explicit uncertainty and context features.

Recommendation: Start with the hybrid, retaining BKT as the baseline. Do not publish mastery percentages until the measurement model has been validated.

Open questions

How are questions mapped to concepts?

How are ambiguous or incorrectly generated questions excluded?

What minimum response count supports a diagnosis?

How should delayed retention be measured?

2.9 G-A9 — Multi-paper evidence synthesis

Prior art

ScholarStack: separates source-grounded scientific facts from cross-paper synthesis.

EVIRAG: candidate research direction for contradiction-aware evidence retrieval and synthesis; its exact bibliographic identity and final publication status require verification before adoption.

RRF: rank aggregation, not evidence agreement.

Measured constraints

SK12's registered scope requires:

Every claim to cite a retrieved paper.

Unsupported claims to remain research gaps.

Agreement distribution to be computed over the retrieved set.

The denominator to be explicit.

Candidates

Claim extraction + evidence attribution + deterministic agreement counting. Auditable and appropriate for initial deployment.

Claim graph with support, contradiction and qualification edges. More expressive, but considerably more annotation and semantic-verification work.

Recommendation: Begin with atomic claims and a typed evidence ledger. Introduce the graph after the claim-extraction and contradiction fixtures become reliable.

Open questions

What constitutes an independent paper?

How should two papers using the same underlying dataset be weighted?

How should methodological disagreement differ from factual contradiction?

How should temporal supersession be represented?

2.13 G-D4 — Decider facade

Prior art

OpenRouter Decisions API, as the pinned transport.

DecisionPort-style adapter architecture.

Schema-constrained structured decision outputs and application-owned receipts.

Measured constraints

Exact route: perplexity/pplx-decider-v1.3.

BA07.1 and BA07.2 are both blocked_source.

The unsuffixed route's redirect to :free is not entitlement evidence.

Missing-route behavior must not substitute another model.

Candidates

Minimal typed DecisionPort facade.

Policy-aware facade with invocation eligibility and receipt validation.

Recommendation: The second, while keeping policy, transport and decision content separate.

Open questions

Exact route availability and response conformance.

Which ambiguity categories justify paid Decider invocation?

Which failures require user choice rather than automatic fallback?

2.16 G-D7 — Lean proof-to-build bridge

This is the most important formal-verification research item in this commission.

Prior art

CompCert: verified compiler with semantic-preservation proofs.

Lean proof validation: kernel checking, trusted theorem statements and independent validation.

Peregrine: proof-assistant extraction pipelines and a shared verified intermediate representation.

Property-based testing: reproducible generated test cases and shrinking.

The key distinction is that a proof of a reference model is not automatically a proof of its TypeScript implementation.

Measured constraints

formal/claims.json contains three model-checked claims:

Claim | Model status | TS conformance
canonical_memory_consumption_safe | model-checked | not-run
promotion_preserves_boundary | model-checked | not-run
governed_execution_preserves_exposure | model-checked | observed-budget-subset-with-gaps

Only one of three carries observed conformance, and that evidence itself records gaps.

The CI formal checker verifies:

Pinned Lean toolchain.

Source and model hashes.

Theorem identities.

Transitive axioms.

Implementation module existence.

Required conformance fixture references.

It does not yet establish a general Lean-to-TypeScript semantic extraction guarantee.

FM07 question A — Promotion rule

Recommendation: three-state acceptance model.

MODEL_PROVED: theorem is accepted by Lean; production cannot rely on it.

CONFORMANCE_OBSERVED: a named fixture has been replayed against the declared production modules; the result may support only the observed coverage.

BUILD_CONSUMABLE: all required conformance conditions for the claim class are satisfied and CI verifies the complete binding.

A model proof alone must never activate production reliance.

The observed budget subset must not be described as complete conformance.

Reversal condition: If a claim class gains a deterministic Lean-to-TypeScript extraction path with an independently established soundness argument, that path may replace the fixture requirement for that class.

FM07 question B — Fixture authorship

Recommendation: dual artifact.

Generate shared trace candidates from the Lean reference model.

Independently implement the production conformance reader.

Preserve hand-authored adversarial traces and known discrepancy fixtures.

The test runner must compare the two systems without deriving its expected result from the implementation under test.

The generated fixture is not automatically trustworthy merely because it originated in Lean.

Reversal condition: Adopt fully generated fixtures only if they reproduce the existing budget fixture's observed matches and recorded gaps, including negative cases.

FM07 question C — Change trigger

Recommendation: dependency-bound invalidation.

For every claim:

Bind implementation[] to exact module paths.

Bind model and fixture hashes.

Require CI to fail closed when a declared dependency changes.

Re-run the relevant conformance fixture after implementation changes.

Prevent a stale conformance receipt from remaining load-bearing.

The existing claims-hash CI is a starting point, but the actual dependency invalidation semantics must be demonstrated.

Reversal condition: No extra trigger is needed if existing claims-hash CI demonstrably invalidates every relevant implementation drift.

Open questions

Can Lean extraction be soundly established for the actual TypeScript subset LMS-BOT uses?

Should the conformance format be shared JSON traces or a generated TypeScript verifier?

How should partial conformance coverage be represented in CI?

What is the minimum independent evidence for each claim class?

2.17 G-D8 — Attendance detection and execution

Prior art

Deterministic DOM state extraction and state-machine verification.

Browser automation with explicit operation allowlists.

Human-in-the-loop confirmation patterns.

Measured constraints

The specification explicitly distinguishes the attendance marker from progress percentage. The current system inventory identifies no implementation.

Candidates

Read-only attendance detector with explicit state classification.

Detector plus a separate, explicitly enabled execution adapter.

Recommendation: Strictly separate detection from execution. The detector should remain usable even if the execution adapter is disabled.

Open questions

Exact marker states and selector evidence.

What constitutes an authorized attendance action?

How is completion read back?

What happens when the LMS state is ambiguous?

2.18 G-D9 — Video-only announcement reconciliation

Prior art

Temporal entity resolution.

Event deduplication.

Claim extraction and source attribution.

Cross-source evidence matching.

Measured constraints

U43 already extracts dates from notices and transcripts. U44 updates and cancels calendar events. What is missing is the cross-source reconciliation and explicit tagging.

Candidates

Deterministic matching using dates, course, subject and temporal proximity.

Model-assisted matching using semantic similarity, with deterministic validation.

Recommendation: Deterministic candidate matching first, model-assisted ambiguity resolution second.

Open questions

How should an announcement be matched when the transcript contains no explicit date?

How are corrections and conflicting announcements handled?

When is a video-only event sufficiently certain to appear in the calendar?

2.20 G-D11 — Task-quality telemetry and feedback

[Landing amendment — FB01 is the implicit-feedback channel and FB02 is consent/retention/opt-out; "explicit feedback" in this block refers to TF02. See the G-D11 amendment in §1.]

Prior art

Explicit feedback collection and reason-coded evaluations.

Offline benchmark evaluation and protected test sets.

Experiment registries with fixed-horizon comparisons.

Failure taxonomy and operational telemetry.

Measured constraints

TF01 defines task type, attempt, outcome, failure cause, route/model, cost and duration.

TF02 defines user ratings, reason codes, free-text feedback and privacy-minimized run context.

Technical success is not equivalent to educational usefulness.

Candidates

Deterministic telemetry schema and rule-based rollups.

Quality evaluation layer combining explicit feedback with controlled benchmark results.

Recommendation: Establish the event schema first. Keep user feedback, technical failures and benchmark outcomes separate until their statistical relationship is demonstrated.

Open questions

What is the minimum retention period?

How is feedback linked to a task without exposing raw student input?

Which signals can enter RSI evaluation?

How should rating bias and low response counts be handled?

2.21 G-O1 — Rolling transcription optimization

Prior art

WhisperX timestamp alignment.

Overlap-based streaming ASR.

Temporal sequence reconciliation.

Constraints

VX04 specifies a 30-second initial window and 2-second overlap as an inferred starting configuration, not an established capability.

Candidates

Fixed overlapping chunks with timestamp-based deduplication.

Adaptive chunk sizes based on silence, speech boundaries and latency.

Recommendation: Measure the fixed configuration first. Adaptive segmentation is justified only if boundary errors or processing costs materially improve.

Open questions: Word-level deduplication, speaker continuity, boundary WER and latency.

2.22 G-O2 — STT quality/cost optimization

Prior art

WER, CER and diarization error measurement.

Paired evaluation on fixed audio samples.

Provider cost and latency measurement.

Constraints

The launch STT price is reported as approximately $0.10/audio hour through 2026-12-31. Future pricing is unknown.

Candidates

Fixed benchmark corpus with periodic provider comparison.

Task-specific adaptive provider selection.

Recommendation: Fixed benchmark first, then adaptive selection.

Open questions: Representative Korean lecture corpus, post-launch price, diarization quality and confidence calibration.

2.23 G-O3 — Catalog reconciliation

Prior art

Immutable catalog snapshots.

Versioned price records.

Provenance-based model eligibility.

Constraints

BK10 already pins the ef0641d8... revision. The earlier b6e62d9b... discrepancy is historical evidence, not a reason to overwrite the current registry.

Candidates

Explicit immutable snapshot promotion.

Periodic differential sampling with change reports.

Recommendation: Immutable snapshots plus differential sampling. No second registry.

Open question: What evidence should trigger a new canonical snapshot?

2.24 G-O4 — Embedding broker optimization

Prior art

Batched embedding inference.

Request coalescing.

Dimension and normalization conformance.

Lexical fallback.

Constraints

RAG-03 has a six-vector synthetic probe. The provider was not pinned, and the probe was outside BK04.

Candidates

Fixed-size microbatching.

Adaptive batching based on queue depth and latency.

Recommendation: Fixed bounded batching initially, with a lexical fallback. Benchmark adaptive batching only after live broker measurements.

Open questions: Batch-size ceiling, timeout policy, provider consistency and cost per retrieved document.

2.25 G-O6 — Roadmap telemetry optimization

Prior art

Critical-path analysis.

Dependency-graph centrality.

Lead-time and throughput analysis.

Flow efficiency.

Constraints

The current roadmap has 326 dependency edges and zero version-ordering violations. The board has 153 units, and the longest measured flat stretch in the supplied roadmap is 90.5 minutes.

Candidates

Improve bottleneck metrics using dependency-weighted remaining work.

Add forecast models for completion time and contributor capacity.

Recommendation: First validate metric usefulness against historical board outcomes. Do not introduce predictive dashboards before measuring prediction error.

Open questions: Whether gating-descendant count predicts actual completion delay; how to distinguish owner-decision delays from engineering bottlenecks.

---

§3 — Task C: Proceeding contracts (진행 계약서)

Common status: Every contract below is a proposal for owner approval. None is in force. No work assignment is made to a named individual.

The contracts use the following roles:

Design lane: architecture, algorithm specifications and decision records.

Build lane: TypeScript implementation, tests and integration.

Formal-verification lane: Lean models, proof artifacts and conformance.

Evaluation lane: benchmark design, measurements and independent assessment.

Runtime lane: deployed site, Workers, browser lifecycle and operational readback.

Owner: reserved product, policy, authorization and spending decisions.

[Landing note: the five commodity boundaries (§1.4) and the rejected G-O5 carry no proceeding contracts. A contract for "use the commodity as-is" would be vacuous, and G-O5 belongs to the Agent Workroom project, not LMS-BOT. This exclusion is a decision on record, not an omission.]

Contract C02 — Protected retrieval and ranking

1. Item / cluster: G-A4.

2. Purpose: Ensure that retrieval finds relevant material without allowing required course evidence to disappear during ranking and truncation.

3. Scope:

Dense and sparse retrieval integration.

Evidence-group protection.

Candidate quotas and ranking.

Korean lexical retrieval.

Retrieval receipts.

Excludes developing an original embedding foundation model.

4. Inputs and sources:

RAG-01–RAG-07.

SR01–SR03.

packages/contracts/src/sparse-retrieval.ts.

Qwen3-Embedding-8B probe.

Korean 120-query evaluation corpus.

5. Deliverables:

Retrieval algorithm specification.

Ranking and cutoff policy.

Protected evidence-group definitions.

Korean evaluation report.

Implementation PRs and retrieval fixtures.

6. Acceptance / verification gates:

Required groups survive every cutoff: deterministic tests.

Ranking comparison: evaluation lane.

Retrieval provenance: independent receipt verification.

Cost and latency: BK04 and performance measurements.

Merge: CI + policy.

7. Dependencies: RAG-01, RAG-02, RAG-03, RAG-04, SR01, SR02 and RAG-07. RAG-05 is the principal implementation unit.

8. Reserved for the owner: Evidence authority categories and any changes to canonical course-data authority.

9. Voiding conditions: A change in corpus authority model, protected evidence definition or retrieval architecture. Return for approval.

10. Effort shape: Multi-round algorithm design, evaluation and implementation. Paid embedding and reranking experiments use the shared daily cap.

Contract C03 — Lecture understanding and alignment

1. Item / cluster: G-A5 and G-A6.

2. Purpose: Transform lecture recordings into verifiable, navigable learning material, with textbook alignment and meaningful video highlights.

3. Scope:

Transcript-to-textbook alignment.

Screenshot selection.

Highlight salience scoring.

Error and uncertainty attribution.

Excludes building a new speech-recognition foundation model or replacing the existing MAI adapter.

4. Inputs and sources:

U35–U39.

ST01.

VX01–VX07.

workers/media/src/transcribe.ts.

workers/media/src/stitch.ts.

Source 3 F3/F4.

Representative Korean lecture recordings and textbooks.

5. Deliverables:

Alignment algorithm specification.

Highlight-selection specification.

Annotation schema.

Representative evaluation corpus.

WER/alignment/salience evaluation report.

Implementation PRs.

6. Acceptance / verification gates:

Timestamp integrity: deterministic tests.

Textbook correspondence: independently annotated evaluation.

Screenshot references: source and timestamp readback.

Uncertain matches: explicit unresolved status.

Cost and performance: evaluation lane.

7. Dependencies: VX01, VX02, VX03, VX04, VX05, VX06, VX07 and existing U35–U39 artifacts.

8. Reserved for the owner: Acceptable recording behavior, retention and any changes to the original recording's authority.

9. Voiding conditions: Changes to recording scope, transcript provider or media-storage architecture. Return for approval.

10. Effort shape: Multi-round research, annotation, algorithm design and measured implementation.

Contract C04 — Learner-memory projection selection

1. Item / cluster: G-A7.

2. Purpose: Produce concise readable memory projections without destroying canonical learner information.

3. Scope: Confirmed-content selection, token/code-point budgeting, redundancy control, deletion-aware rebuilding and proposed compaction.

Excludes changing the canonical Neural Wiki lifecycle.

4. Inputs and sources:

MY01, MY02.2, MY03.2, MY05.1, MY05.2.

packages/vault/src/learner-memory/projection.ts.

formal/claims.json.

Existing deletion and provenance semantics.

5. Deliverables: Projection algorithm specification, compaction policy, deterministic fixtures and implementation PR.

6. Acceptance / verification gates:

USER.md ≤1,375 code points.

MEMORY.md ≤2,200 code points.

Unconfirmed information excluded.

Deleted entries never resurrected.

Overflow never silently truncates canonical information.

Formal-verification lane reviews the relevant invariants.

7. Dependencies: MY02.2, MY03.2, MY05.1 and MY05.2.

8. Reserved for the owner: Memory-retention semantics and any changes to confirmation requirements.

9. Voiding conditions: Changes to memory authority, projection budgets or deletion policy.

10. Effort shape: Single-session algorithm design followed by implementation and formal-conformance verification.

Contract C05 — Learner mastery and weakness inference

1. Item / cluster: G-A8.

2. Purpose: Diagnose what a learner has and has not understood, using actual question-response evidence rather than manufactured mastery percentages.

3. Scope: Question-to-concept mapping, response quality, uncertainty estimation, longitudinal performance and diagnosis proposals.

Excludes autonomous modification of learner memory.

4. Inputs and sources:

SK04, SK05, SK07.

MY01.

Question and response-log schema.

Synthetic learner sequences.

Eventually, consented real learner observations.

5. Deliverables:

Mastery-inference specification.

Concept mapping schema.

Baseline BKT implementation.

Evaluation fixtures.

Calibration and uncertainty report.

Proposal integration with MY01.

6. Acceptance / verification gates:

Prediction calibration: evaluation lane.

Synthetic ground-truth recovery: deterministic tests.

No unsupported mastery claims.

Diagnosis remains a proposal until confirmed.

Protected negative examples prevent false mastery conclusions.

7. Dependencies: SK04, SK05, MY01 and G-D11 telemetry.

8. Reserved for the owner: What learner-performance information may be retained and used for personalization.

9. Voiding conditions: Changes to question-response collection, consent or learner-memory authority.

10. Effort shape: Multi-round research and evaluation, followed by a bounded implementation.

Contract C06 — Multi-paper evidence synthesis

1. Item / cluster: G-A9.

2. Purpose: Generate defensible research synthesis that exposes agreement, contradiction and missing evidence instead of presenting fluent but unsupported consensus.

3. Scope: Atomic claim extraction, evidence attribution, contradiction classification, paper-dependence handling and agreement computation.

Excludes replacing SK01's paper retrieval or SK02's citation formatter.

4. Inputs and sources:

SK01, SK02, SK12.

Retrieved paper metadata and passages.

Research-source provenance.

Manually annotated multi-paper evaluation sets.

5. Deliverables:

Claim and evidence schemas.

Agreement algorithm.

Contradiction taxonomy.

Citation-validation fixtures.

Evaluation report and implementation PR.

6. Acceptance / verification gates:

Every claim has a resolvable citation.

Unsupported claims remain explicit gaps.

Agreement denominators are exact.

Correlated studies are not automatically treated as independent.

Independent evidence review: evaluation lane.

7. Dependencies: SK01, SK02 and source-anchor preservation.

8. Reserved for the owner: Academic citation policy and the acceptable evidence hierarchy.

9. Voiding conditions: Changes to the paper-source contract or academic synthesis requirements.

10. Effort shape: Multi-round research and algorithm design followed by evaluation-led implementation.

Contract C10 — Decider facade

1. Item / cluster: G-D4.

2. Purpose: Make the pinned ambiguity-resolution mechanism available through a verified and auditable application interface.

3. Scope: DecisionPort facade, invocation policy, route conformance, validation and receipts.

Excludes model assignment, executor routing and replacement-model selection.

4. Inputs and sources:

BA07.1, BA07.2.

BK03, BK04.

packages/contracts/src/.

OpenRouter Decisions API exact-route evidence.

5. Deliverables: Facade specification, typed interface, conformance fixtures, invocation policy and implementation PRs.

6. Acceptance / verification gates:

Exact model and endpoint validation.

Malformed responses rejected.

Missing-route behavior verified.

No silent model substitution.

Receipts contain application-written rationale only.

Paid calls reconciled with BK04.

7. Dependencies: BK03, BK04, BA01 and BA07.1. Exact-route conformance must clear the existing source blocker.

8. Reserved for the owner: Decider route, invocation scope and unavailable-route behavior.

9. Voiding conditions: Any change to the pinned route or Decisions API contract.

10. Effort shape: Bounded research and conformance build. Any paid probe is charged against the shared cap.

Contract C13 — Lean proof-to-build bridge

1. Item / cluster: G-D7 / FM07.

2. Purpose: Ensure a formal proof becomes usable by the build only when its relationship to production implementation has been independently established.

3. Scope: Promotion states, fixture generation, implementation invalidation and CI consumption.

Excludes claiming that all TypeScript code is formally verified.

4. Inputs and sources:

FM01.1, FM01.2, FM02, FM03.1, FM03.2, FM04.1, FM04.2, FM07.

formal/claims.json.

scripts/ci/formal.mjs.

tests/formal-conformance/.

Existing three model-checked claims.

5. Deliverables:

FM07 mechanism design supplement.

Promotion-state specification.

Fixture authorship specification.

Dependency invalidation specification.

Conformance schema and implementation handoff.

Formal CI tests.

6. Acceptance / verification gates:

Lean kernel/build verification.

Hash and theorem identity checks.

Transitive axiom audit.

Shared-trace replay.

Independent production readback.

No not-run claim used as a production guarantee.

7. Dependencies: FM01.1, FM01.2, FM07. Existing proof artifacts and TypeScript modules.

8. Reserved for the owner: Which proof classes may become build-load-bearing and what assurance level is sufficient.

[Owner decision — 2026-11-30 09:22 KST, resolving blank B09 and the reservation in field 8 above: a proof class may become build-load-bearing only when it has both (i) a CI-verified entry in formal/claims.json and (ii) observed conformance evidence. On current evidence, governed_execution_preserves_exposure may be load-bearing only within its observed scope (conformance: observed-budget-subset-with-gaps; fixture tests/formal-conformance/budget-traces.json); canonical_memory_consumption_safe and promotion_preserves_boundary are model-checked with conformance not-run and are advisory only until their conformance runs; deferred-optional classes (indexed_retrieval_refines_reference) are never load-bearing. The original field-8 text is retained above; this note records the ruling, it does not rewrite the contract. Recorded in decisions/rows/20261130-0922-272-b09-load-bearing-proof-classes.tsv.]

9. Voiding conditions: Changes to Lean toolchain, claim schema, production binding model or accepted proof assurance policy.

10. Effort shape: Multi-round formal research, mechanism design and conformance implementation.

Contract C14 — Attendance detection and execution

1. Item / cluster: G-D8.

2. Purpose: Implement the specified attendance-marker detection and, where expressly authorized, the separate attendance-processing capability.

3. Scope: Marker classification, state readback, execution adapter and failure handling.

Excludes making attendance automation a prominent product feature.

4. Inputs and sources: Source 3 F3 and §§5–6; school workflow originals; BA05/BA08 browser infrastructure.

5. Deliverables: Attendance state schema, detector specification, execution contract, registration proposal, fixtures and implementation PRs. [Owner decision 2026-11-30 02:42 KST: registration approved — the registration deliverable is discharged by board units U33, U33a, U34.]

6. Acceptance / verification gates: Exact marker readback, false-state rejection, execution authorization checks, final LMS state verification and audit trail.

7. Dependencies: BA05, BA08, BA11 and ORIGINALS_FIELDS attendance evidence.

8. Reserved for the owner: [RESOLVED by owner decision, 2026-11-30 02:42 KST. (1) Registration: approved — the attendance work is registered as board units U33 (reading), U33a (notification) and U34 (execution). (2) Authorization semantics: option (c) — the user opts in once per course/semester; after that the bot performs quiet direct attendance on its own; when the attendance marker disagrees with expectation or the observed state is ambiguous, it stops and asks for that execution. (3) Quiet scope: execution stays quiet and unprompted under a valid opt-in, and attendance is not foregrounded as a product feature. No part of this contract presumes any broader authorization.]

9. Voiding conditions: Any conflict with the owner's attendance authorization or general write-action policy. Return for approval.

10. Effort shape: Single-session policy design followed by bounded implementation and live verification.

Contract C15 — Video-only announcement reconciliation

1. Item / cluster: G-D9.

2. Purpose: Identify announcements communicated in lectures but absent from the LMS notice collection.

3. Scope: Announcement extraction, event matching, contradiction resolution and calendar tagging.

Excludes replacing U43/U44.

4. Inputs and sources: U43, U44, U39, transcript artifacts and Source 3 F4.

5. Deliverables: Reconciliation algorithm, event identity schema, confidence policy, fixtures and implementation PR.

6. Acceptance / verification gates: Correct source attribution, deterministic matching fixtures, false-positive testing and calendar readback.

7. Dependencies: U39, U43, U44 and transcript artifacts.

8. Reserved for the owner: Whether uncertain video-only announcements may be surfaced as calendar candidates.

9. Voiding conditions: Changes to calendar authority or notice-matching requirements.

10. Effort shape: Single-session design followed by implementation and evaluation.

Contract C17 — Task-quality telemetry and feedback

1. Item / cluster: G-D11.

2. Purpose: Measure whether LMS-BOT actually improves student work, not merely whether its software functions.

3. Scope: Run records, failure taxonomy, explicit feedback, privacy minimization and evaluation integration.

Excludes silent collection of unapproved personal behavioral information.

4. Inputs and sources: TF01, TF02, FB01, FB02, BK04, RI01–RI03.

5. Deliverables: Telemetry schema, feedback contract, aggregation design, privacy policy proposal, evaluation fixtures and dashboard specification.

6. Acceptance / verification gates: No raw input in operator run-context attachments; correct tenant isolation; accurate paid-cost reconciliation; explicit feedback linkage; opt-out and deletion tests.

7. Dependencies: BK04, FB02, TF01, TF02 and existing learner-memory boundaries.

8. Reserved for the owner: Retention, consent, feedback visibility and use of telemetry in RSI.

9. Voiding conditions: Changes to data-retention or consent policy.

10. Effort shape: Single-session schema design followed by incremental implementation and measurement.

Contract C18 — Rolling transcription optimization

1. Item / cluster: G-O1.

2. Purpose: Improve transcription continuity and reduce boundary-related omissions or duplicated text.

3. Scope: Chunk-size experiments, overlap deduplication and timestamp reconciliation.

Excludes replacing MAI transcription.

4. Inputs and sources: VX03, VX04, VX06, ST01, stitch.ts, transcribe.ts.

5. Deliverables: Chunking policy, deduplication algorithm, benchmark corpus and optimization report.

6. Acceptance / verification gates: Boundary WER/CER, timestamp monotonicity, speaker-label consistency and no duplicate billing.

7. Dependencies: VX01–VX06 and ST01.

8. Reserved for the owner: Any change that increases paid transcription exposure.

9. Voiding conditions: New STT provider semantics or changed recording architecture.

10. Effort shape: Measurement-led optimization followed by bounded implementation.

Contract C19 — STT quality and cost measurement

1. Item / cluster: G-O2.

2. Purpose: Establish reliable Korean lecture transcription quality and sustainable expenditure.

3. Scope: WER/CER, diarization, latency, cost and provider comparison.

Excludes rebuilding the already-landed adapter.

4. Inputs and sources: ST01, VX03–VX07, paid-counter receipts, representative Korean recordings.

5. Deliverables: Evaluation corpus, benchmark protocol, quality/cost report and provider-change recommendation.

6. Acceptance / verification gates: Reproducible audio corpus, reference transcription, independent scoring, BK04 receipt reconciliation and explicit sample limitations.

7. Dependencies: ST01, VX03, VX04 and VX06.

8. Reserved for the owner: Provider and pricing changes.

9. Voiding conditions: Changed provider pricing, model version or audio-processing contract.

10. Effort shape: Multi-round evaluation and periodic measurement. Paid runs use the shared cap.

Contract C20 — Model catalog snapshot optimization

1. Item / cluster: G-O3.

2. Purpose: Maintain reliable price and benchmark provenance for the existing model registry.

3. Scope: Immutable snapshot records, differential measurement and discrepancy reporting.

Excludes a second registry.

4. Inputs and sources: BK09.1, BK09.2, BK10, model-routing.ts, baze-pricing.ts.

5. Deliverables: Snapshot reconciliation report, refresh policy, drift fixtures and any necessary corrective PR. Plus, as an explicit named deliverable: the BK09.2 §5.2 conversion/fee-order determination — the exact order of USD→credit conversion, fee application and rounding in BAZE settlement arithmetic, evidenced against gateway-reported cost_usd / deducted_credit figures. [Restored by owner decision, 2026-11-30 02:42 KST: this deliverable was in Muse's draft G-O3 and was dropped without mention in the commission answer.]

6. Acceptance / verification gates: Snapshot hashes, exact model IDs, price-source provenance, route identity and settlement reconciliation.

7. Dependencies: BK09.1, BK09.2, BK10.

8. Reserved for the owner: Any catalog change that affects route availability or cost policy.

9. Voiding conditions: Superseding authoritative catalog evidence or a changed pricing model.

10. Effort shape: Single-session reconciliation followed by periodic optimization.

Contract C21 — Embedding broker optimization

1. Item / cluster: G-O4.

2. Purpose: Make embedding dispatch reliable, measurable and efficient.

3. Scope: Provider pinning, conformance, microbatching, lexical fallback and cost accounting.

Excludes creation of a new embedding model.

4. Inputs and sources: RAG-01–RAG-04, speech-gate.ts as an architectural precedent, RAG-03 probe receipt and BK04.

5. Deliverables: Broker conformance suite, batching policy, provider verification report and implementation PR.

6. Acceptance / verification gates: Correct dimensions, normalized vectors, provider identity, same-counter settlement, tenant isolation and retrieval-quality comparison.

7. Dependencies: RAG-01, RAG-02, RAG-03, RAG-04, BK04.

8. Reserved for the owner: Vectorize deployment authorization and any new Cloudflare resource class.

9. Voiding conditions: Provider API changes or revised resource/deployment authorization.

10. Effort shape: Bounded measurement and implementation. Probe expenditure remains inside the shared cap.

Contract C22 — Roadmap telemetry optimization

1. Item / cluster: G-O6.

2. Purpose: Make roadmap metrics useful for predicting actual bottlenecks rather than merely describing historical activity.

3. Scope: Metric definitions, historical validation and forecast evaluation.

Excludes changing the board's source-of-truth model.

4. Inputs and sources: scripts/roadmap-progress.py, units.json, PR merge timestamps, dependency graph and historical snapshots.

5. Deliverables: Metric specification, validation report, forecast error analysis and any justified optimization PR.

6. Acceptance / verification gates: Reproducible calculations, historical comparison and no alteration of append-only decision records.

7. Dependencies: Existing roadmap telemetry implementation.

8. Reserved for the owner: Changes to what constitutes a project bottleneck or priority.

9. Voiding conditions: Changes to roadmap state semantics or board schema.

10. Effort shape: Single-session research and incremental optimization.

---

§4 — Filed-later sets (pending, gates named) [landing-editorial section — not part of the commission answer]

Wait for Round 4 full text (chunks 2–6 harvest):

- Items: G-D1, G-D2, G-D3, G-D6, G-O7, and the design depth of G-D10 (its §1 classification is filed above and flagged per item).
- Research blocks: §2.10 (G-D1), §2.11 (G-D2), §2.12 (G-D3), §2.15 (G-D6), §2.19 (G-D10), §2.26 (G-O7).
- Contracts: C01 (also gated on Round 5 T2 scoping reconciliation, which C01 itself declares), C07, C08, C09, C12, C16, C23.

Until the full text lands, these are not implementation-ready.

Wait for dots' runtime reply:

- G-D5 (browser runtime completion), research block §2.14, contract C11, and the runtime-evidence rows of the answer's §4.2 touching G-D1/G-D3/G-D6. A deployed Worker is not proof of a complete execution lifecycle; these finalize only against runtime evidence.

Research filed, contracts filed in the 2026-11-30 reflection round:

- C03 (lecture understanding and alignment, G-A5+G-A6 — research §2.5/§2.6 filed above), C18 (rolling transcription optimization, G-O1 — research §2.21) and C21 (embedding broker optimization, G-O4 — research §2.24) were not in the audit's file-now contract set (C03 appears in no audit bucket) and were not filed in this consolidation. Their texts — the audit (§7) verified every contract C01–C23 carries all 10 required fields — are now filed verbatim in §3 above as drafts on record (2026-11-30).

Out of scope by decision:

- G-O5 — REJECTED for LMS-BOT (Agent Workroom operational optimization; it belongs to the Workroom project, whose tracker/copilot system is designed separately). It stays out of the LMS-BOT register.
- The five commodity boundaries (§1.4) carry no contracts — see the landing note at §3.
